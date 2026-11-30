import { describe, expect, it, vi } from "vitest";
import { yahooNewsProvider } from "../handlers/news-provider";
import { getNews, NEWS_TTL_MS, newsQuery, type NewsItem } from "./news";

const item = (title: string, url = "https://finance.yahoo.com/x"): NewsItem => ({ title, publisher: "WSJ", url, publishedAt: null });

function deps(items: NewsItem[] | Error) {
  const provider = vi.fn(async () => {
    if (items instanceof Error) throw items;
    return items;
  });
  let now = 1_000_000;
  return { provider, cache: new Map(), now: () => now, advance: (ms: number) => (now += ms), onError: vi.fn() };
}

describe("newsQuery", () => {
  it("arma la búsqueda según la clase", () => {
    expect(newsQuery("BTC", "crypto")).toBe("BTC-USD");
    expect(newsQuery("AAPL", "cedear")).toBe("AAPL");
    expect(newsQuery("SPY", "etf")).toBe("SPY");
    expect(newsQuery("USD", "forex")).toBeNull();
  });
});

describe("getNews", () => {
  it("devuelve las noticias y descarta links que no son http", async () => {
    const d = deps([item("Una"), item("Otra", "javascript:alert(1)")]);
    const out = await getNews({ symbol: "aapl", assetClass: "stock" }, d);
    expect(out).toMatchObject({ status: 200, body: { symbol: "AAPL", items: [{ title: "Una" }] } });
    expect(d.provider).toHaveBeenCalledWith("AAPL", 8);
  });

  it("usa el cache dentro del TTL y vuelve a pedir después", async () => {
    const d = deps([item("Una")]);
    await getNews({ symbol: "BTC", assetClass: "crypto" }, d);
    await getNews({ symbol: "BTC", assetClass: "crypto" }, d);
    expect(d.provider).toHaveBeenCalledTimes(1);
    d.advance(NEWS_TTL_MS + 1);
    await getNews({ symbol: "BTC", assetClass: "crypto" }, d);
    expect(d.provider).toHaveBeenCalledTimes(2);
  });

  it("si el proveedor falla usa lo cacheado; sin cache responde 500", async () => {
    const ok = deps([item("Vieja")]);
    await getNews({ symbol: "SPY", assetClass: "etf" }, ok);
    ok.advance(NEWS_TTL_MS + 1);
    ok.provider.mockRejectedValueOnce(new Error("timeout"));
    expect(await getNews({ symbol: "SPY", assetClass: "etf" }, ok)).toMatchObject({ status: 200, body: { items: [{ title: "Vieja" }] } });

    expect((await getNews({ symbol: "SPY", assetClass: "etf" }, deps(new Error("caído")))).status).toBe(500);
  });

  it("forex no tiene noticias y valida el pedido", async () => {
    const d = deps([item("x")]);
    expect(await getNews({ symbol: "USD", assetClass: "forex" }, d)).toMatchObject({ status: 200, body: { items: [] } });
    expect(d.provider).not.toHaveBeenCalled();
    expect((await getNews({ symbol: "", assetClass: "stock" }, d)).status).toBe(400);
  });
});

describe("yahooNewsProvider", () => {
  it("convierte la respuesta de Yahoo", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ news: [{ title: "T", publisher: "P", link: "https://a", providerPublishTime: 1796038140 }, { title: 1 }] })),
    );
    const items = await yahooNewsProvider(fetchMock as unknown as typeof fetch)("AAPL", 3);
    expect(items).toEqual([{ title: "T", publisher: "P", url: "https://a", publishedAt: new Date(1796038140 * 1000).toISOString() }]);
  });
});
