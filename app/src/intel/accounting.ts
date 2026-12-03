// Accounting engine (spec section 8): valuation, logical trades, FIFO lots, realized PnL, fees, deposits and withdrawals.
// Deterministic: same events and prices in, same ledger out. No LLM, no floating point for money.
import { D, ZERO, type Dec } from "./num";
import type { AssetAmount, Chain, NormalizedEvent } from "./types";

export const ACCOUNTING_VERSION = "acct-1 (FIFO)";

// ------------------------------------------------------------------ prices

/** Daily closes per asset: assetId -> [dayStartUnixSeconds, close][] sorted. */
export type PriceTable = Record<string, [number, string][]>;

/** Assets treated as cash (USD quote): stablecoins by address, plus the provider's USD quote leg. */
export const QUOTE_ASSETS = new Set([
  "usd:quote",
  "xlayer:0x779ded0c9e1022225f8e0630b35a9b54be713736", // USDT0
  "xlayer:0xb6ceceab302e2e4948951ee7843fc24e92933061", // USDC
  "xlayer:0x1e4a5963abfd975d8c9021ce480b42188849d41d", // USDT (bridged)
  "ethereum:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", // USDC
  "ethereum:0xdac17f958d2ee523a2206206994597c13d831ec7", // USDT
  "ethereum:0x6b175474e89094c44da98b954eedeac495271d0f", // DAI
  "solana:EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "solana:Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);

/** Which token's candles price an asset (native coins use their wrapped token). */
export function priceKey(assetId: string): { chain: Chain; token: string } | null {
  if (assetId === "usd:quote") return null;
  const [chain, token] = assetId.split(":") as [Chain, string];
  if (token === "native") {
    if (chain === "xlayer") return { chain, token: "0xe538905cf8410324e03a5a23c1c177a474d59b2b" }; // WOKB
    if (chain === "ethereum") return { chain, token: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2" }; // WETH
    return { chain, token: "So11111111111111111111111111111111111111112" };
  }
  return { chain, token };
}

/** Close of the day containing `ts` (or the nearest earlier day within 3 days). Estimated by construction. */
export function priceAt(prices: PriceTable, assetId: string, ts: number): { price: Dec; at: number } | null {
  const rows = prices[assetId];
  if (!rows?.length) return null;
  let best: [number, string] | null = null;
  for (const r of rows) {
    if (r[0] <= ts) best = r;
    else break;
  }
  if (!best || ts - best[0] > 4 * 86_400) return null;
  return { price: D(best[1]), at: best[0] };
}

/** Fills usdValue on every amount that lacks one, from daily closes (marked estimated). */
export function valueEvents(events: NormalizedEvent[], prices: PriceTable): NormalizedEvent[] {
  const val = (a: AssetAmount | undefined, ts: number): AssetAmount | undefined => {
    if (!a || a.usdValue !== undefined) return a;
    const p = priceAt(prices, a.assetId, ts);
    if (!p) return { ...a, valuationStatus: "unpriced" };
    return { ...a, usdValue: D(a.normalizedAmount).mul(p.price).toFixed(), priceTimestamp: p.at, priceSource: "okx:candles:1D close", valuationStatus: "estimated" };
  };
  return events.map((e) => ({ ...e, assetIn: val(e.assetIn, e.blockTimestamp), assetOut: val(e.assetOut, e.blockTimestamp), fee: val(e.fee, e.blockTimestamp) }));
}

// ------------------------------------------------------------------ ledger

export interface Lot {
  assetId: string;
  acquiredAt: number;
  qty: Dec; // remaining
  unitCost: Dec | null; // USD per unit; null when the cost is unknown (inbound transfer)
  sourceEventId: string;
}

export interface Disposal {
  eventId: string;
  assetId: string;
  symbol?: string;
  at: number;
  qty: Dec;
  proceeds: Dec;
  costBasis: Dec; // of the matched lots with known cost
  fees: Dec;
  realizedPnl: Dec; // proceeds - cost - fees, on the matched known-cost quantity only
  matchedQty: Dec;
  unmatchedQty: Dec; // sold without a known-cost lot in the window: excluded from PnL
  holdingSeconds: number; // quantity-weighted, matched lots
  chain: Chain;
}

export interface Buy {
  eventId: string;
  assetId: string;
  symbol?: string;
  at: number;
  usd: Dec;
  chain: Chain;
  /** raw amount paid in the quote token, when it was USDT0 on X Layer (for the replay) */
  usdt0Raw?: bigint;
}

export interface Ledger {
  version: string;
  buys: Buy[];
  disposals: Disposal[];
  openLots: Lot[];
  fees: { total: Dec; tradeFees: Dec; events: number; unpricedFeeEvents: number };
  deposits: { count: number; usd: Dec; unpriced: number };
  withdrawals: { count: number; usd: Dec; unpriced: number };
  unresolved: { eventId: string; why: string }[];
  unreconstructed: { eventId: string; why: string }[];
  excluded: { unpricedTrades: number; failed: number };
}

const usd = (a?: AssetAmount) => (a?.usdValue !== undefined ? D(a.usdValue) : null);
const isQuote = (a?: AssetAmount) => !!a && QUOTE_ASSETS.has(a.assetId);

/** Builds the FIFO ledger from events (any order in; processed chronologically). */
export function buildLedger(events: NormalizedEvent[]): Ledger {
  const ev = [...events].sort((a, b) => a.blockTimestamp - b.blockTimestamp || a.id.localeCompare(b.id));
  const lots = new Map<string, Lot[]>();
  const L: Ledger = {
    version: ACCOUNTING_VERSION,
    buys: [],
    disposals: [],
    openLots: [],
    fees: { total: ZERO, tradeFees: ZERO, events: 0, unpricedFeeEvents: 0 },
    deposits: { count: 0, usd: ZERO, unpriced: 0 },
    withdrawals: { count: 0, usd: ZERO, unpriced: 0 },
    unresolved: [],
    unreconstructed: [],
    excluded: { unpricedTrades: 0, failed: 0 },
  };
  const addLot = (l: Lot) => {
    const q = lots.get(l.assetId) ?? [];
    q.push(l);
    lots.set(l.assetId, q);
  };
  /** Takes `qty` FIFO; returns matched known-cost qty, its cost and weighted holding time. */
  const take = (assetId: string, qty: Dec, at: number) => {
    const q = lots.get(assetId) ?? [];
    let left = qty;
    let matched = ZERO;
    let cost = ZERO;
    let unknownCostQty = ZERO;
    let holdWeighted = ZERO;
    while (left.gt(0) && q.length) {
      const l = q[0];
      const t = l.qty.lt(left) ? l.qty : left;
      if (l.unitCost) {
        matched = matched.add(t);
        cost = cost.add(t.mul(l.unitCost));
        holdWeighted = holdWeighted.add(t.mul(at - l.acquiredAt));
      } else unknownCostQty = unknownCostQty.add(t);
      l.qty = l.qty.sub(t);
      left = left.sub(t);
      if (l.qty.lte(0)) q.shift();
    }
    return { matched, cost, unmatched: left.add(unknownCostQty), hold: matched.gt(0) ? Number(holdWeighted.div(matched).toFixed(0)) : 0 };
  };

  for (const e of ev) {
    if (e.fee && e.feePaidBy === "wallet") {
      L.fees.events++;
      const f = usd(e.fee);
      if (f) L.fees.total = L.fees.total.add(f);
      else L.fees.unpricedFeeEvents++;
    }
    if (e.status === "failed") {
      L.excluded.failed++;
      continue;
    }
    if (e.eventType === "SWAP" && e.assetIn && e.assetOut) {
      // trade value: the quote leg when there is one, else the priced leg (paid side first)
      const v = isQuote(e.assetOut) ? usd(e.assetOut) : isQuote(e.assetIn) ? usd(e.assetIn) : usd(e.assetOut) ?? usd(e.assetIn);
      if (!v) {
        L.excluded.unpricedTrades++;
        L.unresolved.push({ eventId: e.id, why: "trade could not be valued: no price for either leg" });
        continue;
      }
      const fee = e.fee && e.feePaidBy === "wallet" ? usd(e.fee) ?? ZERO : ZERO;
      if (fee.gt(0)) L.fees.tradeFees = L.fees.tradeFees.add(fee);
      if (!isQuote(e.assetOut)) {
        const qty = D(e.assetOut.normalizedAmount);
        const t = take(e.assetOut.assetId, qty, e.blockTimestamp);
        const share = qty.gt(0) ? t.matched.div(qty) : ZERO;
        const proceeds = v.mul(share);
        const fees = fee.mul(share);
        L.disposals.push({ eventId: e.id, assetId: e.assetOut.assetId, symbol: e.assetOut.symbol, at: e.blockTimestamp, qty, proceeds, costBasis: t.cost, fees, realizedPnl: proceeds.sub(t.cost).sub(fees), matchedQty: t.matched, unmatchedQty: t.unmatched, holdingSeconds: t.hold, chain: e.chain });
        if (t.unmatched.gt(0)) L.unresolved.push({ eventId: e.id, why: `sold ${t.unmatched.toFixed()} ${e.assetOut.symbol ?? ""} with no known-cost lot in the window (excluded from realized PnL)` });
      }
      if (!isQuote(e.assetIn)) {
        const qty = D(e.assetIn.normalizedAmount);
        if (qty.gt(0)) addLot({ assetId: e.assetIn.assetId, acquiredAt: e.blockTimestamp, qty, unitCost: v.add(isQuote(e.assetOut) ? fee : ZERO).div(qty), sourceEventId: e.id });
        if (isQuote(e.assetOut)) {
          const raw = e.assetOut.assetId === "xlayer:0x779ded0c9e1022225f8e0630b35a9b54be713736" && e.assetOut.rawAmount ? BigInt(e.assetOut.rawAmount) : undefined;
          L.buys.push({ eventId: e.id, assetId: e.assetIn.assetId, symbol: e.assetIn.symbol, at: e.blockTimestamp, usd: v, chain: e.chain, usdt0Raw: raw });
        }
      }
      continue;
    }
    if (e.eventType === "TOKEN_TRANSFER" || e.eventType === "NATIVE_TRANSFER" || e.eventType === "BRIDGE_DEPOSIT" || e.eventType === "BRIDGE_WITHDRAWAL") {
      if (e.direction === "in" && e.assetIn) {
        L.deposits.count++;
        const v = usd(e.assetIn);
        if (v) L.deposits.usd = L.deposits.usd.add(v);
        else L.deposits.unpriced++;
        if (!isQuote(e.assetIn)) addLot({ assetId: e.assetIn.assetId, acquiredAt: e.blockTimestamp, qty: D(e.assetIn.normalizedAmount), unitCost: null, sourceEventId: e.id });
        L.unresolved.push({ eventId: e.id, why: "inbound transfer: source not matched to a linked wallet; cost basis unknown" });
      } else if (e.direction === "out" && e.assetOut) {
        L.withdrawals.count++;
        const v = usd(e.assetOut);
        if (v) L.withdrawals.usd = L.withdrawals.usd.add(v);
        else L.withdrawals.unpriced++;
        if (!isQuote(e.assetOut)) take(e.assetOut.assetId, D(e.assetOut.normalizedAmount), e.blockTimestamp);
      }
      continue;
    }
    if (e.eventType === "UNKNOWN" || e.eventType === "CONTRACT_INTERACTION") {
      if (e.eventType === "UNKNOWN") L.unreconstructed.push({ eventId: e.id, why: "unclassified activity (possibly lending, liquidity or derivatives): not reconstructed" });
    }
  }
  for (const q of lots.values()) for (const l of q) if (l.qty.gt(0)) L.openLots.push(l);
  return L;
}
