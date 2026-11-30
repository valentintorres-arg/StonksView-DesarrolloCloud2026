// Comparación de la cartera contra un índice (issue #108). Puro, sin React.
//
// Rendimiento de la cartera entre la primera y la última foto, descontando
// los aportes: si entre dos fotos el costo base subió (se compró más), esa
// plata no es ganancia. Se aproxima como
//   (valor_final − valor_inicial − (costo_final − costo_inicial)) / valor_inicial.
// El índice rinde lo que varió su precio entre las mismas fechas.

export interface SnapshotPoint {
  createdAt: string;
  totalValue: string;
  totalCostBasis: string;
}

export interface PricePoint {
  t: string;
  price: string;
}

export interface Comparison {
  from: string;
  to: string;
  portfolioReturn: number;
  indexReturn: number;
  // Serie normalizada a 100 en la primera foto, una por foto.
  series: Array<{ t: string; portfolio: number; index: number }>;
}

// Precio del índice en un momento: el último punto anterior o igual; si no
// hay, el primero posterior.
export function priceAt(points: PricePoint[], at: number): number | null {
  if (points.length === 0) return null;
  let best: PricePoint | null = null;
  for (const p of points) {
    if (Date.parse(p.t) <= at) best = p;
    else break;
  }
  return Number((best ?? points[0]!).price);
}

export function compareWithIndex(snapshots: SnapshotPoint[], index: PricePoint[]): Comparison | null {
  const snaps = [...snapshots].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const points = [...index].sort((a, b) => a.t.localeCompare(b.t));
  if (snaps.length < 2 || points.length < 2) return null;

  const first = snaps[0]!;
  const v0 = Number(first.totalValue);
  const c0 = Number(first.totalCostBasis);
  const p0 = priceAt(points, Date.parse(first.createdAt));
  if (!(v0 > 0) || !p0) return null;

  const series = snaps.map((s) => {
    const contributed = Number(s.totalCostBasis) - c0;
    const price = priceAt(points, Date.parse(s.createdAt)) ?? p0;
    return {
      t: s.createdAt,
      portfolio: ((Number(s.totalValue) - contributed) / v0) * 100,
      index: (price / p0) * 100,
    };
  });
  const last = series.at(-1)!;
  return {
    from: first.createdAt,
    to: last.t,
    portfolioReturn: last.portfolio - 100,
    indexReturn: last.index - 100,
    series,
  };
}
