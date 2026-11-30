// Modo demo (issue #102): recorrer la app sin cuenta, con un portfolio de
// ejemplo de solo lectura. Es todo del lado del cliente: mientras está
// activo, el cliente de la API no llama a AWS sino que responde con
// demo-data.json, y cualquier escritura devuelve "solo lectura". Se guarda
// en sessionStorage: dura lo que la pestaña.

import type { Session } from "@supabase/supabase-js";
import data from "./demo-data.json";

const KEY = "stonksview-demo";

export function isDemo(): boolean {
  try {
    return typeof window !== "undefined" && sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function enterDemo() {
  sessionStorage.setItem(KEY, "1");
}

export function exitDemo() {
  sessionStorage.removeItem(KEY);
}

// Sesión de mentira para que las pantallas privadas se muestren.
export const DEMO_SESSION = {
  access_token: "demo",
  token_type: "bearer",
  expires_in: 3600,
  refresh_token: "demo",
  user: { id: "demo", email: "demo@stonksview.app", app_metadata: {}, user_metadata: {}, aud: "demo", created_at: "" },
} as unknown as Session;

export class DemoReadOnlyError extends Error {
  constructor() {
    super("Modo demo: es de solo lectura. Creá una cuenta para guardar cambios.");
  }
}

// Respuesta de ejemplo para un GET; null si la ruta no tiene datos de demo.
export function demoResponse(path: string): unknown {
  const [route = "", query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  if (route === "/portfolios") return data.portfolios;
  if (route === "/market/history") return demoHistory(params.get("symbol") ?? "BTC", params.get("assetClass") ?? "crypto", Number(params.get("days") ?? 30));
  if (route === "/market/news") return { symbol: params.get("symbol") ?? "", assetClass: params.get("assetClass") ?? "", items: [] };
  if (route === "/market") return data.market;
  const match = /^\/portfolios\/[^/]+\/(.+)$/.exec(route);
  switch (match?.[1]) {
    case "holdings":
      return data.holdings;
    case "metrics":
      return data.metrics;
    case "operations":
      return data.operations;
    case "snapshots":
      return data.snapshots;
    case "alerts":
      return data.alerts;
    case "income":
      return data.income;
    case "term-deposits":
      return { items: [] };
    case "insights/latest":
      return data.insight;
    case "insights":
      return [data.insight];
    default:
      return null;
  }
}

// Serie de precio de ejemplo: una caminata suave que termina en el precio de
// Mercado. Es determinística (misma semilla por activo) para que no cambie
// al recargar.
function demoHistory(symbol: string, assetClass: string, days: number) {
  const quote = data.market.items.find((q) => q.symbol === symbol.toUpperCase() && q.assetClass === assetClass);
  const last = Number(quote?.price ?? 100);
  const count = days === 7 ? 168 : days === 30 ? 120 : 200;
  let seed = [...symbol].reduce((a, c) => a + c.charCodeAt(0), days);
  const random = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const values = [last];
  for (let i = 1; i < count; i++) values.unshift(values[0]! * (1 + (random() - 0.5) * (days === 365 ? 0.05 : 0.025)));
  const end = Date.parse(data.market.updatedAt);
  const step = (days * 86400_000) / (count - 1);
  return {
    symbol: symbol.toUpperCase(),
    assetClass,
    days,
    currency: quote?.currency ?? "USD",
    points: values.map((v, i) => ({ t: new Date(end - (count - 1 - i) * step).toISOString(), price: v.toFixed(2) })),
    fetchedAt: data.market.updatedAt,
    stale: false,
  };
}
