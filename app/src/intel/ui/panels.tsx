// The six tabs of /intelligence. Every number comes from the deterministic modules in src/intel; the text is template
// text. Signing happens only in the owner's wallet, after review and an explicit approval.
import { useEffect, useMemo, useState } from "react";
import { decodeFunctionResult, getAddress, parseAbi, type Address } from "viem";
import { client } from "../../lib/chain";
import { multiSend, ENGINE } from "../../fengce/engine";
import { scheduleCall } from "../../fengce/v3";
import { readInstalled } from "../../fengce/reads";
import { chooseSafe, EXPLORER_TX, sendFromWallet, simulateSafeTx } from "../../fengce/wallet";
import { short } from "../../fengce/ui";
import { explain, response } from "../explain";
import { api, sessionKey } from "../ingest";
import { WINDOWS, type WindowKey } from "../metrics";
import { monitor } from "../monitor";
import { D, fmt } from "../num";
import { score } from "../pes";
import { CAPABILITIES, compile, definition, validate, BOUNDS, type Compiled, type PolicyDefinition, type Rejected } from "../policy";
import { agentProfile, treasuryProfile } from "../profiles";
import { recommend } from "../recommend";
import { replay, type ReplayParams, type ReplayResult } from "../replay";
import { get, put, del, k } from "../store";
import { readBack, type Readback } from "../verify";
import { CHAIN_LABEL, type BehaviourFinding, type ChainCoverage, type NormalizedEvent, type PolicyState } from "../types";
import type { Ctx } from "./App";

const fmtS = (v: string | number, dp: number) => fmt(D(String(v)), dp);
const ts = (s: number | null | undefined) => (s ? new Date(s * 1000).toISOString().slice(0, 16).replace("T", " ") : "unknown");
const day = (s: number | null | undefined) => (s ? new Date(s * 1000).toISOString().slice(0, 10) : "unknown");
const cls = (s: string) => (["complete", "high", "observed", "active", "allowed", "Enforced on X Layer", "CONFIRMED"].includes(s) ? "ok" : ["failed", "refused", "MISSING", "Not enforceable yet", "insufficient", "unsupported"].includes(s) ? "bad" : ["partial", "indexing", "low", "estimated", "inferred", "PARTIAL", "Tested on a mainnet copy only", "Analysis only", "medium", "triggered", "change_pending", "unevaluable"].includes(s) ? "warn" : "");
const Lab = ({ s, t }: { s: string; t?: string }) => <span className={`in-lab ${cls(s)}`}>{t ?? s.replace(/_/g, " ")}</span>;
const Sec = ({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) => (
  <section className="in-sec">
    <div className="in-row" style={{ justifyContent: "space-between" }}>
      <h2 style={{ fontFamily: "var(--fd)", fontWeight: 400, fontSize: 26, margin: 0 }}>{title}</h2>
      {aside}
    </div>
    {children}
  </section>
);
/** A callout with an X that hides it. The dismissal is kept per box and per text, so changed text shows again. */
const hashText = (t: string) => {
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
  return h.toString(36);
};
export function Callout({ id, text, className = "note", children }: { id: string; text: string; className?: string; children?: React.ReactNode }) {
  const key = `fengce-dismiss:${id}:${hashText(text)}`;
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  if (hidden) return null;
  return (
    <div className={`${className} in-callout`} role="note">
      <span>{text}</span>
      {children}
      <button
        type="button"
        className="in-x"
        aria-label="Dismiss"
        onClick={() => {
          try {
            localStorage.setItem(key, "1");
          } catch {
            /* storage blocked: hide for this visit only */
          }
          setHidden(true);
        }}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></svg>
      </button>
    </div>
  );
}
const Empty = ({ c }: { c: Ctx }) => (
  <Callout id="no-analysis" text="No analysis yet for this wallet. Press Analyse to read X Layer, Ethereum and Solana, up to 180 days.">
    <div><button type="button" className="pill accent" disabled={c.busy} onClick={() => c.run()}>{c.busy ? "Analysing…" : "Analyse"}</button></div>
  </Callout>
);
const amt = (e: NormalizedEvent, side: "assetIn" | "assetOut") => {
  const a = e[side];
  return a ? `${fmtS(a.normalizedAmount, 6)} ${a.symbol ?? short(a.assetId)}` : "";
};

// ------------------------------------------------------------------ coverage (every tab that shows numbers)

export function CoverageTable({ cov }: { cov: ChainCoverage[] }) {
  return (
    <div className="in-tbl-wrap">
      <table className="in-tbl">
        <thead>
          <tr><th>Chain</th><th>Address</th><th>Status</th><th>Role</th><th>From</th><th>To</th><th className="r">Events</th><th>Source</th><th>Limitations</th></tr>
        </thead>
        <tbody>
          {cov.map((c) => (
            <tr key={c.chain}>
              <td>{CHAIN_LABEL[c.chain]}</td>
              <td className="mono">{c.address ? short(c.address) : "none"}</td>
              <td><Lab s={c.status} />{c.capped && <> <Lab s="partial" t="capped at 5,000" /></>}</td>
              <td>{c.chain === "xlayer" ? <Lab s="observed" t="enforcement and analysis" /> : <Lab s="estimated" t="analysis only" />}</td>
              <td className="mono">{day(c.fromTimestamp)}</td>
              <td className="mono">{day(c.toTimestamp)}</td>
              <td className="r mono">{c.eventCount}</td>
              <td className="small">{c.provider ?? ""}</td>
              <td className="small">{[...c.limitations, ...c.missingRanges.map((m) => `${day(m.from)} to ${day(m.to)}: ${m.why}`)].join("; ") || "none known"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ Overview

export function OverviewTab({ c }: { c: Ctx }) {
  const a = c.analysis;
  const all = a?.metrics.find((m) => m.window === "all");
  const pick = (key: string) => all?.metrics.find((m) => m.metric === key);
  const actionable = a?.findings.filter((f) => f.evidenceStrength !== "insufficient") ?? [];
  return (
    <>
      <Sec title="Coverage" aside={<button type="button" className="pill line" disabled={c.busy} onClick={() => c.run()}>{c.busy ? "Working…" : "Refresh"}</button>}>
        {c.coverage.length ? <CoverageTable cov={c.coverage} /> : <p className="small">Loading coverage.</p>}
      </Sec>
      {!a ? (
        <Empty c={c} />
      ) : (
        <>
          <div className="in-grid">
            <Card t="Events" v={String(a.events.length)} s={`${a.events.filter((e) => e.classificationStatus === "unknown").length} unclassified`} l="observed" />
            <Card t="Buys" v={String(a.ledger.buys.length)} s={`${a.ledger.buys.filter((b) => b.chain === "xlayer").length} on X Layer`} l="observed" />
            <Card t="Closed positions" v={String(a.ledger.disposals.length)} s={`${a.ledger.openLots.length} open lots`} l="inferred" />
            <Card t="Fees" v={`${a.ledger.fees.total.toDecimalPlaces(2).toFixed()} USD`} s={`${a.ledger.fees.unpricedFeeEvents} unpriced; Safe fees paid by the executor are excluded`} l="estimated" />
            {["realized_pnl", "win_rate", "median_buy_usd"].map((key) => {
              const m = pick(key);
              return m ? <Card key={key} t={m.label} v={m.value === null ? "hidden" : `${m.value} ${m.unit}`} s={m.value === null ? `sample ${m.sampleSize}: too small` : `sample ${m.sampleSize}, ${m.confidence} confidence`} l={m.status} /> : null;
            })}
          </div>
          <Sec title="What stands out">
            {actionable.length ? (
              <ul className="in-list">
                {actionable.map((f) => (
                  <li key={f.id}>
                    {f.title}: {explain(f)} <Lab s={f.evidenceStrength} t={`${f.evidenceStrength} evidence`} /> {f.analysisOnly && <Lab s="Analysis only" />}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small">No finding has enough data yet (each needs at least 5 comparable events). Nothing is recommended on thin evidence.</p>
            )}
            <div className="in-row">
              <button type="button" className="pill line" onClick={() => c.go("intelligence")}>Findings and metrics</button>
              <button type="button" className="pill line" onClick={() => c.go("backtesting")}>Backtest a rule</button>
              <button type="button" className="pill accent" onClick={() => c.go("protection")}>Protection</button>
            </div>
          </Sec>
        </>
      )}
      <Sec title="Installed on X Layer">
        {!c.safe ? (
          <p className="small">No Safe chosen. Limits are enforced only on a Safe with Fengce guard v3; Protection can create one.</p>
        ) : !c.installed ? (
          <p className="small">Reading the Safe…</p>
        ) : (
          <dl className="in-kv">
            <dt>Safe</dt><dd className="mono">{c.safe}</dd>
            <dt>Guard</dt><dd>{c.installed.guardOn ? `Fengce ${c.installed.engine}` : "none"}</dd>
            <dt>Max per buy</dt><dd>{c.installed.maxPerBuy !== null ? `${Number(c.installed.maxPerBuy) / 1e6} USDT0` : "not set"}</dd>
            <dt>Tilt-shield</dt><dd>{c.installed.v3?.rules.tiltOn ? `on, trips at ${c.installed.v3.tilt?.tripAt ?? "?"} buys per half hour, ${c.installed.v3.rules.tiltCooldown / 3600} h cooldown${c.installed.v3.tilt?.paused ? " (tripped now)" : ""}` : "off"}</dd>
          </dl>
        )}
      </Sec>
    </>
  );
}

const Card = ({ t, v, s, l }: { t: string; v: string; s: string; l: string }) => (
  <div className="in-card">
    <span className="lbl">{t}</span>
    <span className="in-val">{v}</span>
    <span className="small">{s}</span>
    <span><Lab s={l} /></span>
  </div>
);

// ------------------------------------------------------------------ Intelligence

export function IntelligenceTab({ c }: { c: Ctx }) {
  const [win, setWin] = useState<WindowKey>("all");
  const [open, setOpen] = useState<string | null>(null);
  const a = c.analysis;
  const profiles = useMemo(() => (a ? { agent: agentProfile(c.rows ?? []), treasury: treasuryProfile(a.events) } : null), [a, c.rows]);
  if (!a) return <Empty c={c} />;
  const set = a.metrics.find((m) => m.window === win)!;
  const f = a.findings.find((x) => x.id === open);
  return (
    <>
      <Sec title="Findings">
        {f ? (
          <FindingDetail f={f} events={a.events} close={() => setOpen(null)} go={c.go} />
        ) : (
          <div className="in-tbl-wrap">
            <table className="in-tbl">
              <thead><tr><th>Finding</th><th>Evidence</th><th className="r">Sample</th><th>Period</th><th>Can act on it</th><th></th></tr></thead>
              <tbody>
                {a.findings.map((x) => (
                  <tr key={x.id}>
                    <td>{x.title}<div className="small">{explain(x)}</div></td>
                    <td><Lab s={x.evidenceStrength} /></td>
                    <td className="r mono">{x.sampleSize}</td>
                    <td className="mono small">{day(x.periodStart)} to {day(x.periodEnd)}</td>
                    <td>{x.analysisOnly ? <Lab s="Analysis only" /> : x.recommendedPolicyTypes.length ? <Lab s="Enforced on X Layer" t="X Layer rule" /> : <Lab s="" t="no rule" />}</td>
                    <td><button type="button" className="pill line" onClick={() => setOpen(x.id)}>Details</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Sec>
      <Sec
        title="Metrics"
        aside={
          <div className="seg" role="tablist" aria-label="Window">
            {WINDOWS.map((w) => (
              <button key={w.key} type="button" role="tab" aria-selected={win === w.key} onClick={() => setWin(w.key)}>{w.key}</button>
            ))}
          </div>
        }
      >
        <p className="small">Data from {day(set.dataFrom)} to {day(set.dataTo)}. A metric is hidden when its sample is too small. Profit and loss use FIFO lots and daily closing prices (estimated); fees paid by a Safe's executor are not the wallet's.</p>
        <div className="in-tbl-wrap">
          <table className="in-tbl">
            <thead><tr><th>Metric</th><th className="r">Value</th><th>Label</th><th className="r">Sample</th><th>Confidence</th><th>Coverage</th><th>Method and limits</th></tr></thead>
            <tbody>
              {set.metrics.map((m) => (
                <tr key={m.metric}>
                  <td>{m.label}</td>
                  <td className="r mono">{m.value === null ? "hidden" : `${m.value} ${m.unit}`}</td>
                  <td><Lab s={m.status} /></td>
                  <td className="r mono">{m.sampleSize}</td>
                  <td><Lab s={m.confidence} /></td>
                  <td><Lab s={m.coverage} /></td>
                  <td className="small">{m.method}{m.limitations.length ? `. ${m.limitations.join("; ")}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Sec>
      {profiles && (
        <Sec title="Agent and treasury profiles">
          <div className="in-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))" }}>
            {(["agent", "treasury"] as const).map((p) => (
              <div className="in-card" key={p}>
                <h3>{p === "agent" ? "Agents" : "Treasury"}</h3>
                <ul className="in-list">
                  {profiles[p].findings.map((x) => (
                    <li key={x.title}>{x.title}: {x.detail} <Lab s={x.evidence} t={`${x.evidence} evidence`} /></li>
                  ))}
                </ul>
                <span className="lbl">What can act on it</span>
                <ul className="in-list">
                  {profiles[p].recommendations.map((r) => (
                    <li key={r.name}>{r.name} <Lab s={r.label} /><div className="small">{r.why}</div></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Sec>
      )}
    </>
  );
}

function FindingDetail({ f, events, close, go }: { f: BehaviourFinding; events: NormalizedEvent[]; close: () => void; go: Ctx["go"] }) {
  const byId = new Map(events.map((e) => [e.id, e]));
  const kv = (o: Record<string, string | number | boolean>) => Object.entries(o).map(([k2, v]) => `${k2.replace(/([A-Z])/g, " $1").toLowerCase()}: ${v}`).join("; ") || "none";
  return (
    <div className="in-detail">
      <div className="in-row" style={{ justifyContent: "space-between" }}>
        <h3 style={{ fontFamily: "var(--fd)", fontWeight: 400, fontSize: 22, margin: 0 }}>{f.title}</h3>
        <button type="button" className="pill line" onClick={close}>Back to findings</button>
      </div>
      <dl className="in-kv">
        <dt>What was found</dt><dd>{explain(f)}</dd>
        <dt>Evidence</dt><dd><Lab s={f.evidenceStrength} /> from {f.sampleSize} events</dd>
        <dt>Period</dt><dd className="mono">{day(f.periodStart)} to {day(f.periodEnd)}</dd>
        <dt>Observed</dt><dd className="small">{kv(f.observedMetrics)}</dd>
        <dt>Baseline</dt><dd className="small">{kv(f.baselineMetrics)}</dd>
        <dt>Method</dt><dd className="small">{f.methodologyVersion}, category {f.category}; deterministic code, no model</dd>
        <dt>Limitations</dt><dd className="small">{f.limitations.join("; ") || "none listed"}</dd>
        <dt>Response</dt><dd>{response(f)} {f.analysisOnly && <Lab s="Analysis only" />}</dd>
      </dl>
      {f.recommendedPolicyTypes.length > 0 && !f.analysisOnly && f.evidenceStrength !== "insufficient" && (
        <div className="in-row">
          <button type="button" className="pill line" onClick={() => go("backtesting")}>Backtest</button>
          <button type="button" className="pill accent" onClick={() => go("protection")}>See the recommendation</button>
        </div>
      )}
      <span className="lbl">Supporting events ({f.supportingEventIds.length})</span>
      <EventTable events={f.supportingEventIds.map((id) => byId.get(id)).filter(Boolean) as NormalizedEvent[]} limit={50} />
    </div>
  );
}

// ------------------------------------------------------------------ Activity

function EventTable({ events, limit }: { events: NormalizedEvent[]; limit: number }) {
  if (!events.length) return <p className="small">No events.</p>;
  return (
    <div className="in-tbl-wrap">
      <table className="in-tbl">
        <thead><tr><th>Time (UTC)</th><th>Chain</th><th>Type</th><th>Paid</th><th>Received</th><th className="r">USD</th><th>Label</th><th>Source</th></tr></thead>
        <tbody>
          {events.slice(0, limit).map((e) => {
            const usd = e.assetOut?.usdValue ?? e.assetIn?.usdValue;
            return (
              <tr key={e.id}>
                <td className="mono">{ts(e.blockTimestamp)}</td>
                <td>{CHAIN_LABEL[e.chain]}</td>
                <td>{e.eventType.replace(/_/g, " ").toLowerCase()}{e.protocolName ? <div className="small">{e.protocolName}</div> : null}{e.status !== "success" ? <> <Lab s="failed" t={e.status} /></> : null}</td>
                <td className="mono">{amt(e, "assetOut")}</td>
                <td className="mono">{amt(e, "assetIn")}</td>
                <td className="r mono">{usd ? fmtS(usd, 2) : "unknown"}</td>
                <td><Lab s={e.classificationStatus === "unknown" ? "unknown" : e.chain === "xlayer" && e.txHash ? "observed" : "estimated"} t={e.classificationStatus === "unknown" ? "unknown" : e.chain === "xlayer" && e.txHash ? "observed" : "provider"} /></td>
                <td className="mono small">{e.txHash && e.chain === "xlayer" ? <a href={EXPLORER_TX(e.txHash)} target="_blank" rel="noreferrer">{short(e.txHash)}</a> : e.txHash ? short(e.txHash) : `${e.decoderName}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {events.length > limit && <p className="small">Showing {limit} of {events.length}.</p>}
    </div>
  );
}

export function ActivityTab({ c }: { c: Ctx }) {
  const [chain, setChain] = useState<string>("all");
  const [type, setType] = useState<string>("all");
  const a = c.analysis;
  const evs = useMemo(() => (a ? [...a.events].sort((x, y) => y.blockTimestamp - x.blockTimestamp) : []), [a]);
  const types = [...new Set(evs.map((e) => e.eventType))].sort();
  const shown = evs.filter((e) => (chain === "all" || e.chain === chain) && (type === "all" || e.eventType === type));
  return (
    <>
      {c.safe && (
        <Sec title="Guard decisions on the Safe">
          <p className="small">What Fengce guard did on {short(c.safe)}: allowed and refused actions, from X Layer.</p>
          {!c.rows ? (
            <p className="small">Reading…</p>
          ) : !c.rows.length ? (
            <p className="small">No guarded actions yet.</p>
          ) : (
            <div className="in-tbl-wrap">
              <table className="in-tbl">
                <thead><tr><th>Time (UTC)</th><th>Action</th><th>Amount</th><th>Result</th><th>Reason</th><th>From</th><th>Tx</th></tr></thead>
                <tbody>
                  {c.rows.map((r, i) => (
                    <tr key={i}>
                      <td className="mono">{ts(r.time)}</td>
                      <td>{r.type}</td>
                      <td className="mono">{r.amount}</td>
                      <td>{r.ok === null ? <Lab s="" t={r.result} /> : <Lab s={r.ok ? "allowed" : "refused"} t={r.result} />}</td>
                      <td className="small">{r.reason}</td>
                      <td className="small">{r.source}</td>
                      <td className="mono small">{r.tx ? <a href={EXPLORER_TX(r.tx)} target="_blank" rel="noreferrer">{short(r.tx)}</a> : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Sec>
      )}
      <Sec
        title="Normalised events"
        aside={
          <div className="in-row">
            <select className="field" style={{ width: "auto" }} value={chain} onChange={(e) => setChain(e.target.value)} aria-label="Chain">
              <option value="all">All chains</option>
              {c.coverage.map((x) => <option key={x.chain} value={x.chain}>{CHAIN_LABEL[x.chain]}</option>)}
            </select>
            <select className="field" style={{ width: "auto" }} value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
              <option value="all">All types</option>
              {types.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ").toLowerCase()}</option>)}
            </select>
          </div>
        }
      >
        {!a ? <Empty c={c} /> : (
          <>
            <p className="small">X Layer events are decoded from receipts (observed). Ethereum and Solana records come from OnchainOS without a transaction hash (provider data). USD values are daily closes (estimated).</p>
            <EventTable events={shown} limit={300} />
          </>
        )}
      </Sec>
    </>
  );
}

// ------------------------------------------------------------------ Backtesting

function ParamsForm({ p, set, lockTiltAfter, disabled }: { p: ReplayParams; set: (p: ReplayParams) => void; lockTiltAfter?: number | null; disabled?: boolean }) {
  return (
    <fieldset className="in-row in-fs" disabled={disabled} style={{ alignItems: "flex-end" }}>
      <label className="in-f"><span className="lbl">Max per buy (USDT0)</span><input className="field mono" inputMode="decimal" value={p.maxPerBuyUsdt0} onChange={(e) => set({ ...p, maxPerBuyUsdt0: e.target.value.trim() })} /></label>
      <label className="in-f" style={{ flex: "0 0 auto", minWidth: 0 }}>
        <span className="lbl">Tilt-shield</span>
        <button type="button" className="chip" aria-pressed={p.tiltOn} style={{ minHeight: 44 }} onClick={() => set({ ...p, tiltOn: !p.tiltOn })}>{p.tiltOn ? "On" : "Off"}</button>
      </label>
      <label className="in-f"><span className="lbl">Trips at buys per half hour ({BOUNDS.tiltAfter.min} to {BOUNDS.tiltAfter.max})</span><input className="field mono" type="number" min={BOUNDS.tiltAfter.min} max={BOUNDS.tiltAfter.max} disabled={!p.tiltOn || !!lockTiltAfter} value={p.tiltAfter} onChange={(e) => set({ ...p, tiltAfter: Number(e.target.value) })} /></label>
      <label className="in-f"><span className="lbl">Cooldown (hours)</span><input className="field mono" type="number" step="0.25" min={BOUNDS.tiltCooldownHours.min} max={BOUNDS.tiltCooldownHours.max} disabled={!p.tiltOn} value={p.tiltCooldownHours} onChange={(e) => set({ ...p, tiltCooldownHours: Number(e.target.value) })} /></label>
    </fieldset>
  );
}

function Counts({ r }: { r: ReplayResult }) {
  return (
    <div className="in-grid">
      <Card t="Checked" v={String(r.counts.evaluated)} s={`${r.counts.unevaluable} could not be evaluated; ${r.counts.notApplicable} not checked`} l="inferred" />
      <Card t="Allowed" v={String(r.counts.allowed)} s="would have gone through" l="inferred" />
      <Card t="Refused" v={String(r.counts.refused)} s={`${r.counts.refusedByMaxPerBuy} by max per buy, ${r.counts.refusedByTilt} by Tilt-shield; ${r.counts.trips} trips`} l="inferred" />
      <Card t="Refused buys" v={`${fmtS(r.refusedBuyUsd, 2)} USD`} s="value of buys refused; not a prevented loss" l="estimated" />
    </div>
  );
}

export function BacktestTab({ c }: { c: Ctx }) {
  const a = c.analysis;
  const [p, setP] = useState<ReplayParams>(c.installedParams ?? { maxPerBuyUsdt0: "1", tiltOn: true, tiltAfter: 4, tiltCooldownHours: 6 });
  const [scope, setScope] = useState<"xlayer" | "all-chains-illustrative">("xlayer");
  const [res, setRes] = useState<{ r: ReplayResult; pes: ReturnType<typeof score> } | null>(null);
  const [err, setErr] = useState("");
  const [par, setPar] = useState<{ allMatch: boolean; rows: { step: string; tx: string; actual: string; actualCode: number | null; replayed: string; replayedCode: number | null; match: boolean }[] } | null>(null);
  const [parBusy, setParBusy] = useState(false);
  if (!a) return <Empty c={c} />;
  const run = () => {
    setErr("");
    const pol = definition(p, c.evm, c.safe ?? "new", { chains: a.coverage.map((x) => x.chain), walletIds: [c.evm], periodStart: null, periodEnd: null }, [], Math.floor(Date.now() / 1000));
    const v = validate(pol);
    if (!v.ok) return setErr(v.errors.map((e) => `${e.field}: ${e.reason}`).join("; "));
    const r = replay(a.events, p, scope);
    setRes({ r, pes: score(a.events, a.ledger.buys, a.findings, a.coverage, p, r, scope === "xlayer") });
  };
  const runParity = async () => {
    setParBusy(true);
    try {
      setPar(await api("/parity"));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setParBusy(false);
    }
  };
  return (
    <>
      <Sec title="Replay a rule">
        <p className="small">Replays this wallet's history in order under guard v3's rules: each buy updates the Tilt-shield state; a refused transaction changes nothing, as on chain. <b>X Layer</b> uses only X Layer buys paid in USDT0 through SwapRouter02. <b>All chains, illustrative</b> treats every buy as if it were paid in USDT0; it cannot be enforced.</p>
        <ParamsForm p={p} set={setP} />
        <div className="in-row">
          <div className="seg" role="tablist" aria-label="Scope">
            <button type="button" role="tab" aria-selected={scope === "xlayer"} onClick={() => setScope("xlayer")}>X Layer</button>
            <button type="button" role="tab" aria-selected={scope !== "xlayer"} onClick={() => setScope("all-chains-illustrative")}>All chains, illustrative</button>
          </div>
          <button type="button" className="pill accent" onClick={run}>Run replay</button>
          {c.installedParams && <button type="button" className="pill line" onClick={() => setP(c.installedParams!)}>Use installed values</button>}
        </div>
        {err && <p className="err">{err}</p>}
      </Sec>
      {res && (
        <>
          <Counts r={res.r} />
          <Sec title="Policy Effectiveness Score">
            <Pes pes={res.pes} />
          </Sec>
          <Sec title="Assumptions">
            <ul className="in-list">{res.r.assumptions.map((x) => <li key={x}>{x}</li>)}</ul>
            {res.r.unsupported.length > 0 && <ul className="in-list">{res.r.unsupported.map((x) => <li key={x}><Lab s="unsupported" /> {x}</li>)}</ul>}
            <span className="small mono">run {res.r.runId}, {res.r.version}</span>
          </Sec>
          <Sec title="Decision trace">
            <Trace r={res.r} />
          </Sec>
        </>
      )}
      <Sec title="Parity with mainnet" aside={<button type="button" className="pill line" disabled={parBusy} onClick={runParity}>{parBusy ? "Checking…" : "Run the parity check"}</button>}>
        <p className="small">Replays the demo Safe's real guard v3 decisions on X Layer (allowed buys, a max-per-buy refusal, a Tilt-shield trip and pause) and compares each one with this replay.</p>
        {par && (
          <>
            <p>{par.allMatch ? <Lab s="active" t={`all ${par.rows.length} match`} /> : <Lab s="failed" t="mismatch" />}</p>
            <div className="in-tbl-wrap">
              <table className="in-tbl">
                <thead><tr><th>Tx</th><th>On chain</th><th>Replay</th><th></th></tr></thead>
                <tbody>
                  {par.rows.map((r) => (
                    <tr key={r.tx + r.step}>
                      <td className="mono small"><a href={EXPLORER_TX(r.tx)} target="_blank" rel="noreferrer">{short(r.tx)}</a><div className="small">{r.step}</div></td>
                      <td>{r.actual}{r.actualCode !== null ? ` (code ${r.actualCode})` : ""}</td>
                      <td>{r.replayed}{r.replayedCode !== null ? ` (code ${r.replayedCode})` : ""}</td>
                      <td><Lab s={r.match ? "active" : "failed"} t={r.match ? "match" : "differs"} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Sec>
    </>
  );
}

function Pes({ pes }: { pes: ReturnType<typeof score> }) {
  return (
    <>
      <div className="in-row">
        <span className="in-val">{pes.score === null ? "not evaluable" : `${pes.score} / 100`}</span>
        <span className="small">{pes.version}; {pes.targetEventIds.length} target events</span>
      </div>
      <div className="in-tbl-wrap">
        <table className="in-tbl">
          <thead><tr><th>Component</th><th className="r">Weight</th><th className="r">Score</th><th style={{ width: "26%" }}></th><th>Why</th></tr></thead>
          <tbody>
            {pes.components.map((x) => (
              <tr key={x.key}>
                <td>{x.label}</td>
                <td className="r mono">{Math.round(x.weight * 100)}%</td>
                <td className="r mono">{x.score ?? "n/a"}</td>
                <td><div className="in-bar"><i style={{ width: `${x.score ?? 0}%` }} /></div></td>
                <td className="small">{x.why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pes.tradeoffs.length > 0 && <ul className="in-list">{pes.tradeoffs.map((t) => <li key={t}>{t}</li>)}</ul>}
    </>
  );
}

function Trace({ r }: { r: ReplayResult }) {
  const [all, setAll] = useState(false);
  const rows = all ? r.trace : r.trace.filter((x) => x.decision !== "not_applicable");
  return (
    <>
      <label className="small"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show transactions the guard does not check</label>
      <div className="in-tbl-wrap">
        <table className="in-tbl">
          <thead><tr><th>Time (UTC)</th><th>Chain</th><th>Action</th><th>Decision</th><th>Reason</th><th className="r">Buys this half hour</th><th>Tilt</th></tr></thead>
          <tbody>
            {rows.slice(0, 400).map((x, i) => (
              <tr key={i}>
                <td className="mono">{ts(x.at)}</td>
                <td>{CHAIN_LABEL[x.chain as keyof typeof CHAIN_LABEL] ?? x.chain}{x.illustrative ? <div className="small">illustrative</div> : null}</td>
                <td>{x.action}</td>
                <td><Lab s={x.decision} t={x.decision === "not_applicable" ? "not checked" : x.decision} />{x.tripped ? <> <Lab s="triggered" t="trips" /></> : null}</td>
                <td className="small">{x.reason}{x.code !== null ? ` (code ${x.code})` : ""}</td>
                <td className="r mono">{x.stateAfter.count}</td>
                <td className="small">{x.stateAfter.latched ? `paused since ${ts(x.stateAfter.trippedAt)}` : "open"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 400 && <p className="small">Showing 400 of {rows.length}.</p>}
    </>
  );
}

// ------------------------------------------------------------------ Protection

/** What the owner signs. Install: one batch (no Fengce guard yet). Change: one direct Safe transaction per call,
 * because guard v3 refuses any guard or Safe settings call inside a batch (FengceInnerAdminDenied). */
const safeTxs = (mode: "install" | "change", calls: { to: Address; data: `0x${string}`; value: bigint; label: string }[]) =>
  mode === "install" ? [{ ...multiSend(calls), label: "install" }] : calls.map((x) => ({ to: x.to, data: x.data, operation: 0 as const, label: x.label }));

/** One plain sentence for a refusal, instead of the raw error name. */
const plainReason = (code: string, text: string) =>
  ({
    FengceInnerAdminDenied: "The guard does not accept limit changes inside a batch. Reload the page and try again; each change is then signed on its own.",
    WAIT: "This loosens a limit, so it has to be scheduled and applies after one day.",
    FengceNotOwner: "Only an owner of this Safe can make this change. Connect the owner wallet.",
  })[code] ?? `The Safe would refuse this change (${text}). Try a smaller step, or change it on the Limits page.`;

const factoryAbi = parseAbi(["function createProxyWithNonce(address singleton, bytes initializer, uint256 saltNonce) returns (address proxy)"]);
const STATE_TEXT: Partial<Record<PolicyState, string>> = {
  draft: "Draft",
  validated: "Validated",
  simulated: "Simulated",
  awaiting_user_approval: "Waiting for your approval",
  installation_pending: "Sent, waiting for readback",
  active: "Active (read back from X Layer)",
  triggered: "Active, Tilt-shield tripped now",
  change_pending: "Change scheduled",
  failed: "Readback does not match",
  unsupported: "Not installable here",
};

export function ProtectionTab({ c }: { c: Ctx }) {
  const a = c.analysis;
  const rec = useMemo(() => (a ? recommend(a, c.evm, c.safe ?? "new", c.installedParams, Math.floor(Date.now() / 1000)) : null), [a, c.evm, c.safe, c.installedParams]);
  const [p, setP] = useState<ReplayParams | null>(null);
  const params = p ?? (rec?.recommended?.policy.parameters as ReplayParams | undefined) ?? c.installedParams ?? { maxPerBuyUsdt0: "1", tiltOn: true, tiltAfter: 4, tiltCooldownHours: 6 };
  const [compiled, setCompiled] = useState<{ out: Compiled | Rejected; pol: PolicyDefinition; mode: "create" | "install" | "change"; sim?: { ok: boolean; reason?: string } } | null>(null);
  // A review is valid only for the values it compiled: if the form's values change underneath it (a new analysis, a
  // new recommendation, another Safe), the review is dropped so nothing stale can be signed.
  const paramsKey = JSON.stringify(params);
  useEffect(() => {
    if (compiled && JSON.stringify(compiled.pol.parameters) !== paramsKey) {
      setCompiled(null);
      setApproved(false);
      setState("draft");
    }
  }, [paramsKey, compiled]);
  /** where the readback's "expected" column comes from */
  const [rbSource, setRbSource] = useState("");
  const [approved, setApproved] = useState(false);
  const [state, setState] = useState<PolicyState>("draft");
  /** the last outcome of signing; a hash only when a transaction was really sent */
  const [status, setStatus] = useState<{ ok: boolean; text: string; hash?: string } | null>(null);
  const [rb, setRb] = useState<Readback | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const inst = c.installed;
  const mode: "create" | "install" | "change" | "blocked" = !c.safe ? "create" : !inst ? "blocked" : inst.engine === "v3" ? "change" : inst.guardOn ? "blocked" : "install";
  const mon = useMemo(() => (a && c.rows ? monitor(c.rows, a.ledger, c.installedParams?.maxPerBuyUsdt0 ?? null, Math.floor(Date.now() / 1000)) : null), [a, c.rows, c.installedParams]);

  const edit = (np: ReplayParams) => {
    setP(np);
    setCompiled(null);
    setApproved(false);
    setState("draft");
  };

  const review = async () => {
    setErr("");
    setStatus(null);
    setApproved(false);
    if (mode === "blocked") return setErr(inst ? "This Safe runs the older guard (v2): moving to v3 needs the 2-day recovery first (on /wallet)." : "Still reading the Safe.");
    const pol = { ...definition(params, c.evm, c.safe ?? "new", rec?.recommended?.policy.analysisScope ?? { chains: ["xlayer"], walletIds: [c.evm], periodStart: null, periodEnd: null }, rec?.recommended?.policy.rationaleFindingIds ?? [], Math.floor(Date.now() / 1000)) };
    let out: Compiled | Rejected;
    if (mode === "create") out = compile(pol, { mode: "create", owner: c.account!, saltNonce: BigInt(Date.now()) });
    else if (mode === "install") out = compile(pol, { mode: "install", safe: c.safe! });
    else out = compile(pol, { mode: "change", safe: c.safe!, current: { maxPerBuy: inst!.maxPerBuy, rules: inst!.v3!.rules, tiltAfter: inst!.v3!.tilt?.tripAt ?? null, tradesPerHour: inst!.trades?.perHour ?? 0 } });
    if (!out.ok) {
      setState("draft");
      return setCompiled({ out, pol, mode });
    }
    setState("validated");
    // simulate exactly what will be signed
    let sim: { ok: boolean; reason?: string };
    try {
      if (mode === "create") {
        await client.call({ account: c.account!, to: ENGINE.safeFactory, data: out.tx!.data });
        sim = { ok: true };
      } else {
        const calls = out.calls.map((x) => (x.schedule ? scheduleCall(x) : x));
        sim = { ok: true };
        for (const t of safeTxs(mode, calls)) {
          const r = await simulateSafeTx(c.account!, c.safe!, t);
          if (!r.ok) {
            sim = { ok: false, reason: `${t.label === "install" ? "" : `${t.label}: `}${plainReason(r.reason.code, r.reason.text)}` };
            break;
          }
        }
      }
    } catch (e) {
      sim = { ok: false, reason: plainReason("", (e as Error).message.split("\n")[0]) };
    }
    setCompiled({ out, pol, mode, sim });
    setState(sim.ok ? "awaiting_user_approval" : "failed");
  };

  const sign = async () => {
    if (!compiled?.out.ok || !approved) return;
    const out = compiled.out;
    const keep = params; // the form keeps these on cancel or error
    const sent: string[] = [];
    setBusy(true);
    setErr("");
    setStatus(null);
    try {
      let safe = c.safe;
      if (compiled.mode === "create") {
        const s = await client.call({ account: c.account!, to: ENGINE.safeFactory, data: out.tx!.data });
        safe = getAddress(decodeFunctionResult({ abi: factoryAbi, functionName: "createProxyWithNonce", data: s.data! }) as Address);
        const r = await sendFromWallet(ENGINE.safeFactory, out.tx!.data);
        sent.push(r.hash);
        if (r.status !== "success") throw new Error("Creating the Safe reverted on chain; nothing changed.");
        // record the approved policy before the page switches to the new Safe
        await put(k.policies(safe), { policy: compiled.pol, policyHash: out.policyHash, tx: r.hash, at: Math.floor(Date.now() / 1000) });
        chooseSafe(safe);
      } else {
        const calls = out.calls.map((x) => (x.schedule ? scheduleCall(x) : x));
        if (!calls.length) throw new Error("Nothing to change.");
        // one signature per transaction; each is simulated again right before it is sent
        for (const t of safeTxs(compiled.mode as "install" | "change", calls)) {
          const sim = await simulateSafeTx(c.account!, safe!, t);
          if (!sim.ok) throw new Error(plainReason(sim.reason.code, sim.reason.text));
          const r = await sendFromWallet(safe!, sim.data);
          sent.push(r.hash);
          if (r.status !== "success") throw new Error("The transaction reverted on chain; this change did not apply.");
        }
      }
      await put(k.policies(safe!), { policy: compiled.pol, policyHash: out.policyHash, tx: sent[sent.length - 1], at: Math.floor(Date.now() / 1000) });
      const scheduled = out.calls.some((x) => x.schedule);
      // success: clear the review, reset the form to what the Safe now runs, refresh the readback
      setCompiled(null);
      setApproved(false);
      setStatus({ ok: true, text: compiled.mode === "create" ? "Safe created" : scheduled ? "Change sent; the loosening applies after one day" : "Change sent", hash: sent[sent.length - 1] });
      const fresh = await readInstalled(safe!).catch(() => null);
      setP(fresh && fresh.engine === "v3" && fresh.v3 && fresh.maxPerBuy !== null ? { maxPerBuyUsdt0: D(fresh.maxPerBuy.toString()).div(1e6).toFixed(), tiltOn: fresh.v3.rules.tiltOn, tiltAfter: fresh.v3.tilt?.tripAt ?? keep.tiltAfter, tiltCooldownHours: fresh.v3.rules.tiltCooldown / 3600 } : keep);
      const back = await readBack(safe!, compiled.pol.parameters, scheduled ? 1 : 0);
      setRbSource(`the policy you approved and signed (hash ${short(out.policyHash, 6)})`);
      setRb(back);
      setState(back.state);
      await c.refreshInstalled();
    } catch (e) {
      // cancel or error: clear the review, keep the form values, one plain line; a hash only if something was sent
      const m = (e as { shortMessage?: string }).shortMessage ?? (e as Error).message ?? "";
      const cancelled = (e as { code?: number }).code === 4001 || /reject|denied|cancel/i.test(m);
      setCompiled(null);
      setApproved(false);
      setP(keep);
      setState("draft");
      const text = cancelled ? "Cancelled in wallet" : m.split("\n")[0];
      setStatus(sent.length ? { ok: false, text: `${sent.length} of the changes sent, then: ${text}`, hash: sent[sent.length - 1] } : { ok: false, text });
    } finally {
      setBusy(false);
    }
  };

  const check = async () => {
    if (!c.safe) return;
    setBusy(true);
    try {
      // compare with the policy approved for this Safe in this browser; the form is only a fallback, and says so
      const saved = await get<{ policy: PolicyDefinition; policyHash: string; at: number }>(k.policies(c.safe));
      const back = await readBack(c.safe, saved?.policy.parameters ?? params);
      setRbSource(saved ? `the policy you approved on ${day(saved.at)} (hash ${short(saved.policyHash, 6)})` : "the values in the form above: no policy approved for this Safe is recorded in this browser");
      setRb(back);
      setState(back.state);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Sec title="What Fengce can enforce">
        <div className="in-tbl-wrap">
          <table className="in-tbl">
            <thead><tr><th>Rule</th><th>Status</th><th>Why</th></tr></thead>
            <tbody>
              {CAPABILITIES.map((x) => (
                <tr key={x.key}><td>{x.name}</td><td><Lab s={x.label} /></td><td className="small">{x.why}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Sec>
      {!a ? (
        <Empty c={c} />
      ) : rec && (
        <Sec title="Recommendation">
          {rec.recommended ? (
            <div className="in-detail">
              <div className="in-row" style={{ justifyContent: "space-between" }}>
                <h3 style={{ fontFamily: "var(--fd)", fontWeight: 400, fontSize: 22, margin: 0 }}>{rec.recommended.name}</h3>
                <span>{rec.evidenceSource === "xlayer" ? <Lab s="observed" t="from X Layer buys" /> : <Lab s="estimated" t="from all chains, illustrative" />}</span>
              </div>
              <ul className="in-list">{rec.recommended.rationale.map((x) => <li key={x}>{x}</li>)}</ul>
              <Pes pes={rec.recommended.pes} />
              {rec.alternatives.length > 0 && (
                <>
                  <span className="lbl">Alternatives</span>
                  <div className="in-tbl-wrap">
                    <table className="in-tbl">
                      <thead><tr><th>Candidate</th><th>Max per buy</th><th>Tilt-shield</th><th className="r">Refused</th><th className="r">PES</th><th></th></tr></thead>
                      <tbody>
                        {[rec.recommended, ...rec.alternatives].map((x) => (
                          <tr key={x.name}>
                            <td>{x.name}</td>
                            <td className="mono">{x.policy.parameters.maxPerBuyUsdt0} USDT0</td>
                            <td className="small">{x.policy.parameters.tiltOn ? `${x.policy.parameters.tiltAfter} per half hour, ${x.policy.parameters.tiltCooldownHours} h` : "off"}</td>
                            <td className="r mono">{x.replay.counts.refused} / {x.replay.counts.evaluated}</td>
                            <td className="r mono">{x.pes.score ?? "n/a"}</td>
                            <td><button type="button" className="pill line" onClick={() => edit(x.policy.parameters as ReplayParams)}>Use</button></td>
                          </tr>
                        ))}
                        {rec.baselines.map((b) => (
                          <tr key={b.name}><td>{b.name}</td><td colSpan={2} className="small">baseline</td><td className="r mono">{b.counts.refused} / {b.counts.evaluated}</td><td></td><td></td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          ) : (
            <Callout id="no-recommendation" text="No recommendation yet: too few buys. You can set limits by hand below." />
          )}
          {rec.analysisOnly.length > 0 && (
            <>
              <span className="lbl">Seen in the data, but no X Layer rule can act on it</span>
              <ul className="in-list">{rec.analysisOnly.map((x) => <li key={x.title}>{x.title} <Lab s={x.label} /><div className="small">{x.why}</div></li>)}</ul>
            </>
          )}
        </Sec>
      )}
      <Sec title={mode === "create" ? "Create a Safe with these limits" : mode === "install" ? "Install on this Safe" : mode === "change" ? "Change the installed limits" : "Install"}>
        <ParamsForm p={params} set={edit} disabled={busy} lockTiltAfter={mode === "change" ? inst?.v3?.tilt?.tripAt : null} />
        <p className="small">
          {mode === "create" && "No Safe is chosen: this creates a new Safe owned by your wallet, with guard v3 and these limits in one transaction."}
          {mode === "install" && "Installs guard v3 and these limits on the chosen Safe in one Safe transaction."}
          {mode === "change" && "Tightening applies at once. Loosening a limit is scheduled by the guard and applies after a 1-day wait. The buy count of Tilt-shield is fixed at install."}
          {mode === "blocked" && (inst ? "This Safe runs the older guard (v2); the move to v3 needs the 2-day recovery on /wallet first." : "Reading the Safe.")}
        </p>
        <div className="in-row">
          <button type="button" className="pill line" disabled={mode === "blocked" || busy} onClick={review}>Validate and simulate</button>
          <span>State: <Lab s={state} t={STATE_TEXT[state] ?? state} /></span>
        </div>
        {compiled && !compiled.out.ok && (
          <ul className="in-list err">{compiled.out.errors.map((e) => <li key={e.field + e.reason}>{e.field}: {e.reason}</li>)}</ul>
        )}
        {compiled?.out.ok && (
          <div className="in-detail">
            <span className="lbl">Review</span>
            <ul className="in-list">{compiled.out.summary.map((s) => <li key={s}>{s}</li>)}</ul>
            <dl className="in-kv">
              <dt>Policy hash</dt><dd className="mono small">{compiled.out.policyHash}</dd>
              <dt>Signed by</dt><dd className="mono">{c.account}</dd>
              <dt>Sent to</dt><dd className="mono">{compiled.mode === "create" ? `Safe factory ${short(ENGINE.safeFactory)}` : `your Safe ${c.safe}`}</dd>
              <dt>Simulation</dt><dd>{compiled.sim?.ok ? <Lab s="active" t="passes" /> : <><Lab s="failed" t="fails" /> <span className="small">{compiled.sim?.reason}</span></>}</dd>
            </dl>
            {compiled.out.calls.length > 0 && (
              <ul className="in-list">{compiled.out.calls.map((x, i) => <li key={i}>{x.label} {x.schedule ? <Lab s="change_pending" t="scheduled, 1 day" /> : <Lab s="" t="direct" />}</li>)}</ul>
            )}
            {compiled.mode === "change" && compiled.out.calls.length > 1 && <p className="small">Each change is its own transaction: your wallet asks for {compiled.out.calls.length} signatures.</p>}
            {compiled.out.notes.map((n) => <p key={n} className="small">{n}</p>)}
            <label className="small"><input type="checkbox" checked={approved} disabled={!compiled.sim?.ok || busy} onChange={(e) => setApproved(e.target.checked)} /> I reviewed these limits. They apply to X Layer only and I sign them in my wallet.</label>
            <div className="in-row">
              <button type="button" className="pill accent" disabled={!approved || busy || !compiled.sim?.ok} onClick={sign}>{busy ? "Waiting for confirmation" : "Sign in my wallet"}</button>
            </div>
          </div>
        )}
        {busy && <p className="small" aria-live="polite">Waiting for confirmation</p>}
        {!busy && status && (
          <p className={status.ok ? "small" : "err"} aria-live="polite">
            {status.text}
            {status.hash && <> · <a className="mono" href={EXPLORER_TX(status.hash)} target="_blank" rel="noreferrer">View on OKLink {short(status.hash)}</a></>}
          </p>
        )}
        {err && <p className="err">{err}</p>}
      </Sec>
      {c.safe && (
        <Sec title="Readback from X Layer" aside={<button type="button" className="pill line" disabled={busy} onClick={check}>Check now</button>}>
          <p className="small">Active is shown only when every value below matches the Safe's guard on chain.{rbSource && <> Expected values: {rbSource}.</>}</p>
          {rb && (
            <div className="in-tbl-wrap">
              <table className="in-tbl">
                <thead><tr><th>Setting</th><th>Expected</th><th>On chain</th><th></th></tr></thead>
                <tbody>
                  {rb.checks.map((x) => (
                    <tr key={x.field}><td>{x.field}</td><td className="mono">{x.expected}</td><td className="mono">{x.onChain}</td><td><Lab s={x.ok ? "active" : "failed"} t={x.ok ? "match" : "differs"} /></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Sec>
      )}
      {mon && (
        <Sec title="Monitoring">
          <div className="in-grid">
            <Card t="Allowed, last 30 days" v={String(mon.counts.allowed)} s="guarded actions" l="observed" />
            <Card t="Refused, last 30 days" v={String(mon.counts.refused)} s={Object.entries(mon.counts.byReason).map(([r, n]) => `${n} x ${r}`).join("; ") || "none"} l="observed" />
            <Card t="Median buy, last 7 days" v={mon.drift.recentMedianBuy ? `${fmtS(mon.drift.recentMedianBuy, 2)} USD` : "n/a"} s={`prior 30 days: ${mon.drift.baselineMedianBuy ? fmtS(mon.drift.baselineMedianBuy, 2) : "n/a"} (${mon.drift.recentBuys} vs ${mon.drift.baselineBuys} buys)`} l="estimated" />
          </div>
          {mon.suggestions.length ? (
            <ul className="in-list">{mon.suggestions.map((s) => <li key={s.what}><Lab s="" t={s.direction} /> {s.what}<div className="small">{s.why} {s.how}</div></li>)}</ul>
          ) : (
            <p className="small">No change suggested. Suggestions are never applied without your signature.</p>
          )}
        </Sec>
      )}
    </>
  );
}

// ------------------------------------------------------------------ Wallets

type SolProvider = { connect: () => Promise<{ publicKey: { toString(): string } }>; signMessage: (m: Uint8Array, enc?: string) => Promise<{ signature: Uint8Array } | Uint8Array> };
const b58 = (bytes: Uint8Array) => {
  const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let s = "";
  while (n > 0n) {
    s = A[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    s = "1" + s;
  }
  return s;
};

export function WalletsTab({ c }: { c: Ctx }) {
  const [session, setSession] = useState<string | null>(() => localStorage.getItem(sessionKey(c.account ?? "")));
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const sol = (window as unknown as { solana?: SolProvider; phantom?: { solana?: SolProvider } }).phantom?.solana ?? (window as unknown as { solana?: SolProvider }).solana;

  const wrap = async (f: () => Promise<void>) => {
    setErr("");
    setMsg("");
    setBusy(true);
    try {
      await f();
    } catch (e) {
      setErr((e as Error).message.split("\n")[0]);
    } finally {
      setBusy(false);
    }
  };

  const proveEvm = () =>
    wrap(async () => {
      const ch = await api<{ message: string; token: string }>("/challenge", { body: { action: "analyze-evm", chain: "evm", address: c.account, evm: c.account } });
      const provider = c.provider;
      if (!provider) throw new Error("No wallet provider");
      const signature = (await provider.request({ method: "personal_sign", params: [ch.message, c.account] })) as string;
      const v = await api<{ session: string }>("/verify", { body: { token: ch.token, signature } });
      localStorage.setItem(sessionKey(c.account!), v.session);
      setSession(v.session);
      setMsg("Ownership proved for 24 hours. Your analyses are now saved to the database.");
    });

  const linkSolana = () =>
    wrap(async () => {
      if (!sol) throw new Error("No Solana wallet found in this browser (Phantom, Solflare or Backpack).");
      if (!session) throw new Error("Prove the EVM wallet first.");
      const { publicKey } = await sol.connect();
      const address = publicKey.toString();
      const ch = await api<{ message: string; token: string }>("/challenge", { body: { action: "link-solana", chain: "solana", address, evm: c.account } });
      const signed = await sol.signMessage(new TextEncoder().encode(ch.message), "utf8");
      const sig = signed instanceof Uint8Array ? signed : signed.signature;
      const r = await api<{ linked: { address: string; verifiedAt: number }; stored: string }>("/link", { body: { session, token: ch.token, signature: b58(sig) } });
      await put(k.links(c.account!), { address: r.linked.address, verifiedAt: r.linked.verifiedAt });
      c.setSolana({ address: r.linked.address, verifiedAt: r.linked.verifiedAt });
      setMsg(`Linked ${short(r.linked.address)}. Solana is analysis only.`);
    });

  const unlink = () =>
    wrap(async () => {
      if (session) await api("/unlink", { body: { session, chain: "solana" } });
      await del(k.links(c.account!));
      c.setSolana(null);
      setMsg("Unlinked. Data already read stays in this browser.");
    });

  return (
    <>
      <Sec title="Wallets">
        <div className="in-tbl-wrap">
          <table className="in-tbl">
            <thead><tr><th>Wallet</th><th>Address</th><th>Chains</th><th>Role</th><th>Proof</th></tr></thead>
            <tbody>
              <tr><td>Connected EVM wallet</td><td className="mono">{c.account}</td><td>X Layer, Ethereum</td><td><Lab s="observed" t="signs on X Layer" /></td><td>{session ? <Lab s="active" t="signed message" /> : <Lab s="" t="connected" />}</td></tr>
              {c.safe && <tr><td>Safe</td><td className="mono">{c.safe}</td><td>X Layer</td><td><Lab s="observed" t="enforcement" /></td><td><Lab s="" t="owned by the wallet" /></td></tr>}
              <tr><td>Solana wallet</td><td className="mono">{c.solana?.address ?? "not linked"}</td><td>Solana</td><td><Lab s="estimated" t="analysis only" /></td><td>{c.solana ? <Lab s="active" t={`signed ${day(c.solana.verifiedAt)}`} /> : ""}</td></tr>
            </tbody>
          </table>
        </div>
        <div className="in-row">
          <button type="button" className="pill line" disabled={busy} onClick={proveEvm}>{session ? "Prove again" : "Prove the EVM wallet"}</button>
          {c.solana ? (
            <button type="button" className="pill line" disabled={busy} onClick={unlink}>Unlink Solana</button>
          ) : (
            <button type="button" className="pill accent" disabled={busy || !session} onClick={linkSolana}>Link a Solana wallet</button>
          )}
        </div>
        <p className="small">Linking asks the Solana wallet to sign a short message naming this site, both addresses, a one-time code and an expiry. Nothing is sent on chain and no key leaves your wallets.</p>
        {msg && <Callout id="wallets-msg" text={msg} />}
        {err && <p className="err">{err}</p>}
      </Sec>
      <Sec title="Coverage">
        <CoverageTable cov={c.coverage} />
        <div className="in-row">
          {c.coverage.filter((x) => x.address).map((x) => (
            <button key={x.chain} type="button" className="pill line" disabled={c.busy} onClick={() => c.run([x.chain])}>Re-index {CHAIN_LABEL[x.chain]}</button>
          ))}
        </div>
      </Sec>
    </>
  );
}
