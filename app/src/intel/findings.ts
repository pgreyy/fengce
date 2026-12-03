// Behaviour findings (spec 9.2 A, B, C) as structured objects (spec 9.7). Observable patterns only: no claims about
// emotion or intent. Under the minimum sample the finding says "insufficient evidence".
import type { Buy, Disposal, Ledger } from "./accounting";
import { D, median, type Dec } from "./num";
import type { BehaviourFinding } from "./types";

export const FINDINGS_VERSION = "findings-1";
const MIN_GROUP = 5; // spec 9.6: fewer than 5 comparable observations, no claim

function strength(n: number): BehaviourFinding["evidenceStrength"] {
  if (n < MIN_GROUP) return "insufficient";
  if (n < 10) return "low";
  if (n < 30) return "medium";
  return "high";
}
const ratioSeverity = (r: Dec | null): BehaviourFinding["severity"] => (!r ? "info" : r.gte(2) ? "high" : r.gte(1.5) ? "medium" : r.gt(1.2) ? "low" : "info");
const r2 = (d: Dec | null) => (d ? Number(d.toDecimalPlaces(2).toFixed()) : "n/a");

/** The last close strictly before `t`, if any. */
function lastCloseBefore(closes: Disposal[], t: number): Disposal | null {
  let best: Disposal | null = null;
  for (const c of closes) if (c.at < t && (!best || c.at > best.at)) best = c;
  return best;
}

export function computeFindings(ledger: Ledger, wallet: string, now: number): BehaviourFinding[] {
  const closes = ledger.disposals.filter((d) => d.matchedQty.gt(0) && !d.realizedPnl.isZero()).sort((a, b) => a.at - b.at);
  const buys = [...ledger.buys].sort((a, b) => a.at - b.at);
  const span = (xs: { at: number }[]) => ({ periodStart: xs.length ? xs[0].at : null, periodEnd: xs.length ? xs[xs.length - 1].at : null });
  const common = { walletAddress: wallet, profile: "trader" as const, methodologyVersion: FINDINGS_VERSION, createdAt: now };
  const out: BehaviourFinding[] = [];

  // A. post-loss position size escalation
  {
    const afterLoss: Buy[] = [];
    const afterOther: Buy[] = [];
    for (const b of buys) {
      const c = lastCloseBefore(closes, b.at);
      if (!c) continue;
      (c.realizedPnl.lt(0) ? afterLoss : afterOther).push(b);
    }
    const n = Math.min(afterLoss.length, afterOther.length);
    const mL = median(afterLoss.map((b) => b.usd));
    const mO = median(afterOther.map((b) => b.usd));
    const ratio = mL && mO && mO.gt(0) ? mL.div(mO) : null;
    const ok = n >= MIN_GROUP && ratio !== null;
    const up = afterLoss.filter((b) => mO && b.usd.gt(mO));
    out.push({
      ...common,
      ...span([...afterLoss, ...afterOther]),
      id: "trader.post_loss_size",
      category: "post_loss_size_escalation",
      title: "Buy size after a losing close",
      descriptionKey: ok ? "post_loss_size.result" : "post_loss_size.insufficient",
      severity: ok ? ratioSeverity(ratio) : "info",
      evidenceStrength: strength(n),
      sampleSize: afterLoss.length + afterOther.length,
      observedMetrics: { buysAfterLoss: afterLoss.length, medianBuyAfterLossUsd: r2(mL), sizeRatio: r2(ratio), buysAboveBaseline: up.length },
      baselineMetrics: { buysAfterNonLoss: afterOther.length, medianBuyAfterNonLossUsd: r2(mO) },
      supportingEventIds: (ok ? up : afterLoss).map((b) => b.eventId).slice(0, 50),
      limitations: ["Compares buys across all assets and chains in the data; position sizes of unlike strategies may not be comparable", "A buy is matched to the most recent close before it, on any asset"],
      recommendedPolicyTypes: ok && ratio && ratio.gt(1.2) ? ["max_per_buy", "tilt_shield"] : [],
      analysisOnly: false,
    });
  }

  // B. trading frequency after losses
  {
    const H = 2 * 3600;
    const after = (c: Disposal) => buys.filter((b) => b.at > c.at && b.at <= c.at + H).length;
    const lossC = closes.filter((c) => c.realizedPnl.lt(0));
    const otherC = closes.filter((c) => c.realizedPnl.gt(0));
    const n = Math.min(lossC.length, otherC.length);
    const rL = lossC.length ? D(lossC.reduce((a, c) => a + after(c), 0)).div(lossC.length) : null;
    const rO = otherC.length ? D(otherC.reduce((a, c) => a + after(c), 0)).div(otherC.length) : null;
    const ratio = rL && rO && rO.gt(0) ? rL.div(rO) : rL && rL.gt(0) && rO?.isZero() ? D(99) : null;
    const ok = n >= MIN_GROUP && ratio !== null;
    const support = lossC.flatMap((c) => buys.filter((b) => b.at > c.at && b.at <= c.at + H).map((b) => b.eventId));
    out.push({
      ...common,
      ...span(closes),
      id: "trader.post_loss_frequency",
      category: "post_loss_frequency",
      title: "Buys in the 2 hours after a losing close",
      descriptionKey: ok ? "post_loss_frequency.result" : "post_loss_frequency.insufficient",
      severity: ok ? ratioSeverity(ratio) : "info",
      evidenceStrength: strength(n),
      sampleSize: lossC.length + otherC.length,
      observedMetrics: { losingCloses: lossC.length, buysPerLosingClose: r2(rL), frequencyRatio: r2(ratio) },
      baselineMetrics: { winningCloses: otherC.length, buysPerWinningClose: r2(rO) },
      supportingEventIds: support.slice(0, 50),
      limitations: ["Window fixed at 2 hours after each close", "Descriptive only: market conditions are not controlled for"],
      recommendedPolicyTypes: ok && ratio && ratio.gt(1.2) ? ["tilt_shield"] : [],
      analysisOnly: false,
    });
  }

  // C. winner versus loser holding time
  {
    const w = closes.filter((c) => c.realizedPnl.gt(0));
    const l = closes.filter((c) => c.realizedPnl.lt(0));
    const n = Math.min(w.length, l.length);
    const hw = median(w.map((c) => D(c.holdingSeconds)));
    const hl = median(l.map((c) => D(c.holdingSeconds)));
    const ratio = hw && hl && hw.gt(0) ? hl.div(hw) : null;
    const ok = n >= MIN_GROUP && ratio !== null;
    out.push({
      ...common,
      ...span(closes),
      id: "trader.holding_gap",
      category: "winner_loser_holding_gap",
      title: "Holding time of losing versus winning closes",
      descriptionKey: ok ? "holding_gap.result" : "holding_gap.insufficient",
      severity: ok ? ratioSeverity(ratio) : "info",
      evidenceStrength: strength(n),
      sampleSize: w.length + l.length,
      observedMetrics: { losingCloses: l.length, medianHoldLoserHours: hl ? r2(hl.div(3600)) : "n/a", holdRatio: r2(ratio) },
      baselineMetrics: { winningCloses: w.length, medianHoldWinnerHours: hw ? r2(hw.div(3600)) : "n/a" },
      supportingEventIds: l.map((c) => c.eventId).slice(0, 50),
      limitations: ["Holding time is the quantity-weighted age of the FIFO lots sold", "No X Layer rule can act on how long a losing position is held: analysis only"],
      recommendedPolicyTypes: [],
      analysisOnly: true,
    });
  }
  return out;
}
