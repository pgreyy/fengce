// Policy schema and compiler (spec 14). A thin typed layer over what the app's guard v3 install flow already sends
// (fengce/v3.ts V3Settings): max per buy and Tilt-shield, the two rules CONFIRMED on mainnet (docs/intelligence/AUDIT.md).
// The compiler never invents a primitive: anything else is rejected with a reason, never silently degraded.
import { keccak256, toHex, type Address, type Hex } from "viem";
import limits from "../../../deployments/limits-xlayer-196.json";
import { createSafeV3Calldata, V3, V3_DEFAULTS, v3ChangeCalls, v3InstallCalls, type Rules, type V3Settings } from "../fengce/v3";
import { ENGINE, type Call, type Prepared } from "../fengce/engine";
import { D } from "./num";

export const POLICY_SCHEMA_VERSION = "fengce-intel-policy/1";
export const PREPARED = limits as unknown as Prepared;

/** Bounds the recommender and the user may choose inside. */
export const BOUNDS = {
  maxPerBuyUsdt0: { min: "0.000001", max: "10000000", decimals: 6 },
  tiltAfter: { min: 2, max: 16 }, // counter pins N = tiltAfter - 1 exist for 1..15
  tiltCooldownHours: { min: 0.25, max: 168 },
} as const;

/** What a check on X Layer can see (AUDIT.md, Runtime inputs). */
export const XLAYER_RUNTIME_INPUTS = ["tx.kind", "tx.token", "tx.amount", "block.timestamp", "guard.buysThisHalfHour", "guard.usualBuySize", "guard.tiltTrippedAt"] as const;

export type PolicyType = "fengce.v3.trader_limits";

export interface PolicyDefinition {
  schemaVersion: string;
  policyId: string;
  policyVersion: number;
  profile: "trader" | "agent" | "treasury";
  policyType: string;
  analysisScope: { chains: string[]; walletIds: string[]; periodStart: number | null; periodEnd: number | null };
  enforcementScope: { chain: string; walletAddress: string; walletType: string; adapter: string };
  parameters: { maxPerBuyUsdt0: string; tiltOn: boolean; tiltAfter: number; tiltCooldownHours: number };
  runtimeRequirements: string[];
  externalDependencies: string[];
  rationaleFindingIds: string[];
  backtestRunId: string | null;
  effectivenessScoreVersion: string | null;
  limitations: string[];
  createdAt: number;
}

// ------------------------------------------------------------------ capability matrix (from AUDIT.md)

export type Capability = { key: string; name: string; status: "CONFIRMED" | "PARTIAL" | "MISSING"; installable: boolean; label: string; why: string };
export const CAPABILITIES: Capability[] = [
  { key: "max_per_buy", name: "Max per buy", status: "CONFIRMED", installable: true, label: "Enforced on X Layer", why: "Guard v3 policy circuit (NAND #2); mainnet refusal recorded" },
  { key: "tilt_shield", name: "Tilt-shield", status: "CONFIRMED", installable: true, label: "Enforced on X Layer", why: "Built into guard v3; counts buys per UTC half hour and a 3x size jump; mainnet trip recorded" },
  { key: "trades_per_hour", name: "Trades per hour", status: "CONFIRMED", installable: false, label: "Set on Limits", why: "Confirmed on mainnet, but not part of this schema (the Tick slot); set it on the Limits page" },
  { key: "agent_cap", name: "Per-agent daily cap", status: "CONFIRMED", installable: false, label: "Set on Agents", why: "Confirmed on mainnet; configured per agent on the Agents page" },
  { key: "admin_key_guard", name: "Admin key guard (template)", status: "PARTIAL", installable: false, label: "Tested on a mainnet copy only", why: "Template install is fork-tested; no mainnet install transaction yet" },
  { key: "vault", name: "Vault (template)", status: "PARTIAL", installable: false, label: "Tested on a mainnet copy only", why: "Template install is fork-tested; big sends are refused, not queued" },
  { key: "unlisted_circuit", name: "Unlisted circuit as a rule", status: "PARTIAL", installable: false, label: "Tested on a mainnet copy only", why: "Import of unlisted circuits is fork-tested" },
  { key: "rolling_spend_cap", name: "Rolling spend cap (amount)", status: "MISSING", installable: false, label: "Not enforceable yet", why: "No stateful circuit sums amounts for owner transactions" },
  { key: "recipient_allowlist", name: "Recipient allowlist", status: "MISSING", installable: false, label: "Not enforceable yet", why: "No shipped circuit; it would take the single policy slot" },
  { key: "combined_policy", name: "Allowlist plus cap plus budget", status: "MISSING", installable: false, label: "Not enforceable yet", why: "Guard v3 holds one policy circuit and one stateful circuit per Safe" },
  { key: "loss_cooldown", name: "Cooldown after a loss", status: "MISSING", installable: false, label: "Analysis only", why: "No price or profit-and-loss input reaches the guard; Tilt-shield counts buys, not losses" },
  { key: "cross_chain_trigger", name: "Trigger from Ethereum or Solana activity", status: "MISSING", installable: false, label: "Analysis only", why: "An X Layer guard cannot see other chains" },
];

// ------------------------------------------------------------------ validation

export interface Validation {
  ok: boolean;
  errors: { field: string; reason: string }[];
}

const decimalsOf = (s: string) => (s.includes(".") ? s.split(".")[1].length : 0);

export function validate(p: PolicyDefinition): Validation {
  const errors: Validation["errors"] = [];
  const err = (field: string, reason: string) => errors.push({ field, reason });
  if (p.schemaVersion !== POLICY_SCHEMA_VERSION) err("schemaVersion", `expected ${POLICY_SCHEMA_VERSION}`);
  if (p.policyType !== "fengce.v3.trader_limits") {
    const cap = CAPABILITIES.find((c) => c.key === p.policyType);
    err("policyType", cap ? `${cap.name}: ${cap.label.toLowerCase()} (${cap.why})` : `unknown policy type "${p.policyType}"`);
  }
  const e = p.enforcementScope ?? ({} as PolicyDefinition["enforcementScope"]);
  if (e.chain !== "xlayer") err("enforcementScope.chain", "enforcement is X Layer only; Ethereum and Solana are analysis only");
  if (e.adapter !== "FengceGuardV3") err("enforcementScope.adapter", "the only adapter this compiler targets is FengceGuardV3");
  if (e.walletType !== "safe") err("enforcementScope.walletType", "guard v3 enforces on a Safe; other wallets are not supported here");
  const x = p.parameters ?? ({} as PolicyDefinition["parameters"]);
  const cap = String(x.maxPerBuyUsdt0 ?? "");
  if (!/^\d+(\.\d+)?$/.test(cap)) err("parameters.maxPerBuyUsdt0", "must be a decimal string");
  else {
    if (decimalsOf(cap) > BOUNDS.maxPerBuyUsdt0.decimals) err("parameters.maxPerBuyUsdt0", "USDT0 has 6 decimals");
    if (D(cap).lt(BOUNDS.maxPerBuyUsdt0.min) || D(cap).gt(BOUNDS.maxPerBuyUsdt0.max)) err("parameters.maxPerBuyUsdt0", `must be between ${BOUNDS.maxPerBuyUsdt0.min} and ${BOUNDS.maxPerBuyUsdt0.max}`);
  }
  if (typeof x.tiltOn !== "boolean") err("parameters.tiltOn", "must be true or false");
  if (!Number.isInteger(x.tiltAfter) || x.tiltAfter < BOUNDS.tiltAfter.min || x.tiltAfter > BOUNDS.tiltAfter.max) err("parameters.tiltAfter", `must be a whole number from ${BOUNDS.tiltAfter.min} to ${BOUNDS.tiltAfter.max} (deployed counter pins)`);
  if (typeof x.tiltCooldownHours !== "number" || x.tiltCooldownHours < BOUNDS.tiltCooldownHours.min || x.tiltCooldownHours > BOUNDS.tiltCooldownHours.max) err("parameters.tiltCooldownHours", `must be ${BOUNDS.tiltCooldownHours.min} to ${BOUNDS.tiltCooldownHours.max} hours`);
  for (const r of p.runtimeRequirements ?? []) {
    if (!(XLAYER_RUNTIME_INPUTS as readonly string[]).includes(r)) {
      const cross = /^(ethereum|solana)\./.test(r);
      err("runtimeRequirements", cross ? `"${r}" is cross-chain: an X Layer guard cannot observe it` : /pnl|price|loss|balance/i.test(r) ? `"${r}" needs prices or PnL, which no X Layer check can see` : `"${r}" is not an input guard v3 receives`);
    }
  }
  if ((p.externalDependencies ?? []).length) err("externalDependencies", `guard v3 policies take no oracle, relayer or indexer: ${p.externalDependencies.join(", ")}`);
  return { ok: errors.length === 0, errors };
}

// ------------------------------------------------------------------ compile

export function toSettings(p: PolicyDefinition, keep?: Partial<V3Settings>): V3Settings {
  const x = p.parameters;
  return {
    ...V3_DEFAULTS,
    ...keep,
    maxPerBuy: BigInt(D(x.maxPerBuyUsdt0).mul(1e6).toFixed(0)),
    tradesPerHour: keep?.tradesPerHour ?? 0,
    tiltOn: x.tiltOn,
    tiltAfter: x.tiltAfter,
    tiltCooldownHours: x.tiltCooldownHours,
  };
}

/** Deterministic hash of what is enforced (type, parameters, scope). */
export function policyHash(p: PolicyDefinition): Hex {
  const x = p.parameters;
  const canon = JSON.stringify({ t: p.policyType, v: POLICY_SCHEMA_VERSION, cap: D(x.maxPerBuyUsdt0).toFixed(6), tiltOn: x.tiltOn, tiltAfter: x.tiltAfter, cooldown: x.tiltCooldownHours, chain: p.enforcementScope.chain, wallet: p.enforcementScope.walletAddress.toLowerCase(), adapter: p.enforcementScope.adapter });
  return keccak256(toHex(canon));
}

export function summary(p: PolicyDefinition): string[] {
  const x = p.parameters;
  return [
    `Max per buy: any USDT0 swap, send or approval above ${x.maxPerBuyUsdt0} USDT0 is refused (guard v3 reason 1).`,
    x.tiltOn
      ? `Tilt-shield: the ${x.tiltAfter}th buy paying USDT0 in one UTC half hour, or a buy at least 3x your usual buy, pauses buying for ${x.tiltCooldownHours} h (reason 5). The buy that trips it goes through.`
      : "Tilt-shield: off.",
    "Tightening applies at once. Loosening waits 1 day (7 days with a partner, unless the partner approves sooner). Removing the guard needs every owner and 2 days.",
    `Enforced on X Layer, on Safe ${p.enforcementScope.walletAddress}, by FengceGuardV3 ${V3?.guard ?? ""}. Ethereum and Solana activity informed the numbers only.`,
  ];
}

export type CompileMode = { mode: "create"; owner: Address; saltNonce: bigint } | { mode: "install"; safe: Address } | { mode: "change"; safe: Address; current: { maxPerBuy: bigint | null; rules: Rules; tiltAfter: number | null; tradesPerHour?: number } };

export interface Compiled {
  ok: true;
  settings: V3Settings;
  policyHash: Hex;
  summary: string[];
  /** what the user signs: a factory call (create) or Safe calls (install, change) */
  tx: { to: Address; data: Hex } | null;
  calls: (Call & { schedule: boolean })[];
  notes: string[];
}
export interface Rejected {
  ok: false;
  errors: { field: string; reason: string }[];
}

/** Compiles to exactly what the existing install flow sends. `change` marks each call as direct (tightens) or to be
 * scheduled (loosens), using the same rules as the guard (FengceRulesV3.rulesTighten). */
export function compile(p: PolicyDefinition, how: CompileMode): Compiled | Rejected {
  const v = validate(p);
  if (!v.ok) return { ok: false, errors: v.errors };
  if (!V3) return { ok: false, errors: [{ field: "deployment", reason: "FengceGuardV3 is not in the deployments" }] };
  const notes: string[] = [];
  if (how.mode === "create") {
    if (p.enforcementScope.walletAddress.toLowerCase() !== "new") notes.push("A new Safe is created; its address is fixed by the owner and the salt.");
    const s = toSettings(p);
    return { ok: true, settings: s, policyHash: policyHash(p), summary: summary(p), tx: { to: ENGINE.safeFactory, data: createSafeV3Calldata(how.owner, how.saltNonce, s, PREPARED) }, calls: [], notes };
  }
  if (how.mode === "install") {
    const s = toSettings(p);
    return { ok: true, settings: s, policyHash: policyHash(p), summary: summary(p), tx: null, calls: v3InstallCalls(how.safe, s, PREPARED).map((c) => ({ ...c, schedule: false })), notes };
  }
  const cur = how.current;
  if (cur.tiltAfter !== null && p.parameters.tiltOn && p.parameters.tiltAfter !== cur.tiltAfter) {
    return { ok: false, errors: [{ field: "parameters.tiltAfter", reason: `Tilt-shield's buy count is fixed at install (installed: ${cur.tiltAfter}); the current change flow keeps it. Keep ${cur.tiltAfter} or create a new Safe.` }] };
  }
  const s = toSettings(p, { quietOn: cur.rules.quietOn, quietStart: cur.rules.quietStart, quietEnd: cur.rules.quietEnd, holdHours: cur.rules.holdSeconds / 3600, partner: cur.rules.partner, tradesPerHour: cur.tradesPerHour ?? 0 });
  const calls = v3ChangeCalls(how.safe, { maxPerBuy: cur.maxPerBuy, rules: cur.rules }, s, PREPARED).map((c) => {
    const capCall = c.label.startsWith("Max per buy");
    const tightens = capCall
      ? cur.maxPerBuy !== null && s.maxPerBuy <= cur.maxPerBuy
      : !cur.rules.tiltOn || (s.tiltOn && s.tiltCooldownHours * 3600 >= cur.rules.tiltCooldown);
    return { ...c, schedule: !tightens };
  });
  if (!calls.length) notes.push("Nothing to change: the Safe already runs these values.");
  if (calls.some((c) => c.schedule)) notes.push("At least one change loosens a limit: it is scheduled and applies after the wait.");
  return { ok: true, settings: s, policyHash: policyHash(p), summary: summary(p), tx: null, calls, notes };
}

/** A fresh definition from parameters (the recommender and the UI build policies with this). */
export function definition(params: PolicyDefinition["parameters"], wallet: string, safe: string, scope: PolicyDefinition["analysisScope"], findingIds: string[], now: number): PolicyDefinition {
  return {
    schemaVersion: POLICY_SCHEMA_VERSION,
    policyId: `trader-limits:${wallet.toLowerCase()}`,
    policyVersion: 1,
    profile: "trader",
    policyType: "fengce.v3.trader_limits",
    analysisScope: scope,
    enforcementScope: { chain: "xlayer", walletAddress: safe, walletType: "safe", adapter: "FengceGuardV3" },
    parameters: params,
    runtimeRequirements: ["tx.kind", "tx.token", "tx.amount", "block.timestamp", ...(params.tiltOn ? ["guard.buysThisHalfHour", "guard.usualBuySize", "guard.tiltTrippedAt"] : [])],
    externalDependencies: [],
    rationaleFindingIds: findingIds,
    backtestRunId: null,
    effectivenessScoreVersion: null,
    limitations: ["Limits USDT0 only: other tokens are not capped", "Binds this Safe only, not the owner's other wallets", "Tilt-shield counts buys per fixed UTC half hour, not a rolling 30 minutes"],
    createdAt: now,
  };
}
