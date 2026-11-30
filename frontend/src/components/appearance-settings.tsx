"use client";

// "Apariencia" en Mi cuenta: tema, paleta de colores y tamaño de letra. Se
// aplican al instante y se guardan en este navegador.

import { useSyncExternalStore } from "react";
import {
  applyFontSize,
  applyPalette,
  FONT_SIZES,
  type FontSize,
  type Palette,
  PALETTES,
  readFontSize,
  readPalette,
  subscribePreferences,
} from "@/lib/preferences";
import { applyTheme, readTheme, subscribeTheme, type ThemeChoice } from "@/lib/theme";

const THEMES: Array<{ id: ThemeChoice; label: string }> = [
  { id: "system", label: "Sistema" },
  { id: "light", label: "Claro" },
  { id: "dark", label: "Oscuro" },
];

// En el HTML estático no se conocen las preferencias: se asumen las de
// fábrica y se corrigen al hidratar.
function usePreference<T>(subscribe: (cb: () => void) => () => void, read: () => T, fallback: T): T {
  return useSyncExternalStore(subscribe, read, () => fallback);
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ id: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">{label}</legend>
      <div className="mt-2 grid grid-cols-2 gap-1 rounded-2xl bg-neutral-100 p-1 sm:inline-grid sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none sm:rounded-full dark:bg-neutral-900">
        {options.map((o) => (
          <label
            key={o.id}
            className={`cursor-pointer rounded-full px-4 py-1.5 text-center text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-emerald-500 ${
              value === o.id
                ? "bg-surface text-neutral-900 shadow-sm dark:text-neutral-100"
                : "text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
            }`}
          >
            <input
              type="radio"
              name={label}
              value={o.id}
              checked={value === o.id}
              onChange={() => onChange(o.id)}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AppearanceSettings() {
  const theme = usePreference(subscribeTheme, readTheme, "system" as ThemeChoice);
  const palette = usePreference(subscribePreferences, readPalette, "verde" as Palette);
  const fontSize = usePreference(subscribePreferences, readFontSize, "normal" as FontSize);

  return (
    <section aria-labelledby="appearance-title" className="mt-6 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
      <h2 id="appearance-title" className="text-sm font-semibold">
        Apariencia
      </h2>
      <p className="mt-1 text-sm text-neutral-500">Se aplica al instante y se guarda en este dispositivo.</p>

      <div className="mt-5 space-y-6">
        <Segmented label="Tema" options={THEMES} value={theme} onChange={applyTheme} />

        <fieldset>
          <legend className="text-sm font-medium">Paleta de colores</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {PALETTES.map((p) => {
              const selected = palette === p.id;
              return (
                <label
                  key={p.id}
                  // La elegida se marca con un anillo en el color del texto (no
                  // en el de la paleta, que cambia) y un check.
                  className={`relative flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-shadow has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-neutral-500 ${
                    selected
                      ? "border-transparent bg-neutral-50 ring-2 ring-neutral-900 dark:bg-neutral-900 dark:ring-neutral-100"
                      : "border-neutral-200 opacity-80 hover:bg-neutral-50 hover:opacity-100 dark:border-neutral-800 dark:hover:bg-neutral-900"
                  }`}
                >
                  <input
                    type="radio"
                    name="palette"
                    value={p.id}
                    checked={selected}
                    onChange={() => applyPalette(p.id)}
                    className="sr-only"
                  />
                  {/* Muestra: ganancia y pérdida de la paleta. */}
                  <span aria-hidden className="mt-0.5 flex shrink-0 -space-x-1.5">
                    <span className="h-7 w-7 rounded-full ring-2 ring-surface" style={{ background: p.swatch[0] }} />
                    <span className="h-7 w-7 rounded-full ring-2 ring-surface" style={{ background: p.swatch[1] }} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{p.label}</span>
                    <span className="block text-xs text-neutral-500">{p.description}</span>
                  </span>
                  {selected && (
                    <span className="ml-auto flex shrink-0 items-center gap-1 text-xs font-semibold">
                      <svg aria-hidden viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <path d="M4.5 10.5l3.5 3.5 7.5-8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      Elegida
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </fieldset>

        <Segmented label="Tamaño de letra" options={FONT_SIZES} value={fontSize} onChange={applyFontSize} />
      </div>
    </section>
  );
}
