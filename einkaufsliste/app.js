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
  noteSoon();
}
// Fotos liegen unter zfotos und kommen hier absichtlich nicht mit (alles bis „y“), sonst lädt jedes Öffnen alle Bilder.
const NO_PHOTOS = "?orderBy=%22%24key%22&endAt=%22y%22";
let filter = NO_PHOTOS, everOpen = false;
function connect() {
  if (!DB || !code) return;
  stream?.close();
  const es = stream = new EventSource(`${DB}/listen/${code}.json${filter}`);
  const got = fn => e => {
    if (es !== stream) return;
    const { path, data } = JSON.parse(e.data);
    server = fn(path, data);
    loaded = online = everOpen = true; denied = false;
    store.set("server", server);
    addDue();
    render();
    flush();
    syncPush();
    syncDevice();
    cheerHero(view());
    self.keepPics?.();
  };
  es.addEventListener("put", got((path, data) => put(server, path, data)));
  es.addEventListener("patch", got((path, data) => applyPatch(server, data, path)));
  es.addEventListener("cancel", () => { denied = true; render(); });
  es.onerror = async () => {
    if (es !== stream) return;
    online = false;
    render();
    if (es.readyState === EventSource.CLOSED) {
      try { const r = await fetch(`${DB}/listen/${code}.json?shallow=true`); denied = r.status === 401 || r.status === 403;
        if (r.ok && !everOpen) filter = filter ? "" : NO_PHOTOS; // Falls die Datenbank den Filter ablehnt
      } catch {}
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
  const p = el(tag, "pill", (person?.crown ? "👑 " : "") + (person?.name || "?"));
  p.style.background = person?.color || "#56616e";
  return p;
}
function itemRow(i, people) {
  const li = el("li", i.done ? "ticked" : "");
  const tick = el("button", "tick"), b = el("button", "item"), q = i.q || 1;
  tick.setAttribute("aria-pressed", !!i.done);
  tick.setAttribute("aria-label", i.t + " abhaken");
  tick.append(el("i", "", "✓"));
  tick.onclick = () => change({ [`items/${i.id}/done`]: i.done ? null : true });
  b.append(el("span", "", i.t));
  if (hasPic(i.t)) { b.append(el("em", "", "📷")); b.setAttribute("aria-label", i.t + ", Foto ansehen"); }
  b.onclick = () => openPic(i.id);
  li.append(tick, b);
  if (!i.done && self.isMixedText?.(i.t)) {
    const cut = el("button", "cut", "Aufteilen");
    cut.setAttribute("aria-label", "Langen Eintrag in einzelne Sachen aufteilen");
    cut.onclick = () => openText(i.t, i);
    li.append(cut);
    li.classList.add("long");
  }
  if (!i.done) {
    const box = el("div", "qty"), less = el("button", "", "−"), more = el("button", "", "+");
    less.setAttribute("aria-label", "Weniger " + i.t);
    more.setAttribute("aria-label", "Mehr " + i.t);
    less.disabled = q <= 1; more.disabled = q >= 99;
    less.onclick = () => change({ [`items/${i.id}/q`]: q > 2 ? q - 1 : null });
    more.onclick = () => change({ [`items/${i.id}/q`]: q + 1 });
    box.append(less, el("output", "", q), more);
    li.append(box);
  } else if (q > 1) li.append(el("span", "times", q + "×"));
  const p = pill(people[i.by], "button");
  p.setAttribute("aria-label", `Von ${people[i.by]?.name || "?"}. Abteilung ändern`);
  p.onclick = () => openDept(i.t);
  const x = el("button", "del", "×");
  x.setAttribute("aria-label", i.t + " entfernen");
  x.onclick = () => {
    const { id, ...data } = i;
    change({ [`items/${id}`]: null });
    toast(`„${i.t}“ entfernt`, () => change({ [`items/${id}`]: data }));
  };
  li.append(p, x);
  return li;
}
let drawn;
const picKey = t => wordKey(t.replace(AMOUNT_FRONT, "").trim() || t);
let pics = {}; // Artikel → Zeitpunkt des Fotos. Das Foto gehört zum Artikel und ist beim nächsten Einkauf wieder da.
const hasPic = t => !!pics[picKey(t)];
function drawList(all, people, learned) {
  // Nur neu zeichnen, wenn sich etwas geändert hat, sonst gehen schnelle Tipper auf + verloren.
  const now = JSON.stringify([all, people, learned, pics]);
  if (now === drawn) return;
  drawn = now;
  const groups = new Map([...DEPT_NAMES, "Erledigt"].map(d => [d, []]));
  for (const i of all) groups.get(i.done ? "Erledigt" : deptOf(i.t, learned)).push(i);
  $("list").replaceChildren(...[...groups].filter(([, g]) => g.length).flatMap(([name, g]) => {
    const ul = el("ul");
    ul.append(...g.map(i => itemRow(i, people)));
    return [el("h3", "", name), ul];
  }));
}
function openDept(text) {
  const now = deptOf(text, view().depts);
  $("dept").querySelector("h2").textContent = text;
  $("depts").replaceChildren(...DEPT_NAMES.map(d => {
    const b = el("button", "", d);
    b.setAttribute("aria-pressed", d === now);
    b.onclick = () => { $("dept").close(); if (d !== now) change({ ["depts/" + wordKey(text)]: d }); };
    return b;
  }));
  $("dept").showModal();
}
function render(fresh) {
  if (fresh === true) drawn = null;
  const s = view(), all = items(s), people = crowned(s);
  pics = s.pics || {};
  drawList(all, people, s.depts || {});
  drawShopping(s);
  syncWake();
  $("empty").hidden = all.length > 0 || !loaded;
  $("done").hidden = !all.length;
  $("me").hidden = !people[me];
  if (people[me]) { $("me").textContent = (people[me].crown ? "👑 " : "") + people[me].name; $("me").style.background = people[me].color; }

  const l = s.last, n = l ? Object.keys(l.items || {}).length : 0;
  $("last").hidden = !(n && Date.now() - l.at < DAY);
  if (n) $("last").firstElementChild.textContent = `${people[l.by]?.name || "Jemand"} hat ${n === 1 ? "1 Sache" : n + " Sachen"} entfernt.`;

  const msg = !DB ? "Testmodus: Die Liste ist nur auf diesem Gerät."
    : denied ? "Kein Zugriff. Bitte öffne den Einladungslink noch einmal."
    : !online && queue.length ? "Kein Netz. Deine Änderungen werden später gesendet."
    : !online ? "Verbinde …" : "";
  if ($("status").textContent !== msg) $("status").textContent = msg;
  $("status").hidden = !msg;

  if (askPush()) return;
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
// „3 Äpfel“ und „3x Milch“ werden zur Menge, „2 l Milch“ oder „500 g Mehl“ nicht.
function splitAmount(w) {
  const m = /^(\d{1,2})\s*[x×]?\s+(?!(?:l|ml|cl|g|kg|liter|gramm|kilo|pfund|pack|packung|packungen|dosen?|flaschen?|kisten?|tüten?|gläser|glas|bund|becher|stück|er)\b)(\D.*)$/i.exec(w) || /^(\d{1,2})\s*[x×]\s*(.+)$/i.exec(w);
  return m && +m[1] ? { t: m[2].trim(), q: +m[1] } : { t: w, q: 1 };
}
/* Vorschläge beim Tippen: was die Familie oft einträgt (often/ in der Datenbank), dahinter Gängiges. */
const COMMON = "Milch,Brot,Eier,Butter,Käse,Joghurt,Bananen,Äpfel,Tomaten,Gurke,Kartoffeln,Zwiebeln,Nudeln,Reis,Mehl,Zucker,Salz,Pfeffer,Paprika,Karotten,Salat,Knoblauch,Zitronen,Hackfleisch,Hähnchen,Wurst,Schinken,Salami,Lachs,Quark,Sahne,Schmand,Frischkäse,Mozzarella,Parmesan,Feta,Hafermilch,Margarine,Brötchen,Toast,Brezeln,Wraps,Müsli,Haferflocken,Cornflakes,Honig,Marmelade,Nutella,Kaffee,Tee,Kakao,Wasser,Mineralwasser,Apfelsaft,Orangensaft,Cola,Limonade,Bier,Wein,Schokolade,Chips,Kekse,Gummibärchen,Eis,Pizza,Pommes,Fischstäbchen,Olivenöl,Öl,Essig,Senf,Ketchup,Mayonnaise,Pesto,Tomatensoße,Tomatenmark,Passierte Tomaten,Thunfisch,Mais,Kichererbsen,Kidneybohnen,Linsen,Brühe,Backpulver,Hefe,Vanillezucker,Puderzucker,Orangen,Mandarinen,Trauben,Erdbeeren,Himbeeren,Heidelbeeren,Birnen,Kiwi,Mango,Avocado,Ananas,Melone,Brokkoli,Blumenkohl,Zucchini,Aubergine,Spinat,Pilze,Champignons,Lauch,Kürbis,Sellerie,Ingwer,Petersilie,Basilikum,Schnittlauch,Klopapier,Küchenrolle,Taschentücher,Zahnpasta,Zahnbürste,Shampoo,Duschgel,Seife,Deo,Spülmittel,Spülmaschinentabs,Waschmittel,Weichspüler,Müllbeutel,Alufolie,Frischhaltefolie,Backpapier,Schwämme,Batterien,Windeln,Feuchttücher,Katzenfutter,Hundefutter,Nüsse,Mandeln,Crème fraîche,Tofu,Hummus,Couscous,Kokosmilch,Speck,Bratwurst,Schnitzel".split(",");
// „500 g Mehl“ und „2x Mehl“ → „Mehl“
const AMOUNT_FRONT = /^\d+(?:[.,]\d+)?\s*(?:[x×]|(?:ml|cl|l|kg|g|liter|gramm|kilo|pfund|pack|packung|packungen|dosen?|flaschen?|kisten?|tüten?|gläser|glas|bund|becher|stück)\b)?\s*/i;
const goodName = t => t.length <= 40 && t.split(" ").length <= 3 && /\p{L}{2}/u.test(t);
function countOften(patch, names) {
  const often = view().often || {};
  for (const name of names) {
    const t = name.replace(AMOUNT_FRONT, "").trim(), key = wordKey(t), old = often[key];
    if (!goodName(t)) continue;
    // Großgeschrieben sieht besser aus als „milch“.
    patch["often/" + key] = { t: old && /^\p{Lu}/u.test(old.t) ? old.t : t, n: (old?.n || 0) + 1 };
  }
}
function suggestions(text) {
  const part = text.split(/,(?!\d)/).pop().trimStart(), amount = (AMOUNT_FRONT.exec(part) || [""])[0], q = part.slice(amount.length).toLowerCase();
  if (q.trim().length < 2) return [];
  const s = view(), found = new Map(), open = new Set(items(s).filter(i => !i.done).map(i => i.t.toLowerCase()));
  const add = (t, n) => {
    const low = t.toLowerCase(), at = low.startsWith(q) ? 1 : low.split(/[\s-]+/).some(w => w.startsWith(q)) ? 0 : -1;
    if (at >= 0 && !open.has(low) && !(found.get(low)?.n >= n)) found.set(low, { t, n, at });
  };
  COMMON.forEach((t, i) => add(t, 1 - i / 1000));
  // Einmaliges Unbekanntes könnte ein Tippfehler sein, das kommt erst beim zweiten Mal.
  for (const o of Object.values(s.often || {})) if (o?.t && (o.n > 1 || deptOf(o.t, s.depts) !== OTHER)) add(o.t, o.n);
  return [...found.values()].sort((a, b) => b.at - a.at || b.n - a.n).slice(0, 3).map(x => ({ t: x.t, amount: amount.trim() }));
}
function drawSuggest() {
  const list = suggestions($("text").value);
  $("suggest").hidden = !list.length;
  $("suggest").replaceChildren(...list.map(({ t, amount }) => {
    const b = el("button", "", t);
    b.type = "button";
    b.onpointerdown = e => e.preventDefault(); // Tastatur bleibt offen
    b.onclick = () => {
      const parts = $("text").value.split(/,(?!\d)/).slice(0, -1).map(w => w.trim()).filter(Boolean);
      $("text").value = "";
      addWords([...parts, amount ? `${amount} ${t}` : t]);
      drawSuggest();
      $("text").focus();
    };
    return b;
  }));
}
$("text").addEventListener("input", drawSuggest);

// raise: Steht etwas schon drauf, gilt die größere Menge (für Screenshots).
// split: Dieser Eintrag wird durch die neuen ersetzt.
function addWords(words, raise = false, split = null) {
  const have = new Map(items(view()).filter(i => !i.done && i.id !== split?.id).map(i => [i.t.toLowerCase(), i]));
  const patch = {}, back = {}, double = [], added = [], names = [];
  words.forEach((w, n) => {
    const { t, q } = splitAmount(w), key = t.toLowerCase(), old = have.get(key);
    if (old && !(raise && old.id && q > (old.q || 1))) return double.push(t);
    if (old) { patch[`items/${old.id}/q`] = q; back[`items/${old.id}/q`] = old.q || null; }
    else { const id = "items/" + newId(); patch[id] = { t, by: split?.by || me, at: Date.now() + n, ...(q > 1 && { q }) }; back[id] = null; }
    have.set(key, {});
    names.push(t);
    added.push(q > 1 ? `${q}× ${t}` : t);
  });
  countOften(patch, names);
  if (split) {
    const { id, ...data } = split;
    patch["items/" + id] = null; back["items/" + id] = data;
    change(patch);
    return toast(words.length ? "Eintrag aufgeteilt" : "Langer Eintrag entfernt", () => change(back));
  }
  if (added.length) { change(patch); noteAdded(added); }
  if (double.length) toast(`${double.join(", ")}: steht schon auf der Liste`);
}
$("add").onsubmit = e => {
  e.preventDefault();
  // Komma trennt Einträge, aber nicht in „1,5 l Milch“.
  // Langer Text ohne Kommas, z. B. aus „Text scannen“: erst aufteilen und zeigen.
  if (self.isMixedText?.($("text").value) && openText($("text").value)) { $("text").value = ""; return drawSuggest(); }
  addWords($("text").value.split(/,(?!\d)/).map(w => w.trim()).filter(Boolean));
  $("text").value = "";
  drawSuggest();
  $("text").focus();
};

/* ---------- Einkaufs-Held ---------- */
// trips/2026-12/<Person>/<Nummer>: Zeitpunkt. Wer im letzten Monat am öftesten einkaufen war, trägt die Krone,
// bis ein neuer Monat einen neuen Helden bringt. War niemand einkaufen, bleibt sie, wo sie ist.
const monthOf = d => isoDay(d).slice(0, 7);
function ranking(s, month) {
  return Object.entries(s.trips?.[month] || {}).filter(([id]) => s.people?.[id])
    .map(([id, t]) => ({ id, n: Object.keys(t).length, last: Math.max(...Object.values(t)) }))
    .sort((a, b) => b.n - a.n || a.last - b.last); // bei Gleichstand: wer es zuerst geschafft hat
}
function hero(s) {
  const now = monthOf(new Date());
  for (const m of Object.keys(s.trips || {}).filter(m => m < now).sort().reverse()) {
    const best = ranking(s, m)[0];
    if (best) return { ...best, month: m };
  }
  return null;
}
function crowned(s) {
  const people = s.people || {}, h = hero(s);
  return h ? { ...people, [h.id]: { ...people[h.id], crown: true } } : people;
}
const monthName = m => new Date(m + "-15T12:00").toLocaleDateString("de-DE", { month: "long" });
let tripPath = null; // letzter eigener Einkauf, falls er zurückgeholt wird
function countTrip(patch) {
  const s = view(), now = Date.now(), month = monthOf(new Date());
  // Mehrmals „Einkauf fertig“ kurz hintereinander ist ein Einkauf.
  if (Object.values(s.trips?.[month]?.[me] || {}).some(at => now - at < 2 * 36e5)) return "";
  tripPath = `trips/${month}/${me}/${newId()}`;
  patch[tripPath] = now;
  // Aufräumen: Es zählen nur der laufende Monat und der letzte mit Einkäufen.
  for (const m of Object.keys(s.trips || {}).filter(m => m < month).sort().slice(0, -2)) patch["trips/" + m] = null;
  const n = Object.keys(s.trips?.[month]?.[me] || {}).length + 1;
  const best = Math.max(0, ...ranking(s, month).filter(x => x.id !== me).map(x => x.n));
  return `Dein ${n}. Einkauf im ${monthName(month)}. ` + (n > best ? "Du liegst vorn! 👑" : n === best ? "Gleichstand ganz oben!" : `Noch ${best - n + 1} bis zur Spitze.`);
}
function drawHeroes() {
  const s = view(), month = monthOf(new Date()), list = ranking(s, month);
  $("heroes").hidden = !list.length;
  $("heroes").querySelector("h3").textContent = `Einkäufe im ${monthName(month)}`;
  $("heroes").querySelector("ol").replaceChildren(...list.map(x => { const li = el("li"); li.append(pill(crowned(s)[x.id]), el("b", "", x.n)); return li; }));
}
function cheerHero(s) {
  const h = hero(s);
  if (!h || !me || store.get("hero") === h.month) return;
  store.set("hero", h.month);
  toast(`👑 ${h.id === me ? "Du bist" : s.people[h.id].name + " ist"} Einkaufs-Held im ${monthName(h.month)}!`);
}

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
  if (amShopping()) patch["shopping/" + me] = null; // Einkauf fertig
  tripPath = null;
  const cheer = which.some(i => i.done) ? countTrip(patch) : "";
  $("clear").close();
  change(patch);
  if (cheer) toast(cheer);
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
  if (tripPath && view().last?.by === me) patch[tripPath] = null; // war doch kein Einkauf
  tripPath = null;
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
  if (mine) drawHeroes(); else $("heroes").hidden = true;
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

/* ---------- Regelmäßige Sachen ---------- */
const DAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const EVERY = { 7: "jeden", 14: "alle 2 Wochen,", 28: "alle 4 Wochen," };
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const plusDays = (iso, n) => { const d = new Date(iso + "T12:00"); d.setDate(d.getDate() + n); return isoDay(d); };
const firstDay = (day, from = isoDay(new Date())) => plusDays(from, (day - new Date(from + "T12:00").getDay() + 7) % 7);
const regulars = s => Object.entries(s.regular || {}).filter(([, r]) => r && r.t && r.next);
// Wer die App als Erstes öffnet, trägt Fälliges ein. Die feste Nummer verhindert doppelte Einträge,
// wenn zwei Handys das gleichzeitig tun.
function addDue() {
  const s = view(), today = isoDay(new Date()), patch = {};
  const have = new Set(items(s).filter(i => !i.done).map(i => i.t.toLowerCase()));
  for (const [id, r] of regulars(s)) {
    if (r.off || r.next > today) continue;
    if (!have.has(r.t.toLowerCase())) patch[`items/r-${id}-${r.next}`] = { t: r.t, by: r.by, at: Date.now(), ...(r.q > 1 && { q: r.q }) };
    let next = r.next;
    while (next <= today) next = plusDays(next, r.every || 7);
    patch[`regular/${id}/next`] = next;
  }
  if (Object.keys(patch).length) change(patch);
}
function drawRegular() {
  $("regularList").replaceChildren(...regulars(view()).map(([id, r]) => {
    const li = el("li"), name = el("span", "reg", (r.q > 1 ? r.q + "× " : "") + r.t);
    name.append(el("small", "", `${EVERY[r.every] || "jeden"} ${DAYS[r.day]}`));
    const sw = el("button", "sw");
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-checked", !r.off);
    sw.setAttribute("aria-label", r.t);
    sw.onclick = () => {
      // Beim Wiedereinschalten nichts Verpasstes nachholen.
      change(r.off ? { [`regular/${id}/off`]: null, [`regular/${id}/next`]: r.next > isoDay(new Date()) ? r.next : firstDay(r.day) } : { [`regular/${id}/off`]: true });
      addDue(); drawRegular();
    };
    const x = el("button", "del", "×");
    x.setAttribute("aria-label", r.t + " nicht mehr regelmäßig");
    x.onclick = () => { change({ ["regular/" + id]: null }); drawRegular(); };
    li.append(name, sw, x);
    return li;
  }));
}
$("regularGo").onclick = () => { $("menu").close(); $("regDay").value = new Date().getDay(); drawRegular(); $("regular").showModal(); };
$("regularForm").onsubmit = e => {
  e.preventDefault();
  const { t, q } = splitAmount($("regText").value.trim());
  if (!t) return;
  const day = +$("regDay").value;
  change({ ["regular/" + newId()]: { t, by: me, day, every: +$("regEvery").value, next: firstDay(day), ...(q > 1 && { q }) } });
  $("regText").value = "";
  addDue(); drawRegular();
};

/* ---------- Nachrichten aufs Handy ---------- */
const RELAY = self.PUSH_RELAY || "";
const device = store.get("device") || newId();
store.set("device", device);
const b64 = x => btoa(typeof x === "string" ? x : String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const canPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const pushReady = () => !!(DB && RELAY && view().push?.keys);
const pushOn = () => canPush && Notification.permission === "granted" && !!view().push?.subs?.[device];

async function sendNote(title, body, toMe = false) {
  const s = view(), keys = s.push?.keys;
  const subs = Object.entries(s.push?.subs || {}).filter(([d, x]) => x.url && (toMe ? d === device : d !== device && x.by !== me));
  if (!RELAY || !keys || !subs.length) return 0;
  const send = (url, method, data) => fetch(url, { method, body: JSON.stringify(data), keepalive: true });
  if (!(await send(`${DB}/listen/${code}/note.json?print=silent`, "PUT", { title, body, by: me, at: Date.now() })).ok) throw new Error("note");
  const key = await crypto.subtle.importKey("jwk", keys.priv, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const auth = {};
  for (const [, { url }] of subs) {
    const aud = new URL(url).origin;
    if (auth[aud]) continue;
    const head = b64('{"typ":"JWT","alg":"ES256"}') + "." + b64(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: location.origin }));
    auth[aud] = `vapid t=${head}.${b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(head)))}, k=${keys.pub}`;
  }
  const res = await (await send(RELAY, "POST", subs.map(([, { url }]) => ({ url, auth: auth[new URL(url).origin] })))).json();
  // Abgemeldete Geräte aufräumen
  const gone = {};
  for (const r of res) if (r.code === 404 || r.code === 410) for (const [d, x] of subs) if (x.url === r.url) gone["push/subs/" + d] = null;
  if (Object.keys(gone).length) change(gone);
  return res.filter(r => r.code >= 200 && r.code < 300).length;
}
// Kurz sammeln, damit „Milch“, „Eier“, „Brot“ nacheinander nur eine Nachricht geben.
let noteTimer;
const listText = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " und " + a[a.length - 1];
function noteAdded(names) {
  if (!pushReady()) return;
  store.set("note", [...store.get("note", []), ...names]);
  noteSoon();
}
function noteSoon(wait = 4000) {
  if (!store.get("note", []).length || queue.length) return;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(async () => {
    const names = store.get("note", []);
    if (!names.length) return;
    store.set("note", []);
    try { await sendNote(`${view().people?.[me]?.name || "Jemand"} hat etwas ergänzt`, listText(names)); } catch {}
  }, wait);
}
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && noteSoon(0));

async function saveSub() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: view().push.keys.pub });
  const old = view().push?.subs?.[device];
  if (old?.url !== sub.endpoint || old?.by !== me) change({ ["push/subs/" + device]: { by: me, url: sub.endpoint } });
}
let synced;
function syncPush() {
  // Adresse kann sich ändern oder jemand anderes das Handy nutzen.
  if (synced === me || !me || !pushReady() || !pushOn()) return;
  synced = me;
  saveSub().catch(() => {});
}
// Fragt nach der Erlaubnis und meldet das Gerät an. Muss direkt aus einem Tippen heraus starten.
async function enablePush() {
  if (await Notification.requestPermission() !== "granted") return false;
  await Promise.race([saveSub(), new Promise((_, no) => setTimeout(() => no(new Error("Zeit")), 20000))]);
  store.set("pushOff", false);
  return true;
}
const testNote = () => sendNote("Nachrichten sind an", "So sieht es aus, wenn jemand etwas ergänzt.", true).catch(() => 0);
$("push").onclick = async () => {
  if (pushOn()) {
    store.set("pushOff", true); // bewusst aus: nicht mehr danach fragen
    change({ ["push/subs/" + device]: null });
    try { await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe(); } catch {}
    return drawMenu();
  }
  if (!canPush) return toast2(IS_IOS ? "Leg die App dafür neu auf den Homescreen: „Einladen“-Link in Safari öffnen, Teilen, „Zum Home-Bildschirm“, „Als Web-App öffnen“ an." : "Dieser Browser kann keine Nachrichten empfangen.");
  try {
    if (!await enablePush()) return toast2("Nachrichten sind blockiert. Erlaube sie in den Einstellungen deines Handys unter Mitteilungen.");
    drawMenu();
    toast2("Eingeschaltet. Testnachricht kommt gleich …");
    toast2(await testNote() ? "Eingeschaltet. Tippen zum Ausschalten" : "Eingeschaltet, aber die Testnachricht ging nicht raus. Sag bitte Bescheid.");
  } catch { toast2("Das hat nicht geklappt. Bitte später noch einmal versuchen."); }
};

/* Fenster für alle, die noch keine Nachrichten bekommen. Kommt bei jedem Öffnen wieder,
   außer jemand hat sie im Menü bewusst ausgeschaltet. */
const isApp = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
let askedAt = 0, askDone = false;
const closeAsk = () => { askDone = true; askedAt = Date.now(); $("ask").close(); };
function askKind() {
  if (!loaded || denied || !pushReady() || store.get("pushOff") || pushOn()) return null;
  if (IS_IOS && !isApp) return "install"; // Das iPhone erlaubt Nachrichten nur vom Homescreen aus
  if (!canPush) return null;
  return Notification.permission === "denied" ? "blocked" : "ask";
}
function askPush() {
  const kind = askKind(), people = view().people || {};
  if ($("ask").open) { if (!kind) closeAsk(); return true; }
  // Auf dem iPhone vor der Namensfrage: Die App auf dem Homescreen fragt sonst ein zweites Mal.
  if (!kind || (kind !== "install" && !people[me]) || Date.now() - askedAt < 4 * 36e5 || Date.now() < store.get("askPause", 0) || document.querySelector("dialog[open]")) return false;
  drawAsk();
  askDone = false;
  $("ask").showModal();
  return true;
}
// Bewusst ohne Erklärung. Nur wenn der Knopf allein nicht reicht, kommt nach dem Tippen eine kurze Zeile.
const ASK_HINT = {
  install: "Erst: Teilen → „Zum Home-Bildschirm“. Dann die App dort öffnen.",
  blocked: IS_IOS ? "Einstellungen → Mitteilungen → Einkauf → erlauben" : "App-Info → Benachrichtigungen → einschalten",
};
function drawAsk() {
  $("askGo").disabled = false;
  $("askInfo").textContent = "";
}
$("askGo").onclick = async () => {
  if (askKind() === "install") return $("askInfo").textContent = ASK_HINT.install;
  $("askGo").disabled = true;
  try {
    if (await enablePush()) {
      closeAsk();
      toast("Mitteilungen sind an");
      testNote();
    } else if (Notification.permission === "denied") $("askInfo").textContent = ASK_HINT.blocked;
  } catch { $("askInfo").textContent = "Bitte noch einmal tippen."; }
  $("askGo").disabled = false;
};
$("askLater").onclick = closeAsk;
$("askHave").onclick = () => {
  // Im iPhone-Browser stimmt das meist (App liegt schon auf dem Homescreen): dort nie wieder fragen.
  // Sonst eine Woche Ruhe, falls jemand nur schnell weggetippt hat.
  store.set("askPause", askKind() === "install" ? 1e15 : Date.now() + 7 * DAY);
  const allowed = canPush && Notification.permission === "granted";
  closeAsk();
  if (allowed) enablePush().then(render).catch(() => {});
};
$("ask").addEventListener("cancel", e => e.preventDefault());
// Zweimal „Zurück“ schließt Fenster trotzdem: dann wieder öffnen.
$("ask").addEventListener("close", () => askDone ? render() : $("ask").showModal());
for (const d of document.querySelectorAll("dialog:not(#ask)")) d.addEventListener("close", () => askPush());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  // Aus den Einstellungen zurück: Hinweis weg
  if ($("ask").open && askKind() && !$("askGo").disabled) drawAsk();
});
const toast2 = t => $("push").querySelector("small").textContent = t;
// „Ich gehe einkaufen“ gilt höchstens eine Stunde, damit es niemand vergisst.
const SHOP_TIME = 60 * 60e3;
const shoppers = s => Object.entries(s.shopping || {}).filter(([id, at]) => s.people?.[id] && Math.abs(Date.now() - at) < SHOP_TIME);
const amShopping = () => shoppers(view()).some(([id]) => id === me);
const stopShopping = () => change({ ["shopping/" + me]: null });
let drawnShop;
function drawShopping(s) {
  const now = shoppers(s).map(([id, at]) => [id, s.people[id].name, Math.max(0, Math.floor((Date.now() - at) / 60e3))]);
  const key = JSON.stringify([now, me]);
  if (key === drawnShop) return;
  drawnShop = key;
  $("shopping").replaceChildren(...now.map(([id, name, min]) => {
    const box = el("div", "note going"), text = el("span", "", id === me ? "Du bist gerade einkaufen" : `${name} ist gerade einkaufen`);
    text.append(el("small", "", (min ? `Seit ${min} Min.` : "Gerade los.") + (id === me ? " Endet nach 1 Stunde von selbst." : " Fehlt noch etwas?")));
    box.append(text);
    if (id === me) { const b = el("button", "", "Beenden"); b.onclick = stopShopping; box.append(b); }
    return box;
  }));
}
// Bildschirm bleibt beim Einkaufen an, aber nur auf dem Handy, auf dem „Ich gehe einkaufen“ getippt wurde.
let awake = null, waking = false;
async function syncWake() {
  const at = view().shopping?.[me];
  const want = !!at && at === store.get("shopHere") && amShopping() && document.visibilityState === "visible";
  if (!want) { awake?.release().catch(() => {}); awake = null; return; }
  if (waking || (awake && !awake.released) || !navigator.wakeLock) return;
  waking = true;
  try { awake = await navigator.wakeLock.request("screen"); } catch { awake = null; /* z. B. Stromsparmodus: nächster Versuch in 20 Sekunden */ }
  waking = false;
  if (awake) syncWake(); // inzwischen beendet?
}
document.addEventListener("visibilitychange", syncWake);
setInterval(() => { drawShopping(view()); syncWake(); }, 20000);
$("shop").onclick = async () => {
  $("menu").close();
  if (amShopping()) return stopShopping();
  const at = Date.now();
  store.set("shopHere", at);
  change({ ["shopping/" + me]: at });
  let n = 0;
  try { n = await sendNote(`${view().people?.[me]?.name || "Jemand"} geht einkaufen`, "Fehlt noch etwas?"); } catch {}
  toast(n ? "Die anderen wissen Bescheid" : "Die anderen sehen es, wenn sie die App öffnen");
};
function drawMenu() {
  $("push").hidden = !pushReady();
  $("shop").firstElementChild.textContent = amShopping() ? "Einkaufen beenden" : "Ich gehe einkaufen";
  $("shop").lastElementChild.textContent = amShopping() ? "Die Anzeige verschwindet bei allen" : "Sagt allen anderen Bescheid";
  toast2(pushOn() ? "Eingeschaltet. Tippen zum Ausschalten" : "Ausgeschaltet. Tippen zum Einschalten");
}
$("menuGo").onclick = () => { drawMenu(); $("menu").showModal(); };

/* ---------- Für die Entwickler-App ---------- */
const OS = IS_IOS ? "iPhone/iPad" : /Android/.test(navigator.userAgent) ? "Android" : "Computer";
const pushState = () => pushOn() ? "an" : store.get("pushOff") ? "bewusst aus" : IS_IOS && !isApp ? "nicht auf dem Homescreen" : !canPush ? "nicht möglich" : Notification.permission === "denied" ? "blockiert" : "aus";
let lastPing;
function syncDevice() {
  const s = view(), d = s.devices?.[device];
  if (lastPing !== undefined && (s.ping || 0) !== lastPing) checkUpdate();
  lastPing = s.ping || 0;
  if (s.people?.[me] && (d?.v !== self.VERSION || d.by !== me || Date.now() - d.at > DAY || d.push !== pushState())) change({ ["devices/" + device]: { by: me, v: self.VERSION, os: OS, at: Date.now(), push: pushState() } });
}
$("reportGo").onclick = () => { $("menu").close(); $("report").showModal(); };
$("reportForm").onsubmit = e => {
  e.preventDefault();
  const t = $("repText").value.trim();
  if (!t) return;
  change({ ["reports/" + newId()]: { t, by: me, at: Date.now(), v: self.VERSION, os: OS } });
  $("repText").value = "";
  $("report").close();
  toast("Danke, ist notiert!");
};

/* ---------- Einladen und Homescreen ---------- */
$("invite").onclick = async () => {
  $("menu").close();
  if (!DB) return toast("Einladen geht, sobald die App verbunden ist.");
  const url = inviteUrl();
  try {
    if (navigator.share) await navigator.share({ title: "Einkaufsliste", text: "Unsere Einkaufsliste:", url });
    else { await navigator.clipboard.writeText(url); toast("Link kopiert"); }
  } catch (e) { if (e.name !== "AbortError") toast(url); }
};
function installHint(text, action) {
  if (isApp || store.get("noInstall")) return;
  $("install").firstElementChild.textContent = text;
  $("installGo").hidden = !action;
  $("installGo").onclick = action;
  $("install").hidden = false;
}
$("installX").onclick = () => { $("install").hidden = true; store.set("noInstall", true); };
if (IS_IOS && !RELAY) installHint("Auf den Homescreen: unten auf Teilen tippen, dann „Zum Home-Bildschirm“.");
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
  if (!DB) addDue();
  render();
  connect();
  flush();
  const wake = () => { connect(); flush(); };
  addEventListener("online", wake);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && wake());
  setInterval(() => queue.length && flush(), 5000);
}

/* ---------- Updates ---------- */
const checkUpdate = () => navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {});
if ("serviceWorker" in navigator) {
  const first = !navigator.serviceWorker.controller;
  let wait;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (first || wait) return;
    // Niemanden beim Tippen unterbrechen.
    const go = () => { if (!$("text").value && !document.querySelector("dialog[open]")) { clearInterval(wait); location.reload(); } };
    wait = setInterval(go, 2000);
    go();
  });
  navigator.serviceWorker.register("sw.js" + (DB && code ? "?l=" + code : ""), { updateViaCache: "none" }).then(checkUpdate).catch(() => {});
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && checkUpdate());
  setInterval(checkUpdate, 30 * 60e3);
}
const seen = store.get("version");
if (seen !== self.VERSION) {
  store.set("version", self.VERSION);
  if (me) toast(self.NEWS);
}
