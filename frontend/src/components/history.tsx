"use client";

// Historial de operaciones (tarea 5.5, issue #86): compras, transferencias y
// ventas del portfolio, filtrables por tipo, activo y fecha. Cada fila se
// abre para ver su detalle, con links a los lotes y sedes involucrados.

import Link from "next/link";
import { useState } from "react";
import { ErrorBox, Status } from "@/components/feedback";
import { positionKey } from "@/components/holdings";
import { EmptyState } from "@/components/onboarding";
import { PortfolioGate } from "@/components/portfolio-gate";
import { api, type Operation, type Portfolio } from "@/lib/api";
import { assetClassLabel, day, money, quantity, signedMoney, sourceTypeLabel } from "@/lib/format";
import { gainsByYear, gainsCsv } from "@/lib/realized-gains";
import { useLoad } from "@/lib/use-load";

const KIND_LABEL: Record<Operation["kind"], string> = { purchase: "Compra", transfer: "Transferencia", sale: "Venta" };

export function HistoryScreen() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
      <Link href="/tenencias/" className="text-sm text-neutral-500 hover:underline">
        ← Volver a tenencias
      </Link>
      <h1 className="mt-3 text-2xl font-bold">Historial de operaciones</h1>
      <p className="mt-1 text-sm text-neutral-500">Compras, transferencias entre sedes y ventas. Elegí una fila para ver el detalle.</p>
      <PortfolioGate>{(portfolio) => <PortfolioHistory key={portfolio.id} portfolio={portfolio} />}</PortfolioGate>
    </div>
  );
}

interface Filters {
  kind: "" | Operation["kind"];
  asset: string;
  from: string;
  to: string;
}

const NO_FILTERS: Filters = { kind: "", asset: "", from: "", to: "" };
const assetOf = (op: Operation) => `${op.assetClass ?? ""}:${op.symbol}`;

function PortfolioHistory({ portfolio }: { portfolio: Portfolio }) {
  const [operations, , reload] = useLoad(() => api.listOperations(portfolio.id), [portfolio.id]);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [open, setOpen] = useState<string | null>(null);

  if (operations.state === "loading") return <Status variant="list">Cargando historial…</Status>;
  if (operations.state === "error") return <ErrorBox message={operations.message} onRetry={reload} />;
  if (operations.data.length === 0) {
    return (
      <EmptyState
        title="Todavía no hay operaciones"
        actions={[
          { href: "/tenencias/nueva/", label: "Cargar una tenencia", primary: true },
          { href: "/tenencias/", label: "Ir a tenencias" },
        ]}
      >
        Acá vas a ver tus compras, las transferencias entre sedes y las ventas con su ganancia realizada.
      </EmptyState>
    );
  }

  const assets = [...new Map(operations.data.map((op) => [assetOf(op), op])).values()].sort((a, b) =>
    a.symbol.localeCompare(b.symbol),
  );
  const visible = operations.data.filter((op) => {
    const date = op.occurredAt.slice(0, 10);
    return (
      (!filters.kind || op.kind === filters.kind) &&
      (!filters.asset || assetOf(op) === filters.asset) &&
      (!filters.from || date >= filters.from) &&
      (!filters.to || date <= filters.to)
    );
  });
  const set = <K extends keyof Filters>(key: K) => (value: Filters[K]) => setFilters((f) => ({ ...f, [key]: value }));
  const filtered = Object.values(filters).some(Boolean);
  const control =
    "rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700";

  return (
    <>
      <RealizedGains
        operations={operations.data}
        currency={portfolio.baseCurrency}
        portfolioName={portfolio.name}
        onPick={(year, asset) => {
          setFilters({ kind: "sale", asset, from: `${year}-01-01`, to: `${year}-12-31` });
          setOpen(null);
          requestAnimationFrame(() => document.getElementById("operations")?.scrollIntoView({ behavior: "smooth" }));
        }}
      />

      <h2 id="operations" className="mt-10 text-sm font-semibold">
        Operaciones
      </h2>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-xs text-neutral-500">
          Tipo
          <select value={filters.kind} onChange={(e) => set("kind")(e.target.value as Filters["kind"])} className={`mt-1 block ${control}`}>
            <option value="">Todas</option>
            <option value="purchase">Compras</option>
            <option value="transfer">Transferencias</option>
            <option value="sale">Ventas</option>
          </select>
        </label>
        <label className="text-xs text-neutral-500">
          Activo
          <select value={filters.asset} onChange={(e) => set("asset")(e.target.value)} className={`mt-1 block ${control}`}>
            <option value="">Todos</option>
            {assets.map((op) => (
              <option key={assetOf(op)} value={assetOf(op)}>
                {op.symbol}
                {op.assetClass ? ` · ${assetClassLabel(op.assetClass)}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-neutral-500">
          Desde
          <input type="date" value={filters.from} onChange={(e) => set("from")(e.target.value)} className={`mt-1 block ${control}`} />
        </label>
        <label className="text-xs text-neutral-500">
          Hasta
          <input type="date" value={filters.to} onChange={(e) => set("to")(e.target.value)} className={`mt-1 block ${control}`} />
        </label>
        {filtered && (
          <button type="button" onClick={() => setFilters(NO_FILTERS)} className="pb-2 text-sm text-neutral-500 underline">
            Limpiar filtros
          </button>
        )}
      </div>

      <div className="mt-4 overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
            <tr>
              <th className="px-4 py-2.5">Fecha</th>
              <th className="px-4 py-2.5">Tipo</th>
              <th className="px-4 py-2.5">Activo</th>
              <th className="px-4 py-2.5 text-right">Cantidad</th>
              <th className="px-4 py-2.5">Detalle</th>
              <th className="px-4 py-2.5 text-right">Monto</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {visible.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-neutral-500">
                  Ninguna operación coincide con los filtros.
                </td>
              </tr>
            )}
            {visible.map((op) => {
              const key = `${op.kind}:${op.id}`;
              const expanded = open === key;
              return (
                <Row
                  key={key}
                  op={op}
                  currency={portfolio.baseCurrency}
                  expanded={expanded}
                  onToggle={() => setOpen(expanded ? null : key)}
                />
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-neutral-500">
        {visible.length} de {operations.data.length} operaciones. Las compras son los lotes cargados, con la cantidad original.
      </p>
    </>
  );
}

// Ganancias realizadas por año (tarea 5.6): totales del año, una fila por
// activo (clic = ver esas ventas abajo) y exportación a CSV.
function RealizedGains({
  operations,
  currency,
  portfolioName,
  onPick,
}: {
  operations: Operation[];
  currency: string;
  portfolioName: string;
  onPick: (year: string, asset: string) => void;
}) {
  const years = gainsByYear(operations);
  const [chosen, setChosen] = useState<string | null>(null);
  const summary = years.find((y) => y.year === chosen) ?? years[0];
  if (!summary) return null;

  function download() {
    const csv = gainsCsv(summary!.year, operations, currency);
    const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `ganancias-${summary!.year}-${portfolioName.replace(/[^\w-]+/g, "_")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const tone = (v: string) =>
    Number(v) > 0 ? "text-emerald-700 dark:text-emerald-400" : Number(v) < 0 ? "text-red-700 dark:text-red-400" : "";

  return (
    <section aria-labelledby="gains-title" className="mt-6 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 id="gains-title" className="text-sm font-semibold">
            Ganancias realizadas
          </h2>
          <select
            value={summary.year}
            onChange={(e) => setChosen(e.target.value)}
            aria-label="Año"
            className="rounded-md border border-neutral-300 bg-transparent px-2 py-1 text-sm dark:border-neutral-700"
          >
            {years.map((y) => (
              <option key={y.year} value={y.year}>
                {y.year}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={download}
          className="rounded-md border border-neutral-300 px-3 py-1.5 text-[13px] font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-900"
        >
          Exportar CSV
        </button>
      </div>

      <dl className="mt-4 grid gap-3 sm:grid-cols-4">
        <Item label="Ventas">{summary.sales}</Item>
        <Item label="Ingresos">{money(summary.proceeds, currency)}</Item>
        <Item label="Costo base">{money(summary.costBasis, currency)}</Item>
        <Item label="Ganancia realizada">
          <span className={`font-semibold ${tone(summary.realizedGain)}`}>{signedMoney(summary.realizedGain, currency)}</span>
        </Item>
      </dl>

      <div className="-mx-5 mt-4 overflow-x-auto px-5">
        <table className="w-full min-w-[480px] text-left text-sm">
          <thead className="text-neutral-500">
            <tr>
              <th className="py-1.5">Activo</th>
              <th className="py-1.5 text-right">Ventas</th>
              <th className="hidden py-1.5 text-right sm:table-cell">Cantidad</th>
              <th className="py-1.5 text-right">Ingresos</th>
              <th className="hidden py-1.5 text-right sm:table-cell">Costo</th>
              <th className="py-1.5 text-right">Ganancia</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {summary.assets.map((a) => (
              <tr
                key={`${a.assetClass}:${a.symbol}`}
                tabIndex={0}
                onClick={() => onPick(summary.year, `${a.assetClass ?? ""}:${a.symbol}`)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onPick(summary.year, `${a.assetClass ?? ""}:${a.symbol}`);
                  }
                }}
                title={`Ver las ventas de ${a.symbol} en ${summary.year}`}
                className="cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-900"
              >
                <td className="py-2">
                  <span className="font-medium">{a.symbol}</span>{" "}
                  {a.assetClass && <span className="text-xs text-neutral-500">{assetClassLabel(a.assetClass)}</span>}
                </td>
                <td className="py-2 text-right tabular-nums">{a.sales}</td>
                <td className="hidden py-2 text-right tabular-nums sm:table-cell">{quantity(a.quantity)}</td>
                <td className="py-2 text-right tabular-nums">{money(a.proceeds, currency)}</td>
                <td className="hidden py-2 text-right tabular-nums sm:table-cell">{money(a.costBasis, currency)}</td>
                <td className={`py-2 text-right tabular-nums ${tone(a.realizedGain)}`}>{signedMoney(a.realizedGain, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-neutral-500">
        Montos en {currency} según el método de costo de cada venta. Es una ayuda para la declaración, no un cálculo impositivo.
      </p>
    </section>
  );
}

function Row({ op, currency, expanded, onToggle }: { op: Operation; currency: string; expanded: boolean; onToggle: () => void }) {
  return (
    <>
      {/* La fila entera es clickeable con el mouse; para teclado y lectores de
          pantalla el control es el botón de la columna Tipo (aria-expanded no
          está permitido en una fila de tabla). */}
      <tr onClick={onToggle} className="cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-900">
        <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{day(op.occurredAt)}</td>
        <td className="px-4 py-2.5">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            className="inline-flex items-center gap-1 text-left"
          >
            <span className="text-neutral-500" aria-hidden>
              {expanded ? "▾" : "▸"}
            </span>
            {KIND_LABEL[op.kind]}
          </button>
        </td>
        <td className="px-4 py-2.5">
          <span className="font-medium">{op.symbol}</span>{" "}
          {op.assetClass && <span className="text-xs text-neutral-500">{assetClassLabel(op.assetClass)}</span>}
        </td>
        <td className="px-4 py-2.5 text-right tabular-nums">{quantity(op.quantity)}</td>
        <td className="px-4 py-2.5 text-neutral-500">{summary(op)}</td>
        <td className="px-4 py-2.5 text-right tabular-nums">{amount(op, currency)}</td>
      </tr>
      {expanded && (
        <tr className="bg-neutral-50 dark:bg-neutral-900/50">
          <td colSpan={6} className="px-4 py-4">
            <Detail op={op} currency={currency} />
          </td>
        </tr>
      )}
    </>
  );
}

function summary(op: Operation): string {
  if (op.kind === "purchase") return op.sourceName;
  if (op.kind === "transfer") return `${op.fromSourceName} → ${op.toSourceName}`;
  return `${op.method.toUpperCase()} · ${op.lots.length} ${op.lots.length === 1 ? "lote" : "lotes"}`;
}

function amount(op: Operation, currency: string): React.ReactNode {
  if (op.kind === "purchase") {
    return op.unitCost === null ? <span className="text-neutral-500">Sin costo</span> : money(mul(op.quantity, op.unitCost), currency);
  }
  if (op.kind === "transfer") return <span className="text-neutral-500">—</span>;
  const gain = Number(op.realizedGain);
  return (
    <span>
      {money(op.proceeds, currency)}
      <span className={`block text-xs ${gain > 0 ? "text-emerald-700 dark:text-emerald-400" : gain < 0 ? "text-red-700 dark:text-red-400" : "text-neutral-500"}`}>
        {signedMoney(op.realizedGain, currency)}
      </span>
    </span>
  );
}

// Solo para mostrar el total de una compra; el backend no lo devuelve.
function mul(a: string, b: string): string {
  return String(Number(a) * Number(b));
}

const LINK = "font-medium text-emerald-700 hover:underline dark:text-emerald-400";

function Detail({ op, currency }: { op: Operation; currency: string }) {
  const assetHref = op.assetClass ? `/tenencias/?activo=${encodeURIComponent(positionKey({ assetClass: op.assetClass, symbol: op.symbol }))}` : "/tenencias/";
  if (op.kind === "purchase") {
    return (
      <dl className="grid gap-3 text-sm sm:grid-cols-4">
        <Item label="Sede">
          <Link href={`/tenencias/?sede=${encodeURIComponent(op.sourceName)}`} className={LINK}>
            {op.sourceName}
          </Link>{" "}
          <span className="text-xs text-neutral-500">{sourceTypeLabel(op.sourceType)}</span>
        </Item>
        <Item label="Costo por unidad">{op.unitCost === null ? "Sin costo base" : money(op.unitCost, currency)}</Item>
        <Item label="Queda en el lote">{quantity(op.remaining)}</Item>
        <Item label="Lote">
          <Link href={`/tenencias/?lote=${encodeURIComponent(op.holdingId)}`} className={LINK}>
            Ver en tenencias
          </Link>
        </Item>
      </dl>
    );
  }
  if (op.kind === "transfer") {
    return (
      <dl className="grid gap-3 text-sm sm:grid-cols-3">
        <Item label="Desde">
          <Link href={`/tenencias/?sede=${encodeURIComponent(op.fromSourceName)}`} className={LINK}>
            {op.fromSourceName}
          </Link>
        </Item>
        <Item label="Hacia">
          <Link href={`/tenencias/?sede=${encodeURIComponent(op.toSourceName)}`} className={LINK}>
            {op.toSourceName}
          </Link>
        </Item>
        <Item label="Activo">
          <Link href={assetHref} className={LINK}>
            Ver {op.symbol} en tenencias
          </Link>
        </Item>
      </dl>
    );
  }
  return (
    <div className="text-sm">
      <dl className="grid gap-3 sm:grid-cols-4">
        <Item label="Precio de venta">{money(op.salePrice, currency)}</Item>
        <Item label="Ingreso">{money(op.proceeds, currency)}</Item>
        <Item label="Costo base">{money(op.costBasis, currency)}</Item>
        <Item label="Ganancia realizada">{signedMoney(op.realizedGain, currency)}</Item>
      </dl>
      <p className="mt-4 text-xs text-neutral-500">Lotes consumidos ({op.method.toUpperCase()})</p>
      <ul className="mt-1 divide-y divide-neutral-200 dark:divide-neutral-800">
        {op.lots.map((l, i) => (
          <li key={`${l.holdingId}-${i}`} className="flex flex-wrap justify-between gap-2 py-1.5">
            <Link href={`/tenencias/?lote=${encodeURIComponent(l.holdingId)}`} className={LINK}>
              {l.sourceName}
              {l.acquiredAt ? ` · comprado el ${day(l.acquiredAt)}` : ""}
            </Link>
            <span className="tabular-nums text-neutral-500">
              {quantity(l.quantity)} a {money(l.unitCost, currency)} · costo {money(l.cost, currency)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
