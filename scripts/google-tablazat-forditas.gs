/* In My Style – angol és francia termékszövegek a weboldal /en/ és /fr/ változatához.
   A Termékek lap Q–T oszlopa: Név (angol), Leírás (angol), Név (francia), Leírás (francia).
   • Az üres cellákat a Google Fordító magától kitölti (a weboldal frissítésekor és a „Weboldal” menüből is).
   • Bármelyik cella szabadon átírható: a kézzel javított szöveg megmarad, a fordító nem írja felül.
   • Ha a magyar nevet vagy leírást módosítod, töröld ki a hozzá tartozó angol/francia cellát: legközelebb újrafordítódik.
   • A címkét (pl. „Készleten”) és a részleteket (anyag, szín, méret) a weboldal automatikusan fordítja, ezekhez nincs oszlop.
   A google-tablazat-menu.gs függvényeit használja (productSheet, COL, PROPS). */
var I18N_COL = { en: { name: 17, desc: 18 }, fr: { name: 19, desc: 20 } };
var I18N_HEAD = ["Név (angol)", "Leírás (angol)", "Név (francia)", "Leírás (francia)"];
var SPEC_KEYS = { en: { "Anyag": "Fabric", "Fazon": "Cut", "Szín": "Colour", "Méret": "Size" }, fr: { "Anyag": "Tissu", "Fazon": "Coupe", "Szín": "Couleur", "Méret": "Taille" } };

function ensureI18nHeader(sh) {
  if (sh.getMaxColumns() < 20) sh.insertColumnsAfter(sh.getMaxColumns(), 20 - sh.getMaxColumns());
  var r = sh.getRange(1, 17, 1, 4);
  if (r.getValues()[0].join("|") !== I18N_HEAD.join("|")) {
    r.setValues([I18N_HEAD]).setFontWeight("bold").setBackground("#eef3f3");
    sh.getRange(1, 17).setNote("Az angol és francia oszlopokat a Google Fordító magától kitölti. Szabadon átírhatod; ha a magyar szöveget módosítod, töröld ki ezt a cellát, és újrafordítódik.");
  }
}

/* Gépi fordítás gyorsítótárral (ugyanazt a szöveget nem fordítja le újra). */
function trText(text, lang) {
  text = String(text || "").trim(); if (!text) return "";
  var key = "tr_" + lang + "_" + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text, Utilities.Charset.UTF_8));
  var cache = CacheService.getScriptCache(), hit = cache.get(key) || PROPS.getProperty(key);
  if (hit) return hit;
  try { var t = LanguageApp.translate(text, "hu", lang); try { PROPS.setProperty(key, t); } catch (e) {} cache.put(key, t, 21600); return t; } catch (e) { return ""; }
}

/* Az üres angol/francia cellák kitöltése. */
function fillTranslations() {
  var sh = productSheet(); ensureI18nHeader(sh);
  var last = sh.getLastRow(); if (last < 2) return 0;
  var base = sh.getRange(2, 1, last - 1, 16).getValues(), tr = sh.getRange(2, 17, last - 1, 4).getValues(), n = 0;
  base.forEach(function (v, i) {
    var name = String(v[COL.name - 1]).trim(), desc = String(v[COL.desc - 1]).trim(); if (!name) return;
    var src = [name, desc, name, desc], lang = ["en", "en", "fr", "fr"];
    for (var k = 0; k < 4; k++) if (!String(tr[i][k]).trim() && src[k]) { var t = trText(src[k], lang[k]); if (t) { tr[i][k] = t; n++; } }
  });
  if (n) sh.getRange(2, 17, last - 1, 4).setValues(tr);
  return n;
}
function fillTranslationsUi() {
  var n = fillTranslations();
  SpreadsheetApp.getUi().alert(n ? "Kész: " + n + " cella kapott angol vagy francia fordítást." : "Minden terméknek van már angol és francia szövege.");
}

/* A weboldalnak átadott fordítások egy termékhez. */
function productI18n(v, p) {
  var out = {};
  ["en", "fr"].forEach(function (lang) {
    var o = { name: String(v[I18N_COL[lang].name - 1] || "").trim(), description: String(v[I18N_COL[lang].desc - 1] || "").trim() };
    if (p.badge) o.badge = trText(p.badge, lang);
    if (p.specs) { o.specs = {}; Object.keys(p.specs).forEach(function (k) { o.specs[SPEC_KEYS[lang][k] || k] = trText(p.specs[k], lang); }); }
    out[lang] = o;
  });
  return out;
}

/* EGYSZER futtatandó: a már feltöltött termékek ellenőrzött (kézi) fordításának beírása a Q–T oszlopba. */
function prefillTranslationsOnce() {
  var M = {
"Woman in Work - Sötétkék egyenes ruha": [
"Woman in Work – navy shift dress",
"Clean-lined, short-sleeved, knee-length shift dress. Elegant on its own, and with a blazer it holds its own at business occasions too.",
"Woman in Work – robe droite bleu marine",
"Robe droite épurée, à manches courtes, longueur genou. Élégante seule, elle convient aussi aux rendez-vous professionnels avec un blazer."
],
"Woman in Work „kis fekete”": [
"Woman in Work “little black dress”",
"WiW “little black dress”. If you have any questions, call or message us.",
"Woman in Work « petite robe noire »",
"WiW « petite robe noire ». Pour toute question, appelez-nous ou écrivez-nous."
],
"Wine szatén": [
"Wine satin",
"Can be ordered made to measure – colour and fabric by arrangement",
"Satin lie-de-vin",
"Disponible sur mesure – couleur et tissu à convenir"
],
"\"ANISTON\" Sötétkék kétsoros blézer": [
"“ANISTON” navy double-breasted blazer",
"Classic navy double-breasted blazer with silver-coloured buttons and a white pocket square: one of the most versatile pieces in any wardrobe.",
"Blazer croisé bleu marine « ANISTON »",
"Blazer croisé classique bleu marine, boutons argentés et pochette blanche : l’une des pièces les plus polyvalentes de la garde-robe."
],
"Basic blézer szatén betéttel, navy": [
"Basic blazer with satin inset, navy",
"Basic blazer with satin inset, navy. If you have any questions, call or message us.",
"Blazer Basic à empiècement satiné, marine",
"Blazer Basic à empiècement satiné, marine. Pour toute question, appelez-nous ou écrivez-nous."
],
"Basic blézer szatén betéttel, lazac": [
"Basic blazer with satin inset, salmon",
"Basic blazer with satin inset, salmon. Now 30% off.",
"Blazer Basic à empiècement satiné, saumon",
"Blazer Basic à empiècement satiné, saumon. Actuellement à −30 %."
],
"Szmoking blézer": [
"Tuxedo blazer",
"Tuxedo blazer. Made to order, to your measurements.",
"Blazer smoking",
"Blazer smoking. Réalisé sur commande, à vos mesures."
],
"L'artz blézer": [
"L’artz blazer",
"L’artz blazer.",
"Blazer L’artz",
"Blazer L’artz."
],
"Basic csíkos blézer": [
"Basic striped blazer",
"Unlined blazer, navy–beige–gold stripes",
"Blazer rayé Basic",
"Blazer non doublé, rayures marine–beige–or"
],
"Fodros puplin ing, fehér": [
"Ruffled poplin shirt, white",
"Fitted white shirt with delicate ruffle trim, in stretch cotton poplin. In stock in size S; we can also make it to measure.",
"Chemise en popeline à volants, blanche",
"Chemise blanche cintrée ornée de fins volants, en popeline de coton stretch. En stock en taille S ; nous la réalisons aussi sur mesure."
],
"Fodros puplin ing, világoskék csíkos": [
"Ruffled poplin shirt, light blue stripes",
"Light blue striped shirt with a ruffled collar and white cuffs. Can also be ordered made to measure.",
"Chemise en popeline à volants, rayures bleu clair",
"Chemise à rayures bleu clair, col à volants et poignets blancs. Également disponible sur mesure."
],
"Kis zsabós csíkos ing": [
"Striped shirt with small jabot",
"Royal blue and white striped shirt with a white jabot and contrasting white cuffs. Can also be ordered made to measure.",
"Chemise rayée à petit jabot",
"Chemise à rayures bleu roi et blanc, jabot blanc et poignets blancs contrastés. Également disponible sur mesure."
],
"Nagy zsabós ing": [
"Shirt with large jabot",
"Navy shirt with a striking, large jabot: an elegant piece for the office and special occasions. Can also be ordered made to measure.",
"Chemise à grand jabot",
"Chemise marine à grand jabot spectaculaire : une pièce élégante pour le bureau et les grandes occasions. Également disponible sur mesure."
],
"Szaténselyem ing, pink": [
"Satin silk shirt, pink",
"Glossy pink satin silk shirt with a chest pocket. Now 30% off.",
"Chemise en satin de soie, rose vif",
"Chemise en satin de soie rose vif brillant, avec poche poitrine. Actuellement à −30 %."
],
"Emily ing": [
"Emily shirt",
"White, fitted Emily shirt in stretch cotton poplin with a stand collar. Can also be ordered made to measure.",
"Chemise Emily",
"Chemise Emily blanche et cintrée, en popeline de coton stretch, à col montant. Également disponible sur mesure."
],
"Klasszikus szűkített ing": [
"Classic fitted shirt",
"Classic fitted shirt in black and orange. Now 30% off.",
"Chemise classique cintrée",
"Chemise classique cintrée, en noir et en orange. Actuellement à −30 %."
],
"Klasszikus ing hasított ujjal": [
"Classic shirt with slit sleeves",
"Classic white shirt with slit sleeves: the open cuff is the delicate detail that makes it special. Can also be ordered made to measure.",
"Chemise classique à manches fendues",
"Chemise blanche classique à manches fendues : le poignet ouvert, détail raffiné, la rend unique. Également disponible sur mesure."
],
"Klasszikus szűkített rózsaszín csíkos ing": [
"Classic fitted pink striped shirt",
"Feminine pink striped shirt — currently sold out, but we can make a similar piece to measure.",
"Chemise classique cintrée à rayures roses",
"Chemise féminine à rayures roses — actuellement épuisée, mais nous pouvons réaliser une pièce similaire sur mesure."
],
"Szatén ing - jégkék, pezsgő": [
"Satin shirt – ice blue, champagne",
"Satin silk shirt in several colours",
"Chemise en satin – bleu glacier, champagne",
"Chemise en satin de soie, plusieurs coloris"
],
"Puplin ing - fehér fekete gombokkal": [
"Poplin shirt – white with black buttons",
"Fitted shirt in stretch cotton poplin, in colours of your choice",
"Chemise en popeline – blanche à boutons noirs",
"Chemise cintrée en popeline de coton stretch, dans les couleurs de votre choix"
],
"WESTERN Boss szövet ingruha": [
"WESTERN Boss fabric shirt dress",
"Shirt dress in stretch Boss fabric with contrast piping and a tie belt. In stock in beige; can be ordered in grey, blue, black and fungo.",
"Robe chemise WESTERN en tissu Boss",
"Robe chemise en tissu Boss stretch, passepoils contrastés et ceinture à nouer. En stock en beige ; disponible sur commande en gris, bleu, noir et fungo."
],
"KEVIN ingruha - kék csíkos betéttel": [
"KEVIN shirt dress – with blue striped inset",
"Navy shirt dress with a striped inset and tie belt. In two versions: with a blue striped or a red striped inset. Now 30% off.",
"Robe chemise KEVIN – empiècement à rayures bleues",
"Robe chemise marine à empiècement rayé et ceinture à nouer. Deux versions : empiècement à rayures bleues ou rouges. Actuellement à −30 %."
],
"KEVIN ingruha - piros csíkos": [
"KEVIN shirt dress – red stripes",
"Cotton poplin shirt dress",
"Robe chemise KEVIN – rayures rouges",
"Robe chemise en popeline de coton"
],
"Zsebes kabátka - barna": [
"Pocket jacket – brown",
"Short jacket with an asymmetric collar and a large pocket, in brown and beige, one size. Now 10% off.",
"Veste à poches – marron",
"Veste courte à col asymétrique et grande poche, en marron et beige, taille unique. Actuellement à −10 %."
],
"Boss sportos szövet kabátka": [
"Boss sporty fabric jacket",
"Boss jacket. If you have any questions, call or message us.",
"Veste sport en tissu Boss",
"Veste Boss. Pour toute question, appelez-nous ou écrivez-nous."
],
"Flitteres ing - barna": [
"Sequinned shirt – brown",
"Sparkling, rhinestone-embellished satin silk shirt in black and brown. Limited piece, only in a few sizes.",
"Chemise à sequins – marron",
"Chemise scintillante en satin de soie ornée de strass, en noir et en marron. Pièce limitée, en quelques tailles seulement."
],
"Szoknya - mohair": [
"Skirt – mohair",
"Knitted skirt",
"Jupe – mohair",
"Jupe en maille"
],
"Fehér hosszú kétsoros mellény": [
"Long white double-breasted waistcoat",
"Sleeveless, long, double-breasted waistcoat with peaked lapels and gold-coloured buttons. Wear it with trousers as a coat, or on its own as a dress.",
"Long gilet croisé blanc",
"Gilet long, sans manches et croisé, à revers pointus et boutons dorés. Se porte comme un manteau sur un pantalon ou seul, comme une robe."
],
"Szmoking mellény": [
"Tuxedo waistcoat",
"Tuxedo waistcoat. Made to order, to your measurements.",
"Gilet smoking",
"Gilet smoking. Réalisé sur commande, à vos mesures."
],
"Hosszított mellény": [
"Longline waistcoat",
"Modern, elegant jumpsuit for festive occasions, tailored to your figure.",
"Gilet long",
"Combinaison moderne et élégante pour les occasions festives, ajustée à votre silhouette."
],
"L'artz nadrág": [
"L’artz trousers",
"L’artz trousers. If you have any questions, call or message us.",
"Pantalon L’artz",
"Pantalon L’artz. Pour toute question, appelez-nous ou écrivez-nous."
],
"Chino nadrág": [
"Chino trousers",
"Chino trousers. If you have any questions, call or message us.",
"Pantalon chino",
"Pantalon chino. Pour toute question, appelez-nous ou écrivez-nous."
],
"Chino nadrág, fungo": [
"Chino trousers, fungo",
"Chino trousers, fungo. If you have any questions, call or message us.",
"Pantalon chino, fungo",
"Pantalon chino, fungo. Pour toute question, appelez-nous ou écrivez-nous."
],
"\"Kupro\" nadrág": [
"“Cupro” trousers",
"Our widest-leg trousers, suitable even as occasion wear; the flowing fabric moves elegantly",
"Pantalon « Cupro »",
"Notre pantalon le plus large, même pour les grandes occasions ; son tissu fluide accompagne élégamment chaque mouvement"
],
"„Chanel” ruha, fekete-fehér": [
"“Chanel” dress, black and white",
"“Chanel” dress, black and white",
"Robe « Chanel », noir et blanc",
"Robe « Chanel », noir et blanc"
],
"„Chanel” ruha, fehér": [
"“Chanel” dress, white",
"“Chanel” dress, white",
"Robe « Chanel », blanche",
"Robe « Chanel », blanche"
],
"BASIC zakó szatén betéttel": [
"BASIC jacket with satin inset",
"Fitted cotton punto blazer with a pocket-square holder and white satin trim. Can be ordered in several colours.",
"Veste BASIC à empiècement satiné",
"Blazer cintré en coton punto, avec porte-pochette et garniture en satin blanc. Disponible sur commande en plusieurs couleurs."
],
"In My Style utazó táska": [
"In My Style travel bag",
"Durable, own-brand quilted bag for everyday use. Cabin bag size: 40×30×20 cm",
"Sac de voyage In My Style",
"Sac matelassé résistant de notre marque, pour tous les jours. Format bagage cabine : 40 × 30 × 20 cm"
],
"Sálak": [
"Scarves",
"Winter scarves with a silver/gold shimmer. Hats also available",
"Écharpes",
"Écharpes d’hiver aux reflets argentés ou dorés. Bonnets également disponibles"
],
"Navy pöttyös maxi szoknya": [
"Navy polka-dot maxi skirt",
"Navy and white polka-dot maxi skirt with a tie belt, in Barbi fabric. Can also be ordered made to measure.",
"Jupe longue marine à pois",
"Jupe longue à pois marine et blancs, ceinture à nouer, en tissu Barbi. Également disponible sur mesure."
],
"Woman in Work szoknya": [
"Woman in Work skirt",
"Woman in Work skirt. If you have any questions, call or message us.",
"Jupe Woman in Work",
"Jupe Woman in Work. Pour toute question, appelez-nous ou écrivez-nous."
],
"„Chanel” szoknya": [
"“Chanel” skirt",
"“Chanel” skirt",
"Jupe « Chanel »",
"Jupe « Chanel »"
],
"Woman in Work - átlapolós szoknya": [
"Woman in Work – wrap skirt",
"Lined navy wrap skirt",
"Woman in Work – jupe portefeuille",
"Jupe portefeuille marine doublée"
],
"Városi kistáskák": [
"City handbags",
"Clean-lined handbag for festive and everyday occasions.",
"Petits sacs de ville",
"Sac à main épuré pour les occasions festives et le quotidien."
],
"Szatén ünnepi ingruha": [
"Festive satin shirt dress",
"Sky blue georgette satin shirt dress with puff sleeves, jewel buttons and a tie belt: one of the pieces in our festive collection.",
"Robe chemise de fête en satin",
"Robe chemise en satin georgette bleu ciel, manches bouffantes, boutons bijoux et ceinture à nouer : l’une des pièces de notre collection de fêtes."
],
"Ruha harang ujjal": [
"Dress with bell sleeves",
"Navy, figure-hugging dress with bell sleeves, in Barbi fabric. Can also be ordered in other colours.",
"Robe à manches cloche",
"Robe marine près du corps à manches cloche, en tissu Barbi. Disponible sur commande dans d’autres couleurs."
],
"Szatén nadrág kosztüm övvel": [
"Satin trouser suit with belt",
"Deep blue blazer dress with a belt: elegant yet comfortable to wear all day.",
"Tailleur-pantalon en satin avec ceinture",
"Robe blazer bleu profond à ceinture : élégante et confortable toute la journée."
],
"Ruha csipkével": [
"Dress with lace",
"Dress with lace. If you have any questions, call or message us.",
"Robe avec dentelle",
"Robe avec dentelle. Pour toute question, appelez-nous ou écrivez-nous."
],
"Ruha marabu tollal": [
"Dress with marabou feathers",
"Dress with marabou feathers. If you have any questions, call or message us.",
"Robe à plumes de marabout",
"Robe à plumes de marabout. Pour toute question, appelez-nous ou écrivez-nous."
],
"Bőr szoknya": [
"Leather skirt",
"Vegan leather skirt: size M, plus one more can be made to measure. Thanks to its elasticated waist it fits sizes S to L.",
"Jupe en cuir",
"Jupe en cuir vegan : taille M, et une pièce supplémentaire réalisable sur mesure. Grâce à sa taille élastiquée, elle convient du S au L."
],
"Szatén blúz arany gombokkal": [
"Satin blouse with gold buttons",
"Lustrous satin blouse",
"Blouse en satin à boutons dorés",
"Blouse en satin brillant"
],
"Kötött pulcsi-kardigán": [
"Knitted jumper-cardigan",
"Knitted cardigan, jumper",
"Pull-cardigan en maille",
"Cardigan, pull en maille"
],
"Champagne": [
"Champagne",
"Champagne silk satin dress",
"Champagne",
"Robe en satin de soie champagne"
],
"XMAS Lounge - együttes 2 színben": [
"XMAS Lounge – set in 2 colours",
"A plush set for comfortable and elegant days at home!",
"XMAS Lounge – ensemble en 2 coloris",
"Un ensemble en velours doux pour être à l’aise et élégante à la maison !"
],
"Kötött-szatén hosszú ruha": [
"Knit and satin long dress",
"Ribbed knit top with an asymmetric neckline; skirt with satin underlining",
"Robe longue maille et satin",
"Haut en maille côtelée à encolure asymétrique, jupe doublée de satin"
],
"Navy-bézs len ingruha + nadrág": [
"Navy–beige linen shirt dress + trousers",
"Two-piece linen–viscose set: shirt dress + palazzo trousers",
"Robe chemise en lin marine–beige + pantalon",
"Ensemble deux pièces en lin et viscose : robe chemise + pantalon palazzo"
],
"Barna muszlin ruha": [
"Brown muslin dress",
"Short-collared muslin dress with gold buttons",
"Robe en mousseline marron",
"Robe en mousseline à petit col, boutons dorés"
],
"Leveles ingruha": [
"Leaf-print shirt dress",
"Comfortable shirt dress with a lovely drape",
"Robe chemise à motif feuilles",
"Robe chemise confortable au joli tombé"
],
"Overál": [
"Jumpsuit",
"Light jumpsuit with lurex insets and a front zip",
"Combinaison",
"Combinaison légère à empiècements lurex, zippée devant"
]
};
  var sh = productSheet(); ensureI18nHeader(sh);
  var last = sh.getLastRow(); if (last < 2) return;
  var names = sh.getRange(2, COL.name, last - 1, 1).getValues(), tr = sh.getRange(2, 17, last - 1, 4).getValues(), n = 0;
  names.forEach(function (r, i) { var m = M[String(r[0]).replace(/\s+/g, " ").trim()]; if (!m) return; for (var k = 0; k < 4; k++) if (!String(tr[i][k]).trim() && m[k]) { tr[i][k] = m[k]; n++; } });
  sh.getRange(2, 17, last - 1, 4).setValues(tr);
  Logger.log(n + " cella kitöltve");
}
