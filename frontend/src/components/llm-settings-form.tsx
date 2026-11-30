"use client";

// "Modelo de IA" en Mi cuenta: elegir proveedor, modelo y (opcional) una API
// key propia para el insight y el chat. Se guarda solo en este navegador.

import { useState, useSyncExternalStore } from "react";
import { clearLlmSettings, MODEL_SUGGESTIONS, readLlmSettings, saveLlmSettings, type LlmSettings } from "@/lib/llm-settings";

const INPUT = "mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700";
const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};

export function LlmSettingsForm() {
  // Lo guardado (null en el render estático); el formulario arranca de ahí.
  const saved = useSyncExternalStore(subscribe, () => localStorage.getItem("stonksview-llm"), () => null);
  return <Form key={saved ?? "none"} initial={saved ? readLlmSettings() : null} />;
}

function Form({ initial }: { initial: LlmSettings | null }) {
  const [useOwn, setUseOwn] = useState(initial !== null);
  const [provider, setProvider] = useState<LlmSettings["provider"]>(initial?.provider ?? "gemini");
  const [model, setModel] = useState(initial?.model ?? "");
  const [apiKey, setApiKey] = useState(initial?.apiKey ?? "");
  const [status, setStatus] = useState<string | null>(null);

  function save() {
    if (!useOwn) {
      clearLlmSettings();
      setStatus("Listo: se usa el modelo del servidor.");
      return;
    }
    saveLlmSettings({ provider, model, apiKey });
    setStatus("Guardado en este navegador. Se usa en el próximo insight y en el chat.");
  }

  return (
    <section className="mt-6 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
      <h2 className="text-sm font-semibold">Modelo de IA</h2>
      <p className="mt-1 text-sm text-neutral-500">
        Para el insight y el chat. Si se agota el cupo del servidor, podés cambiar de modelo o usar tu propia API key al
        instante. Se guarda solo en este navegador y la clave se usa únicamente para tus pedidos.
      </p>

      <fieldset className="mt-4 space-y-2 text-sm">
        <legend className="sr-only">Origen del modelo</legend>
        <label className="flex items-center gap-2">
          <input type="radio" checked={!useOwn} onChange={() => setUseOwn(false)} />
          Usar el del servidor (recomendado)
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" checked={useOwn} onChange={() => setUseOwn(true)} />
          Elegir proveedor y modelo
        </label>
      </fieldset>

      {useOwn && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-xs text-neutral-500">
            Proveedor
            <select value={provider} onChange={(e) => setProvider(e.target.value as LlmSettings["provider"])} className={INPUT}>
              <option value="gemini">Google Gemini</option>
              <option value="groq">Groq</option>
            </select>
          </label>
          <label className="text-xs text-neutral-500">
            Modelo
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
            API key propia (opcional)
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Vacío: se usa la clave del servidor para ese proveedor"
              autoComplete="off"
              className={INPUT}
            />
            <span className="mt-1 block">
              Gemini: aistudio.google.com/apikey · Groq: console.groq.com/keys
            </span>
          </label>
        </div>
      )}

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          Guardar
        </button>
        {status && (
          <p role="status" className="text-xs text-neutral-500">
            {status}
          </p>
        )}
      </div>
    </section>
  );
}
