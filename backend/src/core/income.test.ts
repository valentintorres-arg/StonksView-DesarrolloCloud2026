import { describe, expect, it, vi } from "vitest";
import { createIncome, deleteIncome, type IncomeRow, type IncomeStore, listIncome, summarizeIncome, totalReturn } from "./income";
import type { PortfolioStore } from "./portfolios";

const P = "11111111-1111-4111-8111-111111111111";
const I = "22222222-2222-4222-8222-222222222222";
const T = "2026-11-26T12:00:00Z";
const NOW = new Date("2026-11-30T12:00:00Z");

const row = (kind: IncomeRow["kind"], amount: string): IncomeRow => ({
  id: I,
  portfolio_id: P,
  symbol: "KO",
  asset_class: "stock",
  kind,
  amount,
  received_at: "2026-11-01",
  notes: null,
  created_at: T,
});

function stores(rows: IncomeRow[] = []) {
  const portfolios = {
    getPortfolio: vi.fn(async (id: string) => ({
      data: id === P ? { id: P, name: "Principal", base_currency: "USD", created_at: T } : null,
      error: null,
    })),
  } as unknown as PortfolioStore;
  const income: IncomeStore = {
    listIncome: vi.fn(async () => ({ data: rows, error: null })),
    createIncome: vi.fn(async (input) => ({ data: { ...input, id: I, created_at: T }, error: null })),
    deleteIncome: vi.fn(async (id) => ({ data: id === I, error: null })),
  };
  return { portfolios, income };
}

describe("summarizeIncome y totalReturn", () => {
  it("suma por tipo sin errores de redondeo", () => {
    expect(summarizeIncome([row("dividend", "0.1"), row("dividend", "0.2"), row("staking", "5")])).toEqual({
      total: "5.3",
      count: 3,
      byKind: [
        { kind: "dividend", total: "0.3" },
        { kind: "staking", total: "5" },
      ],
    });
    expect(summarizeIncome([])).toEqual({ total: "0", count: 0, byKind: [] });
  });

  it("el rendimiento total es la ganancia no realizada más los cobros", () => {
    expect(totalReturn("1000", "10000", "250")).toEqual({ value: "1250", percent: "12.50" });
    expect(totalReturn("-500", "10000", "100")).toEqual({ value: "-400", percent: "-4.00" });
    expect(totalReturn("0", "0", "30")).toEqual({ value: "30", percent: null });
  });
});

describe("createIncome", () => {
  it("valida y guarda el cobro con el símbolo en mayúsculas", async () => {
    const s = stores();
    const outcome = await createIncome(
      P,
      { symbol: " ko ", assetClass: "stock", kind: "dividend", amount: "12.50", receivedAt: "2026-11-30" },
      s.portfolios,
      s.income,
      vi.fn(),
      NOW,
    );
    expect(outcome).toMatchObject({ status: 201, body: { symbol: "KO", amount: "12.5", kind: "dividend" } });
    expect(s.income.createIncome).toHaveBeenCalledWith(
      expect.objectContaining({ portfolio_id: P, symbol: "KO", received_at: "2026-11-30", notes: null }),
    );
  });

  it.each([
    [{ symbol: "KO", assetClass: "stock", kind: "dividend", amount: "0", receivedAt: "2026-11-01" }],
    [{ symbol: "KO", assetClass: "stock", kind: "regalo", amount: "1", receivedAt: "2026-11-01" }],
    [{ symbol: "KO", assetClass: "stock", kind: "dividend", amount: "1", receivedAt: "2026-12-01" }],
    [{ symbol: "", assetClass: "stock", kind: "dividend", amount: "1", receivedAt: "2026-11-01" }],
    [{ symbol: "KO", assetClass: "stock", kind: "dividend", amount: "1", receivedAt: "2026-11-01", extra: 1 }],
  ])("rechaza un cobro inválido: %j", async (body) => {
    const s = stores();
    expect((await createIncome(P, body, s.portfolios, s.income, vi.fn(), NOW)).status).toBe(400);
    expect(s.income.createIncome).not.toHaveBeenCalled();
  });

  it("404 si el portfolio no existe o es ajeno", async () => {
    const s = stores();
    const body = { symbol: "KO", assetClass: "stock", kind: "dividend", amount: "1", receivedAt: "2026-11-01" };
    expect(
      (await createIncome("33333333-3333-4333-8333-333333333333", body, s.portfolios, s.income, vi.fn(), NOW)).status,
    ).toBe(404);
  });
});

describe("listIncome y deleteIncome", () => {
  it("devuelve los cobros con el resumen", async () => {
    const s = stores([row("interest", "3")]);
    expect(await listIncome(P, s.portfolios, s.income, vi.fn())).toMatchObject({
      status: 200,
      body: { items: [{ id: I, kind: "interest", amount: "3" }], summary: { total: "3", count: 1 } },
    });
  });

  it("borra uno existente y da 404 si no existe", async () => {
    const s = stores();
    expect(await deleteIncome(I, s.income, vi.fn())).toEqual({ status: 204, body: null });
    expect((await deleteIncome("33333333-3333-4333-8333-333333333333", s.income, vi.fn())).status).toBe(404);
    expect((await deleteIncome("x", s.income, vi.fn())).status).toBe(400);
  });
});
