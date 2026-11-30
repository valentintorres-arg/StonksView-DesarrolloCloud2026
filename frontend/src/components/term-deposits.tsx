"use client";

// Plazos fijos y FCI (issue #171): la lista en Tenencias y el formulario de
// alta y edición. El interés devengado lo calcula el backend con la TNA
// (monto × TNA/365 × días); al vencer un plazo fijo el interés pasa solo a
// Cobros y llega un aviso push.

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BackLink } from "@/components/back-link";
import { ErrorBox } from "@/components/feedback";
import { Field } from "@/components/form-field";
import { PortfolioGate } from "@/components/portfolio-gate";
import { api, ApiError, type NewTermDeposit, type Portfolio, type TermDeposit, type TermDepositKind } from "@/lib/api";
import { money } from "@/lib/format";
import { todayIso } from "@/lib/holding-form";
import { SOURCE_CATALOG } from "@/lib/source-catalog";
import { errorMessage, useLoad } from "@/lib/use-load";

const KIND_LABEL: Record<TermDepositKind, string> = { plazo_fijo: "Plazo fijo", fci: "FCI" };
const BANKS = SOURCE_CATALOG.filter((s) => s.type === "bank").map((s) => s.name);

const shortDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

const tnaLabel = (tna: string) => `${Number(tna).toLocaleString("es-AR", { maximumFractionDigits: 2 })} % TNA`;

// ---------- Lista en Tenencias ----------

export function TermDepositsSection({ portfolio }: { portfolio: Portfolio }) {
  const [deposits, , reload] = useLoad(() => api.listTermDeposits(portfolio.id), [portfolio.id]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (deposits.state === "loading") return null;
  if (deposits.state === "error") return <ErrorBox message={deposits.message} onRetry={reload} />;
  const items = deposits.data.items;

  async function remove(d: TermDeposit) {
    if (!window.confirm(`¿Borrar el ${KIND_LABEL[d.kind].toLowerCase()} en ${d.sourceName}? No se puede deshacer.`)) return;
    setBusy(d.id);
    setError(null);
    try {
      await api.deleteTermDeposit(d.id);
      reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="term-deposits-title" className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="term-deposits-title" className="text-base font-semibold">
          Plazos fijos y FCI
        </h2>
        <Link href="/tenencias/plazo-fijo/" className="text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400">
          Cargar plazo fijo o FCI
        </Link>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-neutral-500">
          Todavía no cargaste ninguno. Suman al patrimonio con el interés devengado al día según la TNA.
        </p>
      ) : (
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((d) => (
            <li key={d.id} className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">
                    {KIND_LABEL[d.kind]} · {d.sourceName}
                  </p>
                  <p className="text-xs text-neutral-500">
                    {tnaLabel(d.tna)} · desde el {shortDate(d.startDate)}
                    {d.maturityDate && <> · vence el {shortDate(d.maturityDate)}</>}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium dark:bg-neutral-800">
                  {d.currency}
                </span>
              </div>
              <p className="mt-3 text-xl font-semibold tabular-nums">{money(d.value, d.currency)}</p>
              <p className="text-xs text-neutral-500 tabular-nums">
                {d.settledAt
                  ? `Vencido: el interés ya está en Cobros. Capital ${money(d.amount, d.currency)}.`
                  : `Capital ${money(d.amount, d.currency)} + ${money(d.interest, d.currency)} de interés (${d.accruedDays} ${d.accruedDays === 1 ? "día" : "días"})`}
              </p>
              <div className="mt-3 flex gap-3 text-sm">
                {!d.settledAt && (
                  <Link
                    href={`/tenencias/plazo-fijo/?id=${encodeURIComponent(d.id)}`}
                    className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                  >
                    Editar
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void remove(d)}
                  disabled={busy === d.id}
                  className="cursor-pointer font-medium text-neutral-500 hover:text-red-600 hover:underline disabled:opacity-50"
                >
                  {busy === d.id ? "Borrando…" : "Borrar"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- Formulario ----------

interface Values {
  kind: TermDepositKind;
  currency: string;
  amount: string;
  tna: string;
  startDate: string;
  maturityDate: string;
  sourceName: string;
  notes: string;
}

type Errors = Partial<Record<keyof Values, string>>;

// "1.234,50" o "1234.50" → "1234.50"; null si no es un número.
function toDecimal(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const normalized = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  return /^\d+(\.\d+)?$/.test(normalized) ? normalized : null;
}

export function validateTermDeposit(v: Values, today: string): { errors: Errors; payload: NewTermDeposit | null } {
  const errors: Errors = {};
  const amount = toDecimal(v.amount);
  const tna = toDecimal(v.tna);
  if (!amount || Number(amount) <= 0) errors.amount = "Ingresá un monto mayor a 0.";
  if (tna === null || Number(tna) > 1000) errors.tna = "Ingresá la TNA en porcentaje, por ejemplo 32,5.";
  if (!v.startDate) errors.startDate = "Elegí la fecha de inicio.";
  else if (v.startDate > today) errors.startDate = "La fecha de inicio no puede ser futura.";
  if (v.kind === "plazo_fijo") {
    if (!v.maturityDate) errors.maturityDate = "Elegí la fecha de vencimiento.";
    else if (v.startDate && v.maturityDate <= v.startDate) errors.maturityDate = "Tiene que ser posterior al inicio.";
  }
  if (!v.sourceName.trim()) errors.sourceName = "Indicá el banco o la sede.";
  if (Object.keys(errors).length > 0) return { errors, payload: null };
  return {
    errors,
    payload: {
      kind: v.kind,
      currency: v.currency,
      amount: amount!,
      tna: tna!,
      startDate: v.startDate,
      maturityDate: v.kind === "plazo_fijo" ? v.maturityDate : null,
      sourceName: v.sourceName.trim(),
      sourceType: "bank",
      notes: v.notes.trim() || null,
    },
  };
}

export function TermDepositScreen() {
  const params = useSearchParams();
  const id = params.get("id");
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 lg:py-10">
      <BackLink href="/tenencias/" label="Tenencias" />
      <h1 className="mt-3 text-2xl font-bold">{id ? "Editar plazo fijo o FCI" : "Nuevo plazo fijo o FCI"}</h1>
      <p className="mt-1 text-sm text-neutral-500">
        El interés se calcula al día con la TNA. Cuando vence un plazo fijo, el interés pasa solo a Cobros y te avisamos.
      </p>
      <PortfolioGate>
        {(portfolio) => (id ? <EditLoader key={id} id={id} portfolio={portfolio} /> : <TermDepositForm key={portfolio.id} portfolio={portfolio} />)}
      </PortfolioGate>
    </div>
  );
}

function EditLoader({ id, portfolio }: { id: string; portfolio: Portfolio }) {
  const [deposits, , reload] = useLoad(() => api.listTermDeposits(portfolio.id), [portfolio.id]);
  if (deposits.state === "loading") return <p className="mt-6 text-sm text-neutral-500">Cargando…</p>;
  if (deposits.state === "error") return <ErrorBox message={deposits.message} onRetry={reload} />;
  const current = deposits.data.items.find((d) => d.id === id);
  if (!current) return <p className="mt-6 text-sm text-neutral-500">Ese depósito no existe en este portfolio.</p>;
  return <TermDepositForm portfolio={portfolio} current={current} />;
}

function TermDepositForm({ portfolio, current }: { portfolio: Portfolio; current?: TermDeposit }) {
  const router = useRouter();
  const [values, setValues] = useState<Values>(() => ({
    kind: current?.kind ?? "plazo_fijo",
    currency: current?.currency ?? (portfolio.baseCurrency === "USD" ? "ARS" : portfolio.baseCurrency),
    amount: current ? current.amount.replace(".", ",") : "",
    tna: current ? current.tna.replace(".", ",") : "",
    startDate: current?.startDate ?? todayIso(),
    maturityDate: current?.maturityDate ?? "",
    sourceName: current?.sourceName ?? "",
    notes: current?.notes ?? "",
  }));
  const [errors, setErrors] = useState<Errors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((v) => ({ ...v, [key]: value }));

  // Vista previa del interés al vencimiento (o a 30 días en un FCI).
  const amount = Number(toDecimal(values.amount) ?? 0);
  const tna = Number(toDecimal(values.tna) ?? 0);
  const days =
    values.kind === "plazo_fijo" && values.startDate && values.maturityDate
      ? Math.max(0, Math.round((Date.parse(values.maturityDate) - Date.parse(values.startDate)) / 86_400_000))
      : 30;
  const preview = amount > 0 && tna > 0 ? (amount * tna * days) / 36500 : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const { errors: found, payload } = validateTermDeposit(values, todayIso());
    setErrors(found);
    setSubmitError(null);
    if (!payload) return;
    setSaving(true);
    try {
      if (current) await api.updateTermDeposit(current.id, payload);
      else await api.createTermDeposit(portfolio.id, payload);
      router.push("/tenencias/");
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const segment = (selected: boolean) =>
    `cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium ${
      selected ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900" : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
    }`;

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="mt-6 space-y-5">
      <div className="flex flex-wrap gap-6">
        <fieldset>
          <legend className="text-sm font-medium">Tipo</legend>
          <div className="mt-1 inline-flex gap-1 rounded-lg border border-neutral-200 p-1 dark:border-neutral-800">
            {(["plazo_fijo", "fci"] as const).map((k) => (
              <button key={k} type="button" aria-pressed={values.kind === k} onClick={() => set("kind", k)} className={segment(values.kind === k)}>
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-medium">Divisa</legend>
          <div className="mt-1 inline-flex gap-1 rounded-lg border border-neutral-200 p-1 dark:border-neutral-800">
            {["ARS", "USD"].map((c) => (
              <button key={c} type="button" aria-pressed={values.currency === c} onClick={() => set("currency", c)} className={segment(values.currency === c)}>
                {c === "ARS" ? "Pesos" : "Dólares"}
              </button>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="td-amount" label={`Monto (${values.currency})`} error={errors.amount}>
          {(p) => <input {...p} inputMode="decimal" placeholder="1.000.000" value={values.amount} onChange={(e) => set("amount", e.target.value)} />}
        </Field>
        <Field id="td-tna" label="TNA (%)" hint="Tasa nominal anual, por ejemplo 32,5" error={errors.tna}>
          {(p) => <input {...p} inputMode="decimal" placeholder="32,5" value={values.tna} onChange={(e) => set("tna", e.target.value)} />}
        </Field>
        <Field id="td-start" label="Fecha de inicio" error={errors.startDate}>
          {(p) => <input {...p} type="date" max={todayIso()} value={values.startDate} onChange={(e) => set("startDate", e.target.value)} />}
        </Field>
        {values.kind === "plazo_fijo" && (
          <Field id="td-maturity" label="Vencimiento" error={errors.maturityDate}>
            {(p) => <input {...p} type="date" min={values.startDate} value={values.maturityDate} onChange={(e) => set("maturityDate", e.target.value)} />}
          </Field>
        )}
        <Field id="td-source" label="Banco o sede" error={errors.sourceName}>
          {(p) => (
            <>
              <input {...p} list="td-banks" placeholder="Banco Nación" value={values.sourceName} onChange={(e) => set("sourceName", e.target.value)} />
              <datalist id="td-banks">
                {BANKS.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field id="td-notes" label="Nota" optional>
          {(p) => <input {...p} maxLength={200} value={values.notes} onChange={(e) => set("notes", e.target.value)} />}
        </Field>
      </div>

      {preview !== null && (
        <p className="rounded-md border border-neutral-200 px-3 py-2 text-sm tabular-nums dark:border-neutral-800">
          {values.kind === "plazo_fijo" ? `Al vencimiento (${days} días)` : "En 30 días"} vas a ganar ≈{" "}
          <strong>{money(String(preview.toFixed(2)), values.currency)}</strong> de interés.
        </p>
      )}

      {submitError && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {submitError}
        </p>
      )}

      <div className="flex items-center gap-4">
        <button
          type="submit"
          disabled={saving}
          className="rounded-full bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          {saving ? "Guardando…" : current ? "Guardar cambios" : "Cargar"}
        </button>
        <Link href="/tenencias/" className="text-sm text-neutral-500 hover:underline">
          Cancelar
        </Link>
      </div>
    </form>
  );
}
