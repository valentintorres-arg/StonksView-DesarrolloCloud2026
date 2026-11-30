"use client";

// Sedes: cada exchange, wallet, broker o banco donde el usuario tiene
// tenencias. El listado muestra cuánto hay en cada una; al entrar a una sede
// se ve su desglose por clase de activo (cripto, acciones, ETF…) y las
// posiciones que tiene, con su valor y ganancia.
//
// Todo sale de las métricas del dashboard (los lotes ya vienen valuados por
// el backend); acá solo se agrupa por sede para mostrar.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { assetHref } from "@/components/asset-detail";
import { BackLink } from "@/components/back-link";
import { ErrorBox, Status } from "@/components/feedback";
import { PortfolioGate } from "@/components/portfolio-gate";
import { api, type Dashboard } from "@/lib/api";
import { assetClassLabel, money, percent, quantity, signedMoney, sourceTypeLabel } from "@/lib/format";
import { useLoad } from "@/lib/use-load";

export function SourcesScreen() {
  const selected = useSearchParams().get("sede");
  return (
    <div className="mx-auto w-full px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <PortfolioGate>
        {(portfolio) => <SourcesData key={portfolio.id} portfolioId={portfolio.id} selected={selected} />}
      </PortfolioGate>
    </div>
  );
}

function SourcesData({ portfolioId, selected }: { portfolioId: string; selected: string | null }) {
  const [dashboard, , reload] = useLoad<Dashboard>(() => api.dashboard(portfolioId), [portfolioId]);
  if (dashboard.state === "loading") return <Status variant="list">Cargando sedes…</Status>;
  if (dashboard.state === "error") return <ErrorBox message={dashboard.message} onRetry={reload} />;
  return selected ? (
    <SourceDetail data={dashboard.data} name={selected} />
  ) : (
    <SourcesList data={dashboard.data} />
  );
}

const sourceHref = (name: string) => `/sedes/?sede=${encodeURIComponent(name)}`;

function SourcesList({ data }: { data: Dashboard }) {
  const { metrics, portfolio } = data;
  const currency = portfolio.baseCurrency;
  return (
    <>
      <h1 className="text-2xl font-bold">Sedes</h1>
      <p className="mt-1 text-sm text-neutral-500">Dónde está tu patrimonio. Entrá a una sede para ver su desglose.</p>

      {metrics.bySource.length === 0 ? (
        <section className="mt-8 rounded-lg border border-dashed border-neutral-300 px-6 py-10 text-center dark:border-neutral-700">
          <h2 className="text-lg font-bold">Todavía no hay sedes</h2>
          <p className="mt-2 text-sm text-neutral-500">Cada tenencia que cargues queda asociada a su sede.</p>
          <Link
            href="/tenencias/nueva/"
            className="mt-5 inline-block rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            Cargar una tenencia
          </Link>
        </section>
      ) : (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {metrics.bySource.map((s) => (
            <li key={s.sourceName}>
              <Link href={sourceHref(s.sourceName)} className="block rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-base font-bold">{s.sourceName}</p>
                    <p className="text-xs text-neutral-500">
                      {sourceTypeLabel(s.sourceType)} · {s.lots} {s.lots === 1 ? "lote" : "lotes"}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-semibold tabular-nums dark:bg-neutral-900">
                    {percent(s.sharePercent)}
                  </span>
                </div>
                <p className="mt-4 text-2xl font-bold tabular-nums">{money(s.value, currency)}</p>
                {/* Barra con el peso de la sede en el patrimonio. */}
                <span aria-hidden className="mt-3 block h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-900">
                  <span
                    className="block h-full rounded-full bg-emerald-600 dark:bg-emerald-400"
                    style={{ width: `${Math.min(100, Number(s.sharePercent ?? 0))}%` }}
                  />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

interface SourceLot {
  symbol: string;
  assetClass: string;
  quantity: number;
  value: number | null;
  gain: number | null;
}

function SourceDetail({ data, name }: { data: Dashboard; name: string }) {
  const { metrics, portfolio } = data;
  const currency = portfolio.baseCurrency;
  const source = metrics.bySource.find((s) => s.sourceName === name);

  // Lotes de esta sede, agrupados por activo.
  const bySymbol = new Map<string, SourceLot>();
  for (const position of metrics.positions) {
    for (const lot of position.lots) {
      if (lot.sourceName !== name) continue;
      const key = `${position.assetClass}:${position.symbol}`;
      const row = bySymbol.get(key) ?? {
        symbol: position.symbol,
        assetClass: position.assetClass,
        quantity: 0,
        value: 0,
        gain: 0,
      };
      row.quantity = Math.round((row.quantity + Number(lot.quantity)) * 1e8) / 1e8;
      row.value = lot.value === null || row.value === null ? null : row.value + Number(lot.value);
      row.gain = lot.unrealizedGain === null || row.gain === null ? null : row.gain + Number(lot.unrealizedGain);
      bySymbol.set(key, row);
    }
  }
  const rows = [...bySymbol.values()].sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const total = rows.reduce((sum, r) => sum + (r.value ?? 0), 0);

  // Desglose por clase de activo dentro de la sede.
  const byClass = new Map<string, number>();
  for (const r of rows) byClass.set(r.assetClass, (byClass.get(r.assetClass) ?? 0) + (r.value ?? 0));
  const classes = [...byClass.entries()].sort((a, b) => b[1] - a[1]);

  if (!source && rows.length === 0) {
    return (
      <>
        <BackLink href="/sedes/" label="Sedes" />
        <p className="mt-8 text-sm text-neutral-500">No hay tenencias en la sede “{name}”.</p>
      </>
    );
  }

  return (
    <>
      <BackLink href="/sedes/" label="Sedes" />
      <div className="mt-4">
        <h1 className="text-2xl font-bold">{name}</h1>
        <p className="mt-1 text-sm text-neutral-500">
          {source ? `${sourceTypeLabel(source.sourceType)} · ${percent(source.sharePercent)} de tu patrimonio` : ""}
        </p>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <section aria-labelledby="source-total" className="@container rounded-lg border border-neutral-200 p-6 dark:border-neutral-800">
          <h2 id="source-total" className="text-sm font-medium text-neutral-500">
            Valor en la sede
          </h2>
          <p className="mt-2 whitespace-nowrap text-[clamp(1.125rem,11cqi,2rem)] font-bold tracking-tight tabular-nums">
            {money(source?.value ?? String(total), currency)}
          </p>

          <h3 className="mt-6 text-sm font-semibold">Por clase de activo</h3>
          <ul className="mt-3 space-y-3">
            {classes.map(([assetClass, value]) => {
              const share = total > 0 ? (value / total) * 100 : 0;
              return (
                <li key={assetClass}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium">{assetClassLabel(assetClass)}</span>
                    <span className="tabular-nums text-neutral-500">
                      {money(String(value), currency)} · {share.toFixed(1).replace(".", ",")} %
                    </span>
                  </div>
                  <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-900">
                    <span className="block h-full rounded-full bg-emerald-600 dark:bg-emerald-400" style={{ width: `${share}%` }} />
                  </span>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="source-positions" className="rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
          <h2 id="source-positions" className="text-sm font-semibold">
            Posiciones en {name}
          </h2>
          <ul className="mt-2 divide-y divide-neutral-200 dark:divide-neutral-800">
            {rows.map((r) => (
              <li key={`${r.assetClass}:${r.symbol}`}>
                <Link
                  href={assetHref(r.symbol, r.assetClass)}
                  className="-mx-2 flex items-center gap-3 rounded-md px-2 py-3 hover:bg-neutral-50 dark:hover:bg-neutral-900"
                >
                  <span
                    aria-hidden
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-neutral-100 text-[11px] font-bold dark:bg-neutral-900"
                  >
                    {r.symbol.slice(0, 4)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{r.symbol}</span>
                    <span className="block text-xs text-neutral-500">
                      {assetClassLabel(r.assetClass)} · {quantity(String(r.quantity))}
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block text-sm font-semibold">{r.value === null ? "Sin precio" : money(String(r.value), currency)}</span>
                    {r.gain !== null && (
                      <span
                        className={`block text-xs ${r.gain >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}
                      >
                        {r.gain >= 0 ? "▲" : "▼"} {signedMoney(String(r.gain), currency)}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
