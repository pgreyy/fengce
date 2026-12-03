// Monitoring and learning, thin (spec 16): trigger counts from the Safe's activity, baseline drift from the ledger, and
// suggested changes with reasons. Nothing is applied: every change needs the owner's signature, and loosening waits for
// the guard's timelock.
import type { Ledger } from "./accounting";
import { D, median } from "./num";

export const MONITOR_VERSION = "monitor-1";

/** A row of the app's activity view (fengce/chainActivity.ts ActivityRow), reduced. */
export interface ActivityLike {
  time: number | null;
  ok: boolean | null;
  result: string;
  reason: string;
  source: string;
}

export interface Monitoring {
  version: string;
  window: { from: number; to: number };
  counts: { allowed: number; refused: number; byReason: Record<string, number> };
  drift: { recentMedianBuy: string | null; baselineMedianBuy: string | null; ratio: string | null; recentBuys: number; baselineBuys: number };
  suggestions: { direction: "tighter" | "looser"; what: string; why: string; how: string }[];
}

export function monitor(rows: ActivityLike[], ledger: Ledger, cap: string | null, now: number): Monitoring {
  const from = now - 30 * 86_400;
  const recent = rows.filter((r) => r.time === null || r.time >= from);
  const byReason: Record<string, number> = {};
  let allowed = 0,
    refused = 0;
  for (const r of recent) {
    if (r.ok === true) allowed++;
    if (r.ok === false) {
      refused++;
      const k = r.reason || r.result;
      byReason[k] = (byReason[k] ?? 0) + 1;
    }
  }
  const r7 = ledger.buys.filter((b) => b.at >= now - 7 * 86_400);
  const base = ledger.buys.filter((b) => b.at < now - 7 * 86_400 && b.at >= now - 37 * 86_400);
  const mR = median(r7.map((b) => b.usd));
  const mB = median(base.map((b) => b.usd));
  const ratio = mR && mB && mB.gt(0) ? mR.div(mB) : null;
  const suggestions: Monitoring["suggestions"] = [];
  if (ratio && r7.length >= 5 && base.length >= 5 && ratio.gte(1.5)) suggestions.push({ direction: "tighter", what: "Lower max per buy", why: `Your median buy this week (${mR!.toDecimalPlaces(2).toFixed()} USD) is ${ratio.toDecimalPlaces(2).toFixed()}x the previous 30 days`, how: "A lower cap applies at once" });
  const capRefusals = Object.entries(byReason).filter(([k]) => /max per buy|cap|reason 1|CIRCUIT/i.test(k)).reduce((a, [, n]) => a + n, 0);
  if (cap && capRefusals >= 3) suggestions.push({ direction: "looser", what: "Raise max per buy", why: `${capRefusals} refusals at the ${cap} USDT0 cap in 30 days: it may be below your normal activity`, how: "Raising it is scheduled and applies after 1 day (7 with a partner, unless they approve)" });
  if (ratio && r7.length >= 5 && base.length >= 5 && ratio.lte(D(0.5)) && cap) suggestions.push({ direction: "tighter", what: "Lower max per buy to match smaller buys", why: `Your median buy fell to ${ratio.toDecimalPlaces(2).toFixed()}x the previous 30 days`, how: "Applies at once" });
  return {
    version: MONITOR_VERSION,
    window: { from, to: now },
    counts: { allowed, refused, byReason },
    drift: { recentMedianBuy: mR?.toDecimalPlaces(4).toFixed() ?? null, baselineMedianBuy: mB?.toDecimalPlaces(4).toFixed() ?? null, ratio: ratio?.toDecimalPlaces(2).toFixed() ?? null, recentBuys: r7.length, baselineBuys: base.length },
    suggestions,
  };
}
