// Preferencias de apariencia (Mi cuenta): paleta de colores y tamaño de letra.
// Se guardan en este navegador (localStorage), como el tema, y se aplican
// antes de pintar con PREFERENCES_SCRIPT para que no haya parpadeo.
//
// - Paleta: atributo data-palette en <html>. globals.css redefine con eso el
//   color de acento (y, en la de daltonismo, el de las pérdidas).
// - Letra: atributo data-font en <html>. Cambia el tamaño base, y como toda
//   la app mide en rem, escala todo junto.

export type Palette = "verde" | "azul" | "violeta" | "daltonismo";
export type FontSize = "chica" | "normal" | "grande" | "muy-grande";

export const PALETTES: Array<{ id: Palette; label: string; description: string; swatch: [string, string] }> = [
  { id: "verde", label: "Verde", description: "La paleta original.", swatch: ["#2a7553", "#b91c1c"] },
  { id: "azul", label: "Azul", description: "Acento azul.", swatch: ["#2c5f96", "#b91c1c"] },
  { id: "violeta", label: "Violeta", description: "Acento violeta.", swatch: ["#604799", "#b91c1c"] },
  {
    id: "daltonismo",
    label: "Daltonismo",
    description: "Ganancias en azul y pérdidas en naranja: se distinguen con cualquier tipo de daltonismo.",
    swatch: ["#2c5f96", "#c2410c"],
  },
];

export const FONT_SIZES: Array<{ id: FontSize; label: string }> = [
  { id: "chica", label: "Chica" },
  { id: "normal", label: "Normal" },
  { id: "grande", label: "Grande" },
  { id: "muy-grande", label: "Muy grande" },
];

const PALETTE_KEY = "stonksview-palette";
const FONT_KEY = "stonksview-font";
const EVENT = "stonksview-preferences";

const PALETTE_IDS = PALETTES.map((p) => p.id);
const FONT_IDS = FONT_SIZES.map((f) => f.id);

// Corre en <head> antes de pintar (ver layout.tsx).
export const PREFERENCES_SCRIPT = `(function(){try{var d=document.documentElement;var p=localStorage.getItem("${PALETTE_KEY}");if(${JSON.stringify(PALETTE_IDS)}.indexOf(p)>0)d.setAttribute("data-palette",p);var f=localStorage.getItem("${FONT_KEY}");if(${JSON.stringify(FONT_IDS)}.indexOf(f)>=0&&f!=="normal")d.setAttribute("data-font",f)}catch(e){}})()`;

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return allowed.includes(value as T) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

export function readPalette(): Palette {
  return read(PALETTE_KEY, PALETTE_IDS, "verde");
}

export function readFontSize(): FontSize {
  return read(FONT_KEY, FONT_IDS, "normal");
}

function store(key: string, value: string, isDefault: boolean) {
  try {
    if (isDefault) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Sin localStorage (modo privado): vale solo para esta página.
  }
}

export function applyPalette(palette: Palette) {
  store(PALETTE_KEY, palette, palette === "verde");
  if (palette === "verde") document.documentElement.removeAttribute("data-palette");
  else document.documentElement.setAttribute("data-palette", palette);
  window.dispatchEvent(new Event(EVENT));
}

export function applyFontSize(size: FontSize) {
  store(FONT_KEY, size, size === "normal");
  if (size === "normal") document.documentElement.removeAttribute("data-font");
  else document.documentElement.setAttribute("data-font", size);
  window.dispatchEvent(new Event(EVENT));
}

// Para useSyncExternalStore.
export function subscribePreferences(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
