// Tema claro/oscuro (issue #83). La elección se guarda en localStorage; sin
// elección, se sigue al sistema. THEME_SCRIPT corre en <head> antes de pintar
// para que no haya un parpadeo del tema equivocado.

export type ThemeChoice = "light" | "dark" | "system";

const KEY = "stonksview-theme";

export const THEME_SCRIPT = `(function(){try{var c=localStorage.getItem("${KEY}");var d=c==="dark"||(c!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

export function readTheme(): ThemeChoice {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

export function applyTheme(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // Sin localStorage (modo privado): el cambio vale solo para esta página.
  }
  const dark = choice === "dark" || (choice === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  window.dispatchEvent(new Event(KEY));
}

// Para useSyncExternalStore: avisa cuando cambia la elección.
export function subscribeTheme(onChange: () => void) {
  window.addEventListener(KEY, onChange);
  return () => window.removeEventListener(KEY, onChange);
}
