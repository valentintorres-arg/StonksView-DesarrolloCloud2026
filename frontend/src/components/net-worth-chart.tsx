"use client";

// Evolución del patrimonio (tarea 5.3, issue #84). Cada punto es una foto
// guardada en `snapshots` (POST /portfolios/{id}/snapshots), con el valor y el
// costo que calculó el backend en ese momento. Dos series: patrimonio (línea
// llena) y costo (punteada); la distancia entre las dos es la ganancia no
// realizada. Cada punto se puede elegir para ver el detalle de esa foto.

import { useState } from "react";
import { ErrorBox, Skeleton } from "@/components/feedback";
import { IndexComparison } from "@/components/index-comparison";
import { api, type Snapshot } from "@/lib/api";
import { assetClassLabel, dateTime, money, quantity, signedMoney } from "@/lib/format";
import { errorMessage, useLoad } from "@/lib/use-load";

const W = 720;
const H = 220;
const PAD = { top: 12, right: 12, bottom: 24, left: 12 };

export function NetWorthChart({ portfolioId, currency }: { portfolioId: string; currency: string }) {
  const [snapshots, setSnapshots, reload] = useLoad(() => api.listSnapshots(portfolioId), [portfolioId]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  async function save() {
    if (snapshots.state !== "ready") return;
    setSaving(true);
    setSaveError(null);
    try {
      const snapshot = await api.createSnapshot(portfolioId);
      setSnapshots({ state: "ready", data: [...snapshots.data, snapshot] });
      setSelectedId(snapshot.id);
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="evolution-title" className="mt-6 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="evolution-title" className="text-sm font-semibold">
            Evolución del patrimonio
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500">Cada punto es una foto guardada. Elegí uno para ver su detalle.</p>
        </div>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || snapshots.state !== "ready"}
          className="rounded-md border border-neutral-300 px-3 py-1.5 text-[13px] font-medium hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-neutral-700 dark:hover:bg-neutral-900"
        >
          {saving ? "Guardando…" : "Guardar foto de hoy"}
        </button>
      </div>
      {saveError && (
        <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
          {saveError}
        </p>
      )}

      {snapshots.state === "loading" && (
        <div role="status" className="mt-4">
          <span className="sr-only">Cargando fotos…</span>
          <Skeleton className="h-48 w-full rounded-lg" />
        </div>
      )}
      {snapshots.state === "error" && <ErrorBox message={snapshots.message} onRetry={reload} />}
      {snapshots.state === "ready" && (
        <Body
          snapshots={snapshots.data}
          currency={currency}
          selected={snapshots.data.find((s) => s.id === selectedId) ?? snapshots.data.at(-1) ?? null}
          onSelect={setSelectedId}
        />
      )}
    </section>
  );
}

function Body({
  snapshots,
  currency,
  selected,
  onSelect,
}: {
  snapshots: Snapshot[];
  currency: string;
  selected: Snapshot | null;
  onSelect: (id: string) => void;
}) {
  if (snapshots.length === 0) {
    return (
      <p className="mt-6 text-sm text-neutral-500">
        Todavía no hay fotos. Guardá una hoy y otra más adelante para ver cómo cambia tu patrimonio.
      </p>
    );
  }
  return (
    <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div>
        {snapshots.length === 1 ? (
          <p className="text-sm text-neutral-500">Hay una sola foto: con la próxima se dibuja la evolución.</p>
        ) : (
          <Chart snapshots={snapshots} currency={currency} selectedId={selected?.id ?? null} onSelect={onSelect} />
        )}
      </div>
      {selected && <Detail snapshot={selected} currency={currency} />}
      {snapshots.length > 1 && (
        <div className="lg:col-span-2">
          <IndexComparison snapshots={snapshots} />
        </div>
      )}
    </div>
  );
}

function Chart({
  snapshots,
  currency,
  selectedId,
  onSelect,
}: {
  snapshots: Snapshot[];
  currency: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const times = snapshots.map((s) => Date.parse(s.createdAt));
  const values = snapshots.flatMap((s) => [Number(s.totalValue), Number(s.totalCostBasis)]);
  const [t0, t1] = [Math.min(...times), Math.max(...times)];
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const span = max - min || Math.abs(max) || 1;
  const [lo, hi] = [min - span * 0.08, max + span * 0.08];

  const x = (t: number) => PAD.left + ((t - t0) / (t1 - t0 || 1)) * (W - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom);
  const line = (pick: (s: Snapshot) => string) =>
    snapshots.map((s, i) => `${i ? "L" : "M"}${x(times[i]!).toFixed(1)},${y(Number(pick(s))).toFixed(1)}`).join(" ");

  return (
    <figure>
      <div className="flex flex-wrap gap-4 text-xs text-neutral-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-emerald-600 dark:bg-emerald-400" aria-hidden /> Patrimonio
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0 w-4 border-t border-dashed border-neutral-500" aria-hidden /> Costo
        </span>
        <span className="ml-auto tabular-nums">
          {money(String(max), currency)} máx. · {money(String(min), currency)} mín.
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 h-auto w-full overflow-visible" role="group" aria-label="Gráfico de evolución del patrimonio: elegí un punto para ver su foto">
        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1={PAD.left}
            x2={W - PAD.right}
            y1={PAD.top + f * (H - PAD.top - PAD.bottom)}
            y2={PAD.top + f * (H - PAD.top - PAD.bottom)}
            className="stroke-neutral-200 dark:stroke-neutral-800"
            strokeWidth="1"
          />
        ))}
        <path d={line((s) => s.totalCostBasis)} fill="none" className="stroke-neutral-500" strokeWidth="1.5" strokeDasharray="4 4" />
        <path d={line((s) => s.totalValue)} fill="none" className="stroke-emerald-600 dark:stroke-emerald-400" strokeWidth="2" />
        {snapshots.map((s, i) => {
          const active = s.id === selectedId;
          return (
            <g
              key={s.id}
              role="button"
              tabIndex={0}
              aria-label={`Foto del ${dateTime(s.createdAt)}: ${money(s.totalValue, currency)}`}
              aria-pressed={active}
              onClick={() => onSelect(s.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(s.id);
                }
              }}
              className="cursor-pointer outline-none [&:focus-visible>circle:last-child]:stroke-emerald-500"
            >
              <title>{`${dateTime(s.createdAt)} · ${money(s.totalValue, currency)}`}</title>
              <circle cx={x(times[i]!)} cy={y(Number(s.totalValue))} r="12" fill="transparent" />
              <circle
                cx={x(times[i]!)}
                cy={y(Number(s.totalValue))}
                r={active ? 5 : 3.5}
                strokeWidth="2"
                className={active ? "fill-emerald-600 stroke-surface dark:fill-emerald-400" : "fill-surface stroke-emerald-600 dark:stroke-emerald-400"}
              />
            </g>
          );
        })}
        <text x={PAD.left} y={H - 4} className="fill-neutral-500 text-[11px]">
          {dateTime(snapshots[0]!.createdAt)}
        </text>
        <text x={W - PAD.right} y={H - 4} textAnchor="end" className="fill-neutral-500 text-[11px]">
          {dateTime(snapshots.at(-1)!.createdAt)}
        </text>
      </svg>
    </figure>
  );
}

function Detail({ snapshot, currency }: { snapshot: Snapshot; currency: string }) {
  const gain = String(Number(snapshot.totalValue) - Number(snapshot.totalCostBasis));
  return (
    <div className="text-sm" aria-live="polite">
      <p className="text-xs text-neutral-500">
        Foto del {dateTime(snapshot.createdAt)}
        {snapshot.label ? ` · ${snapshot.label}` : ""}
      </p>
      <dl className="mt-2 grid grid-cols-3 gap-2">
        <div>
          <dt className="text-xs text-neutral-500">Patrimonio</dt>
          <dd className="font-semibold">{money(snapshot.totalValue, currency)}</dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Costo</dt>
          <dd className="font-semibold">{money(snapshot.totalCostBasis, currency)}</dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Ganancia</dt>
          <dd className="font-semibold">{signedMoney(gain, currency)}</dd>
        </div>
      </dl>
      <table className="mt-4 w-full text-left">
        <thead className="text-neutral-500">
          <tr>
            <th className="pb-1">Activo</th>
            <th className="pb-1 text-right">Cantidad</th>
            <th className="pb-1 text-right">Valor</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {snapshot.holdings.map((h) => (
            <tr key={`${h.assetClass}:${h.symbol}`}>
              <td className="py-1.5">
                {h.symbol} <span className="text-xs text-neutral-500">{assetClassLabel(h.assetClass)}</span>
              </td>
              <td className="py-1.5 text-right">{quantity(h.quantity)}</td>
              <td className="py-1.5 text-right">{h.value === null ? "Sin precio" : money(h.value, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
