// Clientes de LLM para el insight (tarea 4.2). Groq y Gemini exponen la misma
// API de chat que OpenAI, así que comparten el cliente; cambia la URL, la
// clave y el modelo. El timeout es el de RN-35: si vence, el insight queda
// no_disponible.
//
// Cuál se usa lo decide llmFromEnv: Gemini si está GEMINI_API_KEY, si no
// Groq con GROQ_API_KEY, y si no hay ninguna el insight queda no_disponible
// sin llamar a nadie.

import type { ChatMessage, Llm } from "../core/insights";

export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
export const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
export const LLM_TIMEOUT_MS = 10_000;

interface ChatOptions {
  provider: string;
  url: string;
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  // Campos extra del cuerpo, propios de cada proveedor.
  extra?: Record<string, unknown>;
}

export function chatCompletionLlm({ provider, url, apiKey, model, fetchImpl = fetch, timeoutMs = LLM_TIMEOUT_MS, extra }: ChatOptions): Llm {
  return async (messages: ChatMessage[]) => {
    const response = await fetchImpl(url, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: 300, ...extra }),
    });
    if (!response.ok) {
      // El mensaje del proveedor (sin la clave) explica la falla en los logs:
      // modelo dado de baja, clave inválida, límite de pedidos.
      const detail = await response
        .json()
        .then((raw: unknown) => {
          type ErrorBody = { error?: { message?: unknown } };
          const b = raw as ErrorBody | ErrorBody[] | null;
          const err = Array.isArray(b) ? b[0]?.error : b?.error;
          return typeof err?.message === "string" ? `: ${err.message.slice(0, 200)}` : "";
        })
        .catch(() => "");
      throw new Error(`${provider} respondió ${response.status}${detail}`);
    }
    const body = (await response.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = body.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) throw new Error(`${provider} devolvió una respuesta vacía`);
    return content;
  };
}

export function groqLlm(
  apiKey: string,
  model = DEFAULT_GROQ_MODEL,
  fetchImpl: typeof fetch = fetch,
  // Solo para los tests de resiliencia (tarea 4.6): simular un Groq colgado
  // sin esperar los 10 s reales.
  timeoutMs = LLM_TIMEOUT_MS,
): Llm {
  return chatCompletionLlm({ provider: "Groq", url: GROQ_URL, apiKey, model, fetchImpl, timeoutMs });
}

export function geminiLlm(apiKey: string, model = DEFAULT_GEMINI_MODEL, fetchImpl: typeof fetch = fetch): Llm {
  return chatCompletionLlm({
    provider: "Gemini",
    url: GEMINI_URL,
    apiKey,
    model,
    fetchImpl,
    // Sin "pensamiento": si no, los modelos 2.5 gastan los tokens en razonar
    // y la respuesta llega vacía o cortada.
    extra: { reasoning_effort: "none" },
  });
}

// El LLM configurado: Gemini primero, después Groq, si no null.
export function llmFromEnv(env: NodeJS.ProcessEnv = process.env): Llm | null {
  if (env.GEMINI_API_KEY) return geminiLlm(env.GEMINI_API_KEY.trim(), env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL);
  if (env.GROQ_API_KEY) return groqLlm(env.GROQ_API_KEY.trim(), env.GROQ_MODEL || DEFAULT_GROQ_MODEL);
  return null;
}

// Compatibilidad con el nombre anterior.
export const groqFromEnv = () => llmFromEnv();
