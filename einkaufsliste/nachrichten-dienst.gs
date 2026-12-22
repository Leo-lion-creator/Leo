// Kleiner Postbote für die Nachrichten der Einkaufsliste (Google Apps Script).
// Er speichert nichts und kennt keine Schlüssel: Er reicht fertig unterschriebene
// Anstöße nur an die Nachrichten-Dienste von Apple, Google, Mozilla und Microsoft weiter.
function doPost(e) {
  var erlaubt = /^https:\/\/([\w-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
  var liste = JSON.parse(e.postData.contents).slice(0, 30).filter(function (x) { return erlaubt.test(x.url); });
  var antworten = UrlFetchApp.fetchAll(liste.map(function (x) {
    return { url: x.url, method: "post", muteHttpExceptions: true, headers: { Authorization: x.auth, TTL: "86400", Urgency: "high" } };
  }));
  return antwort(antworten.map(function (r, i) { return { url: liste[i].url, code: r.getResponseCode() }; }));
}
function doGet() { return antwort("Der Nachrichten-Dienst läuft."); }
function antwort(x) { return ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON); }
