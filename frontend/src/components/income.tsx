"use client";

// Dividendos y cobros (tarea 5.14, issue #95): dividendos, staking e
// intereses cobrados. Se suman al rendimiento total del dashboard; el cálculo
// lo hace el backend.

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { assetHref } from "@/components/asset-detail";
import { ErrorBox, Status } from "@/components/feedback";
import { PortfolioGate } from "@/components/portfolio-gate";
import { api, type Holding, type Income, type IncomeKind, type IncomeSummary, type Portfolio } from "@/lib/api";
import { ASSET_CLASS_OPTIONS, assetClassLabel, day, money } from "@/lib/format";
import { errorMessage, useLoad } from "@/lib/use-load";

export const INCOME_KIND_LABEL: Record<IncomeKind, string> = {
  dividend: "Dividendo",
  staking: "Staking",
  interest: "Interés",
};

const KIND_OPTIONS = Object.entries(INCOME_KIND_LABEL) as Array<[IncomeKind, string]>;

const FIELD = "w-full rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700";

// Hoy en la zona horaria del navegador, como AAAA-MM-DD.
function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function IncomeScreen() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
      <h1 className="text-2xl font-bold">Dividendos y cobros</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Dividendos, staking e intereses que cobraste. Se suman al rendimiento total del{" "}
        <Link href="/" className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
          dashboard
        </Link>
        .
      </p>
      <PortfolioGate>{(portfolio) => <PortfolioIncome key={portfolio.id} portfolio={portfolio} />}</PortfolioGate>
    </div>
  );
}

function PortfolioIncome({ portfolio }: { portfolio: Portfolio }) {
  const [income, , reload] = useLoad(() => api.listIncome(portfolio.id), [portfolio.id]);
  const [holdings] = useLoad(() => api.listHoldings(portfolio.id), [portfolio.id]);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const currency = portfolio.baseCurrency;

  if (income.state === "loading") return <Status variant="list">Cargando cobros…</Status>;
  if (income.state === "error") return <ErrorBox message={income.message} onRetry={reload} />;

  async function remove(item: Income) {
    if (!window.confirm(`¿Borrar el cobro de ${money(item.amount, currency)} de ${item.symbol}?`)) return;
    setDeleting(item.id);
    setDeleteError(null);
    try {
      await api.deleteIncome(item.id);
      reload();
    } catch (error) {
      setDeleteError(errorMessage(error));
    } finally {
      setDeleting(null);
    }
  }

  const { items, summary } = income.data;

  return (
    <>
      <SummaryTiles summary={summary} currency={currency} />
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="income-list-title">
          <h2 id="income-list-title" className="text-lg font-semibold">
            Cobros registrados
          </h2>
          {deleteError && (
            <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">
              {deleteError}
            </p>
          )}
          {items.length === 0 ? (
            <p className="mt-3 rounded-md border border-dashed border-neutral-300 px-4 py-8 text-center text-sm text-neutral-500 dark:border-neutral-700">
              Todavía no registraste cobros. Cargá el primero con el formulario.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 px-4 py-3">
                  <Link
                    href={assetHref(item.symbol, item.assetClass)}
                    className="-mx-2 -my-1 flex min-w-0 flex-1 items-center justify-between gap-3 rounded-md px-2 py-1 hover:bg-neutral-50 dark:hover:bg-neutral-900"
                  >
                    <span className="min-w-0">
                      <span className="font-semibold">{item.symbol}</span>{" "}
                      <span className="text-xs text-neutral-500">
                        {INCOME_KIND_LABEL[item.kind]} · {assetClassLabel(item.assetClass)} · {day(item.receivedAt)}
                      </span>
                      {item.notes && <span className="block truncate text-xs text-neutral-500">{item.notes}</span>}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      +{money(item.amount, currency)}
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => void remove(item)}
                    disabled={deleting === item.id}
                    aria-label={`Borrar el cobro de ${item.symbol} del ${day(item.receivedAt)}`}
                    className="shrink-0 rounded-md px-2 py-1 text-xs text-neutral-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-50 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                  >
                    {deleting === item.id ? "Borrando…" : "Borrar"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <IncomeForm
          portfolio={portfolio}
          holdings={holdings.state === "ready" ? holdings.data : []}
          onSaved={reload}
        />
      </div>
    </>
  );
}

function SummaryTiles({ summary, currency }: { summary: IncomeSummary; currency: string }) {
  return (
    <div className="mt-6 grid gap-4 sm:grid-cols-4">
      <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
        <p className="text-sm text-neutral-500">Total cobrado</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{money(summary.total, currency)}</p>
        <p className="mt-1 text-xs text-neutral-500">
          {summary.count} {summary.count === 1 ? "cobro" : "cobros"}
        </p>
      </div>
      {KIND_OPTIONS.map(([kind, label]) => (
        <div key={kind} className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
          <p className="text-sm text-neutral-500">{label}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">
            {money(summary.byKind.find((k) => k.kind === kind)?.total ?? "0", currency)}
          </p>
        </div>
      ))}
    </div>
  );
}

function IncomeForm({
  portfolio,
  holdings,
  onSaved,
}: {
  portfolio: Portfolio;
  holdings: Holding[];
  onSaved: () => void;
}) {
  const [symbol, setSymbol] = useState("");
  const [assetClass, setAssetClass] = useState("stock");
  const [kind, setKind] = useState<IncomeKind>("dividend");
  const [amount, setAmount] = useState("");
  const [receivedAt, setReceivedAt] = useState(today);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Activos de las tenencias, para elegir sin tipear.
  const owned = [...new Map(holdings.map((h) => [`${h.assetClass}:${h.symbol}`, h])).values()];

  function pickSymbol(value: string) {
    setSymbol(value);
    const match = owned.find((h) => h.symbol === value.trim().toUpperCase());
    if (match) {
      setAssetClass(match.assetClass);
      if (match.assetClass === "crypto") setKind("staking");
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api.createIncome(portfolio.id, {
        symbol: symbol.trim(),
        assetClass,
        kind,
        amount: amount.replace(",", "."),
        receivedAt,
        notes: notes.trim() || null,
      });
      onSaved();
      setAmount("");
      setNotes("");
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      aria-labelledby="income-form-title"
      className="h-fit space-y-3 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
    >
      <h2 id="income-form-title" className="text-lg font-semibold">
        Registrar un cobro
      </h2>
      <label className="block text-sm">
        <span className="text-neutral-500">Activo</span>
        <input
          value={symbol}
          onChange={(e) => pickSymbol(e.target.value)}
          list="income-symbols"
          required
          maxLength={20}
          placeholder="KO, ETH, SPY…"
          className={`mt-1 uppercase ${FIELD}`}
        />
        <datalist id="income-symbols">
          {owned.map((h) => (
            <option key={`${h.assetClass}:${h.symbol}`} value={h.symbol}>
              {assetClassLabel(h.assetClass)}
            </option>
          ))}
        </datalist>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm">
          <span className="text-neutral-500">Clase</span>
          <select value={assetClass} onChange={(e) => setAssetClass(e.target.value)} className={`mt-1 ${FIELD}`}>
            {ASSET_CLASS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-neutral-500">Tipo</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as IncomeKind)} className={`mt-1 ${FIELD}`}>
            {KIND_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm">
          <span className="text-neutral-500">Monto ({portfolio.baseCurrency})</span>
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            inputMode="decimal"
            required
            pattern="[0-9]+([.,][0-9]+)?"
            placeholder="0,00"
            className={`mt-1 tabular-nums ${FIELD}`}
          />
        </label>
        <label className="block text-sm">
          <span className="text-neutral-500">Fecha</span>
          <input
            type="date"
            value={receivedAt}
            max={today()}
            onChange={(e) => setReceivedAt(e.target.value)}
            required
            className={`mt-1 ${FIELD}`}
          />
        </label>
      </div>
      <label className="block text-sm">
        <span className="text-neutral-500">Nota (opcional)</span>
        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={200}
          placeholder="Ej.: staking en Binance"
          className={`mt-1 ${FIELD}`}
        />
      </label>
      <p className="text-xs text-neutral-500">
        Cargalo en {portfolio.baseCurrency}, la moneda del portfolio, ya neto de retenciones.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
          Cobro registrado.
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-md bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
      >
        {busy ? "Guardando…" : "Registrar cobro"}
      </button>
    </form>
  );
}
