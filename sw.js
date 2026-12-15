const CACHE_NAME = "fetal-movement-tracker-v5";
const API_PATH_PREFIX = new URL("./api/", self.location.href).pathname;

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./index.html?widget=1",
  "./privacy.html",
  "./terms.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 동기화/정보 API는 캐시하지 않고 항상 네트워크로 전달
  if (url.pathname.startsWith(API_PATH_PREFIX)) {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(JSON.stringify({ ok: false, offline: true }), {
            status: 200,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          })
      )
    );
    return;
  }

  // 정적 앱 자산: 네트워크 우선, 오프라인 시 캐시 폴백
  event.respondWith(
    fetch(request)
      .then((networkRes) => {
        if (networkRes && networkRes.ok && networkRes.type === "basic") {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return networkRes;
      })
      .catch(async () => {
        const directMatch = await caches.match(request);
        if (directMatch) return directMatch;

        if (request.mode === "navigate") {
          if (url.searchParams.get("widget") === "1") {
            return (
              (await caches.match("./index.html?widget=1")) ||
              (await caches.match("./index.html"))
            );
          }
          return (
            (await caches.match("./index.html")) ||
            (await caches.match("./"))
          );
        }

        return new Response("Offline", {
          status: 503,
          statusText: "Service Unavailable",
        });
      })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) || "./index.html";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        // 일반 앱 창을 우선 포커스
        const mainClient = clientList.find(
          (c) => c.url && !c.url.includes("widget=1")
        );
        const targetClient = mainClient || clientList[0];
        if (targetClient && "focus" in targetClient) {
          return targetClient.focus();
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
