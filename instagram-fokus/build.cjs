// Erzeugt aus fokus.js: das Lesezeichen, das Userscript und die Anleitungsseite (index.html).
const fs = require('fs');
const path = require('path');
const dir = __dirname;

const src = fs.readFileSync(path.join(dir, 'fokus.js'), 'utf8');
const body = src.replace(/^\/\*[\s\S]*?\*\/\s*/, '');
const compact = body.split('\n').map(l => l.trim()).filter(Boolean).join('');
const bookmarklet = 'javascript:' + encodeURIComponent('window.__igfBookmarklet=1;' + compact + 'void 0');

const userscript = `// ==UserScript==
// @name         Instagram Fokus
// @description  Blendet Reels und Feed-Beiträge auf instagram.com aus. Storys, Profile und Chats bleiben.
// @match        https://www.instagram.com/*
// @run-at       document-end
// ==/UserScript==
${src}`;

fs.writeFileSync(path.join(dir, 'lesezeichen.txt'), bookmarklet + '\n');
fs.writeFileSync(path.join(dir, 'instagram-fokus.user.js'), userscript);

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const tpl = fs.readFileSync(path.join(dir, 'seite.html'), 'utf8');
const html = tpl
  .replace('{{BOOKMARKLET}}', esc(bookmarklet))
  .replace('{{USERSCRIPT}}', esc(userscript));
fs.writeFileSync(path.join(dir, 'index.html'), html);
console.log('ok', bookmarklet.length, 'Zeichen Lesezeichen');
