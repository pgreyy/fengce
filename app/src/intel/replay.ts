// Historical policy replay (spec 11.1), following FengceGuardV3 and FengceRulesV3 as deployed, not the spec wording:
//   - max per buy: refuse (reason 1) any USDT0 swap, send or approval whose amount is above the cap (NAND #2:
//     amount > cap AND token is USDT0);
//   - Tilt-shield, buys only (a decoded swap paying USDT0): if the latch is set and the cooldown has not passed, refuse
//     (reason 5); otherwise advance the counter for the UTC half hour (pin N = tiltAfter - 1: it refuses the
//     tiltAfter-th buy, which trips the latch); a buy at least 3x the usual buy (after 3 buys) also trips it; the buy that
//     trips it is allowed;
//   - a refused transaction reverts entirely: no state changes; an allowed buy updates the usual size
//     (usual = (3 * usual + amount) / 4, integer) and the buy count.
// Chronological, using only what was known before each event. Calls the guard cannot decode are reported as
// unevaluable, never guessed.
import { keccak256, toHex } from "viem";
import { D } from "./num";
import { QUOTE_ASSETS } from "./accounting";
import type { NormalizedEvent } from "./types";

export const REPLAY_VERSION = "replay-1 (guard v3 semantics)";
const USDT0 = "xlayer:0x779ded0c9e1022225f8e0630b35a9b54be713736";
const WINDOW = 1800;
const SWAP_ROUTER = "Uniswap V3 SwapRouter02";

export interface ReplayParams {
  maxPerBuyUsdt0: string;
  tiltOn: boolean;
  tiltAfter: number;
  tiltCooldownHours: number;
  tiltMultX10?: number; // 30 in the app
}

export interface TiltState {
  count: number;
  countIdx: number;
  latched: boolean;
  trippedAt: number;
  usual: string; // USDT0 base units
  buysSeen: number;
}

export interface TraceEntry {
  eventIds: string[];
  txHash: string | null;
  at: number;
  chain: string;
  action: string;
  amountUsdt0: string | null;
  decision: "allowed" | "refused" | "unevaluable" | "not_applicable";
  code: number | null;
  reason: string;
  tripped: boolean;
  stateAfter: TiltState;
  illustrative: boolean;
}

export interface ReplayResult {
  runId: string;
  version: string;
  params: ReplayParams;
  scope: "xlayer" | "all-chains-illustrative";
  period: { from: number | null; to: number | null };
  counts: { evaluated: number; allowed: number; refused: number; unevaluable: number; notApplicable: number; refusedByMaxPerBuy: number; refusedByTilt: number; trips: number };
  trace: TraceEntry[];
  /** estimate, not a prevented loss: USD value of the buys the policy would have refused */
  refusedBuyUsd: string;
  assumptions: string[];
  unsupported: string[];
}

type Call = { kind: "buy" | "usdt0-out" | "other"; amount: bigint | null; label: string; unevaluable?: string };

/** The calls guard v3 would check for one transaction's events, in a stable order. */
function callsOf(evs: NormalizedEvent[], illustrative: boolean): { calls: Call[]; skip?: string } {
  const e0 = evs[0];
  if (evs.every((e) => e.status === "failed")) return { calls: [], skip: "failed on chain: nothing executed" };
  const calls: Call[] = [];
  for (const e of evs) {
    if (e.eventType === "SMART_ACCOUNT_CONFIG_CHANGE") continue;
    if (e.eventType === "SWAP" && e.assetOut) {
      if (e.chain !== "xlayer") {
        if (!illustrative) continue;
        const isBuy = QUOTE_ASSETS.has(e.assetOut.assetId);
        const usd = e.assetOut.usdValue ?? e.assetIn?.usdValue;
        calls.push({ kind: isBuy ? "buy" : "other", amount: usd ? BigInt(D(usd).mul(1e6).toFixed(0)) : null, label: `${e.chain} ${isBuy ? "buy" : "swap"} (as if paid in USDT0)` });
        continue;
      }
      if (e.protocolName !== SWAP_ROUTER) {
        calls.push({ kind: "other", amount: null, label: "swap", unevaluable: `swap through ${e.protocolName ?? "an unknown router"}: guard v3 decodes swaps only through SwapRouter02; this call is refused as unsupported unless its target is allowlisted` });
        continue;
      }
      const paysUsdt0 = e.assetOut.assetId === USDT0;
      calls.push({ kind: paysUsdt0 ? "buy" : "other", amount: e.assetOut.rawAmount ? BigInt(e.assetOut.rawAmount) : null, label: paysUsdt0 ? `buy ${e.assetIn?.symbol ?? ""} with ${e.assetOut.normalizedAmount} USDT0` : `swap ${e.assetOut.symbol} for ${e.assetIn?.symbol ?? "?"}` });
      continue;
    }
    if (e.chain !== "xlayer") continue;
    if ((e.eventType === "TOKEN_TRANSFER" && e.direction === "out") || e.eventType === "APPROVAL_GRANTED") {
      const usdt0 = e.assetOut?.assetId === USDT0;
      calls.push({ kind: usdt0 ? "usdt0-out" : "other", amount: e.assetOut?.rawAmount ? BigInt(e.assetOut.rawAmount) : null, label: `${e.eventType === "APPROVAL_GRANTED" ? "approve" : "send"} ${e.assetOut?.normalizedAmount ?? ""} ${e.assetOut?.symbol ?? ""}` });
      continue;
    }
    if (e.eventType === "CONTRACT_INTERACTION" && !e.metadata?.multiSend) {
      calls.push({ kind: "other", amount: null, label: `call ${String(e.metadata?.selector ?? "")} on ${e.counterparty ?? "?"}`, unevaluable: "a call guard v3 cannot decode is refused as unsupported unless the target and selector are allowlisted; the allowlist is not part of this policy" });
    }
  }
  if (!calls.length) return { calls, skip: e0.direction === "in" ? "received: not an action of the wallet" : evs.some((e) => e.eventType === "SMART_ACCOUNT_CONFIG_CHANGE") ? "configuration change: goes through the guard's timelock, not the policy" : "no checked call" };
  return { calls };
}

export function replay(events: NormalizedEvent[], params: ReplayParams, scope: ReplayResult["scope"] = "xlayer"): ReplayResult {
  const illustrative = scope === "all-chains-illustrative";
  const cap = BigInt(D(params.maxPerBuyUsdt0).mul(1e6).toFixed(0));
  const N = params.tiltAfter - 1;
  const mult = BigInt(params.tiltMultX10 ?? 30);
  const cooldown = Math.round(params.tiltCooldownHours * 3600);
  let st: TiltState = { count: 0, countIdx: -1, latched: false, trippedAt: 0, usual: "0", buysSeen: 0 };

  // group by transaction (OnchainOS records have no hash: one record, one transaction)
  const inScope = events.filter((e) => illustrative || e.chain === "xlayer").sort((a, b) => a.blockTimestamp - b.blockTimestamp || a.id.localeCompare(b.id));
  const groups = new Map<string, NormalizedEvent[]>();
  for (const e of inScope) {
    const g = e.txHash ? `${e.chain}:${e.txHash}` : e.id;
    groups.set(g, [...(groups.get(g) ?? []), e]);
  }
  const trace: TraceEntry[] = [];
  const c = { evaluated: 0, allowed: 0, refused: 0, unevaluable: 0, notApplicable: 0, refusedByMaxPerBuy: 0, refusedByTilt: 0, trips: 0 };
  let refusedUsd = D(0);

  for (const evs of groups.values()) {
    const at = evs[0].blockTimestamp;
    const { calls, skip } = callsOf(evs, illustrative);
    const base = { eventIds: evs.map((e) => e.id), txHash: evs[0].txHash, at, chain: evs[0].chain, illustrative: evs[0].chain !== "xlayer" };
    if (skip) {
      c.notApplicable++;
      trace.push({ ...base, action: evs.map((e) => e.eventType.toLowerCase()).join(", "), amountUsdt0: null, decision: "not_applicable", code: null, reason: skip, tripped: false, stateAfter: st });
      continue;
    }
    const un = calls.find((x) => x.unevaluable);
    if (un) {
      c.unevaluable++;
      trace.push({ ...base, action: un.label, amountUsdt0: null, decision: "unevaluable", code: null, reason: un.unevaluable!, tripped: false, stateAfter: st });
      continue;
    }
    c.evaluated++;
    let next: TiltState = { ...st };
    let refused: { code: number; reason: string } | null = null;
    let tripped = false;
    let label = calls.map((x) => x.label).join(" + ");
    let amountShown: bigint | null = null;
    for (const call of calls) {
      if (call.kind === "other") continue;
      if (call.amount === null) {
        refused = null;
        label += " (amount unknown)";
        continue;
      }
      amountShown = call.amount;
      if (call.amount > cap) {
        refused = { code: 1, reason: `amount ${D(call.amount.toString()).div(1e6).toFixed()} USDT0 is above the ${params.maxPerBuyUsdt0} USDT0 cap` };
        break;
      }
      if (call.kind !== "buy" || !params.tiltOn) continue;
      const usual = BigInt(next.usual);
      const big = mult !== 0n && next.buysSeen >= 3 && call.amount * 10n >= usual * mult;
      const cooled = next.trippedAt !== 0 && at >= next.trippedAt + cooldown;
      if (next.latched && !cooled) {
        refused = { code: 5, reason: `Tilt-shield paused since ${new Date(next.trippedAt * 1000).toISOString()}, resumes ${new Date((next.trippedAt + cooldown) * 1000).toISOString()}` };
        break;
      }
      if (cooled) next = { ...next, latched: false, trippedAt: 0 };
      const idx = Math.floor(at / WINDOW);
      const cur = idx === next.countIdx ? next.count : 0;
      let trip = big;
      if (cur + 1 > N) trip = true;
      else next = { ...next, count: cur + 1, countIdx: idx };
      if (trip) {
        next = { ...next, latched: true, trippedAt: at };
        tripped = true;
      }
      next = { ...next, usual: (next.buysSeen === 0 ? call.amount : (usual * 3n + call.amount) / 4n).toString(), buysSeen: next.buysSeen + 1 };
    }
    if (refused) {
      c.refused++;
      if (refused.code === 1) c.refusedByMaxPerBuy++;
      else c.refusedByTilt++;
      const usd = evs.map((e) => e.assetOut?.usdValue).find(Boolean);
      if (usd) refusedUsd = refusedUsd.add(D(usd));
      trace.push({ ...base, action: label, amountUsdt0: amountShown !== null ? D(amountShown.toString()).div(1e6).toFixed() : null, decision: "refused", code: refused.code, reason: refused.reason, tripped: false, stateAfter: st });
      continue; // blocked: state unchanged
    }
    st = next;
    c.allowed++;
    if (tripped) c.trips++;
    trace.push({ ...base, action: label, amountUsdt0: amountShown !== null ? D(amountShown.toString()).div(1e6).toFixed() : null, decision: "allowed", code: null, reason: tripped ? "allowed; this buy tripped Tilt-shield, later buys pause" : "within the limits", tripped, stateAfter: st });
  }
  const times = trace.map((t) => t.at);
  const runId = keccak256(toHex(JSON.stringify({ v: REPLAY_VERSION, params, scope, ids: trace.map((t) => t.eventIds[0]) }))).slice(0, 18);
  return {
    runId,
    version: REPLAY_VERSION,
    params,
    scope,
    period: { from: times.length ? Math.min(...times) : null, to: times.length ? Math.max(...times) : null },
    counts: c,
    trace,
    refusedBuyUsd: refusedUsd.toFixed(2),
    assumptions: [
      "Each historical transaction is replayed as if sent from a Safe running guard v3 with these values from the start of the period",
      "Earlier refusals change later state exactly as on chain: a refused transaction changes nothing",
      "Trades the wallet might have made instead of a refused one are unknown and not simulated",
      ...(illustrative ? ["Ethereum and Solana buys are replayed as if paid in USDT0 at their USD value: illustrative, never enforced"] : []),
    ],
    unsupported: ["Quiet hours, hold lock, trades per hour and agent caps are not part of this policy and are not replayed"],
  };
}
