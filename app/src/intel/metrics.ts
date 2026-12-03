// Trader metrics (spec 8.11). Every metric carries value, method, coverage, sample size, confidence and limitations,
// and is hidden (value null) when its sample is too small.
import type { Ledger } from "./accounting";
import { D, median, sum, ZERO, type Dec } from "./num";
import type { ChainCoverage, Confidence, Metric } from "./types";

export const METRICS_VERSION = "metrics-1";
export const WINDOWS = [
  { key: "7d", days: 7 },
  { key: "30d", days: 30 },
  { key: "90d", days: 90 },
  { key: "180d", days: 180 },
  { key: "all", days: 0 },
] as const;
export type WindowKey = (typeof WINDOWS)[number]["key"];

/** Sample thresholds (spec 9.6 defaults, to be calibrated). */
export function confidenceFor(n: number): Confidence {
  if (n < 5) return "insufficient";
  if (n < 10) return "low";
  if (n < 30) return "medium";
  return "high";
}

export function coverageOf(cov: ChainCoverage[]): "complete" | "partial" | "none" {
  const used = cov.filter((c) => c.status !== "not_connected");
  if (!used.length || used.every((c) => c.status === "pending" || c.status === "failed" || c.status === "unsupported")) return "none";
  return used.every((c) => c.status === "complete") ? "complete" : "partial";
}

export interface MetricSet {
  window: WindowKey;
  from: number | null;
  to: number | null;
  dataFrom: number | null;
  dataTo: number | null;
  metrics: Metric[];
}

export function computeMetrics(ledger: Ledger, cov: ChainCoverage[], window: WindowKey, now: number): MetricSet {
  const w = WINDOWS.find((x) => x.key === window)!;
  const from = w.days ? now - w.days * 86_400 : null;
  const inW = (t: number) => from === null || t >= from;
  const closes = ledger.disposals.filter((d) => inW(d.at) && d.matchedQty.gt(0));
  const buys = ledger.buys.filter((b) => inW(b.at));
  const times = [...closes.map((d) => d.at), ...buys.map((b) => b.at)];
  const dataFrom = times.length ? Math.min(...times) : null;
  const dataTo = times.length ? Math.max(...times) : null;
  const coverage = coverageOf(cov);
  const baseLimits = [
    ...(coverage !== "complete" ? ["At least one connected chain has partial or missing data"] : []),
    ...(ledger.unresolved.length ? [`${ledger.unresolved.length} events unresolved (unmatched transfers, unknown cost or unpriced trades), excluded from PnL`] : []),
  ];
  const period = { from: dataFrom, to: dataTo, window };
  const mk = (metric: string, label: string, value: Dec | number | null, unit: string, method: string, n: number, extra: string[] = [], min = 5, status: Metric["status"] = "estimated"): Metric => {
    const conf = confidenceFor(n);
    const hide = n < min || value === null;
    return {
      metric,
      label,
      value: hide ? null : typeof value === "number" ? String(value) : value!.toDecimalPlaces(4).toFixed(),
      unit,
      period,
      method,
      coverage,
      sampleSize: n,
      confidence: n < min ? "insufficient" : conf,
      status: hide ? "unknown" : status,
      limitations: [...baseLimits, ...extra, ...(n < min ? [`Hidden: ${n} observations, at least ${min} needed`] : [])],
    };
  };

  const wins = closes.filter((d) => d.realizedPnl.gt(0));
  const losses = closes.filter((d) => d.realizedPnl.lt(0));
  const decided = wins.length + losses.length;
  const gp = sum(wins.map((d) => d.realizedPnl));
  const gl = sum(losses.map((d) => d.realizedPnl));
  const avgWin = wins.length ? gp.div(wins.length) : null;
  const avgLoss = losses.length ? gl.div(losses.length) : null;
  const winRate = decided ? D(wins.length).div(decided) : null;
  const net = sum(closes.map((d) => d.realizedPnl));
  const fees = sum(closes.map((d) => d.fees));
  const holdW = median(wins.map((d) => D(d.holdingSeconds)));
  const holdL = median(losses.map((d) => D(d.holdingSeconds)));
  const exp = winRate !== null && avgWin && avgLoss ? winRate.mul(avgWin).sub(D(1).sub(winRate).mul(avgLoss.abs())) : null;

  // drawdown of cumulative realized PnL (portfolio value drawdown needs complete balances and flows: not computed)
  let peak = ZERO,
    cum = ZERO,
    dd = ZERO;
  for (const d of [...closes].sort((a, b) => a.at - b.at)) {
    cum = cum.add(d.realizedPnl);
    if (cum.gt(peak)) peak = cum;
    if (peak.sub(cum).gt(dd)) dd = peak.sub(cum);
  }
  // concentration of buy volume by asset
  const byAsset = new Map<string, Dec>();
  for (const b of buys) byAsset.set(b.assetId, (byAsset.get(b.assetId) ?? ZERO).add(b.usd));
  const vol = sum([...byAsset.values()]);
  const top = [...byAsset.entries()].sort((a, b) => b[1].cmp(a[1]))[0];

  const FIFO = "FIFO lots; a close is each sale with a known-cost lot; break-even closes count in the total but not in wins or losses";
  return {
    window,
    from,
    to: now,
    dataFrom,
    dataTo,
    metrics: [
      mk("closed_trades", "Closed trades", closes.length, "count", FIFO, closes.length, [], 1, "observed"),
      mk("win_rate", "Win rate", winRate ? winRate.mul(100) : null, "%", `wins / (wins + losses). ${FIFO}`, decided),
      mk("realized_pnl", "Realized PnL (net of fees)", net, "USD", `sum of (proceeds - matched cost - fees). ${FIFO}. Prices: provider trade value or daily close`, closes.length, ["USD values from daily closes are estimates"]),
      mk("gross_profit", "Gross profit", gp, "USD", "sum of winning closes", wins.length),
      mk("gross_loss", "Gross loss", gl, "USD", "sum of losing closes", losses.length),
      mk("profit_factor", "Profit factor", gl.isZero() ? null : gp.div(gl.abs()), "ratio", "gross profit / |gross loss|; hidden when there is no loss", decided),
      mk("expectancy", "Expectancy per trade", exp, "USD", "win rate x average win - loss rate x |average loss|", decided),
      mk("avg_win", "Average win", avgWin, "USD", "mean of winning closes", wins.length),
      mk("avg_loss", "Average loss", avgLoss, "USD", "mean of losing closes", losses.length),
      mk("median_hold_win", "Median holding time, winners", holdW ? holdW.div(3600) : null, "hours", "quantity-weighted lot age at sale, median over winning closes", wins.length),
      mk("median_hold_loss", "Median holding time, losers", holdL ? holdL.div(3600) : null, "hours", "quantity-weighted lot age at sale, median over losing closes", losses.length),
      mk("fees_on_closes", "Fees on closed trades", fees, "USD", "network fees the wallet paid, attributed to closes (Safe transactions are paid by the executor: 0)", closes.length, ["Swap and protocol fees inside the price are not separated"]),
      mk("fees_total", "All network fees paid", ledger.fees.total, "USD", "every fee the wallet paid in the data, valued at the daily close", ledger.fees.events, ledger.fees.unpricedFeeEvents ? [`${ledger.fees.unpricedFeeEvents} fees unpriced`] : [], 1),
      mk("realized_drawdown", "Max drawdown of cumulative realized PnL", dd, "USD", "peak-to-trough of the cumulative realized PnL curve. Portfolio-value drawdown is not computed: balances and flows are incomplete", closes.length, ["Not a portfolio drawdown"]),
      mk("buys", "Buys", buys.length, "count", "swaps that paid a stablecoin or a provider-reported USD value", buys.length, [], 1, "observed"),
      mk("median_buy", "Median buy size", median(buys.map((b) => b.usd)), "USD", "median USD value of buys", buys.length),
      mk("top_asset_share", "Largest asset share of buy volume", top && vol.gt(0) ? top[1].div(vol).mul(100) : null, "%", `share of buy volume in ${top?.[0] ?? "-"}`, buys.length),
    ],
  };
}
