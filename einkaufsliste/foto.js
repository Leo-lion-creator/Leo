"use strict";
// Liest Screenshots und eingefügten Text (Chat, Notizen …) und macht daraus einzelne Einträge mit Mengen.
// Ist die KI eingerichtet und auf diesem Gerät eingeschaltet, liest Claude über den Dienst (nachrichten-dienst.gs).
// Sonst und bei Störungen läuft alles auf dem Gerät: Die Texterkennung aus ocr/ wird erst dann geladen.

/* ---------- Text zu Einträgen ---------- */
const NUMBER = { ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, zwölf: 12 };
const UNIT = "(?:ml|cl|l|kg|g|gr|liter|gramm|kilo|pfund|pack|packung|packungen|pck|dosen?|flaschen?|kisten?|tüten?|gläser|glas|bund|becher|beutel|netz)";
// Was auf Screenshots zwischen den Zutaten steht: Bedienelemente und Füllwörter.
const NOISE = /^(heute|gestern|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|online|offline|zuletzt online.*|schreibt.*|nachricht.*|imessage.*|sms|zugestellt|gelesen.*|fertig|bearbeitet|notizen|alle notizen|zurück|suchen?|einkaufsliste|einkauf|einkaufen|einkaufszettel|liste|zutaten|danke.*|bitte|hallo|hi|hey|ok|okay|ja|nein|super|whatsapp|(?:lte|5g|4g|wlan)\b.*)$/i;
const AMOUNT = new RegExp(`^(?:\\d{1,2}|\\d+(?:[.,]\\d+)?\\s*${UNIT})$`, "i");
const FILLER = /(?<!\p{L})(kannst du|könntest du|kannste|könnt ihr|bringst du|bring|kaufst du|kauf|holst du|hol|denk an|denkst du an|wir brauchen|ich brauche|brauchen wir|brauchen|bräuchten|es fehlen|es fehlt|fehlen|fehlt|vergiss nicht|vom einkaufen|beim einkaufen|vom supermarkt|aus dem supermarkt|einkaufen|mitbringen|besorgen|kaufen|holen|hallo|hey|hi|bitte|danke|noch|auch|dann|mal|mir|uns|außerdem|etwas|paar|haben wir|wir|ich|du|ist|sind|alle|leer|die|der|das|den|vielleicht|gerne|für (?:heute|morgen|übermorgen)|max|maximal|^mit|mit$)(?!\p{L})/giu;

const clean = raw => raw.replace(FILLER, " ").replace(/\s+/g, " ").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})%]+$/gu, "").trim();
// Klammern werden vorher durch \u0001Nummer\u0001 ersetzt, damit Kommas darin nichts zerteilen.
const MARK = /\u0001(\d+)\u0001/g;
const HAVE = /haben?\s+(?:wir|ich|schon|noch)|(?:schon|noch)\s+da|vorrätig|(?:schon|bereits)\s+(?:gekauft|besorgt)/i;
function parsePart(raw, listed, notes) {
  const extra = [...raw.matchAll(MARK)].map(m => notes[m[1]]);
  raw = raw.replace(MARK, " ").trim();
  const maybe = /(?<!\p{L})(?:evtl|eventuell|vielleicht|vllt)(?!\p{L})\.?/iu;
  let note = "";
  if (maybe.test(raw)) { note = "Vielleicht"; raw = raw.replace(maybe, " "); }
  // „Milch haben wir (noch)“ heißt: nicht kaufen. „Haben wir noch Milch?“ ist eine Frage.
  const have = extra.find(x => HAVE.test(x)) || (/\p{L}\s+haben wir(?:\s+(?:noch|schon))?\W*$/iu.test(raw) && "haben wir");
  if (have) note = `Notiz: ${have}`;
  let w = clean(raw);
  const num = /^(\p{L}+)\s+(.+)$/u.exec(w), n = num && NUMBER[num[1].toLowerCase()];
  if (n) w = `${n} ${num[2]}`;
  let m;
  // Menge hinten: „Milch 2x“, „Eier (10)“, „Mehl 500 g“
  if ((m = new RegExp(`^(\\p{L}.*?)[\\s:(-]+(\\d+(?:[.,]\\d+)?\\s*${UNIT})\\)?$`, "iu").exec(w))) w = `${m[2]} ${m[1]}`;
  else if ((m = /^(\p{L}.*?)[\s:(-]+(?:[x×]\s*(\d{1,2})|(\d{1,2})\s*(?:[x×]|stück|stk\.?)?)\)?$/iu.exec(w))) w = `${m[2] || m[3]} ${m[1]}`;
  w = w.replace(/^(\d{1,2})\s*(?:stück|stk\.?)\s+/i, "$1 ");
  let { t, q } = splitAmount(w);
  if (NOISE.test(t) || (t.match(/\p{L}/gu) || []).length < 2) return null;
  const known = deptOf(t, view().depts) !== OTHER, short = t.split(" ").length <= 4;
  const rest = extra.filter(x => x !== have);
  if (rest.length) t += ` (${rest.join(", ")})`;
  return { t: t.slice(0, 200), q, note, sure: !note && short && (known || listed || /^\d/.test(w)) };
}
// Text ohne Zeilenumbrüche („Brot Milch 2 Eier Pesto“) in einzelne Sachen teilen: Nach jeder
// bekannten Zutat fängt mit dem nächsten Hauptwort, der nächsten Zahl oder Eigenschaft etwas Neues an.
const isKnown = w => !!findWord(w.toLowerCase().replace(/[^\p{L}-]/gu, ""));
const LINK = /^(?:\/|-|–|für|mit|ohne|aus|in|im|zum|zur|oder|und|von|vom|à)$/i;
const words = t => t.split(/\s+/).filter(Boolean);
const isMixed = t => { const w = words(t.replace(/\([^)]*\)?/g, " ")); return w.length >= 5 && w.filter(isKnown).length >= 2; };
self.isMixedText = t => t.split(/,(?!\d)/).some(isMixed);
function splitMixed(text) {
  const w = words(text.replace(/(cr[eèé]me)\s+(fra\S+)/gi, "$1\u0002$2").replace(/(\u0001\d+\u0001)/g, " $1 "));
  const out = [];
  let now = [], full = false;
  const next = () => { if (now.length) out.push(now.join(" ")); now = []; full = false; };
  w.forEach((x, i) => {
    const before = w[i - 1] || "", after = w[i + 1] || "";
    if (/^\u0001/.test(x)) { now.push(x); if (!/^\u0001/.test(after)) next(); return; }
    const linked = LINK.test(before) || LINK.test(x);
    const pieces = /^\d+$/.test(x) && /^(?:stück|stk|x|×)/i.test(after); // „Brezeln 20 Stück“
    const starts = /^(?:evtl|eventuell|vielleicht|vllt)/i.test(x) || /^\d/.test(x) && !pieces && !/^\d+[x×]$/i.test(x) && i < w.length - 1
      || isKnown(x) || (/^\p{Lu}/u.test(x) && !/^(?:stück|stk)/i.test(x)) || (/^\p{Ll}{3,}(?:e|er|es|en)$/u.test(x) && /^\p{Lu}/u.test(after));
    if (full && starts && !linked) next();
    // Unbekanntes Hauptwort vor einem weiteren: nur Eigenschaften („Schöne Nudeln“) bleiben zusammen.
    else if (now.length && !full && !linked && /^\p{Lu}/u.test(x) && /^\p{Lu}/u.test(before) && !/(?:e|er|es|en)$|^(?:bio|tk|tiefkühl)/i.test(before)) next();
    now.push(x);
    if (isKnown(x) || /^cr[eèé]me\u0002/i.test(x)) full = true;
  });
  next();
  return out.map(x => x.replace(/\u0002/g, " "));
}
/* Zeilen aufräumen, bevor sie zerlegt werden */
const BULLET = /^\s*(?:[^\p{L}\p{N}\s"„(/]+|[oO](?=\s+[\p{L}\d])|0(?=\s+\p{L})|\d{1,2}[.)](?=\s))\s*/u;
const UI = /^(?:aufteilen|erledigt|einkauf fertig|einkaufsliste\b.*men.*|was fehlt.*|verbinde.*|die liste ist leer.*)$/i;
// Typische Lesefehler (Brezein statt Brezeln) nur dann ändern, wenn dadurch eine bekannte Zutat entsteht.
function fixWord(w) {
  if (w.length < 4 || isKnown(w)) return w;
  const tries = [];
  for (const [a, b] of [["i", "l"], ["l", "i"], ["I", "l"], ["1", "l"], ["0", "o"], ["rn", "m"], ["m", "rn"], ["ii", "ü"], ["B", "ß"]])
    for (let i = w.indexOf(a, 1); i > 0; i = w.indexOf(a, i + 1)) tries.push(w.slice(0, i) + b + w.slice(i + a.length));
  return tries.find(x => (findWord(x.toLowerCase()) || { w: "" }).w.length >= 4) || w;
}
// Ergibt null für Zeilen, die nicht zum Text gehören (Statusleiste, Knöpfe, Überschriften).
function cleanLine(line, n) {
  const names = Object.values(view().people || {}).map(p => p.name.toLowerCase());
  line = line.trim();
  // Zeile aus der Einkaufsliste selbst: „Milch — 2 + Papa X“
  line = line.replace(/\s*[-—–−]?\s*(\d{1,2})\s*\+\s*\p{Lu}\p{L}*\s*[xX×]$/u, (all, q) => q > 1 ? ` ${q}x` : "");
  line = line.replace(/\s*[-—–−]?\s*(?:\d+\s*\+?\s*)?(\p{L}+)\s+[X×]$/u, (all, name) => names.includes(name.toLowerCase()) ? "" : all);
  const bare = line.replace(BULLET, "").trim().toLowerCase();
  if (!bare || names.includes(bare) || UI.test(bare) || DEPT_NAMES.some(d => d.toLowerCase() === bare)) return null;
  const known = words(line).some(isKnown);
  if (!n && /^\d{1,2}[:.]\d{2}(?!\d)/.test(line) && !known) return null; // Statusleiste
  return line.replace(/\p{L}[\p{L}\d]+/gu, fixWord)
    .replace(/(?<=\p{L})\s+[|Il]\s+(?=\p{Lu})/gu, " / "); // Schrägstrich
}
// Macht umgebrochene Zeilen wieder ganz: „Cocktailto-“ + „maten“, offene Klammern, „Creme fraiche /“ + „Schmand“.
function joinLines(lines) {
  const out = [];
  let flow = false; // Fließtext mit Silbentrennung: Hier sagt ein Zeilenende nichts über ein neues Teil.
  for (const line of lines) {
    if (line == null) { out.push(null); flow = false; continue; }
    const last = out[out.length - 1], text = line.replace(BULLET, "");
    if (last == null) { out.push(line); continue; }
    const open = last.lastIndexOf("(") > Math.max(0, last.lastIndexOf(")"));
    if (/\p{L}-$/u.test(last) && /^\p{Ll}/u.test(text) && !/^(?:und|oder)\s/.test(text)) { out[out.length - 1] = last.slice(0, -1) + text; flow = true; }
    else if (open || /\/$/.test(last) || /^[(/]\s*\p{L}/u.test(line) || (/\d$/.test(last) && /^(?:stück|stk)/i.test(text)) || (flow && !(BULLET.test(line) && text !== line)))
      out[out.length - 1] = last + " " + text;
    else { out.push(line); flow = false; }
  }
  return out.filter(x => x != null);
}
function parseLines(lines, ocr = false) {
  const found = new Map();
  let carry = "", last = null; // „… noch 2“ am Zeilenende gehört zur nächsten Zeile
  if (ocr) lines = lines.map(cleanLine);
  for (let line of joinLines(lines.map(l => l && l.trim()))) {
    // Uhrzeiten (Chat, Statusleiste) samt Häkchen dahinter weg
    line = line.replace(/(?<!\d)\d{1,2}[:.]\d{2}(?!\d)(?:\s*uhr)?(?!\s*(?:l|kg|g|€)\b).{0,4}$/i, "").replace(/^\s*\d{1,2}:\d{2}\s*/, "").trim();
    // Aufzählungszeichen und Kästchen, die gern als O, © oder [] gelesen werden
    const bullet = BULLET.exec(line);
    if (bullet) line = line.slice(bullet[0].length);
    // Das kleine l für Liter sieht aus wie I, | oder 1
    line = line.replace(/(\d)\s*[I|](?=\s|$)/g, "$1 l").replace(/(\d[.,]\d)1\s*(?=[A-ZÄÖÜ])/g, "$1 l ");
    line = line.replace(/(?<=\p{L})\s*\/\s*(?=\p{L})/gu, " / "); // „oder“: bleibt ein Eintrag
    const notes = [];
    line = line.replace(/\(([^()]*\p{L}[^()]*)(?:\)|$)/gu, (all, x) => AMOUNT.test(x.trim()) || /^\d+\s*(?:x|stück|stk\.?)$/i.test(x.trim()) ? all : ` \u0001${notes.push(x.trim()) - 1}\u0001 `);
    const parts = line.split(/,(?!\d)|[;&!?|•]|(?<!\b(?:stk|st|ca|gr|pck|evtl|vllt))\.(?=\s|$)|\s\+\s|\s(?:und|sowie|oder|u\.)\s/i)
      .flatMap(p => isMixed(p) ? splitMixed(p) : [p]);
    for (let part of parts) {
      const w = clean(part.replace(MARK, " ")), pieces = /^(\d{1,2})\s*(?:stück|stk\.?)$/i.exec(w);
      if (!w) continue;
      if (pieces) { if (last) last.q = +pieces[1]; continue; } // „Eier, 10 Stück“
      if (AMOUNT.test(w) || NUMBER[w.toLowerCase()]) { carry = w; continue; }
      if (carry) part = carry + " " + clean(part.replace(MARK, " ")) + " " + (part.match(MARK) || []).join(" ");
      carry = "";
      const e = parsePart(part, !!bullet, notes);
      if (!e) continue;
      const key = e.t.toLowerCase(), old = found.get(key);
      last = old || e;
      if (!old) found.set(key, e);
      else { old.q = Math.max(old.q, e.q); old.note ||= e.note; old.sure = (old.sure || e.sure) && !old.note; }
    }
  }
  return [...found.values()];
}

/* ---------- Bild zu Text ---------- */
const OCR = new URL("ocr/", document.baseURI).href;
let worker;
function getWorker() {
  return worker ||= (async () => {
    if (!self.Tesseract) await new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = OCR + "tesseract.min.js"; s.onload = ok; s.onerror = no;
      document.head.append(s);
    });
    const w = await Tesseract.createWorker("deu", 1, { workerPath: OCR + "worker.min.js", corePath: OCR + "tesseract-core-simd-lstm.wasm.js", langPath: OCR.slice(0, -1), workerBlobURL: false });
    await w.setParameters({ tessedit_pageseg_mode: "4" });
    return w;
  })().catch(e => { worker = null; throw e; });
}
async function prepare(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // Kleine Bilder vergrößern, riesige Fotos verkleinern
    const f = Math.min(1500 / img.naturalWidth, 5000 / img.naturalHeight), c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
    const x = c.getContext("2d");
    x.fillStyle = "#fff";
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0, c.width, c.height);
    // Dunkler Modus: helle Schrift zu Schwarz auf Weiß machen, sonst gehen farbige Sprechblasen unter.
    const px = x.getImageData(0, 0, c.width, c.height), d = px.data;
    const light = i => d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11;
    let dark = 0, all = 0;
    for (let i = 0; i < d.length; i += 404, all++) if (light(i) < 110) dark++;
    if (dark > all * .6) {
      for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - (light(i) - 110) * 2.55;
      x.putImageData(px, 0, 0);
    }
    return c;
  } finally { URL.revokeObjectURL(url); }
}
async function readImage(file) {
  const [w, canvas] = await Promise.all([getWorker(), prepare(file)]);
  const { data } = await w.recognize(canvas, {}, { blocks: true });
  return (data.blocks || []).flatMap(b => b.paragraphs).flatMap(p => p.lines)
    .map(l => l.words.filter(x => x.confidence > 35).map(x => x.text).join(" ")).filter(Boolean);
}

/* ---------- KI ---------- */
let kiReady = store.get("ki", false);
const kiOn = () => kiReady && !store.get("kiOff");
const KI_INFO = "Claude (KI) liest mit. Das dauert ein paar Sekunden.";
async function checkKi() {
  if (!RELAY || !DB || !code) return;
  try { kiReady = (await (await fetch(RELAY, { signal: AbortSignal.timeout(20000) })).json()).ki === true; store.set("ki", kiReady); } catch { /* alter Stand gilt weiter */ }
}
checkKi();
// Lange Screenshots in Stücke teilen, sonst wird die Schrift für die KI zu klein.
async function toJpegs(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const f = Math.min(1, 1000 / img.naturalWidth), H = Math.round(img.naturalHeight * f), W = Math.round(img.naturalWidth * f), out = [];
    for (let y = 0; y < H && out.length < 8; y += 2000) {
      const c = document.createElement("canvas");
      c.width = W; c.height = Math.min(2200, H - y); // 200 Punkte Überlappung
      const x = c.getContext("2d");
      x.fillStyle = "#fff";
      x.fillRect(0, 0, W, c.height);
      x.drawImage(img, 0, -y, W, H);
      out.push(c.toDataURL("image/jpeg", .85).split(",")[1]);
      if (y + 2200 >= H) break;
    }
    return out;
  } finally { URL.revokeObjectURL(url); }
}
async function askKi(data) {
  const r = await (await fetch(RELAY, { method: "POST", body: JSON.stringify({ code, ...data }), signal: AbortSignal.timeout(60000) })).json();
  if (!Array.isArray(r.sachen)) throw new Error(r.fehler || "Die KI hat nicht geantwortet");
  return r.sachen.filter(x => x && typeof x.name === "string" && x.name.trim()).map(x => ({
    t: x.name.trim().slice(0, 200), q: Math.min(99, Math.max(1, Math.round(+x.anzahl) || 1)),
    sure: x.kaufen !== false, note: x.kaufen === false ? `Notiz: ${x.notiz || "nicht nötig"}` : "",
  }));
}
// Fragt die KI und nimmt bei Störungen den Weg ohne KI. how sagt, wer gelesen hat.
async function readWith(ask, local) {
  if (!kiOn()) return { found: await local(), how: "" };
  try { return { found: await ask(), how: "Gelesen von der KI." }; }
  catch (e) {
    const why = /KI|Zugriff/.test(e.message) ? e.message : "Die KI ist nicht erreichbar";
    return { found: await local(), how: `${why}, deshalb ohne KI gelesen.` };
  }
}

/* ---------- Ablauf ---------- */
let splitItem = null; // Eintrag, der gerade aufgeteilt wird
function openText(text, item = null) {
  const found = parseLines(text.split(/\r?\n/));
  if (!found.length) return false;
  const run = ++photoRun;
  if (!kiOn()) drawFound(found, item);
  else {
    photoState("Text wird aufgeteilt …", KI_INFO);
    readWith(() => askKi({ text }), () => found).then(r => run === photoRun && drawFound(r.found.length ? r.found : found, item, r.how));
  }
  if (!$("photo").open) $("photo").showModal();
  return true;
}
let photoRun = 0; // Abbrechen macht laufende Erkennungen ungültig
async function openPhotos(files) {
  files = [...files].filter(f => f.type.startsWith("image/"));
  if (!files.length) return;
  const run = ++photoRun;
  photoState("Bild wird gelesen …", kiOn() ? KI_INFO : "Beim ersten Mal dauert es etwas länger.");
  if (!$("photo").open) $("photo").showModal();
  try {
    const { found, how } = await readWith(async () => {
      const bilder = [];
      for (const f of files) bilder.push(...await toJpegs(f));
      if (bilder.length > 8) throw new Error("Zu viele Bilder für die KI");
      return askKi({ bilder });
    }, async () => {
      if (run !== photoRun) return []; // inzwischen abgebrochen
      const lines = [];
      for (const f of files) lines.push(...await readImage(f));
      return parseLines(lines, true);
    });
    if (run !== photoRun) return;
    if (!found.length) return photoState("Nichts gefunden", "Auf dem Bild war keine Zutat zu erkennen. Probier einen schärferen oder größeren Ausschnitt.");
    drawFound(found, null, how);
  } catch {
    if (run === photoRun) photoState("Das hat nicht geklappt", navigator.onLine ? "Das Bild ließ sich nicht lesen. Versuch es bitte mit einem anderen." : "Beim ersten Mal brauchst du dafür Internet.");
  }
}
function photoState(title, info) {
  $("photo").querySelector("h2").textContent = title;
  $("photoInfo").textContent = info;
  $("found").replaceChildren();
  $("photoAdd").hidden = true;
}
// Steht das schon da, auch leicht anders geschrieben? „Brot“ = „Brot für Morgen“, „Brezein“ = „Brezeln“
const plain = t => t.toLowerCase().replace(/\([^)]*\)?/g, "").replace(/für (?:heute|morgen|übermorgen)|evtl\.?/g, "").replace(/[^\p{L}\p{N}]/gu, "");
function sameItem(a, b) {
  a = plain(a); b = plain(b);
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1 || a.replace(/\D/g, "") !== b.replace(/\D/g, "")) return false;
  let i = 0, k = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (k < Math.min(a.length, b.length) - i && a.at(-1 - k) === b.at(-1 - k)) k++;
  return Math.max(a.length, b.length) - i - k <= 1;
}
function drawFound(found, item = null, how = "") {
  splitItem = item;
  photoState(item ? "Eintrag aufteilen" : "Das habe ich gelesen", `${how} Nur Angehaktes kommt auf die Liste. Text antippen zum Verbessern, ein Komma trennt.`.trim());
  // Beim Aufteilen zählt auch, was davon schon abgehakt ist.
  const all = items(view()).filter(i => i.id !== item?.id && (item || !i.done));
  const find = t => all.find(i => sameItem(i.t, t)) || (/ \/ /.test(t) && t.split(" / ").every(x => all.some(i => sameItem(i.t, x))) ? { either: true } : null);
  // Sicheres zuerst, Unsicheres (Namen, ganze Sätze) unten und ohne Haken
  $("found").replaceChildren(...found.sort((a, b) => b.sure - a.sure).map(({ t, q, sure, note }) => {
    const li = el("li"), tick = el("input"), text = el("input"), old = find(t), raise = old && !old.either && !old.done && q > (old.q || 1);
    tick.type = "checkbox";
    tick.checked = sure && (!old || !!raise);
    tick.setAttribute("aria-label", t + " übernehmen");
    tick.onchange = countFound;
    const name = raise ? old.t : t;
    text.value = q > 1 ? `${q}x ${name}` : name;
    text.maxLength = 200;
    text.autocomplete = "off";
    text.setAttribute("aria-label", "Eintrag");
    text.oninput = () => { tick.checked = !!text.value.trim(); countFound(); };
    const box = el("div");
    box.append(text);
    if (note) box.append(el("small", "", note));
    if (old) box.append(el("small", "", old.done ? "Schon abgehakt" : `Steht schon auf der Liste${old.q > 1 || raise ? ` (${old.q || 1}×)` : ""}`));
    li.append(tick, box);
    return li;
  }));
  $("photoAdd").hidden = false;
  countFound();
}
const ticked = () => [...$("found").children].filter(li => li.querySelector("[type=checkbox]").checked).flatMap(li => li.querySelector("div input").value.split(/,(?!\d)(?![^(]*\))/)).map(w => w.trim()).filter(Boolean);
function countFound() {
  const n = ticked().length;
  $("photoAdd").textContent = n ? `${n} hinzufügen` : splitItem ? "Nur langen Eintrag entfernen" : "Nichts ausgewählt";
  $("photoAdd").disabled = !n && !splitItem;
}
$("photoForm").onsubmit = e => {
  e.preventDefault();
  const list = ticked(), item = splitItem;
  $("photo").close();
  addWords(list, true, item);
};
$("photo").addEventListener("close", () => { if (!$("photo").open) photoRun++; }); // nicht, wenn schon das nächste Bild läuft
$("pic").onclick = () => $("picFile").click();
$("picFile").onchange = () => { const files = [...$("picFile").files]; $("picFile").value = ""; openPhotos(files); };
$("text").addEventListener("paste", e => {
  const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith("image/"));
  // Kopierter Text bringt manchmal ein Bild mit, dann gilt der Text.
  const text = e.clipboardData?.getData("text/plain") || "";
  if (text) {
    // Das Feld ist einzeilig und würde aus mehreren Zeilen einen einzigen Eintrag machen.
    if ((text.trim().includes("\n") || isMixed(text)) && openText(text)) e.preventDefault();
    return;
  }
  if (!files.length) return;
  e.preventDefault();
  openPhotos(files);
});
const drawKi = () => {
  $("ki").hidden = !kiReady;
  $("ki").setAttribute("aria-pressed", kiOn());
  $("ki").querySelector("small").textContent = kiOn() ? "Eingeschaltet. Bilder und lange Texte gehen zum Lesen an Anthropic" : "Ausgeschaltet. Alles wird auf diesem Handy gelesen";
};
$("menuGo").addEventListener("click", drawKi);
$("ki").onclick = () => { store.set("kiOff", kiOn()); drawKi(); };
render(true); // „Aufteilen“ an langen Einträgen ergänzen
