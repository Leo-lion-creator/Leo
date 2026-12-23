"use strict";
// Ordnet Einträge einer Abteilung zu, in der Reihenfolge eines typischen Supermarkts.
// Ein Wort zählt nur am Wortende: Bei „Apfelsaft“ entscheidet „saft“, nicht „apfel“.
const DEPTS = {
  "Obst & Gemüse": "apfel äpfel birne banane orange mandarine clementine zitrone limette traube weintraube beere erdbeere himbeere heidelbeere blaubeere kirsche pfirsich nektarine pflaume zwetschge aprikose mango ananas kiwi melone avocado granatapfel granatäpfel feige obst gemüse tomate gurke salat rucola feldsalat paprika karotte möhre mohrrübe kartoffel süßkartoffel zwiebel knoblauch lauch porree zucchini aubergine brokkoli broccoli blumenkohl kohl kohlrabi rosenkohl spinat pilz champignon kürbis sellerie radieschen rettich ingwer spargel fenchel rübe bohnen petersilie basilikum schnittlauch dill koriander kräuter chili minze",
  "Brot & Backwaren": "brot brötchen semmel toast baguette brezel breze croissant toastbrot knäckebrot wrap tortilla fladenbrot kuchen bagel ciabatta brezelrohling rohling laugenstange",
  "Fleisch & Fisch": "fleisch hackfleisch hack hähnchen huhn hühnchen pute putenbrust hähnchenbrust schnitzel steak rind schwein wurst würstchen salami schinken speck bacon aufschnitt leberwurst fisch lachs forelle garnele shrimps gulasch braten bratwurst filet mett",
  "Kühlregal": "milch hafermilch sojamilch mandelmilch butter margarine käse frischkäse mozzarella parmesan feta gouda camembert joghurt jogurt quark sahne schmand creme-fraiche crème-fraîche buttermilch kefir ei eier tofu hummus pudding skyr hefe blätterteig pizzateig buttermilch kakaodrink mascarpone",
  "Tiefkühl": "eis speiseeis pommes tiefkühlpizza tk-pizza pizza fischstäbchen tk-gemüse tiefkühlgemüse eiswürfel",
  "Vorrat": "nudel spaghetti penne pasta reis mehl zucker puderzucker vanillezucker backpulver salz pfeffer gewürz öl olivenöl essig senf ketchup mayo mayonnaise soße sauce pesto linse kichererbse mais erbse kidneybohnen dose thunfisch tomatenmark brühe suppe couscous bulgur haferflocken müsli cornflakes honig marmelade nutella konfitüre erdnussbutter kaffee kaffeebohnen kaffeepad kaffeekapsel kokosmilch tee kakao grieß semmelbrösel paniermehl oliven gewürzgurke",
  "Süßes & Snacks": "schokolade schoko keks chips gummibärchen bonbon süßigkeit süßes nuss nüsse erdnuss erdnüsse mandel cracker salzstange popcorn riegel müsliriegel kaugummi praline lebkuchen plätzchen snack flips waffel",
  "Getränke": "wasser mineralwasser sprudel saft apfelsaft orangensaft schorle cola limo limonade fanta sprite eistee bier wein sekt getränk sirup energy spezi",
  "Drogerie": "zahnpasta zahnbürste shampoo duschgel seife deo creme sonnencreme klopapier toilettenpapier taschentuch taschentücher tempo windel feuchttücher binde tampon rasierer rasierklinge watte wattestäbchen pflaster spülung haargel handcreme",
  "Haushalt": "spülmittel spülmaschinentabs spültabs tabs waschmittel weichspüler müllbeutel müllsack müllsäcke küchenrolle küchenpapier alufolie frischhaltefolie backpapier schwamm schwämme putzmittel reiniger allzweckreiniger batterie glühbirne kerze serviette gefrierbeutel kaffeefilter streichhölzer entkalker",
  "Tierbedarf": "katzenfutter hundefutter futter katzenstreu streu leckerli",
};
const OTHER = "Sonstiges";
const DEPT_NAMES = [...Object.keys(DEPTS), OTHER];
const WORDS = new Map(Object.entries(DEPTS).flatMap(([d, w]) => w.split(" ").map(x => [x, d])));

const wordKey = t => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").slice(0, 80);
function findWord(word) {
  for (const w of [word, ...["n", "e", "s", "en", "er", "es"].filter(x => word.endsWith(x)).map(x => word.slice(0, -x.length))])
    if (WORDS.has(w)) return { w, whole: true };
  let best = "";
  for (const end of ["", "n", "e", "s", "en", "er"]) {
    if (!word.endsWith(end)) continue;
    const stem = end ? word.slice(0, -end.length) : word;
    // Kurze Wörter wie „ei“ oder „öl“ stecken zufällig in vielem, die gelten nur allein.
    for (const w of WORDS.keys()) if (w.length > 2 && w.length > best.length && stem.endsWith(w)) best = w;
  }
  return best && { w: best };
}
function deptOf(text, learned = {}) {
  const own = learned[wordKey(text)];
  if (DEPT_NAMES.includes(own)) return own;
  const t = text.toLowerCase();
  if (/passiert|gehackte|geschälte|getrocknete tomate|aus der dose/.test(t)) return "Vorrat";
  if (/cr[eèé]me\s+fra/.test(t)) return "Kühlregal";
  if (/^tk\b|tiefkühl|gefroren/.test(t)) return "Tiefkühl";
  for (const word of t.match(/[\p{L}-]+/gu) || []) {
    const hit = findWord(word);
    if (hit) return WORDS.get(hit.w);
  }
  return OTHER;
}
