"use strict";
const $ = id => document.getElementById(id);
const COLORS = [["Rot", "#c62f3b"], ["Blau", "#1f66c1"], ["Orange", "#b45309"], ["Lila", "#7c3fbf"], ["Türkis", "#0b7a80"], ["Pink", "#bf2a7c"], ["Grün", "#3f7a1c"], ["Braun", "#7a5038"], ["Grau", "#56616e"], ["Nachtblau", "#2f3a8f"]];
const DAY = 864e5;
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem("ekl." + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("ekl." + k, JSON.stringify(v)); } catch {} },
};
const newId = () => Date.now().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(5)), b => b.toString(36).padStart(2, "0")).join("");
const codeFrom = s => { const m = /[?&]l=([\w-]{16,})/.exec(s) || /^([\w-]{16,})$/.exec(s.trim()); return m && m[1]; };

const DB = (window.DB_URL || "").replace(/\/+$/, "");
let code = codeFrom(location.search) || store.get("code");
if (code && code !== store.get("code")) {
  // Andere Liste als bisher: nichts von der alten mitnehmen.
  for (const k of ["server", "queue", "me"]) store.set(k, null);
  store.set("code", code);
}
const inviteUrl = () => location.origin + location.pathname + (code ? "?l=" + code : "");
if (code && !location.search) history.replaceState(null, "", inviteUrl());

/* ---------- Daten: letzter Stand vom Server + eigene, noch nicht gesendete Änderungen ---------- */
let server = store.get("server", {}) || {};
let queue = store.get("queue", []) || [];
let me = store.get("me");
let loaded = !DB, online = !DB, denied = false, sending = false, stream = null;

function put(root, path, value) {
  const keys = path.split("/").filter(Boolean);
  if (!keys.length) return value || {};
  let o = root;
  for (const k of keys.slice(0, -1)) o = o[k] = (o[k] && typeof o[k] === "object") ? o[k] : {};
  const last = keys[keys.length - 1];
  if (value === null) delete o[last]; else o[last] = value;
  return root;
}
const applyPatch = (root, patch, base = "") => {
  for (const [p, v] of Object.entries(patch)) root = put(root, base + "/" + p, structuredClone(v));
  return root;
};
const view = () => queue.reduce((s, p) => applyPatch(s, p), structuredClone(server));

function change(patch) {
  queue.push(patch);
  store.set("queue", queue);
  render();
  flush();
}
async function flush() {
  if (sending) return;
  sending = true;
  try {
    while (queue.length) {
      const patch = queue[0];
      if (DB) {
        const r = await fetch(`${DB}/listen/${code}.json?print=silent`, { method: "PATCH", body: JSON.stringify(patch), signal: AbortSignal.timeout(15000) });
        if (r.status === 401 || r.status === 403) { denied = true; break; }
        if (!r.ok && r.status !== 400) break; // später erneut versuchen
        if (r.ok) server = applyPatch(server, patch);
      } else server = applyPatch(server, patch);
      queue.shift();
      store.set("server", server);
      store.set("queue", queue);
    }
  } catch { /* kein Netz: bleibt in der Warteschlange */ }
  sending = false;
  render();
}
function connect() {
  if (!DB || !code) return;
  stream?.close();
  const es = stream = new EventSource(`${DB}/listen/${code}.json`);
  const got = fn => e => {
    if (es !== stream) return;
    const { path, data } = JSON.parse(e.data);
    server = fn(path, data);
    loaded = online = true; denied = false;
    store.set("server", server);
    render();
    flush();
  };
  es.addEventListener("put", got((path, data) => put(server, path, data)));
  es.addEventListener("patch", got((path, data) => applyPatch(server, data, path)));
  es.addEventListener("cancel", () => { denied = true; render(); });
  es.onerror = async () => {
    if (es !== stream) return;
    online = false;
    render();
    if (es.readyState === EventSource.CLOSED) {
      try { const r = await fetch(`${DB}/listen/${code}.json?shallow=true`); denied = r.status === 401 || r.status === 403; } catch {}
      render();
      setTimeout(() => es === stream && connect(), 5000);
    }
  };
}

/* ---------- Anzeige ---------- */
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const items = s => Object.entries(s.items || {}).filter(([, i]) => i && i.t).map(([id, i]) => ({ id, ...i }))
  .sort((a, b) => !!a.done - !!b.done || a.at - b.at);
function pill(person, tag = "span") {
  const p = el(tag, "pill", person?.name || "?");
  p.style.background = person?.color || "#56616e";
  return p;
}
function render() {
  const s = view(), all = items(s), people = s.people || {};
  $("list").replaceChildren(...all.map(i => {
    const li = el("li", i.done ? "ticked" : "");
    const b = el("button", "item");
    b.setAttribute("aria-pressed", !!i.done);
    b.append(el("i", "", "✓"), el("span", "", i.t));
    b.onclick = () => change({ [`items/${i.id}/done`]: i.done ? null : true });
    const x = el("button", "del", "×");
    x.setAttribute("aria-label", i.t + " entfernen");
    x.onclick = () => {
      const { id, ...data } = i;
      change({ [`items/${id}`]: null });
      toast(`„${i.t}“ entfernt`, () => change({ [`items/${id}`]: data }));
    };
    li.append(b, pill(people[i.by]), x);
    return li;
  }));
  $("empty").hidden = all.length > 0 || !loaded;
  $("done").hidden = !all.length;
  $("me").hidden = !people[me];
  if (people[me]) { $("me").textContent = people[me].name; $("me").style.background = people[me].color; }

  const l = s.last, n = l ? Object.keys(l.items || {}).length : 0;
  $("last").hidden = !(n && Date.now() - l.at < DAY);
  if (n) $("last").firstElementChild.textContent = `${people[l.by]?.name || "Jemand"} hat ${n === 1 ? "1 Sache" : n + " Sachen"} entfernt.`;

  const msg = !DB ? "Testmodus: Die Liste ist nur auf diesem Gerät."
    : denied ? "Kein Zugriff. Bitte öffne den Einladungslink noch einmal."
    : !online && queue.length ? "Kein Netz. Deine Änderungen werden später gesendet."
    : !online ? "Verbinde …" : "";
  if ($("status").textContent !== msg) $("status").textContent = msg;
  $("status").hidden = !msg;

  // Name erst abfragen, wenn wir wissen, wer schon dabei ist.
  if (loaded && !denied && !people[me] && !$("who").open) openWho();
  else if ($("who").open && !people[me]) drawPeople(people);
}
let toastTimer;
function toast(text, undo) {
  const [span, b] = $("toast").children;
  span.textContent = text;
  b.hidden = !undo;
  b.onclick = () => { $("toast").hidden = true; undo(); };
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").hidden = true, 6000);
}

/* ---------- Hinzufügen ---------- */
$("add").onsubmit = e => {
  e.preventDefault();
  // Komma trennt Einträge, aber nicht in „1,5 l Milch“.
  const words = $("text").value.split(/,(?!\d)/).map(w => w.trim()).filter(Boolean);
  const have = new Set(items(view()).filter(i => !i.done).map(i => i.t.toLowerCase()));
  const patch = {}, double = [];
  words.forEach((t, n) => {
    if (have.has(t.toLowerCase())) return double.push(t);
    have.add(t.toLowerCase());
    patch["items/" + newId()] = { t, by: me, at: Date.now() + n };
  });
  if (Object.keys(patch).length) change(patch);
  if (double.length) toast(`${double.join(", ")}: steht schon auf der Liste`);
  $("text").value = "";
  $("text").focus();
};

/* ---------- Zurücksetzen ---------- */
let shown = []; // nur was beim Öffnen zu sehen war, wird gelöscht – nicht, was gerade jemand ergänzt
$("done").onclick = () => {
  shown = items(view());
  const open = shown.filter(i => !i.done).length;
  $("clearInfo").textContent = open ? `${open === 1 ? "1 Sache ist" : open + " Sachen sind"} noch nicht abgehakt.` : "Alles ist abgehakt.";
  $("clearTicked").disabled = open === shown.length;
  $("clearTicked").hidden = !open;
  $("clear").showModal();
};
function clearItems(which) {
  const patch = {}, saved = {};
  for (const { id, ...data } of which) { patch["items/" + id] = null; saved[id] = data; }
  patch.last = { at: Date.now(), by: me, items: saved };
  $("clear").close();
  change(patch);
}
$("clearTicked").onclick = () => clearItems(shown.filter(i => i.done));
let holdTimer;
const holdStart = () => {
  if (holdTimer) return;
  $("clearAll").classList.add("on");
  holdTimer = setTimeout(() => { holdEnd(); clearItems(shown); }, 1500);
};
const holdEnd = () => { clearTimeout(holdTimer); holdTimer = null; $("clearAll").classList.remove("on"); };
$("clearAll").addEventListener("pointerdown", holdStart);
for (const t of ["pointerup", "pointerleave", "pointercancel", "blur", "keyup"]) $("clearAll").addEventListener(t, holdEnd);
$("clearAll").addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); holdStart(); } });
$("clearAll").addEventListener("contextmenu", e => e.preventDefault());
$("clear").addEventListener("close", holdEnd);
$("restore").onclick = () => {
  const patch = { last: null };
  for (const [id, i] of Object.entries(view().last?.items || {})) patch["items/" + id] = i;
  change(patch);
};

/* ---------- Name und Farbe ---------- */
let color;
function drawColors() {
  $("colors").replaceChildren(...COLORS.map(([name, c]) => {
    const b = el("button");
    b.type = "button"; b.style.background = c;
    b.setAttribute("aria-label", name);
    b.setAttribute("aria-pressed", c === color);
    b.onclick = () => { color = c; drawColors(); };
    return b;
  }));
}
function drawPeople(people) {
  $("people").replaceChildren(...Object.entries(people).map(([id, p]) => {
    const b = pill(p, "button");
    b.onclick = () => { me = id; store.set("me", me); $("who").close(); render(); };
    return b;
  }));
  document.querySelector("label[for=name]").textContent = Object.keys(people).length ? "Oder neu dabei? Dein Name" : "Dein Name";
}
function openWho() {
  const people = view().people || {}, mine = people[me];
  const used = Object.values(people).map(p => p.color);
  color = mine?.color || (COLORS.find(([, c]) => !used.includes(c)) || COLORS[0])[1];
  $("who").querySelector("h2").textContent = mine ? "Dein Name und deine Farbe" : "Wer bist du?";
  $("name").value = mine?.name || "";
  $("whoClose").hidden = !mine;
  if (mine) { $("people").replaceChildren(); document.querySelector("label[for=name]").textContent = "Dein Name"; }
  else drawPeople(people);
  drawColors();
  $("who").showModal();
}
$("me").onclick = openWho;
$("who").addEventListener("cancel", e => { if (!(view().people || {})[me]) e.preventDefault(); });
$("profile").onsubmit = e => {
  e.preventDefault();
  const name = $("name").value.trim();
  if (!name) return;
  if (!(view().people || {})[me]) { me = newId(); store.set("me", me); }
  $("who").close();
  change({ ["people/" + me]: { name, color } });
};
for (const b of document.querySelectorAll("[data-close]")) b.onclick = () => b.closest("dialog").close();

/* ---------- Einladen und Homescreen ---------- */
$("invite").onclick = async () => {
  if (!DB) return toast("Einladen geht, sobald die App verbunden ist.");
  const url = inviteUrl();
  try {
    if (navigator.share) await navigator.share({ title: "Einkaufsliste", text: "Unsere Einkaufsliste:", url });
    else { await navigator.clipboard.writeText(url); toast("Link kopiert"); }
  } catch (e) { if (e.name !== "AbortError") toast(url); }
};
const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
function installHint(text, action) {
  if (standalone || store.get("noInstall")) return;
  $("install").firstElementChild.textContent = text;
  $("installGo").hidden = !action;
  $("installGo").onclick = action;
  $("install").hidden = false;
}
$("installX").onclick = () => { $("install").hidden = true; store.set("noInstall", true); };
if (IS_IOS) installHint("Auf den Homescreen: unten auf Teilen tippen, dann „Zum Home-Bildschirm“.");
addEventListener("beforeinstallprompt", e => {
  e.preventDefault();
  installHint("Als App auf den Homescreen legen?", () => { e.prompt(); $("install").hidden = true; });
});

/* ---------- Start ---------- */
$("joinForm").onsubmit = e => {
  e.preventDefault();
  const c = codeFrom($("link").value);
  if (c) location.search = "?l=" + c; else { $("link").value = ""; $("link").placeholder = "Das ist kein Einladungslink"; }
};
if (DB && !code) {
  $("join").addEventListener("cancel", e => e.preventDefault());
  $("join").showModal();
} else {
  render();
  connect();
  flush();
  const wake = () => { connect(); flush(); };
  addEventListener("online", wake);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && wake());
  setInterval(() => queue.length && flush(), 5000);
}
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
