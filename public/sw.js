self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {};
  const title = data.title || "AquaPulse Alert";
  const options = {
    body: data.body || "Pipeline anomaly detected.",
    icon: "/apple-icon.png",
    badge: "/apple-icon.png",
    vibrate: new Array(200, 100, 200),
    data: { url: data.url || "/" },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow(event.notification.data.url));
});
