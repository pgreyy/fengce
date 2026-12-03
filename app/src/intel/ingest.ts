// Resumable ingestion jobs (browser). Each step does a bounded amount of work and stores its cursor, so a reload or a
// Vercel time limit never loses progress. Idempotent: events are merged by id (chain + tx hash or record hash + index).
import type { Address, Hex } from "viem";
import { priceKey, QUOTE_ASSETS, type PriceTable } from "./accounting";
import { discoverXLayer } from "./adapters/xlayerDiscover";
import { normalizeTx } from "./adapters/xlayer";
import { get, k, put } from "./store";
import { CHAINS, type Chain, type ChainCoverage, type NormalizedEvent } from "./types";

export const FIRST_INDEX_CAP = 5_000;
export const DEFAULT_WINDOW_DAYS = 180;
export const CHUNK_DAYS = 60; // OnchainOS refuses windows much over 75 days
/** OnchainOS refuses a begin older than about 179 days (checked 2026-12-03), so its window starts at most 178 days back. */
export const OKX_MAX_DAYS = 178;
const XLAYER_BATCH = 8;

export const API = "/api/intelligence";

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(`${API}${path}`, init?.body !== undefined ? { method: init.method ?? "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(init.body) } : undefined);
  const j = (await r.json().catch(() => ({ error: `HTTP ${r.status}` }))) as T & { error?: string };
  if (!r.ok || (j as { error?: string }).error) throw new Error((j as { error?: string }).error ?? `HTTP ${r.status}`);
  return j;
}

export function emptyCoverage(chain: Chain, address: string | null): ChainCoverage {
  return { chain, address, status: address ? "pending" : "not_connected", fromTimestamp: null, toTimestamp: null, lastCursor: null, provider: null, eventCount: 0, capped: false, missingRanges: [], limitations: [], updatedAt: null };
}

export async function loadCoverage(evm: string, solana: string | null): Promise<ChainCoverage[]> {
  const saved = (await get<ChainCoverage[]>(k.coverage(evm))) ?? [];
  return CHAINS.map((c) => {
    const addr = c === "solana" ? solana : evm;
    const s = saved.find((x) => x.chain === c);
    if (!addr) return emptyCoverage(c, null);
    return s && s.address?.toLowerCase() === addr.toLowerCase() ? s : emptyCoverage(c, addr);
  });
}

async function saveCoverage(evm: string, cov: ChainCoverage) {
  const all = (await get<ChainCoverage[]>(k.coverage(evm))) ?? [];
  await put(k.coverage(evm), [...all.filter((c) => c.chain !== cov.chain), { ...cov, updatedAt: Math.floor(Date.now() / 1000) }]);
}

export async function loadEvents(evm: string, chain: Chain, addr: string): Promise<NormalizedEvent[]> {
  return (await get<NormalizedEvent[]>(k.events(addr, chain))) ?? [];
}

async function mergeEvents(addr: string, chain: Chain, fresh: NormalizedEvent[]) {
  const cur = (await get<NormalizedEvent[]>(k.events(addr, chain))) ?? [];
  const byId = new Map(cur.map((e) => [e.id, e]));
  for (const e of fresh) byId.set(e.id, e);
  const all = [...byId.values()].sort((a, b) => a.blockTimestamp - b.blockTimestamp);
  await put(k.events(addr, chain), all);
  return all.length;
}

interface XJob {
  hashes: Hex[];
  next: number;
  kind: "safe" | "eoa";
  fromTs: number;
  toTs: number;
  capped: boolean;
}
interface OJob {
  chunks: [number, number][];
  chunk: number;
  cursor: string | null;
  failedChunks: number[];
}

/** Runs one step of the job for `chain`; returns the updated coverage. Call again until status is not "indexing". */
export async function step(evm: string, chain: Chain, addr: string, windowDays = DEFAULT_WINDOW_DAYS, onStep?: (s: string) => void): Promise<ChainCoverage> {
  const now = Math.floor(Date.now() / 1000) - 60;
  const fromTs = now - windowDays * 86_400;
  const cov = (await loadCoverage(evm, chain === "solana" ? addr : null)).find((c) => c.chain === chain) ?? emptyCoverage(chain, addr);
  try {
    if (chain === "xlayer") {
      let job = await get<XJob>(k.job(addr, chain));
      if (!job) {
        const d = await discoverXLayer(addr as Address, fromTs, FIRST_INDEX_CAP, onStep);
        job = { hashes: d.hashes, next: 0, kind: d.kind, fromTs, toTs: now, capped: d.capped };
        await put(k.job(addr, chain), job);
      }
      const batch = job.hashes.slice(job.next, job.next + XLAYER_BATCH);
      const evs: NormalizedEvent[] = [];
      for (const h of batch) evs.push(...(await normalizeTx(h, addr)));
      job.next += batch.length;
      await put(k.job(addr, chain), job);
      const count = await mergeEvents(addr, chain, evs);
      onStep?.(`X Layer: ${job.next} of ${job.hashes.length} transactions read`);
      const done = job.next >= job.hashes.length;
      const next: ChainCoverage = {
        ...cov,
        address: addr,
        status: done ? "partial" : "indexing",
        fromTimestamp: job.fromTs,
        toTimestamp: job.toTs,
        lastCursor: String(job.next),
        provider: "X Layer public RPC (rpc.xlayer.tech, xlayerrpc.okx.com)",
        eventCount: count,
        capped: job.capped,
        limitations: [
          job.kind === "safe" ? "Only transactions the Safe executed with owner signatures are found; transfers others sent to it and module (agent) calls are not indexed" : "Only transactions this address sent are found; transfers others sent to it are not indexed",
          "Decoders: token transfers, approvals, Safe configuration events, swaps through any router (named: Uniswap V3 SwapRouter02)",
          ...(job.capped ? [`Capped at the newest ${FIRST_INDEX_CAP} transactions`] : []),
        ],
      };
      await saveCoverage(evm, next);
      return next;
    }
    // Ethereum and Solana: OnchainOS DEX history through the server (keys stay server side)
    let job = await get<OJob>(k.job(addr, chain));
    if (!job) {
      const chunks: [number, number][] = [];
      for (let s = Math.max(fromTs, now - OKX_MAX_DAYS * 86_400); s < now; s += CHUNK_DAYS * 86_400) chunks.push([s, Math.min(now, s + CHUNK_DAYS * 86_400)]);
      job = { chunks, chunk: 0, cursor: null, failedChunks: [] };
    }
    const [b, e] = job.chunks[job.chunk];
    let evs: NormalizedEvent[] = [];
    let nextCursor: string | null = null;
    try {
      const r = await api<{ events: NormalizedEvent[]; cursor: string | null }>(`/history?chain=${chain}&address=${addr}&begin=${b * 1000}&end=${e * 1000}${job.cursor ? `&cursor=${job.cursor}` : ""}`);
      evs = r.events;
      nextCursor = r.cursor;
    } catch (err) {
      job.failedChunks.push(job.chunk);
      onStep?.(`${chain}: window ${job.chunk + 1} failed (${(err as Error).message})`);
    }
    const count = await mergeEvents(addr, chain, evs);
    if (nextCursor && count < FIRST_INDEX_CAP) job.cursor = nextCursor;
    else {
      job.chunk++;
      job.cursor = null;
    }
    await put(k.job(addr, chain), job);
    const done = job.chunk >= job.chunks.length || count >= FIRST_INDEX_CAP;
    onStep?.(`${chain}: window ${Math.min(job.chunk + 1, job.chunks.length)} of ${job.chunks.length}, ${count} events`);
    const next: ChainCoverage = {
      ...cov,
      address: addr,
      status: done ? (job.failedChunks.length === job.chunks.length ? "failed" : "partial") : "indexing",
      fromTimestamp: job.chunks[0]?.[0] ?? fromTs,
      toTimestamp: now,
      lastCursor: `${job.chunk}:${job.cursor ?? ""}`,
      provider: "OnchainOS DEX history (OKX Web3 API)",
      eventCount: count,
      capped: count >= FIRST_INDEX_CAP,
      missingRanges: job.failedChunks.map((i) => ({ from: job!.chunks[i][0], to: job!.chunks[i][1], why: "provider request failed" })),
      limitations: [
        "Provider-reported DEX buys, sells and transfers only; no transaction hashes, fees or approvals",
        "Analysis only: Ethereum and Solana activity is never enforced",
        "Trade values are the provider's USD values; the quote leg is not reported",
      ],
    };
    await saveCoverage(evm, next);
    return next;
  } catch (err) {
    const next: ChainCoverage = { ...cov, address: addr, status: "failed", limitations: [...cov.limitations.filter((l) => !l.startsWith("Error:")), `Error: ${(err as Error).message}`] };
    await saveCoverage(evm, next);
    return next;
  }
}

/** Forgets a chain's events and job (used for unlinking Solana or re-indexing). */
export async function resetChain(evm: string, chain: Chain, addr: string) {
  await put(k.events(addr, chain), []);
  await put(k.job(addr, chain), undefined);
  const all = (await get<ChainCoverage[]>(k.coverage(evm))) ?? [];
  await put(k.coverage(evm), all.filter((c) => c.chain !== chain));
}

/** Daily closes for every asset in the events that has no USD value yet. */
export async function fetchPrices(evm: string, events: NormalizedEvent[], onStep?: (s: string) => void): Promise<PriceTable> {
  const table = (await get<PriceTable>(k.prices(evm))) ?? {};
  const need = new Map<string, { min: number; max: number }>();
  for (const e of events) {
    for (const a of [e.assetIn, e.assetOut, e.fee]) {
      if (!a || a.usdValue !== undefined || a.assetId === "usd:quote") continue;
      const r = need.get(a.assetId) ?? { min: e.blockTimestamp, max: e.blockTimestamp };
      r.min = Math.min(r.min, e.blockTimestamp);
      r.max = Math.max(r.max, e.blockTimestamp);
      need.set(a.assetId, r);
    }
  }
  for (const [assetId, r] of need) {
    const have = table[assetId];
    if (have?.length && have[0][0] <= r.min && have[have.length - 1][0] >= r.max - 86_400) continue;
    const pk = priceKey(assetId);
    if (!pk) continue;
    onStep?.(`Prices: ${assetId}${QUOTE_ASSETS.has(assetId) ? " (stablecoin, priced to catch a depeg)" : ""}`);
    try {
      const res = await api<{ closes: [number, string][] }>(`/prices?chain=${pk.chain}&token=${pk.token}&from=${r.min}&to=${r.max}`);
      table[assetId] = res.closes;
    } catch {
      table[assetId] = [];
    }
  }
  await put(k.prices(evm), table);
  return table;
}

// ------------------------------------------------------------------ server copy (needs a signed EVM session)

export interface Snapshot {
  coverage: ChainCoverage[];
  events: Record<string, NormalizedEvent[]>; // key `${chain}:${address}`
  prices: unknown;
}
export const sessionKey = (account: string) => `fengce-intel-session:${account.toLowerCase()}`;

export async function exportSnapshot(evm: string): Promise<Snapshot> {
  const coverage = (await get<ChainCoverage[]>(k.coverage(evm))) ?? [];
  const events: Snapshot["events"] = {};
  for (const c of coverage) if (c.address) events[`${c.chain}:${c.address}`] = await loadEvents(evm, c.chain, c.address);
  return { coverage, events, prices: (await get(k.prices(evm))) ?? {} };
}

export async function importSnapshot(evm: string, s: Snapshot) {
  await put(k.coverage(evm), s.coverage);
  for (const [key, evs] of Object.entries(s.events)) {
    const i = key.indexOf(":");
    await put(k.events(key.slice(i + 1), key.slice(0, i)), evs);
  }
  await put(k.prices(evm), s.prices);
}
