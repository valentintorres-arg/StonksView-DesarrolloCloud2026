// Alertas de precio y suscripciones Web Push (tarea 4.5, issue #35).
//
// - CRUD de alertas por portfolio y suscripciones push por usuario (RLS).
// - Motor de chequeo idempotente (`checkActiveAlerts`) pensado para correr
//   desde EventBridge: marca la alerta como disparada antes de enviar el push
//   para evitar notificaciones duplicadas.

import { z } from "zod";
import type { StoreResult } from "./portfolios";
import { decimalString, internalError, invalidRequest, mapRpcError, type Outcome } from "./rpc";
import { ASSET_CLASSES } from "./sales";

export const ALERT_CONDITIONS = ["above", "below"] as const;
export type AlertCondition = (typeof ALERT_CONDITIONS)[number];

// ---------- Filas de la base (numeric como texto) ----------

export interface PriceAlertRow {
  id: string;
  user_id: string;
  portfolio_id: string;
  symbol: string;
  asset_class: string;
  source_name: string | null;
  condition: string;
  target_price: string;
  active: boolean;
  triggered_at: string | null;
  created_at: string;
}

export interface NewPriceAlert {
  portfolio_id: string;
  symbol: string;
  asset_class: string;
  source_name: string | null;
  condition: AlertCondition;
  target_price: string;
}

export type PriceAlertPatch = Partial<{
  active: boolean;
  condition: AlertCondition;
  target_price: string;
  triggered_at: string | null;
}>;

export interface PushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  created_at: string;
}

export interface NewPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface AlertStore {
  listAlerts(portfolioId: string): Promise<StoreResult<PriceAlertRow[]>>;
  createAlert(input: NewPriceAlert): Promise<StoreResult<PriceAlertRow>>;
  updateAlert(id: string, patch: PriceAlertPatch): Promise<StoreResult<PriceAlertRow | null>>;
  deleteAlert(id: string): Promise<StoreResult<boolean>>;
  upsertPushSubscription(input: NewPushSubscription): Promise<StoreResult<PushSubscriptionRow>>;
  deletePushSubscription(endpoint: string): Promise<StoreResult<boolean>>;
}

// ---------- Forma de la API (camelCase) ----------

export interface PriceAlert {
  id: string;
  portfolioId: string;
  symbol: string;
  assetClass: string;
  sourceName: string | null;
  condition: string;
  targetPrice: string;
  active: boolean;
  triggeredAt: string | null;
  createdAt: string;
}

export interface PushSubscriptionDto {
  id: string;
  endpoint: string;
  createdAt: string;
}

const toAlert = (row: PriceAlertRow): PriceAlert => ({
  id: row.id,
  portfolioId: row.portfolio_id,
  symbol: row.symbol,
  assetClass: row.asset_class,
  sourceName: row.source_name,
  condition: row.condition,
  targetPrice: row.target_price,
  active: row.active,
  triggeredAt: row.triggered_at,
  createdAt: row.created_at,
});

const toSubscription = (row: PushSubscriptionRow): PushSubscriptionDto => ({
  id: row.id,
  endpoint: row.endpoint,
  createdAt: row.created_at,
});

// ---------- Validación ----------

const id = (label: string) => z.uuid({ message: `${label} debe ser un UUID` });

export const createAlertSchema = z.object({
  symbol: z.string().trim().min(1, { message: "El símbolo es obligatorio" }).toUpperCase(),
  assetClass: z.enum(ASSET_CLASSES),
  sourceName: z.string().trim().min(1).nullable().optional(),
  condition: z.enum(ALERT_CONDITIONS),
  targetPrice: decimalString({ min: "positive", label: "El precio objetivo" }),
});

export const updateAlertSchema = z
  .object({
    active: z.boolean().optional(),
    condition: z.enum(ALERT_CONDITIONS).optional(),
    targetPrice: decimalString({ min: "positive", label: "El precio objetivo" }).optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, { message: "No hay campos para actualizar" });

export const pushSubscriptionSchema = z.object({
  endpoint: z.url({ message: "endpoint debe ser una URL válida" }),
  p256dh: z.string().trim().min(1, { message: "p256dh es obligatorio" }),
  auth: z.string().trim().min(1, { message: "auth es obligatorio" }),
});

export const deletePushSubscriptionSchema = z.object({
  endpoint: z.url({ message: "endpoint debe ser una URL válida" }),
});

// ---------- Casos de uso CRUD ----------

type OnError = (error: unknown) => void;

const ALERT_MESSAGES = {
  notFound: "La alerta no existe",
  internal: "No se pudo acceder a las alertas",
};

const PUSH_MESSAGES = {
  notFound: "La suscripción no existe",
  internal: "No se pudo acceder a las suscripciones push",
};

export async function listAlerts(
  portfolioId: unknown,
  store: AlertStore,
  onError: OnError,
): Promise<Outcome<PriceAlert[]>> {
  const parsedId = id("portfolioId").safeParse(portfolioId);
  if (!parsedId.success) return invalidRequest("El portfolio no es válido", parsedId.error);

  const result = await safe(() => store.listAlerts(parsedId.data), onError);
  if (!result) return internalError(ALERT_MESSAGES.internal);
  if (result.error) return mapRpcError(result.error, ALERT_MESSAGES, onError);
  return { status: 200, body: result.data.map(toAlert) };
}

export async function createAlert(
  portfolioId: unknown,
  input: unknown,
  store: AlertStore,
  onError: OnError,
): Promise<Outcome<PriceAlert>> {
  const parsedId = id("portfolioId").safeParse(portfolioId);
  if (!parsedId.success) return invalidRequest("El portfolio no es válido", parsedId.error);

  const parsed = createAlertSchema.safeParse(input);
  if (!parsed.success) return invalidRequest("La alerta no es válida", parsed.error);

  const a = parsed.data;
  const result = await safe(
    () =>
      store.createAlert({
        portfolio_id: parsedId.data,
        symbol: a.symbol,
        asset_class: a.assetClass,
        source_name: a.sourceName ?? null,
        condition: a.condition,
        target_price: a.targetPrice,
      }),
    onError,
  );
  if (!result) return internalError(ALERT_MESSAGES.internal);
  if (result.error) {
    return mapRpcError(
      result.error,
      { ...ALERT_MESSAGES, notFound: "El portfolio no existe", forbiddenAsNotFound: true },
      onError,
    );
  }
  return { status: 201, body: toAlert(result.data) };
}

export async function updateAlert(
  alertId: unknown,
  input: unknown,
  store: AlertStore,
  onError: OnError,
): Promise<Outcome<PriceAlert>> {
  const parsedId = id("alertId").safeParse(alertId);
  if (!parsedId.success) return invalidRequest("La alerta no es válida", parsedId.error);

  const parsed = updateAlertSchema.safeParse(input);
  if (!parsed.success) return invalidRequest("Los cambios no son válidos", parsed.error);

  const p = parsed.data;
  const patch: PriceAlertPatch = {};
  if (p.active !== undefined) {
    patch.active = p.active;
    // Si se reactiva una alerta ya disparada, se limpia triggered_at para que pueda volver a sonar.
    if (p.active) patch.triggered_at = null;
  }
  if (p.condition !== undefined) patch.condition = p.condition;
  if (p.targetPrice !== undefined) patch.target_price = p.targetPrice;

  const result = await safe(() => store.updateAlert(parsedId.data, patch), onError);
  if (!result) return internalError(ALERT_MESSAGES.internal);
  if (result.error) return mapRpcError(result.error, ALERT_MESSAGES, onError);
  if (!result.data) return { status: 404, body: { error: "not_found", message: ALERT_MESSAGES.notFound } };
  return { status: 200, body: toAlert(result.data) };
}

export async function deleteAlert(
  alertId: unknown,
  store: AlertStore,
  onError: OnError,
): Promise<Outcome<null>> {
  const parsedId = id("alertId").safeParse(alertId);
  if (!parsedId.success) return invalidRequest("La alerta no es válida", parsedId.error);

  const result = await safe(() => store.deleteAlert(parsedId.data), onError);
  if (!result) return internalError(ALERT_MESSAGES.internal);
  if (result.error) return mapRpcError(result.error, ALERT_MESSAGES, onError);
  if (!result.data) return { status: 404, body: { error: "not_found", message: ALERT_MESSAGES.notFound } };
  return { status: 204, body: null };
}

export async function registerPushSubscription(
  input: unknown,
  store: AlertStore,
  onError: OnError,
): Promise<Outcome<PushSubscriptionDto>> {
  const parsed = pushSubscriptionSchema.safeParse(input);
  if (!parsed.success) return invalidRequest("La suscripción push no es válida", parsed.error);

  const result = await safe(() => store.upsertPushSubscription(parsed.data), onError);
  if (!result) return internalError(PUSH_MESSAGES.internal);
  if (result.error) return mapRpcError(result.error, PUSH_MESSAGES, onError);
  return { status: 201, body: toSubscription(result.data) };
}

export async function unregisterPushSubscription(
  input: unknown,
  store: AlertStore,
  onError: OnError,
): Promise<Outcome<null>> {
  const parsed = deletePushSubscriptionSchema.safeParse(input);
  if (!parsed.success) return invalidRequest("El endpoint no es válido", parsed.error);

  const result = await safe(() => store.deletePushSubscription(parsed.data.endpoint), onError);
  if (!result) return internalError(PUSH_MESSAGES.internal);
  if (result.error) return mapRpcError(result.error, PUSH_MESSAGES, onError);
  return { status: 204, body: null };
}

// ---------- Motor de chequeo (EventBridge Scheduler) ----------

export interface CachedPrice {
  symbol: string;
  asset_class: string;
  price: string;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
}

export interface PushSender {
  send(
    subscription: Pick<PushSubscriptionRow, "endpoint" | "p256dh" | "auth">,
    payload: PushPayload,
  ): Promise<{ ok: true } | { ok: false; gone: boolean; error: unknown }>;
}

export interface AlertCheckStore {
  listActiveAlerts(): Promise<PriceAlertRow[]>;
  getPricesForSymbols(symbols: string[]): Promise<CachedPrice[]>;
  // Marca active = false y triggered_at = now() SOLO si seguía active = true.
  // Devuelve true si esta ejecución la disparó (idempotencia).
  markTriggered(alertId: string, triggeredAt: string): Promise<boolean>;
  listSubscriptionsForUser(userId: string): Promise<PushSubscriptionRow[]>;
  deleteSubscriptionById(id: string): Promise<void>;
}

export interface AlertCheckSummary {
  checked: number;
  triggered: number;
  sent: number;
  removedSubscriptions: number;
}

// Comparación decimal exacta sin pasar por float de JavaScript.
export function compareDecimalStrings(a: string, b: string): number {
  const [aInt = "0", aFrac = ""] = a.split(".");
  const [bInt = "0", bFrac = ""] = b.split(".");
  const scale = Math.max(aFrac.length, bFrac.length);
  const aBig = BigInt(aInt + aFrac.padEnd(scale, "0"));
  const bBig = BigInt(bInt + bFrac.padEnd(scale, "0"));
  return aBig < bBig ? -1 : aBig > bBig ? 1 : 0;
}

export function isAlertConditionMet(condition: string, currentPrice: string, targetPrice: string): boolean {
  const cmp = compareDecimalStrings(currentPrice, targetPrice);
  if (condition === "above") return cmp >= 0;
  if (condition === "below") return cmp <= 0;
  return false;
}

export async function checkActiveAlerts(
  store: AlertCheckStore,
  sender: PushSender,
  onError: OnError,
  nowIso: () => string = () => new Date().toISOString(),
): Promise<AlertCheckSummary> {
  const alerts = await store.listActiveAlerts();
  if (alerts.length === 0) return { checked: 0, triggered: 0, sent: 0, removedSubscriptions: 0 };

  const symbols = [...new Set(alerts.map((a) => a.symbol))];
  const prices = await store.getPricesForSymbols(symbols);
  const priceMap = new Map<string, string>();
  for (const p of prices) {
    const key = `${p.symbol.toUpperCase()}:${p.asset_class}`;
    if (!priceMap.has(key)) priceMap.set(key, p.price);
  }

  let triggered = 0;
  let sent = 0;
  let removedSubscriptions = 0;

  for (const alert of alerts) {
    const currentPrice = priceMap.get(`${alert.symbol.toUpperCase()}:${alert.asset_class}`);
    if (!currentPrice) continue;
    if (!isAlertConditionMet(alert.condition, currentPrice, alert.target_price)) continue;

    // Idempotencia: solo envía push si esta ejecución logró marcarla como disparada.
    const won = await store.markTriggered(alert.id, nowIso());
    if (!won) continue;
    triggered++;

    const subs = await store.listSubscriptionsForUser(alert.user_id);
    const dirLabel = alert.condition === "above" ? "superó" : "bajó de";
    const payload: PushPayload = {
      title: `Alerta de precio: ${alert.symbol}`,
      body: `${alert.symbol} ${dirLabel} US$ ${alert.target_price} (actual: US$ ${currentPrice})`,
      url: "/alertas/",
    };

    for (const sub of subs) {
      const outcome = await sender.send(sub, payload);
      if (outcome.ok) {
        sent++;
      } else if (outcome.gone) {
        await store.deleteSubscriptionById(sub.id);
        removedSubscriptions++;
      } else {
        onError(outcome.error);
      }
    }
  }

  return { checked: alerts.length, triggered, sent, removedSubscriptions };
}

async function safe<T>(call: () => Promise<T>, onError: OnError): Promise<T | null> {
  try {
    return await call();
  } catch (error) {
    onError(error);
    return null;
  }
}