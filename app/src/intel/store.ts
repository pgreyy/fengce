// Browser storage for the intelligence pages (IndexedDB): events, coverage, job cursors, prices, linked wallets.
// There is no server database yet (docs/intelligence/BLOCKERS.md), so a wallet's analysis lives in this browser.

const DB = "fengce-intel";
const STORE = "kv";

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export async function get<T>(key: string): Promise<T | undefined> {
  const db = await open();
  return new Promise((res, rej) => {
    const r = db.transaction(STORE).objectStore(STORE).get(key);
    r.onsuccess = () => res(r.result as T | undefined);
    r.onerror = () => rej(r.error);
  });
}

export async function put(key: string, value: unknown): Promise<void> {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, "readwrite");
    t.objectStore(STORE).put(value, key);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}

export async function del(key: string): Promise<void> {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, "readwrite");
    t.objectStore(STORE).delete(key);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}

export const k = {
  events: (wallet: string, chain: string) => `events:${chain}:${wallet.toLowerCase()}`,
  coverage: (wallet: string) => `coverage:${wallet.toLowerCase()}`,
  job: (wallet: string, chain: string) => `job:${chain}:${wallet.toLowerCase()}`,
  prices: (wallet: string) => `prices:${wallet.toLowerCase()}`,
  links: (wallet: string) => `links:${wallet.toLowerCase()}`,
  policies: (wallet: string) => `policies:${wallet.toLowerCase()}`,
};
