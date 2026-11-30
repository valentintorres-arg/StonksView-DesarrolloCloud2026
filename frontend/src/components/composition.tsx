"use client";

// Composición en donut y activos que más se movieron (tarea 5.4, issue #85).
// Los montos y porcentajes vienen calculados del backend (métricas y
// Mercado); acá solo se dibujan. Todo es clickeable: cada porción y cada fila
// abre Tenencias filtrada por esa sede, clase o activo.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { assetHref } from "@/components/asset-detail";
import { InlineLoading } from "@/components/feedback";
import { api, type MarketQuote } from "@/lib/api";
import { assetClassLabel, money, percent } from "@/lib/format";
import { useLoad } from "@/lib/use-load";

// Paleta categórica apagada, legible en claro y oscuro. Pasadas las seis
// porciones, el resto se junta en "Otros".
const COLORS = ["#2f7d5b", "#3f6f9f", "#b08a3e", "#8a5f9a", "#b45f45", "#5f8f8f"];
const OTHERS_COLOR = "#8b8f98";
const MAX_SLICES = 6;

export interface Slice {
  key: string;
  label: string;
  hint?: string;
  value: string;
  share: string | null;
  href: string;
}

export function CompositionDonut({ title, slices, currency }: { title: string; slices: Slice[]; currency: string }) {
  const router = useRouter();
  const [hovered, setHovered] = useState<string | null>(null);
  const shown = groupOthers(slices);
  const total = shown.reduce((sum, s) => sum + Number(s.share ?? 0), 0) || 1;

  const R = 52;
  const C = 2 * Math.PI * R;
  // Largo de cada porción y dónde empieza (suma de las anteriores).
  const lengths = shown.map((s) => (Number(s.share ?? 0) / total) * C);
  const starts = lengths.map((_, i) => lengths.slice(0, i).reduce((a, b) => a + b, 0));
  const active = shown.find((s) => s.key === hovered) ?? null;

  return (
    <figure className="rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
      <figcaption className="text-sm font-semibold">{title}</figcaption>
      {shown.length === 0 ? (
        <p className="mt-3 text-sm text-neutral-500">Todavía no hay tenencias valuadas.</p>
      ) : (
        // Donut al lado de la leyenda solo si la tarjeta es ancha; si no, arriba.
        <div className="@container mt-4">
          <div className="flex flex-col items-center gap-5 @md:flex-row @md:items-start">
          <div className="relative h-36 w-36 shrink-0">
            <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90" aria-hidden="true">
              <circle cx="64" cy="64" r={R} fill="none" strokeWidth="14" className="stroke-neutral-100 dark:stroke-neutral-800" />
              {shown.map((s, i) => {
                const dash = Math.max(0, lengths[i]! - (shown.length > 1 ? 1.5 : 0));
                return (
                  <circle
                    key={s.key}
                    cx="64"
                    cy="64"
                    r={R}
                    fill="none"
                    stroke={s.color ?? COLORS[i % COLORS.length]}
                    strokeWidth={hovered === s.key ? 18 : 14}
                    strokeDasharray={`${dash} ${C - dash}`}
                    strokeDashoffset={-starts[i]!}
                    className="cursor-pointer transition-[stroke-width]"
                    onMouseEnter={() => setHovered(s.key)}
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => router.push(s.href)}
                  />
                );
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
              <div>
                <p className="text-[11px] text-neutral-500">{active ? active.label : "Total"}</p>
                <p className="text-sm font-semibold tabular-nums">{active ? percent(active.share) : `${shown.length}`}</p>
                {!active && <p className="text-[11px] text-neutral-500">{shown.length === 1 ? "porción" : "porciones"}</p>}
              </div>
            </div>
          </div>
          <ul className="w-full space-y-1 text-sm">
            {shown.map((s, i) => (
              <li key={s.key}>
                <Link
                  href={s.href}
                  onMouseEnter={() => setHovered(s.key)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(s.key)}
                  onBlur={() => setHovered(null)}
                  className={`flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-900 ${
                    hovered === s.key ? "bg-neutral-100 dark:bg-neutral-900" : ""
                  }`}
                >
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: s.color ?? COLORS[i % COLORS.length] }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{s.label}</span>
                    {s.hint && <span className="block truncate text-xs text-neutral-500">{s.hint}</span>}
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block">{money(s.value, currency)}</span>
                    <span className="block text-xs text-neutral-500">{percent(s.share)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          </div>
        </div>
      )}
    </figure>
  );
}

function groupOthers(slices: Slice[]): Array<Slice & { color?: string }> {
  const sorted = [...slices].sort((a, b) => Number(b.value) - Number(a.value));
  if (sorted.length <= MAX_SLICES) return sorted;
  const head = sorted.slice(0, MAX_SLICES - 1);
  const rest = sorted.slice(MAX_SLICES - 1);
  const value = rest.reduce((sum, s) => sum + Number(s.value), 0);
  const share = rest.reduce((sum, s) => sum + Number(s.share ?? 0), 0);
  return [
    ...head,
    {
      key: "__otros",
      label: "Otros",
      hint: `${rest.length} más`,
      value: String(value),
      share: String(share),
      href: "/tenencias/",
      color: OTHERS_COLOR,
    },
  ];
}

// Tenencias con mayor variación en 24 h, según Mercado (GET /market).
export function TopMovers({ currency }: { currency: string }) {
  const [market] = useLoad(() => api.market(), []);
  const movers =
    market.state === "ready"
      ? market.data.items
          .filter((q): q is MarketQuote & { changePercent24h: string } => q.inPortfolio && q.changePercent24h !== null)
          .sort((a, b) => Math.abs(Number(b.changePercent24h)) - Math.abs(Number(a.changePercent24h)))
          .slice(0, 5)
      : [];

  return (
    <section aria-labelledby="movers-title" className="rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="movers-title" className="text-sm font-semibold">
          Lo que más se movió (24 h)
        </h2>
        <Link href="/mercado/" className="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400">
          Ver mercado
        </Link>
      </div>
      {market.state === "loading" && <InlineLoading label="Cargando variaciones…" lines={3} />}
      {market.state === "error" && <p className="mt-3 text-sm text-neutral-500">No se pudieron cargar las variaciones.</p>}
      {market.state === "ready" && movers.length === 0 && (
        <p className="mt-3 text-sm text-neutral-500">Ninguna de tus tenencias tiene variación de 24 h disponible.</p>
      )}
      {movers.length > 0 && (
        <ul className="mt-3 divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
          {movers.map((q) => {
            const change = Number(q.changePercent24h);
            return (
              <li key={`${q.assetClass}:${q.symbol}`}>
                <Link
                  href={assetHref(q.symbol, q.assetClass)}
                  className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-900"
                >
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{q.symbol}</span>{" "}
                    <span className="text-xs text-neutral-500">{assetClassLabel(q.assetClass)}</span>
                  </span>
                  <span className="tabular-nums text-neutral-500">
                    {q.price && q.currency === currency ? money(q.price, currency) : q.price ?? "—"}
                  </span>
                  <span
                    className={`w-20 text-right font-medium tabular-nums ${
                      change > 0 ? "text-emerald-700 dark:text-emerald-400" : change < 0 ? "text-red-700 dark:text-red-400" : ""
                    }`}
                  >
                    {percent(q.changePercent24h, true)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
