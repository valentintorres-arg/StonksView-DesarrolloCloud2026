// Ganancias realizadas por año (tarea 5.6, issue #87). Puro, sin React ni
// red: agrupa las ventas del historial por año y por activo con aritmética
// decimal exacta, y arma el CSV para impuestos. Los montos de cada venta ya
// vienen calculados por sell_holding; acá solo se suman.

import type { Operation } from "./api";

export type Sale = Extract<Operation, { kind: "sale" }>;

export interface AssetGains {
  symbol: string;
  assetClass: string | null;
  sales: number;
  quantity: string;
  proceeds: string;
  costBasis: string;
  realizedGain: string;
}

export interface YearGains {
  year: string;
  sales: number;
  proceeds: string;
  costBasis: string;
  realizedGain: string;
  assets: AssetGains[];
}

// Año de la venta. Se toma de la fecha ISO tal cual (UTC), igual que la
// columna de fecha del historial.
export const yearOf = (iso: string) => iso.slice(0, 4);

export function gainsByYear(operations: Operation[]): YearGains[] {
  const sales = operations.filter((op): op is Sale => op.kind === "sale");
  const years = new Map<string, Sale[]>();
  for (const sale of sales) years.set(yearOf(sale.occurredAt), [...(years.get(yearOf(sale.occurredAt)) ?? []), sale]);

  return [...years.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([year, list]) => {
      const assets = new Map<string, Sale[]>();
      for (const s of list) {
        const key = `${s.assetClass ?? ""}:${s.symbol}`;
        assets.set(key, [...(assets.get(key) ?? []), s]);
      }
      return {
        year,
        sales: list.length,
        proceeds: sumDecimals(list.map((s) => s.proceeds)),
        costBasis: sumDecimals(list.map((s) => s.costBasis)),
        realizedGain: sumDecimals(list.map((s) => s.realizedGain)),
        assets: [...assets.values()]
          .map((group) => ({
            symbol: group[0]!.symbol,
            assetClass: group[0]!.assetClass,
            sales: group.length,
            quantity: sumDecimals(group.map((s) => s.quantity)),
            proceeds: sumDecimals(group.map((s) => s.proceeds)),
            costBasis: sumDecimals(group.map((s) => s.costBasis)),
            realizedGain: sumDecimals(group.map((s) => s.realizedGain)),
          }))
          .sort((a, b) => a.symbol.localeCompare(b.symbol)),
      };
    });
}

// CSV de un año: una fila por venta y una por total de cada activo, con punto
// decimal y sin separador de miles para que lo lea cualquier planilla.
export function gainsCsv(year: string, operations: Operation[], currency: string): string {
  const sales = operations
    .filter((op): op is Sale => op.kind === "sale" && yearOf(op.occurredAt) === year)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const header = ["fecha", "activo", "clase", "cantidad", `precio_venta_${currency}`, `ingreso_${currency}`, `costo_${currency}`, `ganancia_${currency}`, "metodo"];
  const rows = sales.map((s) => [
    s.occurredAt.slice(0, 10),
    s.symbol,
    s.assetClass ?? "",
    s.quantity,
    s.salePrice,
    s.proceeds,
    s.costBasis,
    s.realizedGain,
    s.method,
  ]);
  const summary = gainsByYear(sales).find((y) => y.year === year);
  const totals = (summary?.assets ?? []).map((a) => [
    `total ${year}`,
    a.symbol,
    a.assetClass ?? "",
    a.quantity,
    "",
    a.proceeds,
    a.costBasis,
    a.realizedGain,
    "",
  ]);
  const all = summary
    ? [...totals, [`total ${year}`, "todos", "", "", "", summary.proceeds, summary.costBasis, summary.realizedGain, ""]]
    : [];
  return [header, ...rows, ...all].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

// Suma exacta de decimales con signo ("-12.5", "0.001").
export function sumDecimals(values: string[]): string {
  const parsed = values.map((v) => {
    const negative = v.startsWith("-");
    const [i = "0", f = ""] = (negative ? v.slice(1) : v).split(".");
    return { negative, i, f };
  });
  const scale = Math.max(0, ...parsed.map((p) => p.f.length));
  let total = BigInt(0);
  for (const p of parsed) {
    const units = BigInt(p.i + p.f.padEnd(scale, "0"));
    total += p.negative ? -units : units;
  }
  const negative = total < BigInt(0);
  const digits = (negative ? -total : total).toString().padStart(scale + 1, "0");
  const int = scale ? digits.slice(0, -scale) : digits;
  const frac = scale ? digits.slice(-scale).replace(/0+$/, "") : "";
  const text = frac ? `${int}.${frac}` : int;
  return negative && text !== "0" ? `-${text}` : text;
}
