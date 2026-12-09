// ==UserScript==
// @name         Instagram Fokus
// @description  Blendet Reels und Feed-Beiträge auf instagram.com aus. Storys, Profile und Chats bleiben.
// @match        https://www.instagram.com/*
// @run-at       document-end
// ==/UserScript==
/* Instagram Fokus – blendet auf instagram.com (Safari) Reels und Feed-Beiträge aus.
   Sichtbar bleiben: Storys, Profile, Suche, Nachrichten (Chats).
   Einmal starten = an. Nochmal starten oder auf den kleinen Knopf tippen = an/aus. */
(function () {
  if (window.__igFokus) { window.__igFokus.toggle(); return; }
  var KEY = 'igFokus';
  var css = [
    'html.igf-on a[href="/reels/"]{display:none!important}',
    'html.igf-on.igf-home main article{display:none!important}',
    'html.igf-on.igf-home main a[href^="/p/"],html.igf-on.igf-home main a[href^="/reel/"]{display:none!important}',
    'html.igf-on.igf-explore main a[href^="/p/"],html.igf-on.igf-explore main a[href^="/reel/"]{display:none!important}',
    'html.igf-on.igf-reels main{display:none!important}',
    'html.igf-on.igf-reels body::after{content:"Reels sind ausgeblendet";position:fixed;inset:40% 0 auto;text-align:center;font:600 18px -apple-system,sans-serif;color:#888}',
    '#igf-btn{position:fixed;left:10px;bottom:72px;z-index:2147483647;border:0;border-radius:999px;padding:8px 14px;font:600 13px -apple-system,sans-serif;color:#fff;background:#1f7a4d;box-shadow:0 2px 8px rgba(0,0,0,.3);opacity:.85}',
    '#igf-btn.off{background:#777}'
  ].join('\n');

  var style = document.createElement('style');
  style.id = 'igf-style';
  style.textContent = css;
  document.head.appendChild(style);

  var btn = document.createElement('button');
  btn.id = 'igf-btn';
  btn.type = 'button';
  btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); toggle(); });

  function isOn() {
    try { return localStorage.getItem(KEY) !== 'off'; } catch (e) { return true; }
  }
  function setOn(v) {
    try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch (e) {}
    tick();
  }
  function toggle() { setOn(!isOn()); }

  function tick() {
    var p = location.pathname, h = document.documentElement, on = isOn();
    h.classList.toggle('igf-on', on);
    h.classList.toggle('igf-home', p === '/');
    h.classList.toggle('igf-explore', /^\/explore\/?$/.test(p));
    h.classList.toggle('igf-reels', /^\/reels(\/|$)/.test(p));
    btn.textContent = on ? 'Fokus an' : 'Fokus aus';
    btn.className = on ? '' : 'off';
    if (!btn.isConnected && document.body) document.body.appendChild(btn);
  }

  window.__igFokus = { toggle: toggle };
  if (window.__igfBookmarklet) setOn(true); else tick();
  setInterval(tick, 400);
})();
