import { describe, expect, it } from "vitest";
import type { HoldingRow, PortfolioStore } from "./portfolios";
import { buildOperations, listOperations, type OperationsStore, type SaleRow, type TransferRow } from "./operations";

const PORTFOLIO_ID = "11111111-1111-4111-8111-111111111111";
const noop = () => {};

function lot(id: string, over: Partial<HoldingRow> = {}): HoldingRow {
  return {
    id,
    portfolio_id: PORTFOLIO_ID,
    symbol: "BTC",
    asset_class: "crypto",
    quantity: "1",
    cost_basis: "40000",
    fee: null,
    source_type: "exchange",
    source_name: "Binance",
    acquired_at: "2026-01-10T12:00:00Z",
    lockup_expiry: null,
    ratio: null,
    notes: null,
    created_at: "2026-01-10T12:00:00Z",
    updated_at: "2026-01-10T12:00:00Z",
    ...over,
  };
}

function transfer(over: Partial<TransferRow>): TransferRow {
  return {
    id: "t1",
    symbol: "BTC",
    quantity: "0.4",
    from_holding_id: "a",
    to_holding_id: "b",
    from_source_name: "Binance",
    to_source_name: "Ledger",
    created_at: "2026-03-01T12:00:00Z",
    ...over,
  };
}

function sale(over: Partial<SaleRow>): SaleRow {
  return {
    id: "s1",
    symbol: "BTC",
    quantity: "0.1",
    sale_price: "60000",
    proceeds: "6000",
    cost_basis: "4000",
    realized_gain: "2000",
    method: "fifo",
    lots_consumed: [
      { holding_id: "a", source_name: "Binance", acquired_at: "2026-01-10T12:00:00Z", quantity: "0.1", unit_cost: "40000", fee: "0", cost: "4000" },
    ],
    sold_at: "2026-04-01T12:00:00Z",
    ...over,
  };
}

describe("buildOperations", () => {
  it("reconstruye la cantidad comprada y no cuenta como compra el lote que nació de una transferencia", () => {
    // Se compró 1 BTC en Binance; se pasaron 0,4 a Ledger (lote nuevo "b") y se vendieron 0,1.
    const ops = buildOperations(
      [lot("a", { quantity: "0.5" }), lot("b", { quantity: "0.4", source_name: "Ledger", created_at: "2026-03-01T12:00:00Z" })],
      [transfer({})],
      [sale({})],
    );

    expect(ops.map((o) => o.kind)).toEqual(["sale", "transfer", "purchase"]);
    const purchase = ops.find((o) => o.kind === "purchase")!;
    expect(purchase).toMatchObject({ holdingId: "a", quantity: "1", remaining: "0.5", unitCost: "40000" });
  });

  it("descuenta lo recibido cuando la transferencia se suma a un lote existente", () => {
    // "b" se compró con 2 y recibió 0,4 de "a" (merge): hoy tiene 2,4.
    const ops = buildOperations([lot("a", { quantity: "0.6" }), lot("b", { quantity: "2.4" })], [transfer({})], []);
    const purchases = ops.filter((o) => o.kind === "purchase");
    expect(purchases.map((p) => [p.id, p.quantity])).toEqual([
      ["a", "1"],
      ["b", "2"],
    ]);
  });

  it("ignora el movimiento de un lote entero (mismo id de origen y destino)", () => {
    const ops = buildOperations([lot("a")], [transfer({ from_holding_id: "a", to_holding_id: "a" })], []);
    expect(ops.find((o) => o.kind === "purchase")).toMatchObject({ quantity: "1" });
  });

  it("toma la clase de activo de los lotes para ventas y transferencias", () => {
    const ops = buildOperations([lot("a", { quantity: "0.5" }), lot("b", { quantity: "0.4" })], [transfer({})], [sale({})]);
    expect(ops.filter((o) => o.kind !== "purchase").every((o) => o.assetClass === "crypto")).toBe(true);
  });

  it("incluye los lotes cerrados por una venta total", () => {
    const ops = buildOperations(
      [lot("a", { quantity: "0" })],
      [],
      [sale({ quantity: "1", lots_consumed: [{ ...sale({}).lots_consumed[0]!, quantity: "1" }] })],
    );
    expect(ops.find((o) => o.kind === "purchase")).toMatchObject({ quantity: "1", remaining: "0" });
  });
});

describe("listOperations", () => {
  const store = (exists: boolean) =>
    ({
      async getPortfolio(id: string) {
        return { data: exists ? { id, name: "T", base_currency: "USD", created_at: "" } : null, error: null };
      },
      async listHoldings(_id: string, includeClosed: boolean) {
        expect(includeClosed).toBe(true);
        return { data: [lot("a")], error: null };
      },
    }) as unknown as PortfolioStore;
  const ops: OperationsStore = {
    async listTransfers() {
      return { data: [], error: null };
    },
    async listSales() {
      return { data: [], error: null };
    },
  };

  it("devuelve las operaciones del portfolio", async () => {
    const outcome = await listOperations(PORTFOLIO_ID, store(true), ops, noop);
    expect(outcome.status).toBe(200);
  });

  it("valida el id y que el portfolio exista", async () => {
    expect((await listOperations("x", store(true), ops, noop)).status).toBe(400);
    expect((await listOperations(PORTFOLIO_ID, store(false), ops, noop)).status).toBe(404);
  });
});
