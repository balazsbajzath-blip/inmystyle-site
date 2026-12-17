/* In My Style — angol és francia változat (/en/, /fr/) a kész magyar oldalakból.
   A build végén fut: a dist/ magyar HTML-oldalait szövegegységenként lefordítja a data/i18n/<nyelv>.json szótárral,
   átírja a belső hivatkozásokat, beállítja a nyelvet, a hreflang-jelöléseket és a nyelvváltót.
   Szövegegység: egy olyan elem belseje, amelyben csak szöveg és soron belüli jelölés (a, strong, em, br …) van,
   így egy mondat a benne lévő kiemelésekkel együtt, egyben fordítódik.
   A termékek nevét, leírását és adatait a Google Táblázat automatikus fordítása is szállíthatja (p.i18n.en / p.i18n.fr);
   a szótárban lévő, kézzel ellenőrzött fordítás ezt felülírja.
   A le nem fordított egységek magyarul maradnak; a listájuk: I18N_REPORT=1 node scripts/build.mjs → data/i18n/missing.<nyelv>.json */

import fs from "node:fs";
import path from "node:path";
import { parse, parseFragment, serialize } from "parse5";

export const LANGS = ["en", "fr"];
const LOCALE = { hu: "hu_HU", en: "en_GB", fr: "fr_FR" };
const LABEL = { hu: "Magyar", en: "English", fr: "Français" };
const INLINE = new Set(["a", "strong", "b", "em", "i", "span", "small", "br", "sup", "sub", "mark", "abbr", "time", "u", "s", "q", "cite", "bdi", "wbr"]);
const SKIP = new Set(["script", "style", "svg", "code", "pre", "noscript", "template"]);
const TEXT_ATTRS = new Set(["alt", "title", "placeholder", "aria-label", "data-success", "data-error", "data-label", "data-tip"]);
const META_TRANSLATE = new Set(["description", "og:title", "og:description", "og:image:alt", "twitter:title", "twitter:description"]);
const LD_KEEP = new Set(["@context", "@type", "@id", "url", "item", "image", "logo", "telephone", "email", "sameAs", "priceCurrency", "price", "availability",
  "streetAddress", "addressLocality", "addressRegion", "postalCode", "addressCountry", "openingHours", "dayOfWeek", "opens", "closes", "latitude", "longitude",
  "inLanguage", "priceRange", "currenciesAccepted", "paymentAccepted", "areaServed", "hasMap", "sku", "brand", "itemCondition", "priceValidUntil", "position"]);

const norm = (s) => String(s).replace(/\s+/g, " ").trim();
const hasWords = (s) => /\p{L}{2,}/u.test(s);
/* Ezeket nem kell fordítani (márkanév, telefonszám, e-mail, ár, cím). */
const KEEP_RE = [/^In My Style$/, /^[\d\s.,:+()\/–—-]*(Ft)?$/, /^\S+@\S+$/, /^https?:\/\//, /^\+?\d[\d\s]+$/, /^(Instagram|Facebook|Messenger|WhatsApp|Lookbook|Dress Club|TikTok|YouTube)$/];
const keepAsIs = (s) => { const t = norm(s.replace(/<[^>]*>/g, " ")); return !hasWords(t) || KEEP_RE.some((r) => r.test(t)); };

/* ---------- ár- és mértékformátum ---------- */
function money(text, lang) {
  return text.replace(/(\d{1,3}(?:[  ]\d{3})+|\d+)[  ]?Ft\b/g, (_, n) => {
    const digits = n.replace(/\D/g, "");
    return lang === "en" ? "HUF " + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " HUF";
  });
}

/* ---------- szótár ---------- */
function loadDict(ROOT, lang, PRODUCTS) {
  const file = path.join(ROOT, "data/i18n", lang + ".json");
  const d = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const html = new Map(Object.entries(d.html || {}).map(([k, v]) => [norm(k), v]));
  /* A táblázat automatikus termékfordításai (csak ahol nincs kézi fordítás). */
  const auto = new Map();
  const add = (hu, tr) => { hu = norm(hu || ""); tr = norm(tr || ""); if (hu && tr && !html.has(hu)) auto.set(hu, tr); };
  /* A táblázat angol/francia oszlopa (név, leírás) a mérvadó: azt Szilvia is átírhatja, ezért felülírja a szótárat. */
  const own = (hu, tr) => { hu = norm(hu || ""); tr = norm(tr || ""); if (hu && tr) html.set(hu, tr); };
  for (const p of PRODUCTS || []) {
    const t = p.i18n && p.i18n[lang]; if (!t) continue;
    own(p.name, t.name); add(p.badge, t.badge);
    own(p.description, t.description);
    const hs = sentences(p.description || ""), ts = sentences(t.description || "");
    if (hs.length === ts.length) hs.forEach((h, i) => own(h, ts[i]));
    for (const [k, v] of Object.entries(p.specs || {})) { const tk = t.specs && Object.keys(t.specs)[Object.keys(p.specs).indexOf(k)]; if (tk) add(k, tk); if (t.specs && tk) add(v, t.specs[tk]); }
  }
  return { html, auto, js: d.js || {}, help: d.help || {}, patterns: (d.patterns || []).map(([re, to]) => [new RegExp(re), to]) };
}
const sentences = (s) => norm(s).split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÖŐÚÜŰ„"(])/).filter(Boolean);

function makeT(dict, lang, missing) {
  const one = (k) => dict.html.get(k) ?? dict.auto.get(k) ?? pattern(k);
  const pattern = (k) => { for (const [re, to] of dict.patterns) { const m = k.match(re); if (m) return to.replace(/\$T(\d)/g, (_, i) => one(norm(m[i])) ?? m[i]).replace(/\$(\d)/g, (_, i) => m[i] ?? ""); } return undefined; };
  return function T(raw, where) {
    const k = norm(raw);
    if (!k || !hasWords(k) || keepAsIs(k)) return null;
    let v = one(k);
    if (v === undefined) {
      const parts = sentences(k);
      if (parts.length > 1) { const tr = parts.map(one); if (tr.every((x) => x !== undefined)) v = tr.join(" "); }
    }
    if (v === undefined) { missing.set(k, where); return null; }
    return v;
  };
}

/* ---------- parse5 segédek ---------- */
const isText = (n) => n.nodeName === "#text";
const isEl = (n) => n.tagName !== undefined;
const attr = (n, name) => (n.attrs || []).find((a) => a.name === name);
const setAttr = (n, name, value) => { const a = attr(n, name); if (a) a.value = value; else n.attrs.push({ name, value }); };
const textOf = (n) => isText(n) ? n.value : (n.childNodes || []).map(textOf).join("");
function inlineOnly(n) {
  if (isText(n) || n.nodeName === "#comment") return true;
  return isEl(n) && INLINE.has(n.tagName) && (n.childNodes || []).every(inlineOnly);
}
const innerHtml = (n) => serialize(n);
function setInner(n, html) {
  const frag = parseFragment(html);
  n.childNodes = frag.childNodes; n.childNodes.forEach((c) => (c.parentNode = n));
}
function walk(n, fn) { fn(n); for (const c of n.childNodes || []) walk(c, fn); if (n.content) walk(n.content, fn); }

/* ---------- belső hivatkozások ---------- */
function makeUrl(SITE_URL, lang) {
  const isPage = (p) => p.startsWith("/") && !p.startsWith("//") && !/^\/(assets|css|js|en|fr|\.netlify)(\/|$)/.test(p) && !/\.(json|xml|txt|png|jpe?g|webp|svg|pdf|ico|woff2?)(\?|#|$)/i.test(p);
  return (u) => {
    if (!u) return u;
    if (u.startsWith(SITE_URL + "/")) { const p = u.slice(SITE_URL.length); return isPage(p) ? SITE_URL + "/" + lang + p : u; }
    return isPage(u) ? "/" + lang + u : u;
  };
}
const pageUrl = (rel) => "/" + rel.replace(/\\/g, "/").replace(/index\.html$/, "");

/* ---------- egy oldal ---------- */
function processPage(html, { lang, T, rel, SITE_URL, jsDict }) {
  const doc = parse(html);
  const url = makeUrl(SITE_URL, lang);
  const tr = lang !== "hu";
  const htmlEl = doc.childNodes.find((n) => n.tagName === "html");
  setAttr(htmlEl, "lang", lang);
  let head, body;
  for (const c of htmlEl.childNodes) { if (c.tagName === "head") head = c; if (c.tagName === "body") body = c; }

  if (tr) {
    /* szövegegységek */
    const visit = (n) => {
      if (!isEl(n) && n.nodeName !== "#document-fragment") return;
      if (isEl(n) && SKIP.has(n.tagName)) return;
      const kids = n.childNodes || [];
      const directText = kids.some((c) => isText(c) && hasWords(c.value)), elKids = kids.filter(isEl).length;
      if (isEl(n) && kids.length && kids.every(inlineOnly) && hasWords(textOf(n)) && (directText || elKids === 0)) {
        const v = T(innerHtml(n), rel); if (v != null) setInner(n, money(v, lang));
        else for (const c of kids) if (isEl(c)) translateAttrs(c, true);
        return;
      }
      for (const c of kids) {
        if (isText(c) && hasWords(c.value)) { const v = T(c.value, rel); if (v != null) { const lead = c.value.match(/^\s*/)[0], tail = c.value.match(/\s*$/)[0]; c.value = lead + money(v, lang) + tail; } }
        else visit(c);
      }
    };
    const translateAttrs = (n, deep) => {
      for (const a of n.attrs || []) {
        if (TEXT_ATTRS.has(a.name) || (a.name.startsWith("data-") && !["data-click-embed", "data-src", "data-name", "data-colors", "data-cat", "data-type"].includes(a.name) && /\s/.test(a.value) && hasWords(a.value) && !/[{<]/.test(a.value))) {
          const v = T(a.value, rel + " @" + a.name); if (v != null) a.value = money(v, lang);
        }
        if (a.name === "data-click-embed") {
          const frag = parseFragment(a.value); walk(frag, (x) => isEl(x) && translateAttrs(x)); a.value = serialize(frag);
        }
      }
      if (n.tagName === "meta") {
        const key = (attr(n, "name") || attr(n, "property") || {}).value;
        const c = attr(n, "content");
        if (c && META_TRANSLATE.has(key)) { const v = T(c.value, rel + " meta " + key); if (v != null) c.value = money(v, lang); }
        if (key === "og:locale") c.value = LOCALE[lang];
        if (key === "og:url" && c) c.value = url(c.value);
      }
      if (n.tagName === "input" && ["submit", "button"].includes((attr(n, "type") || {}).value) && attr(n, "value")) { const v = T(attr(n, "value").value, rel); if (v != null) attr(n, "value").value = v; }
      if (deep) for (const c of n.childNodes || []) if (isEl(c)) translateAttrs(c, true);
    };
    visit(head); visit(body);
    /* árak minden szövegben (a magukban álló árak is) */
    const priceWalk = (n) => { if (isEl(n) && SKIP.has(n.tagName)) return; if (isText(n)) { n.value = money(n.value, lang); if (lang === "fr") n.value = n.value.replace(/ ([?!;:»])/g, "\u202f$1").replace(/« /g, "«\u202f"); } for (const c of n.childNodes || []) priceWalk(c); };
    priceWalk(body);
    walk(doc, (n) => isEl(n) && translateAttrs(n));
    /* kollekció-kereső: a kártya lefordított szövege is kereshető legyen */
    walk(doc, (n) => { const a = isEl(n) && attr(n, "data-name"); if (a) a.value = (a.value + " " + textOf(n).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")).replace(/\s+/g, " ").trim(); });

    /* JSON-LD */
    walk(doc, (n) => {
      if (n.tagName !== "script" || (attr(n, "type") || {}).value !== "application/ld+json") return;
      const t = n.childNodes[0]; if (!t) return;
      let j; try { j = JSON.parse(t.value); } catch { return; }
      const fix = (o) => {
        if (Array.isArray(o)) return o.map(fix);
        if (o && typeof o === "object") { for (const k of Object.keys(o)) {
          if (typeof o[k] === "string") {
            if (["url", "item", "@id"].includes(k)) o[k] = url(o[k]);
            else if (k === "inLanguage") o[k] = lang === "en" ? "en-GB" : "fr-FR";
            else if (!LD_KEEP.has(k)) { const v = T(o[k], rel + " ld:" + k); if (v != null) o[k] = money(v.replace(/<[^>]+>/g, ""), lang); }
          } else o[k] = fix(o[k]);
        } }
        return o;
      };
      t.value = JSON.stringify(fix(j)).replace(/</g, "\\u003c");
    });

    /* hivatkozások */
    walk(doc, (n) => {
      if (!isEl(n)) return;
      for (const name of ["href", "action", "formaction"]) { const a = attr(n, name); if (a && !(n.tagName === "link" && /alternate/.test((attr(n, "rel") || {}).value || ""))) a.value = url(a.value); }
      const ds = attr(n, "data-src"); if (ds && /help-data\.json(\?|$)/.test(ds.value)) ds.value = ds.value.replace(/help-data\.json/, `help-data.${lang}.json`);
    });

    /* a JS-ben lévő feliratok szótára */
    const s = { nodeName: "script", tagName: "script", attrs: [], namespaceURI: head.namespaceURI, childNodes: [], parentNode: head };
    s.childNodes.push({ nodeName: "#text", value: `window.IMS_LANG=${JSON.stringify(lang)};window.IMS_T=${JSON.stringify(jsDict).replace(/</g, "\\u003c")};`, parentNode: s });
    head.childNodes.splice(head.childNodes.findIndex((c) => c.tagName === "script"), 0, s);
  }

  /* minden nyelven: hreflang, nyelvváltó, „nyelv” mező az űrlapokban */
  const p = pageUrl(rel);
  if (!/404\.html$/.test(rel)) {
    const alts = [["hu", SITE_URL + p], ["en", SITE_URL + "/en" + p], ["fr", SITE_URL + "/fr" + p], ["x-default", SITE_URL + p]];
    const canon = head.childNodes.findIndex((c) => c.tagName === "link" && (attr(c, "rel") || {}).value === "canonical");
    const links = alts.map(([hl, href]) => ({ nodeName: "link", tagName: "link", namespaceURI: head.namespaceURI, childNodes: [], parentNode: head, attrs: [{ name: "rel", value: "alternate" }, { name: "hreflang", value: hl }, { name: "href", value: href }] }));
    head.childNodes.splice(canon + 1, 0, ...links);
  }
  const FLAG = {
    hu: '<rect width="20" height="6.7" fill="#CE2939"/><rect y="6.6" width="20" height="6.8" fill="#fff"/><rect y="13.3" width="20" height="6.7" fill="#477050"/>',
    en: '<rect width="20" height="20" fill="#012169"/><path d="M0 0L20 20M20 0L0 20" stroke="#fff" stroke-width="4"/><path d="M0 0L20 20M20 0L0 20" stroke="#C8102E" stroke-width="1.6"/><path d="M10 0V20M0 10H20" stroke="#fff" stroke-width="6"/><path d="M10 0V20M0 10H20" stroke="#C8102E" stroke-width="3.4"/>',
    fr: '<rect width="6.7" height="20" fill="#002654"/><rect x="6.6" width="6.8" height="20" fill="#fff"/><rect x="13.3" width="6.7" height="20" fill="#ED2939"/>',
  };
  const flag = (l) => `<svg class="flag" viewBox="0 0 20 20" aria-hidden="true" focusable="false">${FLAG[l]}</svg>`;
  const switchHtml = (cls) => `<nav class="${cls}" aria-label="${{ hu: "Nyelv", en: "Language", fr: "Langue" }[lang]}">` +
    ["hu", "en", "fr"].map((l) => `<a href="${l === "hu" ? p : "/" + l + p}" hreflang="${l}" lang="${l}"${l === lang ? ' aria-current="true"' : ""} title="${LABEL[l]}">${flag(l)}<span>${l.toUpperCase()}</span></a>`).join("") + `</nav>`;
  walk(doc, (n) => {
    if (!isEl(n)) return;
    const cls = (attr(n, "class") || {}).value || "";
    if (/(^|\s)topbar(\s|$)/.test(cls)) { const box = (n.childNodes || []).find((c) => isEl(c) && /(^|\s)container(\s|$)/.test((attr(c, "class") || {}).value || "")); if (box) { const f = parseFragment(switchHtml("lang-switch lang-switch-top")); f.childNodes.forEach((c) => (c.parentNode = box)); box.childNodes.push(...f.childNodes); } }
    if (/(^|\s)drawer-foot(\s|$)/.test(cls)) { const f = parseFragment(switchHtml("lang-switch lang-switch-drawer")); f.childNodes.forEach((c) => (c.parentNode = n)); n.childNodes.unshift(...f.childNodes); }
    if (n.tagName === "form" && attr(n, "data-netlify")) {
      const f = parseFragment(`<input type="hidden" name="nyelv" value="${{ hu: "magyar", en: "angol", fr: "francia" }[lang]}">`);
      f.childNodes.forEach((c) => (c.parentNode = n)); n.childNodes.unshift(...f.childNodes);
    }
  });
  return serialize(doc);
}

/* ---------- súgó (chat) adatai ---------- */
function translateHelp(data, lang, T, dict, url) {
  const d = JSON.parse(JSON.stringify(data));
  const tt = (s, w) => (s ? (T(s, w) ?? s) : s);
  for (const f of d.faq || []) {
    f.q = tt(f.q, "help q"); f.a = money(tt(f.a, "help a"), lang);
    if (dict.help[f.id]) f.k = [...new Set([...(f.k || []), ...dict.help[f.id]])];
    if (Array.isArray(f.cta)) f.cta = [tt(f.cta[0], "help cta"), url(f.cta[1])];
  }
  for (const list of [d.cats, d.prods, d.pages]) for (const x of list || []) {
    for (const k of ["n", "cn", "d"]) if (typeof x[k] === "string") x[k] = tt(x[k], "help " + k);
    if (typeof x.p === "string") x.p = money(x.p, lang);
    if (typeof x.u === "string") x.u = url(x.u);
    /* kulcsszavak: a lefordított név szavai is (ékezet nélkül, kisbetűvel), a magyarok mellett */
    if (Array.isArray(x.k) && typeof x.n === "string") x.k = [...new Set([...x.k, ...x.n.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 1)])];
  }
  return d;
}

/* ---------- belépési pont ---------- */
export function translateSite({ DIST, ROOT, PRODUCTS, SITE_URL }) {
  const files = [];
  const scan = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name), rel = path.relative(DIST, f);
    if (e.isDirectory()) { if (!/^(en|fr|assets|css|js)$/.test(rel)) scan(f); } else if (e.name.endsWith(".html")) files.push(rel);
  } };
  scan(DIST);
  const huPages = files.map((rel) => [rel, fs.readFileSync(path.join(DIST, rel), "utf8")]);
  const report = {};
  for (const lang of LANGS) {
    const dict = loadDict(ROOT, lang, PRODUCTS), missing = new Map(), T = makeT(dict, lang, missing);
    for (const [rel, html] of huPages) {
      const out = path.join(DIST, lang, rel);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, processPage(html, { lang, T, rel, SITE_URL, jsDict: dict.js }));
    }
    const helpFile = path.join(DIST, "js/help-data.json");
    if (fs.existsSync(helpFile)) fs.writeFileSync(path.join(DIST, `js/help-data.${lang}.json`), JSON.stringify(translateHelp(JSON.parse(fs.readFileSync(helpFile, "utf8")), lang, T, dict, makeUrl(SITE_URL, lang))));
    report[lang] = missing;
    if (process.env.I18N_REPORT) fs.writeFileSync(path.join(ROOT, `data/i18n/missing.${lang}.json`), JSON.stringify(Object.fromEntries([...missing].map(([k, w]) => [k, w])), null, 1));
  }
  for (const [rel, html] of huPages) fs.writeFileSync(path.join(DIST, rel), processPage(html, { lang: "hu", T: () => null, rel, SITE_URL, jsDict: {} }));

  /* sitemap, 404 */
  const sm = path.join(DIST, "sitemap.xml");
  if (fs.existsSync(sm)) {
    const x = fs.readFileSync(sm, "utf8");
    const extra = [...x.matchAll(/<url><loc>([^<]+)<\/loc>(<lastmod>[^<]+<\/lastmod>)?<\/url>/g)].flatMap((m) => LANGS.map((l) => `  <url><loc>${m[1].replace(SITE_URL, SITE_URL + "/" + l)}</loc>${m[2] || ""}</url>`));
    fs.writeFileSync(sm, x.replace("</urlset>", extra.join("\n") + "\n</urlset>"));
  }
  const rd = path.join(DIST, "_redirects");
  fs.appendFileSync(rd, LANGS.map((l) => `/${l}/* /${l}/404.html 404`).join("\n") + "\n");
  for (const l of LANGS) console.log(`Fordítás (${l}): ${huPages.length} oldal, ${report[l].size} lefordítatlan szövegegység`);
}
