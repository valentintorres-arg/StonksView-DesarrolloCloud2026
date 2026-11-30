"use client";

// Chat con IA sobre el portfolio (tarea 5.18, issue #99). Las respuestas
// salen solo de datos calculados por el backend; si la IA cita un número que
// no está en los datos, el backend la descarta y se avisa. La conversación
// no se guarda: dura lo que la pantalla.
//
// Acciones (tarea 5.41, issue #157): si el usuario pide hacer algo, el
// backend devuelve una propuesta ya validada. Se muestra con Confirmar /
// Cancelar y solo al confirmar se llama a la ruta del formulario equivalente.

import Link from "next/link";
import { useImperativeHandle, useRef, useState, type FormEvent, type Ref } from "react";
import { api, type ChatAction, type ChatTurn, needsLlmKey } from "@/lib/api";
import { errorMessage } from "@/lib/use-load";

const SUGGESTIONS = [
  "¿Cuánto gané este año con mis ventas?",
  "¿Qué activo pesa más en mi cartera?",
  "Avisame si BTC baja de 55000",
  "Guardá una foto del patrimonio",
];
const MAX_HISTORY = 6;

type ActionStatus = "pending" | "running" | "done" | "cancelled" | "error";

interface Message extends ChatTurn {
  state?: "ok" | "no_disponible" | "no_verificado" | "accion" | "error";
  action?: ChatAction;
  actionStatus?: ActionStatus;
  actionResult?: string;
  // El error fue por falta de clave de IA: se muestra el link a Mi cuenta.
  needsKey?: boolean;
}

// Dónde ver el resultado de cada acción.
const RESULT_LINK: Record<ChatAction["type"], { href: string; label: string }> = {
  alert: { href: "/alertas/", label: "Ver alertas" },
  sale: { href: "/historial/", label: "Ver historial" },
  transfer: { href: "/tenencias/", label: "Ver tenencias" },
  holding: { href: "/tenencias/", label: "Ver tenencias" },
  snapshot: { href: "/", label: "Ver evolución" },
  income: { href: "/cobros/", label: "Ver cobros" },
};

async function execute(portfolioId: string, action: ChatAction): Promise<string> {
  switch (action.type) {
    case "alert":
      await api.createAlert(portfolioId, action.payload);
      return "Listo, alerta creada.";
    case "sale":
      await api.createSale({ portfolioId, ...action.payload });
      return "Listo, venta registrada.";
    case "transfer": {
      // Una transferencia por lote; si una falla, se informa cuántas se hicieron.
      let done = 0;
      try {
        for (const t of action.payload) {
          await api.createTransfer(t);
          done++;
        }
      } catch (error) {
        throw new Error(`${done > 0 ? `Se transfirieron ${done} de ${action.payload.length} lotes. ` : ""}${errorMessage(error)}`);
      }
      return action.payload.length > 1 ? `Listo, ${done} lotes transferidos.` : "Listo, transferencia hecha.";
    }
    case "holding":
      await api.createHolding(portfolioId, action.payload);
      return "Listo, lote cargado.";
    case "snapshot":
      await api.createSnapshot(portfolioId, action.payload.label);
      return "Listo, foto guardada.";
    case "income":
      await api.createIncome(portfolioId, action.payload);
      return "Listo, cobro registrado.";
  }
}

// Lo que expone el chat al asistente: hacer una pregunta desde afuera (por
// ejemplo, una sugerencia de la pestaña Resumen).
export interface ChatHandle {
  ask: (question: string) => void;
}

export function PortfolioChat({
  portfolioId,
  onChanged,
  ref,
}: {
  portfolioId: string;
  onChanged?: () => void;
  ref?: Ref<ChatHandle>;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);

  const scrollToEnd = () => requestAnimationFrame(() => listRef.current?.lastElementChild?.scrollIntoView({ block: "nearest" }));

  function update(index: number, patch: Partial<Message>) {
    setMessages((list) => list.map((m, i) => (i === index ? { ...m, ...patch } : m)));
  }

  useImperativeHandle(ref, () => ({ ask: (q: string) => void ask(q) }));

  async function ask(text: string) {
    const q = text.trim();
    if (!q || pending) return;
    const history: ChatTurn[] = messages
      .filter((m) => m.state !== "error")
      .slice(-MAX_HISTORY)
      .map(({ role, content }) => ({ role, content }));
    // Una propuesta sin responder queda cancelada al seguir hablando.
    setMessages((m) => [
      ...m.map((msg) => (msg.actionStatus === "pending" ? { ...msg, actionStatus: "cancelled" as const } : msg)),
      { role: "user", content: q },
    ]);
    setQuestion("");
    setPending(true);
    try {
      const reply = await api.askPortfolio(portfolioId, q, history);
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          content: reply.answer,
          state: reply.state,
          ...(reply.state === "accion" && reply.action ? { action: reply.action, actionStatus: "pending" as const } : {}),
        },
      ]);
    } catch (error) {
      setMessages((m) => [
        ...m,
        needsLlmKey(error)
          ? { role: "assistant", content: "Para usar el chat, cargá tu clave de IA (Groq o Gemini).", state: "error", needsKey: true }
          : { role: "assistant", content: errorMessage(error), state: "error" },
      ]);
    } finally {
      setPending(false);
      scrollToEnd();
    }
  }

  async function confirm(index: number) {
    const action = messages[index]?.action;
    if (!action) return;
    update(index, { actionStatus: "running" });
    try {
      update(index, { actionStatus: "done", actionResult: await execute(portfolioId, action) });
      onChanged?.();
    } catch (error) {
      update(index, { actionStatus: "error", actionResult: errorMessage(error) });
    }
    scrollToEnd();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void ask(question);
  }

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-neutral-500">
          Responde con sus datos y puede crear alertas, registrar ventas, transferencias, compras, cobros y fotos. Antes
          de hacer cualquier cambio le pide confirmación. No da consejos de inversión.
        </p>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => setMessages([])}
            className="shrink-0 whitespace-nowrap text-xs font-medium text-neutral-500 hover:underline"
          >
            Nueva conversación
          </button>
        )}
      </div>

      {messages.length === 0 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void ask(s)}
              className="rounded-full border border-neutral-300 px-3 py-1 text-xs hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-900"
            >
              {s}
            </button>
          ))}
        </div>
      ) : (
        <ol ref={listRef} className="mt-4 max-h-96 space-y-3 overflow-y-auto pr-1 text-sm" aria-live="polite">
          {messages.map((m, i) => (
            <li key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
              {m.action ? (
                <ActionCard message={m} onConfirm={() => void confirm(i)} onCancel={() => update(i, { actionStatus: "cancelled" })} />
              ) : (
                <div
                  className={`max-w-[85%] rounded-lg px-3 py-2 ${
                    m.role === "user"
                      ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                      : m.state === "ok"
                        ? "bg-neutral-100 dark:bg-neutral-900"
                        : "border border-neutral-200 text-neutral-500 dark:border-neutral-800"
                  }`}
                >
                  <span className="sr-only">{m.role === "user" ? "Vos: " : "StonksView: "}</span>
                  {m.content}
                  {m.needsKey && (
                    <>
                      {" "}
                      <Link href="/cuenta/" className="font-semibold text-neutral-700 underline dark:text-neutral-300">
                        Ir a Mi cuenta
                      </Link>
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
          {pending && (
            <li className="flex justify-start">
              <div className="rounded-lg bg-neutral-100 px-3 py-2 text-neutral-500 dark:bg-neutral-900">Pensando…</div>
            </li>
          )}
        </ol>
      )}

      <form onSubmit={submit} className="mt-4 flex gap-2">
        <label htmlFor="chat-question" className="sr-only">
          Tu pregunta o lo que querés hacer
        </label>
        <input
          id="chat-question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={300}
          placeholder="Ej.: vendí 0,1 ETH a 3200 en Binance"
          autoComplete="off"
          className="min-w-0 flex-1 rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm dark:border-neutral-700"
        />
        <button
          type="submit"
          disabled={pending || question.trim().length < 2}
          className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          Enviar
        </button>
      </form>
    </div>
  );
}

function ActionCard({ message, onConfirm, onCancel }: { message: Message; onConfirm: () => void; onCancel: () => void }) {
  const status = message.actionStatus ?? "pending";
  const link = message.action ? RESULT_LINK[message.action.type] : null;
  return (
    <div className="max-w-[85%] rounded-lg border border-emerald-600/40 bg-emerald-50/60 px-3 py-2 dark:bg-emerald-950/20">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-400">
        Acción propuesta
      </p>
      <p className="mt-1">
        <span className="sr-only">StonksView propone: </span>
        {message.content}
      </p>
      {status === "pending" && (
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-md bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            Confirmar
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-neutral-300 px-3 py-1 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-900"
          >
            Cancelar
          </button>
        </div>
      )}
      {status === "running" && <p className="mt-2 text-xs text-neutral-500">Haciéndolo…</p>}
      {status === "cancelled" && <p className="mt-2 text-xs text-neutral-500">Cancelada: no se hizo ningún cambio.</p>}
      {status === "done" && (
        <p role="status" className="mt-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
          {message.actionResult}{" "}
          {link && (
            <Link href={link.href} className="underline">
              {link.label}
            </Link>
          )}
        </p>
      )}
      {status === "error" && (
        <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-400">
          No se pudo: {message.actionResult}
        </p>
      )}
    </div>
  );
}
