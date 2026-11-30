import { describe, expect, it, vi } from "vitest";
import type { PriceStore } from "./dashboard";
import { AUTOMATIC_LABEL, takeDailySnapshots, type DailySnapshotStore } from "./daily-snapshots";
import type { HoldingRow, PortfolioRow, PortfolioStore } from "./portfolios";
import type { SnapshotRow } from "./snapshots";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const NOW = new Date("2026-11-30T02:55:00Z"); // 23:55 del 29/11 en Argentina

const portfolio = (id: string): PortfolioRow => ({ id, name: id, base_currency: "USD", created_at: "2026-01-01T00:00:00Z" });
const lot = (portfolioId: string): HoldingRow => ({
  id: `${portfolioId}-lot`,
  portfolio_id: portfolioId,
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
});

function setup(opts: { taken?: string[]; holdings?: Record<string, HoldingRow[]>; failOn?: string } = {}) {
  const ids = [A, B, C];
  const holdings = opts.holdings ?? { [A]: [lot(A)], [B]: [lot(B)], [C]: [] };
  const portfolios = {
    listPortfolios: vi.fn(async () => ({ data: ids.map(portfolio), error: null })),
    getPortfolio: vi.fn(async (id: string) => ({ data: portfolio(id), error: null })),
    listHoldings: vi.fn(async (id: string) => {
      if (id === opts.failOn) return { data: null, error: { code: "XX", message: "falla" } };
      return { data: holdings[id] ?? [], error: null };
    }),
  } as unknown as PortfolioStore;
  const prices: PriceStore = {
    pricesFor: vi.fn(async () => ({
      data: [{ symbol: "BTC", asset_class: "crypto", source: "t", price: "60000", currency: "USD", fetched_at: NOW.toISOString() }],
      error: null,
    })),
  };
  const saved: SnapshotRow[] = [];
  const snapshots: DailySnapshotStore = {
    createSnapshot: vi.fn(async (input) => {
      const row = { ...input, id: `s${saved.length}`, created_at: NOW.toISOString() };
      saved.push(row);
      return { data: row, error: null };
    }),
    listSnapshots: vi.fn(async () => ({ data: [], error: null })),
    hasLabelSince: vi.fn(async (id: string) => ({ data: (opts.taken ?? []).includes(id), error: null })),
  };
  const onError = vi.fn();
  return { deps: { portfolios, prices, snapshots, now: () => NOW, onError }, saved, snapshots, onError };
}

describe("takeDailySnapshots", () => {
  it("guarda una foto automática por portfolio con tenencias y saltea los vacíos", async () => {
    const s = setup();
    const summary = await takeDailySnapshots(s.deps);

    expect(summary).toEqual({ portfolios: 3, created: 2, alreadyTaken: 0, empty: 1, failed: 0 });
    expect(s.saved.map((r) => [r.portfolio_id, r.label, r.total_value])).toEqual([
      [A, AUTOMATIC_LABEL, "60000"],
      [B, AUTOMATIC_LABEL, "60000"],
    ]);
  });

  it("no repite la foto si ya se tomó hoy (día de Argentina)", async () => {
    const s = setup({ taken: [A] });
    const summary = await takeDailySnapshots(s.deps);

    expect(summary).toMatchObject({ created: 1, alreadyTaken: 1 });
    // Medianoche del 29/11 en Argentina = 03:00 UTC.
    expect(s.snapshots.hasLabelSince).toHaveBeenCalledWith(A, AUTOMATIC_LABEL, "2026-11-29T03:00:00.000Z");
  });

  it("si un portfolio falla, sigue con los demás", async () => {
    const s = setup({ failOn: A });
    const summary = await takeDailySnapshots(s.deps);

    expect(summary).toMatchObject({ created: 1, failed: 1, empty: 1 });
    expect(s.onError).toHaveBeenCalled();
  });
});
