"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ErrorBox, Status } from "@/components/feedback";
import { api, type Dashboard as DashboardData } from "@/lib/api";
import { assetClassLabel, dateTime, money, percent, quantity } from "@/lib/format";
import {
  buildCurrentTargets,
  buildEqualTargets,
  computeRebalance,
  convertCurrency,
  parseUserDecimal,
  requiredContribution,
  type RebalanceRow,
} from "@/lib/rebalance";
import { useLoad } from "@/lib/use-load";

const STORAGE_PREFIX = "stonksview:rebalance-targets:";

function loadSavedTargets(portfolioId: string): Record<string, string> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${portfolioId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string") result[k] = v;
    }
    return result;
  } catch {
    return null;
  }
}

function saveTargets(portfolioId: string, targets: Record<string, string>) {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${portfolioId}`, JSON.stringify(targets));
  } catch {
    // Si localStorage está bloqueado, se mantiene en memoria.
  }
}

export function RebalanceScreen() {
  const [portfolios, , reloadPortfolios] = useLoad(api.listPortfolios, []);
  const [chosen, setChosen] = useState<string | null>(null);

  if (portfolios.state === "loading") return <Status variant="dashboard">Cargando portfolios…</Status>;
  if (portfolios.state === "error") return <ErrorBox message={portfolios.message} onRetry={reloadPortfolios} />;

  const selected = chosen ?? portfolios.data[0]?.id ?? null;
  if (portfolios.data.length === 0) {
    return (
      <div className="mx-auto mt-12 max-w-md px-6 text-center">
        <h1 className="text-2xl font-bold">Rebalanceo</h1>
        <p className="mt-3 text-sm text-neutral-500">
          Todavía no tenés un portfolio creado. Crealo desde el Dashboard para planificar tu distribución objetivo.
        </p>
        <Link
          href="/"
          className="mt-6 inline-block rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          Ir al Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      {portfolios.data.length > 1 && (
        <label className="mb-6 flex items-center gap-3 text-sm">
          <span className="text-neutral-500">Portfolio</span>
          <select
            value={selected ?? ""}
            onChange={(e) => setChosen(e.target.value)}
            className="rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 dark:border-neutral-700"
          >
            {portfolios.data.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected && <RebalanceLoader key={selected} portfolioId={selected} />}
    </div>
  );
}

function RebalanceLoader({ portfolioId }: { portfolioId: string }) {
  const [dashboard, , reload] = useLoad<DashboardData>(() => api.dashboard(portfolioId), [portfolioId]);

  if (dashboard.state === "loading") return <Status variant="dashboard">Cargando composición del portfolio…</Status>;
  if (dashboard.state === "error") return <ErrorBox message={dashboard.message} onRetry={reload} />;

  return <RebalanceWorkspace key={dashboard.data.portfolio.id} data={dashboard.data} onReload={reload} />;
}

function RebalanceWorkspace({ data, onReload }: { data: DashboardData; onReload: () => void }) {
  const { portfolio, metrics, pricesAsOf, fx } = data;
  const currency = portfolio.baseCurrency;
  // Multidivisa: el aporte se carga en ARS o USD y se convierte con el dólar MEP.
  const fxRate = fx?.rate ?? null;
  const otherCurrency = currency === "USD" ? "ARS" : currency === "ARS" ? "USD" : null;
  const currencies = otherCurrency && fxRate ? [currency, otherCurrency] : [currency];
  const [cashCurrency, setCashCurrency] = useState(currency);
  // El mismo monto en la otra moneda, como referencia ("≈ $ 1.234.000").
  const alt = (value: string) => {
    if (!otherCurrency) return null;
    const converted = convertCurrency(value, currency, otherCurrency, fxRate);
    return converted === null ? null : money(converted, otherCurrency);
  };

  const [targets, setTargets] = useState<Record<string, string>>(
    () => loadSavedTargets(portfolio.id) ?? buildCurrentTargets(metrics.byAssetClass),
  );
  const [extraCash, setExtraCash] = useState("");
  const parsedCash = parseUserDecimal(extraCash);
  // Aporte en la moneda base del portfolio (lo que usa el motor).
  const extraCashBase =
    parsedCash === null ? extraCash : (convertCurrency(parsedCash, cashCurrency, currency, fxRate) ?? extraCash);

  const result = useMemo(
    () =>
      computeRebalance({
        totalValue: metrics.totalValue,
        byAssetClass: metrics.byAssetClass,
        positions: metrics.positions,
        targets,
        extraCash: extraCashBase,
      }),
    [metrics.totalValue, metrics.byAssetClass, metrics.positions, targets, extraCashBase],
  );
  // Cuánto hay que aportar para llegar al objetivo sin vender nada.
  const neededBase = useMemo(() => requiredContribution(metrics.byAssetClass, targets), [metrics.byAssetClass, targets]);

  function applyNeededContribution() {
    if (neededBase === null) return;
    const inCashCurrency = convertCurrency(neededBase, currency, cashCurrency, fxRate) ?? neededBase;
    setExtraCash(inCashCurrency.replace(".", ","));
  }

  function updateTargets(next: Record<string, string>) {
    setTargets(next);
    saveTargets(portfolio.id, next);
  }

  function handleTargetChange(assetClass: string, value: string) {
    updateTargets({ ...targets, [assetClass]: value });
  }

  function handleMatchCurrent() {
    updateTargets(buildCurrentTargets(metrics.byAssetClass));
  }

  function handleEqualSplit() {
    // Todas las clases con algo cargado (con o sin precio) más las que ya
    // tienen objetivo, así funciona aunque no haya aporte ni precios.
    const loaded = [
      ...metrics.byAssetClass.map((a) => a.assetClass),
      ...metrics.unpricedHoldings.map((h) => h.assetClass),
      ...Object.entries(targets)
        .filter(([, v]) => (parseUserDecimal(v) ?? "0") !== "0")
        .map(([k]) => k),
    ];
    const unique = [...new Set(loaded)];
    const activeClasses = unique.length > 0 ? unique : ["crypto", "stock", "etf", "cedear"];
    updateTargets(buildEqualTargets(activeClasses));
  }

  function handleClear() {
    updateTargets({});
  }

  const sumIsExact = Number(result.remainingPercent) === 0;

  return (
    <section aria-labelledby="rebalance-title">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 id="rebalance-title" className="text-2xl font-bold">
            Rebalanceo por objetivo
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            Definí qué porcentaje querés tener en cada clase de activo y mirá qué comprar o vender para alcanzarlo.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-neutral-500">
          <span>{pricesAsOf ? `Precios al ${dateTime(pricesAsOf)}` : "Sin precios cargados"}</span>
          <button
            type="button"
            onClick={onReload}
            className="cursor-pointer rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-900"
          >
            Actualizar
          </button>
        </div>
      </div>

      {metrics.unpricedHoldings.length > 0 && (
        <div
          role="note"
          className="mt-4 flex gap-3 rounded-md border border-neutral-200 px-4 py-3 text-sm dark:border-neutral-800"
        >
          <span aria-hidden>ⓘ</span>
          <p>
            <strong className="font-semibold">{metrics.unpricedHoldings.length} tenencias sin precio.</strong> Quedan
            fuera del rebalanceo hasta tener cotización en {currency}:{" "}
            {[...new Set(metrics.unpricedHoldings.map((h) => h.symbol))].join(", ")}.
          </p>
        </div>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
          <p className="text-xs text-neutral-500">Patrimonio valuado</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{money(result.currentTotal, currency)}</p>
          <p className="mt-1 text-xs text-neutral-500">
            {metrics.valuedLots} {metrics.valuedLots === 1 ? "lote valuado" : "lotes valuados"}
          </p>
        </div>

        <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
          <label htmlFor="extra-cash" className="block text-xs text-neutral-500">
            Aporte adicional (opcional)
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id="extra-cash"
              type="text"
              inputMode="decimal"
              placeholder="0,00"
              value={extraCash}
              onChange={(e) => setExtraCash(e.target.value)}
              className="min-w-0 flex-1 rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-base font-medium tabular-nums dark:border-neutral-700"
            />
            {currencies.length > 1 && (
              <select
                aria-label="Moneda del aporte"
                value={cashCurrency}
                onChange={(e) => setCashCurrency(e.target.value)}
                className="rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 text-sm dark:border-neutral-700"
              >
                {currencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </div>
          <p className="mt-1 text-xs text-neutral-500 tabular-nums">
            {cashCurrency !== currency && parsedCash && parsedCash !== "0"
              ? `≈ ${money(extraCashBase, currency)} al dólar MEP ${fxRate}`
              : "Capital nuevo que pensás sumar al rebalancear."}
          </p>
        </div>

        <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
          <p className="text-xs text-neutral-500">Total proyectado</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{money(result.projectedTotal, currency)}</p>
          {alt(result.projectedTotal) && <p className="text-xs text-neutral-500 tabular-nums">≈ {alt(result.projectedTotal)}</p>}
          <p
            role="status"
            className={`mt-1 text-xs font-medium tabular-nums ${
              sumIsExact ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-300"
            }`}
          >
            Objetivo cargado: {percent(result.targetSum)}
          </p>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Distribución objetivo por clase</h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleMatchCurrent}
            className="cursor-pointer rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
          >
            Igualar a actual
          </button>
          <button
            type="button"
            onClick={handleEqualSplit}
            className="cursor-pointer rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
          >
            Partes iguales
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="cursor-pointer rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
          >
            Limpiar
          </button>
        </div>
      </div>

      {neededBase !== null && neededBase !== "0.00" && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
          <p className="tabular-nums">
            Para llegar a este objetivo <strong>sin vender nada</strong> tenés que aportar{" "}
            <strong>{money(neededBase, currency)}</strong>
            {alt(neededBase) && <> (≈ {alt(neededBase)})</>}.
          </p>
          <button
            type="button"
            onClick={applyNeededContribution}
            className="cursor-pointer rounded-md border border-emerald-300 px-2.5 py-1 text-xs font-medium hover:bg-emerald-100 dark:border-emerald-800 dark:hover:bg-emerald-900/40"
          >
            Usar este aporte
          </button>
        </div>
      )}

      {result.error && (
        <p
          role="alert"
          className="mt-3 rounded-md border border-neutral-200 px-3 py-2 text-xs dark:border-neutral-800"
        >
          {result.error}
        </p>
      )}

      <div className="mt-3 overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
        <table className="w-full text-sm">
          <thead className="border-b border-neutral-200 text-left text-xs text-neutral-500 dark:border-neutral-800">
            <tr>
              <th className="px-4 py-2.5 font-medium">Clase de activo</th>
              <th className="px-4 py-2.5 text-right font-medium">Actual</th>
              <th className="px-4 py-2.5 text-right font-medium">Objetivo (%)</th>
              <th className="px-4 py-2.5 text-right font-medium">Objetivo</th>
              <th className="px-4 py-2.5 text-right font-medium">Ajuste sugerido</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => (
              <TargetRow
                key={row.assetClass}
                row={row}
                rawTarget={targets[row.assetClass] ?? ""}
                currency={currency}
                onChange={(val) => handleTargetChange(row.assetClass, val)}
              />
            ))}
          </tbody>
        </table>
      </div>

      {result.valid && (
        <section aria-labelledby="operations-title" className="mt-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="operations-title" className="text-base font-semibold">
              Plan de operaciones sugerido
            </h2>
            {result.operations.length > 0 && (
              <p className="text-xs text-neutral-500 tabular-nums">
                A vender: <strong className="font-medium text-neutral-800 dark:text-neutral-200">{money(result.totalSell, currency)}</strong>{" "}
                · A comprar: <strong className="font-medium text-neutral-800 dark:text-neutral-200">{money(result.totalBuy, currency)}</strong>
              </p>
            )}
          </div>

          {result.operations.length === 0 ? (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
              Tu cartera ya coincide con los porcentajes objetivo. No hace falta comprar ni vender nada.
            </div>
          ) : (
            <ol className="mt-3 space-y-3">
              {result.operations.map((op, index) => (
                <OperationCard key={op.assetClass} index={index + 1} op={op} currency={currency} />
              ))}
            </ol>
          )}
        </section>
      )}
    </section>
  );
}

function TargetRow({
  row,
  rawTarget,
  currency,
  onChange,
}: {
  row: RebalanceRow;
  rawTarget: string;
  currency: string;
  onChange: (value: string) => void;
}) {
  const label = assetClassLabel(row.assetClass);
  const currentPct = Math.min(100, Math.max(0, Number(row.currentPercent)));
  const targetPct = Math.min(100, Math.max(0, Number(row.targetPercent)));

  return (
    <tr className="border-b border-neutral-100 last:border-0 dark:border-neutral-900">
      <td className="px-4 py-3">
        <div className="font-medium">{label}</div>
        <div className="text-xs text-neutral-500">
          {row.lots > 0 ? `${row.lots} ${row.lots === 1 ? "lote" : "lotes"}` : "Sin tenencias"}
        </div>
        <div className="mt-1.5 h-1.5 w-28 rounded-full bg-neutral-100 dark:bg-neutral-800" aria-hidden>
          <div className="relative h-1.5 rounded-full">
            <div
              className="h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-500"
              style={{ width: `${currentPct}%` }}
            />
            {targetPct > 0 && (
              <div
                className="absolute -top-0.5 h-2.5 w-0.5 bg-neutral-900 dark:bg-white"
                style={{ left: `${targetPct}%` }}
              />
            )}
          </div>
        </div>
      </td>

      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
        <div>{money(row.currentValue, currency)}</div>
        <div className="text-xs text-neutral-500">{percent(row.currentPercent)}</div>
      </td>

      <td className="whitespace-nowrap px-4 py-3 text-right">
        <div className="inline-flex items-center gap-1">
          <input
            type="text"
            inputMode="decimal"
            aria-label={`Porcentaje objetivo para ${label}`}
            placeholder="0"
            value={rawTarget}
            onChange={(e) => onChange(e.target.value)}
            className="w-20 rounded-md border border-neutral-300 bg-transparent px-2 py-1 text-right text-sm tabular-nums dark:border-neutral-700"
          />
          <span className="text-xs text-neutral-500">%</span>
        </div>
      </td>

      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
        {row.targetValue !== null ? money(row.targetValue, currency) : <span className="text-neutral-500">—</span>}
      </td>

      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
        {row.action === null ? (
          <span className="text-xs text-neutral-500">—</span>
        ) : row.action === "hold" ? (
          <span className="text-xs text-neutral-500">En objetivo</span>
        ) : row.action === "buy" ? (
          <span className="font-medium text-emerald-700 dark:text-emerald-400">
            Comprar {money(row.amount!, currency)}
          </span>
        ) : (
          <span className="font-medium text-red-700 dark:text-red-400">
            Vender {money(row.amount!, currency)}
          </span>
        )}
      </td>
    </tr>
  );
}

function OperationCard({ index, op, currency }: { index: number; op: RebalanceRow; currency: string }) {
  const isSell = op.action === "sell";
  const label = assetClassLabel(op.assetClass);
  const singlePos = op.positions.length === 1 ? op.positions[0] : null;

  return (
    <li className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-neutral-500">{index}.</span>
          <span
            className={`rounded px-2 py-0.5 text-xs font-semibold ${
              isSell
                ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
                : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
            }`}
          >
            {isSell ? "Vender" : "Comprar"}
          </span>
          <span className="font-semibold">{label}</span>
          <span className="font-semibold tabular-nums">{money(op.amount!, currency)}</span>
          {singlePos && op.estimatedUnits && (
            <span className="text-xs text-neutral-500 tabular-nums">
              (≈ {quantity(op.estimatedUnits)} {singlePos.symbol} al precio actual)
            </span>
          )}
        </div>

        <p className="mt-1.5 text-xs text-neutral-500 tabular-nums">
          Participación: {percent(op.currentPercent)} → {percent(op.targetPercent)} ({percent(op.diffPercent, true)})
        </p>

        {op.positions.length > 0 ? (
          <p className="mt-1 text-xs text-neutral-500">
            En cartera:{" "}
            {op.positions
              .map((p) => (p.value ? `${p.symbol} (${money(p.value, currency)})` : p.symbol))
              .join(", ")}
          </p>
        ) : (
          <p className="mt-1 text-xs text-neutral-500">Todavía no tenés activos cargados en esta clase.</p>
        )}
      </div>

      <Link
        href={isSell ? "/tenencias/" : "/tenencias/nueva/"}
        className="shrink-0 rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
      >
        {isSell ? "Ver tenencias" : "Cargar compra"}
      </Link>
    </li>
  );
}