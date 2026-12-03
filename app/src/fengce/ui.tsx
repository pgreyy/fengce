import { StrictMode, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { PRODUCT_NAME, REPO, TAPE_NAME } from "../brand";
import { checkExistingSafe, type SafeCheck } from "./addSafe";
import { createSafe, useOwnedSafes } from "./safes";
import { chooseSafe, connect, disconnect, useWallet } from "./wallet";
import "./styles.css";

// ------------------------------------------------------------------ routes (static pages, relative links: works on DeWeb)
export type Page = "" | "start" | "limits" | "wallet" | "tilt-shield" | "simulator" | "agents" | "docs" | "install" | "onboard" | "intelligence" | "wallets";
let DEPTH = 0;
export function href(page: Page, q?: Record<string, string>, hash?: string) {
  const base = DEPTH === 0 ? "./" : "../";
  return `${base}${page ? `${page}/` : ""}${q ? `?${new URLSearchParams(q)}` : ""}${hash ? `#${hash}` : ""}`;
}
/** The archived earlier site (static, under /old/; not in the main nav). */
export const oldHref = () => `${DEPTH === 0 ? "./" : "../"}old/`;
export function param(name: string) {
  return new URLSearchParams(location.search).get(name);
}
/** Anchors of the circuits listed on /docs (Circuits). Every circuit ID shown in the app links to one of them. */
export const CIRCUIT = { maxBuy: "c-max-per-buy", counter: "c-trades-per-hour", tiltLatch: "c-tilt-latch", deweb: "c-6-2-180", catalog: "c-catalog" } as const;
export const circuitHref = (anchor: string) => href("docs", { tab: "circuits" }, anchor);
export const short = (a: string, n = 4) => (a.length > 2 + 2 * n ? `${a.slice(0, 2 + n)}…${a.slice(-n)}` : a);

// ------------------------------------------------------------------ marks
export function Knot({ size = 24, stroke = 1.6, ring = "currentColor" }: { size?: number; stroke?: number; ring?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ display: "block", flex: "0 0 auto" }}>
      <circle cx="9" cy="12" r="6" stroke={ring} strokeWidth={stroke} />
      <path d="M15 6 A6 6 0 1 1 15 18 A6 6 0 0 1 9.6 14.6" stroke={ring} strokeWidth={stroke} strokeLinecap="round" />
      <path d="M9.2 9.6 A6 6 0 0 1 15 6" stroke="var(--accent, #F0533F)" strokeWidth={stroke} strokeLinecap="round" />
    </svg>
  );
}
/** The wordmark: "fengce" set in Space Grotesk. */
export function Wordmark({ height = 26 }: { height?: number }) {
  return (
    <span aria-label={PRODUCT_NAME} style={{ fontFamily: "var(--fd)", fontSize: Math.round(height * 0.81), letterSpacing: "-0.02em", lineHeight: 1, color: "currentColor" }}>
      fengce
    </span>
  );
}
export function Lockup({ knot = 24, word = 26 }: { knot?: number; word?: number }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
      <Knot size={knot} />
      <Wordmark height={word} />
    </span>
  );
}

// ------------------------------------------------------------------ copy-able code
export function CodeCard({ title, code }: { title: string; code: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="code">
      <div className="code-head">
        <span className="lbl">// {title}</span>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(code).then(() => {
              setDone(true);
              setTimeout(() => setDone(false), 1500);
            });
          }}
        >
          {done ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>{code}</pre>
    </div>
  );
}

/** Small copy icon; shows "Copied" for 1.5 s. */
export function CopyButton({ text, label = "Copy address" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="copy-btn"
      aria-label={label}
      title={done ? "Copied" : label}
      onClick={(e) => {
        e.stopPropagation();
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? (
        <span className="mono" style={{ fontSize: 11 }}>Copied</span>
      ) : (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="9" y="9" width="12" height="12" rx="2" />
          <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
        </svg>
      )}
    </button>
  );
}

/** An address or hash, middle-truncated (0xa627…11B3), full value on hover or long press, with a copy button.
 * Optional link (for example OKLink). Never overflows its container. */
export function Addr({ value, n = 4, link, label }: { value: string; n?: number; link?: string; label?: string }) {
  const text = short(value, n);
  const inner = (
    <span className="mono addr-t" title={value}>
      {text}
    </span>
  );
  return (
    <span className="addr">
      {link ? (
        <a href={link} target="_blank" rel="noreferrer noopener" className="code-link" title={value}>
          {inner}
        </a>
      ) : (
        inner
      )}
      <CopyButton text={value} label={label ?? "Copy"} />
    </span>
  );
}

// ------------------------------------------------------------------ theme (footer icon only)
function currentTheme(): "dark" | "light" {
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}
function ThemeButton() {
  const [t, setT] = useState(currentTheme);
  const next = t === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      onClick={() => {
        document.documentElement.setAttribute("data-theme", next);
        try {
          localStorage.setItem("fengce-theme", next);
        } catch {
          /* storage blocked */
        }
        setT(next);
      }}
    >
      {t === "dark" ? (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
        </svg>
      )}
    </button>
  );
}

// ------------------------------------------------------------------ add an existing Safe (in the wallet menu)
function AddExistingSafe({ close }: { close: () => void }) {
  const w = useWallet();
  const [open, setOpen] = useState(false);
  const [addr, setAddr] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<SafeCheck | null>(null);
  if (!w.account) return null;
  const add = async () => {
    setErr(null);
    setRes(null);
    setBusy(true);
    try {
      const r = await checkExistingSafe(addr, w.account!);
      chooseSafe(r.safe); // saved in this browser for this wallet, and selected
      setRes(r);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!open)
    return (
      <button type="button" role="menuitem" onClick={(e) => (e.stopPropagation(), setOpen(true))}>
        Add an existing Safe
      </button>
    );
  return (
    <div className="add-safe" onClick={(e) => e.stopPropagation()}>
      <span className="lbl">Add an existing Safe</span>
      <div style={{ display: "flex", gap: 6 }}>
        <input className="field mono" value={addr} onChange={(e) => setAddr(e.target.value.trim())} placeholder="0x… Safe on X Layer" aria-label="Safe address" spellCheck={false} autoComplete="off" />
        <button type="button" className="pill line hpill" disabled={busy || !addr} onClick={add}>
          {busy ? "Checking" : "Add"}
        </button>
      </div>
      {err && <span className="err" style={{ fontSize: 13 }}>{err}</span>}
      {res && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13.5 }}>
          <span>
            Safe {res.version} · {res.threshold} of {res.owners.length} · added and selected
          </span>
          {res.kind === "none" && (
            <>
              <span className="muted">No guard is installed: nothing is checked yet.</span>
              <span style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
                <a className="alink accent" href={href("limits")} onClick={close}>Install limits</a>
                <a className="alink" href={href("install")} onClick={close}>With Safe{"{Wallet}"}</a>
              </span>
            </>
          )}
          {(res.kind === "fengce-v2" || res.kind === "fengce-v3") && <span className="allow">Fengce guard {res.kind === "fengce-v3" ? "v3" : "v2"} is installed.</span>}
          {res.kind === "other" && res.guard && (
            <>
              <span className="deny">Another guard is set on this Safe:</span>
              <Addr value={res.guard} label="Copy guard address" />
              <span className="muted">Fengce does not replace it unless you confirm on the Limits page.</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ wallet menu (dropdown on desktop, inside the sheet on mobile)
function WalletMenu({ close }: { close: () => void }) {
  const w = useWallet();
  const [err, setErr] = useState<string | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const owned = useOwnedSafes();
  const known = [
    { name: "OKX Wallet", match: /okx|okex/i },
    { name: "MetaMask", match: /metamask/i },
  ];
  return (
    <>
    {w.account ? (
      <>
        <span className="mono small" style={{ padding: "8px 10px", display: "flex", alignItems: "center", gap: 6 }}>
          {w.wallet?.name ?? "Wallet"} · {short(w.account)}
          <CopyButton text={w.account} label="Copy wallet address" />
          {!w.chainOk && " · switch to X Layer"}
        </span>
        <span className="lbl" style={{ padding: "6px 10px 2px" }}>Your Safes{owned.loading ? " · reading" : ""}</span>
        {owned.safes.length === 0 && !owned.loading && <span className="small" style={{ padding: "4px 10px" }}>None found yet</span>}
        {owned.safes.map((sf) => {
          const on = sf.toLowerCase() === w.safe?.toLowerCase();
          return (
            <div key={sf} className="menu-row" style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <button type="button" role="menuitemradio" aria-checked={on} style={{ flex: 1 }} onClick={() => (chooseSafe(sf), close())}>
                <span className="mono">{short(sf)}</span>
                <span className="lbl" style={{ color: on ? "var(--accent)" : undefined }}>{on ? "In use" : "Switch"}</span>
              </button>
              <CopyButton text={sf} label="Copy Safe address" />
            </div>
          );
        })}
        <AddExistingSafe close={close} />
        <button
          type="button"
          role="menuitem"
          disabled={!!creating}
          onClick={() => {
            setErr(null);
            setCreating("Confirm in your wallet");
            createSafe(w.account!).then(
              () => (location.href = href("start")),
              (e) => (setCreating(null), setErr((e as { shortMessage?: string }).shortMessage ?? (e as Error).message)),
            );
          }}
        >
          {creating ?? "Create a new Safe"}
        </button>
        <span className="small" style={{ padding: "0 10px 6px" }}>With guard v3 on: max 100 USDT0 per buy, Tilt-shield. One signature.</span>
        {err && <span className="err" style={{ padding: "6px 10px" }}>{err}</span>}
        <span style={{ borderTop: "1px solid var(--line)", margin: "4px 0" }} />
        <a role="menuitem" href={href("wallet")}>My wallet</a>
        <a role="menuitem" href={href("limits")}>My limits</a>
        <button type="button" role="menuitem" style={{ color: "var(--deny)" }} onClick={() => (disconnect(), close())}>
          Disconnect
        </button>
      </>
    ) : (
      <>
        <span className="lbl">Connect a wallet</span>
        {known.map((k) => {
          const found = w.wallets.find((x) => k.match.test(x.name) || k.match.test(x.rdns));
          return (
            <button
              key={k.name}
              type="button"
              role="menuitem"
              disabled={!found}
              style={found ? undefined : { color: "var(--muted)" }}
              onClick={() => found && connect(found).then(() => close(), (e) => setErr((e as Error).message))}
            >
              {k.name} <span className="lbl">{found ? "Detected" : "Not found"}</span>
            </button>
          );
        })}
        {w.wallets
          .filter((x) => !known.some((k) => k.match.test(x.name) || k.match.test(x.rdns)))
          .map((x) => (
            <button key={x.uuid} type="button" role="menuitem" onClick={() => connect(x).then(() => close(), (e) => setErr((e as Error).message))}>
              {x.name} <span className="lbl">Browser</span>
            </button>
          ))}
        <button type="button" role="menuitem" disabled style={{ color: "var(--muted)" }}>
          WalletConnect <span className="lbl">Coming soon</span>
        </button>
        {err && <span className="err" style={{ padding: "6px 10px" }}>{err}</span>}
      </>
    )}
    </>
  );
}

function useOutside(open: boolean, setOpen: (v: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("click", close);
    document.addEventListener("keydown", esc);
    return () => (document.removeEventListener("click", close), document.removeEventListener("keydown", esc));
  }, [open, setOpen]);
  return ref;
}

/** Opens the header wallet menu in place (Get started, Connect wallet and similar links never navigate). */
export function openWallet() {
  setTimeout(() => dispatchEvent(new CustomEvent("fengce:open-wallet")), 0);
}

/** A "get started" style link: opens the wallet menu when no wallet is connected, else goes to `to`. */
export function StartLink({ className, to, children }: { className?: string; to?: string; children: ReactNode }) {
  const w = useWallet();
  return (
    <a
      className={className}
      href={to ?? "#"}
      onClick={(e) => {
        if (w.account && to) return;
        e.preventDefault();
        openWallet();
      }}
    >
      {children}
    </a>
  );
}

function WalletButton() {
  const w = useWallet();
  const [open, setOpen] = useState(false);
  const ref = useOutside(open, setOpen);
  useEffect(() => {
    const on = () => {
      setOpen(true);
      ref.current?.scrollIntoView({ block: "nearest" });
      (ref.current?.querySelector("button") as HTMLButtonElement | null)?.focus({ preventScroll: true });
    };
    addEventListener("fengce:open-wallet", on);
    return () => removeEventListener("fengce:open-wallet", on);
  }, [ref]);
  return (
    <div className="wallet-btn" ref={ref}>
      {w.account ? (
        <button type="button" className="pill line hpill" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="dot" style={{ background: w.chainOk ? "var(--allow)" : "var(--deny)" }} />
          {short(w.account)}
        </button>
      ) : (
        <button type="button" className="pill line hpill" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="long">Connect wallet</span>
          <span className="short">Connect</span>
        </button>
      )}
      {open && (
        <div className="menu" role="menu">
          <WalletMenu close={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

/** Under 768px: one header row; this icon opens a full-width sheet with the nav and the wallet actions. */
function MobileMenu({ page }: { page: Page }) {
  const [open, setOpen] = useState(false);
  const ref = useOutside(open, setOpen);
  return (
    <div className="mnav" ref={ref}>
      <button type="button" className="icon-btn mnav-btn" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
      {open && (
        <div className="sheet">
          <nav aria-label="Main">
            {NAV.map((n) =>
              "items" in n ? (
                <div key={n.label} className="sheet-group" role="group" aria-label={n.label}>
                  <span className="lbl">{n.label}</span>
                  {n.items.map((l) => (
                    <a key={l.label} href={href(l.page, l.q, l.hash)} aria-current={isHere(l, page) ? "page" : undefined}>
                      {l.label}
                    </a>
                  ))}
                </div>
              ) : (
                <a key={n.label} href={href(n.page, n.q)} aria-current={isHere(n, page) ? "page" : undefined}>
                  {n.label}
                </a>
              ),
            )}
          </nav>
          <div className="sheet-wallet">
            <WalletMenu close={() => setOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ shell
type NavIcon = "cap" | "clock" | "tilt" | "layers" | "chip" | "spark" | "wallet" | "agent" | "plus" | "shield" | "plug" | "file";
type NavLink = { label: string; page: Page; q?: Record<string, string>; hash?: string; desc: string; icon: NavIcon };
type NavItem = { label: string; page: Page; q?: Record<string, string>; light?: boolean } | { label: string; items: NavLink[]; cols?: 1 | 2; foot?: { label: string; page: Page } };
const NAV: NavItem[] = [
  { label: "Intelligence", page: "intelligence" },
  {
    label: "Protection",
    cols: 2,
    items: [
      { label: "Max per buy", page: "limits", icon: "cap", desc: "Your Safe refuses any buy over your cap" },
      { label: "Trades per hour", page: "limits", icon: "clock", desc: "A budget of trades per hour, counted on chain" },
      { label: "Tilt-shield", page: "tilt-shield", icon: "tilt", desc: "Pauses buying after a burst of buys" },
      { label: "Templates", page: "limits", icon: "layers", desc: "Admin key guard, Vault: tested on a mainnet copy only" },
      { label: "Custom circuits", page: "limits", q: { tab: "add" }, icon: "chip", desc: "Listed TapeOut circuits; unlisted ones tested on a copy only" },
      { label: "Recommended", page: "intelligence", q: { tab: "protection" }, icon: "spark", desc: "Limits suggested from your own history" },
    ],
    foot: { label: "Test a limit in the Simulator", page: "simulator" },
  },
  {
    label: "Wallets",
    cols: 2,
    items: [
      { label: "Connected wallets", page: "wallets", icon: "wallet", desc: "Your EVM wallet, Safe and a linked Solana wallet" },
      { label: "Agents", page: "agents", icon: "agent", desc: "Per-agent daily cap, OKX Agentic Wallet" },
      { label: "Create or connect a Safe", page: "start", icon: "plus", desc: "A new Safe with limits in one signature" },
      { label: "My Safe", page: "wallet", icon: "shield", desc: "Installed limits and activity, read from X Layer" },
      { label: "MCP server", page: "agents", hash: "mcp", icon: "plug", desc: "Let an agent check and pay through your Safe" },
      { label: "Safe{Wallet} setup", page: "install", icon: "file", desc: "One batch file for any X Layer Safe" },
    ],
  },
  { label: "Simulator", page: "simulator" },
  { label: "Docs", page: "docs", light: true },
];
const navTab = () => new URLSearchParams(location.search).get("tab");
/** true when this entry is the page being shown (intelligence entries also compare the tab) */
const isHere = (l: { page: Page; q?: Record<string, string>; hash?: string }, page: Page) =>
  !l.hash && l.page === page && (l.page !== "intelligence" || (l.q?.tab ?? null) === (navTab() === "protection" ? "protection" : null)) && (l.page !== "limits" || (l.q?.tab ?? null) === navTab());

const ICON: Record<NavIcon, ReactNode> = {
  cap: <path d="M4 16a8 8 0 0 1 16 0M12 16l4-5M4 19h16" />,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>,
  tilt: <><circle cx="12" cy="12" r="8" /><path d="M10 9v6M14 9v6" /></>,
  layers: <path d="M12 4l8 4-8 4-8-4 8-4zM4 12l8 4 8-4M4 16l8 4 8-4" />,
  chip: <><rect x="7" y="7" width="10" height="10" rx="1.5" /><path d="M10 4v3M14 4v3M10 17v3M14 17v3M4 10h3M4 14h3M17 10h3M17 14h3" /></>,
  spark: <path d="M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8z" />,
  wallet: <><rect x="4" y="6" width="16" height="12" rx="2" /><path d="M15 12h2" /></>,
  agent: <><rect x="6" y="8" width="12" height="10" rx="2" /><path d="M12 4v4M10 13h.01M14 13h.01" /></>,
  plus: <><circle cx="12" cy="12" r="8" /><path d="M12 8v8M8 12h8" /></>,
  shield: <path d="M12 4l7 3v5c0 4-3 7-7 8-4-1-7-4-7-8V7z" />,
  plug: <path d="M9 4v4M15 4v4M7 8h10v3a5 5 0 0 1-10 0zM12 16v4" />,
  file: <><path d="M7 4h7l4 4v12H7z" /><path d="M14 4v4h4" /></>,
};

/** A nav group with a floating panel. Desktop: opens on hover (with a short close delay, so a diagonal move from the
 * trigger into the panel keeps it open), on click, and from the keyboard (Enter or Space, Down opens and moves, Up
 * and Down move, Escape closes and returns focus). Touch never opens it by hover. */
function NavGroup({ label, items, cols = 1, foot, page }: { label: string; items: NavLink[]; cols?: 1 | 2; foot?: { label: string; page: Page }; page: Page }) {
  const [open, setOpen] = useState(false);
  const ref = useOutside(open, setOpen);
  const btn = useRef<HTMLButtonElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const byHover = useRef(false);
  const id = `nav-${label.toLowerCase()}`;
  const links = () => [...(ref.current?.querySelectorAll<HTMLAnchorElement>(".mega a") ?? [])];
  const here = items.some((l) => isHere(l, page));
  const hoverOpen = (e: ReactPointerEvent) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(timer.current);
    if (!open) byHover.current = true;
    setOpen(true);
  };
  const hoverClose = (e: ReactPointerEvent) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      byHover.current = false;
      setOpen(false);
    }, 180);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const onKey = (e: ReactKeyboardEvent) => {
    const ls = links();
    const i = ls.indexOf(document.activeElement as HTMLAnchorElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      setTimeout(() => (i < 0 ? links()[0] : ls[Math.min(i + 1, ls.length - 1)])?.focus(), 0);
    } else if (e.key === "ArrowUp" && open) {
      e.preventDefault();
      (i <= 0 ? btn.current : ls[i - 1])?.focus();
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
      btn.current?.focus();
    } else if (e.key === "Tab" && open && i === ls.length - 1 && !e.shiftKey) setOpen(false);
  };
  return (
    <div className="nav-group" ref={ref} onKeyDown={onKey} onPointerEnter={hoverOpen} onPointerLeave={hoverClose} data-open={open || undefined}>
      <button ref={btn} type="button" className="nav-btn" aria-haspopup="true" aria-expanded={open} aria-controls={id} aria-current={here ? "page" : undefined} onClick={() => {
          // a click right after a hover-open keeps the panel open (it would otherwise close under the cursor)
          if (byHover.current) byHover.current = false;
          else setOpen(!open);
        }}>
        {label}
        <svg className="chev" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M2 3.5L5 6.5L8 3.5" /></svg>
      </button>
      <div id={id} className={`mega${cols === 2 ? " two" : ""}`} aria-hidden={!open}>
        <div className="mega-grid">
          {items.map((l) => (
            <a key={l.label} href={href(l.page, l.q, l.hash)} tabIndex={open ? 0 : -1} aria-current={isHere(l, page) ? "page" : undefined} onClick={() => setOpen(false)}>
              <span className="mega-ic"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON[l.icon]}</svg></span>
              <span className="mega-tx"><b>{l.label}</b><span>{l.desc}</span></span>
            </a>
          ))}
        </div>
        {foot && (
          <a className="mega-foot" href={href(foot.page)} tabIndex={open ? 0 : -1} onClick={() => setOpen(false)}>
            {foot.label} <span aria-hidden="true">→</span>
          </a>
        )}
      </div>
    </div>
  );
}

function Header({ page }: { page: Page }) {
  return (
    <header className="head">
      <div className="head-in">
        <a className="lockup" href={href("")} aria-label={`${PRODUCT_NAME}, home`}>
          <Lockup />
        </a>
        <nav className="nav" aria-label="Main">
          {NAV.map((n) =>
            "items" in n ? (
              <NavGroup key={n.label} label={n.label} items={n.items} cols={n.cols} foot={n.foot} page={page} />
            ) : (
              <a key={n.label} className={n.light ? "light" : undefined} href={href(n.page, n.q)} aria-current={isHere(n, page) ? "page" : undefined}>
                {n.label}
              </a>
            ),
          )}
        </nav>
        <div className="head-r">
          <WalletButton />
          <MobileMenu page={page} />
        </div>
      </div>
    </header>
  );
}

function Footer() {
  const col = (title: string, links: [string, string, boolean?][]) => (
    <div className="foot-col">
      <span className="lbl" style={{ marginBottom: 4 }}>{title}</span>
      {links.map(([label, to, ext]) => (
        <a key={label} href={to} {...(ext ? { target: "_blank", rel: "noreferrer noopener" } : {})}>{label}</a>
      ))}
    </div>
  );
  return (
    <footer className="foot">
      <div className="w foot-in">
        <div className="foot-col foot-brand" style={{ gap: 12 }}>
          <Lockup knot={22} word={22} />
          <span style={{ fontSize: 14.5, color: "var(--muted)", maxWidth: 300 }}>Limits your wallet keeps, even on you. Built on TapeOut circuits on X Layer.</span>
          <div className="foot-pw">
            <a className="mono code-link" style={{ fontSize: 12 }} href="https://6-2-180.tapekit.org/" target="_blank" rel="noopener" title="Open the on-chain copy of this site">{TAPE_NAME}</a>
            <ThemeButton />
          </div>
        </div>
        {col("Product", [["Limits", href("limits")], ["Simulator", href("simulator")], ["Tilt-shield", href("tilt-shield")], ["Wallet", href("wallet")]])}
        {col("Build", [["Docs", href("docs")], ["Agents", href("agents")], ["Catalog", href("limits", { tab: "add" })], ["MCP server", href("agents", undefined, "mcp")], ["GitHub", REPO, true], ["Earlier version", oldHref()]])}
        {col("Proof", [["Contracts", href("docs", { tab: "contracts" })], ["Circuits", href("docs", { tab: "circuits" })], ["Incidents", href("docs", { tab: "inc" })], ["For judges", href("docs", { tab: "judges" })]])}
      </div>
    </footer>
  );
}

/** Home page only, once per browser session, in the page theme (saved choice, else the system). Never for reduced motion. */
function Splash() {
  const [show] = useState(() => {
    try {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
      if (sessionStorage.getItem("okun-splash")) return false;
      sessionStorage.setItem("okun-splash", "1");
      return true;
    } catch {
      return false;
    }
  });
  const [gone, setGone] = useState(!show);
  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => setGone(true), 1700);
    return () => clearTimeout(t);
  }, [show]);
  if (gone) return null;
  return (
    <div className="splash" aria-hidden="true">
      <Knot size={72} stroke={1.2} ring="currentColor" />
    </div>
  );
}

export function mount(page: Page, depth: number, node: ReactNode, opts: { home?: boolean } = {}) {
  DEPTH = depth;
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      {opts.home && <Splash />}
      <Header page={page} />
      {node}
      <Footer />
    </StrictMode>,
  );
}
