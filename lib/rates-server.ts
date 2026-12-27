import { ASSET_BY_CODE, CRYPTO_ASSETS, FIAT_CODES } from "./assets";
import { goldPrices, percentChange, type GoldPrices } from "./convert";

/**
 * Server-only data fetching. All third-party API calls happen here, behind
 * /api/rates and /api/history, with an in-memory cache so visitors never
 * hit the free APIs' rate limits directly.
 *
 * Sources (all free, no API key):
 * - Fiat: Frankfurter v2 (api.frankfurter.dev/v2) — supports PKR, AED, SAR
 *   (v1 does not). Daily central-bank rates. Fallback: open.er-api.com.
 * - Crypto: CoinGecko keyless endpoints (simple/price, market_chart).
 * - Gold: api.gold-api.com/price/XAU (USD per troy ounce).
 *   Fallback: CoinGecko PAXG (1 token ≈ 1 troy ounce) as a proxy.
 */

const TIMEOUT_MS = 8000;
const RATES_CACHE_MS = 60_000;
const HISTORY_CACHE_MS = 30 * 60_000;

interface CacheEntry<T> {
  at: number;
  data: T;
}
const cache = new Map<string, CacheEntry<unknown>>();

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key) as CacheEntry<T> | undefined;
  if (hit && Date.now() - hit.at < ttlMs) return hit.data;
  try {
    const data = await load();
    cache.set(key, { at: Date.now(), data });
    return data;
  } catch (err) {
    if (hit) return hit.data; // stale data beats an error page
    throw err;
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Upstream ${res.status} for ${new URL(url).hostname}`);
  return (await res.json()) as T;
}

export interface RatesResponse {
  updatedAt: string;
  /** Date of the fiat (daily) rates, e.g. "2026-12-26". */
  fiatDate: string | null;
  /** PKR value of 1 unit of each asset code. */
  pkrPerUnit: Record<string, number>;
  /** 24h % change where available (crypto live, fiat vs previous day). */
  change24h: Record<string, number | null>;
  gold: (GoldPrices & { source: string }) | null;
  /** Which sections failed this refresh, e.g. ["crypto"]. Empty = all good. */
  errors: string[];
}

interface FrankfurterRow {
  date: string;
  base: string;
  quote: string;
  rate: number;
}

async function fetchFiat(): Promise<{
  perUsd: Record<string, number>;
  date: string;
  change24h: Record<string, number | null>;
}> {
  const quotes = ["PKR", ...FIAT_CODES.filter((c) => c !== "USD")].join(",");
  try {
    // Latest + a few days back in one call, so we can compute day change.
    const from = new Date(Date.now() - 5 * 86400_000).toISOString().slice(0, 10);
    const rows = await fetchJson<FrankfurterRow[]>(
      `https://api.frankfurter.dev/v2/rates?base=USD&quotes=${quotes}&from=${from}`,
    );
    const byQuote = new Map<string, FrankfurterRow[]>();
    for (const row of rows) {
      if (!Number.isFinite(row.rate) || row.rate <= 0) continue;
      const list = byQuote.get(row.quote) ?? [];
      list.push(row);
      byQuote.set(row.quote, list);
    }
    const perUsd: Record<string, number> = { USD: 1 };
    const latestPkrPerUnit: Record<string, number> = {};
    const prevPkrPerUnit: Record<string, number> = {};
    let date = "";
    const pkrRows = (byQuote.get("PKR") ?? []).sort((a, b) => a.date.localeCompare(b.date));
    if (pkrRows.length === 0) throw new Error("Frankfurter returned no PKR rate");
    for (const [quote, list] of byQuote) {
      list.sort((a, b) => a.date.localeCompare(b.date));
      const latest = list[list.length - 1];
      perUsd[quote] = latest.rate;
      if (quote === "PKR") date = latest.date;
      // PKR value of 1 unit on the latest date vs the previous available date.
      const pkrOn = (d: string) =>
        [...pkrRows].reverse().find((r) => r.date <= d)?.rate ?? pkrRows[pkrRows.length - 1].rate;
      latestPkrPerUnit[quote] = pkrOn(latest.date) / latest.rate;
      if (list.length > 1) {
        const prev = list[list.length - 2];
        prevPkrPerUnit[quote] = pkrOn(prev.date) / prev.rate;
      }
    }
    const change24h: Record<string, number | null> = {};
    for (const code of FIAT_CODES) {
      if (code === "USD") {
        const pkrLatest = pkrRows[pkrRows.length - 1].rate;
        const pkrPrev = pkrRows.length > 1 ? pkrRows[pkrRows.length - 2].rate : null;
        change24h.USD = pkrPrev ? percentChange(pkrPrev, pkrLatest) : null;
      } else if (latestPkrPerUnit[code] && prevPkrPerUnit[code]) {
        change24h[code] = percentChange(prevPkrPerUnit[code], latestPkrPerUnit[code]);
      } else {
        change24h[code] = null;
      }
    }
    return { perUsd, date, change24h };
  } catch {
    // Fallback: ExchangeRate-API open endpoint (keyless, daily, supports PKR).
    const data = await fetchJson<{ rates: Record<string, number>; time_last_update_utc: string }>(
      "https://open.er-api.com/v6/latest/USD",
    );
    const perUsd: Record<string, number> = { USD: 1 };
    for (const code of ["PKR", ...FIAT_CODES]) {
      if (data.rates[code]) perUsd[code] = data.rates[code];
    }
    if (!perUsd.PKR) throw new Error("Fallback fiat source returned no PKR rate");
    const change24h: Record<string, number | null> = {};
    for (const code of FIAT_CODES) change24h[code] = null;
    return { perUsd, date: data.time_last_update_utc?.slice(0, 16) ?? "", change24h };
  }
}

type CoinGeckoPrice = Record<
  string,
  { pkr?: number; usd?: number; pkr_24h_change?: number }
>;

async function fetchCrypto(): Promise<{
  pkrPerUnit: Record<string, number>;
  change24h: Record<string, number | null>;
}> {
  const ids = CRYPTO_ASSETS.map((a) => a.coingeckoId).join(",");
  const data = await fetchJson<CoinGeckoPrice>(
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=pkr,usd&include_24hr_change=true`,
  );
  const pkrPerUnit: Record<string, number> = {};
  const change24h: Record<string, number | null> = {};
  for (const asset of CRYPTO_ASSETS) {
    const row = data[asset.coingeckoId!];
    if (row?.pkr && row.pkr > 0) pkrPerUnit[asset.code] = row.pkr;
    change24h[asset.code] =
      typeof row?.pkr_24h_change === "number" ? row.pkr_24h_change : null;
  }
  if (Object.keys(pkrPerUnit).length === 0) throw new Error("CoinGecko returned no prices");
  return { pkrPerUnit, change24h };
}

async function fetchGoldUsdPerOunce(): Promise<{ usd: number; source: string }> {
  try {
    const data = await fetchJson<{ price?: number }>("https://api.gold-api.com/price/XAU");
    if (data.price && data.price > 0) return { usd: data.price, source: "gold-api.com (XAU spot)" };
    throw new Error("gold-api returned no price");
  } catch {
    const data = await fetchJson<CoinGeckoPrice>(
      "https://api.coingecko.com/api/v3/simple/price?ids=pax-gold&vs_currencies=usd",
    );
    const usd = data["pax-gold"]?.usd;
    if (usd && usd > 0) return { usd, source: "CoinGecko PAXG (per-ounce proxy)" };
    throw new Error("No gold price source available");
  }
}

export async function getRates(): Promise<RatesResponse> {
  return cached("rates", RATES_CACHE_MS, async () => {
    const errors: string[] = [];
    const [fiatRes, cryptoRes, goldRes] = await Promise.allSettled([
      fetchFiat(),
      fetchCrypto(),
      fetchGoldUsdPerOunce(),
    ]);

    const pkrPerUnit: Record<string, number> = { PKR: 1 };
    const change24h: Record<string, number | null> = { PKR: null };
    let fiatDate: string | null = null;
    let usdPkr: number | null = null;

    if (fiatRes.status === "fulfilled") {
      const { perUsd, date, change24h: fiatChange } = fiatRes.value;
      fiatDate = date || null;
      usdPkr = perUsd.PKR ?? null;
      if (usdPkr) {
        for (const code of FIAT_CODES) {
          if (perUsd[code]) pkrPerUnit[code] = usdPkr / perUsd[code];
        }
      }
      Object.assign(change24h, fiatChange);
    } else {
      errors.push("fiat");
    }

    if (cryptoRes.status === "fulfilled") {
      Object.assign(pkrPerUnit, cryptoRes.value.pkrPerUnit);
      Object.assign(change24h, cryptoRes.value.change24h);
      // USDT ≈ USD; use it as a rough USD/PKR if fiat failed, for gold math.
      if (!usdPkr && cryptoRes.value.pkrPerUnit.USDT) {
        usdPkr = cryptoRes.value.pkrPerUnit.USDT;
      }
    } else {
      errors.push("crypto");
    }

    let gold: RatesResponse["gold"] = null;
    if (goldRes.status === "fulfilled" && usdPkr) {
      const prices = goldPrices(goldRes.value.usd, usdPkr);
      if (prices) {
        gold = { ...prices, source: goldRes.value.source };
        pkrPerUnit.GOLD_TOLA = prices.pkrPerTola;
      }
    }
    if (!gold) errors.push("gold");
    change24h.GOLD_TOLA = null;

    if (Object.keys(pkrPerUnit).length <= 1) {
      throw new Error("All rate sources are unavailable right now");
    }

    return {
      updatedAt: new Date().toISOString(),
      fiatDate,
      pkrPerUnit,
      change24h,
      gold,
      errors,
    };
  });
}

export interface HistoryPoint {
  t: number; // epoch ms
  price: number; // PKR per unit
}

export interface HistoryResponse {
  asset: string;
  days: number;
  points: HistoryPoint[];
  note: string | null;
}

export async function getHistory(assetCode: string, days: number): Promise<HistoryResponse> {
  const asset = ASSET_BY_CODE[assetCode];
  if (!asset || assetCode === "PKR") throw new Error("Unsupported asset");
  return cached(`history:${assetCode}:${days}`, HISTORY_CACHE_MS, async () => {
    if (asset.kind === "crypto" || asset.kind === "gold") {
      const id = asset.kind === "gold" ? "pax-gold" : asset.coingeckoId!;
      const vs = asset.kind === "gold" ? "usd" : "pkr";
      const data = await fetchJson<{ prices?: [number, number][] }>(
        `https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=${vs}&days=${days}`,
      );
      let points: HistoryPoint[] = (data.prices ?? [])
        .filter(([, p]) => Number.isFinite(p) && p > 0)
        .map(([t, price]) => ({ t, price }));
      let note: string | null = null;
      if (asset.kind === "gold") {
        // PAXG is USD per troy ounce; convert to PKR per tola at today's USD/PKR.
        const rates = await getRates();
        const usdPkr = rates.pkrPerUnit.USD;
        if (!usdPkr) throw new Error("USD/PKR rate unavailable for gold chart");
        points = points.map((p) => {
          const g = goldPrices(p.price, usdPkr);
          return { t: p.t, price: g ? g.pkrPerTola : p.price };
        });
        note = "Gold history uses PAXG (per-ounce proxy) at today's USD/PKR rate.";
      }
      if (points.length === 0) throw new Error("No history returned");
      return { asset: assetCode, days, points: downsample(points, 120), note };
    }

    // Fiat: daily Frankfurter v2 rows for PKR and the asset, both vs USD.
    const from = new Date(Date.now() - (days + 2) * 86400_000).toISOString().slice(0, 10);
    const quotes = assetCode === "USD" ? "PKR" : `PKR,${assetCode}`;
    const rows = await fetchJson<FrankfurterRow[]>(
      `https://api.frankfurter.dev/v2/rates?base=USD&quotes=${quotes}&from=${from}`,
    );
    const pkrByDate = new Map<string, number>();
    const assetByDate = new Map<string, number>();
    for (const row of rows) {
      if (!Number.isFinite(row.rate) || row.rate <= 0) continue;
      if (row.quote === "PKR") pkrByDate.set(row.date, row.rate);
      if (row.quote === assetCode) assetByDate.set(row.date, row.rate);
    }
    const dates = [...pkrByDate.keys()].sort().slice(-days);
    const points: HistoryPoint[] = [];
    for (const date of dates) {
      const pkr = pkrByDate.get(date)!;
      const perUsd = assetCode === "USD" ? 1 : assetByDate.get(date);
      if (!perUsd) continue;
      points.push({ t: Date.parse(`${date}T00:00:00Z`), price: pkr / perUsd });
    }
    if (points.length === 0) throw new Error("No fiat history returned");
    return {
      asset: assetCode,
      days,
      points,
      note: "Currency rates update once a day (central-bank reference rates).",
    };
  });
}

function downsample(points: HistoryPoint[], max: number): HistoryPoint[] {
  if (points.length <= max) return points;
  const step = points.length / max;
  const out: HistoryPoint[] = [];
  for (let i = 0; i < max; i++) out.push(points[Math.floor(i * step)]);
  out.push(points[points.length - 1]);
  return out;
}
