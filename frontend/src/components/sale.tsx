"use client";

// Venta desde la app (issue #82). La operación la hace sell_holding
// (POST /sales): consume lotes en orden FIFO o LIFO, de todas las sedes o de
// una sola, y devuelve la ganancia realizada. Pasos: activo, cantidad y
// precio, confirmación y resultado.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ErrorBox, Status } from "@/components/feedback";
import { Field } from "@/components/form-field";
import { PortfolioGate } from "@/components/portfolio-gate";
import { api, ApiError, type Holding, type Portfolio, type SaleResult } from "@/lib/api";
import { assetClassLabel, day, money, quantity, signedMoney } from "@/lib/format";
import { knownSources, sourceKey, todayIso } from "@/lib/holding-form";
import {
  ALL_SOURCES,
  assetKeyOf,
  lotsInScope,
  sellableAssets,
  sumDecimals,
  validateSale,
  type SaleFormErrors,
  type SaleFormResult,
  type SaleFormValues,
} from "@/lib/sale-form";
import { errorMessage, useLoad } from "@/lib/use-load";
import { BackLink } from "@/components/back-link";

export function SaleScreen() {
  const preselected = useSearchParams().get("id");
  return (
    <div className="mx-auto w-full px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <BackLink href="/tenencias/" label="Tenencias" />
      <h1 className="mt-3 text-2xl font-bold">Vender</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Registrá una venta. Los lotes se consumen en orden FIFO o LIFO y se calcula la ganancia realizada.
      </p>
      <PortfolioGate>
        {(portfolio) => <LoadLots key={portfolio.id} portfolio={portfolio} preselected={preselected} />}
      </PortfolioGate>
    </div>
  );
}

function LoadLots({ portfolio, preselected }: { portfolio: Portfolio; preselected: string | null }) {
  const [holdings, , reload] = useLoad(() => api.listHoldings(portfolio.id), [portfolio.id]);
  if (holdings.state === "loading") return <Status variant="form">Cargando tenencias…</Status>;
  if (holdings.state === "error") return <ErrorBox message={holdings.message} onRetry={reload} />;
  if (holdings.data.length === 0) {
    return <p className="mt-6 text-sm text-neutral-500">No tenés tenencias para vender.</p>;
  }
  const lot = holdings.data.find((h) => h.id === preselected) ?? null;
  return <SaleForm lots={holdings.data} initialLot={lot} currency={portfolio.baseCurrency} />;
}

type Pending = Extract<SaleFormResult, { ok: true }>;

function SaleForm({ lots, initialLot, currency }: { lots: Holding[]; initialLot: Holding | null; currency: string }) {
  const assets = sellableAssets(lots);
  const [values, setValues] = useState<SaleFormValues>(() => ({
    assetKey: initialLot ? assetKeyOf(initialLot) : assets[0]!.key,
    source: initialLot ? sourceKey(initialLot.sourceName) : ALL_SOURCES,
    quantity: "",
    price: "",
    method: "fifo",
    date: todayIso(),
  }));
  const [errors, setErrors] = useState<SaleFormErrors>({});
  const [confirming, setConfirming] = useState<Pending | null>(null);
  const [result, setResult] = useState<SaleResult | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const asset = assets.find((a) => a.key === values.assetKey) ?? assets[0]!;
  const sources = knownSources(asset.lots);
  const available = sumDecimals(lotsInScope(asset, values.source).map((l) => l.quantity));

  const set = (field: keyof SaleFormValues) => (value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    if (errors[field]) setErrors((e) => ({ ...e, [field]: undefined }));
    setServerError(null);
  };

  function chooseAsset(key: string) {
    setValues((v) => ({ ...v, assetKey: key, source: ALL_SOURCES, quantity: "" }));
    setErrors({});
    setServerError(null);
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateSale(values, asset);
    if (!validation.ok) {
      setErrors(validation.errors);
      requestAnimationFrame(() => document.querySelector<HTMLElement>('form [aria-invalid="true"]')?.focus());
      return;
    }
    setErrors({});
    setConfirming(validation);
  }

  async function send() {
    if (!confirming) return;
    setSending(true);
    setServerError(null);
    try {
      setResult(await api.createSale(confirming.request));
      setConfirming(null);
    } catch (error) {
      const message = errorMessage(error);
      const status = error instanceof ApiError ? error.status : 0;
      setConfirming(null);
      if (status === 422 && /cantidad|costo/i.test(message)) setErrors({ quantity: message });
      else setServerError(message);
    } finally {
      setSending(false);
    }
  }

  if (result) return <SaleDone result={result} symbol={asset.symbol} currency={currency} />;

  if (confirming) {
    const scope = values.source === ALL_SOURCES ? "de todas tus sedes" : `de ${confirming.request.sourceName}`;
    return (
      <div className="mt-6 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
        <h2 className="font-semibold">Confirmá la venta</h2>
        <p className="mt-2 text-sm">
          Vas a vender {confirming.all ? "todo: " : ""}
          <strong>
            {quantity(confirming.request.quantity)} {asset.symbol}
          </strong>{" "}
          {scope} a <strong>{money(confirming.request.salePrice, currency)}</strong> por unidad, consumiendo los lotes en orden{" "}
          <strong>{confirming.request.method.toUpperCase()}</strong>.
        </p>
        <p className="mt-2 text-sm">
          Ingreso estimado: <strong>{money(confirming.estimatedProceeds, currency)}</strong>. La venta no se puede deshacer
          desde la app.
        </p>
        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => void send()}
            disabled={sending}
            className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {sending ? "Vendiendo…" : "Confirmar venta"}
          </button>
          <button type="button" onClick={() => setConfirming(null)} disabled={sending} className="text-sm text-neutral-500 hover:underline">
            Volver
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={review} noValidate className="mt-6 space-y-6">
      <Field id="asset" label="Activo">
        {(props) => (
          <select {...props} value={asset.key} onChange={(e) => chooseAsset(e.target.value)}>
            {assets.map((a) => (
              <option key={a.key} value={a.key}>
                {a.symbol} · {assetClassLabel(a.assetClass)} · {quantity(sumDecimals(a.lots.map((l) => l.quantity)))}
              </option>
            ))}
          </select>
        )}
      </Field>

      {sources.length > 1 && (
        <Field id="source" label="Sede" hint="Con todas, los lotes se consumen sin importar dónde estén.">
          {(props) => (
            <select {...props} value={values.source} onChange={(e) => set("source")(e.target.value)}>
              <option value={ALL_SOURCES}>Todas las sedes</option>
              {sources.map((s) => (
                <option key={s.name} value={sourceKey(s.name)}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}

      <Field id="quantity" label="Cantidad a vender" error={errors.quantity} hint={`Tenés ${quantity(available)} ${asset.symbol} disponibles.`}>
        {(props) => (
          <div className="flex gap-2">
            <input {...props} value={values.quantity} onChange={(e) => set("quantity")(e.target.value)} inputMode="decimal" autoComplete="off" placeholder="0,5" />
            <button
              type="button"
              onClick={() => set("quantity")(available.replace(".", ","))}
              className="mt-1 rounded-md border border-neutral-300 px-3 text-sm font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-900"
            >
              Todo
            </button>
          </div>
        )}
      </Field>

      <Field id="price" label={`Precio de venta por unidad (${currency})`} error={errors.price}>
        {(props) => <input {...props} value={values.price} onChange={(e) => set("price")(e.target.value)} inputMode="decimal" autoComplete="off" placeholder="65000" />}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="method" label="Método de costo" hint="FIFO vende primero lo más viejo; LIFO, lo más nuevo.">
          {(props) => (
            <select {...props} value={values.method} onChange={(e) => set("method")(e.target.value)}>
              <option value="fifo">FIFO</option>
              <option value="lifo">LIFO</option>
            </select>
          )}
        </Field>
        <Field id="date" label="Fecha de la venta" error={errors.date}>
          {(props) => <input {...props} type="date" value={values.date} max={todayIso()} onChange={(e) => set("date")(e.target.value)} />}
        </Field>
      </div>

      {serverError && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {serverError}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button type="submit" className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">
          Revisar venta
        </button>
        <Link href="/tenencias/" className="text-sm text-neutral-500 hover:underline">
          Cancelar
        </Link>
      </div>
    </form>
  );
}

function SaleDone({ result, symbol, currency }: { result: SaleResult; symbol: string; currency: string }) {
  const gain = Number(result.realizedGain);
  return (
    <div className="mt-6 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800" role="status">
      <h2 className="font-semibold">Venta registrada</h2>
      <p className="mt-1 text-sm text-neutral-500">
        {quantity(result.quantity)} {symbol} a {money(result.salePrice, currency)} ({result.method.toUpperCase()}).
      </p>
      <dl className="mt-4 grid gap-3 sm:grid-cols-3">
        <Stat label="Ingreso" value={money(result.proceeds, currency)} />
        <Stat label="Costo base" value={money(result.costBasis, currency)} />
        <Stat
          label="Ganancia realizada"
          value={signedMoney(result.realizedGain, currency)}
          tone={gain > 0 ? "text-emerald-700 dark:text-emerald-400" : gain < 0 ? "text-red-700 dark:text-red-400" : ""}
        />
      </dl>
      {Number(result.cashCredited ?? 0) > 0 && (
        <p className="mt-4 rounded-md bg-neutral-100 px-3 py-2 text-sm dark:bg-neutral-900">
          Quedaron <strong>{money(result.cashCredited!, currency)}</strong> en efectivo ({currency}) en{" "}
          {[...new Set(result.lotsConsumed.map((l) => l.sourceName))].join(" y ")}. Los ves en Tenencias como {currency}.
        </p>
      )}
      <h3 className="mt-5 text-sm font-semibold">Lotes consumidos</h3>
      <ul className="mt-2 divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
        {result.lotsConsumed.map((l, i) => (
          <li key={`${l.holdingId}-${i}`} className="flex flex-wrap justify-between gap-2 py-2">
            <span>
              {l.sourceName}
              {l.acquiredAt ? ` · comprado el ${day(l.acquiredAt)}` : ""}
            </span>
            <span className="text-neutral-500">
              {quantity(l.quantity)} a {money(l.unitCost, currency)} · costo {money(l.cost, currency)}
            </span>
          </li>
        ))}
      </ul>
      <Link
        href="/tenencias/"
        className="mt-5 inline-block rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
      >
        Volver a tenencias
      </Link>
    </div>
  );
}

function Stat({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-md bg-neutral-50 px-3 py-2 dark:bg-neutral-900">
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className={`mt-0.5 font-semibold ${tone}`}>{value}</dd>
    </div>
  );
}
