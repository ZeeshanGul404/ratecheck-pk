/** Pure conversion, gold, formatting and alert logic. Unit-tested in tests/. */

export const GRAMS_PER_TROY_OUNCE = 31.1034768;
export const GRAMS_PER_TOLA = 11.6638;

/**
 * Convert an amount between two assets given each asset's price in PKR
 * (pkrPerUnit[code] = how many PKR one unit of the asset is worth).
 * Returns null for missing/invalid rates or amounts.
 */
export function convert(
  amount: number,
  from: string,
  to: string,
  pkrPerUnit: Record<string, number>,
): number | null {
  if (!Number.isFinite(amount) || amount < 0) return null;
  const fromRate = pkrPerUnit[from];
  const toRate = pkrPerUnit[to];
  if (!fromRate || !toRate || fromRate <= 0 || toRate <= 0) return null;
  if (from === to) return amount;
  return (amount * fromRate) / toRate;
}

/** Rate line value: 1 unit of `from` = how many units of `to`. */
export function unitRate(
  from: string,
  to: string,
  pkrPerUnit: Record<string, number>,
): number | null {
  return convert(1, from, to, pkrPerUnit);
}

export interface GoldPrices {
  usdPerOunce: number;
  pkrPerOunce: number;
  pkrPerGram: number;
  pkrPer10g: number;
  pkrPerTola: number;
}

/** Gold prices in PKR from the international spot price (USD per troy ounce). */
export function goldPrices(usdPerOunce: number, usdPkr: number): GoldPrices | null {
  if (!Number.isFinite(usdPerOunce) || !Number.isFinite(usdPkr)) return null;
  if (usdPerOunce <= 0 || usdPkr <= 0) return null;
  const pkrPerOunce = usdPerOunce * usdPkr;
  const pkrPerGram = pkrPerOunce / GRAMS_PER_TROY_OUNCE;
  return {
    usdPerOunce,
    pkrPerOunce,
    pkrPerGram,
    pkrPer10g: pkrPerGram * 10,
    pkrPerTola: pkrPerGram * GRAMS_PER_TOLA,
  };
}

/**
 * Format a number with commas and sensible decimals:
 * large values get 2 decimals, tiny crypto values keep up to 8.
 */
export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  let maxDecimals: number;
  if (abs === 0) maxDecimals = 2;
  else if (abs >= 100) maxDecimals = 2;
  else if (abs >= 1) maxDecimals = 4;
  else if (abs >= 0.01) maxDecimals = 6;
  else maxDecimals = 8;
  return value.toLocaleString("en-US", {
    minimumFractionDigits: abs >= 1 || abs === 0 ? 2 : 0,
    maximumFractionDigits: maxDecimals,
  });
}

export function formatPKR(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `Rs ${formatNumber(value)}`;
}

export function formatChange(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return "—";
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(2)}%`;
}

export type AlertCondition = "above" | "below";

export interface PriceAlert {
  id: string;
  asset: string;
  condition: AlertCondition;
  target: number; // PKR price of 1 unit of the asset
  createdAt: number;
  triggeredAt?: number;
}

/** True when the current PKR price satisfies the alert condition. */
export function alertTriggered(
  alert: Pick<PriceAlert, "condition" | "target">,
  currentPkrPrice: number | null | undefined,
): boolean {
  if (
    currentPkrPrice === null ||
    currentPkrPrice === undefined ||
    !Number.isFinite(currentPkrPrice) ||
    !Number.isFinite(alert.target)
  ) {
    return false;
  }
  return alert.condition === "above"
    ? currentPkrPrice >= alert.target
    : currentPkrPrice <= alert.target;
}

/** Percent change from old to new; null when not computable. */
export function percentChange(oldValue: number, newValue: number): number | null {
  if (!Number.isFinite(oldValue) || !Number.isFinite(newValue) || oldValue === 0) return null;
  return ((newValue - oldValue) / oldValue) * 100;
}
