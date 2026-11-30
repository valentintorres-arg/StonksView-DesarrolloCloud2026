// Lambda del insight con IA (tarea 4.2): POST para generar uno y GET para el
// último, el chat y la clave de IA del usuario (/me/llm). Va aparte de la de
// portfolios porque necesita más timeout (la IA puede tardar hasta 10 s) y es
// la única que recibe LLM_KEY_ENCRYPTION_KEY.
//
// El insight y el chat usan la clave que cada usuario carga en "Mi cuenta":
// sin clave, responden 409 llm_key_missing y el frontend le muestra dónde
// cargarla.

import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { askPortfolio } from "../core/chat";
import { generateInsight, type InsightStore, latestInsight, listInsights, type Llm } from "../core/insights";
import type { Outcome } from "../core/rpc";
import {
  deleteLlmSettings,
  getLlmSettings,
  type KeyCipher,
  type LlmSettingsStore,
  resolveUserLlm,
  saveLlmSettings,
} from "../core/llm-settings";
import { llmForUser } from "./groq";
import { cipherFromEnv, supabaseLlmSettingsStore } from "./llm-settings";
import { json } from "./http";
import { withRequestLog } from "./observability";
import { supabaseInsightStore } from "./insight-store";
import { supabaseOperationsStore, supabasePortfolioStore, supabasePriceStore } from "./portfolio-store";
import { defaultPriceRefreshDeps, priceRefresher } from "./price-refresh";
import type { Stores } from "./portfolios";
import { NO_STORE, readAuthenticatedJson } from "./request";
import { supabaseForUser } from "./supabase";

export interface InsightStores extends Stores {
  insights: InsightStore;
  llmSettings: LlmSettingsStore;
}

// El LLM del usuario para este pedido, o la respuesta de error (sin clave,
// clave ilegible, cifrado sin configurar).
export type LlmResolver = (
  stores: InsightStores,
  onError: (error: unknown) => void,
) => Promise<{ ok: true; llm: Llm } | { ok: false; outcome: Outcome<unknown> }>;

export function userLlmResolver(cipher: KeyCipher | null): LlmResolver {
  return async (stores, onError) => {
    const resolved = await resolveUserLlm(stores.llmSettings, cipher, onError);
    if (!resolved.ok) return resolved;
    return { ok: true, llm: llmForUser(resolved.provider, resolved.apiKey, resolved.model) };
  };
}

export const ROUTES = [
  "POST /portfolios/{portfolioId}/insights",
  "GET /portfolios/{portfolioId}/insights/latest",
  "GET /portfolios/{portfolioId}/insights",
  "POST /portfolios/{portfolioId}/chat",
  "GET /me/llm",
  "POST /me/llm",
  "DELETE /me/llm",
] as const;

export function createHandler(
  storesFor: (token: string) => InsightStores,
  cipher: KeyCipher | null,
  resolveLlm: LlmResolver = userLlmResolver(cipher),
): APIGatewayProxyHandlerV2 {
  return async (event) => {
    const request = readAuthenticatedJson(event);
    if (!request.ok) return request.response;

    const stores = storesFor(request.token);
    const onError = (error: unknown) => console.error(`${event.routeKey} falló`, error);
    const portfolioId = event.pathParameters?.portfolioId;
    const body = request.body;
    let outcome: Outcome<unknown>;

    switch (event.routeKey) {
      case "POST /portfolios/{portfolioId}/insights": {
        const resolved = await resolveLlm(stores, onError);
        if (!resolved.ok) {
          outcome = resolved.outcome;
          break;
        }
        outcome = await generateInsight(portfolioId, {
          portfolios: stores.portfolios,
          prices: stores.prices,
          refresh: priceRefresher(stores),
          insights: stores.insights,
          llm: resolved.llm,
          onError,
        });
        break;
      }
      case "GET /portfolios/{portfolioId}/insights/latest":
        outcome = await latestInsight(portfolioId, stores.portfolios, stores.insights, onError);
        break;
      case "GET /portfolios/{portfolioId}/insights":
        outcome = await listInsights(portfolioId, stores.portfolios, stores.insights, onError);
        break;
      // Chat con IA sobre el portfolio (tarea 5.18).
      case "POST /portfolios/{portfolioId}/chat": {
        const resolved = await resolveLlm(stores, onError);
        if (!resolved.ok) {
          outcome = resolved.outcome;
          break;
        }
        if (!stores.operations) {
          outcome = { status: 500, body: { error: "internal_error", message: "El chat no está disponible" } };
          break;
        }
        outcome = await askPortfolio(portfolioId, body, {
          portfolios: stores.portfolios,
          prices: stores.prices,
          refresh: priceRefresher(stores),
          operations: stores.operations,
          llm: resolved.llm,
          onError,
        });
        break;
      }
      // Clave de IA del usuario ("Mi cuenta"). Nunca se devuelve la clave.
      case "GET /me/llm":
        outcome = await getLlmSettings(stores.llmSettings, onError);
        break;
      case "POST /me/llm":
        outcome = await saveLlmSettings(body, stores.llmSettings, cipher, onError);
        break;
      case "DELETE /me/llm":
        outcome = await deleteLlmSettings(stores.llmSettings, onError);
        break;
      default:
        outcome = { status: 404, body: { error: "not_found", message: "Ruta inexistente" } };
    }
    return json(outcome.status, outcome.body, NO_STORE);
  };
}

// Fuera del handler: se reutilizan entre invocaciones del mismo contenedor.
const priceDeps = defaultPriceRefreshDeps();

export const handler = withRequestLog(
  createHandler((token) => {
    const client = supabaseForUser(token);
    return {
      portfolios: supabasePortfolioStore(client),
      prices: supabasePriceStore(client),
      ...priceDeps,
      insights: supabaseInsightStore(client),
      operations: supabaseOperationsStore(client),
      llmSettings: supabaseLlmSettingsStore(client),
    };
  }, cipherFromEnv()),
);
