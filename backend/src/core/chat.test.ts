import { describe, expect, it, vi } from "vitest";
import { askPortfolio, buildChatContext } from "./chat";
import type { PriceStore } from "./dashboard";
import type { OperationsStore, SaleRow } from "./operations";
import type { HoldingRow, PortfolioStore } from "./portfolios";

const P = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-11-30T12:00:00Z");

const lot = (symbol: string, quantity: string, cost: string): HoldingRow => ({
  id: `${symbol}-1`,
  portfolio_id: P,
  symbol,
  asset_class: "crypto",
  quantity,
  cost_basis: cost,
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

const sale = (symbol: string, gain: string, soldAt: string): SaleRow => ({
  id: `${symbol}-${soldAt}`,
  symbol,
  quantity: "1",
  sale_price: "2000",
  proceeds: "2000",
  cost_basis: String(2000 - Number(gain)),
  realized_gain: gain,
  method: "fifo",
  lots_consumed: [],
  sold_at: soldAt,
});

function deps(llmReply: string | Error | null, sales: SaleRow[] = [sale("ETH", "500", "2026-05-01T12:00:00Z")]) {
  const portfolios = {
    getPortfolio: vi.fn(async () => ({ data: { id: P, name: "Principal", base_currency: "USD", created_at: "" }, error: null })),
    listHoldings: vi.fn(async () => ({ data: [lot("ETH", "2", "1500")], error: null })),
  } as unknown as PortfolioStore;
  const prices: PriceStore = {
    pricesFor: vi.fn(async () => ({
      data: [{ symbol: "ETH", asset_class: "crypto", source: "t", price: "2000", currency: "USD", fetched_at: NOW.toISOString() }],
      error: null,
    })),
  };
  const operations: OperationsStore = {
    listTransfers: vi.fn(async () => ({ data: [], error: null })),
    listSales: vi.fn(async () => ({ data: sales, error: null })),
  };
  const llm =
    llmReply === null
      ? null
      : vi.fn(async () => {
          if (llmReply instanceof Error) throw llmReply;
          return llmReply;
        });
  return { portfolios, prices, operations, llm, now: () => NOW, onError: vi.fn() };
}

describe("askPortfolio", () => {
  it("responde con números que están en los datos", async () => {
    const d = deps("Este año ganaste 500.00 USD vendiendo ETH.");
    const out = await askPortfolio(P, { question: "¿Cuánto gané con ETH este año?" }, d);
    expect(out).toEqual({ status: 200, body: { state: "ok", answer: "Este año ganaste 500.00 USD vendiendo ETH." } });
  });

  it("propone una acción sin ejecutarla (tarea 5.41)", async () => {
    const d = deps('{"accion":"registrar_venta","simbolo":"ETH","cantidad":"0.5","precio":"2100"}');
    const out = await askPortfolio(P, { question: "Vendí 0,5 ETH a 2100" }, d);
    expect(out).toMatchObject({
      status: 200,
      body: {
        state: "accion",
        answer: "Registrar una venta de 0,5 ETH a US$ 2.100, método FIFO.",
        action: { type: "sale", payload: { symbol: "ETH", assetClass: "crypto", quantity: "0.5", salePrice: "2100" } },
      },
    });
    // Si la acción no se puede, responde con el motivo y nada para confirmar.
    const tooMuch = await askPortfolio(P, { question: "Vendí 9 ETH" }, deps('{"accion":"registrar_venta","simbolo":"ETH","cantidad":"9","precio":"2100"}'));
    expect(tooMuch).toEqual({ status: 200, body: { state: "ok", answer: "La cantidad no alcanza: usted tiene 2 ETH y desea vender 9." } });
  });

  it("descarta una respuesta con números inventados", async () => {
    const d = deps("Ganaste 9876 USD.");
    const out = await askPortfolio(P, { question: "¿Cuánto gané?" }, d);
    expect(out.status).toBe(200);
    if (out.status === 200) expect(out.body.state).toBe("no_verificado");
    expect(d.onError).toHaveBeenCalled();
  });

  it("si la IA falla o no hay clave, responde no_disponible", async () => {
    const fails = await askPortfolio(P, { question: "hola?" }, deps(new Error("timeout")));
    const noKey = await askPortfolio(P, { question: "hola?" }, deps(null));
    for (const out of [fails, noKey]) if (out.status === 200) expect(out.body.state).toBe("no_disponible");
  });

  it("le manda al modelo la pregunta, el historial y los datos", async () => {
    const d = deps("Usted tiene 2 ETH.");
    await askPortfolio(P, { question: "¿Cuántos ETH tengo?", history: [{ role: "user", content: "hola" }] }, d);
    const messages = (d.llm as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Array<{ role: string; content: string }>;
    expect(messages[0]!.content).toContain('"gananciasRealizadasPorAnio"');
    expect(messages.at(-1)).toEqual({ role: "user", content: "¿Cuántos ETH tengo?" });
    expect(messages).toHaveLength(3);
  });

  it("valida la pregunta y el portfolio", async () => {
    const d = deps("x");
    expect((await askPortfolio(P, { question: "" }, d)).status).toBe(400);
    expect((await askPortfolio(P, { question: "a".repeat(301) }, d)).status).toBe(400);
    expect((await askPortfolio("x", { question: "hola" }, d)).status).toBe(400);
  });
});

describe("buildChatContext", () => {
  it("agrupa las ganancias realizadas por año y activo", () => {
    const ctx = buildChatContext(
      { metrics: { positions: [], bySource: [], bySymbol: [], byAssetClass: [], unpricedHoldings: [], totalValue: "0", unrealizedGain: { value: "0", percent: null, lotsWithoutCostBasis: 0 }, concentration: { thresholdPercent: 50, sourcesOverThreshold: [], symbolsOverThreshold: [] } } as never, portfolio: { baseCurrency: "USD", name: "P" } },
      [sale("ETH", "500", "2026-05-01T00:00:00Z"), sale("ETH", "-100", "2026-06-01T00:00:00Z"), sale("BTC", "300", "2025-03-01T00:00:00Z")],
      NOW,
    );
    expect(ctx.hoy).toBe("2026-11-30");
    expect(ctx.gananciasRealizadasPorAnio.map((y) => [y.anio, y.gananciaTotal])).toEqual([
      ["2026", "400.00"],
      ["2025", "300.00"],
    ]);
    expect(ctx.gananciasRealizadasPorAnio[0]!.porActivo[0]).toMatchObject({ simbolo: "ETH", ventas: 2, ganancia: "400.00" });
  });
});

describe("tono formal del chat", () => {
  it("si la respuesta sigue informal después de reescribirla, no se muestra", async () => {
    const d = deps("Che, mirá: tenés ETH en tu cartera.");
    const out = await askPortfolio(P, { question: "che, ¿qué tengo?" }, d);

    expect(d.llm).toHaveBeenCalledTimes(2);
    expect(out).toMatchObject({ status: 200, body: { state: "no_verificado" } });
    // El pedido de reescritura lleva la respuesta anterior y pide "usted".
    const retry = (d.llm as ReturnType<typeof vi.fn>).mock.calls[1]![0] as Array<{ role: string; content: string }>;
    expect(retry.at(-2)).toEqual({ role: "assistant", content: "Che, mirá: tenés ETH en tu cartera." });
    expect(retry.at(-1)!.content).toContain("usted");
  });
});
