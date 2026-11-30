// Lambda programada (EventBridge) del resumen semanal por Web Push (tarea
// 5.19, issue #100). Corre con la service_role: no hay usuario.

import { createClient } from "@supabase/supabase-js";
import type { PushSubscriptionRow } from "../core/alerts";
import { sendWeeklySummaries, type WeeklyPortfolio, type WeeklySnapshot, type WeeklySummaryStore } from "../core/weekly-summary";
import { createWebPushSender } from "./web-push";

function serviceStore(): WeeklySummaryStore | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const client = createClient(url, key, { auth: { persistSession: false } });
  const ok = <T>({ data, error }: { data: T | null; error: { message: string } | null }): T => {
    if (error) throw new Error(error.message);
    return (data ?? []) as T;
  };
  return {
    async listUsersWithSubscriptions() {
      const rows = ok(await client.from("push_subscriptions").select("user_id")) as Array<{ user_id: string }>;
      return [...new Set(rows.map((r) => r.user_id))];
    },
    async listPortfoliosForUser(userId) {
      return ok(await client.from("portfolios").select("id, name, base_currency").eq("user_id", userId)) as WeeklyPortfolio[];
    },
    async listSnapshotsSince(portfolioId, since) {
      return ok(
        await client
          .from("snapshots")
          .select("total_value::text, created_at")
          .eq("portfolio_id", portfolioId)
          .gte("created_at", since)
          .order("created_at", { ascending: true }),
      ) as WeeklySnapshot[];
    },
    async listSubscriptionsForUser(userId) {
      return ok(await client.from("push_subscriptions").select("*").eq("user_id", userId)) as PushSubscriptionRow[];
    },
    async deleteSubscriptionById(id) {
      const { error } = await client.from("push_subscriptions").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
  };
}

export async function handler() {
  const store = serviceStore();
  const sender = createWebPushSender();
  if (!store || !sender) {
    console.warn("WeeklySummaryFunction: faltan SUPABASE_SERVICE_ROLE_KEY o las claves VAPID, se omite la ejecución.");
    return { skipped: true };
  }
  const result = await sendWeeklySummaries(store, sender, { onError: (e) => console.error("Resumen semanal falló", e) });
  console.info(JSON.stringify({ msg: "weekly_summary", ...result }));
  return result;
}
