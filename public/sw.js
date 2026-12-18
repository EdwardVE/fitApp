const CACHE = "fita-1";
const ARCHIVOS = ["/", "/app.js", "/agenda.js", "/estilo.css", "/manifest.webmanifest", "/icono-180.png", "/icono-192.png"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS))); });
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
// Primero la red, y sin internet la copia guardada.
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const r = await fetch(e.request, { signal: AbortSignal.timeout(4000) });
      if (r.ok) c.put(e.request, r.clone());
      return r;
    } catch { return (await c.match(e.request, { ignoreSearch: true })) ?? (await c.match("/")); }
  })());
});
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.titulo ?? "Fita te espera", { body: d.texto ?? "Tienes un pendiente", tag: d.tag ?? "toma", renotify: true, icon: "/icono-192.png" }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil((async () => {
    const [v] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    return v ? v.focus() : self.clients.openWindow("/");
  })());
});
