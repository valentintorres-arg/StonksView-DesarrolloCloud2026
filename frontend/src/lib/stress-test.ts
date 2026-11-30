// Prueba de estrés (issue #107): ¿qué pasa con el patrimonio si un activo o
// una clase sube o baja X %? Puro, sin React y sin tocar datos: parte de las
// posiciones valuadas que calcula el backend y aplica los cambios. Es una
// simulación para mostrar, por eso usa number.

export interface StressPosition {
  symbol: string;
  assetClass: string;
  value: string | null;
  // Costo total de la posición (costo promedio × cantidad), si se conoce.
  cost: number | null;
}

export interface Shocks {
  // Variación en % por clase de activo ("crypto": -30).
  byClass: Record<string, number>;
  // Variación en % por activo ("crypto:BTC": -50). Pisa la de su clase.
  byAsset: Record<string, number>;
}

export interface StressRow {
  key: string;
  symbol: string;
  assetClass: string;
  shock: number;
  before: number;
  after: number;
}

export interface StressResult {
  before: number;
  after: number;
  change: number;
  changePercent: number | null;
  // Ganancia no realizada antes y después, sobre las posiciones con costo.
  gainBefore: number;
  gainAfter: number;
  rows: StressRow[];
}

export const assetKey = (p: Pick<StressPosition, "symbol" | "assetClass">) => `${p.assetClass}:${p.symbol}`;

export function shockFor(p: Pick<StressPosition, "symbol" | "assetClass">, shocks: Shocks): number {
  return shocks.byAsset[assetKey(p)] ?? shocks.byClass[p.assetClass] ?? 0;
}

export function runStressTest(positions: StressPosition[], shocks: Shocks): StressResult {
  let gainBefore = 0;
  let gainAfter = 0;
  const rows = positions
    .filter((p) => p.value !== null)
    .map((p) => {
      const shock = shockFor(p, shocks);
      const before = Number(p.value);
      const after = before * (1 + shock / 100);
      if (p.cost !== null) {
        gainBefore += before - p.cost;
        gainAfter += after - p.cost;
      }
      return { key: assetKey(p), symbol: p.symbol, assetClass: p.assetClass, shock, before, after };
    })
    .sort((a, b) => a.after - a.before - (b.after - b.before));

  const before = rows.reduce((s, r) => s + r.before, 0);
  const after = rows.reduce((s, r) => s + r.after, 0);
  return {
    before,
    after,
    change: after - before,
    changePercent: before > 0 ? ((after - before) / before) * 100 : null,
    gainBefore,
    gainAfter,
    rows,
  };
}

// Escenarios rápidos.
export const PRESETS: Array<{ label: string; shocks: Shocks }> = [
  { label: "Cripto −30 %", shocks: { byClass: { crypto: -30 }, byAsset: {} } },
  { label: "Acciones y ETF −20 %", shocks: { byClass: { stock: -20, etf: -20, cedear: -20 }, byAsset: {} } },
  { label: "Todo −10 %", shocks: { byClass: { crypto: -10, stock: -10, etf: -10, cedear: -10, forex: -10, other: -10 }, byAsset: {} } },
  { label: "BTC −50 %", shocks: { byClass: {}, byAsset: { "crypto:BTC": -50 } } },
  { label: "Cripto +50 %", shocks: { byClass: { crypto: 50 }, byAsset: {} } },
];
