// Detección del formato de un CSV de tenencias (tarea 5.20), para mostrar qué
// se reconoció antes de importar. La traducción la hace el backend
// (core/csv-formats.ts); esto replica solo la detección por encabezados.

export type CsvFormat = "stonksview" | "binance" | "broker_ar";

export const FORMAT_LABEL: Record<CsvFormat, string> = {
  stonksview: "StonksView",
  binance: "Binance (historial de operaciones spot)",
  broker_ar: "Broker argentino (IOL, Balanz, Bull Market, Cocos…)",
};

const normalize = (h: string) =>
  h
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const AR_SYMBOL = ["simbolo", "especie", "ticker", "instrumento", "activo"];
const AR_QUANTITY = ["cantidad", "cantidad nominal", "nominales", "cantidad nominales", "titulos"];

export function detectCsvFormat(headerCells: string[]): CsvFormat | null {
  const headers = headerCells.map(normalize);
  const has = (list: string[]) => list.every((h) => headers.includes(h));
  if (has(["symbol", "asset_class", "quantity"])) return "stonksview";
  if (has(["date(utc)", "pair", "side", "price", "executed"]) || has(["date(utc)", "market", "type", "price", "amount"])) return "binance";
  if (AR_SYMBOL.some((h) => headers.includes(h)) && AR_QUANTITY.some((h) => headers.includes(h))) return "broker_ar";
  return null;
}
