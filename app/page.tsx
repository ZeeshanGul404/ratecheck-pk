"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PriceChart, { type ChartPoint } from "@/components/PriceChart";
import { ASSETS, ASSET_BY_CODE, CARD_ASSETS } from "@/lib/assets";
import {
  alertTriggered,
  convert,
  formatChange,
  formatNumber,
  formatPKR,
  unitRate,
  type AlertCondition,
  type PriceAlert,
} from "@/lib/convert";
import type { RatesResponse } from "@/lib/rates-server";

interface RecentConversion {
  amount: number;
  from: string;
  to: string;
  result: number;
  at: number;
}

const LS = {
  favorites: "ratecheck-favorites",
  alerts: "ratecheck-alerts",
  recents: "ratecheck-recents",
};

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

export default function Home() {
  const [rates, setRates] = useState<RatesResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [amount, setAmount] = useState("100");
  const [from, setFrom] = useState("USD");
  const [to, setTo] = useState("PKR");

  const [chartAsset, setChartAsset] = useState("USD");
  const [chartDays, setChartDays] = useState<7 | 30>(7);
  const [chartPoints, setChartPoints] = useState<ChartPoint[]>([]);
  const [chartNote, setChartNote] = useState<string | null>(null);
  const [chartError, setChartError] = useState<string | null>(null);
  const [chartLoading, setChartLoading] = useState(false);

  const [favorites, setFavorites] = useState<string[]>([]);
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [recents, setRecents] = useState<RecentConversion[]>([]);
  const [banner, setBanner] = useState<string | null>(null);

  const [alertAsset, setAlertAsset] = useState("USD");
  const [alertCondition, setAlertCondition] = useState<AlertCondition>("above");
  const [alertTarget, setAlertTarget] = useState("");

  const alertsRef = useRef<PriceAlert[]>([]);
  alertsRef.current = alerts;

  const checkAlerts = useCallback((data: RatesResponse) => {
    const current = alertsRef.current;
    let changed = false;
    const next = current.map((alert) => {
      if (alert.triggeredAt) return alert;
      const price = data.pkrPerUnit[alert.asset];
      if (!alertTriggered(alert, price)) return alert;
      changed = true;
      const name = ASSET_BY_CODE[alert.asset]?.name ?? alert.asset;
      const message = `🔔 ${name} is now ${formatPKR(price)} — your alert (${alert.condition} ${formatPKR(alert.target)}) triggered.`;
      setBanner(message);
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        try {
          new Notification("RateCheck PK price alert", { body: message });
        } catch {
          /* notification blocked */
        }
      }
      return { ...alert, triggeredAt: Date.now() };
    });
    if (changed) {
      setAlerts(next);
      save(LS.alerts, next);
    }
  }, []);

  const fetchRates = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/rates");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load rates.");
      setRates(data as RatesResponse);
      setLastUpdated(new Date());
      setLoadError(null);
      checkAlerts(data as RatesResponse);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Could not load rates. Check your connection.",
      );
    } finally {
      setRefreshing(false);
    }
  }, [checkAlerts]);

  useEffect(() => {
    setFavorites(load<string[]>(LS.favorites, []));
    setAlerts(load<PriceAlert[]>(LS.alerts, []));
    setRecents(load<RecentConversion[]>(LS.recents, []));
    fetchRates();
    const id = setInterval(fetchRates, 60_000);
    return () => clearInterval(id);
  }, [fetchRates]);

  useEffect(() => {
    let cancelled = false;
    setChartLoading(true);
    setChartError(null);
    fetch(`/api/history?asset=${chartAsset}&days=${chartDays}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Chart unavailable.");
        if (cancelled) return;
        setChartPoints(data.points as ChartPoint[]);
        setChartNote(data.note ?? null);
      })
      .catch((err) => {
        if (!cancelled) {
          setChartPoints([]);
          setChartError(err instanceof Error ? err.message : "Chart unavailable.");
        }
      })
      .finally(() => {
        if (!cancelled) setChartLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [chartAsset, chartDays]);

  const amountNum = parseFloat(amount);
  const result = useMemo(
    () =>
      rates && Number.isFinite(amountNum)
        ? convert(amountNum, from, to, rates.pkrPerUnit)
        : null,
    [rates, amountNum, from, to],
  );
  const rate = rates ? unitRate(from, to, rates.pkrPerUnit) : null;

  // Remember stable conversions as "recent" (deduped, newest first, max 8).
  useEffect(() => {
    if (result === null || !Number.isFinite(amountNum) || amountNum <= 0 || from === to) return;
    const id = setTimeout(() => {
      setRecents((prev) => {
        const entry: RecentConversion = { amount: amountNum, from, to, result, at: Date.now() };
        const deduped = prev.filter(
          (r) => !(r.amount === entry.amount && r.from === entry.from && r.to === entry.to),
        );
        const next = [entry, ...deduped].slice(0, 8);
        save(LS.recents, next);
        return next;
      });
    }, 1500);
    return () => clearTimeout(id);
  }, [result, amountNum, from, to]);

  const toggleFavorite = (code: string) => {
    setFavorites((prev) => {
      const next = prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code];
      save(LS.favorites, next);
      return next;
    });
  };

  const addAlert = async () => {
    const target = parseFloat(alertTarget);
    if (!Number.isFinite(target) || target <= 0) return;
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch {
        /* ignore */
      }
    }
    const alert: PriceAlert = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      asset: alertAsset,
      condition: alertCondition,
      target,
      createdAt: Date.now(),
    };
    const next = [alert, ...alerts];
    setAlerts(next);
    save(LS.alerts, next);
    setAlertTarget("");
    if (rates) {
      // Check immediately so an already-met target fires right away.
      alertsRef.current = next;
      checkAlerts(rates);
    }
  };

  const deleteAlert = (id: string) => {
    const next = alerts.filter((a) => a.id !== id);
    setAlerts(next);
    save(LS.alerts, next);
  };

  const sortedCards = [...CARD_ASSETS].sort((a, b) => {
    const fa = favorites.includes(a.code) ? 0 : 1;
    const fb = favorites.includes(b.code) ? 0 : 1;
    return fa - fb;
  });

  const selectClass =
    "w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-3 text-slate-100 outline-none focus:border-emerald-400";
  const labelClass = "mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-400";

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-10">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
            RateCheck <span className="text-emerald-400">PK</span>
          </h1>
          <p className="mt-1 text-slate-400">USD, crypto and gold rates in PKR — live.</p>
        </div>
        <div className="flex items-center gap-3 text-sm text-slate-400">
          <span aria-live="polite">
            {lastUpdated
              ? `Last updated ${lastUpdated.toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit", second: "2-digit" })}`
              : "Loading rates…"}
          </span>
          <button
            type="button"
            onClick={fetchRates}
            disabled={refreshing}
            className="rounded-xl bg-emerald-500 px-4 py-2 font-semibold text-emerald-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {refreshing ? "Refreshing…" : "↻ Refresh"}
          </button>
        </div>
      </header>

      {banner && (
        <div
          role="alert"
          className="mb-4 flex items-start justify-between gap-3 rounded-2xl border border-amber-400/50 bg-amber-400/10 px-4 py-3 text-amber-200"
        >
          <span>{banner}</span>
          <button type="button" aria-label="Dismiss alert" onClick={() => setBanner(null)} className="font-bold">
            ✕
          </button>
        </div>
      )}

      {loadError && !rates && (
        <div role="alert" className="mb-4 rounded-2xl border border-red-400/50 bg-red-400/10 px-4 py-3 text-red-200">
          {loadError}{" "}
          <button type="button" onClick={fetchRates} className="font-semibold underline">
            Try again
          </button>
        </div>
      )}
      {rates && rates.errors.length > 0 && (
        <div className="mb-4 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">
          Some rates could not refresh ({rates.errors.join(", ")}). Showing the latest available
          data — it will retry automatically every minute.
        </div>
      )}

      {/* Converter */}
      <section aria-label="Currency converter" className="mb-6 rounded-3xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 className="mb-4 text-lg font-bold">Converter</h2>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_1fr] sm:items-end">
          <div>
            <label htmlFor="amount" className={labelClass}>Amount</label>
            <input
              id="amount"
              type="number"
              inputMode="decimal"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={selectClass}
              placeholder="100"
            />
          </div>
          <div>
            <label htmlFor="from" className={labelClass}>From</label>
            <select id="from" value={from} onChange={(e) => setFrom(e.target.value)} className={selectClass}>
              {ASSETS.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.code === "GOLD_TOLA" ? "Gold (tola)" : a.code} — {a.name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            aria-label="Swap currencies"
            onClick={() => {
              setFrom(to);
              setTo(from);
            }}
            className="mx-auto rounded-full border border-slate-700 bg-slate-800 px-4 py-3 text-lg transition hover:border-emerald-400"
          >
            ⇄
          </button>
          <div>
            <label htmlFor="to" className={labelClass}>To</label>
            <select id="to" value={to} onChange={(e) => setTo(e.target.value)} className={selectClass}>
              {ASSETS.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.code === "GOLD_TOLA" ? "Gold (tola)" : a.code} — {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div aria-live="polite" className="mt-4 rounded-2xl bg-slate-950/70 px-4 py-4">
          {rates ? (
            <>
              <p className="text-2xl font-extrabold text-emerald-300 sm:text-3xl">
                {formatNumber(amountNum)} {from === "GOLD_TOLA" ? "tola gold" : from} ={" "}
                {result !== null ? formatNumber(result) : "—"}{" "}
                {to === "GOLD_TOLA" ? "tola gold" : to}
              </p>
              <p className="mt-1 text-sm text-slate-400">
                1 {from === "GOLD_TOLA" ? "tola gold" : from} = {formatNumber(rate)}{" "}
                {to === "GOLD_TOLA" ? "tola gold" : to}
                {rates.fiatDate ? ` · Currency rates dated ${rates.fiatDate}` : ""}
              </p>
            </>
          ) : (
            <p className="text-slate-400">Loading live rates…</p>
          )}
        </div>

        {recents.length > 0 && (
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-300">Recent conversions</h3>
              <button
                type="button"
                onClick={() => {
                  setRecents([]);
                  save(LS.recents, []);
                }}
                className="text-xs text-slate-400 underline hover:text-slate-200"
              >
                Clear
              </button>
            </div>
            <ul className="flex flex-wrap gap-2">
              {recents.map((r) => (
                <li key={r.at}>
                  <button
                    type="button"
                    onClick={() => {
                      setAmount(String(r.amount));
                      setFrom(r.from);
                      setTo(r.to);
                    }}
                    className="rounded-full border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs text-slate-200 transition hover:border-emerald-400"
                  >
                    {formatNumber(r.amount)} {r.from} → {formatNumber(r.result)} {r.to}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Rate cards */}
      <section aria-label="Live rates in PKR" className="mb-6">
        <h2 className="mb-3 text-lg font-bold">Live rates in PKR</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {sortedCards.map((asset) => {
            const price = rates?.pkrPerUnit[asset.code];
            const change = rates?.change24h[asset.code];
            const isFav = favorites.includes(asset.code);
            const isGold = asset.code === "GOLD_TOLA";
            return (
              <article
                key={asset.code}
                className={`rounded-3xl border p-4 transition ${
                  chartAsset === asset.code
                    ? "border-emerald-400/70 bg-emerald-400/5"
                    : "border-slate-800 bg-slate-900/60"
                }`}
              >
                <div className="mb-2 flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setChartAsset(asset.code)}
                    className="text-left"
                    aria-label={`Show ${asset.name} chart`}
                  >
                    <span className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                      {isGold ? "Gold / tola" : `${asset.code} / PKR`}
                    </span>
                    <span className="block text-sm text-slate-300">{asset.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleFavorite(asset.code)}
                    aria-label={isFav ? `Remove ${asset.code} from favorites` : `Add ${asset.code} to favorites`}
                    aria-pressed={isFav}
                    className={`text-xl leading-none ${isFav ? "text-amber-300" : "text-slate-500 hover:text-amber-200"}`}
                  >
                    {isFav ? "★" : "☆"}
                  </button>
                </div>
                <button type="button" onClick={() => setChartAsset(asset.code)} className="block w-full text-left">
                  <span className="block text-xl font-extrabold text-slate-50 sm:text-2xl">
                    {price !== undefined ? formatPKR(price) : "—"}
                  </span>
                  {isGold && rates?.gold ? (
                    <span className="mt-1 block text-xs leading-relaxed text-slate-400">
                      10g {formatPKR(rates.gold.pkrPer10g)} · 1g {formatPKR(rates.gold.pkrPerGram)}
                      <br />
                      Intl. estimate, not sarafa rate
                    </span>
                  ) : (
                    <span
                      className={`mt-1 block text-sm font-semibold ${
                        change === null || change === undefined
                          ? "text-slate-500"
                          : change >= 0
                            ? "text-emerald-400"
                            : "text-red-400"
                      }`}
                    >
                      {change === null || change === undefined
                        ? "24h —"
                        : `${change >= 0 ? "▲" : "▼"} ${formatChange(change)} (24h)`}
                    </span>
                  )}
                </button>
              </article>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-slate-500">Tap any card to see its chart. Star ★ pins it first.</p>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        {/* Chart */}
        <section aria-label="Price chart" className="rounded-3xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold">
              {ASSET_BY_CODE[chartAsset]?.name ?? chartAsset} in PKR
            </h2>
            <div className="flex items-center gap-2">
              <label htmlFor="chart-asset" className="sr-only">Chart asset</label>
              <select
                id="chart-asset"
                value={chartAsset}
                onChange={(e) => setChartAsset(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-400"
              >
                {ASSETS.filter((a) => a.code !== "PKR").map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code === "GOLD_TOLA" ? "Gold (tola)" : a.code}
                  </option>
                ))}
              </select>
              {([7, 30] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setChartDays(d)}
                  aria-pressed={chartDays === d}
                  className={`rounded-xl px-3 py-2 text-sm font-semibold transition ${
                    chartDays === d
                      ? "bg-emerald-500 text-emerald-950"
                      : "border border-slate-700 bg-slate-800 text-slate-200 hover:border-emerald-400"
                  }`}
                >
                  {d}D
                </button>
              ))}
            </div>
          </div>
          {chartLoading ? (
            <p className="py-10 text-center text-sm text-slate-400">Loading chart…</p>
          ) : chartError ? (
            <p role="alert" className="py-10 text-center text-sm text-red-300">{chartError}</p>
          ) : (
            <PriceChart
              points={chartPoints}
              label={`${chartAsset === "GOLD_TOLA" ? "Gold per tola" : chartAsset} / PKR`}
            />
          )}
          {chartNote && <p className="mt-2 text-xs text-slate-500">{chartNote}</p>}
        </section>

        {/* Alerts */}
        <section aria-label="Price alerts" className="rounded-3xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="mb-1 text-lg font-bold">Price alerts</h2>
          <p className="mb-4 text-sm text-slate-400">
            Get notified when a rate crosses your target. Checked every minute while this tab is
            open.
          </p>
          <div className="grid gap-3">
            <div>
              <label htmlFor="alert-asset" className={labelClass}>Asset</label>
              <select
                id="alert-asset"
                value={alertAsset}
                onChange={(e) => setAlertAsset(e.target.value)}
                className={selectClass}
              >
                {ASSETS.filter((a) => a.code !== "PKR").map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code === "GOLD_TOLA" ? "Gold (tola)" : `${a.code} — ${a.name}`}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="alert-condition" className={labelClass}>When price is</label>
                <select
                  id="alert-condition"
                  value={alertCondition}
                  onChange={(e) => setAlertCondition(e.target.value as AlertCondition)}
                  className={selectClass}
                >
                  <option value="above">Above</option>
                  <option value="below">Below</option>
                </select>
              </div>
              <div>
                <label htmlFor="alert-target" className={labelClass}>Target (Rs)</label>
                <input
                  id="alert-target"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={alertTarget}
                  onChange={(e) => setAlertTarget(e.target.value)}
                  placeholder={
                    rates?.pkrPerUnit[alertAsset]
                      ? formatNumber(rates.pkrPerUnit[alertAsset])
                      : "285"
                  }
                  className={selectClass}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={addAlert}
              disabled={!alertTarget || parseFloat(alertTarget) <= 0}
              className="rounded-xl bg-emerald-500 px-4 py-3 font-semibold text-emerald-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              🔔 Create alert
            </button>
          </div>

          {alerts.length > 0 ? (
            <ul className="mt-4 space-y-2">
              {alerts.map((alert) => (
                <li
                  key={alert.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 px-3 py-2.5 text-sm"
                >
                  <span>
                    <strong>{alert.asset === "GOLD_TOLA" ? "Gold/tola" : alert.asset}</strong>{" "}
                    {alert.condition} {formatPKR(alert.target)}
                    {alert.triggeredAt ? (
                      <span className="ml-2 rounded-full bg-amber-400/15 px-2 py-0.5 text-xs font-semibold text-amber-300">
                        Triggered
                      </span>
                    ) : (
                      <span className="ml-2 rounded-full bg-emerald-400/15 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                        Watching
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteAlert(alert.id)}
                    aria-label={`Delete ${alert.asset} alert`}
                    className="text-slate-400 transition hover:text-red-300"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-slate-500">No alerts yet. Example: USD above Rs 285.</p>
          )}
        </section>
      </div>

      <footer className="mt-8 border-t border-slate-800 pt-4 text-xs leading-relaxed text-slate-500">
        <p>
          Rates are indicative only and not financial advice. Currency rates are daily
          central-bank reference rates (Frankfurter) and can differ from open-market / interbank
          rates in Pakistan. Crypto prices come from CoinGecko and refresh about every minute.
          Gold is an international-rate estimate (spot price converted at USD/PKR), not the local
          sarafa rate. Always confirm with your bank or exchange company before buying or selling.
        </p>
        <p className="mt-2">RateCheck PK · Built with Next.js, TypeScript &amp; Tailwind CSS</p>
      </footer>
    </main>
  );
}
