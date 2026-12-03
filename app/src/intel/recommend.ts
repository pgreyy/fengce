// Recommendations (spec 13): exact parameters inside the schema bounds, rationale, linked findings, replay, PES,
// enforcement scope and limits. Candidates are compared with "no policy" and, when given, the installed policy.
// Cross-chain evidence may set a static X Layer cap; it is never presented as a cross-chain trigger.
import type { Analysis } from "./pipeline";
import { D, quantile, type Dec } from "./num";
import { CAPABILITIES, definition, validate, BOUNDS, type PolicyDefinition } from "./policy";
import { score, type PES } from "./pes";
import { replay, type ReplayParams, type ReplayResult } from "./replay";

export const RECOMMEND_VERSION = "recommend-1";

export interface Candidate {
  name: string;
  policy: PolicyDefinition;
  replay: Omit<ReplayResult, "trace"> & { traceSize: number };
  pes: PES;
  rationale: string[];
}
export interface Recommendation {
  version: string;
  recommended: Candidate | null;
  alternatives: Candidate[];
  baselines: { name: string; counts: ReplayResult["counts"] }[];
  evidenceSource: "xlayer" | "all-chains";
  analysisOnly: { title: string; why: string; label: string }[];
  notes: string[];
}

/** Rounds up to two significant figures, inside the cap bounds. */
function niceCap(x: Dec): string {
  if (x.lte(0)) return "1";
  const e = Math.floor(Math.log10(Number(x.toFixed(6)) || 1));
  const step = D(10).pow(e - 1);
  const v = x.div(step).ceil().mul(step);
  const lo = D(BOUNDS.maxPerBuyUsdt0.min);
  const hi = D(BOUNDS.maxPerBuyUsdt0.max);
  return (v.lt(lo) ? lo : v.gt(hi) ? hi : v).toDecimalPlaces(6).toFixed();
}

const slim = (r: ReplayResult) => {
  const { trace, ...rest } = r;
  return { ...rest, traceSize: trace.length };
};

export function recommend(a: Analysis, wallet: string, safe: string, installed: ReplayParams | null, now: number): Recommendation {
  const xBuys = a.ledger.buys.filter((b) => b.chain === "xlayer" && b.usdt0Raw !== undefined);
  const useX = xBuys.length >= 5;
  const buys = useX ? xBuys : a.ledger.buys;
  const sizes = buys.map((b) => (b.usdt0Raw !== undefined ? D(b.usdt0Raw.toString()).div(1e6) : b.usd));
  const scope = useX ? "xlayer" : "all-chains-illustrative";
  const notes: string[] = [];
  if (!useX) notes.push(`Fewer than 5 X Layer buys paid in USDT0 (${xBuys.length}): the numbers use buys on every connected chain at their USD value. The rule is still enforced on X Layer only.`);

  // Tilt-shield count: the 95th percentile of buys per active UTC half hour, plus one
  const perWin = new Map<number, number>();
  for (const b of buys) perWin.set(Math.floor(b.at / 1800), (perWin.get(Math.floor(b.at / 1800)) ?? 0) + 1);
  const p95win = quantile([...perWin.values()].map((n) => D(n)), 0.95);
  const tiltAfter = Math.max(BOUNDS.tiltAfter.min, Math.min(BOUNDS.tiltAfter.max, p95win ? Number(p95win.toFixed(0)) + 1 : 4));

  const linked = a.findings.filter((f) => f.evidenceStrength !== "insufficient" && f.recommendedPolicyTypes.length).map((f) => f.id);
  const periodStart = buys.length ? Math.min(...buys.map((b) => b.at)) : null;
  const periodEnd = buys.length ? Math.max(...buys.map((b) => b.at)) : null;
  const chains = [...new Set(a.coverage.filter((c) => c.status !== "not_connected").map((c) => c.chain))];

  const quants: [string, number][] = [["75th percentile", 0.75], ["90th percentile", 0.9], ["95th percentile", 0.95]];
  const cands: Candidate[] = [];
  for (const [label, q] of sizes.length ? quants : ([["app default", 0]] as [string, number][])) {
    const qv = sizes.length ? quantile(sizes, q)! : D(100);
    const params = { maxPerBuyUsdt0: niceCap(qv), tiltOn: true, tiltAfter, tiltCooldownHours: 6 };
    const same = cands.find((c) => c.policy.parameters.maxPerBuyUsdt0 === params.maxPerBuyUsdt0);
    if (same) {
      same.name = same.name.includes("same value as") ? same.name.replace(/\)$/, ` and ${label})`) : `${same.name} (same value as the ${label})`;
      continue;
    }
    const policy = definition(params, wallet, safe, { chains, walletIds: [wallet], periodStart, periodEnd }, linked, now);
    const r = replay(a.events, params, scope);
    const pes = score(a.events, a.ledger.buys, a.findings, a.coverage, params, r, validate(policy).ok);
    policy.backtestRunId = r.runId;
    policy.effectivenessScoreVersion = pes.version;
    cands.push({
      name: `Cap at the ${label}`,
      policy,
      replay: slim(r),
      pes,
      rationale: [
        sizes.length ? `Max per buy ${params.maxPerBuyUsdt0} USDT0: the ${label} of ${sizes.length} ${useX ? "X Layer USDT0" : "cross-chain"} buys, rounded up.` : "No buys in the data: the app's default cap of 100 USDT0.",
        `Tilt-shield trips on the ${tiltAfter}th buy in one UTC half hour (your busiest half hours had up to ${p95win?.toFixed(0) ?? "no"} buys at the 95th percentile), or on a buy 3x your usual size, and pauses buying for 6 hours.`,
        ...(linked.length ? [`Linked findings: ${linked.join(", ")}.`] : ["No finding with enough evidence links to this policy; it rests on your buy sizes only."]),
      ],
    });
  }
  const scored = cands.filter((c) => c.pes.score !== null).sort((x, y) => y.pes.score! - x.pes.score!);
  const recommended = scored[0] ?? cands[Math.min(1, cands.length - 1)] ?? null;
  if (recommended && recommended.pes.score === null) notes.push("The score is not evaluable on this data (too few buys, or no pattern to target): the limits below rest on your buy sizes alone. Treat them as a starting point.");
  const baselines = [{ name: "No policy", counts: replay(a.events, { maxPerBuyUsdt0: BOUNDS.maxPerBuyUsdt0.max, tiltOn: false, tiltAfter: 16, tiltCooldownHours: 1 }, scope).counts }];
  if (installed) baselines.push({ name: "Installed policy", counts: replay(a.events, installed, scope).counts });
  const analysisOnly = [
    ...a.findings.filter((f) => f.analysisOnly && f.evidenceStrength !== "insufficient").map((f) => ({ title: f.title, why: "No X Layer rule can act on holding time", label: "Analysis only" })),
    ...CAPABILITIES.filter((c) => !c.installable && (c.status === "MISSING" || c.status === "PARTIAL")).map((c) => ({ title: c.name, why: c.why, label: c.label })),
  ];
  return { version: RECOMMEND_VERSION, recommended, alternatives: cands.filter((c) => c !== recommended), baselines, evidenceSource: useX ? "xlayer" : "all-chains", analysisOnly, notes };
}
