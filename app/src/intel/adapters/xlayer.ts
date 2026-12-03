// X Layer adapter: reads one transaction and its receipt from the public X Layer endpoints and turns what it did for one
// wallet into canonical events (spec 7.3). Runs in the browser and in Node. Requests are paced per endpoint (limiter.ts).
import { createPublicClient, custom, decodeEventLog, decodeFunctionData, formatUnits, getAddress, parseAbi, toEventSelector, type Abi, type Address, type Hex, type Log } from "viem";
import { FengceGuardArtifact } from "@fengce/sdk";
import { RPCS } from "../../lib/chain";
import { ABIS, ENGINE, TOKENS } from "../../fengce/engine";
import m2 from "../../../../deployments/m2-demo-xlayer-196.json";
import { pace, withRetry, XLAYER_RPS } from "../limiter";
import { fromRaw } from "../num";
import type { AssetAmount, NormalizedEvent } from "../types";

export const XLAYER_DECODER = { name: "xlayer-receipt", version: "2" };
const GUARDS = new Set([ENGINE.guard.toLowerCase(), String((m2 as { guard?: string }).guard ?? "").toLowerCase()]);
const guardAbi = [...(FengceGuardArtifact.abi as unknown as Abi), ...parseAbi(["event Refused(address indexed safe, address indexed by, uint8 indexed reason, address to, bytes32 dataHash)", "event RulesSet(address indexed safe)", "event AgentCapSet(address indexed safe, address indexed module, address indexed agent, bool on, uint256 perDay)", "event Alarm(address indexed safe, uint8 indexed code, bytes32 ref)"])] as Abi;

let rr = 0;
/** One JSON-RPC request, round-robin over the endpoints, paced at XLAYER_RPS each, retried with backoff. */
async function rpc(method: string, params: unknown[]): Promise<unknown> {
  return withRetry(async () => {
    const url = RPCS[rr++ % RPCS.length];
    await pace(url, XLAYER_RPS);
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    if (r.status === 429) throw new Error("429 rate limited");
    if (r.status >= 500) throw new Error(`${r.status} from ${url}`);
    const j = (await r.json()) as { result?: unknown; error?: { message: string } };
    if (j.error) throw new Error(j.error.message);
    return j.result;
  });
}

export const xclient = createPublicClient({ transport: custom({ request: ({ method, params }) => rpc(method, params as unknown[]) }) });

// ------------------------------------------------------------------ token metadata and block times (cached)

const erc20 = parseAbi(["function decimals() view returns (uint8)", "function symbol() view returns (string)"]);
const meta = new Map<string, Promise<{ decimals: number | null; symbol: string }>>();
export function tokenMeta(token: string) {
  const k = token.toLowerCase();
  const known = Object.values(TOKENS).find((t) => t.address.toLowerCase() === k);
  if (known) return Promise.resolve({ decimals: known.decimals as number | null, symbol: known.symbol as string });
  if (!meta.has(k)) {
    meta.set(
      k,
      (async () => {
        const [d, s] = await Promise.all([
          xclient.readContract({ address: token as Address, abi: erc20, functionName: "decimals" }).then(Number).catch(() => null),
          xclient.readContract({ address: token as Address, abi: erc20, functionName: "symbol" }).catch(() => "?"),
        ]);
        return { decimals: d, symbol: String(s).slice(0, 16) };
      })(),
    );
  }
  return meta.get(k)!;
}

const times = new Map<bigint, Promise<number>>();
export function blockTime(n: bigint) {
  if (!times.has(n)) times.set(n, xclient.getBlock({ blockNumber: n }).then((b) => Number(b.timestamp)));
  return times.get(n)!;
}

/** The first block at or after `ts` (binary search over block timestamps, about 25 reads). */
export async function blockAtTime(ts: number): Promise<bigint> {
  let hi = await xclient.getBlockNumber();
  if ((await blockTime(hi)) < ts) return hi;
  let lo = 0n;
  while (hi - lo > 1n) {
    const mid = (lo + hi) / 2n;
    if ((await blockTime(mid)) < ts) lo = mid;
    else hi = mid;
  }
  return hi;
}

// ------------------------------------------------------------------ decoding

const T_TRANSFER = toEventSelector("Transfer(address,address,uint256)");
const T_APPROVAL = toEventSelector("Approval(address,address,uint256)");
const T_EXEC_FAIL = toEventSelector("ExecutionFailure(bytes32,uint256)");
const SAFE_CONFIG = parseAbi([
  "event AddedOwner(address indexed owner)",
  "event RemovedOwner(address indexed owner)",
  "event ChangedThreshold(uint256 threshold)",
  "event EnabledModule(address indexed module)",
  "event DisabledModule(address indexed module)",
  "event ChangedGuard(address indexed guard)",
  "event ChangedModuleGuard(address indexed moduleGuard)",
  "event ChangedFallbackHandler(address indexed handler)",
]);
const CONFIG_TOPICS = new Map(SAFE_CONFIG.map((e) => [toEventSelector(e), e.name]));

/** Routers the decoder names (only ones seen in wallet data so far). */
const ROUTERS: Record<string, string> = { [ENGINE.router.toLowerCase()]: "Uniswap V3 SwapRouter02" };
const NATIVE = "xlayer:native";

async function amount(token: string, raw: bigint): Promise<AssetAmount> {
  const m = await tokenMeta(token);
  return {
    assetId: `xlayer:${token.toLowerCase()}`,
    symbol: m.symbol,
    decimals: m.decimals,
    rawAmount: raw.toString(),
    normalizedAmount: m.decimals == null ? raw.toString() : fromRaw(raw, m.decimals),
    valuationStatus: "unpriced",
  };
}
const native = (raw: bigint): AssetAmount => ({ assetId: NATIVE, symbol: "OKB", decimals: 18, rawAmount: raw.toString(), normalizedAmount: fromRaw(raw, 18), valuationStatus: "unpriced" });

/** Every canonical event transaction `hash` produced for `wallet`. */
export async function normalizeTx(hash: Hex, wallet: string): Promise<NormalizedEvent[]> {
  const w = wallet.toLowerCase();
  const [tx, rc] = await Promise.all([xclient.getTransaction({ hash }), xclient.getTransactionReceipt({ hash })]);
  const ts = await blockTime(rc.blockNumber);
  const logs = rc.logs as Log[];
  const failed = rc.status !== "success" || logs.some((l) => l.address.toLowerCase() === w && l.topics[0] === T_EXEC_FAIL);
  const status = failed ? ("failed" as const) : ("success" as const);
  const from = tx.from.toLowerCase();
  const to = (tx.to ?? "").toLowerCase();
  const feeRaw = rc.gasUsed * (rc.effectiveGasPrice ?? tx.gasPrice ?? 0n);
  const walletPaysFee = from === w;
  const base = {
    walletAddress: w,
    chain: "xlayer" as const,
    chainId: 196,
    txHash: hash,
    blockNumber: Number(rc.blockNumber),
    blockTimestamp: ts,
    status,
    rawReference: `xlayer:receipt:${hash}`,
    decoderName: XLAYER_DECODER.name,
    decoderVersion: XLAYER_DECODER.version,
    contractOrProgram: to || undefined,
    feePaidBy: walletPaysFee ? ("wallet" as const) : ("other" as const),
  };
  const out: Omit<NormalizedEvent, "id" | "eventIndex">[] = [];

  // token and native movements of this wallet
  const moves: { dir: "in" | "out"; token: string | null; raw: bigint; other: string }[] = [];
  if (!failed) {
    for (const l of logs) {
      if (l.topics[0] !== T_TRANSFER || l.topics.length !== 3) continue;
      const f = `0x${l.topics[1]!.slice(26)}`.toLowerCase();
      const t = `0x${l.topics[2]!.slice(26)}`.toLowerCase();
      const v = BigInt(l.data);
      if (f === w && t !== w) moves.push({ dir: "out", token: l.address.toLowerCase(), raw: v, other: t });
      else if (t === w && f !== w) moves.push({ dir: "in", token: l.address.toLowerCase(), raw: v, other: f });
    }
    if (tx.value > 0n && from === w) moves.push({ dir: "out", token: null, raw: tx.value, other: to });
    if (tx.value > 0n && to === w && from !== w) moves.push({ dir: "in", token: null, raw: tx.value, other: from });
  }
  const outs = moves.filter((m) => m.dir === "out");
  const ins = moves.filter((m) => m.dir === "in");
  const key = (m: { token: string | null }) => m.token ?? "native";
  // a router is named when the transaction is sent to it, it emits a log, it moved tokens, or (Safe and MultiSend
  // batches) its address appears in the calldata
  const input = (tx.input ?? "0x").toLowerCase();
  const router =
    ROUTERS[to] ??
    logs.map((l) => ROUTERS[l.address.toLowerCase()]).find(Boolean) ??
    (moves.some((m) => ROUTERS[m.other]) ? ROUTERS[moves.find((m) => ROUTERS[m.other])!.other] : undefined) ??
    Object.entries(ROUTERS).find(([a]) => input.includes(a.slice(2)))?.[1];
  const asAmount = (m: { token: string | null; raw: bigint }) => (m.token ? amount(m.token, m.raw) : Promise.resolve(native(m.raw)));

  if (outs.length && ins.length && key(outs[0]) !== key(ins[ins.length - 1])) {
    // one logical trade: sum the legs per side for the main token, keep the rest as metadata
    const outTok = key(outs[0]);
    const inTok = key(ins[ins.length - 1]);
    const sumOut = outs.filter((m) => key(m) === outTok).reduce((a, m) => a + m.raw, 0n);
    const sumIn = ins.filter((m) => key(m) === inTok).reduce((a, m) => a + m.raw, 0n);
    const extra = moves.filter((m) => key(m) !== outTok && key(m) !== inTok).length;
    out.push({
      ...base,
      eventType: "SWAP",
      direction: "self",
      assetOut: await asAmount({ token: outs[0].token, raw: sumOut }),
      assetIn: await asAmount({ token: ins[ins.length - 1].token, raw: sumIn }),
      protocolName: router ?? "unknown DEX",
      confidence: router ? "high" : "medium",
      classificationStatus: extra ? "partially_classified" : "classified",
      metadata: { legs: moves.length, extraLegs: extra },
    });
  } else {
    for (const m of moves) {
      out.push({
        ...base,
        eventType: m.token ? "TOKEN_TRANSFER" : "NATIVE_TRANSFER",
        direction: m.dir,
        counterparty: m.other,
        fromAddress: m.dir === "out" ? w : m.other,
        toAddress: m.dir === "out" ? m.other : w,
        ...(m.dir === "in" ? { assetIn: await asAmount(m) } : { assetOut: await asAmount(m) }),
        confidence: "high",
        classificationStatus: "classified",
        metadata: {},
      });
    }
  }

  // approvals granted or revoked by this wallet
  for (const l of logs) {
    if (l.topics[0] !== T_APPROVAL || l.topics.length !== 3) continue;
    if (`0x${l.topics[1]!.slice(26)}`.toLowerCase() !== w) continue;
    const v = BigInt(l.data);
    const spender = `0x${l.topics[2]!.slice(26)}`.toLowerCase();
    out.push({ ...base, eventType: v === 0n ? "APPROVAL_REVOKED" : "APPROVAL_GRANTED", counterparty: spender, assetOut: await amount(l.address, v), confidence: "high", classificationStatus: "classified", metadata: { spender, unlimited: v >= 2n ** 255n } });
  }

  // smart-account configuration changes emitted by this wallet (Safe events) or by a Fengce guard for it
  for (const l of logs) {
    const name = l.address.toLowerCase() === w ? CONFIG_TOPICS.get(l.topics[0] as Hex) : undefined;
    if (name) out.push({ ...base, eventType: "SMART_ACCOUNT_CONFIG_CHANGE", confidence: "high", classificationStatus: "classified", metadata: { event: name } });
  }

  // Fengce guard events about this wallet (limits installed, changes scheduled or applied, rules set)
  for (const l of logs) {
    if (!GUARDS.has(l.address.toLowerCase()) || (l.topics[1] ?? "").toLowerCase() !== `0x${w.slice(2).padStart(64, "0")}`) continue;
    let name = "guard event";
    try {
      name = (decodeEventLog({ abi: guardAbi, data: l.data, topics: l.topics }) as { eventName: string }).eventName;
    } catch {
      /* unknown guard event */
    }
    out.push({ ...base, eventType: "SMART_ACCOUNT_CONFIG_CHANGE", protocolName: "Fengce guard", confidence: "high", classificationStatus: "classified", metadata: { event: name } });
  }

  // a Safe executing a call that moved nothing: name the inner target and selector
  if (!out.length && to === w) {
    try {
      const d = decodeFunctionData({ abi: ABIS.safe, data: tx.input });
      if (d.functionName === "execTransaction") {
        const [innerTo, , innerData] = d.args as unknown as [Address, bigint, Hex];
        out.push({ ...base, eventType: "CONTRACT_INTERACTION", counterparty: innerTo.toLowerCase(), confidence: "high", classificationStatus: "classified", metadata: { via: "Safe execTransaction", selector: innerData.slice(0, 10), multiSend: innerTo.toLowerCase() === ENGINE.multiSendCallOnly.toLowerCase() } });
      }
    } catch {
      /* not a Safe call */
    }
  }

  if (!out.length) {
    const isContractCall = from === w && tx.input && tx.input !== "0x";
    out.push({ ...base, eventType: isContractCall ? "CONTRACT_INTERACTION" : "UNKNOWN", counterparty: to || undefined, confidence: isContractCall ? "medium" : "low", classificationStatus: isContractCall ? "classified" : "unknown", metadata: { selector: (tx.input ?? "0x").slice(0, 10) } });
  }

  // the network fee is attached once, to the first event, and only when this wallet paid it
  if (walletPaysFee && out.length) out[0] = { ...out[0], fee: native(feeRaw) };
  return out.map((e, i) => ({ ...e, id: `xlayer:${hash.toLowerCase()}:${i}`, eventIndex: i }));
}

/** True if `address` is a Safe (has code and answers nonce()). */
export async function isSafe(address: Address): Promise<boolean> {
  const code = await xclient.getCode({ address });
  if (!code || code === "0x") return false;
  return xclient
    .readContract({ address, abi: parseAbi(["function nonce() view returns (uint256)"]), functionName: "nonce" })
    .then(() => true)
    .catch(() => false);
}

export const fmtUnits = formatUnits;
export const checksum = (a: string) => getAddress(a);
export { decodeEventLog };
