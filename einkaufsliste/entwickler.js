"use strict";
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
let saved = null;
try { saved = JSON.parse(localStorage.getItem("ekl.code")); } catch {}
const code = (/[?&]l=([\w-]{16,})/.exec(location.search) || [])[1] || saved;
if (code && !location.search) history.replaceState(null, "", location.pathname + "?l=" + code);
const base = `${self.DB_URL}/listen/${code}`;
const PARTS = ["people", "devices", "reports"];
const data = {};
let latest = 0, timer;

function toast(t) {
  $("toast").firstElementChild.textContent = t;
  $("toast").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => $("toast").hidden = true, 5000);
}
async function load() {
  if (!code) return $("status").textContent = "Öffne die Entwickler-App über deinen persönlichen Link.";
  try {
    const js = await (await fetch("version.js?t=" + Date.now(), { cache: "no-store" })).text();
    latest = +(/VERSION = (\d+)/.exec(js) || [])[1] || 0;
    await Promise.all(PARTS.map(async p => {
      const r = await fetch(`${base}/${p}.json`, { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      data[p] = await r.json() || {};
    }));
    $("status").textContent = "";
    $("status").hidden = true;
    draw();
  } catch {
    $("status").hidden = false;
    $("status").textContent = "Keine Verbindung. Prüfe Netz und Link.";
  }
}
async function save(patch) {
  try {
    const r = await fetch(`${base}.json?print=silent`, { method: "PATCH", body: JSON.stringify(patch) });
    if (!r.ok) throw new Error(r.status);
    await load();
    return true;
  } catch { toast("Nicht gespeichert. Hast du Netz?"); return false; }
}
const who = id => data.people[id]?.name || "Entwickler";
const day = t => new Date(t).toLocaleDateString("de-DE", { day: "numeric", month: "long" });
const list = k => Object.entries(data[k]).filter(([, x]) => x && x.at).map(([id, x]) => ({ id, ...x })).sort((a, b) => b.at - a.at);
function draw() {
  const reports = list("reports");
  $("reports").replaceChildren(...reports.map(r => {
    const li = el("li", r.done ? "ticked" : ""), box = el("div"), text = el("span", "", r.t);
    if (r.done) text.style.textDecoration = "line-through";
    box.append(text, el("small", "", `${who(r.by)}, ${day(r.at)}${r.v ? ", Version " + r.v : ""}`));
    const b = el("button", "", r.done ? "Löschen" : "Erledigt");
    b.onclick = () => save(r.done ? { ["reports/" + r.id]: null } : { [`reports/${r.id}/done`]: true });
    li.append(box, b);
    return li;
  }));
  if (!reports.length) $("reports").append(el("li", "sub", "Noch nichts gemeldet."));
  $("copy").disabled = !reports.some(r => !r.done);
  $("online").textContent = `Online ist Version ${latest}.`;
  $("devices").replaceChildren(...list("devices").map(d => {
    const li = el("li"), box = el("div", "", who(d.by));
    box.append(el("small", "", `${d.os || "Gerät"}, zuletzt geöffnet: ${day(d.at)}${d.push ? `. Nachrichten: ${d.push}` : ""}`));
    li.append(box, el("span", d.v >= latest ? "ok" : "old", d.v >= latest ? "aktuell" : `Version ${d.v}`));
    return li;
  }));
  if (!$("devices").children.length) $("devices").append(el("li", "sub", "Geräte erscheinen hier, sobald sie die neue Version geöffnet haben."));
}
$("new").onsubmit = async e => {
  e.preventDefault();
  const t = $("idea").value.trim();
  if (t && await save({ ["reports/" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)]: { t, at: Date.now() } })) $("idea").value = "";
};
$("copy").onclick = async () => {
  const text = "Bitte setze das in der Einkaufsliste um und stell es online:\n" + list("reports").filter(r => !r.done).map(r => `- ${r.t} (${who(r.by)}${r.os ? ", " + r.os : ""}${r.v ? ", Version " + r.v : ""})`).join("\n");
  try { await navigator.clipboard.writeText(text); toast("Kopiert. Jetzt bei Claude einfügen."); } catch { toast("Kopieren hat nicht geklappt."); }
};
$("ping").onclick = async () => { if (await save({ ping: Date.now() })) toast("Offene Apps suchen jetzt nach dem Update. Die anderen beim nächsten Öffnen."); };
/* KI im Google-Dienst */
async function checkKi() {
  let on;
  try { on = (await (await fetch(self.PUSH_RELAY)).json()).ki; } catch { return $("kiState").textContent = "Der Google-Dienst ist nicht erreichbar."; }
  $("kiState").textContent = on ? "Eingerichtet. Teste, ob sie antwortet." : on === false ? "Neuer Code ist da, es fehlt noch der Schlüssel (KI_SCHLUESSEL)." : "Noch nicht eingerichtet: Im Google-Dienst läuft der alte Code.";
}
$("kiCopy").onclick = async () => {
  try { await navigator.clipboard.writeText(gsCode || await loadGs()); toast("Kopiert. Jetzt im Google-Dienst alles ersetzen."); } catch { toast("Kopieren hat nicht geklappt. Tippe noch einmal."); }
};
// Vorab laden: Manche Browser erlauben das Kopieren nur direkt beim Tippen.
let gsCode = "";
const loadGs = async () => { const r = await fetch("nachrichten-dienst.gs?t=" + Date.now(), { cache: "no-store" }); if (!r.ok) throw new Error(r.status); return gsCode = await r.text(); };
loadGs().catch(() => {});
$("kiTest").onclick = async () => {
  $("kiTest").disabled = true;
  $("kiState").textContent = "Die KI wird gefragt …";
  try {
    const r = await (await fetch(self.PUSH_RELAY, { method: "POST", body: JSON.stringify({ code, text: "zwei Gurken Pesto Creme Fraische / Schmand" }) })).json();
    $("kiState").textContent = r.sachen ? "Die KI funktioniert. Gelesen: " + r.sachen.map(x => `${x.anzahl}× ${x.name}`).join(", ") : "Fehler: " + (r.fehler || "keine Antwort");
  } catch { $("kiState").textContent = "Keine brauchbare Antwort. Läuft im Google-Dienst schon der neue Code?"; }
  $("kiTest").disabled = false;
};
checkKi();
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && load());
load();
setInterval(() => document.visibilityState === "visible" && load(), 20000);
