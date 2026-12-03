// Replay, scoring, recommendations, compile, readback, parity, monitoring and profiles (batch B). Read-only: the
// compile route returns calldata for the owner to sign in their wallet; nothing is signed or sent here.
import { getAddress, isAddress, type Address } from "viem";
import type { Req } from "../../../api-src/_util";
import { readV3 } from "../../fengce/v3";
import { readInstalled } from "../../fengce/reads";
import { monitor } from "../monitor";
import { parity } from "../parity";
import { analyze, toJson } from "../pipeline";
import { CAPABILITIES, compile, PREPARED, type PolicyDefinition } from "../policy";
import { agentProfile, treasuryProfile } from "../profiles";
import { recommend } from "../recommend";
import { replay } from "../replay";
import { score } from "../pes";
import { readBack } from "../verify";

export const ROUTES_B: Record<string, string> = {
  "GET /api/intelligence/capabilities": "what Fengce can enforce today, from AUDIT.md",
  "POST /api/intelligence/replay {events, params, scope?}": "chronological replay with a full decision trace",
  "POST /api/intelligence/score {wallet, events, prices, coverage, params, scope?}": "replay plus the Policy Effectiveness Score",
  "POST /api/intelligence/recommend {wallet, safe, events, prices, coverage, installed?}": "candidate policies with replay, PES and rationale",
  "POST /api/intelligence/compile {policy, mode: create|install|change, owner?, saltNonce?, safe?}": "validated calldata for the existing install flow, a summary and a policy hash, or the reasons for rejection",
  "GET /api/intelligence/installed?safe=&maxPerBuyUsdt0=&tiltOn=&tiltAfter=&tiltCooldownHours=": "reads guard v3 back from X Layer and compares it with the policy",
  "GET /api/intelligence/parity": "replays the demo Safe's real mainnet decisions and compares them",
  "POST /api/intelligence/monitor {rows, wallet, events, prices, coverage, cap?}": "trigger counts, baseline drift and suggested changes (never applied)",
  "POST /api/intelligence/profiles {events, rows}": "agent and treasury findings and recommendations",
};

const need = (b: Record<string, unknown>, ...keys: string[]) => {
  for (const k of keys) if (b[k] === undefined) throw new Error(`${k} is required`);
};

export async function batchB(route: string, method: string, req: Req): Promise<unknown> {
  const b = (typeof req.body === "string" ? JSON.parse(req.body) : req.body ?? {}) as Record<string, any>;
  const qp = (k: string) => {
    const v = req.query[k];
    return Array.isArray(v) ? v[0] : v;
  };
  if (route === "capabilities" && method === "GET") return { capabilities: CAPABILITIES, enforcement: "X Layer only" };
  if (route === "replay" && method === "POST") {
    need(b, "events", "params");
    return replay(b.events, b.params, b.scope === "all-chains-illustrative" ? b.scope : "xlayer");
  }
  if (route === "score" && method === "POST") {
    need(b, "events", "params");
    const a = analyze(String(b.wallet ?? ""), b.events, b.prices ?? {}, b.coverage ?? []);
    const r = replay(a.events, b.params, b.scope === "all-chains-illustrative" ? b.scope : "xlayer");
    const { trace, ...rest } = r;
    return toJson({ replay: { ...rest, traceSize: trace.length }, pes: score(a.events, a.ledger.buys, a.findings, a.coverage, b.params, r, true) });
  }
  if (route === "recommend" && method === "POST") {
    need(b, "events", "wallet");
    const a = analyze(String(b.wallet), b.events, b.prices ?? {}, b.coverage ?? []);
    return toJson(recommend(a, String(b.wallet), String(b.safe ?? "new"), b.installed ?? null, Math.floor(Date.now() / 1000)));
  }
  if (route === "compile" && method === "POST") {
    need(b, "policy", "mode");
    const p = b.policy as PolicyDefinition;
    if (b.mode === "create") {
      if (!isAddress(b.owner ?? "")) throw new Error("owner is required for mode create");
      return toJson(compile(p, { mode: "create", owner: getAddress(b.owner), saltNonce: BigInt(b.saltNonce ?? Date.now()) }));
    }
    if (!isAddress(b.safe ?? "")) throw new Error("safe is required for modes install and change");
    const safe = getAddress(b.safe) as Address;
    if (b.mode === "install") return toJson(compile(p, { mode: "install", safe }));
    const i = await readInstalled(safe);
    if (i.engine !== "v3") return { ok: false, errors: [{ field: "safe", reason: i.guardOn ? "this Safe runs the older guard (v2): moving to v3 needs the 2-day recovery first" : "no guard yet: use mode install" }] };
    const v3 = await readV3(safe, PREPARED);
    return toJson(compile(p, { mode: "change", safe, current: { maxPerBuy: i.maxPerBuy, rules: v3.rules, tiltAfter: v3.tilt?.tripAt ?? null } }));
  }
  if (route === "installed" && method === "GET") {
    const safe = qp("safe") ?? "";
    if (!isAddress(safe)) throw new Error("safe is required");
    return readBack(getAddress(safe), { maxPerBuyUsdt0: qp("maxPerBuyUsdt0") ?? "0", tiltOn: qp("tiltOn") === "true", tiltAfter: Number(qp("tiltAfter") ?? 4), tiltCooldownHours: Number(qp("tiltCooldownHours") ?? 6) });
  }
  if (route === "parity" && method === "GET") {
    const p = await parity();
    return { params: p.params, allMatch: p.allMatch, rows: p.rows };
  }
  if (route === "monitor" && method === "POST") {
    need(b, "rows");
    const a = analyze(String(b.wallet ?? ""), b.events ?? [], b.prices ?? {}, b.coverage ?? []);
    return monitor(b.rows, a.ledger, b.cap ?? null, Math.floor(Date.now() / 1000));
  }
  if (route === "profiles" && method === "POST") return toJson({ agent: agentProfile(b.rows ?? []), treasury: treasuryProfile(b.events ?? []) });
  return undefined;
}
