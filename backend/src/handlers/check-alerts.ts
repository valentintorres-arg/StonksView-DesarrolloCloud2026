// Lambda programada (EventBridge) que evalúa alertas activas y envía Web Push (tarea 4.5).

import * as webpush from "web-push";
import { checkActiveAlerts, type PushPayload, type PushSender, type PushSubscriptionRow } from "../core/alerts";
import { supabaseServiceAlertCheckStore } from "./alert-store";
import { checkUpcomingLockups } from "../core/lockups";

function createWebPushSender(): PushSender | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:alertas@stonksview.app";
  if (!publicKey || !privateKey) return null;

  webpush.setVapidDetails(subject, publicKey, privateKey);

  return {
    async send(subscription: Pick<PushSubscriptionRow, "endpoint" | "p256dh" | "auth">, payload: PushPayload) {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          JSON.stringify(payload),
        );
        return { ok: true as const };
      } catch (error) {
        const statusCode = (error as { statusCode?: number })?.statusCode;
        return { ok: false as const, gone: statusCode === 404 || statusCode === 410, error };
      }
    },
  };
}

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