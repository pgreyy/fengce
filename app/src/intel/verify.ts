// Installation readback (spec 15.4): read the Safe's guard v3 configuration from X Layer and compare it with the
// approved policy. "Installed" is shown only when every value matches on chain.
import type { Address } from "viem";
import { readInstalled } from "../fengce/reads";
import { V3 } from "../fengce/v3";
import { D } from "./num";
import type { PolicyState } from "./types";

export interface Readback {
  state: PolicyState;
  safe: string;
  guard: string | null;
  checks: { field: string; expected: string; onChain: string; ok: boolean }[];
  readAt: number;
}

export async function readBack(safe: Address, expected: { maxPerBuyUsdt0: string; tiltOn: boolean; tiltAfter: number; tiltCooldownHours: number }, pendingChanges = 0): Promise<Readback> {
  const i = await readInstalled(safe);
  const v3 = i.v3;
  const cap = i.maxPerBuy !== null ? D(i.maxPerBuy.toString()).div(1e6).toFixed() : "none";
  const checks = [
    { field: "guard", expected: V3?.guard ?? "FengceGuardV3", onChain: i.engine === "v3" ? i.guard : i.guardOn ? `${i.guard} (${i.engine})` : "none", ok: i.engine === "v3" && i.guardOn },
    { field: "max per buy (USDT0)", expected: D(expected.maxPerBuyUsdt0).toFixed(), onChain: cap, ok: cap !== "none" && D(cap).eq(D(expected.maxPerBuyUsdt0)) && i.limitsPolicy },
    { field: "Tilt-shield on", expected: String(expected.tiltOn), onChain: String(v3?.rules.tiltOn ?? false), ok: (v3?.rules.tiltOn ?? false) === expected.tiltOn },
    ...(expected.tiltOn
      ? [
          { field: "Tilt-shield buys per half hour", expected: String(expected.tiltAfter), onChain: String(v3?.tilt?.tripAt ?? "unknown"), ok: v3?.tilt?.tripAt === expected.tiltAfter },
          { field: "Tilt-shield cooldown (hours)", expected: String(expected.tiltCooldownHours), onChain: String((v3?.rules.tiltCooldown ?? 0) / 3600), ok: (v3?.rules.tiltCooldown ?? -1) === Math.round(expected.tiltCooldownHours * 3600) },
        ]
      : []),
  ];
  const allOk = checks.every((c) => c.ok);
  const state: PolicyState = allOk ? (v3?.tilt?.paused ? "triggered" : "active") : pendingChanges ? "change_pending" : i.guardOn ? "failed" : "installation_pending";
  return { state, safe, guard: i.guardOn ? i.guard : null, checks, readAt: Math.floor(Date.now() / 1000) };
}
