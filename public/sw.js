/* Aura Web Push + Static Asset Cache Service Worker */

const STATIC_CACHE_NAME = "aura-static-v1";
const PRESERVED_CACHES = new Set([STATIC_CACHE_NAME, "aura-tts-audio-v2"]);
const STATIC_EXT_RE = /\.(?:js|mjs|css|png|jpg|jpeg|webp|avif|svg|ico|woff2?|glb|json)$/i;

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => !PRESERVED_CACHES.has(k))
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isCacheableStaticRequest(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) return false;
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/images/") ||
    url.pathname.startsWith("/fonts/") ||
    url.pathname.startsWith("/models/") ||
    STATIC_EXT_RE.test(url.pathname)
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // API & auth routes: strictly network-first (never serve stale cross-user data).
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) {
    return;
  }

  // Static JS/CSS/images/fonts/models: stale-while-revalidate for instant tab switches.
  if (isCacheableStaticRequest(url)) {
    event.respondWith(
      caches.open(STATIC_CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          const networkPromise = fetch(req)
            .then((res) => {
              if (res && res.ok && res.type === "basic") {
                void cache.put(req, res.clone());
              }
              return res;
            })
            .catch(() => cached || Response.error());
          return cached || networkPromise;
        }),
      ),
    );
  }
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
    body: "Open Aura to view your reminder.",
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
