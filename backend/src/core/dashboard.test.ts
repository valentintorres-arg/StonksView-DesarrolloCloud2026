import { describe, expect, it, vi } from "vitest";
import { getDashboard, type PriceRow, type PriceStore } from "./dashboard";
import type { HoldingRow, PortfolioStore } from "./portfolios";

const P = "11111111-1111-4111-8111-111111111111";
const T = "2026-11-23T12:00:00+00:00";

function lot(id: string, symbol: string, quantity: string, costBasis: string | null, sourceName = "Binance"): HoldingRow {
  return {
    id,
    portfolio_id: P,
    symbol,
    asset_class: "crypto",
    quantity,
    cost_basis: costBasis,
    fee: null,
    source_type: "exchange",
    source_name: sourceName,
    acquired_at: null,
    lockup_expiry: null,
    ratio: null,
    notes: null,
    created_at: T,
    updated_at: T,
  };
}

function price(symbol: string, value: string, fetchedAt: string, source = "coingecko", currency = "USD"): PriceRow {
  return { symbol, asset_class: "crypto", source, price: value, currency, fetched_at: fetchedAt };
}

function stores(holdings: HoldingRow[], prices: PriceRow[], baseCurrency = "USD") {
  const portfolios = {
    getPortfolio: vi.fn(async () => ({
      data: { id: P, name: "Principal", base_currency: baseCurrency, created_at: T },
      error: null,
    })),
    listHoldings: vi.fn(async () => ({ data: holdings, error: null })),
  } as unknown as PortfolioStore;
  const priceStore: PriceStore = { pricesFor: vi.fn(async () => ({ data: prices, error: null })) };
  return { portfolios, priceStore };
}

const noop = () => undefined;

describe("getDashboard", () => {
  it("calcula las métricas con el último precio cacheado de cada activo", async () => {
    const { portfolios, priceStore } = stores(
      [lot("a", "BTC", "1", "40000"), lot("b", "ETH", "2", "1000", "Ledger")],
      [
        price("BTC", "50000", "2026-11-23T10:00:00Z", "yahoo"),
        price("BTC", "51000", "2026-11-23T11:00:00Z", "coingecko"),
        price("ETH", "2000", "2026-11-23T09:00:00Z"),
      ],
    );

    const outcome = await getDashboard({ portfolioId: P }, portfolios, priceStore, noop);

    expect(outcome.status).toBe(200);
    if (outcome.status !== 200) return;
    expect(outcome.body.metrics.totalValue).toBe("55000");
    expect(outcome.body.metrics.unrealizedGain).toMatchObject({ value: "13000", costBasis: "42000" });
    expect(outcome.body.prices).toEqual([
      { symbol: "BTC", assetClass: "crypto", price: "51000", source: "coingecko", fetchedAt: "2026-11-23T11:00:00Z" },
      { symbol: "ETH", assetClass: "crypto", price: "2000", source: "coingecko", fetchedAt: "2026-11-23T09:00:00Z" },
    ]);
    expect(outcome.body.pricesAsOf).toBe("2026-11-23T09:00:00Z");
    expect(outcome.body.portfolio).toEqual({ id: P, name: "Principal", baseCurrency: "USD" });
  });

  it("suma los cobros al rendimiento total (tarea 5.14)", async () => {
    const { portfolios, priceStore } = stores([lot("a", "BTC", "1", "40000")], [price("BTC", "50000", "2026-11-23T10:00:00Z")]);
    const income = {
      listIncome: vi.fn(async () => ({
        data: [
          { id: "i", portfolio_id: P, symbol: "BTC", asset_class: "crypto", kind: "staking" as const, amount: "400", received_at: "2026-11-01", notes: null, created_at: T },
        ],
        error: null,
      })),
      createIncome: vi.fn(),
      deleteIncome: vi.fn(),
    };

    const outcome = await getDashboard({ portfolioId: P }, portfolios, priceStore, noop, undefined, income);

    expect(outcome).toMatchObject({
      status: 200,
      body: {
        income: { total: "400", count: 1 },
        totalReturn: { value: "10400", percent: "26.00" },
      },
    });
    // Sin store de cobros no se informa rendimiento total.
    const plain = await getDashboard({ portfolioId: P }, portfolios, priceStore, noop);
    expect(plain).toMatchObject({ status: 200, body: { income: null, totalReturn: null } });
    // Si fallan los cobros, el dashboard responde igual.
    income.listIncome.mockResolvedValueOnce({ data: null, error: { message: "relation does not exist" } } as never);
    const broken = await getDashboard({ portfolioId: P }, portfolios, priceStore, noop, undefined, income);
    expect(broken).toMatchObject({ status: 200, body: { income: null, totalReturn: null } });
  });

  it("no usa precios en otra moneda: esos lotes quedan sin precio", async () => {
    const { portfolios, priceStore } = stores(
      [lot("a", "BTC", "1", "40000"), lot("b", "GGAL", "10", "5")],
      [price("BTC", "50000", T), price("GGAL", "7000", T, "iol", "ARS")],
    );

    const outcome = await getDashboard({ portfolioId: P }, portfolios, priceStore, noop);

    if (outcome.status !== 200) throw new Error(`status ${outcome.status}`);
    expect(outcome.body.metrics.totalValue).toBe("50000");
    expect(outcome.body.metrics.unpricedHoldings).toEqual([{ id: "b", symbol: "GGAL", assetClass: "crypto" }]);
    expect(outcome.body.prices.map((p) => p.symbol)).toEqual(["BTC"]);
  });

  it("con un portfolio vacío no consulta precios", async () => {
    const { portfolios, priceStore } = stores([], []);
    const outcome = await getDashboard({ portfolioId: P }, portfolios, priceStore, noop);

    expect(outcome.status).toBe(200);
    expect(priceStore.pricesFor).not.toHaveBeenCalled();
    if (outcome.status === 200) expect(outcome.body.pricesAsOf).toBeNull();
  });

  it("acepta un umbral de concentración por query", async () => {
    const { portfolios, priceStore } = stores([lot("a", "BTC", "1", "1")], [price("BTC", "1", T)]);
    const outcome = await getDashboard({ portfolioId: P, concentrationThreshold: "80" }, portfolios, priceStore, noop);

    if (outcome.status !== 200) throw new Error(`status ${outcome.status}`);
    expect(outcome.body.metrics.concentration.thresholdPercent).toBe(80);
  });

  it.each([
    [{ portfolioId: "x" }],
    [{ portfolioId: P, concentrationThreshold: "0" }],
    [{ portfolioId: P, concentrationThreshold: "abc" }],
  ])("rechaza parámetros inválidos con 400 (%#)", async (input) => {
    const { portfolios, priceStore } = stores([], []);
    expect((await getDashboard(input, portfolios, priceStore, noop)).status).toBe(400);
  });

  it("devuelve 404 si el portfolio no existe o es de otro usuario", async () => {
    const { portfolios, priceStore } = stores([], []);
    (portfolios.getPortfolio as ReturnType<typeof vi.fn>).mockResolvedValue({ data: null, error: null });

    expect((await getDashboard({ portfolioId: P }, portfolios, priceStore, noop)).status).toBe(404);
    expect(portfolios.listHoldings).not.toHaveBeenCalled();
  });

  it("devuelve 500 sin detalle si falla la consulta de precios", async () => {
    const { portfolios } = stores([lot("a", "BTC", "1", "1")], []);
    const onError = vi.fn();
    const failing: PriceStore = { pricesFor: async () => { throw new Error("timeout"); } };

    expect((await getDashboard({ portfolioId: P }, portfolios, failing, onError)).status).toBe(500);
    expect(onError).toHaveBeenCalled();
  });

  it("valúa con los precios que trae el refresco, no solo con el cache", async () => {
    const { portfolios, priceStore } = stores([lot("a", "BTC", "2", "40000")], []);
    const refresh = vi.fn(async () => [price("BTC", "60000", "2026-11-26T12:00:00Z")]);

    const outcome = await getDashboard({ portfolioId: P }, portfolios, priceStore, noop, refresh);

    // Con base USD también se refresca el dólar MEP (tarea 5.13).
    expect(refresh).toHaveBeenCalledWith(
      [
        { symbol: "BTC", assetClass: "crypto" },
        { symbol: "USDARS", assetClass: "forex" },
      ],
      [],
    );
    expect(outcome.status).toBe(200);
    if (outcome.status !== 200) return;
    expect(outcome.body.metrics.unpricedHoldings).toEqual([]);
    expect(outcome.body.prices).toEqual([
      { symbol: "BTC", assetClass: "crypto", price: "60000", source: "coingecko", fetchedAt: "2026-11-26T12:00:00Z" },
    ]);
  });
});

describe("getDashboard con dólar MEP (tarea 5.13)", () => {
  const fxRow = (rate: string): PriceRow => ({
    symbol: "USDARS",
    asset_class: "forex",
    source: "dolarapi-mep",
    price: rate,
    currency: "ARS",
    fetched_at: "2026-11-23T11:00:00Z",
  });
  const cedear = (id: string, quantity: string): HoldingRow => ({ ...lot(id, "AAPL", quantity, "10"), asset_class: "cedear" });
  const cedearPrice = (value: string): PriceRow => ({
    symbol: "AAPL",
    asset_class: "cedear",
    source: "yahoo",
    price: value,
    currency: "ARS",
    fetched_at: "2026-11-23T11:00:00Z",
  });

  it("valúa un CEDEAR en pesos dentro de un portfolio en USD y muestra el total en ARS", async () => {
    const { portfolios, priceStore } = stores([cedear("a", "10")], [cedearPrice("15000"), fxRow("1500")]);
    const outcome = await getDashboard({ portfolioId: P }, portfolios, priceStore, noop);

    expect(outcome.status).toBe(200);
    if (outcome.status !== 200) return;
    expect(outcome.body.metrics.unpricedHoldings).toEqual([]);
    expect(outcome.body.metrics.totalValue).toBe("100"); // 10 × 15000 / 1500
    expect(outcome.body.prices[0]).toMatchObject({ price: "10", convertedFrom: { price: "15000", currency: "ARS" } });
    expect(outcome.body.fx).toMatchObject({ rate: "1500", source: "dolarapi-mep" });
    expect(outcome.body.alternate).toEqual({ currency: "ARS", totalValue: "150000" });
  });

  it("sin dólar MEP el CEDEAR sigue sin precio y no hay total alternativo", async () => {
    const { portfolios, priceStore } = stores([cedear("a", "10")], [cedearPrice("15000")]);
    const outcome = await getDashboard({ portfolioId: P }, portfolios, priceStore, noop);

    if (outcome.status !== 200) throw new Error("esperaba 200");
    expect(outcome.body.metrics.unpricedHoldings).toHaveLength(1);
    expect(outcome.body.alternate).toBeNull();
  });

  it("en un portfolio en ARS convierte los precios en USD", async () => {
    const { portfolios, priceStore } = stores([lot("a", "BTC", "1", "1")], [price("BTC", "60000", "2026-11-23T11:00:00Z"), fxRow("1500")], "ARS");
    const outcome = await getDashboard({ portfolioId: P }, portfolios, priceStore, noop);

    if (outcome.status !== 200) throw new Error("esperaba 200");
    expect(outcome.body.metrics.totalValue).toBe("90000000");
    expect(outcome.body.alternate).toEqual({ currency: "USD", totalValue: "60000" });
  });
});
