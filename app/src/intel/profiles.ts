// Agent and treasury profiles, thin (spec 18.2, 18.3): findings and recommendations mapped to what exists today.
import { D, median } from "./num";
import { CAPABILITIES } from "./policy";
import type { ActivityLike } from "./monitor";
import type { NormalizedEvent } from "./types";

export interface ProfileItem {
  title: string;
  detail: string;
  sampleSize: number;
  evidence: "insufficient" | "low" | "medium" | "high";
}
export interface ProfileRec {
  name: string;
  label: string; // "Configure on Agents", "Tested on a mainnet copy only", "Not enforceable yet"
  why: string;
}
const ev = (n: number): ProfileItem["evidence"] => (n < 5 ? "insufficient" : n < 10 ? "low" : n < 30 ? "medium" : "high");

export function agentProfile(rows: ActivityLike[]): { findings: ProfileItem[]; recommendations: ProfileRec[] } {
  const agent = rows.filter((r) => r.source === "agent");
  const denied = agent.filter((r) => r.ok === false);
  const reasons = new Map<string, number>();
  for (const d of denied) reasons.set(d.reason, (reasons.get(d.reason) ?? 0) + 1);
  return {
    findings: [
      { title: "Agent calls through the Safe", detail: `${agent.length} agent calls, ${denied.length} refused${reasons.size ? ` (${[...reasons].map(([k, n]) => `${n} x ${k}`).join("; ")})` : ""}.`, sampleSize: agent.length, evidence: ev(agent.length) },
    ],
    recommendations: [
      { name: "Per-agent daily cap", label: "Configure on Agents", why: CAPABILITIES.find((c) => c.key === "agent_cap")!.why },
      { name: "Per-agent target or token scope", label: "Not enforceable yet", why: "Guard v3 gives agents the Safe's policy plus a daily cap and an expiry; no per-agent scope" },
    ],
  };
}

export function treasuryProfile(events: NormalizedEvent[]): { findings: ProfileItem[]; recommendations: ProfileRec[] } {
  const outs = events.filter((e) => (e.eventType === "TOKEN_TRANSFER" || e.eventType === "NATIVE_TRANSFER") && e.direction === "out" && e.status === "success");
  const usd = outs.map((e) => (e.assetOut?.usdValue ? D(e.assetOut.usdValue) : null)).filter(Boolean) as ReturnType<typeof D>[];
  const m = median(usd);
  const large = m ? outs.filter((e) => e.assetOut?.usdValue && D(e.assetOut.usdValue).gt(m.mul(5))) : [];
  const recips = new Map<string, number>();
  for (const e of outs) if (e.counterparty) recips.set(e.counterparty, (recips.get(e.counterparty) ?? 0) + 1);
  const once = [...recips.values()].filter((n) => n === 1).length;
  const unlimited = events.filter((e) => e.eventType === "APPROVAL_GRANTED" && e.metadata?.unlimited === true);
  const config = events.filter((e) => e.eventType === "SMART_ACCOUNT_CONFIG_CHANGE");
  return {
    findings: [
      { title: "Outgoing transfers", detail: `${outs.length} outgoing transfers; median ${m ? m.toDecimalPlaces(2).toFixed() : "n/a"} USD; ${large.length} above 5x the median.`, sampleSize: outs.length, evidence: ev(outs.length) },
      { title: "Recipients", detail: `${recips.size} recipients, ${once} paid only once.`, sampleSize: outs.length, evidence: ev(outs.length) },
      { title: "Unlimited token approvals", detail: `${unlimited.length} approvals for an unlimited amount.`, sampleSize: events.filter((e) => e.eventType === "APPROVAL_GRANTED").length, evidence: "high" },
      { title: "Smart-account configuration changes", detail: `${config.length} configuration events (owners, modules, guards, Fengce limits).`, sampleSize: config.length, evidence: "high" },
    ],
    recommendations: [
      { name: "Vault (cap on USDT0 sends, raises wait a day)", label: "Tested on a mainnet copy only", why: CAPABILITIES.find((c) => c.key === "vault")!.why },
      { name: "Admin key guard (timelocked owner and module changes)", label: "Tested on a mainnet copy only", why: CAPABILITIES.find((c) => c.key === "admin_key_guard")!.why },
      { name: "Rolling outflow cap", label: "Not enforceable yet", why: CAPABILITIES.find((c) => c.key === "rolling_spend_cap")!.why },
      { name: "Recipient allowlist", label: "Not enforceable yet", why: CAPABILITIES.find((c) => c.key === "recipient_allowlist")!.why },
    ],
  };
}
