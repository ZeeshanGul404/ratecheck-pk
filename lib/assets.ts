export type AssetKind = "fiat" | "crypto" | "gold";

export interface Asset {
  code: string; // e.g. "USD", "BTC", "GOLD_TOLA"
  name: string;
  symbol: string;
  kind: AssetKind;
  coingeckoId?: string;
  /** Show as a live rate card on the home page. */
  card?: boolean;
}

export const ASSETS: Asset[] = [
  { code: "PKR", name: "Pakistani Rupee", symbol: "Rs", kind: "fiat" },
  { code: "USD", name: "US Dollar", symbol: "$", kind: "fiat", card: true },
  { code: "EUR", name: "Euro", symbol: "€", kind: "fiat", card: true },
  { code: "GBP", name: "British Pound", symbol: "£", kind: "fiat", card: true },
  { code: "AED", name: "UAE Dirham", symbol: "د.إ", kind: "fiat", card: true },
  { code: "SAR", name: "Saudi Riyal", symbol: "ر.س", kind: "fiat", card: true },
  { code: "INR", name: "Indian Rupee", symbol: "₹", kind: "fiat" },
  { code: "CNY", name: "Chinese Yuan", symbol: "¥", kind: "fiat" },
  { code: "BTC", name: "Bitcoin", symbol: "₿", kind: "crypto", coingeckoId: "bitcoin", card: true },
  { code: "ETH", name: "Ethereum", symbol: "Ξ", kind: "crypto", coingeckoId: "ethereum", card: true },
  { code: "USDT", name: "Tether", symbol: "₮", kind: "crypto", coingeckoId: "tether", card: true },
  { code: "BNB", name: "BNB", symbol: "BNB", kind: "crypto", coingeckoId: "binancecoin" },
  { code: "SOL", name: "Solana", symbol: "◎", kind: "crypto", coingeckoId: "solana" },
  { code: "XRP", name: "XRP", symbol: "✕", kind: "crypto", coingeckoId: "ripple" },
  { code: "DOGE", name: "Dogecoin", symbol: "Ð", kind: "crypto", coingeckoId: "dogecoin" },
  { code: "GOLD_TOLA", name: "Gold (1 tola)", symbol: "Au", kind: "gold", card: true },
];

export const ASSET_BY_CODE: Record<string, Asset> = Object.fromEntries(
  ASSETS.map((a) => [a.code, a]),
);

export const FIAT_CODES = ASSETS.filter((a) => a.kind === "fiat" && a.code !== "PKR").map(
  (a) => a.code,
);
export const CRYPTO_ASSETS = ASSETS.filter((a) => a.kind === "crypto");
export const CARD_ASSETS = ASSETS.filter((a) => a.card);

export function isValidAsset(code: string): boolean {
  return code in ASSET_BY_CODE;
}
