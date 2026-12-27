# RateCheck PK — USD, Crypto & Gold Rates in PKR

Live currency, crypto and gold rates in Pakistani Rupees, with a converter,
price charts and price alerts.

**Live demo:**  https://ratecheck-pk-smoky.vercel.app

## Features

- **Converter** — PKR, USD, EUR, GBP, AED, SAR, INR, CNY, BTC, ETH, USDT,
  BNB, SOL, XRP, DOGE and gold (per tola), with swap button and a
  "1 X = Y" rate line.
- **Live rate cards** — USD/EUR/GBP/AED/SAR, BTC/ETH/USDT (with 24h change)
  and gold per tola / 10g / gram, all in PKR. Star a card to pin it first
  (saved in your browser).
- **Charts** — 7-day and 30-day price history for any asset; tap a card to
  chart it. Lightweight custom SVG chart with hover readout.
- **Price alerts** — "notify me if USD goes above Rs 285". Stored in
  localStorage, checked on every refresh, fires a browser notification plus
  an in-app banner. List and delete alerts anytime.
- **Recent conversions** — remembered locally, one tap to restore, clearable.
- **Auto-refresh** every 60 seconds with a "last updated" time and a manual
  refresh button. If a data source is down, the app shows the latest
  available data with a clear notice instead of crashing.

## Tech stack

- Next.js (App Router) + TypeScript + Tailwind CSS
- No database, no API keys, no secrets — everything runs on free keyless APIs
- All third-party calls go through Next.js route handlers (`/api/rates`,
  `/api/history`) with server-side in-memory caching (60s for rates, 30 min
  for history) and timeouts, so visitors never hit the free APIs' rate
  limits. The browser only ever talks to this app.
- Security headers (CSP, nosniff, frame deny, referrer policy, HSTS) set in
  `next.config.ts`; query parameters are validated server-side.

## Data sources and limits

| Data | Source | Notes |
| --- | --- | --- |
| Fiat currencies | [Frankfurter v2](https://api.frankfurter.dev) | Free, no key. **v2 is required** — v1 does not support PKR, AED or SAR. Daily central-bank reference rates, so currency rates update once a day and can differ from Pakistan's open-market rate. Fallback: [open.er-api.com](https://open.er-api.com) (keyless, daily). |
| Crypto | [CoinGecko](https://www.coingecko.com/en/api) keyless endpoints | `simple/price` (PKR + 24h change) and `market_chart` for history. Keyless use is rate-limited per IP, which is why calls are batched and cached server-side. |
| Gold | [gold-api.com](https://api.gold-api.com/price/XAU) XAU spot (USD/troy ounce) | Converted with 1 troy ounce = 31.1034768 g and 1 tola = 11.6638 g, at the USD/PKR rate. This is an **international-rate estimate, not the local sarafa rate**. Fallback: CoinGecko PAXG (1 token ≈ 1 troy ounce), labelled in the API response. Gold history also uses PAXG at today's USD/PKR rate. |

Rates are indicative only and not financial advice. Always confirm with your
bank or exchange company before buying or selling.

## Run locally

```bash
npm install
npm run dev     # http://localhost:3000
npm test        # unit tests (conversion, gold math, formatting, alerts)
npm run build   # production build
npm start       # serve the production build
```

No `.env` file is needed.

## Project structure

```
app/
  page.tsx              UI: converter, cards, chart, alerts
  layout.tsx            metadata + shell
  api/rates/route.ts    cached live rates endpoint
  api/history/route.ts  cached chart history endpoint (asset, days=7|30)
components/
  PriceChart.tsx        custom SVG chart with hover
lib/
  assets.ts             supported currencies / coins / gold
  convert.ts            pure conversion, gold, formatting, alert logic
  rates-server.ts       server-only fetching, caching, fallbacks
tests/
  convert.test.ts       node:test unit tests
```

## Known limits

- Currency rates update daily (central-bank reference), not tick-by-tick.
- Alerts only fire while the tab is open (no server-side push).
- In-memory cache is per server instance on serverless hosting; that is fine
  at this scale, but a shared cache (e.g. Redis) would be the next step.
- Gold is an international estimate; local sarafa rates include premiums and
  making charges.
