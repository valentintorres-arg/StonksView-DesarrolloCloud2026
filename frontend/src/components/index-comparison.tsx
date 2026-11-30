"use client";

// Comparación de la cartera contra un índice (issue #108): rendimiento entre
// la primera y la última foto del patrimonio contra SPY (S&P 500) o BTC en
// las mismas fechas, con las dos curvas normalizadas a 100.

import { useState } from "react";
import { assetHref } from "@/components/asset-detail";
import { InlineLoading } from "@/components/feedback";
import Link from "next/link";
import { api, type Snapshot } from "@/lib/api";
import { day, percent } from "@/lib/format";
import { compareWithIndex } from "@/lib/index-comparison";
import { useLoad } from "@/lib/use-load";

const INDEXES = [
  { symbol: "SPY", assetClass: "etf", label: "S&P 500 (SPY)" },
  { symbol: "BTC", assetClass: "crypto", label: "Bitcoin" },
] as const;

const W = 720;
const H = 160;
const PAD = 8;

export function IndexComparison({ snapshots }: { snapshots: Snapshot[] }) {
  const [choice, setChoice] = useState(0);
  const index = INDEXES[choice]!;
  const [history] = useLoad(() => api.priceHistory(index.symbol, index.assetClass, 365), [index.symbol]);

  const result = history.state === "ready" ? compareWithIndex(snapshots, history.data.points) : null;
  const tone = (n: number) => (n > 0 ? "text-emerald-700 dark:text-emerald-400" : n < 0 ? "text-red-700 dark:text-red-400" : "");

  return (
    <div className="mt-6 border-t border-neutral-200 pt-5 dark:border-neutral-800">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">Comparación contra un índice</h3>
        <div className="flex rounded-md border border-neutral-300 p-0.5 text-xs dark:border-neutral-700" role="group" aria-label="Índice">
          {INDEXES.map((ix, i) => (
            <button
              key={ix.symbol}
              type="button"
              onClick={() => setChoice(i)}
              aria-pressed={choice === i}
              className={`rounded px-2.5 py-1 ${choice === i ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900" : "text-neutral-500"}`}
            >
              {ix.label}
            </button>
          ))}
        </div>
      </div>

      {history.state === "loading" && <InlineLoading label="Cargando el índice…" />}
      {history.state === "error" && <p className="mt-3 text-sm text-neutral-500">No se pudo cargar el historial del índice.</p>}
      {history.state === "ready" && !result && (
        <p className="mt-3 text-sm text-neutral-500">Hacen falta al menos dos fotos dentro del último año para comparar.</p>
      )}
      {result && (
        <>
          <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="text-xs text-neutral-500">Tu cartera</dt>
              <dd className={`font-semibold ${tone(result.portfolioReturn)}`}>{percent(result.portfolioReturn.toFixed(2), true)}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500">
                <Link href={assetHref(index.symbol, index.assetClass)} className="hover:underline">
                  {index.label}
                </Link>
              </dt>
              <dd className={`font-semibold ${tone(result.indexReturn)}`}>{percent(result.indexReturn.toFixed(2), true)}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500">Diferencia</dt>
              <dd className={`font-semibold ${tone(result.portfolioReturn - result.indexReturn)}`}>
                {(result.portfolioReturn - result.indexReturn).toFixed(2).replace(".", ",")} pp
              </dd>
            </div>
          </dl>
          <Lines series={result.series} />
          <p className="mt-1 text-xs text-neutral-500">
            Del {day(result.from)} al {day(result.to)}, base 100. El rendimiento de la cartera descuenta lo que compraste en el
            medio (aumentos del costo base).
          </p>
        </>
      )}
    </div>
  );
}

function Lines({ series }: { series: Array<{ t: string; portfolio: number; index: number }> }) {
  const values = series.flatMap((s) => [s.portfolio, s.index]);
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const span = max - min || 1;
  const times = series.map((s) => Date.parse(s.t));
  const [t0, t1] = [times[0]!, times.at(-1)!];
  const x = (t: number) => PAD + ((t - t0) / (t1 - t0 || 1)) * (W - 2 * PAD);
  const y = (v: number) => PAD + (1 - (v - min) / span) * (H - 2 * PAD);
  const path = (pick: (s: (typeof series)[number]) => number) =>
    series.map((s, i) => `${i ? "L" : "M"}${x(times[i]!).toFixed(1)},${y(pick(s)).toFixed(1)}`).join(" ");
  return (
    <figure className="mt-3">
      <div className="flex gap-4 text-xs text-neutral-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-emerald-600 dark:bg-emerald-400" aria-hidden /> Tu cartera
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-neutral-500" aria-hidden /> Índice
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-1 h-32 w-full" role="img" aria-label="Evolución de la cartera y del índice, base 100">
        <line x1={PAD} x2={W - PAD} y1={y(100)} y2={y(100)} className="stroke-neutral-200 dark:stroke-neutral-800" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        <path d={path((s) => s.index)} fill="none" strokeWidth="1.5" vectorEffect="non-scaling-stroke" className="stroke-neutral-500" />
        <path d={path((s) => s.portfolio)} fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke" className="stroke-emerald-600 dark:stroke-emerald-400" />
      </svg>
    </figure>
  );
}
