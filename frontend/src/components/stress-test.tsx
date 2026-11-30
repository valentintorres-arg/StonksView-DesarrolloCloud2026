"use client";

// Prueba de estrés (issue #107): simular subidas o bajadas por clase o por
// activo y ver el patrimonio resultante. No guarda nada: parte de las
// métricas del dashboard y calcula en el navegador.

import Link from "next/link";
import { useState } from "react";
import { assetHref } from "@/components/asset-detail";
import { ErrorBox, Status } from "@/components/feedback";
import { PortfolioGate } from "@/components/portfolio-gate";
import { api, type Portfolio } from "@/lib/api";
import { assetClassLabel, money, percent, signedMoney } from "@/lib/format";
import { assetKey, PRESETS, runStressTest, type Shocks, type StressPosition } from "@/lib/stress-test";
import { useLoad } from "@/lib/use-load";

const EMPTY: Shocks = { byClass: {}, byAsset: {} };

export function StressTestScreen() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
      <h1 className="text-2xl font-bold">Prueba de estrés</h1>
      <p className="mt-1 text-sm text-neutral-500">
        ¿Qué pasa con tu patrimonio si el mercado se mueve? Elegí un escenario o cargá tus propios porcentajes. Es una
        simulación: no cambia tus datos.
      </p>
      <PortfolioGate>{(portfolio) => <Simulator key={portfolio.id} portfolio={portfolio} />}</PortfolioGate>
    </div>
  );
}

function Simulator({ portfolio }: { portfolio: Portfolio }) {
  const [dashboard, , reload] = useLoad(() => api.dashboard(portfolio.id), [portfolio.id]);
  const [shocks, setShocks] = useState<Shocks>(EMPTY);

  if (dashboard.state === "loading") return <Status variant="dashboard">Cargando tu cartera…</Status>;
  if (dashboard.state === "error") return <ErrorBox message={dashboard.message} onRetry={reload} />;

  const currency = portfolio.baseCurrency;
  const positions: StressPosition[] = dashboard.data.metrics.positions.map((p) => ({
    symbol: p.symbol,
    assetClass: p.assetClass,
    value: p.value,
    cost: p.averageCost === null ? null : Number(p.averageCost) * Number(p.quantity),
  }));
  if (positions.every((p) => p.value === null)) {
    return <p className="mt-8 text-sm text-neutral-500">Necesitás tenencias con precio para simular.</p>;
  }

  const classes = [...new Set(positions.filter((p) => p.value !== null).map((p) => p.assetClass))];
  const result = runStressTest(positions, shocks);
  const tone = (n: number) => (n > 0 ? "text-emerald-700 dark:text-emerald-400" : n < 0 ? "text-red-700 dark:text-red-400" : "");
  const setClass = (c: string, v: number | null) =>
    setShocks((s) => ({ ...s, byClass: withValue(s.byClass, c, v) }));
  const setAsset = (k: string, v: number | null) =>
    setShocks((s) => ({ ...s, byAsset: withValue(s.byAsset, k, v) }));

  return (
    <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <section className="space-y-5">
        <div>
          <h2 className="text-sm font-semibold">Escenarios rápidos</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setShocks(p.shocks)}
                className="rounded-full border border-neutral-300 px-3 py-1 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-900"
              >
                {p.label}
              </button>
            ))}
            <button type="button" onClick={() => setShocks(EMPTY)} className="px-2 text-xs text-neutral-500 underline">
              Limpiar
            </button>
          </div>
        </div>

        <div>
          <h2 className="text-sm font-semibold">Por clase de activo</h2>
          <div className="mt-2 space-y-2">
            {classes.map((c) => (
              <PercentInput key={c} label={assetClassLabel(c)} value={shocks.byClass[c]} onChange={(v) => setClass(c, v)} />
            ))}
          </div>
        </div>

        <div>
          <h2 className="text-sm font-semibold">Por activo</h2>
          <p className="text-xs text-neutral-500">Pisa el porcentaje de su clase.</p>
          <div className="mt-2 space-y-2">
            {positions
              .filter((p) => p.value !== null)
              .map((p) => (
                <PercentInput
                  key={assetKey(p)}
                  label={`${p.symbol} · ${assetClassLabel(p.assetClass)}`}
                  value={shocks.byAsset[assetKey(p)]}
                  onChange={(v) => setAsset(assetKey(p), v)}
                />
              ))}
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-neutral-200 p-5 dark:border-neutral-800" aria-live="polite">
        <dl className="grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs text-neutral-500">Patrimonio hoy</dt>
            <dd className="text-lg font-semibold">{money(String(result.before), currency)}</dd>
          </div>
          <div>
            <dt className="text-xs text-neutral-500">Con el escenario</dt>
            <dd className="text-lg font-semibold">{money(String(result.after), currency)}</dd>
          </div>
          <div>
            <dt className="text-xs text-neutral-500">Diferencia</dt>
            <dd className={`text-lg font-semibold ${tone(result.change)}`}>
              {signedMoney(String(result.change), currency)}
              <span className="block text-xs font-normal">
                {result.changePercent === null ? "—" : percent(result.changePercent.toFixed(2), true)}
              </span>
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-neutral-500">
          Ganancia no realizada: {signedMoney(String(result.gainBefore), currency)} →{" "}
          <span className={`font-medium ${tone(result.gainAfter)}`}>{signedMoney(String(result.gainAfter), currency)}</span>
        </p>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-sm">
            <thead className="text-neutral-500">
              <tr>
                <th className="py-1.5">Activo</th>
                <th className="py-1.5 text-right">Cambio</th>
                <th className="py-1.5 text-right">Hoy</th>
                <th className="py-1.5 text-right">Escenario</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {result.rows.map((r) => (
                <tr key={r.key}>
                  <td className="py-2">
                    <Link href={assetHref(r.symbol, r.assetClass)} className="font-medium hover:underline">
                      {r.symbol}
                    </Link>{" "}
                    <span className="text-xs text-neutral-500">{assetClassLabel(r.assetClass)}</span>
                  </td>
                  <td className={`py-2 text-right tabular-nums ${tone(r.shock)}`}>{r.shock ? percent(String(r.shock), true) : "—"}</td>
                  <td className="py-2 text-right tabular-nums">{money(String(r.before), currency)}</td>
                  <td className={`py-2 text-right tabular-nums ${tone(r.after - r.before)}`}>{money(String(r.after), currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {dashboard.data.metrics.unpricedHoldings.length > 0 && (
          <p className="mt-3 text-xs text-neutral-500">Las tenencias sin precio no entran en la simulación.</p>
        )}
      </section>
    </div>
  );
}

function PercentInput({ label, value, onChange }: { label: string; value: number | undefined; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  const shown = value === undefined ? (text === "-" ? text : "") : text === "" || Number(text.replace(",", ".")) !== value ? String(value) : text;
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="truncate">{label}</span>
      <span className="flex items-center gap-1">
        <input
          type="text"
          inputMode="decimal"
          value={shown}
          placeholder="0"
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value.replace(",", "."));
            onChange(e.target.value.trim() === "" || Number.isNaN(n) ? null : Math.max(-100, n));
          }}
          className="w-20 rounded-md border border-neutral-300 bg-transparent px-2 py-1 text-right tabular-nums dark:border-neutral-700"
        />
        <span className="text-neutral-500">%</span>
      </span>
    </label>
  );
}

function withValue(map: Record<string, number>, key: string, value: number | null): Record<string, number> {
  const next = { ...map };
  if (value === null) delete next[key];
  else next[key] = value;
  return next;
}
