// Decimal-safe arithmetic for accounting. Token amounts stay as integer base units (bigint) until they are turned into
// decimals here; nothing in src/intel uses JavaScript floating point for money.
import Decimal from "decimal.js";

Decimal.set({ precision: 50, rounding: Decimal.ROUND_HALF_EVEN, toExpNeg: -40, toExpPos: 60 });

export const D = (v: Decimal.Value) => new Decimal(v);
export const ZERO = new Decimal(0);
export type Dec = Decimal;

/** Base units to a decimal string (exact). */
export function fromRaw(raw: bigint | string, decimals: number): string {
  return new Decimal(raw.toString()).div(new Decimal(10).pow(decimals)).toFixed();
}

/** A decimal string to base units (truncates beyond `decimals`). */
export function toRaw(amount: string, decimals: number): bigint {
  return BigInt(new Decimal(amount).mul(new Decimal(10).pow(decimals)).toFixed(0, Decimal.ROUND_DOWN));
}

export const sum = (xs: Decimal[]) => xs.reduce((a, b) => a.add(b), ZERO);

export function median(xs: Decimal[]): Decimal | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a.cmp(b));
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : s[m - 1].add(s[m]).div(2);
}

/** Nearest-rank quantile, q in (0, 1]. */
export function quantile(xs: Decimal[], q: number): Decimal | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a.cmp(b));
  const i = Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1));
  return s[i];
}

/** Fixed display: at most `dp` decimals, no exponent. */
export const fmt = (d: Decimal | null | undefined, dp = 2) => (d == null ? "–" : d.toDecimalPlaces(dp).toFixed());
