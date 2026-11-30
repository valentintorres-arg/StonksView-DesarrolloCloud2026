"use client";

// Chat con IA sobre el portfolio (tarea 5.18, issue #99). Las respuestas
// salen solo de datos calculados por el backend; si la IA cita un número que
// no está en los datos, el backend la descarta y se avisa. La conversación
// no se guarda: dura lo que la pantalla.

import { useRef, useState, type FormEvent } from "react";
import { api, type ChatTurn } from "@/lib/api";
import { errorMessage } from "@/lib/use-load";

const SUGGESTIONS = ["¿Cuánto gané este año con mis ventas?", "¿Qué activo pesa más en mi cartera?", "¿Cuánto tengo en cada sede?"];
const MAX_HISTORY = 6;

interface Message extends ChatTurn {
  state?: "ok" | "no_disponible" | "no_verificado" | "error";
}

export function PortfolioChat({ portfolioId }: { portfolioId: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);

  async function ask(text: string) {
    const q = text.trim();
    if (!q || pending) return;
    const history: ChatTurn[] = messages
      .filter((m) => m.state !== "error")
      .slice(-MAX_HISTORY)
      .map(({ role, content }) => ({ role, content }));
    setMessages((m) => [...m, { role: "user", content: q }]);
    setQuestion("");
    setPending(true);
    try {
      const reply = await api.askPortfolio(portfolioId, q, history);
      setMessages((m) => [...m, { role: "assistant", content: reply.answer, state: reply.state }]);
    } catch (error) {
      setMessages((m) => [...m, { role: "assistant", content: errorMessage(error), state: "error" }]);
    } finally {
      setPending(false);
      requestAnimationFrame(() => listRef.current?.lastElementChild?.scrollIntoView({ block: "nearest" }));
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void ask(question);
  }

  return (
    <section aria-labelledby="chat-title" className="mt-6 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="chat-title" className="font-semibold">
          Preguntale a tu cartera
        </h2>
        {messages.length > 0 && (
          <button type="button" onClick={() => setMessages([])} className="text-xs text-neutral-500 hover:underline">
            Nueva conversación
          </button>
        )}
      </div>
      <p className="mt-0.5 text-xs text-neutral-500">
        Responde con tus datos: tenencias, sedes y ventas. No da consejos de inversión.
      </p>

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
        <ol ref={listRef} className="mt-4 max-h-80 space-y-3 overflow-y-auto pr-1 text-sm" aria-live="polite">
          {messages.map((m, i) => (
            <li key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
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
              </div>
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
          Tu pregunta
        </label>
        <input
          id="chat-question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={300}
          placeholder="Ej.: ¿cuánto gané con ETH este año?"
          autoComplete="off"
          className="min-w-0 flex-1 rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm dark:border-neutral-700"
        />
        <button
          type="submit"
          disabled={pending || question.trim().length < 2}
          className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          Preguntar
        </button>
      </form>
    </section>
  );
}
