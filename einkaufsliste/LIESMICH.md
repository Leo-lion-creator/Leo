# Einkaufsliste

- Online unter `/Leo/einkaufsliste/`, veröffentlicht aus dem Zweig, aus dem GitHub Pages baut (dort liegt auch die Geschenke-App, nicht anfassen).
- Bei jeder Veröffentlichung `VERSION` und `NEWS` in `version.js` anpassen. Offene Apps laden sich dann selbst neu.
- Neue Dateien in `FILES` in `sw.js` eintragen.
- `entwickler.html` ist die Entwickler-App: Geräte, Versionen, gemeldete Fehler und Wünsche.
- Der Familien-Code steht nur im Einladungslink und gehört nicht ins Repository.
- Datenfelder in der Datenbank müssen mit älteren Versionen verträglich bleiben.
- `foto.js` liest Screenshots mit Tesseract (`ocr/`, Version 7.0.0, Deutsch). Alles läuft auf dem Gerät, es wird kein Bild verschickt. Bei neuen Dateien in `ocr/` die Nummer `ekl-ocr-…` in `sw.js` erhöhen.
