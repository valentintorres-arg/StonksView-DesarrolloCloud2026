import { describe, expect, it } from "vitest";
import type { PriceStore } from "./dashboard";
import type { HoldingRow, PortfolioStore } from "./portfolios";
import { createSnapshot, listSnapshots, type NewSnapshot, type SnapshotRow, type SnapshotStore } from "./snapshots";

const PORTFOLIO_ID = "11111111-1111-4111-8111-111111111111";
const noop = () => {};

function holding(over: Partial<HoldingRow>): HoldingRow {
  return {
    id: crypto.randomUUID(),
    portfolio_id: PORTFOLIO_ID,
    symbol: "BTC",
    asset_class: "crypto",
    quantity: "1",
    cost_basis: "40000",
    fee: null,
    source_type: "wallet",
    source_name: "Ledger",
    acquired_at: null,
    lockup_expiry: null,
    ratio: null,
    notes: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...over,
  } as HoldingRow;
}

function setup(holdings: HoldingRow[], exists = true) {
  const portfolios = {
    async getPortfolio(id: string) {
      return {
        data: exists && id === PORTFOLIO_ID ? { id, name: "Test", base_currency: "USD", created_at: "2026-01-01T00:00:00Z" } : null,
        error: null,
      };
    },
    async listHoldings() {
      return { data: holdings, error: null };
    },
  } as unknown as PortfolioStore;
  const prices: PriceStore = {
    async pricesFor() {
      return {
        data: [
          { symbol: "BTC", asset_class: "crypto", source: "test", price: "50000", currency: "USD", fetched_at: "2026-11-29T12:00:00Z" },
          { symbol: "ETH", asset_class: "crypto", source: "test", price: "3000", currency: "USD", fetched_at: "2026-11-29T12:00:00Z" },
        ],
        error: null,
      };
    },
  };
  const saved: SnapshotRow[] = [];
  const snapshots: SnapshotStore = {
    async createSnapshot(input: NewSnapshot) {
      const row = { ...input, id: crypto.randomUUID(), created_at: `2026-11-${10 + saved.length}T12:00:00Z` };
      saved.push(row);
      return { data: row, error: null };
    },
    async listSnapshots(portfolioId) {
      return { data: saved.filter((s) => s.portfolio_id === portfolioId), error: null };
    },
  };
  return { portfolios, prices, snapshots, saved };
}

describe("createSnapshot", () => {
  it("guarda el valor, el costo y la composición que calcula el dashboard", async () => {
    const s = setup([holding({}), holding({ symbol: "ETH", quantity: "2", cost_basis: "2000" })]);
    const outcome = await createSnapshot(PORTFOLIO_ID, { label: " Cierre de mes " }, s.portfolios, s.snapshots, s.prices, noop);

    expect(outcome.status).toBe(201);
    expect(s.saved).toHaveLength(1);
    const row = s.saved[0]!;
    expect(row.label).toBe("Cierre de mes");
    expect(row.total_value).toBe("56000");
    expect(row.total_cost_basis).toBe("44000");
    expect(row.by_asset_class).toEqual([{ assetClass: "crypto", value: "56000" }]);
    expect(row.holdings.map((h) => h.symbol).sort()).toEqual(["BTC", "ETH"]);
  });

  it("acepta el cuerpo vacío y deja la etiqueta en null", async () => {
    const s = setup([holding({})]);
    const outcome = await createSnapshot(PORTFOLIO_ID, undefined, s.portfolios, s.snapshots, s.prices, noop);
    expect(outcome.status).toBe(201);
    expect(s.saved[0]!.label).toBeNull();
  });

  it("rechaza campos desconocidos sin guardar nada", async () => {
    const s = setup([holding({})]);
    const outcome = await createSnapshot(PORTFOLIO_ID, { totalValue: "1" }, s.portfolios, s.snapshots, s.prices, noop);
    expect(outcome.status).toBe(400);
    expect(s.saved).toHaveLength(0);
  });

  it("devuelve 404 si el portfolio no existe", async () => {
    const s = setup([], false);
    const outcome = await createSnapshot(PORTFOLIO_ID, {}, s.portfolios, s.snapshots, s.prices, noop);
    expect(outcome.status).toBe(404);
    expect(s.saved).toHaveLength(0);
  });
});

describe("listSnapshots", () => {
  it("devuelve las fotos en camelCase, de la más vieja a la más nueva", async () => {
    const s = setup([holding({})]);
    await createSnapshot(PORTFOLIO_ID, {}, s.portfolios, s.snapshots, s.prices, noop);
    await createSnapshot(PORTFOLIO_ID, {}, s.portfolios, s.snapshots, s.prices, noop);
    const outcome = await listSnapshots(PORTFOLIO_ID, s.portfolios, s.snapshots, noop);

    expect(outcome.status).toBe(200);
    if (outcome.status !== 200) return;
    expect(outcome.body).toHaveLength(2);
    expect(outcome.body[0]).toMatchObject({ portfolioId: PORTFOLIO_ID, totalValue: "50000", totalCostBasis: "40000" });
  });

  it("valida el id y el portfolio", async () => {
    const s = setup([]);
    expect((await listSnapshots("no-uuid", s.portfolios, s.snapshots, noop)).status).toBe(400);
    expect((await listSnapshots(PORTFOLIO_ID, setup([], false).portfolios, s.snapshots, noop)).status).toBe(404);
  });
});
