// /intelligence: Overview, Intelligence, Activity, Backtesting, Protection, Wallets. Analysis runs in this browser on
// data from X Layer (public RPC) and OnchainOS (through /api/intelligence); nothing here signs without the owner.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { readInstalled, type Installed } from "../../fengce/reads";
import { safeActivity, type ActivityRow } from "../../fengce/chainActivity";
import { openWallet, short } from "../../fengce/ui";
import { useWallet } from "../../fengce/wallet";
import { api, exportSnapshot, fetchPrices, importSnapshot, loadCoverage, loadEvents, sessionKey, step, type Snapshot } from "../ingest";
import { analyze, type Analysis } from "../pipeline";
import { get, k } from "../store";
import { CHAINS, type ChainCoverage, type NormalizedEvent } from "../types";
import type { ReplayParams } from "../replay";
import { ActivityTab, BacktestTab, IntelligenceTab, OverviewTab, ProtectionTab, WalletsTab } from "./panels";
import "./intel.css";

type Tab = "overview" | "intelligence" | "activity" | "backtesting" | "protection" | "wallets";
const TABS: [Tab, string][] = [
  ["overview", "Overview"],
  ["intelligence", "Intelligence"],
  ["activity", "Activity"],
  ["backtesting", "Backtesting"],
  ["protection", "Protection"],
  ["wallets", "Wallets"],
];

export interface Ctx {
  evm: string;
  account: Address | null;
  safe: Address | null;
  solana: { address: string; verifiedAt: number } | null;
  setSolana: (s: { address: string; verifiedAt: number } | null) => void;
  coverage: ChainCoverage[];
  analysis: Analysis | null;
  installed: Installed | null;
  installedParams: ReplayParams | null;
  rows: ActivityRow[] | null;
  run: (chains?: string[]) => Promise<void>;
  busy: boolean;
  log: string[];
  refreshInstalled: () => Promise<void>;
  go: (t: Tab) => void;
  provider: { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> } | null;
}

export function IntelligenceApp({ only }: { only?: "wallets" } = {}) {
  const w = useWallet();
  const [subject, setSubject] = useState<"safe" | "account">("safe");
  const evm = (subject === "safe" && w.safe ? w.safe : w.account) ?? "";
  const [tab, setTab] = useState<Tab>(only ?? ((new URLSearchParams(location.search).get("tab") as Tab) || "overview"));
  const [solana, setSolanaState] = useState<{ address: string; verifiedAt: number } | null>(null);
  const [coverage, setCoverage] = useState<ChainCoverage[]>([]);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [installed, setInstalled] = useState<Installed | null>(null);
  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const say = useCallback((s: string) => setLog((l) => [...l.slice(-40), `${new Date().toISOString().slice(11, 19)} ${s}`]), []);

  const recompute = useCallback(async (cov: ChainCoverage[]) => {
    if (!evm) return;
    const evs: NormalizedEvent[] = [];
    for (const c of cov) if (c.address && c.status !== "not_connected") evs.push(...(await loadEvents(evm, c.chain, c.address)));
    const prices = (await get<Record<string, [number, string][]>>(k.prices(evm))) ?? {};
    setAnalysis(evs.length || cov.some((c) => c.status !== "pending" && c.status !== "not_connected") ? analyze(evm, evs, prices, cov) : null);
  }, [evm]);

  // load what this browser already has for this wallet
  useEffect(() => {
    setAnalysis(null);
    setCoverage([]);
    if (!evm || !w.account) return;
    (async () => {
      const link = (await get<{ address: string; verifiedAt: number }>(k.links(w.account!))) ?? null;
      setSolanaState(link);
      let cov = await loadCoverage(evm, link?.address ?? null);
      // nothing in this browser: restore the copy kept on the server for this wallet, if there is one
      const session = localStorage.getItem(sessionKey(w.account!));
      if (session && cov.every((c) => c.eventCount === 0 && (c.status === "pending" || c.status === "not_connected"))) {
        const r = await api<{ found: boolean; snapshot: Snapshot | null; updatedAt: string | null; stored: string }>("/analysis/load", { body: { session, subject: evm } }).catch(() => null);
        if (r?.found && r.snapshot) {
          await importSnapshot(evm, r.snapshot);
          cov = await loadCoverage(evm, link?.address ?? null);
          say(`Restored from server storage (${r.stored}, saved ${r.updatedAt || "earlier"})`);
        }
      }
      setCoverage(cov);
      await recompute(cov);
    })();
  }, [evm, w.account, recompute, say]);

  const refreshInstalled = useCallback(async () => {
    if (!w.safe) return setInstalled(null);
    setInstalled(await readInstalled(w.safe).catch(() => null));
  }, [w.safe]);
  useEffect(() => {
    void refreshInstalled();
    setRows(null);
    if (w.safe) safeActivity(w.safe, 25).then(setRows, () => setRows([]));
  }, [w.safe, refreshInstalled]);

  const installedParams: ReplayParams | null = useMemo(() => {
    if (!installed || installed.engine !== "v3" || installed.maxPerBuy === null || !installed.v3) return null;
    return { maxPerBuyUsdt0: (Number(installed.maxPerBuy) / 1e6).toString(), tiltOn: installed.v3.rules.tiltOn, tiltAfter: installed.v3.tilt?.tripAt ?? 4, tiltCooldownHours: installed.v3.rules.tiltCooldown / 3600 };
  }, [installed]);

  const run = useCallback(
    async (chainsOnly?: string[]) => {
      if (!evm) return;
      setBusy(true);
      try {
        let cov = await loadCoverage(evm, solana?.address ?? null);
        for (const c of cov) {
          if (!c.address || (chainsOnly && !chainsOnly.includes(c.chain))) continue;
          say(`${c.chain}: starting`);
          let cur = c;
          for (let i = 0; i < 2000; i++) {
            cur = await step(evm, c.chain, c.address, 180, say);
            cov = cov.map((x) => (x.chain === c.chain ? cur : x));
            setCoverage(cov);
            if (cur.status !== "indexing") break;
          }
          say(`${c.chain}: ${cur.status}, ${cur.eventCount} events`);
        }
        const evs: NormalizedEvent[] = [];
        for (const c of cov) if (c.address) evs.push(...(await loadEvents(evm, c.chain, c.address)));
        await fetchPrices(evm, evs, say);
        await recompute(cov);
        say("Analysis updated");
        const session = w.account ? localStorage.getItem(sessionKey(w.account)) : null;
        if (session) {
          const r = await api<{ stored: string }>("/analysis/save", { body: { session, subject: evm, snapshot: await exportSnapshot(evm) } }).catch((e) => ({ stored: `not saved: ${(e as Error).message}` }));
          say(`Server copy: ${r.stored}`);
        } else say("Not saved on the server: prove the EVM wallet under Wallets to keep a server copy");
      } catch (e) {
        say(`Error: ${(e as Error).message}`);
      } finally {
        setBusy(false);
      }
    },
    [evm, solana, say, recompute, w.account],
  );

  const setSolana = (s: { address: string; verifiedAt: number } | null) => {
    setSolanaState(s);
    void loadCoverage(evm, s?.address ?? null).then((c) => {
      setCoverage(c);
      void recompute(c);
    });
  };

  const ctx: Ctx = { evm, account: w.account, safe: w.safe, solana, setSolana, coverage, analysis, installed, installedParams, rows, run, busy, log, refreshInstalled, go: setTab, provider: (w.wallet?.provider as Ctx["provider"]) ?? null };
  const partial = coverage.some((c) => c.status === "partial" || c.status === "failed" || c.status === "indexing" || c.status === "pending");

  return (
    <main className="pg w in-page">
      <div className="in-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <span className="lbl">{only ? "Connected wallets" : "Wallet intelligence"} {evm ? `· ${short(evm)}` : ""}</span>
          <h1 className="disp" style={{ fontSize: 46 }}>{only ? "Wallets" : "Intelligence"}</h1>
        </div>
        <div className="in-row">
          {w.account && w.safe && (
            <div className="seg" role="tablist" aria-label="Wallet to analyse">
              <button type="button" role="tab" aria-selected={subject === "safe"} onClick={() => setSubject("safe")}>Safe {short(w.safe)}</button>
              <button type="button" role="tab" aria-selected={subject === "account"} onClick={() => setSubject("account")}>Owner {short(w.account)}</button>
            </div>
          )}
          {!w.account ? (
            <button type="button" className="pill accent" onClick={openWallet}>Connect a wallet</button>
          ) : (
            <button type="button" className="pill accent" disabled={busy} onClick={() => run()}>{busy ? "Analysing…" : analysis ? "Refresh analysis" : "Analyse this wallet"}</button>
          )}
        </div>
      </div>
      <p className="in-scope">
        <b>Enforcement is X Layer only</b>, by Fengce guard v3 on a Safe you sign for. <b>Ethereum and Solana are analysis only.</b> Values are labelled observed, estimated, inferred, unsupported or unknown.
        {coverage.length > 0 && (partial ? " Coverage is partial on at least one chain: this is not a complete analysis." : "")}
      </p>
      {!only && <div className="tabs" role="tablist" aria-label="Sections">
        {TABS.map(([t, l]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{l}</button>
        ))}
      </div>}
      {!w.account ? (
        <p className="body">Connect the EVM wallet you use on X Layer. The same address is analysed on Ethereum; a Solana wallet can be linked under Wallets.</p>
      ) : (
        <>
          {tab === "overview" && <OverviewTab c={ctx} />}
          {tab === "intelligence" && <IntelligenceTab c={ctx} />}
          {tab === "activity" && <ActivityTab c={ctx} />}
          {tab === "backtesting" && <BacktestTab c={ctx} />}
          {tab === "protection" && <ProtectionTab c={ctx} />}
          {tab === "wallets" && <WalletsTab c={ctx} />}
        </>
      )}
      {log.length > 0 && (
        <div className="in-log" aria-live="polite">
          {log.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      )}
      <span className="small muted">Chains: {CHAINS.join(", ")}. Data stays in this browser until a database is attached.</span>
    </main>
  );
}
