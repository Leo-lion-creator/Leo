// Startet die App auch ohne Netz. Updates kommen immer als ganzes Paket: Ändert sich version.js,
// lädt der Browser alle Dateien frisch und die App lädt sich neu.
importScripts("version.js", "config.js");
const CACHE = "einkauf-" + self.VERSION;
const FILES = ["./", "app.js", "foto.js", "bild.js", "abteilungen.js", "version.js", "config.js", "style.css", "manifest.webmanifest", "manifest-ios.webmanifest", "icon-192.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil((async () => {
  // Nur eigene alte Pakete löschen, die Geschenke-App teilt sich den Speicher.
  const old = (await caches.keys()).filter(k => (k.startsWith("einkauf-") && k !== CACHE) || (k.startsWith("ekl-ocr-") && k !== OCR));
  await Promise.all(old.map(k => caches.delete(k)));
  await self.clients.claim();
  // Versionen 1 bis 3 können sich noch nicht selbst neu laden.
  if (old.some(k => /^einkauf-v\d$/.test(k))) for (const c of await self.clients.matchAll({ type: "window" })) c.navigate(c.url).catch(() => {});
})()));
// Die Texterkennung ist groß: erst bei Bedarf laden und über Updates hinweg behalten.
// Bei neuen Dateien in ocr/ die Nummer erhöhen.
const OCR = "ekl-ocr-1", OCR_PATH = new URL("ocr/", self.location.href).pathname;
const CACHED = new Set(FILES.map(f => new URL(f, self.location.href).pathname));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  // Mit ?t= fragt die Entwickler-App bewusst am Speicher vorbei.
  const ocr = url.pathname.startsWith(OCR_PATH);
  if (e.request.method !== "GET" || url.origin !== location.origin || !(ocr || CACHED.has(url.pathname)) || url.searchParams.has("t")) return;
  const key = url.origin + url.pathname; // Einladungscode nicht mit abspeichern
  e.respondWith(caches.open(ocr ? OCR : CACHE).then(async c => {
    const hit = await c.match(key);
    if (hit) return hit;
    const r = await fetch(e.request);
    if (r.ok) c.put(key, r.clone());
    return r;
  }));
});

/* ---------- Nachrichten ---------- */
// Der Anstoß kommt ohne Inhalt an. Den Text holen wir selbst aus der Familienliste.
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
