// OnchainOS (OKX Web3 API) for the Vercel functions only: keys come from the server environment (OKX_API_KEY,
// OKX_SECRET_KEY, OKX_API_PASSPHRASE, OKX_PROJECT_ID) and never reach the browser.
import { createHmac, createHash } from "node:crypto";
import { OKX_RPS, pace, withRetry } from "../limiter";
import { fromRaw } from "../num";
import { CHAIN_INDEX, type Chain, type NormalizedEvent } from "../types";

const BASE = "https://web3.okx.com";
const env = () => process.env as Record<string, string | undefined>;

export const okxConfigured = () => !!(env().OKX_API_KEY && env().OKX_SECRET_KEY && env().OKX_API_PASSPHRASE);

export async function okxGet<T>(path: string, query: Record<string, string | number | undefined>): Promise<T> {
  if (!okxConfigured()) throw new Error("OnchainOS keys are not configured on the server");
  const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)])).toString();
  const full = qs ? `${path}?${qs}` : path;
  return withRetry(async () => {
    await pace("okx", OKX_RPS);
    const ts = new Date().toISOString();
    const e = env();
    const sign = createHmac("sha256", e.OKX_SECRET_KEY!).update(ts + "GET" + full).digest("base64");
    const r = await fetch(BASE + full, {
      headers: { "OK-ACCESS-KEY": e.OKX_API_KEY!, "OK-ACCESS-SIGN": sign, "OK-ACCESS-TIMESTAMP": ts, "OK-ACCESS-PASSPHRASE": e.OKX_API_PASSPHRASE!, ...(e.OKX_PROJECT_ID ? { "OK-ACCESS-PROJECT": e.OKX_PROJECT_ID } : {}) },
    });
    const j = (await r.json().catch(() => ({}))) as { code?: string; msg?: string; data?: T };
    if (r.status === 429) throw new Error("429 rate limited by OnchainOS");
    if (r.status >= 500) throw new Error(`${r.status} OnchainOS server error`);
    if (j.code !== "0") throw new Error(`OnchainOS ${j.code ?? r.status}: ${j.msg ?? "error"}`);
    return j.data as T;
  });
}

// ------------------------------------------------------------------ history (spec 7; Ethereum and Solana, analysis only)

/** The API rejects windows much longer than about 75 days (checked 2026-12-03: 75 days answered, 89 days refused). */
export const HISTORY_CHUNK_DAYS = 60;

interface DexRecord {
  amount: string;
  chainIndex: string;
  price: string;
  pnlUsd?: string;
  time: string; // ms
  tokenContractAddress: string;
  tokenSymbol: string;
  type: string; // 1 buy, 2 sell, 3 transfer in, 4 transfer out
  valueUsd: string;
  marketCap?: string;
}

export const OKX_DECODER = { name: "okx-dex-history", version: "1" };

/** One page of OnchainOS DEX history, normalised. Records carry no transaction hash, so the idempotency key is a hash
 * of the record itself. */
export async function historyPage(chain: Chain, address: string, beginMs: number, endMs: number, cursor?: string) {
  const data = await okxGet<{ cursor: string; transactionList: DexRecord[] }>("/api/v6/dex/market/portfolio/dex-history", {
    chainIndex: CHAIN_INDEX[chain],
    walletAddress: address,
    begin: beginMs,
    end: endMs,
    limit: 100,
    cursor,
  });
  const list = data?.transactionList ?? [];
  const events = list.map((r) => normalizeRecord(chain, address, r));
  return { events, cursor: data?.cursor || null, raw: list.length };
}

function normalizeRecord(chain: Chain, wallet: string, r: DexRecord): NormalizedEvent {
  const h = createHash("sha256").update(JSON.stringify([r.time, r.tokenContractAddress, r.type, r.amount, r.valueUsd])).digest("hex").slice(0, 32);
  const assetId = `${chain}:${chain === "solana" ? r.tokenContractAddress : r.tokenContractAddress.toLowerCase()}`;
  const token = { assetId, symbol: r.tokenSymbol, decimals: null, rawAmount: null, normalizedAmount: r.amount, usdValue: r.valueUsd, priceTimestamp: Math.floor(Number(r.time) / 1000), priceSource: "okx:dex-history", valuationStatus: "priced" as const };
  const usd = { assetId: "usd:quote", symbol: "USD value (quote leg not reported)", decimals: null, rawAmount: null, normalizedAmount: r.valueUsd, usdValue: r.valueUsd, priceSource: "okx:dex-history", valuationStatus: "estimated" as const };
  const t = r.type;
  const base = {
    id: `${chain}:okx:${h}:0`,
    walletAddress: chain === "solana" ? wallet : wallet.toLowerCase(),
    chain,
    txHash: null,
    blockTimestamp: Math.floor(Number(r.time) / 1000),
    eventIndex: 0,
    status: "success" as const,
    rawReference: `okx:dex-history:${h}`,
    decoderName: OKX_DECODER.name,
    decoderVersion: OKX_DECODER.version,
    feePaidBy: "unknown" as const,
    metadata: { okxType: t, okxPrice: r.price, okxPnlUsd: r.pnlUsd ?? null, feeReported: false },
  };
  if (t === "1") return { ...base, eventType: "SWAP", direction: "in", assetIn: token, assetOut: usd, confidence: "medium", classificationStatus: "partially_classified", protocolName: "DEX (provider-reported)" };
  if (t === "2") return { ...base, eventType: "SWAP", direction: "out", assetOut: token, assetIn: usd, confidence: "medium", classificationStatus: "partially_classified", protocolName: "DEX (provider-reported)" };
  if (t === "3") return { ...base, eventType: "TOKEN_TRANSFER", direction: "in", assetIn: token, confidence: "medium", classificationStatus: "classified" };
  if (t === "4") return { ...base, eventType: "TOKEN_TRANSFER", direction: "out", assetOut: token, confidence: "medium", classificationStatus: "classified" };
  return { ...base, eventType: "UNKNOWN", confidence: "low", classificationStatus: "unknown" };
}

// ------------------------------------------------------------------ prices

/** Daily closes for one token from OnchainOS candles: [dayStartUnixSeconds, close][] (oldest first). */
export async function dailyCloses(chain: Chain, token: string, fromSec: number, toSec: number): Promise<[number, string][]> {
  const out = new Map<number, string>();
  let after = (toSec + 86_400) * 1000;
  for (let i = 0; i < 6 && after / 1000 > fromSec; i++) {
    const rows = await okxGet<string[][]>("/api/v6/dex/market/candles", { chainIndex: CHAIN_INDEX[chain], tokenContractAddress: token, bar: "1D", limit: 299, after });
    if (!rows?.length) break;
    for (const r of rows) out.set(Math.floor(Number(r[0]) / 1000), r[4]);
    const oldest = Math.min(...rows.map((r) => Number(r[0])));
    if (oldest >= after) break;
    after = oldest;
  }
  return [...out.entries()].filter(([t]) => t >= fromSec - 86_400 && t <= toSec + 86_400).sort((a, b) => a[0] - b[0]);
}

export const rawToDecimal = fromRaw;
