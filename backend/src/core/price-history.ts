// Historial de precio por activo (tarea 5.12, issue #93) para el gráfico de
// la pantalla de detalle. Se cachea en `price_history_cache` (compartida, de
// solo lectura para los usuarios; la escribe la service_role) con un TTL que
// depende del rango: el de 7 días cambia más seguido que el de un año. Si el
// proveedor falla, se devuelve lo cacheado aunque esté vencido.

import { z } from "zod";
import type { StoreResult } from "./portfolios";
import { ASSET_CLASSES } from "./sales";
import { internalError, invalidRequest, type Outcome } from "./rpc";

export const HISTORY_DAYS = [7, 30, 365] as const;
export type HistoryDays = (typeof HISTORY_DAYS)[number];

// Precio en un momento: [epoch ms, precio como string decimal].
export type HistoryPoint = [number, string];

export interface HistorySeries {
  currency: string;
  points: HistoryPoint[];
}

export interface HistoryRow {
  symbol: string;
  asset_class: string;
  days: number;
  points: HistorySeries;
  fetched_at: string;
}

export interface HistoryCache {
  get(symbol: string, assetClass: string, days: number): Promise<StoreResult<HistoryRow | null>>;
}

export interface HistoryWriter {
  put(row: Omit<HistoryRow, "fetched_at"> & { fetched_at: string }): Promise<void>;
}

export interface HistoryProvider {
  supports(assetClass: string): boolean;
  // null si el proveedor no conoce el activo.
  history(symbol: string, assetClass: string, days: HistoryDays): Promise<HistorySeries | null>;
}

export interface PriceHistory {
  symbol: string;
  assetClass: string;
  days: HistoryDays;
  currency: string | null;
  points: Array<{ t: string; price: string }>;
  fetchedAt: string | null;
  // Lo cacheado venció y no se pudo refrescar.
  stale: boolean;
}

export interface PriceHistoryDeps {
  cache: HistoryCache;
  writer: HistoryWriter | null;
  providers: HistoryProvider[];
  now?: () => Date;
  onError: (error: unknown) => void;
}

const TTL_MS: Record<HistoryDays, number> = {
  7: 60 * 60 * 1000,
  30: 6 * 60 * 60 * 1000,
  365: 24 * 60 * 60 * 1000,
};

const querySchema = z.object({
  symbol: z.string().trim().min(1, { message: "El símbolo es obligatorio" }).max(20).toUpperCase(),
  assetClass: z.enum(ASSET_CLASSES),
  days: z.coerce
    .number()
    .refine((d): d is HistoryDays => (HISTORY_DAYS as readonly number[]).includes(d), {
      message: "days debe ser 7, 30 o 365",
    })
    .default(30),
});

export async function getPriceHistory(query: unknown, deps: PriceHistoryDeps): Promise<Outcome<PriceHistory>> {
  const parsed = querySchema.safeParse(query);
  if (!parsed.success) return invalidRequest("El pedido de historial no es válido", parsed.error);
  const { symbol, assetClass } = parsed.data;
  const days = parsed.data.days as HistoryDays;
  const now = (deps.now ?? (() => new Date()))();

  try {
    const cached = await deps.cache.get(symbol, assetClass, days);
    if (cached.error) deps.onError(cached.error);
    const row = cached.error ? null : cached.data;
    if (row && now.getTime() - Date.parse(row.fetched_at) < TTL_MS[days]) {
      return { status: 200, body: toHistory(symbol, assetClass, days, row.points, row.fetched_at, false) };
    }

    const provider = deps.providers.find((p) => p.supports(assetClass));
    let fresh: HistorySeries | null = null;
    if (provider) {
      try {
        fresh = await provider.history(symbol, assetClass, days);
      } catch (error) {
        deps.onError(error);
      }
    }

    if (fresh && fresh.points.length > 0) {
      const fetchedAt = now.toISOString();
      try {
        await deps.writer?.put({ symbol, asset_class: assetClass, days, points: fresh, fetched_at: fetchedAt });
      } catch (error) {
        // Sin cache igual se muestra el gráfico.
        deps.onError(error);
      }
      return { status: 200, body: toHistory(symbol, assetClass, days, fresh, fetchedAt, false) };
    }

    if (row) return { status: 200, body: toHistory(symbol, assetClass, days, row.points, row.fetched_at, true) };
    return {
      status: 200,
      body: { symbol, assetClass, days, currency: null, points: [], fetchedAt: null, stale: false },
    };
  } catch (error) {
    deps.onError(error);
    return internalError("No se pudo leer el historial de precios");
  }
}

function toHistory(
  symbol: string,
  assetClass: string,
  days: HistoryDays,
  series: HistorySeries,
  fetchedAt: string,
  stale: boolean,
): PriceHistory {
  return {
    symbol,
    assetClass,
    days,
    currency: series.currency,
    points: series.points.map(([t, price]) => ({ t: new Date(t).toISOString(), price })),
    fetchedAt,
    stale,
  };
}
