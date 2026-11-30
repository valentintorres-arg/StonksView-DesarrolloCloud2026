// Clave de IA de cada usuario ("Mi cuenta"). El insight y el chat usan la
// clave que carga el usuario, con el proveedor y el modelo que elige: el
// servidor no tiene una clave de IA propia.
//
// La clave se guarda cifrada (ver handlers/llm-settings.ts) y nunca vuelve al
// navegador: la API solo informa el proveedor, el modelo y los últimos 4
// caracteres.

import { z } from "zod";
import type { ErrorBody, Outcome } from "./rpc";

export const LLM_PROVIDERS = ["groq", "gemini"] as const;
export type LlmProvider = (typeof LLM_PROVIDERS)[number];

export interface LlmSettingsRow {
  provider: LlmProvider;
  model: string | null;
  api_key_ciphertext: string;
  key_last4: string;
  updated_at: string;
}

export interface LlmSettingsStore {
  get(): Promise<{ data: LlmSettingsRow | null; error: unknown }>;
  upsert(row: Omit<LlmSettingsRow, "updated_at">): Promise<{ error: unknown }>;
  remove(): Promise<{ error: unknown }>;
}

export interface KeyCipher {
  encrypt(plain: string): string;
  // Tira error si el texto no se puede descifrar (por ejemplo, si cambió la
  // clave maestra).
  decrypt(ciphertext: string): string;
}

// Lo que ve el usuario: nunca la clave.
export interface LlmSettingsView {
  configured: boolean;
  provider: LlmProvider | null;
  model: string | null;
  keyLast4: string | null;
  updatedAt: string | null;
}

const MODEL_RE = /^[A-Za-z0-9_.:/-]{1,100}$/;

const SaveBody = z.object({
  provider: z.enum(LLM_PROVIDERS),
  model: z
    .string()
    .trim()
    .max(100)
    .refine((m) => m === "" || MODEL_RE.test(m), "El modelo solo admite letras, números y . _ : / -")
    .optional(),
  // Opcional al actualizar: si no viene, se conserva la clave guardada.
  apiKey: z.string().trim().min(10, "La API key es demasiado corta").max(300, "La API key es demasiado larga").optional(),
});

const UNCONFIGURED: LlmSettingsView = { configured: false, provider: null, model: null, keyLast4: null, updatedAt: null };

export const KEY_MISSING: ErrorBody = {
  error: "llm_key_missing",
  message: "Cargá tu clave de IA en Mi cuenta para usar el insight y el chat.",
};
export const KEY_UNREADABLE: ErrorBody = {
  error: "llm_key_unreadable",
  message: "No se pudo leer tu clave de IA. Volvé a cargarla en Mi cuenta.",
};
const CIPHER_MISSING: ErrorBody = {
  error: "unavailable",
  message: "El servidor no tiene configurado el cifrado de claves. Avisale al equipo.",
};

function view(row: LlmSettingsRow | null): LlmSettingsView {
  if (!row) return UNCONFIGURED;
  return { configured: true, provider: row.provider, model: row.model, keyLast4: row.key_last4, updatedAt: row.updated_at };
}

function failed(onError: (e: unknown) => void, error: unknown): Outcome<never> {
  onError(error);
  return { status: 500, body: { error: "internal_error", message: "No se pudo leer la configuración de IA" } };
}

export async function getLlmSettings(store: LlmSettingsStore, onError: (e: unknown) => void): Promise<Outcome<unknown>> {
  const { data, error } = await store.get();
  if (error) return failed(onError, error);
  return { status: 200, body: view(data) };
}

export async function saveLlmSettings(
  body: unknown,
  store: LlmSettingsStore,
  cipher: KeyCipher | null,
  onError: (e: unknown) => void,
): Promise<Outcome<unknown>> {
  if (!cipher) return { status: 503, body: CIPHER_MISSING };
  const parsed = SaveBody.safeParse(body);
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: "invalid_request", message: "Revisá los datos", issues: parsed.error.issues.map((i) => i.message) },
    };
  }
  const { provider, apiKey } = parsed.data;
  const model = parsed.data.model || null;

  let ciphertext: string;
  let last4: string;
  if (apiKey) {
    ciphertext = cipher.encrypt(apiKey);
    last4 = apiKey.slice(-4);
  } else {
    // Sin clave nueva: se cambia solo proveedor o modelo, si ya había una.
    const current = await store.get();
    if (current.error) return failed(onError, current.error);
    if (!current.data) {
      return { status: 400, body: { error: "invalid_request", message: "Falta la API key", issues: ["Falta la API key"] } };
    }
    if (current.data.provider !== provider) {
      return {
        status: 400,
        body: {
          error: "invalid_request",
          message: "Al cambiar de proveedor, cargá la API key del proveedor nuevo",
          issues: ["Al cambiar de proveedor, cargá la API key del proveedor nuevo"],
        },
      };
    }
    ciphertext = current.data.api_key_ciphertext;
    last4 = current.data.key_last4;
  }

  const { error } = await store.upsert({ provider, model, api_key_ciphertext: ciphertext, key_last4: last4 });
  if (error) return failed(onError, error);
  const saved = await store.get();
  if (saved.error) return failed(onError, saved.error);
  return { status: 200, body: view(saved.data) };
}

export async function deleteLlmSettings(store: LlmSettingsStore, onError: (e: unknown) => void): Promise<Outcome<unknown>> {
  const { error } = await store.remove();
  if (error) return failed(onError, error);
  return { status: 200, body: UNCONFIGURED };
}

// Para el insight y el chat: la configuración del usuario con la clave en
// claro, o la respuesta de error lista para devolver.
export type ResolvedLlm =
  | { ok: true; provider: LlmProvider; model: string | null; apiKey: string }
  | { ok: false; outcome: Outcome<unknown> };

export async function resolveUserLlm(
  store: LlmSettingsStore,
  cipher: KeyCipher | null,
  onError: (e: unknown) => void,
): Promise<ResolvedLlm> {
  if (!cipher) return { ok: false, outcome: { status: 503, body: CIPHER_MISSING } };
  const { data, error } = await store.get();
  if (error) return { ok: false, outcome: failed(onError, error) };
  if (!data) return { ok: false, outcome: { status: 409, body: KEY_MISSING } };
  try {
    return { ok: true, provider: data.provider, model: data.model, apiKey: cipher.decrypt(data.api_key_ciphertext) };
  } catch (e) {
    onError(e);
    return { ok: false, outcome: { status: 409, body: KEY_UNREADABLE } };
  }
}
