"use client";

// Onboarding y estados vacíos (issue #112).
// - EmptyState: lo que se ve cuando una pantalla no tiene datos, siempre con
//   una acción para salir de ahí.
// - GettingStarted: lista de primeros pasos en el dashboard. Cada paso es un
//   link, se marca solo cuando ya está hecho y la lista se puede cerrar.

import Link from "next/link";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/use-load";

export interface EmptyAction {
  href: string;
  label: string;
  primary?: boolean;
}

export function EmptyState({ title, children, actions }: { title: string; children: ReactNode; actions: EmptyAction[] }) {
  return (
    <section className="mx-auto mt-10 max-w-lg rounded-lg border border-dashed border-neutral-300 px-6 py-12 text-center dark:border-neutral-700">
      {/* Ilustración simple: el ícono de la app sobre un círculo. */}
      <span aria-hidden className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 17l6-6 4 4 8-8" />
          <path d="M14 7h7v7" />
        </svg>
      </span>
      <h2 className="text-xl font-bold">{title}</h2>
      <div className="mt-2 text-sm text-neutral-500">{children}</div>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {actions.map((a) => (
          <Link
            key={a.href}
            href={a.href}
            className={
              a.primary
                ? "rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
                : "rounded-full bg-neutral-100 px-5 py-2.5 text-sm font-medium hover:bg-neutral-200 dark:bg-neutral-900 dark:hover:bg-neutral-800"
            }
          >
            {a.label}
          </Link>
        ))}
      </div>
    </section>
  );
}

// ---------- Primeros pasos ----------

const dismissKey = (portfolioId: string) => `stonksview-onboarding-${portfolioId}`;
const subscribe = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
};

async function loadProgress(portfolioId: string) {
  // Cada consulta que falle cuenta como "no hecho": la lista nunca rompe el dashboard.
  const [alerts, insight, snapshots] = await Promise.all([
    api.listAlerts(portfolioId).catch(() => []),
    api.latestInsight(portfolioId).catch(() => null),
    api.listSnapshots(portfolioId).catch(() => []),
  ]);
  return { alerts: alerts.length > 0, insight: insight !== null, snapshot: snapshots.length > 0 };
}

export function GettingStarted({ portfolioId, hasHoldings }: { portfolioId: string; hasHoldings: boolean }) {
  const dismissed = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(dismissKey(portfolioId)) === "1",
    () => true,
  );
  const [closed, setClosed] = useState(false);
  if (dismissed || closed) return null;
  return (
    <Checklist
      portfolioId={portfolioId}
      hasHoldings={hasHoldings}
      onClose={() => {
        localStorage.setItem(dismissKey(portfolioId), "1");
        setClosed(true);
      }}
    />
  );
}

function Checklist({ portfolioId, hasHoldings, onClose }: { portfolioId: string; hasHoldings: boolean; onClose: () => void }) {
  const [progress] = useLoad(() => loadProgress(portfolioId), [portfolioId]);
  if (progress.state !== "ready") return null;

  const steps = [
    { done: hasHoldings, label: "Cargá tu primera tenencia", hint: "A mano o importando un CSV.", href: "/tenencias/nueva/" },
    { done: progress.data.alerts, label: "Creá una alerta de precio", hint: "Te avisamos por push cuando se cumpla.", href: "/alertas/" },
    { done: progress.data.insight, label: "Generá un insight con IA", hint: "Un resumen de tu cartera en lenguaje simple.", href: "#insight-title" },
    { done: progress.data.snapshot, label: "Guardá una foto del patrimonio", hint: "Para ver cómo evoluciona.", href: "#evolution-title" },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;

  return (
    <section aria-labelledby="getting-started" className="mt-6 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="getting-started" className="text-sm font-semibold">
            Primeros pasos
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500">
            {done} de {steps.length} hechos
          </p>
        </div>
        <button type="button" onClick={onClose} className="text-xs text-neutral-500 hover:underline">
          Ocultar
        </button>
      </div>
      <div className="mt-3 h-1 rounded-full bg-neutral-100 dark:bg-neutral-800" aria-hidden>
        <div className="h-1 rounded-full bg-emerald-600" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2">
        {steps.map((s, i) => (
          <li key={s.label}>
            <Link
              href={s.href}
              aria-disabled={s.done}
              className={`flex items-start gap-3 rounded-md border px-3 py-2.5 text-sm ${
                s.done
                  ? "border-transparent text-neutral-500"
                  : "border-neutral-200 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-900"
              }`}
            >
              <span
                aria-hidden
                className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${
                  s.done ? "bg-emerald-600 text-white" : "border border-neutral-300 dark:border-neutral-700"
                }`}
              >
                {s.done ? "✓" : i + 1}
              </span>
              <span>
                <span className={`block font-medium ${s.done ? "line-through" : ""}`}>{s.label}</span>
                <span className="block text-xs text-neutral-500">{s.hint}</span>
              </span>
              <span className="sr-only">{s.done ? "(hecho)" : "(pendiente)"}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
