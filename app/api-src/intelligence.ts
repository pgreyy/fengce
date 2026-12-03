/** /api/intelligence/*: wallet intelligence (docs/intelligence). One function, routed by path. Read-only: nothing here
 * signs or sends a transaction. OnchainOS keys stay on the server. */
import { getAddress, isAddress, type Hex } from "viem";
import { body, q, respond, type Req, type Res } from "./_util";
import { normalizeTx } from "../src/intel/adapters/xlayer";
import { analyze, toJson } from "../src/intel/pipeline";
import { CHAINS, type Chain } from "../src/intel/types";
import { issue, readSession, verify, type Action } from "../src/intel/server/auth";
import { dbConfigured, loadAnalysis, removeLink, saveAnalysis, saveLink } from "../src/intel/server/db";
import { dailyCloses, historyPage, HISTORY_CHUNK_DAYS, okxConfigured } from "../src/intel/server/okx";
import { batchB, ROUTES_B } from "../src/intel/server/routesB";

const ROUTES = {
  "GET /api/intelligence": "this index: routes and which providers are configured (names only)",
  "GET /api/intelligence/history?chain=&address=&begin=&end=&cursor=": "one page of OnchainOS DEX history, normalised (ms timestamps; window up to 60 days)",
  "GET /api/intelligence/prices?chain=&token=&from=&to=": "daily closes for one token (unix seconds)",
  "GET /api/intelligence/xlayer/tx?hash=&address=": "canonical events one X Layer transaction produced for an address",
  "POST /api/intelligence/challenge {action, chain, address, evm}": "a message to sign (domain, nonce, expiry, action)",
  "POST /api/intelligence/verify {token, signature}": "checks the signature once (single-use nonce); EVM returns a session",
  "POST /api/intelligence/link {session, token, signature}": "links a Solana address to the session's EVM wallet",
  "POST /api/intelligence/unlink {session, chain}": "removes a linked wallet",
  "POST /api/intelligence/analysis/save {session, subject, snapshot}": "keeps an analysis snapshot (coverage, events, prices) for the session's wallet",
  "POST /api/intelligence/analysis/load {session, subject}": "returns the saved snapshot, if any",
  "POST /api/intelligence/analyze {wallet, events, prices, coverage}": "ledger, metrics (all windows) and findings",
  ...ROUTES_B,
};

const chainOf = (s: string | undefined): Chain => {
  if (!s || !CHAINS.includes(s as Chain)) throw new Error(`chain must be one of ${CHAINS.join(", ")}`);
  return s as Chain;
};

export default (req: Req, res: Res) => {
  const route = (q(req, "route") ?? "").replace(/^\/+|\/+$/g, "");
  const m = req.method ?? "GET";
  return respond(
    res,
    async () => {
      if (route === "" && m === "GET")
        return { name: "Fengce intelligence API", routes: ROUTES, providers: { onchainos: okxConfigured(), database: dbConfigured(), sessions: !!process.env.INTEL_SESSION_SECRET, llm: false }, enforcement: "X Layer only (FengceGuardV3); Ethereum and Solana are analysis only" };
      if (route === "history" && m === "GET") {
        const chain = chainOf(q(req, "chain"));
        const address = q(req, "address") ?? "";
        const begin = Number(q(req, "begin"));
        const end = Number(q(req, "end"));
        if (!address) throw new Error("address is required");
        if (!(end > begin) || end - begin > HISTORY_CHUNK_DAYS * 86_400_000 + 86_400_000) throw new Error(`begin and end (ms) must span at most ${HISTORY_CHUNK_DAYS} days`);
        return historyPage(chain, chain === "solana" ? address : address.toLowerCase(), begin, end, q(req, "cursor"));
      }
      if (route === "prices" && m === "GET") {
        const chain = chainOf(q(req, "chain"));
        const token = q(req, "token") ?? "";
        const from = Number(q(req, "from"));
        const to = Number(q(req, "to"));
        if (!token || !(to >= from)) throw new Error("token, from and to (unix seconds) are required");
        return { chain, token, source: "okx:candles:1D close", closes: await dailyCloses(chain, token, from, to) };
      }
      if (route === "xlayer/tx" && m === "GET") {
        const hash = q(req, "hash") as Hex;
        const address = q(req, "address") ?? "";
        if (!/^0x[0-9a-fA-F]{64}$/.test(hash ?? "") || !isAddress(address)) throw new Error("hash and address are required");
        return { events: await normalizeTx(hash, address) };
      }
      if (route === "challenge" && m === "POST") {
        const b = body(req);
        return issue(b.action as Action, b.chain === "solana" ? "solana" : "evm", String(b.address ?? ""), String(b.evm ?? b.address ?? ""));
      }
      if (route === "verify" && m === "POST") {
        const b = body(req);
        return verify(String(b.token ?? ""), String(b.signature ?? ""));
      }
      if (route === "link" && m === "POST") {
        const b = body(req);
        const s = readSession(b.session);
        if (!s) throw new Error("a valid EVM session is required (verify an analyze-evm challenge first)");
        const v = await verify(String(b.token ?? ""), String(b.signature ?? ""));
        if (v.chain !== "solana" || v.action !== "link-solana") throw new Error("expected a link-solana challenge signed by the Solana wallet");
        if (getAddress(v.evm) !== getAddress(s.evm)) throw new Error("the challenge belongs to another EVM wallet");
        await saveLink(s.evm, "solana", v.address);
        return { linked: { evm: s.evm, chain: "solana", address: v.address, verifiedAt: v.verifiedAt }, stored: dbConfigured() ? "database" : "server memory and this browser" };
      }
      if (route === "unlink" && m === "POST") {
        const b = body(req);
        const s = readSession(b.session);
        if (!s) throw new Error("a valid EVM session is required");
        await removeLink(s.evm, String(b.chain ?? "solana"));
        return { unlinked: { evm: s.evm, chain: String(b.chain ?? "solana") } };
      }
      if (route === "analysis/save" && m === "POST") {
        const b = body(req);
        const s = readSession(b.session);
        if (!s) throw new Error("a valid EVM session is required");
        if (!b.subject || typeof b.snapshot !== "object") throw new Error("subject and snapshot are required");
        await saveAnalysis(s.evm, String(b.subject), b.snapshot);
        return { saved: { owner: s.evm, subject: String(b.subject) }, stored: dbConfigured() ? "database" : "server memory" };
      }
      if (route === "analysis/load" && m === "POST") {
        const b = body(req);
        const s = readSession(b.session);
        if (!s) throw new Error("a valid EVM session is required");
        const r = await loadAnalysis(s.evm, String(b.subject ?? ""));
        return { found: !!r, updatedAt: r?.updatedAt ?? null, snapshot: r?.payload ?? null, stored: dbConfigured() ? "database" : "server memory" };
      }
      if (route === "analyze" && m === "POST") {
        const b = body(req);
        if (!Array.isArray(b.events)) throw new Error("events must be an array of canonical events");
        return toJson(analyze(String(b.wallet ?? ""), b.events, b.prices ?? {}, b.coverage ?? [], b.now));
      }
      const r = await batchB(route, m, req);
      if (r !== undefined) return r;
      throw new Error(`no route ${m} /api/intelligence/${route}`);
    },
    0,
  );
};
