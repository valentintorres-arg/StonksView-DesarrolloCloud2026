// Envío de Web Push con VAPID, compartido por las Lambdas programadas
// (alertas y resumen semanal). null si faltan las claves VAPID.

import * as webpush from "web-push";
import type { PushPayload, PushSender, PushSubscriptionRow } from "../core/alerts";

export function createWebPushSender(): PushSender | null {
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
