// One call from events to the analysis: valuation, ledger, metrics for every window, findings.
import { buildLedger, valueEvents, type Ledger, type PriceTable } from "./accounting";
import { computeFindings } from "./findings";
import { computeMetrics, WINDOWS, type MetricSet } from "./metrics";
import type { BehaviourFinding, ChainCoverage, NormalizedEvent } from "./types";

export interface Analysis {
  events: NormalizedEvent[];
  ledger: Ledger;
  metrics: MetricSet[];
  findings: BehaviourFinding[];
  coverage: ChainCoverage[];
  generatedAt: number;
}

export function analyze(wallet: string, events: NormalizedEvent[], prices: PriceTable, coverage: ChainCoverage[], now = Math.floor(Date.now() / 1000)): Analysis {
  const valued = valueEvents(events, prices);
  const ledger = buildLedger(valued);
  return {
    events: valued,
    ledger,
    metrics: WINDOWS.map((w) => computeMetrics(ledger, coverage, w.key, now)),
    findings: computeFindings(ledger, wallet, now),
    coverage,
    generatedAt: now,
  };
}

/** JSON-safe copy (Decimal and bigint values become strings). */
export function toJson<T>(v: T): unknown {
  return JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x && typeof x === "object" && x.constructor?.name === "Decimal" ? x.toFixed() : x)));
}
