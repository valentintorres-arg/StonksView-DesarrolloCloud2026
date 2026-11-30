"use client";

import { useState, type FormEvent } from "react";
import { ErrorBox, Status } from "@/components/feedback";
import { PortfolioGate } from "@/components/portfolio-gate";
import { type Dashboard, type Snapshot } from "@/lib/api";
import { day, money, percent, signedMoney } from "@/lib/format";
import {
  clearSavingsGoal,
  computeGoalProgress,
  loadSavingsGoal,
  parseGoalAmount,
  saveSavingsGoal,
  type GoalPaceStatus,
  type SavingsGoal,
} from "@/lib/savings-goal";
import { errorMessage, useLoad } from "@/lib/use-load";
import { api } from "@/lib/api";

function defaultTargetDate(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 6);
  return d.toISOString().slice(0, 10);
}

function statusBadge(status: GoalPaceStatus): { label: string; className: string } {
  switch (status) {
    case "achieved":
      return {
        label: "Meta alcanzada",
        className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
      };
    case "on_track":
      return {
        label: "En ritmo",
        className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
      };
    case "behind":
      return {
        label: "Por debajo del ritmo",
        className: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
      };
    case "negative_pace":
      return {
        label: "Ritmo negativo",
        className: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300",
      };
    case "past_target":
      return {
        label: "Fecha vencida",
        className: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
      };
    default:
      return {
        label: "Sin proyección aún",
        className: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300",
      };
  }
}

export function SavingsGoalSection({
  portfolioId,
  currentTotal,
  currency,
}: {
  portfolioId: string;
  currentTotal: string;
  currency: string;
}) {
  const [snapshotsState] = useLoad<Snapshot[]>(() => api.listSnapshots(portfolioId), [portfolioId]);
  const [goal, setGoal] = useState<SavingsGoal | null>(() => loadSavingsGoal(portfolioId));
  const [editing, setEditing] = useState<boolean>(() => loadSavingsGoal(portfolioId) === null);

  const [amountInput, setAmountInput] = useState<string>(() => goal?.targetAmount ?? "");
  const [dateInput, setDateInput] = useState<string>(() => goal?.targetDate ?? defaultTargetDate());
  const [formError, setFormError] = useState<string | null>(null);

  function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    const parsedAmount = parseGoalAmount(amountInput);
    if (!parsedAmount) {
      setFormError("Ingresá un monto objetivo mayor a 0.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
      setFormError("Seleccioná una fecha objetivo válida.");
      return;
    }

    const nextGoal: SavingsGoal = {
      targetAmount: parsedAmount,
      targetDate: dateInput,
      updatedAt: new Date().toISOString(),
    };
    try {
      saveSavingsGoal(portfolioId, nextGoal);
      setGoal(nextGoal);
      setEditing(false);
    } catch (err) {
      setFormError(errorMessage(err));
    }
  }

  function handleClear() {
    clearSavingsGoal(portfolioId);
    setGoal(null);
    setAmountInput("");
    setDateInput(defaultTargetDate());
    setFormError(null);
    setEditing(true);
  }

  const snapshots = snapshotsState.state === "ready" ? snapshotsState.data : [];
  const progress = goal ? computeGoalProgress({ currentTotal, goal, snapshots }) : null;
  const badge = progress ? statusBadge(progress.status) : null;

  return (
    <section
      aria-labelledby="savings-goal-title"
      className="mt-8 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="savings-goal-title" className="text-sm font-semibold">
              Meta de ahorro
            </h2>
            {badge && !editing && (
              <span className={`rounded px-2 py-0.5 text-xs font-medium ${badge.className}`}>{badge.label}</span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-neutral-500">
            Objetivo de patrimonio con fecha y proyección calculada a partir del ritmo de tus fotos guardadas.
          </p>
        </div>

        {goal && !editing && (
          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => {
                setAmountInput(goal.targetAmount);
                setDateInput(goal.targetDate);
                setFormError(null);
                setEditing(true);
              }}
              className="cursor-pointer font-medium text-emerald-700 hover:underline dark:text-emerald-400"
            >
              Editar meta
            </button>
            <button
              type="button"
              onClick={handleClear}
              className="cursor-pointer text-neutral-500 hover:text-red-700 hover:underline dark:hover:text-red-400"
            >
              Quitar
            </button>
          </div>
        )}
      </div>

      {editing || !goal || !progress ? (
        <form onSubmit={handleSave} className="mt-4 flex flex-wrap items-end gap-3">
          <div className="min-w-[180px] flex-1">
            <label htmlFor="goal-amount" className="block text-xs text-neutral-500">
              Monto objetivo ({currency})
            </label>
            <input
              id="goal-amount"
              type="text"
              inputMode="decimal"
              placeholder="Ej. 50000"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm tabular-nums dark:border-neutral-700"
            />
          </div>

          <div className="min-w-[170px]">
            <label htmlFor="goal-date" className="block text-xs text-neutral-500">
              Fecha objetivo
            </label>
            <input
              id="goal-date"
              type="date"
              value={dateInput}
              onChange={(e) => setDateInput(e.target.value)}
              className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="cursor-pointer rounded-md bg-emerald-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              Guardar meta
            </button>
            {goal && (
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setEditing(false);
                }}
                className="cursor-pointer rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-900"
              >
                Cancelar
              </button>
            )}
          </div>

          {formError && (
            <p role="alert" className="w-full text-xs text-red-700 dark:text-red-300">
              {formError}
            </p>
          )}
        </form>
      ) : (
        <div className="mt-4 space-y-4">
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="tabular-nums">
                <strong className="font-semibold">{money(progress.currentValue, currency)}</strong>{" "}
                <span className="text-neutral-500">
                  de {money(progress.targetValue, currency)} (objetivo al {day(goal.targetDate)})
                </span>
              </span>
              <span className="font-semibold tabular-nums">{percent(progress.progressPercent)}</span>
            </div>
            <div className="mt-2 h-2.5 rounded-full bg-neutral-100 dark:bg-neutral-800" aria-hidden>
              <div
                className="h-2.5 rounded-full bg-emerald-600 dark:bg-emerald-500"
                style={{ width: `${Math.min(100, Math.max(0, Number(progress.progressPercent)))}%` }}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-md border border-neutral-200 px-4 py-3 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">Faltante y tiempo</p>
              <p className="mt-1 text-base font-semibold tabular-nums">
                {progress.status === "achieved" ? "Completada" : money(progress.remainingValue, currency)}
              </p>
              <p className="mt-0.5 text-xs text-neutral-500">
                {progress.status === "achieved"
                  ? "Superaste el objetivo"
                  : progress.daysRemaining === 0
                    ? "Vence hoy"
                    : `${progress.daysRemaining} días restantes`}
                {progress.requiredPerMonth && progress.status !== "achieved"
                  ? ` · ${money(progress.requiredPerMonth, currency)}/mes req.`
                  : ""}
              </p>
            </div>

            <div className="rounded-md border border-neutral-200 px-4 py-3 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">Ritmo según fotos ({progress.snapshotCount})</p>
              <p className="mt-1 text-base font-semibold tabular-nums">
                {progress.pacePerMonth === null
                  ? "Requiere fotos de al menos 2 días distintos"
                  : `Promedio diario: ${signedMoney(progress.pacePerDay ?? "0", currency)}`}
              </p>
              <p className="mt-0.5 text-xs text-neutral-500">
                {progress.snapshotCount < 2
                  ? "Guardá al menos 2 fotos para calcular ritmo"
                  : `Promedio diario: ${signedMoney(progress.pacePerDay ?? "0", currency)}`}
              </p>
            </div>

            <div className="rounded-md border border-neutral-200 px-4 py-3 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">Proyección a fecha meta</p>
              <p className="mt-1 text-base font-semibold tabular-nums">
                {progress.projectedValueAtTarget ? money(progress.projectedValueAtTarget, currency) : "—"}
              </p>
              <p className="mt-0.5 text-xs text-neutral-500">
                {progress.estimatedCompletionDate
                  ? `Ritmo actual alcanzaría el ${day(progress.estimatedCompletionDate)}`
                  : "Se estima con ritmo positivo en días distintos"}
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

// Pantalla "Objetivo de ahorro" (sección propia, antes estaba en el
// dashboard): carga el patrimonio actual del portfolio y muestra la meta.
export function SavingsGoalScreen() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 lg:py-10">
      <h1 className="text-2xl font-bold">Objetivo de ahorro</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Definí cuánto querés alcanzar y para cuándo, y seguí si vas en ritmo según la evolución de tu patrimonio.
      </p>
      <PortfolioGate>{(portfolio) => <GoalWithTotal key={portfolio.id} portfolioId={portfolio.id} />}</PortfolioGate>
    </div>
  );
}

function GoalWithTotal({ portfolioId }: { portfolioId: string }) {
  const [dashboard, , reload] = useLoad<Dashboard>(() => api.dashboard(portfolioId), [portfolioId]);
  if (dashboard.state === "loading") return <Status variant="form">Cargando tu patrimonio…</Status>;
  if (dashboard.state === "error") return <ErrorBox message={dashboard.message} onRetry={reload} />;
  return (
    <SavingsGoalSection
      portfolioId={portfolioId}
      currentTotal={dashboard.data.metrics.totalValue}
      currency={dashboard.data.portfolio.baseCurrency}
    />
  );
}
