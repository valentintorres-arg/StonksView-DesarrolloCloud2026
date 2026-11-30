import { describe, expect, it, vi } from "vitest";
import { detectFormat, parseDate, parseNumber, splitPair } from "./csv-formats";
import { type CsvImportStore, importHoldingsCsv } from "./csv-import";
import type { NewHolding } from "./portfolios";

const P = "11111111-1111-4111-8111-111111111111";
const NOW = "2026-11-27T12:00:00+00:00";
const noop = () => undefined;

function makeStore(): CsvImportStore {
  return {
    listHoldings: vi.fn(async () => ({ data: [], error: null })),
    createHoldings: vi.fn(async (inputs: NewHolding[]) => ({
      data: inputs.map((input, i) => ({ id: `00000000-0000-4000-8000-00000000000${i}`, created_at: NOW, updated_at: NOW, ...input })),
      error: null,
    })),
  };
}

const inserted = (store: CsvImportStore) => (store.createHoldings as ReturnType<typeof vi.fn>).mock.calls[0]![0] as NewHolding[];

describe("detección y parseo", () => {
  it("reconoce cada formato por sus encabezados", () => {
    expect(detectFormat(["symbol", "asset_class", "quantity", "source_type", "source_name"])).toBe("stonksview");
    expect(detectFormat(["Date(UTC)", "Pair", "Side", "Price", "Executed", "Amount", "Fee"])).toBe("binance");
    expect(detectFormat(["Date(UTC)", "Market", "Type", "Price", "Amount", "Total", "Fee", "Fee Coin"])).toBe("binance");
    expect(detectFormat(["Fecha Operación", "Tipo Operación", "Símbolo", "Cantidad", "Precio", "Comisión"])).toBe("broker_ar");
    expect(detectFormat(["Especie", "Cantidad Nominal", "Precio Promedio"])).toBe("broker_ar");
    expect(detectFormat(["foo", "bar"])).toBeNull();
  });

  it("entiende números en formato argentino e inglés", () => {
    expect(parseNumber("1.234,56")).toBe("1234.56");
    expect(parseNumber("1,234.56")).toBe("1234.56");
    expect(parseNumber("0,5")).toBe("0.5");
    expect(parseNumber("$ 12.500,00")).toBe("12500.00");
    expect(parseNumber("1,000,000")).toBe("1000000");
    expect(parseNumber("")).toBeUndefined();
  });

  it("pasa fechas a ISO", () => {
    expect(parseDate("2026-03-01 14:22:10")).toBe("2026-03-01");
    expect(parseDate("5/3/2026")).toBe("2026-03-05");
    expect(parseDate("05-03-26")).toBe("2026-03-05");
  });

  it("separa los pares de Binance", () => {
    expect(splitPair("BTCUSDT")).toEqual({ base: "BTC", quote: "USDT" });
    expect(splitPair("ETHFDUSD")).toEqual({ base: "ETH", quote: "FDUSD" });
    expect(splitPair("SOL/BTC")).toEqual({ base: "SOL", quote: "BTC" });
    expect(splitPair("XYZ")).toBeNull();
  });
});

describe("importar el historial de Binance", () => {
  const CSV = [
    "Date(UTC),Pair,Side,Price,Executed,Amount,Fee",
    "2026-03-01 14:22:10,BTCUSDT,BUY,60000,0.01000000BTC,600.00000000USDT,0.60000000USDT",
    "2026-03-02 10:00:00,ETHUSDT,BUY,3000,1.00000000ETH,3000.00000000USDT,0.00100000ETH",
    "2026-03-05 09:00:00,BTCUSDT,SELL,65000,0.00500000BTC,325.00000000USDT,0.32500000USDT",
    "2026-03-06 09:00:00,SOLBTC,BUY,0.0025,10.00000000SOL,0.02500000BTC,0.00750000BNB",
  ].join("\n");

  it("cada compra es un lote; la venta se saltea", async () => {
    const store = makeStore();
    const outcome = await importHoldingsCsv(P, { csv: CSV }, store, noop);

    expect(outcome).toMatchObject({ status: 201, body: { imported: 3, format: "binance", skipped: [{ line: 4 }] } });
    const [btc, eth, sol] = inserted(store);
    // Comisión en USDT: se guarda como comisión del lote.
    expect(btc).toMatchObject({ symbol: "BTC", asset_class: "crypto", quantity: "0.01", cost_basis: "60000", fee: "0.6", source_type: "exchange", source_name: "Binance", acquired_at: "2026-03-01" });
    // Comisión en el mismo activo: se descuenta de la cantidad.
    expect(eth).toMatchObject({ symbol: "ETH", quantity: "0.999", cost_basis: "3000", fee: null });
    // Par contra BTC: sin costo en dólares, queda anotado.
    expect(sol).toMatchObject({ symbol: "SOL", quantity: "10", cost_basis: null });
    expect(sol!.notes).toContain("precio en BTC");
    expect(sol!.notes).toContain("0.00750000 BNB");
  });

  it("usa la sede que se elija", async () => {
    const store = makeStore();
    await importHoldingsCsv(P, { csv: CSV, sourceName: "Binance (cuenta 2)" }, store, noop);
    expect(inserted(store).every((h) => h.source_name === "Binance (cuenta 2)")).toBe(true);
  });

  it("reporta un par desconocido con su línea y no importa nada", async () => {
    const store = makeStore();
    const outcome = await importHoldingsCsv(P, { csv: `${CSV}\n2026-03-07 09:00:00,???,BUY,1,1XYZ,1,0` }, store, noop);
    expect(outcome.status).toBe(400);
    expect((outcome.body as unknown as { errors: Array<{ line: number }> }).errors[0]!.line).toBe(6);
    expect(store.createHoldings).not.toHaveBeenCalled();
  });

  it("si solo hay ventas, lo dice", async () => {
    const store = makeStore();
    const outcome = await importHoldingsCsv(
      P,
      { csv: "Date(UTC),Pair,Side,Price,Executed,Amount,Fee\n2026-03-05 09:00:00,BTCUSDT,SELL,65000,0.005BTC,325USDT,0.3USDT" },
      store,
      noop,
    );
    expect(outcome).toMatchObject({ status: 400, body: { message: expect.stringContaining("no tiene compras") } });
  });
});

describe("importar de un broker argentino", () => {
  it("toma las compras del historial de operaciones (separado por ;)", async () => {
    const csv = [
      "Fecha Operación;Tipo Operación;Símbolo;Cantidad;Precio;Comisión",
      "15/10/2026;Compra;AAPL;10;15.230,50;-45,69",
      "20/10/2026;Venta;MELI;2;20.000,00;-30,00",
      "22/10/2026;Compra;SPY - SPDR S&P 500;5;21.100,00;0",
    ].join("\n");
    const store = makeStore();
    const outcome = await importHoldingsCsv(P, { csv, sourceName: "IOL" }, store, noop);

    expect(outcome).toMatchObject({ status: 201, body: { imported: 2, format: "broker_ar", skipped: [{ line: 3 }] } });
    expect(inserted(store)[0]).toMatchObject({
      symbol: "AAPL",
      asset_class: "cedear",
      quantity: "10",
      cost_basis: "15230.5",
      fee: "45.69",
      source_type: "broker",
      source_name: "IOL",
      acquired_at: "2026-10-15",
    });
    expect(inserted(store)[1]).toMatchObject({ symbol: "SPY", quantity: "5" });
  });

  it("un reporte de cartera sin tipo de operación importa cada fila", async () => {
    const csv = "Especie,Cantidad Nominal,Precio Promedio\nGGAL,100,\"4.500,00\"\nYPFD,20,\"30.000,00\"";
    const store = makeStore();
    const outcome = await importHoldingsCsv(P, { csv, sourceName: "Balanz", assetClass: "stock" }, store, noop);
    expect(outcome).toMatchObject({ status: 201, body: { imported: 2, format: "broker_ar" } });
    expect(inserted(store).map((h) => [h.symbol, h.asset_class, h.cost_basis])).toEqual([
      ["GGAL", "stock", "4500"],
      ["YPFD", "stock", "30000"],
    ]);
  });
});
