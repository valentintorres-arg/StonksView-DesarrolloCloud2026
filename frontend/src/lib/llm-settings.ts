// Clave de IA del usuario (desde "Mi cuenta"). El insight y el chat usan la
// clave que carga cada usuario: el servidor no tiene una propia. Se guarda
// cifrada en la base y la API nunca la devuelve, solo los últimos 4
// caracteres para reconocerla.

export type LlmProvider = "gemini" | "groq";

export interface LlmSettingsView {
  configured: boolean;
  provider: LlmProvider | null;
  model: string | null;
  keyLast4: string | null;
  updatedAt: string | null;
}

export interface SaveLlmSettings {
  provider: LlmProvider;
  // Vacío: el modelo por defecto del proveedor.
  model?: string;
  // Obligatoria la primera vez y al cambiar de proveedor; si no viene, se
  // conserva la guardada.
  apiKey?: string;
}

export const PROVIDERS: Record<LlmProvider, { label: string; keyUrl: string; keyHint: string }> = {
  gemini: { label: "Google Gemini", keyUrl: "https://aistudio.google.com/apikey", keyHint: "AIza…" },
  groq: { label: "Groq", keyUrl: "https://console.groq.com/keys", keyHint: "gsk_…" },
};

export const MODEL_SUGGESTIONS: Record<LlmProvider, string[]> = {
  gemini: ["gemini-flash-lite-latest", "gemini-flash-latest", "gemini-3.7-flash", "gemini-3.5-flash-lite"],
  groq: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "openai/gpt-oss-20b"],
};
