import { describe, expect, it } from "vitest";
import { type ActionContext, parseModelAction, resolveAction, type ModelAction } from "./chat-actions";

const P = "11111111-1111-4111-8111-111111111111";
const L1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const L2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const L3 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";

const ctx: ActionContext = {
  portfolioId: P,
  currency: "USD",
  today: "2026-11-30",
  positions: [
    {
      symbol: "BTC",
      assetClass: "crypto",
      lots: [
        { id: L1, sourceName: "Binance", quantity: "0.25" },
        { id: L2, sourceName: "Binance", quantity: "0.5" },
        { id: L3, sourceName: "Ledger", quantity: "1" },
      ],
    },
    { symbol: "ETH", assetClass: "crypto", lots: [{ id: "e", sourceName: "Binance", quantity: "2" }] },
  ],
  sources: [
    { sourceName: "Binance", sourceType: "exchange" },
    { sourceName: "Ledger", sourceType: "wallet" },
  ],
};

const resolve = (raw: string) => resolveAction(parseModelAction(raw) as ModelAction, ctx);

describe("parseModelAction", () => {
  it("lee el JSON, también entre bloques de código", () => {
    expect(parseModelAction('{"accion":"guardar_foto"}')).toEqual({ accion: "guardar_foto" });
    expect(parseModelAction('```json\n{"accion":"crear_alerta","simbolo":"btc","condicion":"below","precio":55000}\n```')).toMatchObject({
      accion: "crear_alerta",
      precio: "55000",
    });
  });

  it("devuelve null con texto común o JSON que no es una acción", () => {
    expect(parseModelAction("Tenés 1,75 BTC.")).toBeNull();
    expect(parseModelAction('{"accion":"borrar_todo"}')).toBeNull();
    expect(parseModelAction("{roto")).toBeNull();
  });
});

describe("resolveAction", () => {
  it("alerta: completa la clase desde las posiciones", () => {
    expect(resolve('{"accion":"crear_alerta","simbolo":"btc","condicion":"below","precio":"55000"}')).toEqual({
      kind: "proposal",
      proposal: {
        action: { type: "alert", payload: { symbol: "BTC", assetClass: "crypto", condition: "below", targetPrice: "55000" } },
        summary: "Crear una alerta: avisarle cuando BTC baje de US$ 55.000.",
      },
    });
  });

  it("venta: valida contra lo que hay en la sede", () => {
    const ok = resolve('{"accion":"registrar_venta","simbolo":"ETH","cantidad":"0.1","precio":"3200","sede":"binance"}');
    expect(ok).toMatchObject({
      kind: "proposal",
      proposal: {
        action: { type: "sale", payload: { symbol: "ETH", quantity: "0.1", salePrice: "3200", method: "fifo", sourceName: "binance" } },
        summary: "Registrar una venta de 0,1 ETH a US$ 3.200 en binance, método FIFO.",
      },
    });
    expect(resolve('{"accion":"registrar_venta","simbolo":"ETH","cantidad":"5","precio":"3200"}')).toEqual({
      kind: "message",
      text: "La cantidad no alcanza: usted tiene 2 ETH y desea vender 5.",
    });
  });

  it("transferencia de todo: reparte entre los lotes de la sede", () => {
    expect(resolve('{"accion":"transferir","simbolo":"BTC","desde":"Binance","hacia":"Ledger","cantidad":"todo"}')).toEqual({
      kind: "proposal",
      proposal: {
        action: {
          type: "transfer",
          payload: [
            { fromHoldingId: L1, quantity: "0.25", toSourceName: "Ledger" },
            { fromHoldingId: L2, quantity: "0.5", toSourceName: "Ledger" },
          ],
        },
        summary: "Transferir 0,75 BTC de Binance a Ledger (2 lotes).",
      },
    });
  });

  it("transferencia parcial toma solo lo necesario", () => {
    const r = resolve('{"accion":"transferir","simbolo":"BTC","desde":"Binance","hacia":"Trezor","cantidad":"0.3","tipoDestino":"wallet"}');
    expect(r).toMatchObject({
      proposal: {
        action: {
          payload: [
            { fromHoldingId: L1, quantity: "0.25", toSourceType: "wallet" },
            { fromHoldingId: L2, quantity: "0.05" },
          ],
        },
      },
    });
  });

  it("transferencia imposible: lo explica", () => {
    expect(resolve('{"accion":"transferir","simbolo":"ETH","desde":"Ledger","hacia":"Binance","cantidad":"todo"}')).toEqual({
      kind: "message",
      text: "Usted no tiene ETH en Ledger.",
    });
    expect(resolve('{"accion":"transferir","simbolo":"BTC","desde":"Ledger","hacia":"ledger","cantidad":"todo"}')).toMatchObject({ kind: "message" });
  });

  it("lote: usa el tipo de una sede conocida", () => {
    expect(resolve('{"accion":"cargar_lote","simbolo":"BTC","cantidad":"0.5","costo":"60000","sede":"Ledger"}')).toMatchObject({
      proposal: {
        action: { type: "holding", payload: { quantity: "0.5", costBasis: "60000", sourceType: "wallet", sourceName: "Ledger" } },
        summary: "Cargar un lote de 0,5 BTC a US$ 60.000 por unidad en Ledger.",
      },
    });
  });

  it("activo desconocido sin clase: pregunta", () => {
    expect(resolve('{"accion":"cargar_lote","simbolo":"KO","cantidad":"3","sede":"IOL"}')).toEqual({
      kind: "message",
      text: "¿KO es cripto, acción, ETF, CEDEAR u otra cosa?",
    });
  });

  it("cobro: fecha de hoy por defecto y no acepta futuras", () => {
    expect(resolve('{"accion":"registrar_cobro","simbolo":"ETH","tipo":"staking","monto":"12.5"}')).toMatchObject({
      proposal: { action: { type: "income", payload: { amount: "12.5", receivedAt: "2026-11-30" } } },
    });
    expect(resolve('{"accion":"registrar_cobro","simbolo":"ETH","tipo":"staking","monto":"1","fecha":"2027-01-01"}')).toMatchObject({
      kind: "message",
    });
  });

  it("foto y pregunta por datos faltantes", () => {
    expect(resolve('{"accion":"guardar_foto","etiqueta":"Cierre"}')).toMatchObject({
      proposal: { action: { type: "snapshot", payload: { label: "Cierre" } } },
    });
    expect(resolve('{"accion":"faltan_datos","pregunta":"¿A qué precio vendiste?"}')).toEqual({
      kind: "message",
      text: "¿A qué precio vendiste?",
    });
  });
});
