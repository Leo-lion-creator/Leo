"use strict";
// Fotos zu Artikeln: In der Liste auf den Namen tippen. pics/<Artikel> merkt nur den Zeitpunkt (für alle sofort da),
// das Bild selbst liegt unter zfotos/<Artikel> und wird einzeln geholt und auf dem Gerät behalten.
const PICS = "ekl-fotos";
let picItem = null, picRun = 0, picUrl = "";
const picPath = key => `${DB}/listen/${code}/zfotos/${encodeURIComponent(key)}.json`;
const picCacheKey = key => new URL(`foto-${encodeURIComponent(key)}-${view().pics?.[key]}`, document.baseURI).href;
const picCache = () => self.caches?.open(PICS).catch(() => null);

async function loadPic(key) {
  const c = await picCache(), id = picCacheKey(key), hit = await c?.match(id);
  if (hit) return hit.blob();
  if (!DB) throw new Error("weg");
  const r = await fetch(picPath(key), { signal: AbortSignal.timeout(20000) });
  const data = r.ok && await r.json();
  if (typeof data !== "string" || !data.startsWith("data:image/jpeg;base64,")) throw new Error("weg");
  const blob = await (await fetch(data)).blob();
  await c?.put(id, new Response(blob)).catch(() => {});
  return blob;
}
// Fotos der offenen Sachen vorab holen, im Laden ist das Netz oft schlecht. Alte Fassungen aufräumen.
let keeping = false;
async function keepPics() {
  if (keeping || !self.caches) return;
  keeping = true;
  try {
    const s = view(), valid = new Set(Object.keys(s.pics || {}).map(picCacheKey)), c = await picCache();
    for (const req of await c.keys()) if (!valid.has(req.url)) await c.delete(req);
    for (const key of new Set(items(s).filter(i => !i.done && hasPic(i.t)).map(i => picKey(i.t)))) await loadPic(key).catch(() => {});
  } catch {}
  keeping = false;
}
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const f = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * f)); c.height = Math.max(1, Math.round(img.naturalHeight * f));
    const x = c.getContext("2d");
    x.fillStyle = "#fff";
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", .72);
  } finally { URL.revokeObjectURL(url); }
}

const picNow = () => items(view()).find(i => i.id === picItem);
function openPic(id) {
  picItem = id;
  drawPic();
  if (!$("pic1").open) $("pic1").showModal();
}
async function drawPic(info = "") {
  const i = picNow(), run = ++picRun;
  if (!i) return $("pic1").close();
  const has = hasPic(i.t);
  $("picName").textContent = (i.q > 1 ? i.q + "× " : "") + i.t;
  $("picInfo").textContent = info;
  $("picImg").hidden = true;
  $("picAdd").hidden = has;
  $("picAdd").disabled = false;
  $("picEdit").hidden = !has;
  $("picTick").textContent = i.done ? "Wieder auf die Liste" : "Abhaken";
  if (!has) return;
  if (!info) $("picInfo").textContent = "Foto wird geladen …";
  try {
    const blob = await loadPic(picKey(i.t));
    if (run !== picRun) return;
    URL.revokeObjectURL(picUrl);
    $("picImg").src = picUrl = URL.createObjectURL(blob);
    $("picImg").alt = "Foto von " + i.t;
    $("picImg").hidden = false;
    $("picInfo").textContent = info;
  } catch { if (run === picRun) $("picInfo").textContent = navigator.onLine ? "Das Foto ließ sich nicht laden." : "Kein Netz. Das Foto kommt, sobald du wieder verbunden bist."; }
}
$("picAdd").onclick = $("picChange").onclick = () => $("picPick").click();
$("picPick").onchange = async () => {
  const file = $("picPick").files[0], i = picNow();
  $("picPick").value = "";
  if (!file || !i) return;
  const key = picKey(i.t), at = Date.now(), run = ++picRun;
  $("picAdd").disabled = true;
  $("picInfo").textContent = "Foto wird gespeichert …";
  let info = "";
  try {
    let data;
    try { data = await shrink(file); } catch { throw new Error("Dieses Bild ließ sich nicht öffnen."); }
    if (DB) {
      const r = await fetch(picPath(key) + "?print=silent", { method: "PUT", body: JSON.stringify(data), signal: AbortSignal.timeout(40000) }).catch(() => null);
      if (!r?.ok) throw new Error("Nicht gespeichert. Hast du Netz? Bitte noch einmal versuchen.");
    }
    change({ ["pics/" + key]: at });
    await (await picCache())?.put(picCacheKey(key), new Response(await (await fetch(data)).blob())).catch(() => {});
  } catch (e) { info = e.message; }
  if (run === picRun && $("pic1").open) drawPic(info);
};
$("picRemove").onclick = () => {
  const key = picKey(picNow()?.t || "");
  change({ ["pics/" + key]: null, ...(DB && { ["zfotos/" + key]: null }) });
  drawPic();
};
$("picTick").onclick = () => {
  const i = picNow();
  $("pic1").close();
  if (i) change({ [`items/${i.id}/done`]: i.done ? null : true });
};
$("pic1").addEventListener("close", () => { if (!$("pic1").open) picRun++; });
