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