"use client";

// "Clave de IA" en Mi cuenta: cada usuario elige proveedor (Groq o Gemini),
// modelo y carga su propia API key. Se guarda cifrada en la base; la API
// nunca la devuelve, solo los últimos 4 caracteres. Sin clave, el insight y
// el chat no funcionan.

import { useEffect, useState } from "react";
import { InlineLoading } from "@/components/feedback";
import { api } from "@/lib/api";
import { isDemo } from "@/lib/demo";
import { type LlmProvider, type LlmSettingsView, MODEL_SUGGESTIONS, PROVIDERS } from "@/lib/llm-settings";
import { errorMessage, useLoad } from "@/lib/use-load";

const INPUT = "mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700";
const BUTTON =
  "rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 disabled:opacity-60 dark:border-neutral-700 dark:hover:bg-neutral-900";

// Versiones anteriores guardaban la clave en este navegador: se borra.
const LEGACY_STORAGE_KEY = "stonksview-llm";

export function LlmSettingsForm() {
  const [settings, setSettings, reload] = useLoad<LlmSettingsView>(() => api.getLlmSettings(), []);

  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Sin acceso a localStorage no hay nada que limpiar.
    }
  }, []);

  return (
    <section aria-labelledby="llm-title" className="mt-6 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
      <h2 id="llm-title" className="text-sm font-semibold">
        Clave de IA
      </h2>
      <p className="mt-1 text-sm text-neutral-500">
        El insight y el chat usan tu propia clave de Groq o de Gemini (las dos tienen plan gratis). Se guarda cifrada y
        no se vuelve a mostrar.
      </p>

      {isDemo() ? (
        <p className="mt-4 text-sm text-neutral-500">No disponible en el modo demo.</p>
      ) : settings.state === "loading" ? (
        <InlineLoading label="Cargando tu configuración de IA…" lines={3} className="mt-4" />
      ) : settings.state === "error" ? (
        <p role="alert" className="mt-4 text-sm text-neutral-500">
          No se pudo cargar tu configuración de IA. Si el problema sigue, avisale al equipo: puede faltar configurar
          el servidor.{" "}
          <button type="button" onClick={reload} className="font-semibold underline">
            Reintentar
          </button>
        </p>
      ) : (
        <Form
          // Al guardar o borrar, el formulario arranca de nuevo con lo guardado.
          key={`${settings.data.provider}-${settings.data.model}-${settings.data.keyLast4}`}
          saved={settings.data}
          onSaved={(data) => setSettings({ state: "ready", data })}
        />
      )}
    </section>
  );
}

function Form({ saved, onSaved }: { saved: LlmSettingsView; onSaved: (data: LlmSettingsView) => void }) {
  const [provider, setProvider] = useState<LlmProvider>(saved.provider ?? "gemini");
  const [model, setModel] = useState(saved.model ?? "");
  const [apiKey, setApiKey] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  // La clave es obligatoria si no hay una guardada o si cambia el proveedor.
  const keyRequired = !saved.configured || saved.provider !== provider;
  const canSave = !pending && (!keyRequired || apiKey.trim().length > 0);

  async function save() {
    setPending(true);
    setStatus(null);
    try {
      const data = await api.saveLlmSettings({
        provider,
        model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      setApiKey("");
      onSaved(data);
    } catch (e) {
      setStatus({ kind: "error", text: errorMessage(e) });
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    setPending(true);
    setStatus(null);
    try {
      onSaved(await api.deleteLlmSettings());
    } catch (e) {
      setStatus({ kind: "error", text: errorMessage(e) });
      setPending(false);
    }
  }

  return (
    <form
      className="mt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) void save();
      }}
    >
      {saved.configured ? (
        <p className="mb-4 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          Usando {PROVIDERS[saved.provider ?? "gemini"].label}
          {saved.model ? ` · ${saved.model}` : ""} con la clave terminada en <strong>{saved.keyLast4}</strong>.
        </p>
      ) : (
        <p className="mb-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          Todavía no cargaste una clave: el insight y el chat no van a funcionar hasta que lo hagas.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-neutral-500">
          Proveedor
          <select value={provider} onChange={(e) => setProvider(e.target.value as LlmProvider)} className={INPUT}>
            {(Object.keys(PROVIDERS) as LlmProvider[]).map((p) => (
              <option key={p} value={p}>
                {PROVIDERS[p].label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-neutral-500">
          Modelo (opcional)
          <input
            list={`models-${provider}`}
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={MODEL_SUGGESTIONS[provider][0]}
            autoComplete="off"
            className={INPUT}
          />
          <datalist id={`models-${provider}`}>
            {MODEL_SUGGESTIONS[provider].map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
        <label className="text-xs text-neutral-500 sm:col-span-2">
          API key{keyRequired ? "" : " (vacío: se mantiene la guardada)"}
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={keyRequired ? PROVIDERS[provider].keyHint : `•••• ${saved.keyLast4 ?? ""}`}
            autoComplete="off"
            spellCheck={false}
            required={keyRequired}
            className={INPUT}
          />
          <span className="mt-1 block">
            Conseguila en{" "}
            <a href={PROVIDERS[provider].keyUrl} target="_blank" rel="noopener noreferrer" className="underline">
              {new URL(PROVIDERS[provider].keyUrl).host}
            </a>
            .
          </span>
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={!canSave}
          className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? "Guardando…" : "Guardar"}
        </button>
        {saved.configured && (
          <button type="button" onClick={() => void remove()} disabled={pending} className={BUTTON}>
            Borrar mi clave
          </button>
        )}
        {status && (
          <p role={status.kind === "error" ? "alert" : "status"} className="text-xs text-neutral-500">
            {status.text}
          </p>
        )}
      </div>
    </form>
  );
}
