// Resumen semanal por notificación (tarea 5.19, issue #100). Una vez por
// semana, a cada usuario con notificaciones activadas le llega un push con
// el patrimonio de cada portfolio y cuánto cambió en la semana, calculado
// con las fotos diarias (tarea 5.11): la última foto contra la de hace 7 días.

import type { PushPayload, PushSender, PushSubscriptionRow } from "./alerts";

export interface WeeklyPortfolio {
  id: string;
  name: string;
  base_currency: string;
}

export interface WeeklySnapshot {
  total_value: string;
  created_at: string;
}

export interface WeeklySummaryStore {
  // Usuarios con al menos una suscripción de Web Push.
  listUsersWithSubscriptions(): Promise<string[]>;
  listPortfoliosForUser(userId: string): Promise<WeeklyPortfolio[]>;
  // Fotos del portfolio desde `since`, de la más vieja a la más nueva.
  listSnapshotsSince(portfolioId: string, since: string): Promise<WeeklySnapshot[]>;
  listSubscriptionsForUser(userId: string): Promise<PushSubscriptionRow[]>;
  deleteSubscriptionById(id: string): Promise<void>;
}

export interface WeeklySummaryResult {
  users: number;
  sent: number;
  skipped: number;
  failed: number;
  removedSubscriptions: number;
}

export interface PortfolioWeek {
  name: string;
  currency: string;
  value: number;
  change: number | null;
  changePercent: number | null;
}

const DAY_MS = 86_400_000;

// La semana de un portfolio: última foto y la más cercana a 7 días antes.
export function portfolioWeek(portfolio: WeeklyPortfolio, snapshots: WeeklySnapshot[], now: Date): PortfolioWeek | null {
  if (snapshots.length === 0) return null;
  const last = snapshots.at(-1)!;
  const target = now.getTime() - 7 * DAY_MS;
  const start = snapshots.reduce((best, s) =>
    Math.abs(Date.parse(s.created_at) - target) < Math.abs(Date.parse(best.created_at) - target) ? s : best,
  );
  const value = Number(last.total_value);
  // Con una sola foto (o la de inicio es la última) no hay variación que contar.
  if (start === last || Date.parse(last.created_at) - Date.parse(start.created_at) < 2 * DAY_MS) {
    return { name: portfolio.name, currency: portfolio.base_currency, value, change: null, changePercent: null };
  }
  const startValue = Number(start.total_value);
  const change = value - startValue;
  return {
    name: portfolio.name,
    currency: portfolio.base_currency,
    value,
    change,
    changePercent: startValue > 0 ? (change / startValue) * 100 : null,
  };
}

const money = (n: number, currency: string) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
const signedPercent = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1).replace(".", ",")} %`;

export function buildWeeklyPayload(weeks: PortfolioWeek[]): PushPayload {
  const lines = weeks.slice(0, 3).map((w) => {
    const change = w.changePercent === null ? "" : ` (${signedPercent(w.changePercent)} en la semana)`;
    return `${weeks.length > 1 ? `${w.name}: ` : ""}${money(w.value, w.currency)}${change}`;
  });
  return { title: "Tu resumen semanal", body: lines.join(" · "), url: "/" };
}

export async function sendWeeklySummaries(
  store: WeeklySummaryStore,
  sender: PushSender,
  { now = new Date(), onError = () => undefined }: { now?: Date; onError?: (error: unknown) => void } = {},
): Promise<WeeklySummaryResult> {
  const result: WeeklySummaryResult = { users: 0, sent: 0, skipped: 0, failed: 0, removedSubscriptions: 0 };
  const since = new Date(now.getTime() - 9 * DAY_MS).toISOString();

  for (const userId of await store.listUsersWithSubscriptions()) {
    result.users++;
    try {
      const weeks: PortfolioWeek[] = [];
      for (const p of await store.listPortfoliosForUser(userId)) {
        const week = portfolioWeek(p, await store.listSnapshotsSince(p.id, since), now);
        if (week) weeks.push(week);
      }
      // Sin fotos en la semana no hay nada que contar.
      if (weeks.length === 0) {
        result.skipped++;
        continue;
      }
      const payload = buildWeeklyPayload(weeks);
      for (const sub of await store.listSubscriptionsForUser(userId)) {
        const sent = await sender.send(sub, payload);
        if (sent.ok) result.sent++;
        else if (sent.gone) {
          await store.deleteSubscriptionById(sub.id);
          result.removedSubscriptions++;
        } else {
          result.failed++;
          onError(sent.error);
        }
      }
    } catch (error) {
      // Un usuario que falla no frena a los demás.
      result.failed++;
      onError({ userId, error });
    }
  }
  return result;
}
