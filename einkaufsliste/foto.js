"use strict";
// Liest einen Screenshot (Chat, Notizen …) und macht daraus Einträge mit Mengen.
// Das Bild bleibt auf dem Gerät: Die Texterkennung aus ocr/ läuft im Browser und wird erst beim ersten Bild geladen.

/* ---------- Text zu Einträgen ---------- */
const NUMBER = { ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, zwölf: 12 };
const UNIT = "(?:ml|cl|l|kg|g|gr|liter|gramm|kilo|pfund|pack|packung|packungen|pck|dosen?|flaschen?|kisten?|tüten?|gläser|glas|bund|becher|beutel|netz)";
// Was auf Screenshots zwischen den Zutaten steht: Bedienelemente und Füllwörter.
const NOISE = /^(heute|gestern|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|online|offline|zuletzt online.*|schreibt.*|nachricht.*|imessage.*|sms|zugestellt|gelesen.*|fertig|bearbeitet|notizen|alle notizen|zurück|suchen?|einkaufsliste|einkauf|einkaufen|einkaufszettel|liste|zutaten|danke.*|bitte|hallo|hi|hey|ok|okay|ja|nein|super|whatsapp|(?:lte|5g|4g|wlan)\b.*)$/i;
const AMOUNT = new RegExp(`^(?:\\d{1,2}|\\d+(?:[.,]\\d+)?\\s*${UNIT})$`, "i");
const FILLER = /(?<!\p{L})(kannst du|könntest du|kannste|könnt ihr|bringst du|bring|kaufst du|kauf|holst du|hol|denk an|denkst du an|wir brauchen|ich brauche|brauchen wir|brauchen|bräuchten|es fehlen|es fehlt|fehlen|fehlt|vergiss nicht|vom einkaufen|beim einkaufen|vom supermarkt|aus dem supermarkt|einkaufen|mitbringen|besorgen|kaufen|holen|hallo|hey|hi|bitte|danke|noch|auch|dann|mal|mir|uns|außerdem|etwas|paar|haben wir|wir|ich|du|ist|sind|alle|leer|die|der|das|den|vielleicht|gerne|^mit|mit$)(?!\p{L})/giu;

const clean = raw => raw.replace(FILLER, " ").replace(/\s+/g, " ").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})%]+$/gu, "").trim();
function parsePart(raw, listed) {
  let w = clean(raw);
  const num = /^(\p{L}+)\s+(.+)$/u.exec(w), n = num && NUMBER[num[1].toLowerCase()];
  if (n) w = `${n} ${num[2]}`;
  let m;
  // Menge hinten: „Milch 2x“, „Eier (10)“, „Mehl 500 g“
  if ((m = new RegExp(`^(\\p{L}.*?)[\\s:(-]+(\\d+(?:[.,]\\d+)?\\s*${UNIT})\\)?$`, "iu").exec(w))) w = `${m[2]} ${m[1]}`;
  else if ((m = /^(\p{L}.*?)[\s:(-]+(?:[x×]\s*(\d{1,2})|(\d{1,2})\s*(?:[x×]|stück|stk\.?)?)\)?$/iu.exec(w))) w = `${m[2] || m[3]} ${m[1]}`;
  w = w.replace(/^(\d{1,2})\s*(?:stück|stk\.?)\s+/i, "$1 ");
  const { t, q } = splitAmount(w);
  if (NOISE.test(t) || (t.match(/\p{L}/gu) || []).length < 2) return null;
  const known = deptOf(t, view().depts) !== OTHER, short = t.split(" ").length <= 4;
  return { t: t.slice(0, 200), q, sure: short && (known || listed || /^\d/.test(w)) };
}
function parseLines(lines) {
  const found = new Map();
  let carry = "", last = null; // „… noch 2“ am Zeilenende gehört zur nächsten Zeile
  for (let line of lines) {
    // Uhrzeiten (Chat, Statusleiste) samt Häkchen dahinter weg
    line = line.replace(/(?<!\d)\d{1,2}[:.]\d{2}(?!\d)(?:\s*uhr)?(?!\s*(?:l|kg|g|€)\b).{0,4}$/i, "").replace(/^\s*\d{1,2}:\d{2}\s*/, "").trim();
    // Aufzählungszeichen und Kästchen, die gern als O, © oder [] gelesen werden
    const bullet = /^\s*(?:[^\p{L}\p{N}\s"„(]+|[oO](?=\s+[\p{L}\d])|0(?=\s+\p{L})|\d{1,2}[.)](?=\s))\s*/u.exec(line);
    if (bullet) line = line.slice(bullet[0].length);
    // Das kleine l für Liter sieht aus wie I, | oder 1
    line = line.replace(/(\d)\s*[I|](?=\s|$)/g, "$1 l").replace(/(\d[.,]\d)1\s*(?=[A-ZÄÖÜ])/g, "$1 l ");
    for (let part of line.split(/,(?!\d)|[;&!?|•]|(?<!\b(?:stk|st|ca|gr|pck))\.(?=\s|$)|\s\+\s|\s(?:und|sowie|oder|u\.)\s/i)) {
      const w = clean(part), pieces = /^(\d{1,2})\s*(?:stück|stk\.?)$/i.exec(w);
      if (!w) continue;
      if (pieces) { if (last) last.q = +pieces[1]; continue; } // „Eier, 10 Stück“
      if (AMOUNT.test(w) || NUMBER[w.toLowerCase()]) { carry = w; continue; }
      if (carry) part = carry + " " + w;
      carry = "";
      const e = parsePart(part, !!bullet);
      if (!e) continue;
      const key = e.t.toLowerCase(), old = found.get(key);
      last = old || e;
      if (!old) found.set(key, e);
      else { old.q = Math.max(old.q, e.q); old.sure ||= e.sure; }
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

/* ---------- Ablauf ---------- */
let photoRun = 0; // Abbrechen macht laufende Erkennungen ungültig
async function openPhotos(files) {
  files = [...files].filter(f => f.type.startsWith("image/"));
  if (!files.length) return;
  const run = ++photoRun;
  photoState("Bild wird gelesen …", "Beim ersten Mal dauert es etwas länger.");
  if (!$("photo").open) $("photo").showModal();
  try {
    const lines = [];
    for (const f of files) lines.push(...await readImage(f));
    if (run !== photoRun) return;
    const found = parseLines(lines);
    if (!found.length) return photoState("Nichts gefunden", "Auf dem Bild war keine Zutat zu erkennen. Probier einen schärferen oder größeren Ausschnitt.");
    drawFound(found);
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
function drawFound(found) {
  photoState("Das habe ich gelesen", "Nur Angehaktes kommt auf die Liste. Text antippen zum Verbessern.");
  const have = new Map(items(view()).filter(i => !i.done).map(i => [i.t.toLowerCase(), i.q || 1]));
  // Sicheres zuerst, Unsicheres (Namen, ganze Sätze) unten und ohne Haken
  $("found").replaceChildren(...found.sort((a, b) => b.sure - a.sure).map(({ t, q, sure }) => {
    const li = el("li"), tick = el("input"), text = el("input"), old = have.get(t.toLowerCase());
    tick.type = "checkbox";
    tick.checked = sure && !(old >= q);
    tick.setAttribute("aria-label", t + " übernehmen");
    tick.onchange = countFound;
    text.value = q > 1 ? `${q}x ${t}` : t;
    text.maxLength = 200;
    text.autocomplete = "off";
    text.setAttribute("aria-label", "Eintrag");
    text.oninput = () => { tick.checked = !!text.value.trim(); countFound(); };
    const box = el("div");
    box.append(text);
    if (old) box.append(el("small", "", `Steht schon auf der Liste${old > 1 || q > 1 ? ` (${old}×)` : ""}`));
    li.append(tick, box);
    return li;
  }));
  $("photoAdd").hidden = false;
  countFound();
}
const ticked = () => [...$("found").children].filter(li => li.querySelector("[type=checkbox]").checked).map(li => li.querySelector("div input").value.trim()).filter(Boolean);
function countFound() {
  const n = ticked().length;
  $("photoAdd").textContent = n ? `${n} hinzufügen` : "Nichts ausgewählt";
  $("photoAdd").disabled = !n;
}
$("photoForm").onsubmit = e => {
  e.preventDefault();
  const words = ticked();
  $("photo").close();
  addWords(words, true);
};
$("photo").addEventListener("close", () => { if (!$("photo").open) photoRun++; }); // nicht, wenn schon das nächste Bild läuft
$("pic").onclick = () => $("picFile").click();
$("picFile").onchange = () => { const files = [...$("picFile").files]; $("picFile").value = ""; openPhotos(files); };
$("text").addEventListener("paste", e => {
  const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith("image/"));
  // Kopierter Text bringt manchmal ein Bild mit, dann gilt der Text.
  if (!files.length || e.clipboardData.getData("text/plain")) return;
  e.preventDefault();
  openPhotos(files);
});
