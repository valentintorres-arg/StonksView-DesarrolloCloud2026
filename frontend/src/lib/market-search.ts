// Catálogo del buscador de Mercado y resolución de lo que escribe el usuario.
// Funciones puras, sin React.

export type SearchAssetClass = "crypto" | "stock" | "etf" | "cedear";
// "auto": la clase la decide lo que se escribió.
export type ClassChoice = SearchAssetClass | "auto";

export interface CatalogAsset {
  symbol: string;
  name: string;
  assetClass: SearchAssetClass;
  aliases?: string[];
}

export const MARKET_CATALOG: CatalogAsset[] = [
  // Cripto
  { symbol: "BTC", name: "Bitcoin", assetClass: "crypto" },
  { symbol: "ETH", name: "Ethereum", assetClass: "crypto" },
  { symbol: "SOL", name: "Solana", assetClass: "crypto" },
  { symbol: "ADA", name: "Cardano", assetClass: "crypto" },
  { symbol: "XRP", name: "Ripple", assetClass: "crypto" },
  { symbol: "BNB", name: "BNB", assetClass: "crypto", aliases: ["Binance Coin"] },
  { symbol: "DOGE", name: "Dogecoin", assetClass: "crypto" },
  { symbol: "AVAX", name: "Avalanche", assetClass: "crypto" },
  { symbol: "DOT", name: "Polkadot", assetClass: "crypto" },
  { symbol: "LINK", name: "Chainlink", assetClass: "crypto" },
  { symbol: "USDT", name: "Tether", assetClass: "crypto", aliases: ["Dolar cripto"] },
  { symbol: "USDC", name: "USD Coin", assetClass: "crypto", aliases: ["Dolar cripto"] },

  // ETFs
  { symbol: "SPY", name: "S&P 500 ETF (SPDR)", assetClass: "etf", aliases: ["S&P 500", "SP500", "SYP500", "S&P500"] },
  { symbol: "VOO", name: "Vanguard S&P 500 ETF", assetClass: "etf", aliases: ["S&P 500", "SP500", "SYP500"] },
  { symbol: "QQQ", name: "Nasdaq 100 ETF", assetClass: "etf", aliases: ["Nasdaq", "NDX"] },
  { symbol: "DIA", name: "Dow Jones ETF", assetClass: "etf", aliases: ["Dow Jones"] },
  { symbol: "IWM", name: "Russell 2000 ETF", assetClass: "etf" },
  { symbol: "GLD", name: "Oro ETF (SPDR Gold)", assetClass: "etf", aliases: ["Gold", "Oro"] },

  // Acciones
  { symbol: "AAPL", name: "Apple", assetClass: "stock" },
  { symbol: "MSFT", name: "Microsoft", assetClass: "stock" },
  { symbol: "NVDA", name: "Nvidia", assetClass: "stock" },
  { symbol: "GOOGL", name: "Alphabet (Google)", assetClass: "stock", aliases: ["Google"] },
  { symbol: "AMZN", name: "Amazon", assetClass: "stock" },
  { symbol: "META", name: "Meta Platforms", assetClass: "stock", aliases: ["Facebook"] },
  { symbol: "TSLA", name: "Tesla", assetClass: "stock" },
  { symbol: "AMD", name: "AMD", assetClass: "stock" },
  { symbol: "NFLX", name: "Netflix", assetClass: "stock" },
  { symbol: "KO", name: "Coca-Cola", assetClass: "stock", aliases: ["Coca Cola"] },
  { symbol: "MELI", name: "Mercado Libre", assetClass: "stock", aliases: ["MercadoLibre"] },

  // CEDEARs
  { symbol: "SPY", name: "S&P 500 (CEDEAR)", assetClass: "cedear", aliases: ["S&P 500", "SP500", "SYP500", "S&P500"] },
  { symbol: "MELI", name: "Mercado Libre (CEDEAR)", assetClass: "cedear", aliases: ["MercadoLibre"] },
  { symbol: "KO", name: "Coca-Cola (CEDEAR)", assetClass: "cedear", aliases: ["Coca Cola"] },
  { symbol: "AAPL", name: "Apple (CEDEAR)", assetClass: "cedear" },
  { symbol: "NVDA", name: "Nvidia (CEDEAR)", assetClass: "cedear" },
  { symbol: "TSLA", name: "Tesla (CEDEAR)", assetClass: "cedear" },
  { symbol: "GOOGL", name: "Google (CEDEAR)", assetClass: "cedear", aliases: ["Alphabet"] },
  { symbol: "AMZN", name: "Amazon (CEDEAR)", assetClass: "cedear" },
  { symbol: "MSFT", name: "Microsoft (CEDEAR)", assetClass: "cedear" },
];

export function normalizeQuery(text: string): string {
  return text
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9]/g, "");
}

export function matchesQuery(item: CatalogAsset, normalized: string): boolean {
  return [item.symbol, item.name, ...(item.aliases ?? [])].some((text) => normalizeQuery(text).includes(normalized));
}

// Ticker como lo aceptan los proveedores: AAPL, BRK-B, GGAL.BA.
const TICKER = /^[A-Za-z0-9]{1,10}([.-][A-Za-z0-9]{1,4})?$/;

// Qué consultar para un texto libre, o null si no se reconoce. En orden:
// símbolo exacto, nombre o alias exacto ("S&P 500" → SPY, "Cardano" → ADA),
// ticker corto fuera del catálogo, comienzo de un nombre ("Cardan") y, por
// último, un ticker largo. "Dólar blue" no es nada de eso y no se consulta.
export function resolveSearch(
  text: string,
  choice: ClassChoice,
  known: readonly CatalogAsset[],
): { symbol: string; assetClass: SearchAssetClass } | null {
  const raw = text.trim();
  const query = normalizeQuery(raw);
  if (!query) return null;

  const candidates = choice === "auto" ? known : known.filter((item) => item.assetClass === choice);
  // El nombre también sin su aclaración: "Apple (CEDEAR)" responde a "Apple".
  const names = (item: CatalogAsset) =>
    [item.name, item.name.replace(/\s*\(.*\)$/, ""), ...(item.aliases ?? [])].map(normalizeQuery);
  const pick = (item: CatalogAsset) => ({ symbol: item.symbol, assetClass: item.assetClass });
  const typed = () => ({ symbol: raw.toUpperCase(), assetClass: choice === "auto" ? ("stock" as const) : choice });

  const exact =
    candidates.find((item) => normalizeQuery(item.symbol) === query) ??
    candidates.find((item) => names(item).includes(query));
  if (exact) return pick(exact);

  const isTicker = TICKER.test(raw);
  if (isTicker && raw.length <= 5) return typed();

  const partial = candidates.find((item) => names(item).some((name) => name.startsWith(query)));
  if (partial) return pick(partial);

  return isTicker ? typed() : null;
}
