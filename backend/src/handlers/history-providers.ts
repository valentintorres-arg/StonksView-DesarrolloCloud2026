// Proveedores de historial de precio (tarea 5.12): CoinGecko para cripto y
// Yahoo Finance para acciones, ETF y CEDEAR, sin clave, igual que los de la
// cotización actual. Devuelven como mucho MAX_POINTS puntos para que el
// gráfico y el cache queden livianos.

import type { HistoryDays, HistoryPoint, HistoryProvider, HistorySeries } from "../core/price-history";

const TIMEOUT_MS = 4000;
const MAX_POINTS = 200;
const COINGECKO = "https://api.coingecko.com/api/v3";
const YAHOO_URL = "https://query1.finance.yahoo.com/v8/finance/chart/";

type Fetch = typeof fetch;

// CoinGecko pide el id de la moneda ("bitcoin"), no el símbolo: se busca y,
// si varias comparten el símbolo, se toma la de mejor ranking.
export function coinGeckoHistoryProvider(fetchImpl: Fetch = fetch): HistoryProvider {
  return {
    supports: (assetClass) => assetClass === "crypto",
    async history(symbol, _assetClass, days) {
      const search = await getJson<{ coins?: Array<{ id?: string; symbol?: string; market_cap_rank?: number | null }> }>(
        fetchImpl,
        `${COINGECKO}/search?query=${encodeURIComponent(symbol)}`,
      );
      const coin = (search.coins ?? [])
        .filter((c) => c.id && c.symbol?.toUpperCase() === symbol.toUpperCase())
        .sort((a, b) => (a.market_cap_rank ?? Infinity) - (b.market_cap_rank ?? Infinity))[0];
      if (!coin?.id) return null;

      const chart = await getJson<{ prices?: unknown[] }>(
        fetchImpl,
        `${COINGECKO}/coins/${encodeURIComponent(coin.id)}/market_chart?vs_currency=usd&days=${days}`,
      );
      const points = (chart.prices ?? []).flatMap((p): HistoryPoint[] =>
        Array.isArray(p) && isTime(p[0]) && isPrice(p[1]) ? [[p[0], String(p[1])]] : [],
      );
      return { currency: "USD", points: downsample(points) };
    },
  };
}

export function yahooHistoryProvider(fetchImpl: Fetch = fetch, now: () => Date = () => new Date()): HistoryProvider {
  return {
    supports: (assetClass) => assetClass === "stock" || assetClass === "etf" || assetClass === "cedear",
    async history(symbol, assetClass, days) {
      const ticker = assetClass === "cedear" ? `${symbol.toUpperCase()}.BA` : symbol.toUpperCase();
      const end = Math.floor(now().getTime() / 1000);
      const url = new URL(encodeURIComponent(ticker), YAHOO_URL);
      url.searchParams.set("period1", String(end - days * 86400));
      url.searchParams.set("period2", String(end));
      url.searchParams.set("interval", interval(days));

      const response = await fetchImpl(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "user-agent": "Mozilla/5.0 (compatible; StonksView)" },
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`Yahoo respondió ${response.status} para ${ticker}`);
      const body = (await response.json()) as {
        chart?: {
          result?: Array<{
            meta?: { currency?: unknown };
            timestamp?: unknown[];
            indicators?: { quote?: Array<{ close?: unknown[] }> };
          }>;
        };
      };
      const result = body.chart?.result?.[0];
      if (!result || typeof result.meta?.currency !== "string") return null;
      const closes = result.indicators?.quote?.[0]?.close ?? [];
      const points = (result.timestamp ?? []).flatMap((t, i): HistoryPoint[] =>
        isTime(t) && isPrice(closes[i]) ? [[t * 1000, String(closes[i])]] : [],
      );
      return { currency: result.meta.currency.toUpperCase(), points: downsample(points) } satisfies HistorySeries;
    },
  };
}

// Velas por hora para la semana, diarias para el mes y el año.
const interval = (days: HistoryDays) => (days === 7 ? "1h" : "1d");

async function getJson<T>(fetchImpl: Fetch, url: string): Promise<T> {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`CoinGecko respondió ${response.status}`);
  return (await response.json()) as T;
}

const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
const isPrice = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

// Se queda con MAX_POINTS puntos parejos, siempre incluyendo el último.
export function downsample(points: HistoryPoint[], max = MAX_POINTS): HistoryPoint[] {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]!);
}
