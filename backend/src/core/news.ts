// Noticias por símbolo (tarea 5.30, issue #111) para el detalle de cada
// activo. El proveedor (Yahoo Finance, sin clave) se inyecta; las respuestas
// se cachean unos minutos en memoria del contenedor de la Lambda para no
// pedirle lo mismo al proveedor en cada visita.

import { z } from "zod";
import { internalError, invalidRequest, type Outcome } from "./rpc";
import { ASSET_CLASSES } from "./sales";

export interface NewsItem {
  title: string;
  publisher: string;
  url: string;
  publishedAt: string | null;
}

export type NewsProvider = (query: string, count: number) => Promise<NewsItem[]>;

export interface NewsResult {
  symbol: string;
  assetClass: string;
  items: NewsItem[];
}

export const NEWS_TTL_MS = 15 * 60 * 1000;
const COUNT = 8;

const querySchema = z.object({
  symbol: z.string().trim().min(1, { message: "El símbolo es obligatorio" }).max(20).toUpperCase(),
  assetClass: z.enum(ASSET_CLASSES),
});

// Qué buscar en el proveedor: las cripto cotizan como BTC-USD; un CEDEAR es
// la acción de la empresa; forex y otros no tienen noticias por símbolo.
export function newsQuery(symbol: string, assetClass: string): string | null {
  if (assetClass === "crypto") return `${symbol}-USD`;
  if (assetClass === "stock" || assetClass === "etf" || assetClass === "cedear") return symbol;
  return null;
}

export interface NewsDeps {
  provider: NewsProvider;
  cache: Map<string, { at: number; items: NewsItem[] }>;
  now?: () => number;
  onError: (error: unknown) => void;
}

export async function getNews(query: unknown, deps: NewsDeps): Promise<Outcome<NewsResult>> {
  const parsed = querySchema.safeParse(query);
  if (!parsed.success) return invalidRequest("El pedido de noticias no es válido", parsed.error);
  const { symbol, assetClass } = parsed.data;
  const q = newsQuery(symbol, assetClass);
  if (!q) return { status: 200, body: { symbol, assetClass, items: [] } };

  const now = (deps.now ?? Date.now)();
  const cached = deps.cache.get(q);
  if (cached && now - cached.at < NEWS_TTL_MS) return { status: 200, body: { symbol, assetClass, items: cached.items } };

  try {
    const items = (await deps.provider(q, COUNT)).filter((i) => /^https?:\/\//.test(i.url) && i.title.trim());
    deps.cache.set(q, { at: now, items });
    return { status: 200, body: { symbol, assetClass, items } };
  } catch (error) {
    deps.onError(error);
    // Si el proveedor falla, lo último que haya, aunque esté vencido.
    if (cached) return { status: 200, body: { symbol, assetClass, items: cached.items } };
    return internalError("No se pudieron cargar las noticias");
  }
}
