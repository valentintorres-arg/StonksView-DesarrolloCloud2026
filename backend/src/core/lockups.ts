// Vencimientos de lockup y avisos Web Push (tarea 5.15, issue #96).
//
// Se ejecuta desde CheckAlertsFunction (EventBridge cada 15 min) sin requerir
// columnas nuevas en la base: notifica una vez al día en la ventana 12:00–12:14 UTC
// (09:00–09:14 hora Argentina) cuando faltan 3 días o 1 día para la liberación.

import type { PushPayload, PushSender, PushSubscriptionRow } from "./alerts";

export const LOCKUP_NOTIFY_DAYS = [3, 1] as const;
const NOTIFY_WINDOW_UTC_HOUR = 12;
const NOTIFY_WINDOW_UTC_MINUTE_MAX = 15;
const MS_PER_DAY = 86_400_000;

export interface UpcomingLockupRow {
  id: string;
  portfolio_id: string;
  user_id: string;
  symbol: string;
  asset_class: string;
  quantity: string;
  source_name: string;
  lockup_expiry: string;
}

export interface LockupCheckStore {
  listUpcomingLockups(fromIso: string, toIso: string): Promise<UpcomingLockupRow[]>;
  listSubscriptionsForUser(userId: string): Promise<PushSubscriptionRow[]>;
  deleteSubscriptionById(id: string): Promise<void>;
}

export interface LockupCheckSummary {
  skippedWindow: boolean;
  checked: number;
  notified: number;
  sent: number;
  removedSubscriptions: number;
}

// Ventana diaria de 15 minutos (12:00–12:14 UTC = 09:00–09:14 ART) para evitar
// envíos duplicados entre ejecuciones consecutivas de EventBridge (rate 15m).
export function isLockupNotificationWindow(now: Date): boolean {
  return now.getUTCHours() === NOTIFY_WINDOW_UTC_HOUR && now.getUTCMinutes() < NOTIFY_WINDOW_UTC_MINUTE_MAX;
}

// Diferencia en días calendario (UTC) entre la fecha de hoy y `lockupExpiry`.
export function calendarDaysUntil(lockupExpiryIso: string, now: Date): number {
  const expiryDay = Date.parse(`${lockupExpiryIso.slice(0, 10)}T00:00:00.000Z`);
  const todayDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((expiryDay - todayDay) / MS_PER_DAY);
}

export async function checkUpcomingLockups(
  store: LockupCheckStore,
  sender: PushSender,
  onError: (error: unknown) => void,
  now: () => Date = () => new Date(),
): Promise<LockupCheckSummary> {
  const current = now();
  if (!isLockupNotificationWindow(current)) {
    return { skippedWindow: true, checked: 0, notified: 0, sent: 0, removedSubscriptions: 0 };
  }

  const fromIso = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), current.getUTCDate())).toISOString();
  const maxDays = Math.max(...LOCKUP_NOTIFY_DAYS) + 1;
  const toIso = new Date(
    Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), current.getUTCDate() + maxDays),
  ).toISOString();

  const lockups = await store.listUpcomingLockups(fromIso, toIso);
  if (lockups.length === 0) {
    return { skippedWindow: false, checked: 0, notified: 0, sent: 0, removedSubscriptions: 0 };
  }

  let notified = 0;
  let sent = 0;
  let removedSubscriptions = 0;
  const subsByUser = new Map<string, PushSubscriptionRow[]>();

  for (const item of lockups) {
    const daysLeft = calendarDaysUntil(item.lockup_expiry, current);
    if (!LOCKUP_NOTIFY_DAYS.includes(daysLeft as (typeof LOCKUP_NOTIFY_DAYS)[number])) continue;

    notified++;
    let subs = subsByUser.get(item.user_id);
    if (!subs) {
      subs = await store.listSubscriptionsForUser(item.user_id);
      subsByUser.set(item.user_id, subs);
    }

    const whenLabel = daysLeft === 1 ? "mañana" : `en ${daysLeft} días`;
    const payload: PushPayload = {
      title: `Vencimiento de lockup: ${item.symbol}`,
      body: `${item.quantity} ${item.symbol} en ${item.source_name} se libera ${whenLabel}.`,
      url: `/tenencias/?lote=${encodeURIComponent(item.id)}`,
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

  return { skippedWindow: false, checked: lockups.length, notified, sent, removedSubscriptions };
}