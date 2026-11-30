// Lambda de portfolios, holdings y métricas (tareas 1.7 y 3.3). Una sola
// función atiende todas las rutas y elige el caso de uso por `routeKey`; así
// se comparte el contenedor caliente y la lectura del request. La validación
// y el mapeo de errores viven en core/portfolios y core/dashboard.

import type { APIGatewayProxyEventV2, APIGatewayProxyHandlerV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { type CsvImportStore, importHoldingsCsv } from "../core/csv-import";
import { getDashboard, type PriceStore } from "../core/dashboard";
import { getMarket } from "../core/market";
import {
  createHolding,
  createPortfolio,
  deleteHolding,
  deletePortfolio,
  listHoldings,
  listPortfolios,
  type PortfolioStore,
  renamePortfolio,
  updateHolding,
} from "../core/portfolios";
import type { Outcome } from "../core/rpc";
import { deleteAccount, type AccountDeps } from "../core/account";
import { getNews, type NewsItem } from "../core/news";
import { listOperations, type OperationsStore } from "../core/operations";
import { getPriceHistory, type HistoryCache, type HistoryProvider, type HistoryWriter } from "../core/price-history";
import { createSnapshot, listSnapshots, type SnapshotStore } from "../core/snapshots";
import { createIncome, deleteIncome, listIncome, type IncomeStore } from "../core/income";
import {
  createTermDeposit,
  deleteTermDeposit,
  listTermDeposits,
  updateTermDeposit,
  type TermDepositStore,
} from "../core/term-deposits";
import { json } from "./http";
import { withRequestLog } from "./observability";
import {
  supabaseOperationsStore,
  supabasePortfolioStore,
  supabasePriceStore,
  supabaseHistoryCache,
  supabaseHistoryWriter,
  supabaseSnapshotStore,
  supabaseIncomeStore,
  supabaseTermDepositStore,
} from "./portfolio-store";
import { coinGeckoHistoryProvider, yahooHistoryProvider } from "./history-providers";
import { yahooNewsProvider } from "./news-provider";
import { supabaseService } from "./supabase";
import { defaultPriceRefreshDeps, priceRefresher, type PriceRefreshDeps } from "./price-refresh";
import { NO_STORE, readAuthenticatedJson } from "./request";
import { supabaseForUser } from "./supabase";

// El refresco de precios vencidos (tarea 4.4) es opcional para los tests.
export interface Stores extends PriceRefreshDeps {
  portfolios: PortfolioStore & Partial<CsvImportStore>;
  prices: PriceStore;
  // Fotos del patrimonio (tarea 5.3); opcional para los tests que no las usan.
  snapshots?: SnapshotStore;
  // Historial de operaciones (tarea 5.5); opcional por lo mismo.
  operations?: OperationsStore;
  // Dividendos y cobros (tarea 5.14).
  income?: IncomeStore;
  // Plazos fijos y FCI (issue #171).
  termDeposits?: TermDepositStore;
  // Historial de precio por activo (tarea 5.12).
  history?: { cache: HistoryCache; writer: HistoryWriter | null; providers: HistoryProvider[] };
  // Borrar la cuenta (issue #117).
  account?: Omit<AccountDeps, "portfolios" | "onError">;
}

const NO_SNAPSHOTS: Outcome<never> = {
  status: 500,
  body: { error: "internal_error", message: "Las fotos del patrimonio no están disponibles" },
};

const NO_INCOME: Outcome<never> = {
  status: 500,
  body: { error: "internal_error", message: "Los cobros no están disponibles" },
};

const NO_TERM_DEPOSITS: Outcome<never> = {
  status: 500,
  body: { error: "internal_error", message: "Los plazos fijos y FCI no están disponibles" },
};

const NO_OPERATIONS: Outcome<never> = {
  status: 500,
  body: { error: "internal_error", message: "El historial de operaciones no está disponible" },
};

export type StoreFactory = (accessToken: string) => Stores;

export const ROUTES = [
  "GET /portfolios",
  "POST /portfolios",
  "PATCH /portfolios/{portfolioId}",
  "DELETE /portfolios/{portfolioId}",
  "GET /portfolios/{portfolioId}/holdings",
  "POST /portfolios/{portfolioId}/holdings",
  "GET /portfolios/{portfolioId}/metrics",
  "PATCH /holdings/{holdingId}",
  "DELETE /holdings/{holdingId}",
  "GET /market",
  "GET /market/history",
  "GET /market/news",
  "DELETE /me",
  "GET /portfolios/{portfolioId}/snapshots",
  "POST /portfolios/{portfolioId}/snapshots",
  "GET /portfolios/{portfolioId}/operations",
  "GET /portfolios/{portfolioId}/income",
  "POST /portfolios/{portfolioId}/income",
  "DELETE /income/{incomeId}",
  "GET /portfolios/{portfolioId}/term-deposits",
  "POST /portfolios/{portfolioId}/term-deposits",
  "PATCH /term-deposits/{depositId}",
  "DELETE /term-deposits/{depositId}",
] as const;

function dispatch(event: APIGatewayProxyEventV2, body: unknown, stores: Stores): Promise<Outcome<unknown>> {
  const onError = (error: unknown) => console.error(`${event.routeKey} falló`, error);
  const params = event.pathParameters ?? {};
  const query = event.queryStringParameters ?? {};
  const store = stores.portfolios;
  const refresh = priceRefresher(stores);

  switch (event.routeKey) {
    case "GET /portfolios":
      return listPortfolios(store, onError);
    case "POST /portfolios":
      return createPortfolio(body, store, onError);
    case "PATCH /portfolios/{portfolioId}":
      return renamePortfolio(params.portfolioId, body, store, onError);
    case "DELETE /portfolios/{portfolioId}":
      return deletePortfolio(params.portfolioId, store, onError);
    case "GET /portfolios/{portfolioId}/holdings":
      return listHoldings(params.portfolioId, query.includeClosed === "true", store, onError);
    case "POST /portfolios/{portfolioId}/holdings":
      return createHolding(params.portfolioId, body, store, onError);
    case "GET /portfolios/{portfolioId}/metrics":
      return getDashboard(
        { portfolioId: params.portfolioId, concentrationThreshold: query.concentrationThreshold },
        store,
        stores.prices,
        onError,
        refresh,
        stores.income,
        stores.termDeposits,
      );
    case "PATCH /holdings/{holdingId}":
      return updateHolding(params.holdingId, body, store, onError);
    case "DELETE /holdings/{holdingId}":
      return deleteHolding(params.holdingId, store, onError);
    case "POST /portfolios/{portfolioId}/holdings/import":
      return importHoldingsCsv(params.portfolioId, body, store as CsvImportStore, onError);
    case "DELETE /me":
      if (!stores.account) return Promise.resolve({ status: 500, body: { error: "internal_error", message: "El borrado de cuentas no está disponible" } });
      return deleteAccount(body, { ...stores.account, portfolios: store, onError });
    case "GET /market/news":
      return getNews({ symbol: query.symbol, assetClass: query.assetClass }, { provider: newsProvider, cache: newsCache, onError });
    case "GET /market/history":
      if (!stores.history) return Promise.resolve({ status: 500, body: { error: "internal_error", message: "El historial de precios no está disponible" } });
      return getPriceHistory(
        { symbol: query.symbol, assetClass: query.assetClass, days: query.days },
        { ...stores.history, onError },
      );
    case "GET /market":
      return getMarket(
        { symbol: query.symbol, assetClass: query.assetClass, extra: query.extra },
        store,
        stores.prices,
        onError,
        refresh,
      );
    case "GET /portfolios/{portfolioId}/snapshots":
      if (!stores.snapshots) return Promise.resolve(NO_SNAPSHOTS);
      return listSnapshots(params.portfolioId, store, stores.snapshots, onError);
    case "POST /portfolios/{portfolioId}/snapshots":
      if (!stores.snapshots) return Promise.resolve(NO_SNAPSHOTS);
      return createSnapshot(
        params.portfolioId,
        body,
        store,
        stores.snapshots,
        stores.prices,
        onError,
        refresh,
        stores.termDeposits,
      );
    case "GET /portfolios/{portfolioId}/operations":
      if (!stores.operations) return Promise.resolve(NO_OPERATIONS);
      return listOperations(params.portfolioId, store, stores.operations, onError);
    case "GET /portfolios/{portfolioId}/income":
      if (!stores.income) return Promise.resolve(NO_INCOME);
      return listIncome(params.portfolioId, store, stores.income, onError);
    case "POST /portfolios/{portfolioId}/income":
      if (!stores.income) return Promise.resolve(NO_INCOME);
      return createIncome(params.portfolioId, body, store, stores.income, onError);
    case "DELETE /income/{incomeId}":
      if (!stores.income) return Promise.resolve(NO_INCOME);
      return deleteIncome(params.incomeId, stores.income, onError);
    case "GET /portfolios/{portfolioId}/term-deposits":
      if (!stores.termDeposits) return Promise.resolve(NO_TERM_DEPOSITS);
      return listTermDeposits(params.portfolioId, store, stores.termDeposits, onError);
    case "POST /portfolios/{portfolioId}/term-deposits":
      if (!stores.termDeposits) return Promise.resolve(NO_TERM_DEPOSITS);
      return createTermDeposit(params.portfolioId, body, store, stores.termDeposits, onError);
    case "PATCH /term-deposits/{depositId}":
      if (!stores.termDeposits) return Promise.resolve(NO_TERM_DEPOSITS);
      return updateTermDeposit(params.depositId, body, stores.termDeposits, onError);
    case "DELETE /term-deposits/{depositId}":
      if (!stores.termDeposits) return Promise.resolve(NO_TERM_DEPOSITS);
      return deleteTermDeposit(params.depositId, stores.termDeposits, onError);
    default:
      return Promise.resolve({ status: 404, body: { error: "not_found", message: "Ruta inexistente" } });
  }
}

function respond(outcome: Outcome<unknown>): APIGatewayProxyStructuredResultV2 {
  if (outcome.status === 204) return { statusCode: 204, headers: NO_STORE };
  return json(outcome.status, outcome.body, NO_STORE);
}

export function createHandler(storesFor: StoreFactory): APIGatewayProxyHandlerV2 {
  return async (event) => {
    const request = readAuthenticatedJson(event);
    if (!request.ok) return request.response;
    return respond(await dispatch(event, request.body, storesFor(request.token)));
  };
}

// Fuera del handler: se reutilizan entre invocaciones del mismo contenedor.
const priceDeps = defaultPriceRefreshDeps();
const serviceClient = supabaseService();
const historyWriter = serviceClient ? supabaseHistoryWriter(serviceClient) : null;
const historyProviders = [coinGeckoHistoryProvider(), yahooHistoryProvider()];
// Noticias (tarea 5.30): cache en memoria del contenedor, compartido entre pedidos.
const newsProvider = yahooNewsProvider();
const newsCache = new Map<string, { at: number; items: NewsItem[] }>();

export const handler = withRequestLog(
  createHandler((token) => {
    const client = supabaseForUser(token);
    return {
      portfolios: supabasePortfolioStore(client),
      prices: supabasePriceStore(client),
      snapshots: supabaseSnapshotStore(client),
      operations: supabaseOperationsStore(client),
      income: supabaseIncomeStore(client),
      termDeposits: supabaseTermDepositStore(client),
      history: { cache: supabaseHistoryCache(client), writer: historyWriter, providers: historyProviders },
      account: {
        async currentUserId() {
          const { data } = await client.auth.getUser(token);
          return data.user?.id ?? null;
        },
        async deletePushSubscriptions() {
          const { error } = await client.from("push_subscriptions").delete().not("id", "is", null);
          if (error) throw new Error(`No se pudieron borrar las suscripciones: ${error.message}`);
        },
        deleteAuthUser: serviceClient
          ? async (userId: string) => {
              const { error } = await serviceClient.auth.admin.deleteUser(userId);
              if (error) throw new Error(`No se pudo borrar el usuario: ${error.message}`);
            }
          : null,
      },
      ...priceDeps,
    };
  }),
);
