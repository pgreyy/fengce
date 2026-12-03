// Policy Effectiveness Score (spec 12 and 17). A comparison tool for candidate policies, not a prediction of profit or
// of prevented losses. Weights live in pes.config.json (versioned). No overall score unless every component is known.
import cfg from "./pes.config.json";
import type { Buy } from "./accounting";
import { D, median } from "./num";
import { replay, type ReplayParams, type ReplayResult } from "./replay";
import type { BehaviourFinding, ChainCoverage, NormalizedEvent } from "./types";

export const PES_VERSION = cfg.version;
export type ComponentKey = keyof typeof cfg.weights;
export interface Component {
  key: ComponentKey;
  label: string;
  score: number | null; // 0-100, null = not evaluable
  weight: number;
  why: string;
}
export interface PES {
  version: string;
  score: number | null;
  status: "scored" | "not evaluable";
  components: Component[];
  targetEventIds: string[];
  tradeoffs: string[];
}

const clamp = (x: number) => Math.max(0, Math.min(100, Math.round(x)));

/** Target pattern instances, known at the time of each buy (no look-ahead): findings' supporting buys, outsized buys
 * (above 2x the median of the previous 10 buys) and burst buys (4th or later buy in one UTC half hour). */
export function targets(buys: Buy[], findings: BehaviourFinding[]): Set<string> {
  const t = new Set<string>();
  for (const f of findings) if (f.evidenceStrength !== "insufficient" && f.recommendedPolicyTypes.length) for (const id of f.supportingEventIds) t.add(id);
  const sorted = [...buys].sort((a, b) => a.at - b.at);
  const c = cfg.target;
  const perWindow = new Map<number, number>();
  sorted.forEach((b, i) => {
    const prior = sorted.slice(Math.max(0, i - c.outsizedLookback), i).map((x) => x.usd);
    const m = prior.length >= c.outsizedMinPrior ? median(prior) : null;
    if (m && b.usd.gt(m.mul(c.outsizedMultiple))) t.add(b.eventId);
    const w = Math.floor(b.at / 1800);
    const n = (perWindow.get(w) ?? 0) + 1;
    perWindow.set(w, n);
    if (n >= c.burstBuysPerHalfHour) t.add(b.eventId);
  });
  return t;
}

const refusedSet = (r: ReplayResult) => new Set(r.trace.filter((x) => x.decision === "refused").flatMap((x) => x.eventIds));
const evaluatedIds = (r: ReplayResult) => r.trace.filter((x) => x.decision === "allowed" || x.decision === "refused").flatMap((x) => x.eventIds);
const refusalRate = (r: ReplayResult) => (r.counts.evaluated ? r.counts.refused / r.counts.evaluated : 0);

export function score(events: NormalizedEvent[], buys: Buy[], findings: BehaviourFinding[], coverage: ChainCoverage[], params: ReplayParams, base: ReplayResult, enforceable: boolean): PES {
  const W = cfg.weights;
  const T = targets(buys, findings);
  const refused = refusedSet(base);
  const evaluated = new Set(evaluatedIds(base));
  const tIn = [...T].filter((id) => evaluated.has(id));
  const nonT = [...evaluated].filter((id) => !T.has(id));
  const comps: Component[] = [];

  // risk coverage
  comps.push(
    tIn.length
      ? { key: "riskCoverage", label: "Risk coverage", weight: W.riskCoverage, score: clamp((100 * tIn.filter((id) => refused.has(id)).length) / tIn.length), why: `${tIn.filter((id) => refused.has(id)).length} of ${tIn.length} target buys (outsized, burst or finding-linked) would be refused` }
      : { key: "riskCoverage", label: "Risk coverage", weight: W.riskCoverage, score: null, why: "No target pattern in the replayed data: nothing to cover" },
  );
  // legitimate activity preservation
  comps.push(
    nonT.length
      ? { key: "legitimateActivityPreservation", label: "Legitimate activity preservation", weight: W.legitimateActivityPreservation, score: clamp(100 * (1 - nonT.filter((id) => refused.has(id)).length / nonT.length)), why: `${nonT.filter((id) => refused.has(id)).length} of ${nonT.length} ordinary actions would be refused (false-positive proxy: intent is unknown)` }
      : { key: "legitimateActivityPreservation", label: "Legitimate activity preservation", weight: W.legitimateActivityPreservation, score: null, why: "No ordinary actions to measure" },
  );
  // evidence strength
  const ev = cfg.evidence as Record<string, number | null>;
  const strongest = findings.filter((f) => f.recommendedPolicyTypes.length && f.evidenceStrength !== "insufficient").map((f) => f.evidenceStrength);
  const level = strongest.includes("high") ? "high" : strongest.includes("medium") ? "medium" : strongest.includes("low") ? "low" : buys.length >= 30 ? "high" : buys.length >= 10 ? "medium" : buys.length >= 5 ? "low" : "insufficient";
  const partial = coverage.some((c) => c.status === "partial" || c.status === "failed");
  const evScore = ev[level];
  comps.push({ key: "evidenceStrength", label: "Evidence strength", weight: W.evidenceStrength, score: evScore === null ? null : clamp(evScore - (partial ? ev.partialCoveragePenalty! : 0)), why: evScore === null ? `${buys.length} buys: too few to judge` : `${strongest.length ? `strongest linked finding: ${level}` : `${buys.length} buys, no linked finding`}${partial ? "; minus the penalty for partial coverage" : ""}` });
  // robustness: parameter variants and the two halves of the period
  const R = cfg.robustness;
  if (base.counts.evaluated < R.minEvaluated) comps.push({ key: "robustness", label: "Robustness", weight: W.robustness, score: null, why: `${base.counts.evaluated} evaluated actions; at least ${R.minEvaluated} needed` });
  else {
    const rate0 = refusalRate(base);
    const variants: ReplayParams[] = [
      ...R.capVariants.map((m) => ({ ...params, maxPerBuyUsdt0: D(params.maxPerBuyUsdt0).mul(m).toDecimalPlaces(6).toFixed() })),
      ...R.tiltAfterVariants.map((d) => ({ ...params, tiltAfter: Math.max(2, Math.min(16, params.tiltAfter + d)) })),
    ];
    const drift = variants.map((v) => Math.abs(refusalRate(replay(events, v, base.scope)) - rate0));
    const mid = base.period.from !== null && base.period.to !== null ? (base.period.from + base.period.to) / 2 : 0;
    const halves = [events.filter((e) => e.blockTimestamp < mid), events.filter((e) => e.blockTimestamp >= mid)].map((x) => refusalRate(replay(x, params, base.scope)));
    const s = 100 - 100 * Math.abs(halves[0] - halves[1]) - 50 * (drift.reduce((a, b) => a + b, 0) / drift.length);
    comps.push({ key: "robustness", label: "Robustness", weight: W.robustness, score: clamp(s), why: `refusal rate ${(halves[0] * 100).toFixed(0)}% in the first half, ${(halves[1] * 100).toFixed(0)}% in the second; mean change ${((drift.reduce((a, b) => a + b, 0) / drift.length) * 100).toFixed(0)} points when the cap moves 25% or the buy count by 1` });
  }
  // enforceability
  const un = base.counts.unevaluable;
  const all = base.counts.evaluated + un;
  comps.push(
    !enforceable
      ? { key: "enforceability", label: "Enforceability", weight: W.enforceability, score: 0, why: "The compiler rejects this policy" }
      : base.scope !== "xlayer"
        ? { key: "enforceability", label: "Enforceability", weight: W.enforceability, score: null, why: "Replayed over other chains (illustrative): enforceability is judged on X Layer activity only" }
        : { key: "enforceability", label: "Enforceability", weight: W.enforceability, score: all ? clamp(100 - (100 * un) / all) : 100, why: `every primitive is confirmed on mainnet; ${un} of ${all} actions use paths this policy does not cover` },
  );
  const known = comps.every((c) => c.score !== null);
  const tradeoffs: string[] = [];
  const cov = comps[0].score,
    pres = comps[1].score;
  if (cov !== null && pres !== null && cov > 60 && pres < 70) tradeoffs.push("Covers the target pattern but also refuses many ordinary actions");
  if (cov !== null && cov < 30) tradeoffs.push("Leaves most target buys allowed: a lighter touch");
  if (base.counts.trips) tradeoffs.push(`Tilt-shield would have tripped ${base.counts.trips} times`);
  return { version: PES_VERSION, score: known ? clamp(comps.reduce((a, c) => a + c.weight * c.score!, 0)) : null, status: known ? "scored" : "not evaluable", components: comps, targetEventIds: [...T], tradeoffs };
}
