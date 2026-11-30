// Modelo de IA elegido por el usuario (desde "Mi cuenta"). Se guarda solo en
// este navegador (localStorage), nunca en la base: la API key viaja en el
// cuerpo del pedido del insight y del chat, y la Lambda la usa solo para esa
// llamada. Sirve para cambiar de modelo o de clave al instante si se agota
// el cupo gratis (por ejemplo, durante una presentación).

const KEY = "stonksview-llm";

export interface LlmSettings {
  provider: "gemini" | "groq";
  model: string;
  apiKey: string;
}

export const MODEL_SUGGESTIONS: Record<LlmSettings["provider"], string[]> = {
  gemini: ["gemini-flash-lite-latest", "gemini-flash-latest", "gemini-3.7-flash", "gemini-3.5-flash-lite"],
  groq: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "openai/gpt-oss-20b"],
};

export function readLlmSettings(): LlmSettings | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<LlmSettings>;
    if (v.provider !== "gemini" && v.provider !== "groq") return null;
    return { provider: v.provider, model: v.model ?? "", apiKey: v.apiKey ?? "" };
  } catch {
    return null;
  }
}

export function saveLlmSettings(settings: LlmSettings) {
  localStorage.setItem(KEY, JSON.stringify({ ...settings, model: settings.model.trim(), apiKey: settings.apiKey.trim() }));
}

export function clearLlmSettings() {
  localStorage.removeItem(KEY);
}

// Lo que se manda a la API: undefined si el usuario usa el modelo del servidor.
export function llmOverride(): { provider: string; model?: string; apiKey?: string } | undefined {
  const s = typeof window === "undefined" ? null : readLlmSettings();
  if (!s) return undefined;
  return { provider: s.provider, ...(s.model ? { model: s.model } : {}), ...(s.apiKey ? { apiKey: s.apiKey } : {}) };
}
