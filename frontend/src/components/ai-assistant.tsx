"use client";

// Asistente IA del dashboard: el insight y el chat en una sola tarjeta, con
// dos pestañas. Usan la misma clave de IA del usuario y los mismos datos del
// portfolio. Las dos pestañas quedan montadas: al cambiar de pestaña no se
// pierde la conversación.

import { useRef, useState, type KeyboardEvent } from "react";
import { InsightPanel } from "@/components/insight-card";
import { type ChatHandle, PortfolioChat } from "@/components/portfolio-chat";

type Tab = "resumen" | "preguntar";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "resumen", label: "Resumen" },
  { id: "preguntar", label: "Preguntar" },
];

export function AiAssistant({ portfolioId }: { portfolioId: string }) {
  const [tab, setTab] = useState<Tab>("resumen");
  const chat = useRef<ChatHandle>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ resumen: null, preguntar: null });

  function askFromSummary(question: string) {
    setTab("preguntar");
    chat.current?.ask(question);
  }

  // Flechas izquierda/derecha para cambiar de pestaña (patrón ARIA de tabs).
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next: Tab = tab === "resumen" ? "preguntar" : "resumen";
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <section aria-labelledby="assistant-title" className="mt-6 rounded-lg border border-neutral-200 p-5 sm:p-6 dark:border-neutral-800">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="assistant-title" className="flex items-center gap-2 text-lg font-bold">
          <span aria-hidden className="grid h-8 w-8 place-items-center rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
            </svg>
          </span>
          Asistente IA
        </h2>
        {/* Pestañas en un control segmentado; en el celular ocupan todo el ancho. */}
        <div
          role="tablist"
          aria-label="Asistente IA"
          onKeyDown={onKeyDown}
          className="grid w-full grid-cols-2 rounded-full bg-neutral-100 p-1 sm:w-auto dark:bg-neutral-900"
        >
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[t.id] = el;
                }}
                type="button"
                role="tab"
                id={`assistant-tab-${t.id}`}
                aria-selected={active}
                aria-controls={`assistant-panel-${t.id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => setTab(t.id)}
                className={`rounded-full px-5 py-1.5 text-sm font-semibold ${
                  active
                    ? "bg-surface text-neutral-900 shadow-sm dark:text-neutral-100"
                    : "text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        role="tabpanel"
        id="assistant-panel-resumen"
        aria-labelledby="assistant-tab-resumen"
        hidden={tab !== "resumen"}
        className="mt-5 animate-fade"
      >
        <InsightPanel portfolioId={portfolioId} onAsk={askFromSummary} />
      </div>
      <div
        role="tabpanel"
        id="assistant-panel-preguntar"
        aria-labelledby="assistant-tab-preguntar"
        hidden={tab !== "preguntar"}
        className="mt-5 animate-fade"
      >
        <PortfolioChat ref={chat} portfolioId={portfolioId} />
      </div>
    </section>
  );
}
