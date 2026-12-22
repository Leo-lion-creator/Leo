// Startet die App auch ohne Netz: erst aus dem Speicher, im Hintergrund auffrischen.
const CACHE = "einkauf-v3";
const FILES = ["./", "app.js", "abteilungen.js", "config.js", "style.css", "manifest.webmanifest", "manifest-ios.webmanifest", "icon-192.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
// Nach einem Update alte Fassung löschen (nur unsere, die Geschenke-App teilt sich den Speicher) und offene Seiten neu laden.
self.addEventListener("activate", e => e.waitUntil((async () => {
  const old = (await caches.keys()).filter(k => k.startsWith("einkauf-") && k !== CACHE);
  await Promise.all(old.map(k => caches.delete(k)));
  await self.clients.claim();
  if (old.length) for (const c of await self.clients.matchAll({ type: "window" })) c.navigate(c.url).catch(() => {});
})()));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // Einladungscode nicht mit abspeichern
  const key = url.origin + url.pathname;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(key);
    const fresh = fetch(e.request).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
    if (!hit) return fresh;
    e.waitUntil(fresh.catch(() => {}));
    return hit;
  }));
});

/* ---------- Nachrichten ---------- */
// Der Anstoß kommt ohne Inhalt an. Den Text holen wir selbst aus der Familienliste.
importScripts("config.js");
const code = new URLSearchParams(self.location.search).get("l");
self.addEventListener("push", e => e.waitUntil((async () => {
  let note;
  try { note = await (await fetch(`${self.DB_URL}/listen/${code}/note.json`, { cache: "no-store", signal: AbortSignal.timeout(8000) })).json(); } catch {}
  await self.registration.showNotification(note?.title || "Einkaufsliste", {
    body: note?.body || "Es gibt etwas Neues.", icon: "icon-192.png", tag: "liste-" + (note?.by || ""), renotify: true, lang: "de",
  });
})()));
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).find(c => c.url.startsWith(self.registration.scope));
    return open ? open.focus() : self.clients.openWindow("./" + (code ? "?l=" + code : ""));
  })());
});
