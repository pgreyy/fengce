// Optional Postgres (DATABASE_URL or POSTGRES_URL). Until a database is attached (docs/intelligence/BLOCKERS.md),
// single-use nonces, wallet links and saved analyses are held in this function instance's memory.
import postgres from "postgres";

const url = () => process.env.DATABASE_URL || process.env.POSTGRES_URL;
let sql: ReturnType<typeof postgres> | null = null;
let ready: Promise<void> | null = null;

export const dbConfigured = () => !!url();

function db() {
  if (!url()) return null;
  if (!sql) {
    sql = postgres(url()!, { max: 1, idle_timeout: 5, ssl: "require" });
    ready = (async () => {
      await sql!`create table if not exists intel_nonces (nonce text primary key, expires_at bigint not null, used_at timestamptz default now())`;
      await sql!`create table if not exists intel_analyses (owner text not null, subject text not null, payload jsonb not null, updated_at timestamptz default now(), primary key (owner, subject))`;
      await sql!`create table if not exists intel_links (evm text not null, chain text not null, address text not null, linked_at timestamptz default now(), primary key (evm, chain))`;
    })();
  }
  return sql;
}

const memNonces = new Map<string, number>();
const memLinks = new Map<string, { chain: string; address: string; linkedAt: number }>();

/** True the first time a nonce is seen; false on any replay. */
export async function consumeNonce(nonce: string, expiresAt: number): Promise<boolean> {
  const s = db();
  if (s) {
    await ready;
    const r = await s`insert into intel_nonces (nonce, expires_at) values (${nonce}, ${expiresAt}) on conflict do nothing returning nonce`;
    return r.length === 1;
  }
  const now = Date.now() / 1000;
  for (const [n, e] of memNonces) if (e < now) memNonces.delete(n);
  if (memNonces.has(nonce)) return false;
  memNonces.set(nonce, expiresAt);
  return true;
}

export async function saveLink(evm: string, chain: string, address: string) {
  const s = db();
  if (s) {
    await ready;
    await s`insert into intel_links (evm, chain, address) values (${evm.toLowerCase()}, ${chain}, ${address}) on conflict (evm, chain) do update set address = excluded.address, linked_at = now()`;
    return;
  }
  memLinks.set(`${evm.toLowerCase()}:${chain}`, { chain, address, linkedAt: Math.floor(Date.now() / 1000) });
}

export async function removeLink(evm: string, chain: string) {
  const s = db();
  if (s) {
    await ready;
    await s`delete from intel_links where evm = ${evm.toLowerCase()} and chain = ${chain}`;
    return;
  }
  memLinks.delete(`${evm.toLowerCase()}:${chain}`);
}

const memAnalyses = new Map<string, unknown>();

/** An analysis snapshot (coverage, canonical events, prices) kept for the EVM wallet that proved control. Public chain
 * data only; no secrets. */
export async function saveAnalysis(owner: string, subject: string, payload: unknown) {
  const s = db();
  const key = `${owner.toLowerCase()}:${subject.toLowerCase()}`;
  if (!s) return void memAnalyses.set(key, payload);
  await ready;
  await s`insert into intel_analyses (owner, subject, payload) values (${owner.toLowerCase()}, ${subject.toLowerCase()}, ${s.json(payload as never)}) on conflict (owner, subject) do update set payload = excluded.payload, updated_at = now()`;
}

export async function loadAnalysis(owner: string, subject: string): Promise<{ payload: unknown; updatedAt: string } | null> {
  const s = db();
  if (!s) {
    const v = memAnalyses.get(`${owner.toLowerCase()}:${subject.toLowerCase()}`);
    return v ? { payload: v, updatedAt: "" } : null;
  }
  await ready;
  const r = await s`select payload, updated_at from intel_analyses where owner = ${owner.toLowerCase()} and subject = ${subject.toLowerCase()}`;
  return r.length ? { payload: r[0].payload, updatedAt: new Date(r[0].updated_at).toISOString() } : null;
}
