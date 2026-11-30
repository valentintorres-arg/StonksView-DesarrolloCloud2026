"use client";

// Gestión de portfolios (issue #91): crear con moneda base, renombrar y
// borrar con confirmación. Borrar se lleva todo lo del portfolio (lotes,
// operaciones, ventas, fotos, alertas e insights): por eso se pide escribir
// su nombre antes de confirmar.

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ErrorBox, Status } from "@/components/feedback";
import { api, type Portfolio } from "@/lib/api";
import { CURRENCY_OPTIONS, day } from "@/lib/format";
import { errorMessage, useLoad } from "@/lib/use-load";

const INPUT = "rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700";
const BUTTON =
  "rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 disabled:opacity-60 dark:border-neutral-700 dark:hover:bg-neutral-900";
const PRIMARY = "rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60";

export function PortfoliosManager() {
  const [portfolios, setPortfolios, reload] = useLoad(api.listPortfolios, []);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 lg:py-10">
      <Link href="/" className="text-sm text-neutral-500 hover:underline">
        ← Volver al dashboard
      </Link>
      <h1 className="mt-3 text-2xl font-bold">Portfolios</h1>
      <p className="mt-1 text-sm text-neutral-500">Creá, renombrá o borrá tus portfolios.</p>

      {portfolios.state === "loading" && <Status variant="list">Cargando portfolios…</Status>}
      {portfolios.state === "error" && <ErrorBox message={portfolios.message} onRetry={reload} />}
      {portfolios.state === "ready" && (
        <>
          <ul className="mt-6 divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {portfolios.data.length === 0 && <li className="p-4 text-sm text-neutral-500">Todavía no tenés portfolios.</li>}
            {portfolios.data.map((p) => (
              <PortfolioRow
                key={p.id}
                portfolio={p}
                onRenamed={(renamed) =>
                  setPortfolios({ state: "ready", data: portfolios.data.map((x) => (x.id === renamed.id ? renamed : x)) })
                }
                onDeleted={() => setPortfolios({ state: "ready", data: portfolios.data.filter((x) => x.id !== p.id) })}
              />
            ))}
          </ul>
          <NewPortfolio onCreated={(p) => setPortfolios({ state: "ready", data: [...portfolios.data, p] })} />
        </>
      )}
    </div>
  );
}

function PortfolioRow({
  portfolio,
  onRenamed,
  onDeleted,
}: {
  portfolio: Portfolio;
  onRenamed: (p: Portfolio) => void;
  onDeleted: () => void;
}) {
  const [mode, setMode] = useState<"view" | "rename" | "delete">("view");
  const [name, setName] = useState(portfolio.name);
  const [confirmName, setConfirmName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = (next: "view" | "rename" | "delete") => {
    setMode(next);
    setName(portfolio.name);
    setConfirmName("");
    setError(null);
  };

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return setError("Poné un nombre.");
    setPending(true);
    setError(null);
    try {
      onRenamed(await api.renamePortfolio(portfolio.id, name.trim()));
      setMode("view");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    setPending(true);
    setError(null);
    try {
      await api.deletePortfolio(portfolio.id);
      onDeleted();
    } catch (e) {
      setError(errorMessage(e));
      setPending(false);
    }
  }

  return (
    <li className="p-4">
      {mode === "rename" ? (
        <form onSubmit={rename} className="flex flex-wrap items-center gap-2">
          <label htmlFor={`rename-${portfolio.id}`} className="sr-only">
            Nuevo nombre
          </label>
          <input
            id={`rename-${portfolio.id}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            autoFocus
            className={`${INPUT} min-w-0 flex-1`}
          />
          <button type="submit" disabled={pending} className={PRIMARY}>
            {pending ? "Guardando…" : "Guardar"}
          </button>
          <button type="button" onClick={() => reset("view")} disabled={pending} className="text-sm text-neutral-500 hover:underline">
            Cancelar
          </button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">{portfolio.name}</p>
            <p className="text-xs text-neutral-500">
              {portfolio.baseCurrency} · creado el {day(portfolio.createdAt)}
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => reset("rename")} className={BUTTON}>
              Renombrar
            </button>
            <button
              type="button"
              onClick={() => reset(mode === "delete" ? "view" : "delete")}
              aria-expanded={mode === "delete"}
              className={`${BUTTON} hover:text-red-700 dark:hover:text-red-400`}
            >
              Borrar
            </button>
          </div>
        </div>
      )}

      {mode === "delete" && (
        <div role="group" aria-label={`Borrar ${portfolio.name}`} className="mt-4 rounded-md border border-neutral-200 p-4 text-sm dark:border-neutral-800">
          <p>
            Se borran <strong>{portfolio.name}</strong> y todo lo que tiene: lotes, compras, ventas, transferencias, fotos del
            patrimonio, alertas e insights. <strong>No se puede deshacer.</strong>
          </p>
          <label htmlFor={`confirm-${portfolio.id}`} className="mt-3 block text-xs text-neutral-500">
            Escribí el nombre del portfolio para confirmar
          </label>
          <div className="mt-1 flex flex-wrap gap-2">
            <input
              id={`confirm-${portfolio.id}`}
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              autoComplete="off"
              placeholder={portfolio.name}
              className={`${INPUT} min-w-0 flex-1`}
            />
            <button
              type="button"
              onClick={() => void remove()}
              disabled={pending || confirmName.trim() !== portfolio.name}
              className="rounded-md bg-red-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pending ? "Borrando…" : "Borrar definitivamente"}
            </button>
            <button type="button" onClick={() => reset("view")} disabled={pending} className="text-sm text-neutral-500 hover:underline">
              Cancelar
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
    </li>
  );
}

function NewPortfolio({ onCreated }: { onCreated: (p: Portfolio) => void }) {
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return setError("Poné un nombre.");
    setPending(true);
    setError(null);
    try {
      onCreated(await api.createPortfolio(name.trim(), currency));
      setName("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-8 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
      <h2 className="text-sm font-semibold">Nuevo portfolio</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        <label htmlFor="new-portfolio-name" className="sr-only">
          Nombre
        </label>
        <input
          id="new-portfolio-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nombre (ej. Largo plazo)"
          maxLength={80}
          className={`${INPUT} min-w-0 flex-1`}
        />
        <label htmlFor="new-portfolio-currency" className="sr-only">
          Moneda base
        </label>
        <select id="new-portfolio-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className={INPUT}>
          {CURRENCY_OPTIONS.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <button type="submit" disabled={pending} className={PRIMARY}>
          {pending ? "Creando…" : "Crear"}
        </button>
      </div>
      <p className="mt-2 text-xs text-neutral-500">
        La moneda base no se puede cambiar después. Un lote se valúa solo si su precio está en esa moneda (los CEDEAR cotizan en
        ARS; cripto, acciones y ETF en USD).
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
    </form>
  );
}
