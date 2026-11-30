import { describe, expect, it, vi } from "vitest";
import type { PortfolioStore } from "./portfolios";
import {
  accruedDays,
  accruedInterest,
  createTermDeposit,
  settleMaturedDeposits,
  termDepositLots,
  termDepositValue,
  updateTermDeposit,
  type MaturedDepositRow,
  type TermDepositRow,
  type TermDepositSettleStore,
  type TermDepositStore,
} from "./term-deposits";

const P = "11111111-1111-4111-8111-111111111111";
const D = "33333333-3333-4333-8333-333333333333";
const T = "2026-11-01T12:00:00Z";
const NOW = new Date("2026-11-30T15:00:00Z"); // 30/11 en Argentina
const FX = { rate: "1000", source: "test", fetchedAt: T };

const pf = (over: Partial<TermDepositRow> = {}): TermDepositRow => ({
  id: D,
  portfolio_id: P,
  kind: "plazo_fijo",
  currency: "ARS",
  amount: "1000000",
  tna: "36.5",
  start_date: "2026-11-01",
  maturity_date: "2026-12-01",
  source_name: "Banco Nación",
  source_type: "bank",
  settled_at: null,
  notes: null,
  created_at: T,
  ...over,
});

describe("interés devengado", () => {
  it("cuenta días hasta hoy o hasta el vencimiento", () => {
    expect(accruedDays(pf(), "2026-11-11")).toBe(10);
    expect(accruedDays(pf(), "2027-01-15")).toBe(30);
    expect(accruedDays(pf(), "2026-10-01")).toBe(0);
  });

  it("monto × TNA/365 × días, a centavos", () => {
    // 1.000.000 × 36,5 % / 365 × 10 = 10.000
    expect(accruedInterest(pf(), "2026-11-11")).toBe("10000");
    expect(termDepositValue(pf(), "2026-11-11")).toBe("1010000");
    // Después del vencimiento no sigue generando.
    expect(accruedInterest(pf(), "2027-03-01")).toBe("30000");
  });

  it("un FCI sigue devengando y uno liquidado vale solo el capital", () => {
    const fci = pf({ kind: "fci", maturity_date: null });
    expect(accruedInterest(fci, "2027-01-01")).toBe("61000");
    expect(termDepositValue(pf({ settled_at: T }), "2026-12-15")).toBe("1000000");
  });
});

describe("termDepositLots", () => {
  it("convierte a la moneda base con el MEP y el costo total es el capital", () => {
    const { lots, skipped } = termDepositLots([pf()], "USD", FX, "2026-11-11");
    expect(skipped).toEqual([]);
    expect(lots).toHaveLength(1);
    expect(lots[0]).toMatchObject({ symbol: "PLAZO FIJO", assetClass: "other", quantity: "1010", sourceName: "Banco Nación", sourceType: "bank" });
    // costo por unidad × cantidad = 1000 USD de capital
    expect(Number(lots[0]!.costBasis) * 1010).toBeCloseTo(1000, 6);
  });

  it("sin MEP deja afuera los depósitos en otra divisa", () => {
    const { lots, skipped } = termDepositLots([pf(), pf({ currency: "USD", id: "x" })], "USD", null, "2026-11-11");
    expect(lots.map((l) => l.id)).toEqual(["x"]);
    expect(skipped.map((s) => s.id)).toEqual([D]);
  });
});

function stores(row: TermDepositRow | null = pf()) {
  const portfolios = {
    getPortfolio: vi.fn(async (id: string) => ({
      data: id === P ? { id: P, name: "Principal", base_currency: "USD", created_at: T } : null,
      error: null,
    })),
  } as unknown as PortfolioStore;
  const deposits: TermDepositStore = {
    listTermDeposits: vi.fn(async () => ({ data: row ? [row] : [], error: null })),
    getTermDeposit: vi.fn(async () => ({ data: row, error: null })),
    createTermDeposit: vi.fn(async (input) => ({ data: { ...input, id: D, settled_at: null, created_at: T }, error: null })),
    updateTermDeposit: vi.fn(async (_id, patch) => ({ data: { ...row!, ...patch }, error: null })),
    deleteTermDeposit: vi.fn(async () => ({ data: true, error: null })),
  };
  return { portfolios, deposits };
}

const body = {
  kind: "plazo_fijo",
  currency: "ARS",
  amount: "1000000",
  tna: "36,5".replace(",", "."),
  startDate: "2026-11-01",
  maturityDate: "2026-12-01",
  sourceName: " Banco Nación ",
};

describe("createTermDeposit", () => {
  it("guarda el plazo fijo en una sede bank por defecto", async () => {
    const s = stores();
    const out = await createTermDeposit(P, body, s.portfolios, s.deposits, vi.fn(), NOW);
    expect(out.status).toBe(201);
    expect(s.deposits.createTermDeposit).toHaveBeenCalledWith(
      expect.objectContaining({ source_name: "Banco Nación", source_type: "bank", maturity_date: "2026-12-01" }),
    );
    if (out.status === 201) expect(out.body).toMatchObject({ accruedDays: 29, interest: "29000" });
  });

  it("rechaza plazo fijo sin vencimiento, FCI con vencimiento y fechas futuras", async () => {
    const s = stores();
    const bad = [
      { ...body, maturityDate: null },
      { ...body, kind: "fci" },
      { ...body, startDate: "2026-12-05", maturityDate: "2027-01-05" },
      { ...body, maturityDate: "2026-10-01" },
      { ...body, currency: "EUR" },
    ];
    for (const b of bad) {
      const out = await createTermDeposit(P, b, s.portfolios, s.deposits, vi.fn(), NOW);
      expect(out.status).toBe(400);
    }
    expect(s.deposits.createTermDeposit).not.toHaveBeenCalled();
  });
});

describe("updateTermDeposit", () => {
  it("edita y no permite tocar uno ya liquidado", async () => {
    const ok = stores();
    const out = await updateTermDeposit(D, { tna: "40" }, ok.deposits, vi.fn(), NOW);
    expect(out.status).toBe(200);
    expect(ok.deposits.updateTermDeposit).toHaveBeenCalledWith(D, expect.objectContaining({ tna: "40" }));

    const settled = stores(pf({ settled_at: T }));
    expect((await updateTermDeposit(D, { tna: "40" }, settled.deposits, vi.fn(), NOW)).status).toBe(409);
  });

  it("pasar a FCI borra el vencimiento", async () => {
    const s = stores();
    await updateTermDeposit(D, { kind: "fci" }, s.deposits, vi.fn(), NOW);
    expect(s.deposits.updateTermDeposit).toHaveBeenCalledWith(D, expect.objectContaining({ kind: "fci", maturity_date: null }));
  });
});

describe("settleMaturedDeposits", () => {
  const matured = (over: Partial<MaturedDepositRow> = {}): MaturedDepositRow => ({
    ...pf({ maturity_date: "2026-11-30" }),
    user_id: "u1",
    base_currency: "USD",
    ...over,
  });

  function settleStore(rows: MaturedDepositRow[], fx = FX as typeof FX | null) {
    const store: TermDepositSettleStore = {
      listMaturedDeposits: vi.fn(async () => rows),
      latestFx: vi.fn(async () => fx),
      settleTermDeposit: vi.fn(async () => true),
      listSubscriptionsForUser: vi.fn(async () => [{ id: "s1", endpoint: "e", p256dh: "p", auth: "a" }]),
      deleteSubscriptionById: vi.fn(async () => undefined),
    };
    return store;
  }

  it("registra el interés en la moneda base y avisa por push", async () => {
    const store = settleStore([matured()]);
    const sender = { send: vi.fn(async () => ({ ok: true as const })) };
    const summary = await settleMaturedDeposits(store, sender, vi.fn(), NOW);
    // 1.000.000 ARS × 36,5 % × 29 días / 365 = 29.000 ARS = 29 USD
    expect(store.settleTermDeposit).toHaveBeenCalledWith(D, "29", "2026-11-30", "PF-ARS");
    expect(summary).toMatchObject({ checked: 1, settled: 1, sent: 1 });
    expect(sender.send).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ url: "/cobros/" }));
  });

  it("sin MEP no liquida un depósito en otra divisa y lo reintenta después", async () => {
    const store = settleStore([matured()], null);
    const summary = await settleMaturedDeposits(store, { send: vi.fn() }, vi.fn(), NOW);
    expect(store.settleTermDeposit).not.toHaveBeenCalled();
    expect(summary.skippedNoFx).toBe(1);
  });

  it("no avisa dos veces si otra corrida ya lo liquidó", async () => {
    const store = settleStore([matured({ currency: "USD", amount: "1000" })]);
    store.settleTermDeposit = vi.fn(async () => false);
    const sender = { send: vi.fn() };
    const summary = await settleMaturedDeposits(store, sender, vi.fn(), NOW);
    expect(summary.settled).toBe(0);
    expect(sender.send).not.toHaveBeenCalled();
  });
});
