// Plain-language text for findings, from templates only. Numbers are injected from the structured finding; nothing
// here adds facts. (An optional LLM layer is not enabled: no model key is configured. See docs/intelligence/DECISIONS.md.)
import type { BehaviourFinding } from "./types";

const T: Record<string, (o: Record<string, unknown>, b: Record<string, unknown>) => string> = {
  "post_loss_size.result": (o, b) =>
    `After a losing close, the median next buy was ${o.medianBuyAfterLossUsd} USD (${o.buysAfterLoss} buys). After a winning or break-even close it was ${b.medianBuyAfterNonLossUsd} USD (${b.buysAfterNonLoss} buys): a ratio of ${o.sizeRatio}x. ${o.buysAboveBaseline} buys after a loss were above that baseline.`,
  "post_loss_size.insufficient": (o, b) =>
    `Insufficient evidence: ${o.buysAfterLoss} buys followed a losing close and ${b.buysAfterNonLoss} followed other closes; at least 5 of each are needed before comparing sizes.`,
  "post_loss_frequency.result": (o, b) =>
    `In the 2 hours after each losing close there were ${o.buysPerLosingClose} buys on average (${o.losingCloses} losing closes), against ${b.buysPerWinningClose} after winning closes (${b.winningCloses}): a ratio of ${o.frequencyRatio}x.`,
  "post_loss_frequency.insufficient": (o, b) =>
    `Insufficient evidence: ${o.losingCloses} losing and ${b.winningCloses} winning closes; at least 5 of each are needed.`,
  "holding_gap.result": (o, b) =>
    `Losing closes were held a median ${o.medianHoldLoserHours} hours (${o.losingCloses} closes); winning closes ${b.medianHoldWinnerHours} hours (${b.winningCloses}): a ratio of ${o.holdRatio}x.`,
  "holding_gap.insufficient": (o, b) =>
    `Insufficient evidence: ${o.losingCloses} losing and ${b.winningCloses} winning closes with a known cost; at least 5 of each are needed.`,
};

export function explain(f: BehaviourFinding): string {
  const t = T[f.descriptionKey];
  return t ? t(f.observedMetrics, f.baselineMetrics) : f.title;
}

/** Why the finding matters, and whether a rule can act on it (spec 4.3). */
export function response(f: BehaviourFinding): string {
  if (f.evidenceStrength === "insufficient") return "No recommendation until there is more data.";
  if (f.analysisOnly) return "Analysis only: guard v3 on X Layer cannot act on this pattern.";
  if (f.recommendedPolicyTypes.length) return `Can inform an X Layer rule: ${f.recommendedPolicyTypes.map((p) => (p === "max_per_buy" ? "max per buy" : "Tilt-shield")).join(" and ")} (see Protection).`;
  return "Within the usual range: no rule suggested.";
}
