"use client";

// Tarjeta del insight con IA (tarea 4.3, pantalla P3.1 de la spec). Muestra el
// último insight del portfolio y permite generar uno nuevo. Nada de lo que
// pase acá rompe el resto del dashboard (RN-34): un error de la API o de la
// IA se muestra dentro de la tarjeta.

import Link from "next/link";
import { useState } from "react";
import { InlineLoading } from "@/components/feedback";
import { api, ApiError, type Insight, needsLlmKey } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { errorMessage, useLoad } from "@/lib/use-load";

const UNAVAILABLE = "Insight no disponible por ahora.";
const KEY_NEEDED = "Para generar insights, cargá tu clave de IA (Groq o Gemini).";

export function InsightCard({ portfolioId }: { portfolioId: string }) {
  const [latest, setLatest, reload] = useLoad<Insight | null>(() => api.latestInsight(portfolioId), [portfolioId]);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  async function generate() {
    setPending(true);
    setProblem(null);
    try {
      setLatest({ state: "ready", data: await api.generateInsight(portfolioId) });
    } catch (error) {
      setProblem(generateError(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="insight-title" aria-busy={pending} className="mt-6 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="insight-title" className="font-semibold">
          Insight
        </h2>
        <button
          type="button"
          onClick={() => void generate()}
          disabled={pending || latest.state === "loading"}
          className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? "Generando…" : "Generar insight"}
        </button>
      </div>

      <div className="mt-3 text-sm" aria-live="polite">
        {pending ? (
          <div>
            <p className="text-neutral-500">Generando el insight a partir de tus métricas…</p>
            <InlineLoading label="Generando" lines={3} />
          </div>
        ) : latest.state === "loading" ? (
          <InlineLoading label="Cargando el último insight…" lines={3} className="" />
        ) : latest.state === "error" ? (
          <p className="text-neutral-500">
            No se pudo cargar el último insight.{" "}
            <button type="button" onClick={reload} className="font-semibold underline">
              Reintentar
            </button>
          </p>
        ) : (
          <InsightBody insight={latest.data} />
        )}
        {problem && !pending && (
          <p role="alert" className="mt-3 rounded-md border border-neutral-200 px-3 py-2 dark:border-neutral-800">
            {problem}
            {problem === KEY_NEEDED && (
              <>
                {" "}
                <Link href="/cuenta/" className="font-semibold underline">
                  Ir a Mi cuenta
                </Link>
              </>
            )}
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-neutral-500">Generado por IA a partir de tus datos. No es un consejo de inversión.</p>
        {latest.state === "ready" && latest.data && (
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            aria-expanded={showHistory}
            aria-controls="insight-history"
            className="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
          >
            {showHistory ? "Ocultar anteriores" : "Ver anteriores"}
          </button>
        )}
      </div>
      {showHistory && latest.state === "ready" && (
        // La key fuerza a recargar el historial cuando se genera uno nuevo.
        <InsightHistory key={latest.data?.id ?? "none"} portfolioId={portfolioId} />
      )}
    </section>
  );
}

// Historial de insights (tarea 5.9, issue #90): los guardados en
// ai_insights, del más nuevo al más viejo. Cada uno se abre para leerlo.
function InsightHistory({ portfolioId }: { portfolioId: string }) {
  const [history, , reload] = useLoad(() => api.listInsights(portfolioId), [portfolioId]);
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div id="insight-history" className="mt-4 border-t border-neutral-200 pt-4 dark:border-neutral-800">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Insights anteriores</h3>
      {history.state === "loading" && <InlineLoading label="Cargando el historial de insights…" className="mt-2" />}
      {history.state === "error" && (
        <p className="mt-2 text-sm text-neutral-500">
          No se pudo cargar el historial.{" "}
          <button type="button" onClick={reload} className="font-semibold underline">
            Reintentar
          </button>
        </p>
      )}
      {history.state === "ready" && (
        <ul className="mt-2 divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
          {history.data.map((insight, i) => {
            const key = insight.id ?? `${insight.createdAt}-${i}`;
            const expanded = open === key;
            const ok = insight.state === "ok" && insight.text;
            return (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => setOpen(expanded ? null : key)}
                  aria-expanded={expanded}
                  className="flex w-full items-start gap-3 py-2 text-left hover:bg-neutral-50 dark:hover:bg-neutral-900"
                >
                  <span aria-hidden className="mt-0.5 w-3 shrink-0 text-neutral-500">
                    {expanded ? "▾" : "▸"}
                  </span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums text-neutral-500">{dateTime(insight.createdAt)}</span>
                  <span className={`min-w-0 flex-1 ${expanded ? "" : "truncate"} ${ok ? "" : "text-neutral-500"}`}>
                    {ok ? insight.text : "No disponible (la IA no respondió)"}
                  </span>
                  {i === 0 && <span className="shrink-0 text-xs text-neutral-500">Último</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function InsightBody({ insight }: { insight: Insight | null }) {
  if (!insight) return <p className="text-neutral-500">Todavía no generaste ningún insight.</p>;
  const date = <p className="mt-1 text-xs text-neutral-500">{dateTime(insight.createdAt)}</p>;
  if (insight.state !== "ok" || !insight.text) {
    return (
      <div>
        <p className="text-neutral-500">{UNAVAILABLE} El resto del dashboard no se ve afectado; probá de nuevo más tarde.</p>
        {date}
      </div>
    );
  }
  return (
    <div>
      <p className="leading-relaxed">{insight.text}</p>
      {date}
    </div>
  );
}

function generateError(error: unknown): string {
  if (needsLlmKey(error)) return KEY_NEEDED;
  if (error instanceof ApiError) {
    if (error.status === 503) return error.message;
    if (error.status === 429) return "Alcanzaste el límite de insights de hoy.";
    // 422: sin tenencias valuadas; el mensaje de la API ya lo explica.
    if (error.status === 422) return error.message;
    if (error.status === 0 || error.status === 401) return errorMessage(error);
  }
  return UNAVAILABLE;
}
