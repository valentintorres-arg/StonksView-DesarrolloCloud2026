// Ordenar, buscar y exportar la tabla de tenencias (tarea 5.7, issue #88).
// Puro, sin React: los valores ya vienen calculados por el backend; acá solo
// se ordenan, se filtran y se pasan a CSV.

import type { LotValuation, Position } from "./api";

export type SortKey = "symbol" | "quantity" | "value" | "averageCost" | "unrealizedGain" | "sources";
export type SortDir = "asc" | "desc";
export interface Sort {
  key: SortKey;
  dir: SortDir;
}

// Por defecto, lo que más vale arriba.
export const DEFAULT_SORT: Sort = { key: "value", dir: "desc" };

// Al elegir una columna: si ya era la elegida se invierte; si no, los textos
// arrancan A→Z y los números de mayor a menor.
export function nextSort(current: Sort, key: SortKey): Sort {
  if (current.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: key === "symbol" ? "asc" : "desc" };
}

// Los valores faltantes (sin precio, sin costo) van siempre al final.
export function sortPositions(positions: Position[], sort: Sort): Position[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...positions].sort((a, b) => {
    if (sort.key === "symbol") {
      return sign * (a.symbol.localeCompare(b.symbol) || a.assetClass.localeCompare(b.assetClass));
    }
    const va = numeric(a, sort.key);
    const vb = numeric(b, sort.key);
    if (va === null && vb === null) return a.symbol.localeCompare(b.symbol);
    if (va === null) return 1;
    if (vb === null) return -1;
    return sign * (va - vb) || a.symbol.localeCompare(b.symbol);
  });
}

function numeric(p: Position, key: Exclude<SortKey, "symbol">): number | null {
  const raw = key === "sources" ? p.sources : p[key];
  return raw === null ? null : Number(raw);
}

// Coincide por símbolo o por el nombre de alguna sede de sus lotes, sin
// importar mayúsculas ni acentos.
export function matchesSearch(position: Position, query: string): boolean {
  const q = normalize(query);
  if (!q) return true;
  return normalize(position.symbol).includes(q) || position.lots.some((l) => normalize(l.sourceName).includes(q));
}

export const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

// CSV de lo que se ve: una fila por lote (los de la sede filtrada), con los
// datos de su posición. Punto decimal y sin separador de miles.
export function holdingsCsv(
  positions: Position[],
  lotsOf: (p: Position) => LotValuation[],
  currency: string,
  classLabel: (assetClass: string) => string,
): string {
  const header = [
    "activo",
    "clase",
    "sede",
    "cantidad",
    `costo_unitario_${currency}`,
    `valor_${currency}`,
    `ganancia_no_realizada_${currency}`,
    `precio_${currency}`,
  ];
  const rows = positions.flatMap((p) =>
    lotsOf(p).map((l) => [
      p.symbol,
      classLabel(p.assetClass),
      l.sourceName,
      l.quantity,
      l.costBasis ?? "",
      l.value ?? "",
      l.unrealizedGain ?? "",
      p.price ?? "",
    ]),
  );
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
