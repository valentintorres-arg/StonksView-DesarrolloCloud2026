self.addEventListener("push", (event) => {
    if (!event.data) return;
    let data = { title: "StonksView", body: "Se disparó una alerta de precio.", url: "/alertas/" };
    try {
      data = { ...data, ...event.data.json() };
    } catch {
      data.body = event.data.text();
    }
  
    event.waitUntil(
      self.registration.showNotification(data.title, {
        body: data.body,
        data: { url: data.url || "/alertas/" },
      }),
    );
  });
  
  self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const targetUrl = event.notification.data?.url || "/alertas/";
    event.waitUntil(self.clients.openWindow(targetUrl));
  });
// ---------- PWA (issue #113) ----------
// Sin conexión, las navegaciones muestran /offline.html. Los datos de la API
// nunca se cachean: siempre van a la red (son datos financieros en vivo).
const SHELL_CACHE = "stonksview-shell-v1";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll([OFFLINE_URL, "/icon.svg"])));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("stonksview-shell-") && k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE_URL)));
});