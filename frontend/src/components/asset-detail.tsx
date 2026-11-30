"use client";

// Detalle de un activo con su gráfico de precio (tarea 5.12, issue #93). El
// historial lo da GET /market/history (CoinGecko o Yahoo, cacheado en
// price_history_cache). Se llega desde Tenencias, Mercado y el dashboard.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ErrorBox, InlineLoading, Skeleton } from "@/components/feedback";
import { api, type PriceHistory } from "@/lib/api";
import { assetClassLabel, dateTime, money, percent } from "@/lib/format";
import { useLoad } from "@/lib/use-load";

const RANGES = [
  { days: 7, label: "7 días" },
  { days: 30, label: "30 días" },
  { days: 365, label: "1 año" },
] as const;

// URL del detalle de un activo.
export const assetHref = (symbol: string, assetClass: string) =>
  `/activo/?simbolo=${encodeURIComponent(symbol)}&clase=${encodeURIComponent(assetClass)}`;

export function AssetDetailScreen() {
  const params = useSearchParams();
  const symbol = (params.get("simbolo") ?? "").toUpperCase();
  const assetClass = params.get("clase") ?? "";
  const [days, setDays] = useState<7 | 30 | 365>(30);

  if (!symbol || !assetClass) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
        <p className="text-sm text-neutral-500">Falta el activo. Elegilo desde Tenencias o Mercado.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:py-10">
      <Link href="/mercado/" className="text-sm text-neutral-500 hover:underline">
        ← Volver a mercado
      </Link>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{symbol}</h1>
          <p className="text-sm text-neutral-500">{assetClassLabel(assetClass)}</p>
        </div>
        <div className="flex rounded-md border border-neutral-300 p-0.5 text-sm dark:border-neutral-700" role="group" aria-label="Período">
          {RANGES.map((r) => (
            <button
              key={r.days}
              type="button"
              onClick={() => setDays(r.days)}
              aria-pressed={days === r.days}
              className={`rounded px-3 py-1 ${
                days === r.days ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900" : "text-neutral-500 hover:text-foreground"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <HistoryPanel key={`${symbol}:${assetClass}:${days}`} symbol={symbol} assetClass={assetClass} days={days} />
      <NewsPanel key={`${symbol}:${assetClass}`} symbol={symbol} assetClass={assetClass} />
      <Link
        href={`/tenencias/?activo=${encodeURIComponent(`${assetClass}-${symbol}`)}`}
        className="mt-6 inline-block text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400"
      >
        Ver mis lotes de {symbol} en Tenencias
      </Link>
    </div>
  );
}

function HistoryPanel({ symbol, assetClass, days }: { symbol: string; assetClass: string; days: 7 | 30 | 365 }) {
  const [history, , reload] = useLoad(() => api.priceHistory(symbol, assetClass, days), [symbol, assetClass, days]);

  if (history.state === "loading")
    return (
      <div role="status" className="mt-4">
        <span className="sr-only">Cargando el historial…</span>
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
    );
  if (history.state === "error") return <ErrorBox message={history.message} onRetry={reload} />;
  const data = history.data;
  if (data.points.length < 2 || !data.currency) {
    return (
      <p className="mt-6 rounded-lg border border-neutral-200 p-5 text-sm text-neutral-500 dark:border-neutral-800">
        No hay historial de precio para este activo en este período.
      </p>
    );
  }
  return <PriceChart data={data} currency={data.currency} />;
}

const W = 720;
const H = 260;
const PAD = { top: 12, right: 12, bottom: 24, left: 12 };

function PriceChart({ data, currency }: { data: PriceHistory; currency: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const points = data.points.map((p) => ({ t: Date.parse(p.t), v: Number(p.price), raw: p }));
  const values = points.map((p) => p.v);
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const [t0, t1] = [points[0]!.t, points.at(-1)!.t];
  const span = max - min || max || 1;
  const [lo, hi] = [min - span * 0.06, max + span * 0.06];
  const x = (t: number) => PAD.left + ((t - t0) / (t1 - t0 || 1)) * (W - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const area = `${line} L${x(t1).toFixed(1)},${H - PAD.bottom} L${x(t0).toFixed(1)},${H - PAD.bottom} Z`;

  const first = points[0]!;
  const last = points.at(-1)!;
  const change = ((last.v - first.v) / first.v) * 100;
  const up = change >= 0;
  const tone = up ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400";
  const shown = hover === null ? last : points[hover]!;

  function onMove(event: React.PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const t = t0 + ((event.clientX - rect.left) / rect.width * W - PAD.left) / (W - PAD.left - PAD.right) * (t1 - t0);
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i]!.t - t) < Math.abs(points[best]!.t - t)) best = i;
    setHover(best);
  }

  return (
    <section className="mt-6 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <p className="text-3xl font-semibold tabular-nums">{money(shown.raw.price, currency)}</p>
          <p className="text-xs text-neutral-500">{hover === null ? "Último precio" : dateTime(shown.raw.t)}</p>
        </div>
        <dl className="grid grid-cols-3 gap-6 text-sm">
          <div>
            <dt className="text-xs text-neutral-500">Variación</dt>
            <dd className={`font-semibold ${tone}`}>{percent(change.toFixed(2), true)}</dd>
          </div>
          <div>
            <dt className="text-xs text-neutral-500">Mínimo</dt>
            <dd className="font-semibold">{money(String(min), currency)}</dd>
          </div>
          <div>
            <dt className="text-xs text-neutral-500">Máximo</dt>
            <dd className="font-semibold">{money(String(max), currency)}</dd>
          </div>
        </dl>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-4 h-auto w-full touch-none"
        role="img"
        aria-label={`Precio de ${data.symbol}: de ${money(first.raw.price, currency)} a ${money(last.raw.price, currency)}`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1={PAD.left}
            x2={W - PAD.right}
            y1={PAD.top + f * (H - PAD.top - PAD.bottom)}
            y2={PAD.top + f * (H - PAD.top - PAD.bottom)}
            className="stroke-neutral-200 dark:stroke-neutral-800"
          />
        ))}
        <path d={area} className={up ? "fill-emerald-600/10" : "fill-red-600/10"} />
        <path d={line} fill="none" strokeWidth="2" className={up ? "stroke-emerald-600 dark:stroke-emerald-400" : "stroke-red-600 dark:stroke-red-400"} />
        {hover !== null && (
          <g>
            <line x1={x(shown.t)} x2={x(shown.t)} y1={PAD.top} y2={H - PAD.bottom} className="stroke-neutral-400" strokeDasharray="3 3" />
            <circle cx={x(shown.t)} cy={y(shown.v)} r="4" className="fill-surface stroke-neutral-900 dark:stroke-neutral-100" strokeWidth="2" />
          </g>
        )}
        <text x={PAD.left} y={H - 4} className="fill-neutral-500 text-[11px]">
          {dateTime(first.raw.t)}
        </text>
        <text x={W - PAD.right} y={H - 4} textAnchor="end" className="fill-neutral-500 text-[11px]">
          {dateTime(last.raw.t)}
        </text>
      </svg>
      <p className="mt-2 text-xs text-neutral-500">
        Precios en {currency}. Actualizado {data.fetchedAt ? dateTime(data.fetchedAt) : "—"}
        {data.stale ? " (no se pudo refrescar: puede estar desactualizado)" : ""}.
      </p>
    </section>
  );
}

// Noticias del activo (tarea 5.30, issue #111): de Yahoo Finance, con link a
// la nota original.
function NewsPanel({ symbol, assetClass }: { symbol: string; assetClass: string }) {
  const [news, , reload] = useLoad(() => api.news(symbol, assetClass), [symbol, assetClass]);
  return (
    <section aria-labelledby="news-title" className="mt-6 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
      <h2 id="news-title" className="text-sm font-semibold">
        Noticias sobre {symbol}
      </h2>
      {news.state === "loading" && <InlineLoading label="Cargando noticias…" lines={3} />}
      {news.state === "error" && (
        <p className="mt-3 text-sm text-neutral-500">
          No se pudieron cargar las noticias.{" "}
          <button type="button" onClick={reload} className="font-semibold underline">
            Reintentar
          </button>
        </p>
      )}
      {news.state === "ready" && news.data.items.length === 0 && (
        <p className="mt-3 text-sm text-neutral-500">No hay noticias recientes para este activo.</p>
      )}
      {news.state === "ready" && news.data.items.length > 0 && (
        <ul className="mt-3 divide-y divide-neutral-200 dark:divide-neutral-800">
          {news.data.items.map((n) => (
            <li key={n.url}>
              <a href={n.url} target="_blank" rel="noopener noreferrer" className="block py-2.5 hover:bg-neutral-50 dark:hover:bg-neutral-900">
                <span className="block text-sm font-medium">{n.title}</span>
                <span className="mt-0.5 block text-xs text-neutral-500">
                  {n.publisher}
                  {n.publishedAt ? ` · ${dateTime(n.publishedAt)}` : ""} ↗
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-neutral-500">Fuente: Yahoo Finance. Las notas se abren en el sitio original.</p>
    </section>
  );
}
