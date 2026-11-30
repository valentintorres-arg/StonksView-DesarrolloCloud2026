// Noticias de Yahoo Finance (tarea 5.30): el endpoint de búsqueda devuelve
// las últimas notas de un ticker, público y sin clave.

import type { NewsItem, NewsProvider } from "../core/news";

const YAHOO_SEARCH = "https://query1.finance.yahoo.com/v1/finance/search";
const TIMEOUT_MS = 4000;

export function yahooNewsProvider(fetchImpl: typeof fetch = fetch): NewsProvider {
  return async (query, count) => {
    const url = new URL(YAHOO_SEARCH);
    url.searchParams.set("q", query);
    url.searchParams.set("quotesCount", "0");
    url.searchParams.set("newsCount", String(count));
    const response = await fetchImpl(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": "Mozilla/5.0 (compatible; StonksView)" },
    });
    if (!response.ok) throw new Error(`Yahoo noticias respondió ${response.status}`);
    const body = (await response.json()) as {
      news?: Array<{ title?: unknown; publisher?: unknown; link?: unknown; providerPublishTime?: unknown }>;
    };
    return (body.news ?? []).flatMap((n): NewsItem[] =>
      typeof n.title === "string" && typeof n.link === "string"
        ? [
            {
              title: n.title,
              publisher: typeof n.publisher === "string" ? n.publisher : "",
              url: n.link,
              publishedAt: typeof n.providerPublishTime === "number" ? new Date(n.providerPublishTime * 1000).toISOString() : null,
            },
          ]
        : [],
    );
  };
}
