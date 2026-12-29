/* TRCKR Web Push Service Worker — Multi-browser (Chrome, Edge, Firefox, Safari/iOS PWA) */

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function sanitizeUrl(candidate) {
  if (typeof candidate !== "string") return "/dashboard";
  const trimmed = candidate.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/dashboard";
  }
  return trimmed;
}

self.addEventListener("push", (event) => {
  let payload = {
    title: "You have a planner reminder",
    body: "Open TRCKR to view your reminder.",
    url: "/dashboard",
    tag: "trckr-reminder",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = {
          title:
            typeof parsed.title === "string" && parsed.title.trim().length > 0
              ? parsed.title.trim()
              : payload.title,
          body:
            typeof parsed.body === "string" && parsed.body.trim().length > 0
              ? parsed.body.trim()
              : payload.body,
          url: sanitizeUrl(parsed.url),
          tag:
            typeof parsed.tag === "string" && parsed.tag.trim().length > 0
              ? parsed.tag.trim()
              : payload.tag,
          icon:
            typeof parsed.icon === "string" && parsed.icon.startsWith("/")
              ? parsed.icon
              : payload.icon,
          badge:
            typeof parsed.badge === "string" && parsed.badge.startsWith("/")
              ? parsed.badge
              : payload.badge,
        };
      }
    } catch {
      const text = event.data.text();
      if (text && text.trim().length > 0) {
        payload.body = text.trim();
      }
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      badge: payload.badge,
      tag: payload.tag,
      renotify: false,
      requireInteraction: false,
      data: { url: payload.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetPath = sanitizeUrl(event.notification.data && event.notification.data.url);
  const fullTargetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url && client.url.startsWith(self.location.origin) && "focus" in client) {
            return client.focus().then((focused) => {
              if (focused && "navigate" in focused) {
                return focused.navigate(fullTargetUrl);
              }
              return undefined;
            });
          }
        }
        return self.clients.openWindow(fullTargetUrl);
      }),
  );
});
