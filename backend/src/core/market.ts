// Vista de mercado (tarea 4.8, issue #75).
//
// Devuelve cotizaciones de una lista base de activos más las tenencias del
// usuario (y opcionalmente un símbolo buscado a demanda), reutilizando
// price_cache y refreshStalePrices. Si un proveedor falla, devuelve el último
// precio en cache marcado como `stale: true` sin romper la pantalla.

import { z } from "zod";
import type { PriceRow, PriceStore } from "./dashboard";
import type { PortfolioStore } from "./portfolios";
import { PRICE_TTL_MS, type Asset } from "./prices";
import { internalError, invalidRequest, mapRpcError, type Outcome } from "./rpc";

export const DEFAULT_MARKET_ASSETS: readonly Asset[] = [
  { symbol: "BTC", assetClass: "crypto" },
  { symbol: "ETH", assetClass: "crypto" },
  { symbol: "SOL", assetClass: "crypto" },
  { symbol: "AAPL", assetClass: "stock" },
  { symbol: "AAPL", assetClass: "cedear" },
  { symbol: "MSFT", assetClass: "stock" },
  { symbol: "MSFT", assetClass: "cedear" },
  { symbol: "NVDA", assetClass: "stock" },
  { symbol: "NVDA", assetClass: "cedear" },
  { symbol: "SPY", assetClass: "etf" },
  { symbol: "SPY", assetClass: "cedear" },
  { symbol: "MELI", assetClass: "stock" },
  { symbol: "MELI", assetClass: "cedear" },
  { symbol: "KO", assetClass: "stock" },
  { symbol: "KO", assetClass: "cedear" },
];

// Tope de activos extra (favoritos) por pedido. El frontend usa el mismo.
export const MAX_EXTRA_ASSETS = 20;
// Topes para no gastar el límite de CoinGecko/Yahoo, que comparten todos los
// usuarios: cuántos activos se piden afuera por request, y cuánto se espera
// antes de volver a pedir uno que no se pudo obtener.
export const MAX_REFRESH_PER_REQUEST = 30;
export const REFRESH_RETRY_MS = 60_000;

// Por contenedor de Lambda: activo → cuándo falló su último refresco.
const recentMisses = new Map<string, number>();

export interface MarketQuote {
  symbol: string;
  assetClass: string;
  price: string | null;
  currency: string | null;
  changePercent24h: string | null;
  source: string | null;
  fetchedAt: string | null;
  inPortfolio: boolean;
  stale: boolean;
}

export interface MarketResult {
  items: MarketQuote[];
  updatedAt: string;
}

const querySchema = z.object({
  symbol: z
    .string()
    .trim()
    .min(1, "El símbolo no puede estar vacío")
    .max(20, "El símbolo es demasiado largo")
    .optional(),
  assetClass: z.enum(["crypto", "stock", "etf", "cedear"]).optional(),
});

const CLASS_ORDER: Record<string, number> = {
  crypto: 0,
  stock: 1,
  etf: 2,
  cedear: 3,
  forex: 4,
  other: 5,
};

const MESSAGES = { notFound: "No encontrado", internal: "No se pudieron obtener las cotizaciones de mercado" };

export async function getMarket(
  input: { symbol?: unknown; assetClass?: unknown; extra?: unknown },
  store: PortfolioStore,
  prices: PriceStore,
  onError: (error: unknown) => void,
  refresh?: (assets: Asset[], cached: PriceRow[]) => Promise<PriceRow[]>,
  now: () => Date = () => new Date(),
  misses: Map<string, number> = recentMisses,
): Promise<Outcome<MarketResult>> {
  const normalizedInput = {
    symbol: typeof input.symbol === "string" && input.symbol.trim() !== "" ? input.symbol : undefined,
    assetClass: typeof input.assetClass === "string" && input.assetClass.trim() !== "" ? input.assetClass : undefined,
  };
  const parsed = querySchema.safeParse(normalizedInput);
  if (!parsed.success) return invalidRequest("Los parámetros de búsqueda no son válidos", parsed.error);

  if (parsed.data.symbol && !parsed.data.assetClass) {
    return {
      status: 400,
      body: {
        error: "invalid_request",
        message: "Los parámetros de búsqueda no son válidos",
        issues: ["assetClass: Debés indicar la clase de activo al buscar un símbolo"],
      },
    };
  }

  try {
    const portfoliosRes = await store.listPortfolios();
    if (portfoliosRes.error) return mapRpcError(portfoliosRes.error, MESSAGES, onError);

    const holdingResults = await Promise.all(
      portfoliosRes.data.map((p) => store.listHoldings(p.id, false)),
    );
    const portfolioKeys = new Set<string>();
    const assetsMap = new Map<string, Asset>();

    for (const asset of DEFAULT_MARKET_ASSETS) {
      assetsMap.set(assetKey(asset), asset);
    }

    for (const res of holdingResults) {
      if (res.error) return mapRpcError(res.error, MESSAGES, onError);
      for (const h of res.data) {
        const asset = { symbol: h.symbol.trim().toUpperCase(), assetClass: h.asset_class };
        const key = assetKey(asset);
        portfolioKeys.add(key);
        if (!assetsMap.has(key)) assetsMap.set(key, asset);
      }
    }

    const extraAssets = parseExtraAssets(input.extra);
    for (const extraAsset of extraAssets) {
      const key = assetKey(extraAsset);
      if (!assetsMap.has(key)) assetsMap.set(key, extraAsset);
    }

    let searchedKey: string | null = null;
    if (parsed.data.symbol && parsed.data.assetClass) {
      const searched: Asset = {
        symbol: parsed.data.symbol.toUpperCase(),
        assetClass: parsed.data.assetClass,
      };
      searchedKey = assetKey(searched);
      if (!assetsMap.has(searchedKey)) assetsMap.set(searchedKey, searched);
    }

    const assets = [...assetsMap.values()];
    const symbols = [...new Set(assets.map((a) => a.symbol))];
    const cached = symbols.length ? await prices.pricesFor(symbols) : { data: [], error: null };
    if (cached.error) return mapRpcError(cached.error, MESSAGES, onError);

    const referenceNow = now();
    let rows = cached.data;
    if (refresh) {
      // Prioridad: lo buscado, favoritos, cartera y por último la lista base.
      const priority = [
        ...(searchedKey ? [searchedKey] : []),
        ...extraAssets.map(assetKey),
        ...portfolioKeys,
        ...assetsMap.keys(),
      ];
      const before = latestByAsset(cached.data);
      const pending = [...new Set(priority)]
        .filter((key) => !isFresh(before.get(key), referenceNow))
        .filter((key) => referenceNow.getTime() - (misses.get(key) ?? -Infinity) >= REFRESH_RETRY_MS)
        .slice(0, MAX_REFRESH_PER_REQUEST);

      if (pending.length) {
        rows = await refresh(
          pending.map((key) => assetsMap.get(key)!),
          cached.data,
        );
        const after = latestByAsset(rows);
        for (const key of pending) {
          if (isFresh(after.get(key), referenceNow)) misses.delete(key);
          else misses.set(key, referenceNow.getTime());
        }
      }
    }
    const latest = latestByAsset(rows);

    const items: MarketQuote[] = assets.map((asset) => {
      const key = assetKey(asset);
      const row = latest.get(key);
      // Vencido según su antigüedad. Una carga manual no "vence": es el
      // respaldo para lo que ningún proveedor cubre.
      const stale = row !== undefined && row.source !== "manual" && !isFresh(row, referenceNow);

      return {
        symbol: asset.symbol,
        assetClass: asset.assetClass,
        price: row ? row.price : null,
        currency: row ? row.currency : null,
        changePercent24h: row?.change_percent_24h ?? null,
        source: row ? row.source : null,
        fetchedAt: row ? row.fetched_at : null,
        inPortfolio: portfolioKeys.has(key),
        stale,
      };
    });

    items.sort((a, b) => {
      if (searchedKey) {
        const aSearched = assetKey(a) === searchedKey ? 0 : 1;
        const bSearched = assetKey(b) === searchedKey ? 0 : 1;
        if (aSearched !== bSearched) return aSearched - bSearched;
      }
      const classDiff = (CLASS_ORDER[a.assetClass] ?? 99) - (CLASS_ORDER[b.assetClass] ?? 99);
      return classDiff !== 0 ? classDiff : a.symbol.localeCompare(b.symbol);
    });

    return {
      status: 200,
      body: {
        items,
        updatedAt: referenceNow.toISOString(),
      },
    };
  } catch (error) {
    onError(error);
    return internalError(MESSAGES.internal);
  }
}

function isFresh(row: PriceRow | undefined, now: Date): boolean {
  return row !== undefined && now.getTime() - Date.parse(row.fetched_at) < PRICE_TTL_MS;
}

function assetKey(asset: Asset): string {
  return `${asset.assetClass}:${asset.symbol.toUpperCase()}`;
}

function latestByAsset(rows: PriceRow[]): Map<string, PriceRow> {
  const latest = new Map<string, PriceRow>();
  for (const row of rows) {
    const key = assetKey({ symbol: row.symbol, assetClass: row.asset_class });
    const current = latest.get(key);
    if (!current || Date.parse(row.fetched_at) > Date.parse(current.fetched_at)) {
      latest.set(key, row);
    }
  }
  return latest;
}

const VALID_EXTRA_CLASSES = new Set(["crypto", "stock", "etf", "cedear"]);

function parseExtraAssets(raw: unknown): Asset[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  const result = new Map<string, Asset>();
  for (const entry of raw.split(",")) {
    // Los repetidos no gastan cupo.
    if (result.size >= MAX_EXTRA_ASSETS) break;
    const [rawClass, rawSymbol] = entry.trim().split(":");
    const assetClass = rawClass?.trim().toLowerCase();
    const symbol = rawSymbol?.trim().toUpperCase();
    if (!assetClass || !symbol || !VALID_EXTRA_CLASSES.has(assetClass) || symbol.length > 20) continue;
    result.set(assetKey({ symbol, assetClass }), { symbol, assetClass });
  }
  return [...result.values()];
}
