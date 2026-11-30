// Rutas del servidor local: las mismas de template.yaml, cada una con su
// handler. Hay un test que verifica que coincidan con el template.

import { handler as health } from "../handlers/health";
import { handler as insights } from "../handlers/insights";
import { handler as ping } from "../handlers/ping";
import { handler as portfolios } from "../handlers/portfolios";
import { handler as sales } from "../handlers/sales";
import { handler as transfers } from "../handlers/transfers";
import { handler as alerts } from "../handlers/alerts";
import type { Route } from "./router";

export const ROUTES: Route[] = [
  { method: "GET", path: "/ping", handler: ping },
  { method: "GET", path: "/health", handler: health },
  { method: "POST", path: "/transfers", handler: transfers },
  { method: "POST", path: "/sales", handler: sales },
  { method: "GET", path: "/portfolios", handler: portfolios },
  { method: "POST", path: "/portfolios", handler: portfolios },
  { method: "GET", path: "/portfolios/{portfolioId}/holdings", handler: portfolios },
  { method: "POST", path: "/portfolios/{portfolioId}/holdings", handler: portfolios },
  { method: "GET", path: "/portfolios/{portfolioId}/metrics", handler: portfolios },
  { method: "PATCH", path: "/portfolios/{portfolioId}", handler: portfolios },
  { method: "DELETE", path: "/portfolios/{portfolioId}", handler: portfolios },
  { method: "PATCH", path: "/holdings/{holdingId}", handler: portfolios },
  { method: "DELETE", path: "/holdings/{holdingId}", handler: portfolios },
  { method: "POST", path: "/portfolios/{portfolioId}/insights", handler: insights },
  { method: "GET", path: "/portfolios/{portfolioId}/insights/latest", handler: insights },
  { method: "GET", path: "/portfolios/{portfolioId}/insights", handler: insights },
  { method: "POST", path: "/portfolios/{portfolioId}/chat", handler: insights },
  { method: "GET", path: "/me/llm", handler: insights },
  { method: "POST", path: "/me/llm", handler: insights },
  { method: "DELETE", path: "/me/llm", handler: insights },
  { method: "GET", path: "/portfolios/{portfolioId}/alerts", handler: alerts },
  { method: "POST", path: "/portfolios/{portfolioId}/alerts", handler: alerts },
  { method: "PATCH", path: "/alerts/{alertId}", handler: alerts },
  { method: "DELETE", path: "/alerts/{alertId}", handler: alerts },
  { method: "POST", path: "/push-subscriptions", handler: alerts },
  { method: "DELETE", path: "/push-subscriptions", handler: alerts },
  { method: "POST", path: "/portfolios/{portfolioId}/holdings/import", handler: portfolios },
  { method: "GET", path: "/portfolios/{portfolioId}/snapshots", handler: portfolios },
  { method: "POST", path: "/portfolios/{portfolioId}/snapshots", handler: portfolios },
  { method: "GET", path: "/portfolios/{portfolioId}/operations", handler: portfolios },
  { method: "GET", path: "/portfolios/{portfolioId}/income", handler: portfolios },
  { method: "POST", path: "/portfolios/{portfolioId}/income", handler: portfolios },
  { method: "DELETE", path: "/income/{incomeId}", handler: portfolios },
  { method: "GET", path: "/portfolios/{portfolioId}/term-deposits", handler: portfolios },
  { method: "POST", path: "/portfolios/{portfolioId}/term-deposits", handler: portfolios },
  { method: "PATCH", path: "/term-deposits/{depositId}", handler: portfolios },
  { method: "DELETE", path: "/term-deposits/{depositId}", handler: portfolios },
  { method: "GET", path: "/market/history", handler: portfolios },
  { method: "GET", path: "/market/news", handler: portfolios },
  { method: "DELETE", path: "/me", handler: portfolios },
  { method: "GET", path: "/market", handler: portfolios },
];
