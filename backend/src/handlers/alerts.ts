// Lambda de alertas de precio y suscripciones Web Push (tarea 4.5, issue #35).

import type { APIGatewayProxyEventV2, APIGatewayProxyHandlerV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import {
  type AlertStore,
  createAlert,
  deleteAlert,
  listAlerts,
  registerPushSubscription,
  unregisterPushSubscription,
  updateAlert,
} from "../core/alerts";
import type { Outcome } from "../core/rpc";
import { supabaseAlertStore } from "./alert-store";
import { json } from "./http";
import { withRequestLog } from "./observability";
import { NO_STORE, readAuthenticatedJson } from "./request";
import { supabaseForUser } from "./supabase";

export type AlertStoreFactory = (accessToken: string) => AlertStore;

function dispatch(event: APIGatewayProxyEventV2, body: unknown, store: AlertStore): Promise<Outcome<unknown>> {
  const onError = (error: unknown) => console.error(`${event.routeKey} falló`, error);
  const params = event.pathParameters ?? {};

  switch (event.routeKey) {
    case "GET /portfolios/{portfolioId}/alerts":
      return listAlerts(params.portfolioId, store, onError);
    case "POST /portfolios/{portfolioId}/alerts":
      return createAlert(params.portfolioId, body, store, onError);
    case "PATCH /alerts/{alertId}":
      return updateAlert(params.alertId, body, store, onError);
    case "DELETE /alerts/{alertId}":
      return deleteAlert(params.alertId, store, onError);
    case "POST /push-subscriptions":
      return registerPushSubscription(body, store, onError);
    case "DELETE /push-subscriptions":
      return unregisterPushSubscription(body, store, onError);
    default:
      return Promise.resolve({ status: 404, body: { error: "not_found", message: "Ruta inexistente" } });
  }
}

function respond(outcome: Outcome<unknown>): APIGatewayProxyStructuredResultV2 {
  if (outcome.status === 204) return { statusCode: 204, headers: NO_STORE };
  return json(outcome.status, outcome.body, NO_STORE);
}

export function createHandler(storeFor: AlertStoreFactory): APIGatewayProxyHandlerV2 {
  return async (event) => {
    const request = readAuthenticatedJson(event);
    if (!request.ok) return request.response;
    return respond(await dispatch(event, request.body, storeFor(request.token)));
  };
}

export const handler = withRequestLog(
  createHandler((token) => supabaseAlertStore(supabaseForUser(token))),
);