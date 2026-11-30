// Lambda programada (EventBridge) que evalúa alertas activas y envía Web Push (tarea 4.5).

import { checkActiveAlerts } from "../core/alerts";
import { createWebPushSender } from "./web-push";
import { supabaseServiceAlertCheckStore } from "./alert-store";
import { checkUpcomingLockups } from "../core/lockups";

export async function handler() {
  const store = supabaseServiceAlertCheckStore();
  if (!store) {
    console.warn("CheckAlertsFunction: falta SUPABASE_SERVICE_ROLE_KEY, se omite la ejecución.");
    return { skipped: true };
  }

  const sender = createWebPushSender() ?? {
    async send() {
      return { ok: false as const, gone: false, error: new Error("VAPID no configurado") };
    },
  };

  const onPushError = (error: unknown) => console.error("Error enviando Web Push", error);
  const summary = await checkActiveAlerts(store, sender, onPushError);
  const lockups = await checkUpcomingLockups(store, sender, onPushError);

  console.info(JSON.stringify({ msg: "check_alerts", ...summary, lockups }));
  return { ...summary, lockups };
}