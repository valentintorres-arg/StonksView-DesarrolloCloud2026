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
// Lite: responde en ~1,5 s y no "piensa", así entra holgado en el timeout.
export const DEFAULT_GEMINI_MODEL = "gemini-flash-lite-latest";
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
  });
}

// El LLM configurado: Gemini primero, después Groq, si no null.
export function llmFromEnv(env: NodeJS.ProcessEnv = process.env): Llm | null {
  if (env.GEMINI_API_KEY) return geminiLlm(env.GEMINI_API_KEY.trim(), env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL);
  if (env.GROQ_API_KEY) return groqLlm(env.GROQ_API_KEY.trim(), env.GROQ_MODEL || DEFAULT_GROQ_MODEL);
  return null;
}

// ---------- Modelo elegido por el usuario (desde "Mi cuenta") ----------
//
// El usuario puede elegir proveedor y modelo, y opcionalmente usar su propia
// API key (por ejemplo, si se agota el cupo gratis en una demo). Viaja en el
// cuerpo del pedido, se usa solo para esa llamada y no se guarda ni se loguea.
// Sin clave propia, el modelo elegido se usa con la clave del servidor de ese
// proveedor, si la hay.

export interface LlmOverride {
  provider: "gemini" | "groq";
  model?: string;
  apiKey?: string;
}

const MODEL_RE = /^[\w.\-:/]{1,100}$/;

export function parseLlmOverride(raw: unknown): LlmOverride | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.provider !== "gemini" && o.provider !== "groq") return null;
  const model = typeof o.model === "string" && MODEL_RE.test(o.model.trim()) ? o.model.trim() : undefined;
  const apiKey = typeof o.apiKey === "string" && o.apiKey.trim().length >= 10 && o.apiKey.length <= 300 ? o.apiKey.trim() : undefined;
  return { provider: o.provider, model, apiKey };
}

export function llmFromOverride(override: LlmOverride | null, env: NodeJS.ProcessEnv = process.env): Llm | null {
  if (!override) return null;
  const key = override.apiKey ?? (override.provider === "gemini" ? env.GEMINI_API_KEY : env.GROQ_API_KEY)?.trim();
  if (!key) return null;
  return override.provider === "gemini"
    ? geminiLlm(key, override.model || env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL)
    : groqLlm(key, override.model || env.GROQ_MODEL || DEFAULT_GROQ_MODEL);
}

// Compatibilidad con el nombre anterior.
export const groqFromEnv = () => llmFromEnv();
