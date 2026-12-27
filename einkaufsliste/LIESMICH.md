# Einkaufsliste

- Online unter `/Leo/einkaufsliste/`, veröffentlicht aus dem Zweig, aus dem GitHub Pages baut (dort liegt auch die Geschenke-App, nicht anfassen).
- Bei jeder Veröffentlichung `VERSION` und `NEWS` in `version.js` anpassen. Offene Apps laden sich dann selbst neu.
- Neue Dateien in `FILES` in `sw.js` eintragen.
- `entwickler.html` ist die Entwickler-App: Geräte, Versionen, gemeldete Fehler und Wünsche.
- Der Familien-Code steht nur im Einladungslink und gehört nicht ins Repository.
- Datenfelder in der Datenbank müssen mit älteren Versionen verträglich bleiben.
- `foto.js` liest Screenshots mit Tesseract (`ocr/`, Version 7.0.0, Deutsch). Das läuft auf dem Gerät. Ist im Google-Dienst `KI_SCHLUESSEL` gesetzt, liest stattdessen Claude, dann gehen Bilder und lange Texte an Anthropic (im Menü pro Gerät abschaltbar). `nachrichten-dienst.gs` muss von Hand in Google Apps Script übernommen werden. Bei neuen Dateien in `ocr/` die Nummer `ekl-ocr-…` in `sw.js` erhöhen.
- Fotos zu Artikeln liegen unter `zfotos/` in der Datenbank. Die App hört nur auf Schlüssel bis „y“, damit nicht jedes Öffnen alle Fotos lädt. Neue Datenfelder müssen deshalb mit a bis x beginnen.
- `trips/<Monat>/<Person>` zählt Einkäufe für die Krone.
