import { describe, expect, it, vi } from "vitest";
import type { PriceRow, PriceStore } from "./dashboard";
import { DEFAULT_MARKET_ASSETS, getMarket, MAX_EXTRA_ASSETS, MAX_REFRESH_PER_REQUEST, REFRESH_RETRY_MS } from "./market";
import type { HoldingRow, PortfolioRow, PortfolioStore } from "./portfolios";

function fakeStores(portfolios: PortfolioRow[], holdingsByPortfolio: Record<string, HoldingRow[]>, prices: PriceRow[]) {
  const store: PortfolioStore = {
    listPortfolios: async () => ({ data: portfolios, error: null }),
    getPortfolio: async () => ({ data: null, error: null }),
    createPortfolio: async () => ({ data: null as never, error: null }),
    listHoldings: async (id) => ({ data: holdingsByPortfolio[id] ?? [], error: null }),
    createHolding: async () => ({ data: null as never, error: null }),
    updateHolding: async () => ({ data: null, error: null }),
    deleteHolding: async () => ({ data: false, error: null }),
    renamePortfolio: async () => ({ data: null, error: null }),
    deletePortfolio: async () => ({ data: null, error: null }),
  };

  const priceStore: PriceStore = {
    pricesFor: async (symbols) => ({
      data: prices.filter((p) => symbols.includes(p.symbol.toUpperCase())),
      error: null,
    }),
  };

  return { store, priceStore };
}

const NOW = new Date("2026-11-28T18:00:00.000Z");

describe("getMarket", () => {
  it("combina la lista base con las tenencias del usuario sin duplicar", async () => {
    const { store, priceStore } = fakeStores(
      [{ id: "p1", name: "Principal", base_currency: "USD", created_at: NOW.toISOString() }],
      {
        p1: [
          {
            id: "h1",
            portfolio_id: "p1",
            symbol: "BTC",
            asset_class: "crypto",
            quantity: "1",
            cost_basis: "50000",
            fee: null,
            source_type: "exchange",
            source_name: "Binance",
            acquired_at: null,
            lockup_expiry: null,
            ratio: null,
            notes: null,
            created_at: NOW.toISOString(),
            updated_at: NOW.toISOString(),
          },
          {
            id: "h2",
            portfolio_id: "p1",
            symbol: "TSLA",
            asset_class: "stock",
            quantity: "2",
            cost_basis: "200",
            fee: null,
            source_type: "broker",
            source_name: "IBKR",
            acquired_at: null,
            lockup_expiry: null,
            ratio: null,
            notes: null,
            created_at: NOW.toISOString(),
            updated_at: NOW.toISOString(),
          },
        ],
      },
      [
        {
          symbol: "BTC",
          asset_class: "crypto",
          source: "coingecko",
          price: "95000",
          currency: "USD",
          change_percent_24h: "2.5",
          fetched_at: "2026-11-28T17:58:00.000Z",
        },
        {
          symbol: "TSLA",
          asset_class: "stock",
          source: "yahoo",
          price: "340.5",
          currency: "USD",
          change_percent_24h: "-1.2",
          fetched_at: "2026-11-28T17:59:00.000Z",
        },
      ],
    );

    const outcome = await getMarket({}, store, priceStore, vi.fn(), undefined, () => NOW);
    expect(outcome.status).toBe(200);
    if (outcome.status !== 200) return;

    // Lista base + TSLA (BTC ya estaba en la base, no se duplica)
    expect(outcome.body.items).toHaveLength(DEFAULT_MARKET_ASSETS.length + 1);

    const btc = outcome.body.items.find((i) => i.symbol === "BTC");
    expect(btc).toMatchObject({
      price: "95000",
      currency: "USD",
      changePercent24h: "2.5",
      inPortfolio: true,
      stale: false,
    });

    const tsla = outcome.body.items.find((i) => i.symbol === "TSLA");
    expect(tsla).toMatchObject({
      price: "340.5",
      changePercent24h: "-1.2",
      inPortfolio: true,
      stale: false,
    });

    const eth = outcome.body.items.find((i) => i.symbol === "ETH");
    expect(eth?.inPortfolio).toBe(false);
  });

  it("marca stale=true si el proveedor falló y se muestra un precio viejo del cache", async () => {
    const { store, priceStore } = fakeStores([], {}, [
      {
        symbol: "BTC",
        asset_class: "crypto",
        source: "coingecko",
        price: "90000",
        currency: "USD",
        change_percent_24h: "0.8",
        fetched_at: "2026-11-28T17:40:00.000Z", // 20 minutos atrás
      },
    ]);

    const outcome = await getMarket({}, store, priceStore, vi.fn(), async (_a, cached) => cached, () => NOW);
    expect(outcome.status).toBe(200);
    if (outcome.status !== 200) return;

    const btc = outcome.body.items.find((i) => i.symbol === "BTC");
    expect(btc).toMatchObject({
      price: "90000",
      fetchedAt: "2026-11-28T17:40:00.000Z",
      stale: true,
    });
  });

  it("incluye primero un símbolo buscado a demanda y valida assetClass", async () => {
    const { store, priceStore } = fakeStores([], {}, [
      {
        symbol: "AMD",
        asset_class: "stock",
        source: "yahoo",
        price: "145.2",
        currency: "USD",
        change_percent_24h: "3.1",
        fetched_at: "2026-11-28T17:59:00.000Z",
      },
    ]);

    const bad = await getMarket({ symbol: "AMD" }, store, priceStore, vi.fn(), undefined, () => NOW);
    expect(bad.status).toBe(400);

    const ok = await getMarket({ symbol: "amd", assetClass: "stock" }, store, priceStore, vi.fn(), undefined, () => NOW);
    expect(ok.status).toBe(200);
    if (ok.status !== 200) return;

    expect(ok.body.items[0]).toMatchObject({
      symbol: "AMD",
      assetClass: "stock",
      price: "145.2",
      changePercent24h: "3.1",
    });
  });

  it("incluye activos extra enviados por query (favoritos)", async () => {
    const { store, priceStore } = fakeStores([], {}, [
      {
        symbol: "PLTR",
        asset_class: "stock",
        source: "yahoo",
        price: "65.4",
        currency: "USD",
        change_percent_24h: "4.2",
        fetched_at: "2026-11-28T17:59:00.000Z",
      },
    ]);

    const outcome = await getMarket({ extra: "stock:pltr,invalid:foo" }, store, priceStore, vi.fn(), undefined, () => NOW);
    expect(outcome.status).toBe(200);
    if (outcome.status !== 200) return;

    const pltr = outcome.body.items.find((i) => i.symbol === "PLTR" && i.assetClass === "stock");
    expect(pltr).toMatchObject({ price: "65.4", changePercent24h: "4.2" });
  });

  async function items(input: Parameters<typeof getMarket>[0], prices: PriceRow[] = []) {
    const { store, priceStore } = fakeStores([], {}, prices);
    const outcome = await getMarket(input, store, priceStore, vi.fn(), undefined, () => NOW);
    if (outcome.status !== 200) throw new Error(`status ${outcome.status}`);
    return outcome.body.items;
  }

  const extras = (count: number) => Array.from({ length: count }, (_, i) => `stock:X${i}`);

  it(`corta los activos extra en ${MAX_EXTRA_ASSETS}`, async () => {
    const result = await items({ extra: extras(MAX_EXTRA_ASSETS + 5).join(",") });
    expect(result).toHaveLength(DEFAULT_MARKET_ASSETS.length + MAX_EXTRA_ASSETS);
  });

  it("los extra repetidos no se duplican ni gastan cupo", async () => {
    const list = extras(MAX_EXTRA_ASSETS);
    const result = await items({ extra: ["stock:X0", "STOCK:x0", ...list].join(",") });
    expect(result).toHaveLength(DEFAULT_MARKET_ASSETS.length + MAX_EXTRA_ASSETS);
  });

  it("rechaza un símbolo con assetClass vacío", async () => {
    const { store, priceStore } = fakeStores([], {}, []);
    const outcome = await getMarket({ symbol: "AMD", assetClass: "" }, store, priceStore, vi.fn(), undefined, () => NOW);
    expect(outcome.status).toBe(400);
  });

  it("no marca como vencida una carga manual vieja", async () => {
    const result = await items({}, [
      {
        symbol: "BTC",
        asset_class: "crypto",
        source: "manual",
        price: "1",
        currency: "USD",
        change_percent_24h: null,
        fetched_at: "2026-11-01T00:00:00.000Z",
      },
    ]);
    expect(result.find((i) => i.symbol === "BTC")).toMatchObject({ price: "1", stale: false });
  });

  it("limita cuántos activos pide afuera por request, con lo buscado primero", async () => {
    const { store, priceStore } = fakeStores([], {}, []);
    const refresh = vi.fn(async (_assets: { symbol: string }[], cached: PriceRow[]) => cached);

    await getMarket(
      { symbol: "AMD", assetClass: "stock", extra: extras(MAX_EXTRA_ASSETS).join(",") },
      store,
      priceStore,
      vi.fn(),
      refresh,
      () => NOW,
      new Map(),
    );

    const requested = refresh.mock.calls[0]![0];
    expect(requested).toHaveLength(MAX_REFRESH_PER_REQUEST);
    expect(requested[0]).toMatchObject({ symbol: "AMD" });
    expect(requested[1]).toMatchObject({ symbol: "X0" });
  });

  it("no vuelve a pedir enseguida lo que no se pudo obtener", async () => {
    const { store, priceStore } = fakeStores([], {}, []);
    const refresh = vi.fn(async (_assets: unknown[], cached: PriceRow[]) => cached);
    const misses = new Map<string, number>();
    const at = (ms: number) => () => new Date(NOW.getTime() + ms);
    const call = (ms: number) => getMarket({}, store, priceStore, vi.fn(), refresh, at(ms), misses);

    await call(0);
    await call(1_000);
    expect(refresh).toHaveBeenCalledTimes(1);

    await call(REFRESH_RETRY_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
