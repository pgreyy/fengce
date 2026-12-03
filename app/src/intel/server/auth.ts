// Ownership proofs (spec 6.2): a signed message bound to the domain, a random nonce, an expiry and the action. EVM
// signatures are checked with viem (EOA, or ERC-1271 for a Safe); Solana signatures with Ed25519 from node:crypto.
// Nonces are single use: kept in Postgres when DATABASE_URL is set, else in this function instance's memory.
import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as edVerify } from "node:crypto";
import { getAddress, isAddress, type Hex } from "viem";
import { xclient } from "../adapters/xlayer";
import { consumeNonce } from "./db";

export const DOMAIN = "fengce.greyy.cc";
const TTL = 10 * 60; // seconds

function secret(): string {
  const s = process.env.INTEL_SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("INTEL_SESSION_SECRET is not configured on the server");
  return s;
}
const mac = (s: string) => createHmac("sha256", secret()).update(s).digest("base64url");
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const unb64 = <T>(s: string): T => JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as T;

export type Action = "analyze-evm" | "link-solana" | "unlink-solana";

interface Challenge {
  action: Action;
  chain: "evm" | "solana";
  address: string;
  evm: string; // the EVM wallet the action belongs to
  nonce: string;
  issuedAt: number;
  expiresAt: number;
}

export function message(c: Challenge): string {
  return [
    `${DOMAIN} asks you to sign this message.`,
    `Action: ${c.action}`,
    `${c.chain === "solana" ? "Solana" : "EVM"} address: ${c.address}`,
    `Fengce account (EVM): ${c.evm}`,
    `Nonce: ${c.nonce}`,
    `Issued at: ${new Date(c.issuedAt * 1000).toISOString()}`,
    `Expires at: ${new Date(c.expiresAt * 1000).toISOString()}`,
    "This signature proves control of the address. It sends no transaction and costs nothing.",
  ].join("\n");
}

export function issue(action: Action, chain: "evm" | "solana", address: string, evm: string) {
  if (!isAddress(evm)) throw new Error("evm must be an EVM address");
  if (chain === "evm" && !isAddress(address)) throw new Error("address must be an EVM address");
  if (chain === "solana" && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) throw new Error("address must be a Solana address");
  const now = Math.floor(Date.now() / 1000);
  const c: Challenge = { action, chain, address: chain === "evm" ? getAddress(address) : address, evm: getAddress(evm), nonce: randomBytes(16).toString("hex"), issuedAt: now, expiresAt: now + TTL };
  const body = b64(c);
  return { message: message(c), token: `${body}.${mac(body)}`, expiresAt: c.expiresAt };
}

function open(token: string): Challenge {
  const [body, sig] = String(token).split(".");
  if (!body || !sig) throw new Error("malformed token");
  const want = Buffer.from(mac(body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) throw new Error("token signature does not match");
  const c = unb64<Challenge>(body);
  if (Math.floor(Date.now() / 1000) > c.expiresAt) throw new Error("challenge expired");
  return c;
}

// ------------------------------------------------------------------ Solana (Ed25519, base58)

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function base58(s: string): Buffer {
  let n = 0n;
  for (const ch of s) {
    const i = B58.indexOf(ch);
    if (i < 0) throw new Error("bad base58");
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n & 255n));
    n >>= 8n;
  }
  for (const ch of s) {
    if (ch !== "1") break;
    bytes.unshift(0);
  }
  return Buffer.from(bytes);
}

function solanaOk(address: string, msg: string, sigB64: string): boolean {
  const raw = base58(address);
  if (raw.length !== 32) return false;
  const key = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]), format: "der", type: "spki" });
  return edVerify(null, Buffer.from(msg, "utf8"), key, Buffer.from(sigB64, "base64"));
}

// ------------------------------------------------------------------ verify

export async function verify(token: string, signature: string) {
  const c = open(token);
  const msg = message(c);
  const ok = c.chain === "solana" ? solanaOk(c.address, msg, signature) : await xclient.verifyMessage({ address: getAddress(c.address), message: msg, signature: signature as Hex });
  if (!ok) throw new Error("signature does not match the address");
  const fresh = await consumeNonce(c.nonce, c.expiresAt);
  if (!fresh) throw new Error("this challenge was already used");
  const session = c.chain === "evm" ? sessionFor(c.evm) : null;
  return { ok: true, action: c.action, chain: c.chain, address: c.address, evm: c.evm, verifiedAt: Math.floor(Date.now() / 1000), session };
}

/** A session for an EVM wallet that proved control (24 hours). */
export function sessionFor(evm: string) {
  const s = { evm: getAddress(evm), exp: Math.floor(Date.now() / 1000) + 86_400 };
  const body = b64(s);
  return `${body}.${mac(body)}`;
}
export function readSession(token: string | undefined): { evm: string } | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig || mac(body) !== sig) return null;
  const s = unb64<{ evm: string; exp: number }>(body);
  return s.exp > Date.now() / 1000 ? s : null;
}
