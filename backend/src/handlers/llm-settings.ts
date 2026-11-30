// Cifrado y persistencia de la clave de IA de cada usuario.
//
// Cifrado: AES-256-GCM con la clave maestra LLM_KEY_ENCRYPTION_KEY (32 bytes
// en base64), que solo reciben las Lambdas. Cada clave lleva su propio IV
// aleatorio; GCM además detecta si el texto cifrado fue alterado. Formato
// guardado: "v1:" + base64(iv | tag | texto cifrado).
//
// Generar la clave maestra una vez:  openssl rand -base64 32
// Si se cambia, las claves guardadas dejan de poder leerse y cada usuario
// tiene que volver a cargar la suya (la API se lo avisa).

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { KeyCipher, LlmSettingsRow, LlmSettingsStore } from "../core/llm-settings";

const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

export function aesGcmCipher(masterKeyBase64: string): KeyCipher {
  const key = Buffer.from(masterKeyBase64.trim(), "base64");
  if (key.length !== 32) throw new Error("LLM_KEY_ENCRYPTION_KEY tiene que ser de 32 bytes en base64");
  return {
    encrypt(plain) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64")}`;
    },
    decrypt(ciphertext) {
      const [version, payload] = ciphertext.split(":", 2);
      if (version !== VERSION || !payload) throw new Error("Formato de clave cifrada desconocido");
      const raw = Buffer.from(payload, "base64");
      if (raw.length <= IV_BYTES + TAG_BYTES) throw new Error("Clave cifrada incompleta");
      const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, IV_BYTES));
      decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
      return Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8");
    },
  };
}

// null si falta la clave maestra o es inválida: la API responde 503 y el
// resto de la app sigue funcionando.
export function cipherFromEnv(env: NodeJS.ProcessEnv = process.env): KeyCipher | null {
  const raw = env.LLM_KEY_ENCRYPTION_KEY;
  if (!raw) return null;
  try {
    return aesGcmCipher(raw);
  } catch (error) {
    console.error("LLM_KEY_ENCRYPTION_KEY inválida", error);
    return null;
  }
}

const COLUMNS = "provider, model, api_key_ciphertext, key_last4, updated_at";

// Con el cliente del usuario: RLS limita todo a su propia fila.
export function supabaseLlmSettingsStore(client: SupabaseClient): LlmSettingsStore {
  return {
    async get() {
      const { data, error } = await client.from("user_llm_settings").select(COLUMNS).maybeSingle();
      return { data: (data as LlmSettingsRow | null) ?? null, error };
    },
    async upsert(row) {
      const { error } = await client
        .from("user_llm_settings")
        .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      return { error };
    },
    async remove() {
      const { error } = await client.from("user_llm_settings").delete().not("user_id", "is", null);
      return { error };
    },
  };
}
