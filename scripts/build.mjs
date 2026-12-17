/* In My Style — statikus oldalgenerátor (függőség nélkül).
   Futtatás: node scripts/build.mjs  →  kimenet: dist/
   Tartalom: data/termekek.json (termékek, a Google Táblázatból), js/products-data.js (kategóriák), src/content/ (szövegek). */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const require = createRequire(import.meta.url);
const { CATEGORIES } = require(path.join(ROOT, "js/products-data.js"));
let RAW_PRODUCTS = JSON.parse(fs.readFileSync(path.join(ROOT, "data/termekek.json"), "utf8"));
/* Ha be van állítva a táblázat adatcíme (SHEET_API), a termékeket és az új fotókat onnan töltjük le.
   Hiba esetén a tárolóban lévő data/termekek.json marad érvényben, így az oldal akkor is felépül. */
const SHEET_API = process.env.SHEET_API || "";
async function fetchJson(u) { const r = await fetch(u, { redirect: "follow" }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }
if (SHEET_API) {
  try {
    const d = await fetchJson(SHEET_API + "?mode=products");
    if (!d.ok || !Array.isArray(d.products) || !d.products.length) throw new Error("üres válasz");
    for (const p of d.products) {
      const names = [];
      for (const ph of p.photos || []) {
        if (!ph.startsWith("drive:")) { names.push(ph); continue; }
        const id = ph.slice(6).replace(/[^A-Za-z0-9_-]/g, ""), file = `drive-${id}.jpg`, dst = path.join(ROOT, "assets/photos", file);
        if (!fs.existsSync(dst)) {
          try { const f = await fetchJson(`${SHEET_API}?mode=photo&id=${encodeURIComponent(id)}`); if (f.ok) fs.writeFileSync(dst, Buffer.from(f.b64, "base64")); else throw new Error(f.error); }
          catch (e) { console.warn(`Figyelmeztetés: a(z) ${id} fotó nem tölthető le (${e.message}) – ${p.name}`); continue; }
        }
        names.push(file);
      }
      p.photos = names;
    }
    /* Webcímek javítása: az „Új termék” gombbal felvett, majd átnevezett termékek „uj-termek” címe a nevükből készül újra,
       az ismétlődő címek pedig sorszámot kapnak — így egy elírás sosem állítja le az oldal frissítését. */
    const slugify = (t) => String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    const used = new Set();
    for (const p of d.products) {
      let sl = String(p.slug || "").trim();
      if (!sl || (/^uj-termek(-\d+)?$/.test(sl) && slugify(p.name) !== "uj-termek")) sl = slugify(p.name) || "termek";
      let u = sl, n = 2; while (used.has(u)) u = `${sl}-${n++}`;
      if (u !== p.slug) console.warn(`Figyelmeztetés: „${p.name}” webcíme: /termek/${u}/ (a táblázatban: „${p.slug || "üres"}”)`);
      p.slug = u; used.add(u);
    }
    RAW_PRODUCTS = d.products;
    console.log(`Termékek a táblázatból: ${RAW_PRODUCTS.length} db`);
  } catch (e) { console.warn("Figyelmeztetés: a táblázat nem érhető el (" + e.message + "), a tárolóban lévő termékadatokkal építek."); }
}

/* Vendégfotók: a táblázat „Vendégfotók” lapja, ha elérhető; különben a data/vendegfotok.json. */
let RAW_GUESTS = fs.existsSync(path.join(ROOT, "data/vendegfotok.json")) ? JSON.parse(fs.readFileSync(path.join(ROOT, "data/vendegfotok.json"), "utf8")) : [];
if (SHEET_API) {
  try {
    const d = await fetchJson(SHEET_API + "?mode=guests");
    if (!d.ok || !Array.isArray(d.guests)) throw new Error("hibás válasz");
    const out = [];
    for (const g of d.guests) {
      let ph = String(g.photo || "").trim();
      if (ph.startsWith("drive:")) {
        const id = ph.slice(6).replace(/[^A-Za-z0-9_-]/g, ""), file = `drive-${id}.jpg`, dst = path.join(ROOT, "assets/photos", file);
        if (!fs.existsSync(dst)) {
          try { const f = await fetchJson(`${SHEET_API}?mode=photo&id=${encodeURIComponent(id)}`); if (f.ok) fs.writeFileSync(dst, Buffer.from(f.b64, "base64")); else throw new Error(f.error); }
          catch (e) { console.warn(`Figyelmeztetés: a(z) ${id} vendégfotó nem tölthető le (${e.message})`); continue; }
        }
        ph = file;
      }
      if (ph) out.push({ photo: ph, caption: String(g.caption || "").trim() });
    }
    if (out.length) RAW_GUESTS = out;
    console.log(`Vendégfotók a táblázatból: ${out.length} db`);
  } catch (e) { console.warn("Figyelmeztetés: a vendégfotók nem érhetők el a táblázatból (" + e.message + ")."); }
}

/* Oldalképek: a weboldal nem termékhez tartozó képei (nyitókép, szolgáltatások, kategóriák, galéria, lookbook …)
   „helyekre” (slot) vannak bontva. A táblázat „Oldalképek” lapján bármelyik hely képe lecserélhető; üres cella = eredeti kép. */
let RAW_SWAP = {};
if (SHEET_API) {
  try {
    const d = await fetchJson(SHEET_API + "?mode=siteimages");
    if (!d.ok || !Array.isArray(d.images)) throw new Error("hibás válasz");
    for (const im of d.images) {
      let ph = String(im.photo || "").trim(), key = String(im.key || "").trim();
      if (!ph || !key) continue;
      if (ph.startsWith("drive:")) {
        const id = ph.slice(6).replace(/[^A-Za-z0-9_-]/g, ""), file = `drive-${id}.jpg`, dst = path.join(ROOT, "assets/photos", file);
        if (!fs.existsSync(dst)) {
          try { const f = await fetchJson(`${SHEET_API}?mode=photo&id=${encodeURIComponent(id)}`); if (f.ok) fs.writeFileSync(dst, Buffer.from(f.b64, "base64")); else throw new Error(f.error); }
          catch (e) { console.warn(`Figyelmeztetés: a(z) ${id} oldalkép nem tölthető le (${e.message})`); continue; }
        }
        ph = file;
      }
      RAW_SWAP[key] = ph;
    }
    console.log(`Lecserélt oldalképek a táblázatból: ${Object.keys(RAW_SWAP).length} db`);
  } catch (e) { console.warn("Figyelmeztetés: az oldalképek nem érhetők el a táblázatból (" + e.message + ")."); }
}

/* Fotók előkészítése: a táblázatból feltöltött új képekből webp és átméretezett JPEG készül.
   A hiányzó fotójú termékek kimaradnak (figyelmeztetéssel), így egy elírás nem állítja le az oldalt. */
const PHOTO_DIR = path.join(ROOT, "assets/photos");
let sharp = null;
try { sharp = require("sharp"); } catch (e) { console.warn("Figyelmeztetés: a sharp nem érhető el, a képeket nem optimalizálom."); }
/* Kisebb változatok (480 és 900 px szélesség), hogy a böngésző mindig a megjelenítéshez illő méretet töltse le. */
const VARIANTS = [480, 900];
const variantName = (webp, w) => webp.replace(/\.webp$/i, `-w${w}.webp`);
async function makeVariants(webp) {
  const full = path.join(PHOTO_DIR, webp);
  if (!sharp || !fs.existsSync(full)) return;
  let meta; try { meta = await sharp(full).metadata(); } catch (e) { return; }
  for (const w of VARIANTS) {
    const out = path.join(PHOTO_DIR, variantName(webp, w));
    if (meta.width > w * 1.15 && !fs.existsSync(out)) await sharp(full).resize({ width: w }).webp({ quality: 74 }).toFile(out);
  }
}
async function preparePhoto(file) {
  const src = path.join(PHOTO_DIR, file);
  if (!fs.existsSync(src)) return false;
  const webp = file.replace(/\.(jpe?g|png)$/i, ".webp");
  if (!sharp || webp === file) return true;
  if (!fs.existsSync(path.join(PHOTO_DIR, webp))) {
    const img = sharp(src).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true });
    await img.clone().webp({ quality: 78 }).toFile(path.join(PHOTO_DIR, webp));
    const buf = await img.clone().jpeg({ quality: 80, mozjpeg: true }).toBuffer();
    if (/\.jpe?g$/i.test(file)) fs.writeFileSync(src, buf);
  }
  await makeVariants(webp);
  return true;
}
/* Limitált darabok: mindegyikből csak az oldalon látható méretben, egy-egy példány van; más méretben nem rendelhető,
   egyedileg nem készül. Ezért ezeknél a termékeknél minden „rád szabjuk / elkészítjük / rendelhető” jellegű szöveg kimarad. */
const LIMITED = "limitalt-darabok";
const isLimited = (p) => p && p.category === LIMITED;
/* Kiegészítők (táskák, kendők, sálak, övek): kész termékek, nem készülnek egyedi méretre — ezeknél sem jelenik meg ilyen ígéret. */
const ACCESSORY = new Set(CATEGORIES.filter((c) => c.group === "kiegeszito").map((c) => c.slug));
const isAccessory = (p) => p && ACCESSORY.has(p.category);
/* Átnevezett kategóriák: a táblázatban még a régi azonosítóval szereplő termékek is a helyükre kerülnek. */
const CAT_ALIAS = Object.fromEntries(CATEGORIES.flatMap((c) => (c.aliases || []).map((a) => [a, c.slug])));
const MTM = /(rád szab|méretre szab|egyedi méret|méretedre|elkészítjük|elkészítünk|megrendelhető|rendelhető|rendelésre|igazítunk|választható)/i;
function limitedClean(p) {
  const q = { ...p, type: "import" };
  q.description = String(p.description || "").split(/(?<=[.!?])\s+/).filter((t) => t.trim() && !MTM.test(t)).join(" ").trim();
  if (p.specs) q.specs = Object.fromEntries(Object.entries(p.specs).map(([k, v]) => [k, String(v).replace(/[,;]?\s*(vagy|illetve)?\s*egyedi méretre( is)?/gi, "").replace(/;\s*választható:[^;]*/gi, "").trim()]).filter(([k, v]) => v && !MTM.test(v)));
  if (p.badge && MTM.test(p.badge)) q.badge = /elfogy/i.test(p.badge) ? "Elfogyott" : "";
  return q;
}
/* Akció: ha a címkében százalék szerepel (pl. „Akció −20%”), az akciós árat az eredeti árból automatikusan számoljuk
   (10 forintra kerekítve), így elég az eredeti árat beírni. Az árban kézzel megadott „→” utáni ár ilyenkor felülíródik. */
const fmtFt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " Ft";
function applySale(p) {
  const badge = String(p.badge || "");
  const pct = /akci|kedvezm|leáraz|kiárus|[−–-]\s*\d/i.test(badge) ? (badge.match(/(\d{1,2})\s*%/) || [])[1] : undefined;
  const first = String(p.price || "").split(/→|->|=>/)[0];
  const base = Number(first.replace(/[^\d]/g, ""));
  if (pct && base) {
    const now = Math.round((base * (100 - Number(pct))) / 1000) * 10;
    return { ...p, price: `${fmtFt(base)} → ${fmtFt(now)}`, sale: true };
  }
  if (/→|->|=>/.test(String(p.price || ""))) {
    const [o, n] = String(p.price).split(/→|->|=>/).map((x) => Number(x.replace(/[^\d]/g, "")));
    if (o && n) return { ...p, price: `${fmtFt(o)} → ${fmtFt(n)}`, sale: true };
  }
  return p;
}
const PRODUCTS = [];
for (const p0 of RAW_PRODUCTS) {
  const p = applySale(p0);
  const ok = [];
  for (const f of p.photos || []) if (await preparePhoto(f)) ok.push(f); else console.warn(`Figyelmeztetés: hiányzó fotó (${f}) – ${p.name}`);
  if (!ok.length) { console.warn(`Figyelmeztetés: „${p.name}” fotó nélkül maradt, ezért most nem jelenik meg.`); continue; }
  const cat = CAT_ALIAS[p.category] || p.category, q = { ...p, category: cat, photos: ok };
  PRODUCTS.push(cat === LIMITED || ACCESSORY.has(cat) ? limitedClean(q) : q);
}

const SWAP = {};
for (const [k, f] of Object.entries(RAW_SWAP)) if (await preparePhoto(f)) SWAP[k] = f; else console.warn(`Figyelmeztetés: hiányzó oldalkép (${f})`);
const SLOTS = {};
/* slot(kulcs, eredeti fájl, hely leírása) → a megjelenítendő fájl (a lecserélt, ha van) */
function slot(key, file, place) { if (!SLOTS[key]) SLOTS[key] = { key, file, place }; return SWAP[key] || file; }
const catHero = (c) => slot("kat-" + (c.imgKey || c.slug), c.heroPhoto, `${c.name} – kategória fejléce és csempéje (főoldal, kategóriaoldal, ruhatervező)`);

const GUESTS = [];
for (const g of RAW_GUESTS) if (await preparePhoto(g.photo)) GUESTS.push(g); else console.warn(`Figyelmeztetés: hiányzó vendégfotó (${g.photo})`);

/* Minden oldalképhez (fejlécek, galéria, főoldal) is elkészülnek a webp és a kisebb változatok. */
for (const f of fs.readdirSync(PHOTO_DIR)) if (/\.(jpe?g|png)$/i.test(f)) await preparePhoto(f);

/* Ünnepi ajándékkártya-sáv a nyitókép alatt: az ünnepek után false-ra állítva eltűnik. */
const HOLIDAY_GIFT = true;

const SITE = {
  url: "https://inmystyle.hu",
  name: "In My Style",
  phone: "+36 20 320 2996",
  phoneHref: "tel:+36203202996",
  email: "inmystyle.hu@gmail.com",
  street: "Kapás utca 45/B",
  city: "Budapest",
  zip: "1027",
  address: "1027 Budapest, Kapás utca 45/B",
  addressFull: "1027 Budapest, II. kerület, Kapás utca 45/B",
  district: "II. kerület",
  hours: "Kedd–csütörtök 10–18, péntek 10–16, szombaton egyeztetés szerint",
  hoursShort: "K–Cs 10–18, P 10–16",
  facebook: "https://www.facebook.com/inmystyle.hu",
  instagram: "https://www.instagram.com/inmystyle.hu/",
  calendly: "https://calendly.com/inmystyle-hu/szemelyes-konzultacio",
  maps: "https://www.google.com/maps/search/?api=1&query=In+My+Style+Kap%C3%A1s+utca+45%2FB+Budapest",
  geo: { lat: 47.51046617118123, lng: 19.03103207727521 },
  ogImage: "/assets/icons/og-image.jpg",
  messenger: "https://m.me/inmystyle.hu",
  whatsapp: "https://wa.me/36203202996",
  // Mérőkódok: ide kell beírni az azonosítókat (pl. "G-XXXXXXX" és a Meta pixel száma).
  // Amíg üresek, az oldal nem tölt be mérőkódot és nem mutat sütisávot.
  ga4: process.env.GA4_ID || "",
  metaPixel: process.env.META_PIXEL_ID || "",
  fbRating: { percent: 98, count: 60 },
};
const TRACKING = Boolean(SITE.ga4 || SITE.metaPixel);

/* ---------------- helpers ---------------- */
const esc = (s = "") => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const catBySlug = Object.fromEntries(CATEGORIES.map((c) => [c.slug, c]));
const catUrl = (c) => `/kategoria/${c.slug}/`;
const prodUrl = (p) => `/termek/${p.slug}/`;
const groups = [
  { key: "ruhazat", title: "Ruházat", lead: "Minden darab a te alkatodra készül — vagy válogass az aktuális kollekcióból." },
  { key: "kiegeszito", title: "Kiegészítők", lead: "Táskák, sálak és apró részletek, köztük saját márkás darabok." },
];

function fileHash(rel) {
  return crypto.createHash("md5").update(fs.readFileSync(path.join(ROOT, rel))).digest("hex").slice(0, 8);
}

function imageSize(file) {
  const buf = fs.readFileSync(file);
  if (buf[0] === 0x89 && buf[1] === 0x50) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
  }
  return { w: 800, h: 1000 };
}

const sizeCache = {};
function pic(file, alt, { eager = false, cls = "", sizes = "" } = {}) {
  if (!file) return "";
  const abs = path.join(ROOT, "assets/photos", file);
  if (!fs.existsSync(abs)) throw new Error(`Hiányzó fotó: assets/photos/${file}`);
  const { w, h } = (sizeCache[file] ||= imageSize(abs));
  const webp = file.replace(/\.(jpe?g|png)$/i, ".webp");
  const hasWebp = webp !== file && fs.existsSync(path.join(ROOT, "assets/photos", webp));
  const img = `<img src="/assets/photos/${file}" alt="${esc(alt)}" width="${w}" height="${h}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"${cls ? ` class="${cls}"` : ""}>`;
  if (!hasWebp) return img;
  const set = VARIANTS.map((vw) => variantName(webp, vw)).filter((f) => fs.existsSync(path.join(ROOT, "assets/photos", f)));
  const srcset = set.length ? set.map((f) => `/assets/photos/${f} ${f.match(/-w(\d+)\.webp$/)[1]}w`).concat(`/assets/photos/${webp} ${w}w`).join(", ") : `/assets/photos/${webp}`;
  return `<picture><source type="image/webp" srcset="${srcset}" sizes="${sizes || "(max-width: 900px) 100vw, 50vw"}">${img}</picture>`;
}

const I = {
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>',
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>',
  facebook: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.5 22v-8h2.7l.4-3.2h-3.1V8.8c0-.9.3-1.5 1.6-1.5h1.7V4.4c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.5-4 4.1v2.4H7.7V14h2.7v8h3.1z"/></svg>',
  instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z"/></svg>',
  needle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 4L7 17"/><path d="M17 4h3v3"/><path d="M7 17c-2 2-4 2.5-4 2.5S3.5 17.5 5.5 15.5"/></svg>',
  ruler: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="8" width="19" height="8" rx="1.5"/><path d="M6.5 8v3M10.5 8v4M14.5 8v3M18.5 8v4"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-9.3-9C1.2 7.8 3.2 4.5 6.6 4.5c2.2 0 3.6 1.4 5.4 3.3 1.8-1.9 3.2-3.3 5.4-3.3 3.4 0 5.4 3.3 3.9 6.5C19 15.6 12 20 12 20z"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H9l-4 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/></svg>',
  messenger: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.4 2 2 6.1 2 11.4c0 2.8 1.2 5.3 3.2 7v3.4l3-1.7c1.2.3 2.5.5 3.8.5 5.6 0 10-4.1 10-9.3S17.6 2 12 2zm1 12.5-2.5-2.7-4.9 2.7 5.4-5.8 2.6 2.7 4.8-2.7-5.4 5.8z"/></svg>',
  whatsapp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1.3-3.8A8 8 0 1 1 8 19z"/><path d="M9 8.5c0 3.5 2.5 6.5 6 6.5l1-1.6-2-1-1 .8c-1-.4-2.2-1.6-2.6-2.6l.8-1-1-2-1.2.9z"/></svg>',
  help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>',
  swatch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>',
  scissors: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="M20 4L8 16M8 8l12 12"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5L16 9.5"/></svg>',
  bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M6 8h12l1 12H5L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
};

/* ---------------- layout ---------------- */
const CSS_V = fileHash("css/style.css");
const JS_V = fileHash("js/main.js");

function head({ title, description, url, image, noindex, jsonld = [] }) {
  const canonical = SITE.url + url;
  const img = SITE.url + (image || SITE.ogImage);
  return `<!doctype html>
<html lang="hu">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
${noindex ? '<meta name="robots" content="noindex, follow">\n' : ""}<meta property="og:type" content="website">
<meta property="og:locale" content="hu_HU">
<meta property="og:site_name" content="In My Style">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${img}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#ffffff">
<link rel="icon" href="/assets/icons/favicon-light.png" media="(prefers-color-scheme: light)">
<link rel="icon" href="/assets/icons/favicon-dark.png" media="(prefers-color-scheme: dark)">
<link rel="apple-touch-icon" href="/assets/icons/apple-touch-icon.png">
<link rel="preconnect" href="https://api.fontshare.com" crossorigin>
<link rel="preconnect" href="https://cdn.fontshare.com" crossorigin>
<link rel="preload" href="/assets/fonts/dancing-script-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=cabinet-grotesk@400,500,700,800&display=swap">
<link rel="stylesheet" href="/css/style.css?v=${CSS_V}">
<script>document.documentElement.classList.add("js");window.IMS=${JSON.stringify({ ga4: SITE.ga4, pixel: SITE.metaPixel })};window.dataLayer=window.dataLayer||[];</script>
${jsonld.map((j) => `<script type="application/ld+json">${JSON.stringify(j)}</script>`).join("\n")}
</head>`;
}

function header(active = "") {
  const cur = (k) => (active === k ? ' aria-current="page"' : "");
  return `<a class="skip-link" href="#tartalom">Ugrás a tartalomra</a>
<div class="topbar">
  <div class="container">
    ${HOLIDAY_GIFT ? `<a class="topbar-gift" href="/#ajandekkartya">Ajándékkártya az ünnepekre →</a>` : ""}
    <span${HOLIDAY_GIFT ? ' class="topbar-hide-m"' : ""}>${I.clock}Nyitva: ${SITE.hoursShort}</span>
    <span class="topbar-hide-m">${I.pin}Budapest II. kerület, Kapás utca 45/B</span>
    <a class="topbar-hide-m" href="${SITE.phoneHref}">${SITE.phone}</a>
  </div>
</div>
<header class="site-header" data-header>
  <div class="container header-inner">
    <div class="header-left">
      <button class="menu-btn" type="button" data-drawer-open aria-controls="drawer" aria-expanded="false"><span class="burger" aria-hidden="true"><span></span></span><span class="label">Menü</span></button>
      <nav class="header-quick" aria-label="Gyorslinkek"><a href="/kollekcio/"${cur("kollekcio")}>Kollekció</a><a href="/tervezd-meg/"${cur("tervezd")}>Tervezd meg</a><a href="/lookbook/"${cur("lookbook")}>Lookbook</a><a href="/dress-club/"${cur("dressclub")}>Dress Club</a></nav>
    </div>
    <a class="logo" href="/" aria-label="In My Style – főoldal"><img src="/assets/logo/in-my-style-logo.png" alt="In My Style" width="190" height="40"></a>
    <div class="header-right">
      <a class="icon-link hide-m" href="${SITE.instagram}" target="_blank" rel="noopener" aria-label="In My Style az Instagramon">${I.instagram}</a>
      <a class="icon-link fav-link" href="/kedvencek/" aria-label="Kedvenceim">${I.heart}<span class="badge-count" data-fav-count hidden>0</span></a>
      <button class="icon-link msg-link" type="button" data-help-open aria-label="Írj nekünk – azonnali válaszok">${I.messenger}<span class="live-dot" aria-hidden="true"></span></button>
      <a class="icon-link" href="${SITE.phoneHref}" aria-label="Hívás: ${SITE.phone}">${I.phone}</a>
      <a class="btn btn-dark btn-sm" href="/#idopont">Időpontfoglalás</a>
    </div>
  </div>
</header>
<div class="drawer-backdrop" data-drawer-close></div>
<aside class="drawer" id="drawer" aria-label="Menü" aria-hidden="true">
  <div class="drawer-head"><img src="/assets/logo/in-my-style-logo.png" alt="In My Style" width="150" height="32"><button class="icon-link" type="button" data-drawer-close aria-label="Menü bezárása">${I.close}</button></div>
  <nav aria-label="Fő navigáció">
    <a href="/">Főoldal</a>
    <details>
      <summary>Kollekció</summary>
      <div class="sub">${groups.map((g) => `<h3>${g.title}</h3>${CATEGORIES.filter((c) => c.group === g.key).map((c) => `<a href="${catUrl(c)}">${esc(c.name)}</a>`).join("")}`).join("")}</div>
    </details>
    <a href="/kollekcio/">Teljes kollekció</a>
    <a href="/tervezd-meg/">Tervezd meg a ruhád</a>
    <a href="/lookbook/">Lookbook</a>
    <a href="/kedvencek/">Kedvenceim</a>
    <a href="/szolgaltatasok/">Szolgáltatások</a>
    <a href="/dress-club/">Dress Club</a>
    <a href="/akcio/">Akció</a>
    <a href="/#rolunk">Rólunk</a>
    <a href="/#velemenyek">Vélemények</a>
    <a href="/#ajanlatkeres">Ajánlatkérés</a>
    <a href="/#kapcsolat">Kapcsolat</a>
  </nav>
  <div class="drawer-foot">
    <div class="row"><a class="btn btn-dark" href="/#idopont">${I.calendar}Időpontfoglalás</a><a class="btn btn-outline" href="${SITE.phoneHref}">${I.phone}${SITE.phone}</a></div>
    <div class="drawer-contact"><span>${SITE.addressFull}</span><span>${SITE.hoursShort}</span><a href="${SITE.instagram}" target="_blank" rel="noopener">Instagram</a><a href="${SITE.facebook}" target="_blank" rel="noopener">Facebook</a></div>
  </div>
</aside>`;
}

function newsletter() {
  return `<section class="section-sm" aria-labelledby="hirlevel-cim">
  <div class="container">
    <div class="newsletter">
      <div>
        <h2 id="hirlevel-cim">Iratkozz fel a hírlevelünkre!</h2>
        <p>Havonta egyszer írunk: elsőként értesülsz a hetente érkező új darabokról és az ajánlatainkról. Feliratkozáskor <strong>10% kedvezményt</strong> adunk.</p>
      </div>
      <form class="newsletter-form" name="hirlevel" method="POST" action="/koszonjuk/" data-netlify="true" netlify-honeypot="bot-field" data-ajax-form>
        <input type="hidden" name="form-name" value="hirlevel">
        <p class="hidden-field"><label>Ne töltsd ki: <input name="bot-field"></label></p>
        <label class="sr-only" for="nl-nev">Név</label>
        <input id="nl-nev" type="text" name="nev" placeholder="Neved" autocomplete="name" required>
        <label class="sr-only" for="nl-email">E-mail-cím</label>
        <input id="nl-email" type="email" name="email" placeholder="E-mail-címed" autocomplete="email" required>
        <button class="btn btn-light" type="submit">Feliratkozom</button>
        <label class="consent"><input type="checkbox" name="hozzajarulas" value="igen" required><span>Hozzájárulok, hogy az In My Style hírlevelet küldjön nekem. A feliratkozás bármikor visszavonható. <a href="/adatkezelesi-tajekoztato/">Adatkezelési tájékoztató</a></span></label>
        <div class="form-status" role="status" aria-live="polite" data-success="Köszönjük a feliratkozást! Hamarosan jelentkezünk." data-error="Hiba történt a küldés során. Kérjük, próbáld újra, vagy írj nekünk: ${SITE.email}"></div>
      </form>
    </div>
  </div>
</section>`;
}

function footer() {
  return `${newsletter()}
<footer class="site-footer">
  <div class="container">
    <div class="footer-top">
      <div class="footer-brand">
        <img src="/assets/logo/in-my-style-logo.png" alt="In My Style" width="170" height="36" loading="lazy">
        <p>Sportos elegancia, kényelem és nőiesség. Budapesti szalonunkban azonnal elvihető kész kollekcióval és egyedi méretre készülő ruhadarabokkal várunk.</p>
        <div class="footer-social">
          <a class="icon-link" href="${SITE.facebook}" target="_blank" rel="noopener" aria-label="In My Style a Facebookon">${I.facebook}</a>
          <a class="icon-link" href="${SITE.instagram}" target="_blank" rel="noopener" aria-label="In My Style az Instagramon">${I.instagram}</a>
          <a class="icon-link" href="${SITE.messenger}" target="_blank" rel="noopener" aria-label="Írj nekünk Messengeren">${I.messenger}</a>
          <a class="icon-link" href="${SITE.whatsapp}" target="_blank" rel="noopener" aria-label="Írj nekünk WhatsAppon">${I.whatsapp}</a>
        </div>
      </div>
      <div>
        <h3>Kollekció</h3>
        <ul class="footer-links">${CATEGORIES.filter((c) => c.group === "ruhazat").slice(0, 6).map((c) => `<li><a href="${catUrl(c)}">${esc(c.name)}</a></li>`).join("")}<li><a href="/#kollekcio">Összes kategória</a></li></ul>
      </div>
      <div>
        <h3>Szalon</h3>
        <ul class="footer-links">
          <li><a href="/szolgaltatasok/">Szolgáltatások</a></li>
          <li><a href="/dress-club/">Dress Club</a></li>
          <li><a href="/#folyamat">Így készül a ruhád</a></li>
          <li><a href="/akcio/">Akció</a></li>
          <li><a href="/#ajandekutalvany">Ajándékutalvány</a></li>
          <li><a href="/#velemenyek">Vélemények</a></li>
          <li><a href="/#gyik">Gyakori kérdések</a></li>
        </ul>
      </div>
      <div>
        <h3>Kapcsolat</h3>
        <ul class="footer-links">
          <li><a href="${SITE.maps}" target="_blank" rel="noopener">${SITE.addressFull}</a></li>
          <li><a href="${SITE.phoneHref}">${SITE.phone}</a></li>
          <li><a href="mailto:${SITE.email}">${SITE.email}</a></li>
          <li><a href="${SITE.messenger}" target="_blank" rel="noopener">Írj Messengeren</a> · <a href="${SITE.whatsapp}" target="_blank" rel="noopener">WhatsApp</a></li>
          <li><span>Kedd–csütörtök: 10–18<br>Péntek: 10–16<br>Szombat: egyeztetés szerint</span></li>
        </ul>
      </div>
    </div>
    <div class="footer-bottom">
      <span>© ${new Date().getFullYear()} In My Style · Mitterer Szilvia E.V.</span>
      <div class="payments" aria-label="Elfogadott fizetési módok">
        <img src="/assets/photos/Nw90SIdLQKIdHiNqfLWxw5MZGs.png" alt="Visa" width="46" height="26" loading="lazy">
        <img src="/assets/photos/QUXCWKuepJu9WOicM1GGa9eFw.png" alt="Mastercard" width="46" height="26" loading="lazy">
      </div>
      <nav aria-label="Jogi információk"><a href="/adatkezelesi-tajekoztato/">Adatkezelési tájékoztató</a>${TRACKING ? ' · <button type="button" class="linklike" data-consent-open>Sütibeállítások</button>' : ""}</nav>
    </div>
  </div>
</footer>
<div class="mobile-cta" data-mobile-cta><a class="btn btn-outline" href="${SITE.phoneHref}">${I.phone}Hívás</a><a class="btn btn-dark" href="${SITE.calendly}?hide_gdpr_banner=1&amp;locale=hu" data-calendly-popup target="_blank" rel="noopener">${I.calendar}Időpont</a></div>
${helpWidget()}
${TRACKING ? consentBanner() : ""}
<script src="/js/main.js?v=${JS_V}" defer></script>`;
}

function page({ title, description, url, image, noindex, jsonld, active, body }) {
  return `${head({ title, description, url, image, noindex, jsonld })}
<body>
${header(active)}
<main id="tartalom">
${body}
</main>
${footer()}
</body>
</html>
`;
}

/* ---------------- shared blocks ---------------- */
function productCard(p, { showCat = true, filterable = false } = {}) {
  const c = catBySlug[p.category];
  const badges = [];
  if (p.badge) badges.push(`<span class="tag ${/elfogy/i.test(p.badge) ? "tag-dark" : /kiárus|akci/i.test(p.badge) ? "tag-rose" : "tag-accent"}">${esc(p.badge)}</span>`);
  else if (isLimited(p)) badges.push('<span class="tag">Limitált darab</span>');
  else if (isAccessory(p)) {}
  else if (p.type === "egyedi") badges.push('<span class="tag">Egyedi méretre</span>');
  const data = filterable ? ` data-cat="${p.category}" data-type="${p.type}" data-colors="${esc(colorTags(p).join("|"))}" data-name="${esc(norm(p.name + " " + (c ? c.name : "") + " " + ((p.specs && p.specs["Szín"]) || "")))}" data-price="${priceNum(p)}"${p.sale ? ' data-sale="1"' : ""}` : "";
  return `<article class="product-card reveal"${data}>
  <div class="product-card-media">${pic(p.photos[0], p.name, { sizes: "(max-width: 700px) 50vw, 25vw" })}<div class="badges">${badges.join("")}</div><button type="button" class="fav-btn" data-fav="${p.slug}" aria-pressed="false" aria-label="${esc(p.name)} hozzáadása a kedvencekhez">${I.heart}</button></div>
  <div class="product-card-body">
    ${showCat && c ? `<span class="product-card-cat">${esc(c.name)}</span>` : ""}
    <h3><a href="${prodUrl(p)}">${esc(p.name)}</a></h3>
    ${p.price ? `<span class="product-card-price">${priceHtml(p.price, "span", priceParts(p.price).old ? "price-now" : "")}</span>` : '<span class="product-card-price is-quote">Ár egyeztetés alapján</span>'}
  </div>
</article>`;
}

function categoryTile(c) {
  const n = PRODUCTS.filter((p) => p.category === c.slug).length;
  return `<a class="cat-tile reveal" href="${catUrl(c)}">${pic(catHero(c), "", { sizes: "(max-width: 700px) 50vw, 25vw" })}
  <span class="cat-tile-arrow">${I.arrow}</span>
  <span class="cat-tile-body"><b>${esc(c.name)}</b><span>${esc(c.tagline)}</span></span>
</a>`;
}

function categoryGroups() {
  return `<div class="cat-groups">${groups.map((g) => `
  <div>
    <div class="cat-group-head"><h3>${g.title}</h3><p>${g.lead}</p></div>
    <div class="cat-grid" style="--cols:5">${CATEGORIES.filter((c) => c.group === g.key).map(categoryTile).join("")}</div>
  </div>`).join("")}
</div>`;
}

const FAQ = [
  ["Mennyi idő alatt készül el a ruhám?", "Az egyedi méretre készülő darabok átfutási ideje jellemzően 1–2 hét, egy igazításé 1–3 nap. Sürgős esetben felár ellenében gyorsabban is vállaljuk, ennek mértéke a megrendeléstől függ. A pontos határidőt a konzultáción egyeztetjük."],
  ["Mennyibe kerül a konzultáció?", "A körülbelül 30 perces konzultáció és a méretvétel díjmentes."],
  ["Kell-e előleget fizetni?", "Egyedi rendelésnél a vételár 50%-át előlegként kérjük, a fennmaradó összeget átvételkor. Fizethetsz készpénzzel, bankkártyával vagy átutalással."],
  ["Van-e méretsor az aktuális kollekcióban?", "Az aktuális kollekció darabjai korlátozott számban, fix méretben érhetők el. Üzletünkben vagy a Facebook-oldalunkon mindig látod, mi van éppen készleten."],
  ["Hozott anyagból is készítenek ruhát?", "Igen, előzetes egyeztetés után, ha az anyag kifogástalan állapotú. Hozd magaddal a konzultációra, és együtt megnézzük, milyen modellhez illik a legjobban."],
  ["Egyedi ötlet vagy fotó alapján is készítenek ruhát?", "Igen, szívesen dolgozunk elképzelés, inspirációs fotó vagy vázlat alapján is. Ezekből közösen alakítjuk ki a végleges modellt."],
  ["Szükséges bejelentkezni?", "Nyitvatartási időben bejelentkezés nélkül is betérhetsz, de érdemes időpontot foglalni: így nyugodt körülmények között, teljes figyelemmel foglalkozhatunk veled."],
  ["Akkor is rendelhetek, ha nem tudok bejönni?", "Igen, a méreteidet távolról is leadhatod. Minden ügyfelünk méreteit megőrizzük, így a következő rendelésnél már nem kell újra mérni."],
  ["Mi történik, ha az átvétel után igazítani kell valamit?", "Ha az elkészült darabon utólag igazítani kell, díjtalanul elvégezzük."],
  ["Vállalnak igazítást és javítást is?", "Igen. Ha egy kedvenc darabod megsérült vagy méretre kell igazítani, megjavítjuk, hogy továbbra is tökéletesen szolgáljon. Az igazítás 3 500 Ft-tól kérhető."],
  ["Estélyi vagy menyasszonyi ruhát is készítenek?", "Estélyi és menyasszonyi ruhát nem vállalunk. Elegáns alkalmi darabokat, például esküvői vendégruhát vagy ünnepi kosztümöt viszont szívesen készítünk."],
];

function faqSection() {
  return `<section class="section" id="gyik" aria-labelledby="gyik-cim">
  <div class="container faq-layout">
    <div class="section-head">
      <div class="eyebrow">Gyakori kérdések</div>
      <h2 class="h2" id="gyik-cim">Amit érdemes tudni, mielőtt jelentkezel</h2>
      <p class="lead">Nem találod a választ? Hívj minket bátran a <a class="link-arrow" href="${SITE.phoneHref}">${SITE.phone}</a> számon.</p>
    </div>
    <div class="faq-list">${FAQ.map(([q, a], i) => `<details${i === 0 ? " open" : ""}><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div>
  </div>
</section>`;
}

function contactSection() {
  return `<section class="section bg-soft" id="kapcsolat" aria-labelledby="kapcsolat-cim">
  <div class="container">
    <div class="section-head">
      <div class="eyebrow">Kapcsolat</div>
      <h2 class="h2" id="kapcsolat-cim">Foglalj időpontot a szalonba</h2>
      <p class="lead">Szalonunk Budán, a II. kerületben, a Kapás utcában vár. Kérdésed van, vagy rendelni szeretnél? Foglalj időpontot online, vagy keress minket az alábbi elérhetőségek egyikén. Szeretettel várlak: Mitterer Szilvia.</p>
    </div>
    <div class="call-band" id="idopont">
      <div><h3>Hívj, vagy írj nekünk!</h3><p>Egyetlen hívással vagy üzenettel azonnal egyeztetünk időpontot.</p></div>
      <div class="call-band-actions"><a class="btn btn-light" href="${SITE.phoneHref}">${I.phone}${SITE.phone}</a><a class="btn btn-outline-light" href="${SITE.messenger}" target="_blank" rel="noopener">${I.messenger}Messenger</a></div>
    </div>
    <div class="contact-grid">
      <div class="contact-card">
        <h3 class="h3">In My Style szalon</h3>
        <ul class="contact-list">
          <li><span class="ico">${I.pin}</span><div><small>Cím</small><a href="${SITE.maps}" target="_blank" rel="noopener">${SITE.addressFull}</a></div></li>
          <li><span class="ico">${I.phone}</span><div><small>Telefon</small><a href="${SITE.phoneHref}">${SITE.phone}</a></div></li>
          <li><span class="ico">${I.mail}</span><div><small>E-mail</small><a href="mailto:${SITE.email}">${SITE.email}</a></div></li>
          <li><span class="ico">${I.clock}</span><div><small>Nyitvatartás</small>${SITE.hours}</div></li>
          <li><span class="ico">${I.messenger}</span><div><small>Írj nekünk</small><a href="${SITE.messenger}" target="_blank" rel="noopener">Messenger</a> · <a href="${SITE.whatsapp}" target="_blank" rel="noopener">WhatsApp</a> · <a href="${SITE.instagram}" target="_blank" rel="noopener">Instagram</a> · SMS</div></li>
          <li><span class="ico">${I.pin}</span><div><small>Parkolás és megközelítés</small>Az utcán, a szalon előtt és a környéken lehet parkolni. A bejárat nem akadálymentes.</div></li>
        </ul>
      </div>
      <div class="map-frame" data-lazy-embed='<iframe src="https://www.google.com/maps?q=In+My+Style,+Kap%C3%A1s+utca+45%2FB,+Budapest&amp;output=embed" title="In My Style a térképen" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe>'></div>
    </div>
    <div class="contact-card booking">
      <h3 class="h3">Online időpontfoglalás</h3>
      <p class="muted" style="margin:8px 0 18px">Válaszd ki a neked megfelelő időpontot a személyes konzultációra.</p>
      <div class="calendly-placeholder" data-calendly="${SITE.calendly}">
        <p class="muted">Az időpontfoglaló naptár a Calendly szolgáltatásán keresztül töltődik be.</p>
        <button class="btn btn-dark" type="button" data-calendly-load>${I.calendar}Naptár megnyitása</button>
      </div>
    </div>
  </div>
</section>`;
}

function sizeFigure() {
  const body = "M108,67 C96,70 85,80 82,92 C78,104 80,116 85,128 C93,156 99,176 97,204 C95,222 86,238 80,264 C75,286 85,303 89,318 C93,342 95,360 93,376 C91,404 95,430 99,454 L93,467 L109,467 L113,454 C109,430 107,404 111,376 C113,350 118,320 120,301 C122,320 127,350 129,376 C133,404 131,430 127,454 L131,467 L147,467 L141,454 C145,430 149,404 147,376 C145,360 147,342 151,318 C155,303 165,286 160,264 C154,238 145,222 143,204 C141,176 147,156 155,128 C160,116 162,104 158,92 C155,80 144,70 132,67 Q120,78 108,67 Z";
  return `<div class="size-figure">
  <svg viewBox="0 0 240 480" class="size-svg" aria-hidden="true">
    <defs>
      <linearGradient id="figureGrad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#fbfdfe"/><stop offset="45%" stop-color="#d2e1e5"/><stop offset="100%" stop-color="#7d99a4"/></linearGradient>
      <radialGradient id="figureSheen" cx="38%" cy="18%" r="55%"><stop offset="0%" stop-color="#fff" stop-opacity=".6"/><stop offset="100%" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <radialGradient id="groundShadow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#15242e" stop-opacity=".25"/><stop offset="100%" stop-color="#15242e" stop-opacity="0"/></radialGradient>
      <filter id="figureShadow" x="-40%" y="-10%" width="180%" height="130%"><feDropShadow dx="4" dy="10" stdDeviation="8" flood-color="#15242e" flood-opacity=".2"/></filter>
      <clipPath id="bodyClip"><path d="${body}"/></clipPath>
    </defs>
    <ellipse cx="120" cy="472" rx="56" ry="9" fill="url(#groundShadow)"/>
    <g filter="url(#figureShadow)">
      <path class="size-arm" d="M82,94 Q58,108 54,145 Q52,168 61,188"/>
      <path class="size-arm" d="M158,94 Q182,108 186,145 Q188,168 179,188"/>
      <path class="size-body" d="${body}"/>
      <ellipse class="size-body" cx="120" cy="42" rx="22" ry="25"/>
      <ellipse cx="97" cy="118" rx="42" ry="75" fill="url(#figureSheen)" clip-path="url(#bodyClip)"/>
      <ellipse cx="112" cy="36" rx="14" ry="16" fill="url(#figureSheen)"/>
    </g>
    <g class="size-line" data-line="mell"><line x1="120" y1="128" x2="120" y2="128"/><circle cx="120" cy="128" r="2.5"/></g>
    <g class="size-line" data-line="derek"><line x1="120" y1="205" x2="120" y2="205"/><circle cx="120" cy="205" r="2.5"/></g>
    <g class="size-line" data-line="csipo"><line x1="120" y1="265" x2="120" y2="265"/><circle cx="120" cy="265" r="2.5"/></g>
    <g class="size-height"><line x1="20" y1="15" x2="20" y2="467"/><line x1="14" y1="15" x2="26" y2="15"/><line x1="14" y1="467" x2="26" y2="467"/></g>
  </svg>
  <div class="size-badges">
    <div class="size-badge" data-badge="magassag"><span>Magasság</span><b>—</b></div>
    <div class="size-badge" data-badge="mell"><span>Mell</span><b>—</b></div>
    <div class="size-badge" data-badge="derek"><span>Derék</span><b>—</b></div>
    <div class="size-badge" data-badge="csipo"><span>Csípő</span><b>—</b></div>
  </div>
</div>`;
}

function hidden(name) {
  return `<input type="hidden" name="form-name" value="${name}"><p class="hidden-field"><label>Ne töltsd ki: <input name="bot-field"></label></p>`;
}

const formStatus = `<div class="form-status" role="status" aria-live="polite" data-success="Köszönjük! Megkaptuk az üzenetedet, hamarosan jelentkezünk." data-error="Hiba történt a küldés során. Kérjük, próbáld újra, vagy hívj minket: ${SITE.phone}"></div>`;
const privacyNote = `<p class="form-note">Az űrlap elküldésével elfogadod az <a href="/adatkezelesi-tajekoztato/">adatkezelési tájékoztatót</a>. Adataidat kizárólag a kapcsolatfelvételhez használjuk.</p>`;

function quoteSection({ id = "ajanlatkeres", subject = "", title = "Kérj ajánlatot", lead, simple = false } = {}) {
  const ctx = esc(subject || "Általános érdeklődés");
  const range = (key, label, min, max, val) => `<div class="range-row"><label for="r-${key}">${label}</label><output data-size-output="${key}" for="r-${key}">${val} cm</output><input id="r-${key}" type="range" name="${key}" min="${min}" max="${max}" value="${val}" data-size-input="${key}"></div>`;
  const pills = ["Pamut poplin", "Selyem", "Vászon", "Szatén", "Gyapjú-keverék"];
  const colors = [["Fehér", "#ffffff"], ["Fekete", "#1f1f1f"], ["Sötétkék", "#1c2b45"], ["Bordó", "#7c1f2d"], ["Drapp", "#c8a96a"], ["Szürke", "#9aa9b0"], ["Púderrózsaszín", "#d88ea0"]];
  return `<section class="section bg-soft" id="${id}" aria-labelledby="${id}-cim">
  <div class="container">
    <div class="section-head center">
      <div class="eyebrow">Ajánlatkérés</div>
      <h2 class="h2" id="${id}-cim">${esc(title)}</h2>
      <p class="lead">${esc(lead || "Kérj gyors visszahívást, vagy add meg előre a méreteidet és az elképzelésedet — így már felkészülten várunk a konzultáción.")}</p>
    </div>
    <div class="quote-wrap" data-tabs>
      ${simple ? "" : `<div class="tabs" role="tablist" aria-label="Ajánlatkérés módja">
        <button class="tab" type="button" role="tab" id="${id}-t1" aria-controls="${id}-p1" aria-selected="true">Visszahívást kérek</button>
        <button class="tab" type="button" role="tab" id="${id}-t2" aria-controls="${id}-p2" aria-selected="false" tabindex="-1">Egyedi méret és stílus</button>
      </div>`}
      <div class="tab-panel" role="tabpanel" id="${id}-p1" aria-labelledby="${id}-t1">
        <form name="visszahivas" method="POST" action="/koszonjuk/" data-netlify="true" netlify-honeypot="bot-field" data-ajax-form>
          ${hidden("visszahivas")}
          <input type="hidden" name="targy" value="${ctx}">
          <div class="form-grid">
            <div class="field"><label for="${id}-nev">Neved</label><input id="${id}-nev" type="text" name="nev" autocomplete="name" required></div>
            <div class="field"><label for="${id}-tel">Telefonszámod</label><input id="${id}-tel" type="tel" name="telefon" autocomplete="tel" inputmode="tel" required></div>
            <div class="field full"><label for="${id}-msg">Miben segíthetünk? <span class="muted">(nem kötelező)</span></label><textarea id="${id}-msg" name="uzenet" rows="3"></textarea></div>
            <div class="form-actions full">${privacyNote}<button class="btn btn-dark btn-block" type="submit">Visszahívást kérek</button>${formStatus}</div>
          </div>
        </form>
      </div>
      ${simple ? "" : `<div class="tab-panel" role="tabpanel" id="${id}-p2" aria-labelledby="${id}-t2" hidden>
        <form class="size-tool" name="ajanlatkeres" method="POST" action="/koszonjuk/" data-netlify="true" netlify-honeypot="bot-field" data-ajax-form data-size-tool>
          ${hidden("ajanlatkeres")}
          <input type="hidden" name="targy" value="${ctx}">
          ${sizeFigure()}
          <div class="size-fields">
            ${range("magassag", "Magasság", 150, 190, 168)}
            ${range("mellboseg", "Mellbőség", 78, 130, 94)}
            ${range("derekboseg", "Derékbőség", 60, 120, 76)}
            ${range("csipoboseg", "Csípőbőség", 80, 135, 100)}
            <div class="field"><span class="field-label">Anyag</span><div class="swatches" data-swatch="anyag">${pills.map((v) => `<button type="button" class="swatch-pill" aria-pressed="false" data-value="${v}">${v}</button>`).join("")}</div><input type="hidden" name="anyag" value=""></div>
            <div class="field"><span class="field-label">Szín</span><div class="swatches" data-swatch="szin">${colors.map(([n, c]) => `<button type="button" class="color-swatch" aria-pressed="false" data-value="${n}" title="${n}" aria-label="${n}" style="background:${c}"></button>`).join("")}</div><input type="hidden" name="szin" value=""></div>
            <div class="form-grid">
              <div class="field"><label for="${id}-nev2">Neved</label><input id="${id}-nev2" type="text" name="nev" autocomplete="name" required></div>
              <div class="field"><label for="${id}-tel2">Telefonszámod</label><input id="${id}-tel2" type="tel" name="telefon" autocomplete="tel" inputmode="tel" required></div>
              <div class="field full"><label for="${id}-email2">E-mail-címed <span class="muted">(nem kötelező)</span></label><input id="${id}-email2" type="email" name="email" autocomplete="email"></div>
              <div class="field full"><label for="${id}-msg2">Elképzelésed <span class="muted">(nem kötelező)</span></label><textarea id="${id}-msg2" name="uzenet" rows="3" placeholder="Milyen alkalomra, milyen fazont szeretnél?"></textarea></div>
            </div>
            <p class="field-hint">A csúszkák tájékoztató jellegűek — a pontos méretet mindig személyesen vesszük fel a szalonban.</p>
            <div class="form-actions">${privacyNote}<button class="btn btn-dark btn-block" type="submit">Ajánlatkérés elküldése</button>${formStatus}</div>
          </div>
        </form>
      </div>`}
    </div>
  </div>
</section>`;
}


/* ================= Szolgáltatások: gyűjtőoldal és külön oldal szolgáltatásonként (SEO) =================
   Új szolgáltatás: vegyél fel egy új elemet a SERVICES listába. A képe automatikusan megjelenik a termékkezelő
   „Oldalképek” fülén (kulcsa: szolg-<slug>), ott bármikor lecserélhető. */
const SERVICES = [
  { slug: "egyedi-ruhakeszites", name: "Egyedi ruhakészítés", chip: "Egyedi megrendelések", eyebrow: "Testre szabva", core: true,
    photo: "NF5aKztD4zvcFCh6rvT2ToqpNUo.jpg", alt: "Mitterer Szilvia saját tervezésű, méretre készült sötétkék kosztümben",
    title: "Egyedi, méretre szabott női ruha készítése Budapesten – In My Style",
    desc: "Méretre szabott női ing, blézer, nadrág és alkalmi ruha készítése Budán, a II. kerületben: közös tervezéssel és próbával, jellemzően 1–2 hét alatt.",
    h1: "Egyedi, méretre szabott női ruhák",
    lead: "A mindennapok is megérdemlik a személyre szabott tökéletességet: az alkatodra, a te ízlésed szerint készítjük el a kívánt darabot.",
    short: "Saját elképzelés vagy fotó alapján, hozott vagy általunk ajánlott anyagból, az alkatodra szabva.",
    body: ["Egyedi méretre, közös anyagválasztással, az alkatodnak megfelelően készítjük el a kívánt modellt — legyen szó egy tökéletes fehér ingről, egy szabott nadrágról, egy blézerről vagy egy alkalmi ruháról.", "Hozhatsz inspirációs fotót, saját anyagot vagy egy kedvenc darabot is: ezekből közösen alakítjuk ki a végleges modellt. A kész ruhát felpróbálod, és ha szükséges, finomítunk rajta."],
    points: ["Díjmentes, körülbelül 30 perces konzultáció", "Inspirációs fotó vagy hozott anyag alapján is", "Pontos méretvétel a szalonban", "Próbával és finomhangolással", "Jellemzően 1–2 hét alatt elkészül"],
    steps: [["Konzultáció", "Elmondod az elképzelésed, és megmutatod, ami inspirál."], ["Anyag és méret", "Közösen választunk anyagot és színt, majd pontos méretet veszünk."], ["Próba és átvétel", "Felpróbálod a kész darabot, és ha kell, finomhangoljuk."]],
    faq: [["Mennyi idő alatt készül el egy egyedi ruha?", "Az egyedi darabok átfutási ideje jellemzően 1–2 hét, a modelltől és az anyagtól függően."], ["Mennyibe kerül egy egyedi ruha?", "Az ár a modelltől és az anyagtól függ, ezért a pontos árat a díjmentes konzultáción adjuk meg."], ["Hozhatok saját anyagot?", "Igen, saját anyagból is szívesen dolgozunk. Hozd magaddal a konzultációra, és megnézzük, mire a legalkalmasabb."]],
    cta: "Ajánlatot kérek", keys: ["egyedi", "meretre", "szabott", "ruhakeszites", "varratas", "varrat"] },
  { slug: "ruhaigazitas-javitas", name: "Igazítás és javítás", chip: "Igazítás és javítás", eyebrow: "Törődés", core: true,
    photo: "ZHXenMDNxDUohhIi2cLGZ0mYT4.jpg", alt: "Ruhaigazítás próbán az In My Style szalonban",
    title: "Ruhaigazítás és ruhajavítás Budán, a II. kerületben – In My Style",
    desc: "Ruhaigazítás és javítás a II. kerületi Kapás utcában: méretre igazítás 3 500 Ft-tól, jellemzően 1–3 nap alatt. Hozd be a ruhát, és helyben megbeszéljük a teendőket.",
    h1: "Ruhaigazítás és javítás",
    lead: "Még a legfinomabb darabok is megérdemlik a törődést. Ha elszakadt, megjavítjuk; ha szükséges, méretre igazítjuk.",
    short: "A kedvenc darabjaid is megérdemlik a törődést: megjavítjuk és méretre igazítjuk őket.",
    body: ["Egy jól álló ruhát kár a szekrényben hagyni csak azért, mert bő lett, szűk lett, vagy megsérült. Hozd be a szalonba, felpróbálod, és helyben megbeszéljük, mit érdemes rajta alakítani.", "Nemcsak a nálunk készült darabokat vállaljuk: a máshol vásárolt ruháidat is szívesen a méretedre igazítjuk."],
    points: ["Igazítás 3 500 Ft-tól", "Jellemzően 1–3 nap alatt elkészül", "Próba és egyeztetés a szalonban", "Máshol vásárolt ruhákat is vállalunk"],
    steps: [["Behozod a ruhát", "Időpontra vagy nyitvatartási időben vár a szalon a Kapás utcában."], ["Próba és egyeztetés", "Felpróbálod, megjelöljük az igazítást, és megbeszéljük az árat."], ["Átvétel", "Jellemzően 1–3 nap múlva átveheted a kész darabot."]],
    faq: [["Mennyibe kerül az igazítás?", "Az igazítás 3 500 Ft-tól indul; a pontos árat a ruha és a feladat ismeretében, a szalonban mondjuk meg."], ["Mennyi idő alatt készül el?", "Az igazítások és javítások jellemzően 1–3 nap alatt elkészülnek."], ["Kell időpontot foglalnom?", "Nyitvatartási időben időpont nélkül is behozhatod a ruhát, de ha biztosra szeretnél menni, foglalj időpontot online vagy telefonon."]],
    cta: "Időpontot foglalok", ctaHref: "/#idopont", keys: ["igazitas", "igazit", "javitas", "javit", "felhajtas", "szukites", "alakitas"] },
  { slug: "ajandekkartya", name: "Ajándékkártya", chip: "Ajándékkártya", hot: true, eyebrow: "Meglepetés",
    photo: "8Itt096HFQA0HT3NX6dYMC0PHcM.jpg", alt: "In My Style ajándékkártya",
    title: "Ajándékkártya nőknek – In My Style, Budapest",
    desc: "In My Style ajándékkártya szabadon választható összeggel: bármelyik szolgáltatásunkra beváltható, 6 hónapig érvényes, és postán is elküldjük.",
    h1: "In My Style ajándékkártya",
    lead: "Lepd meg az ünnepeltet egy élménnyel: az ajándékkártya szabadon választható összegű, és bármelyik szolgáltatásunkra beváltható.",
    short: "Szabadon választható összegű ajándékkártya, amely bármelyik szolgáltatásunkra beváltható.",
    body: ["Az ajándékkártyával a megajándékozott maga dönti el, mire vágyik: egy rá szabott ruhára, egy darabra a kollekcióból, vagy éppen stílustanácsadásra.", "Beváltható többek között privát shoppingra, egyéni ruhatervezésre és ruharendelésre, kapszulagardrób kialakítására, stylisttal közös vásárlásra és stíluscoachingra is."],
    points: ["Szabadon választható összeg", "Bármelyik szolgáltatásunkra beváltható", "6 hónapig érvényes", "A szalonban, telefonon vagy e-mailben rendelhető", "Postán is elküldjük"],
    steps: [["Megrendeled", "A szalonban, telefonon vagy e-mailben, a kívánt összeggel."], ["Átveszed vagy elküldjük", "Személyesen átveheted, vagy postán elküldjük."], ["Az ünnepelt beváltja", "Időpontot foglal, és kiválasztja, mire szeretné felhasználni."]],
    faq: [["Meddig érvényes az ajándékkártya?", "Az ajándékkártya a kiállítástól számított 6 hónapig váltható be."], ["Mekkora összegről szólhat?", "Az összeget te határozod meg: az ajándékkártya szabadon választható összegű."], ["Mire váltható be?", "Bármelyik szolgáltatásunkra: egyedi ruhára, a kollekció darabjaira, igazításra vagy stílustanácsadásra is."]],
    cta: "Ajándékkártyát kérek", keys: ["ajandekkartya", "ajandekutalvany", "utalvany", "ajandek"] },
  { slug: "szulinap", name: "Szülinap az In My Style-ban", chip: "Szülinap az In My Style-ban", eyebrow: "Ünneplés a szalonban",
    photo: "s0kyJSUrJ3nebAMkxarE4o4a4.jpg", alt: "Születésnapi ünneplés tortával az In My Style szalonban",
    title: "Születésnapi élmény nőknek Budapesten – Szülinap az In My Style-ban",
    desc: "Ünnepeld a születésnapod stílusosan az In My Style szalonban: ünnepi dekor, mini catering, személyre szabott ruhák, tanácsadás és egyedi programok igény szerint.",
    h1: "Születésnapi élmény az In My Style-ban",
    lead: "Tedd felejthetetlenné a szülinapod, vagy ajándékozz stílusos ünneplést az In My Style-ban!",
    short: "Stílusos születésnapi ünneplés a szalonban, barátnőkkel, ünnepi hangulatban.",
    body: ["Hozd el a barátnőidet, és ünnepeljetek a szalonban: ünnepi dekorral és mini cateringgel készülünk, közben pedig ruhákat próbálhattok, és stílustanácsokat is kaptok.", "A programot veled együtt állítjuk össze, így az alkalom valóban az ünnepeltről szól. Ajándéknak is különleges választás."],
    points: ["VIP tagság kedvezményekkel", "Ünnepi dekor és hangulat, mini catering", "Személyre szabott ruhák", "Tanácsadás, coaching", "Egyedi programok igény szerint"],
    steps: [["Egyeztetünk", "Megbeszéljük az időpontot, a létszámot és az elképzeléseidet."], ["Összeállítjuk a programot", "Az ünnepelt ízléséhez igazítjuk a dekort és a programot."], ["Ünnepeltek", "A szalon azon az alkalmon csak a tiétek."]],
    faq: [["Ajándékba is adható?", "Igen, a születésnapi élmény ajándékként is megrendelhető, akár ajándékkártyával együtt."], ["Mennyibe kerül?", "Az ár a létszámtól és a kért programtól függ, ezért egyeztetés után adunk személyre szabott ajánlatot."], ["Hogyan foglalhatok?", "Kérj visszahívást az oldal alján, vagy hívj minket, és egyeztetünk időpontot."]],
    cta: "Érdeklődöm", keys: ["szulinap", "szuletesnap", "szulinapi", "szuletesnapi", "unneples", "buli"] },
  { slug: "kapszulagardrob", name: "Kapszulagardrób", chip: "Kapszulagardrób", eyebrow: "Kevesebb, de jobb",
    photo: "framer-kapszulagardrob-workshop.jpg", remote: "https://framerusercontent.com/images/dDYDXKqf8vWHSHrUCLBiPKPN70.jpg", fallback: "feher-megkotos-ingruha-szalon.jpg", alt: "Kapszulagardrób: rendezett gardrób és stílustanácsadás",
    title: "Kapszulagardrób kialakítása Budapesten – In My Style",
    desc: "Kapszulagardrób kialakítása személyre szabottan: egymással jól variálható, az alkatodhoz és az életviteledhez illő darabok, igény szerint méretre rendelve.",
    h1: "Kapszulagardrób kialakítása",
    lead: "Kevesebb, de egymással jól variálható darab: olyan ruhatár, amelyből reggelente könnyű választani.",
    short: "Egymással jól variálható, hozzád illő darabokból álló ruhatár összeállítása.",
    body: ["A kapszulagardrób néhány gondosan összeválogatott, egymáshoz illő darabból áll, amelyekből sokféle öltözet állítható össze — a hétköznapokra és az alkalmakra egyaránt.", "Közösen átnézzük, mire van szükséged, milyen színek és fazonok állnak jól neked, majd összeállítjuk a ruhatárad alapjait. A hiányzó darabokat a kollekcióból választhatod ki, vagy méretre is megrendelheted."],
    points: ["Az alkatodhoz és az életviteledhez igazítva", "Egymással jól variálható színek és fazonok", "Darabok a kollekcióból vagy méretre rendelve", "Ajándékkártyával is igénybe vehető"],
    steps: [["Beszélgetés", "Megismerjük a stílusodat, a mindennapjaidat és azt, amire vágysz."], ["Összeállítás", "Kiválasztjuk a ruhatárad alapdarabjait és a hozzájuk illő színeket."], ["Megvalósítás", "A hiányzó darabokat a kollekcióból vagy méretre készítve kapod meg."]],
    faq: [["Mi az a kapszulagardrób?", "Kevés, de jól kombinálható ruhadarabból álló ruhatár, amelyből sokféle öltözet állítható össze."], ["Mennyibe kerül?", "Az ár attól függ, mennyi és milyen darabra van szükséged, ezért egyeztetés után adunk személyre szabott ajánlatot."], ["Csoportosan is foglalkoztok vele?", "Igen, alkalmanként kapszulagardrób-építő workshopot is tartunk; az aktuális időpontokról a Facebook-oldalunkon adunk hírt."]],
    cta: "Érdeklődöm", keys: ["kapszulagardrob", "kapszula", "gardrob", "ruhatar"] },
  { slug: "stilustanacsadas", name: "Stílustanácsadás, stíluscoaching", chip: "Stílustanácsadás, stílus-coaching", eyebrow: "Találd meg a saját stílusod",
    photo: "WQtmGfSVqR8hXQLZOI29RINwPU.jpg", alt: "Mitterer Szilvia és vendége az In My Style szalonban",
    title: "Stílustanácsadás és stíluscoaching nőknek Budapesten – In My Style",
    desc: "Személyes stílustanácsadás és stíluscoaching Budán: megtaláljuk a hozzád illő színeket és fazonokat. Privát shopping és vásárlás stylisttal is.",
    h1: "Stílustanácsadás és stíluscoaching",
    lead: "Segítünk megtalálni azokat a színeket és fazonokat, amelyekben igazán önmagad lehetsz.",
    short: "Személyes tanácsadás az alkatodhoz és az egyéniségedhez illő színekről és fazonokról.",
    body: ["A jó stílus nem a trendekről szól, hanem arról, hogy a ruháid illenek hozzád: az alkatodhoz, a munkádhoz és az egyéniségedhez. Egy személyes beszélgetésen végigvesszük, mi áll jól neked, és mit érdemes elkerülnöd.", "Kérheted privát shoppingként is a szalonban, vagy stylisttal közös vásárlásként. Sportos elegancia, kényelem és nőiesség — valódi nőknek, valódi nőktől."],
    points: ["Személyes, kötetlen beszélgetés a szalonban", "Hozzád illő színek és fazonok", "Privát shopping és vásárlás stylisttal", "Ajándékkártyával is igénybe vehető"],
    steps: [["Időpontot foglalsz", "Online, telefonon vagy üzenetben."], ["Személyes tanácsadás", "Megnézzük, mely színek, fazonok és anyagok emelik ki az adottságaidat."], ["Kézzelfogható eredmény", "Tudni fogod, mit keress, és mit hagyj a boltban."]],
    faq: [["Kinek ajánljátok?", "Mindenkinek, aki bizonytalan abban, mi áll jól neki, vagy megújítaná a megjelenését."], ["Mennyibe kerül?", "Az ár a kért szolgáltatástól függ, ezért egyeztetés után adunk személyre szabott ajánlatot. A körülbelül 30 perces konzultáció díjmentes."], ["Adható ajándékba?", "Igen, a stílustanácsadás ajándékkártyával is igénybe vehető."]],
    cta: "Érdeklődöm", keys: ["stilustanacsadas", "stilus", "tanacsadas", "coaching", "stiluscoaching", "stylist", "privat", "shopping"] },
  { slug: "workshop", name: "Workshopszervezés", chip: "Workshopszervezés", eyebrow: "Közösségi élmény",
    photo: "npAcJL2BvKL0vi51wMBNg1Ozks.png", alt: "Az In My Style szalon belső tere a II. kerületi Kapás utcában",
    title: "Stílus- és kapszulagardrób-workshop Budapesten – In My Style",
    desc: "Stílus- és kapszulagardrób-építő workshopok az In My Style szalonban: baráti társaságoknak, közösségeknek és csapatoknak, egyeztetett időpontban és programmal.",
    h1: "Workshopok a szalonban",
    lead: "Stílusról, színekről és ruhatárépítésről — jó társaságban, kötetlen hangulatban.",
    short: "Stílus- és kapszulagardrób-építő workshopok baráti társaságoknak és közösségeknek.",
    body: ["Workshopjainkon közösen járjuk körül, hogyan építhető fel egy jól működő ruhatár, és ki milyen színekben, fazonokban érzi jól magát. Tartottunk már nőnapi kapszulagardrób-építő workshopot is.", "A témát, az időpontot és a programot előre egyeztetjük, így baráti társaságnak, közösségnek vagy munkahelyi csapatnak is személyre szabott alkalmat tudunk szervezni."],
    points: ["Stílus- és kapszulagardrób-témák", "Egyeztetett időpont és program", "Baráti társaságoknak, közösségeknek, csapatoknak", "A szalon hangulatos terében, a II. kerületben"],
    steps: [["Megkeresel minket", "Elmondod, milyen alkalomra és kiknek szervezed."], ["Közös tervezés", "Egyeztetjük a témát, az időpontot és a programot."], ["Workshop", "Kötetlen, tartalmas alkalom a szalonban."]],
    faq: [["Hányan vehetünk részt?", "A létszámot a szalon adottságaihoz igazítjuk; a részleteket egyeztetéskor beszéljük meg."], ["Mennyibe kerül?", "Az ár a létszámtól és a programtól függ, ezért egyeztetés után adunk személyre szabott ajánlatot."], ["Hol találom a nyílt alkalmakat?", "A meghirdetett workshopokról a Facebook-oldalunkon adunk hírt."]],
    cta: "Érdeklődöm", keys: ["workshop", "workshopszervezes", "eloadas", "csapatepito", "nonap"] },
  { slug: "pop-up", name: "Pop-up: márkák bemutatkozása", chip: "Pop-up: profilunkba illő márkák bemutatkozása", eyebrow: "Együttműködés",
    photo: "iNWNifDODcXnW2dA6cTeYSwOmWc.jpg", alt: "Mitterer Szilvia saját tervezésű kék szettben",
    title: "Pop-up megjelenés hazai márkáknak Budán – In My Style",
    desc: "Pop-up lehetőség a profilunkba illő márkáknak az In My Style II. kerületi szalonjában: mutatkozz be vásárlóinknak egyeztetett időpontban.",
    h1: "Pop-up: profilunkba illő márkák bemutatkozása",
    lead: "Helyet adunk azoknak a márkáknak, amelyek illenek az In My Style világához, és amelyeket szívesen ajánlunk a vendégeinknek.",
    short: "Bemutatkozási lehetőség a szalonban a profilunkba illő márkáknak.",
    body: ["Vendégeink az igényes, nőies, egyedi dolgokat keresik — ezért szívesen látunk olyan kiegészítő-, ékszer-, táska- vagy szépségmárkákat, amelyek jól kiegészítik a kínálatunkat.", "A pop-up megjelenés részleteit — az időpontot, az időtartamot és a feltételeket — minden esetben személyesen egyeztetjük. Rendezvényeken, divatbemutatókon magunk is rendszeresen megjelenünk pop-up store-ral."],
    points: ["Az In My Style profiljába illő márkáknak", "Bemutatkozás a szalon vendégkörének", "Egyeztetett időpont és feltételek", "Budán, a II. kerületben"],
    steps: [["Bemutatkozol", "Írd meg vagy mondd el, mivel foglalkozol, és mit mutatnál be."], ["Egyeztetünk", "Megbeszéljük, illik-e a profilunkba, és mikor, milyen formában valósulhat meg."], ["Pop-up a szalonban", "A megbeszélt időpontban bemutatkozol a vendégeinknek."]],
    faq: [["Milyen márkák jelentkezhetnek?", "Olyanok, amelyek minőségben és stílusban illenek az In My Style-hoz, és kiegészítik a kínálatunkat."], ["Mik a feltételek?", "A feltételeket márkánként, személyes egyeztetés alapján határozzuk meg."], ["Hogyan jelentkezhetek?", "Kérj visszahívást az oldal alján, vagy írj nekünk e-mailben."]],
    cta: "Jelentkezem", keys: ["popup", "pop", "marka", "markak", "bemutatkozas", "egyuttmukodes"] },
  { slug: "ruha-utankeszites", name: "Kedvenc ruha utánkészítése", chip: "Kedvenc hozott ruha utánkészítése", eyebrow: "A kedvenced újra",
    photo: "gAkLhMVLrb8Lomuc2uiJ202qjcY.jpg", alt: "Méretre készült fehér alkalmi ruha",
    title: "Kedvenc ruha lemásolása, utánkészítése Budapesten – In My Style",
    desc: "Hozd el a kedvenc ruhádat, és elkészítjük a mását a te méretedre: új anyagból, új színben, az eredeti jól bevált szabásával. Budán, a II. kerületben.",
    h1: "Kedvenc ruhád utánkészítése",
    lead: "Van egy darab, amely tökéletesen áll, de már megkopott, vagy más színben is szeretnéd? Elkészítjük a mását.",
    short: "A jól bevált kedvenc darabod mását elkészítjük új anyagból, a te méretedre.",
    body: ["Hozd el a kedvenc ruhádat: a szabását alapul véve, a te méretedre készítjük el újra — akár más anyagból, más színben vagy apró változtatásokkal, például más ujjhosszal vagy gallérral.", "Az anyagot közösen választjuk ki, a kész darabot pedig felpróbálod, és ha szükséges, finomítunk rajta."],
    points: ["A hozott ruha szabása alapján", "Új anyagból, választott színben", "Kérésre apró változtatásokkal", "Próbával és finomhangolással", "Jellemzően 1–2 hét alatt elkészül"],
    steps: [["Elhozod a kedvencedet", "Megnézzük a szabását, és megbeszéljük, mit változtatnál rajta."], ["Anyagválasztás és méretvétel", "Közösen választunk anyagot, és pontos méretet veszünk."], ["Próba és átvétel", "Felpróbálod az elkészült darabot, és ha kell, finomhangoljuk."]],
    faq: [["Bármilyen ruhát le tudtok másolni?", "A legtöbb darabot igen; a konzultáción megnézzük a ruhát, és megmondjuk, mi valósítható meg."], ["Megsérül közben az eredeti ruha?", "Nem, az eredeti darabot nem bontjuk szét: a szabását mintaként használjuk."], ["Mennyibe kerül?", "Az ár a modelltől és az anyagtól függ, ezért a pontos árat a díjmentes konzultáción adjuk meg."]],
    cta: "Ajánlatot kérek", keys: ["utankeszites", "lemasolas", "lemasol", "masolat", "kedvenc", "hozott"] },
];
const serviceUrl = (s) => `/szolgaltatasok/${s.slug}/`;
/* A Framer-oldalról átvett fotó: ha még nincs a tárolóban, a build letölti; ha nem sikerül, a tartalék kép jelenik meg. */
for (const s of SERVICES) {
  if (s.remote && !fs.existsSync(path.join(PHOTO_DIR, s.photo))) {
    try { const r = await fetch(s.remote); if (!r.ok) throw new Error("HTTP " + r.status); fs.writeFileSync(path.join(PHOTO_DIR, s.photo), Buffer.from(await r.arrayBuffer())); }
    catch (e) { console.warn(`Figyelmeztetés: a(z) ${s.photo} nem tölthető le (${e.message}), a tartalék képet használom.`); }
  }
  if (!fs.existsSync(path.join(PHOTO_DIR, s.photo)) && s.fallback) s.photo = s.fallback;
  await preparePhoto(s.photo);
}
const servicePhoto = (s) => slot(`szolg-${s.slug}`, s.photo, `Szolgáltatások – ${s.name} (saját oldal és a Szolgáltatások gyűjtőoldal)`);
const serviceChips = (current) => `<div class="extras"><span>${current ? "További szolgáltatások:" : "További szolgáltatások:"}</span>${SERVICES.filter((s) => s !== current && (current || !s.core)).map((s) => `<a class="chip${s.hot && !current ? " chip-hot" : ""}" href="${serviceUrl(s)}">${esc(s.chip)}</a>`).join("")}</div>`;


/* ---------------- súgó (automatikus válaszok) és sütisáv ---------------- */
const HELP = [
  { id: "udvozles", q: "Szia!", k: ["szia", "hello", "hali", "jo napot", "jonapot", "udv", "csokolom", "hey", "hi"], small: true,
    a: "Szia! Az In My Style súgója vagyok. Kérdezz bátran az árakról, az átfutásról, a nyitvatartásról vagy bármelyik termékünkről, és ha kell, oda is viszlek a megfelelő oldalra." },
  { id: "koszonet", q: "Köszönöm!", k: ["koszonom", "koszi", "koszke", "kosz", "thx", "koszonjuk", "szuper", "remek", "rendben", "oke"], small: true,
    a: "Szívesen! Ha bármi más kérdésed van, itt vagyok. Szilviát személyesen is elérheted Messengeren, WhatsAppon vagy telefonon." },
  { id: "arak", q: "Mennyibe kerül?", k: ["ar", "ara", "arak", "mennyibe", "kerul", "koltseg", "dij", "forint", "ft", "draga", "olcso", "arajanlat", "arlista"],
    a: "Az egyedi darabok ára a modelltől és az anyagtól függ, ezért a pontos árat a díjmentes konzultáción adjuk meg. Az igazítás 3 500 Ft-tól kérhető, a kész darabok árát pedig a termékoldalakon találod.",
    cta: ["Ajánlatot kérek", "/#ajanlatkeres"] },
  { id: "atfutas", q: "Mennyi idő alatt készül el?", k: ["ido", "idot", "meddig", "atfutas", "hatarido", "het", "hetet", "napot", "surgos", "gyors", "gyorsan", "elkeszul"],
    a: "Egy egyedi darab jellemzően 1–2 hét alatt készül el, egy igazítás 1–3 nap alatt. Sürgős esetben felár ellenében gyorsabban is vállaljuk; ennek mértéke a megrendeléstől függ." },
  { id: "nyitvatartas", q: "Hol vagytok, mikor vagytok nyitva?", k: ["nyitva", "nyitvatartas", "nyit", "zar", "zarva", "cim", "cimetek", "hol", "kapas", "hetfo", "kedd", "szerda", "csutortok", "pentek", "szombat", "vasarnap", "parkol", "parkolo", "parkolas", "megkozelit", "akadalymentes", "terkep", "utvonal", "buda", "metro", "villamos", "batthyany", "szalon", "uzlet", "bolt"],
    a: `Szalonunk a II. kerületben van: ${SITE.address}. Nyitvatartás: kedd–csütörtök 10–18, péntek 10–16, szombaton egyeztetés szerint, hétfőn zárva. Parkolni az utcán, a szalon előtt és a környéken lehet. A bejárat nem akadálymentes.`,
    cta: ["Útvonaltervezés", SITE.maps] },
  { id: "idopont", q: "Hogyan foglalhatok időpontot?", k: ["idopont", "idopontot", "foglal", "foglalas", "bejelentkez", "konzultacio", "talalkoz", "calendly", "bejon", "bemenni", "eljonni", "meretvetel"],
    a: "A körülbelül 30 perces konzultáció és a méretvétel díjmentes. Foglalhatsz online, hívhatsz minket, vagy írhatsz Messengeren. Nyitvatartási időben bejelentkezés nélkül is betérhetsz, de foglalással biztosan ráérünk.",
    cta: ["Online időpontfoglalás", "/#idopont"] },
  { id: "igazitas", q: "Vállaltok igazítást, javítást?", k: ["igazit", "igazitas", "javit", "javitas", "felhajt", "cipzar", "szukit", "bovit", "rovidit", "atalakit", "atalakitas", "szakad", "gomb", "foltoz", "varrat"],
    a: "Igen. Méretre igazítjuk és megjavítjuk a kedvenc darabjaidat: az igazítás 3 500 Ft-tól kérhető, és jellemzően 1–3 nap alatt elkészül. Hozd be a ruhát a szalonba, és helyben megbeszéljük a teendőket.",
    cta: ["Igazítás részletei", "/#igazitas"] },
  { id: "anyag", q: "Hozhatok saját anyagot?", k: ["anyag", "anyagot", "hozott", "szovet", "textil", "pamut", "selyem", "gyapju", "anyagminta"],
    a: "Igen, előzetes egyeztetés után, ha az anyag kifogástalan állapotú. A szalonban emellett nagy anyagválasztékból is választhatsz." },
  { id: "fizetes", q: "Kell előleg? Hogyan fizethetek?", k: ["eloleg", "fizet", "fizetes", "kartya", "keszpenz", "utal", "utalas", "bankkartya", "szep"],
    a: "Egyedi rendelésnél a vételár 50%-át kérjük előlegként, a fennmaradó részt átvételkor. Fizethetsz készpénzzel, bankkártyával vagy átutalással." },
  { id: "tavoli", q: "Rendelhetek úgy is, hogy nem megyek be?", k: ["tavol", "tavolrol", "online", "videk", "videkrol", "kulfold", "meretem", "mereteim", "megadni", "elkuld", "kuldeni"],
    a: "Igen, a méreteidet távolról is leadhatod. Minden ügyfelünk méreteit megőrizzük, így a következő rendelésnél már nem kell újra mérni. Ha az átvétel után igazítani kell valamit, díjtalanul elvégezzük.",
    cta: ["Méreteim megadása", "/#ajanlatkeres"] },
  { id: "alkat", q: "Nehezen találok jó méretet. Tudtok segíteni?", k: ["meret", "meretben", "molett", "telt", "teltebb", "plus", "size", "vekony", "alacsony", "alkat", "alkatom", "passzol"],
    a: "Pontosan ebben vagyunk erősek: minden egyedi darab a te méreteidre készül, így alkattól függetlenül jól fog állni. A kész kollekció darabjai fix méretűek, de ha valamelyik nem a te méreted, egyedi méretben is elkészítjük." },
  { id: "ajandek", q: "Van ajándékkártya?", k: ["ajandek", "ajandekkartya", "utalvany", "voucher", "meglepetes", "szuletesnap", "nevnap", "karacsony", "ajandekoz", "anyanak", "felesegemnek", "baratnomnek"],
    a: "Igen, szabadon választható összeggel, 6 hónapig érvényes. Megvásárolhatod a szalonban, vagy megrendelheted telefonon, illetve e-mailben átutalással, és postán is elküldjük.",
    cta: ["Ajándékkártya", "/#ajandekutalvany"] },
  { id: "estelyi", q: "Készítetek estélyi vagy menyasszonyi ruhát?", k: ["estelyi", "menyasszony", "menyasszonyi", "eskuvo", "eskuvoi", "gala", "ballag", "ballagas", "rendezveny"],
    a: "Estélyi és menyasszonyi ruhát nem vállalunk. Elegáns alkalmi darabokat, például esküvői vendégruhát, ballagásra vagy céges rendezvényre szánt kosztümöt viszont szívesen készítünk." },
  { id: "ferfi", q: "Férfiaknak is készítetek?", k: ["ferfi", "ferfiaknak", "ferj", "pasi", "oltony"],
    a: "Jelenleg csak női ruhákat készítünk. Ajándékkártyát viszont bárki vásárolhat a hölgyeknek." },
  { id: "kedvezmeny", q: "Van most kedvezmény?", k: ["kedvezmeny", "akcio", "akcios", "kupon", "hirlevel", "olcsobb", "kiarusitas", "sale", "torzsvasarlo"],
    a: "Hírlevél-feliratkozáskor 10% kedvezményt adunk, törzsvásárlóinknak pedig külön kedvezmény jár. Szezonvégi kiárusításunk darabjait az Akció oldalon találod.",
    cta: ["Akciós darabok", "/akcio/"] },
  { id: "stilus", q: "Segítetek a stílusom megtalálásában?", k: ["stilus", "stilustanacs", "tanacs", "tanacsadas", "ruhatar", "gardrob", "kapszula", "osszeallit", "szinek", "divat", "kombinal"],
    a: "Igen. Stílustanácsadást és ruhatár-összeállítást is vállalunk: a konzultáción átbeszéljük, milyen fazonok és színek állnak jól neked, és mit érdemes a ruhatáradba tervezni.",
    cta: ["Időpontot foglalok", "/#idopont"] },
  { id: "rolunk", q: "Kik vagytok?", k: ["rolunk", "kik", "szilvia", "mitterer", "tulajdonos", "tortenet", "miota", "csapat"],
    a: "Az In My Style 2019 óta működik Buda szívében, a II. kerületben: exkluzív ruhaüzlet és méretes szabóság a 35 év feletti nőknek, a sportos elegancia jegyében. Az ügyfeleket személyesen Mitterer Szilvia fogadja.",
    cta: ["Rólunk", "/#rolunk"] },
  { id: "velemenyek", q: "Mit mondanak rólatok a vásárlók?", k: ["velemeny", "velemenyek", "ertekeles", "ertekelesek", "ajanljak", "referencia", "tapasztalat", "csillag"],
    a: `A Facebookon ${SITE.fbRating.percent}% ajánl minket ${SITE.fbRating.count} értékelés alapján, az oldalon pedig vásárlóink saját szavaival is olvashatsz a tapasztalataikról.`,
    cta: ["Vélemények", "/#velemenyek"] },
  { id: "kapcsolat", q: "Hogyan érhetlek el személyesen?", k: ["kapcsolat", "telefon", "telefonszam", "hivni", "hivas", "email", "mail", "messenger", "whatsapp", "irni", "uzenet", "ember", "szemelyesen", "beszelni", "elerhetoseg", "beszel", "valakivel", "szilviaval", "ugyintezo", "elado"],
    a: `Hívj minket a ${SITE.phone} számon, vagy írj Messengeren, WhatsAppon, illetve e-mailben. Az alsó gombokkal egy kattintással elérsz minket.`,
    cta: ["Kapcsolat", "/#kapcsolat"] },
];
const CAT_SYN = {
  "unnepi-kollekcio": ["ünnepi", "karácsonyi", "karácsony", "szilveszter", "xmas", "ünnep"], "limitalt-darabok": ["limitált", "limitált darab", "belga", "kis széria"],
  "ing": ["ing", "ingek", "inget", "ingem", "blúz", "blúzok", "blúzt", "felső"], "ing-ruha": ["ingruha", "ingruhák", "ingruhát", "ing ruha"],
  "blezer": ["blézer", "blézerek", "blézert", "zakó", "zakók", "kosztüm", "kiskabát"], "nadragok": ["nadrág", "nadrágok", "nadrágot", "pantalló", "szövetnadrág"],
  "szoknyak": ["szoknya", "szoknyák", "szoknyát", "ceruzaszoknya"], "mellenyek": ["mellény", "mellények", "mellényt"],
  "alkalmi-ruhak": ["alkalmi", "ünnepi", "koktélruha", "overál"], "ruhak": ["ruha", "ruhák", "ruhát", "aktuális", "újdonság", "újdonságok", "friss", "készleten"],
  "kabatok": ["kabát", "kabátok", "kabátot", "dzseki", "bőrdzseki", "trencs"], "ovek": ["öv", "övek", "övet", "bőröv"],
  "salak": ["sál", "sálak", "sálat"], "kendok": ["kendő", "kendők", "kendőt", "selyemkendő", "fejkendő"],
  "sajat-markas-taskak": ["vászontáska", "vászontáskák"], "taskak": ["táska", "táskák", "táskát", "kézitáska", "retikül"],
};
const HELP_PAGES = [
  ["In My Style Dress Club", "/dress-club/", ["dress", "club", "dressclub", "klub", "klubtag", "kolcsonzes", "kolcsonoz", "berles", "berelheto", "alkalmi ruha kolcsonzes", "gardrob kozosseg"]],
  ["Szolgáltatások", "/szolgaltatasok/", ["szolgaltatas", "szolgaltatasok", "szolgaltatasaink"]],
  ...SERVICES.map((sv) => [sv.name, serviceUrl(sv), sv.keys]),
  ["Kollekció", "/kollekcio/", ["kollekcio", "termekek", "kinalat", "katalogus", "vasarol", "vasarlas", "shop", "webshop", "osszes"]],
  ["Tervezd meg a ruhád", "/tervezd-meg/", ["tervez", "tervezes", "ruhatervezo", "megtervez", "osszeallit", "konfigur"]],
  ["Lookbook", "/lookbook/", ["lookbook", "inspiracio", "galeria", "kepek", "fotok"]],
  ["Kedvenceim", "/kedvencek/", ["kedvenc", "kedvenceim", "mentett", "kivalasztott"]],
  ["Akciós darabok", "/akcio/", ["akcio", "akcios", "kiarusitas", "sale", "lealazott"]],
  ["Időpontfoglalás", "/#idopont", ["idopont", "idopontfoglalas", "foglalas", "calendly", "naptar"]],
  ["Ajánlatkérés", "/#ajanlatkeres", ["ajanlat", "ajanlatkeres", "arajanlat", "rendeles", "megrendel", "visszahivas"]],
  ["Kapcsolat", "/#kapcsolat", ["kapcsolat", "elerhetoseg", "terkep"]],
  ["Rólunk", "/#rolunk", ["rolunk", "bemutatkozas"]],
  ["Vélemények", "/#velemenyek", ["velemeny", "velemenyek", "ertekeles", "ertekelesek", "referencia"]],
  ["Gyakori kérdések", "/#gyik", ["gyik", "kerdesek", "gyakori"]],
  ["Így készül a ruhád", "/#folyamat", ["folyamat", "lepesek", "menete"]],
  ["Igazítás és javítás", "/#igazitas", ["igazitas", "javitas"]],
  ["Ajándékkártya", "/#ajandekutalvany", ["ajandekkartya", "utalvany"]],
  ["Adatkezelési tájékoztató", "/adatkezelesi-tajekoztato/", ["adatkezeles", "adatvedelem", "gdpr", "suti", "impresszum"]],
];
const norm = (t) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const words = (t) => norm(t).split(/[^a-z0-9]+/).filter((w) => w.length > 1);
function helpData() {
  const thumb = (f) => { const w = f.replace(/\.(jpe?g|png)$/i, ".webp"); return "/assets/photos/" + (w !== f && fs.existsSync(path.join(ROOT, "assets/photos", w)) ? w : f); };
  return {
    faq: HELP.map((h) => ({ id: h.id, q: h.q, a: h.a, k: h.k.map(norm), cta: h.cta || null, small: !!h.small })),
    /* a kategórianév általános szavai („darabok”, „kollekció”) önmagukban ne vigyenek kategóriába */
    cats: CATEGORIES.map((c) => ({ id: c.slug, n: c.name, u: catUrl(c), k: [...new Set([...words(c.name).filter((w) => !["darab", "darabok", "kollekcio"].includes(w)), ...(CAT_SYN[c.slug] || []).map(norm)])] })),
    prods: PRODUCTS.map((p) => { const c = catBySlug[p.category]; return { s: p.slug, n: p.name, u: prodUrl(p), c: p.category, cn: c ? c.name : "", p: priceParts(p.price).now, img: thumb(p.photos[0]), k: [...new Set(words(p.name))] }; }),
    pages: HELP_PAGES.map(([n, u, k]) => ({ n, u, k })),
  };
}

const HELP_JSON = JSON.stringify(helpData());
const HELP_V = crypto.createHash("md5").update(HELP_JSON).digest("hex").slice(0, 8);

function helpWidget() {
  return `<div class="help" data-help data-src="/js/help-data.json?v=${HELP_V}">
  <button type="button" class="help-fab" aria-expanded="false" aria-controls="help-panel" data-help-toggle>${I.help}<span>Segítség</span></button>
  <section class="help-panel" id="help-panel" role="dialog" aria-modal="false" aria-labelledby="help-title" hidden>
    <header class="help-head">
      <img src="/assets/icons/apple-touch-icon.png" alt="" width="36" height="36">
      <div><b id="help-title">In My Style</b><span>Azonnali válaszok a leggyakoribb kérdésekre</span></div>
      <button type="button" class="help-close" aria-label="Súgó bezárása" data-help-toggle>${I.close}</button>
    </header>
    <div class="help-log" aria-live="polite" data-help-log>
      <div class="help-msg bot">Szia! Miben segíthetek? Kérdezz bármit, például: „Mennyibe kerül egy blézer?”, „Mutasd az ingeket” vagy „Hol tudok parkolni?”</div>
    </div>
    <div class="help-chips" data-help-chips>${HELP.filter((h) => !h.small).slice(0, 8).map((h) => `<button type="button" class="chip" data-help-q="${h.id}">${esc(h.q)}</button>`).join("")}</div>
    <form class="help-form" data-help-form>
      <label class="sr-only" for="help-input">Kérdésed</label>
      <input id="help-input" type="text" placeholder="Írd be a kérdésed…" autocomplete="off" maxlength="200">
      <button type="submit" aria-label="Küldés">${I.send}</button>
    </form>
    <div class="help-actions">
      <a href="${SITE.messenger}" target="_blank" rel="noopener">${I.messenger}Messenger</a>
      <a href="${SITE.whatsapp}" target="_blank" rel="noopener">${I.whatsapp}WhatsApp</a>
      <a href="${SITE.phoneHref}">${I.phone}Hívás</a>
    </div>
  </section>
</div>`;
}

function consentBanner() {
  return `<div class="cookie-bar" role="dialog" aria-live="polite" aria-label="Sütibeállítások" data-consent hidden>
  <p>Sütiket használunk, hogy mérjük az oldal látogatottságát és hirdetéseink hatékonyságát. A mérés csak a hozzájárulásoddal indul el, és a döntésedet bármikor megváltoztathatod. <a href="/adatkezelesi-tajekoztato/#sutik">Részletek</a></p>
  <div class="cookie-bar-actions"><button type="button" class="btn btn-outline" data-consent-choice="denied">Elutasítom</button><button type="button" class="btn btn-dark" data-consent-choice="granted">Elfogadom</button></div>
</div>`;
}

/* ---------------- JSON-LD ---------------- */
const businessLd = {
  "@context": "https://schema.org",
  "@type": "ClothingStore",
  "@id": SITE.url + "/#szalon",
  name: "In My Style",
  description: "Méretes szabóság és exkluzív ruhaüzlet 35 év feletti nőknek Budapest II. kerületében: egyedi méretre készülő női ruhák, válogatott kollekció, igazítás és javítás.",
  foundingDate: "2019",
  areaServed: { "@type": "City", name: "Budapest" },
  paymentAccepted: "Készpénz, bankkártya, átutalás",
  currenciesAccepted: "HUF",
  knowsLanguage: "hu",
  url: SITE.url + "/",
  image: SITE.url + "/assets/photos/" + slot("fooldal-nyitokep", "hero-szilvia-2.jpg", "Főoldal – nyitókép (legfelül, teljes szélességben)"),
  logo: SITE.url + "/assets/logo/in-my-style-logo.png",
  telephone: "+36203202996",
  email: SITE.email,
  address: { "@type": "PostalAddress", streetAddress: SITE.street, addressLocality: SITE.city, postalCode: SITE.zip, addressCountry: "HU" },
  geo: { "@type": "GeoCoordinates", latitude: SITE.geo.lat, longitude: SITE.geo.lng },
  openingHoursSpecification: [
    { "@type": "OpeningHoursSpecification", dayOfWeek: ["Tuesday", "Wednesday", "Thursday"], opens: "10:00", closes: "18:00" },
    { "@type": "OpeningHoursSpecification", dayOfWeek: "Friday", opens: "10:00", closes: "16:00" },
  ],
  sameAs: [SITE.facebook, SITE.instagram],
  founder: { "@type": "Person", name: "Mitterer Szilvia" },
};

function breadcrumbLd(items) {
  return { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map(([name, url], i) => ({ "@type": "ListItem", position: i + 1, name, item: SITE.url + url })) };
}
function breadcrumbHtml(items) {
  return `<nav class="breadcrumb" aria-label="Morzsamenü">${items.map(([name, url], i) => (i < items.length - 1 ? `<a href="${url}">${esc(name)}</a><span aria-hidden="true">/</span>` : `<span aria-current="page">${esc(name)}</span>`)).join("")}</nav>`;
}

/* ---------------- pages ---------------- */
function homePage() {
  /* Főoldali kiemeltek: elöl a táblázatban kiemelt darabok, utánuk a többi termék, összesen legfeljebb 12, oldalra lapozható sorban. */
  const featured = PRODUCTS.filter((p) => p.featured).concat(PRODUCTS.filter((p) => !p.featured && !/elfogy/i.test(p.badge || ""))).slice(0, 12);
  const steps = [
    [I.chat, "Konzultáció", "Elmondod az elképzelésed, megmutatod, ami inspirál."],
    [I.swatch, "Anyagválasztás", "Közösen kiválasztjuk a hozzád illő anyagot és színt."],
    [I.ruler, "Méretvétel", "Pontos méretet veszünk, hogy tökéletesen álljon."],
    [I.scissors, "Szabás és varrás", "Gondos munkával, a te alkatodra készül el a ruha."],
    [I.check, "Próba és igazítás", "Felpróbálod, és ha kell, finomhangoljuk."],
    [I.bag, "Átvétel", "A kész, rád szabott darab a tiéd."],
  ];
  const reviews = [
    ["V. Bernadett", "Néhány napja vettem át az első In My Style ruhámat, ami csodaszép lett. Szilvi rendkívül kedves és segítőkész! Szívből ajánlom minden hölgynek, aki egyedi, finom, nőies ruhatárra vágyik. Én biztosan visszatérő vásárló leszek!"],
    ["Sz. Krisztina", "Igazi nőtől, valódi nőknek, akiknek fontos, hogy hétköznapokon is csinosak legyenek. Ebben az üzletben a lelkes és pörgős Szilvivel nemcsak jól érezheted magad, hanem közben rátalálsz a saját stílusodra, ha eddig nem sikerült."],
    ["Cs. Anita", "Szilvi nagyon kedves, gyors, és nem utolsósorban remekül ért a munkájához! Végre egy hely, ahol nem kell utólag alakítani a ruhát ahhoz, hogy tökéletesen álljon rajtam! Csodaszép színek és fazonok! Szívből ajánlom mindenkinek!"],
  ];
  const gallery = ["Y4sAXNy1J7sbea58QacwT0D9O0.jpg", "1ZtdorXsHBKEc4bN2LHremaGBo.jpg", "upWGtveMvi615CIZmXjEm2wyQ4.jpg", "si9qbKa5ffmxJrftg6g3nZ7Uc.jpg", "PqalPo2E1o6IkCRlDFZGPw2KVeU.jpeg", "wq8ayEOnBljen6JcuzQavA5640.jpg"];
  const faqLd = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) };

  const body = `
<section class="hero" aria-labelledby="hero-cim">
  <div class="hero-media">${pic(slot("fooldal-nyitokep", "hero-szilvia-2.jpg", "Főoldal – nyitókép (legfelül, teljes szélességben)"), "Mitterer Szilvia, az In My Style alapítója, saját tervezésű sötétkék kosztümben", { eager: true })}</div>
  <div class="container">
    <div class="hero-inner">
      <div class="eyebrow">Budapest II. kerület · Kapás utca 45/B</div>
      <h1 id="hero-cim">Egyedi méretre készülő női ruhák <span class="script">rád szabva</span></h1>
      <p class="lead lead-first">Sportos elegancia, kényelem és nőiesség.</p>
      <p class="lead">Kész kollekció és egyedi készítés egy helyen: minden darabot a te alkatodra, a te ízlésed szerint készítünk, a konzultációtól az utolsó próbáig.</p>
      <div class="hero-actions">
        <a class="btn btn-light" href="#idopont">${I.calendar}Időpontot foglalok</a>
        <a class="btn btn-outline-light" href="#kollekcio">Kollekció megtekintése</a>
      </div>
      <div class="hero-proof">
        <div><b>100%</b><span>egyedi méretre</span></div>
        <div><b>1–2 hét</b><span>átfutási idő</span></div>
        <div><b>Díjmentes</b><span>konzultáció</span></div>
      </div>
    </div>
  </div>
  <a class="scroll-cue" href="#szolgaltatasok" aria-label="Tovább a tartalomhoz"></a>
</section>

${HOLIDAY_GIFT ? `<section class="gift-band" id="ajandekkartya" aria-labelledby="ajandek-cim">
  <div class="container gift-inner">
    <div class="gift-media">${pic(slot("fooldal-unnepi-ajandekkartya", "8Itt096HFQA0HT3NX6dYMC0PHcM.jpg", "Főoldal – Ünnepi ajándékkártya sáv (közvetlenül a nyitókép alatt)"), "In My Style ajándékkártya")}</div>
    <div class="gift-body">
      <div class="eyebrow">Ünnepi ajándékötlet</div>
      <h2 class="h2" id="ajandek-cim">Ajándékozz stílust az ünnepekre</h2>
      <p>Lepd meg szeretteidet egy In My Style ajándékkártyával: szabadon választható összeggel, bármelyik szolgáltatásunkra beváltható.</p>
      <div class="chips"><span class="chip">Szabadon választható összeg</span><span class="chip">6 hónapig érvényes</span><span class="chip">Postán is elküldjük</span></div>
      <div class="gift-actions"><a class="btn btn-light" href="#ajanlatkeres">Ajándékkártyát kérek</a><a class="btn btn-outline-light" href="${SITE.phoneHref}">${I.phone}Hívás</a></div>
    </div>
  </div>
</section>
` : ""}
<section class="trust" aria-label="Miért az In My Style?">
  <div class="container">
    <div class="trust-item">${I.ruler}<div><b>Pontos méretvétel</b><span>személyesen, a szalonban</span></div></div>
    <div class="trust-item">${I.needle}<div><b>Gondos kidolgozás</b><span>Szilvia személyes felügyeletével</span></div></div>
    <div class="trust-item">${I.check}<div><b>Próba és igazítás</b><span>amíg tökéletes nem lesz</span></div></div>
    <div class="trust-item">${I.heart}<div><b>Személyes figyelem</b><span>bejelentkezés alapján</span></div></div>
  </div>
</section>

<section class="section" id="szolgaltatasok" aria-labelledby="szolg-cim">
  <div class="container">
    <div class="section-head-row">
      <div class="section-head">
        <div class="eyebrow">Szolgáltatásaink</div>
        <h2 class="h2" id="szolg-cim">Minden, amire a ruhatáradnak szüksége van — egy helyen</h2>
      </div>
      <a class="link-arrow" href="#ajanlatkeres">Ajánlatot kérek</a>
    </div>
    <div class="services">
      <article class="service reveal">
        <div class="service-media">${pic(slot("fooldal-szolg-1", "6es6MykWWyAqSyt10cTe4pX4k.png", "Főoldal – Szolgáltatások 01: Aktuális kollekció"), "Rózsaszín csíkos ingruhák az aktuális kollekcióból", { sizes: "(max-width: 700px) 100vw, 33vw" })}</div>
        <div class="service-body"><span class="num">01</span><h3 class="h3">Aktuális kollekció</h3><p>Válogatott, kis szériás darabok, hetente frissülő kínálattal. Azonnal megvásárolhatod, vagy megrendelheted őket a te méretedre szabva.</p><a class="link-arrow" href="/kollekcio/">Kollekció</a></div>
      </article>
      <article class="service reveal">
        <div class="service-media">${pic(slot("fooldal-szolg-2", "7QEfZIBCOvWiBL8ZPmcs1Mi8.jpg", "Főoldal – Szolgáltatások 02: Egyedi megrendelések"), "Egyedi méretre készült sötétkék fodros blúz", { sizes: "(max-width: 700px) 100vw, 33vw" })}</div>
        <div class="service-body"><span class="num">02</span><h3 class="h3">Egyedi megrendelések</h3><p>Saját elképzelés vagy fotó alapján, hozott vagy általunk ajánlott anyagból, közös tervezéssel, az alkatodra szabva: a mindennapokra és különleges alkalmakra.</p><a class="link-arrow" href="/szolgaltatasok/egyedi-ruhakeszites/">Részletek</a></div>
      </article>
      <article class="service reveal">
        <div class="service-media">${pic(slot("fooldal-szolg-3", "5bFqnTfSOc9hMkRM7WxmDFQFQjs.jpg", "Főoldal – Szolgáltatások 03: Igazítás és javítás"), "Varrókellékek az In My Style szalonban", { sizes: "(max-width: 700px) 100vw, 33vw" })}</div>
        <div class="service-body"><span class="num">03</span><h3 class="h3">Igazítás és javítás</h3><p>A kedvenc darabjaid is megérdemlik a törődést: megjavítjuk és méretre igazítjuk őket.</p><a class="link-arrow" href="/szolgaltatasok/ruhaigazitas-javitas/">Részletek</a></div>
      </article>
    </div>
    ${serviceChips()}
    <p style="margin-top:18px"><a class="link-arrow" href="/szolgaltatasok/">Összes szolgáltatás részletesen</a></p>
  </div>
</section>

<section class="section bg-soft" id="kollekcio" aria-labelledby="kollekcio-cim">
  <div class="container">
    <div class="section-head-row">
      <div class="section-head">
        <div class="eyebrow">Aktuális kollekció</div>
        <h2 class="h2" id="kollekcio-cim">A mindennapok luxusa</h2>
        <p class="lead">Egyedi méretre készülő és válogatott kész darabok, hetente frissülő kínálattal.</p>
      </div>
      <a class="link-arrow" href="/kollekcio/">Teljes kollekció</a>
    </div>
    <div class="h-scroll" tabindex="0" aria-label="Kiemelt darabok, oldalra lapozható">${featured.map((p) => productCard(p)).join("")}</div>
    <div class="h-scroll-nav"><button type="button" class="icon-link" aria-label="Előző darabok" onclick="this.parentNode.previousElementSibling.scrollBy({left:-this.parentNode.previousElementSibling.clientWidth*.8,behavior:'smooth'})">←</button><button type="button" class="icon-link" aria-label="További darabok" onclick="this.parentNode.previousElementSibling.scrollBy({left:this.parentNode.previousElementSibling.clientWidth*.8,behavior:'smooth'})">→</button></div>
    <div style="margin-top:clamp(56px,7vw,88px)">
      <div class="section-head"><div class="eyebrow">Termékkategóriák</div><h2 class="h2">Válogass kedvedre</h2></div>
      ${categoryGroups()}
    </div>
  </div>
</section>

${limitedSection()}
<section class="section" id="egyedi" aria-labelledby="egyedi-cim">
  <div class="container split">
    <div class="split-media reveal">${pic(slot("fooldal-egyedi", "oykK1W4tn84ILiycFjGjKvkFjU.jpg", "Főoldal – „Egyedi ruhák minden alkalomra” rész"), "Egyedi méretre készült fehér ing")}</div>
    <div class="split-body">
      <div class="eyebrow">Testre szabva</div>
      <h2 class="h2" id="egyedi-cim">Egyedi ruhák minden alkalomra</h2>
      <p class="lead">A mindennapok is megérdemlik a személyre szabott tökéletességet.</p>
      <p class="muted">Egyedi méretre, közös anyagválasztással, az alkatodnak megfelelően készítjük el a kívánt modellt — legyen szó egy tökéletes fehér ingről, egy szabott nadrágról vagy egy alkalmi ruháról.</p>
      <ul class="checklist">
        <li>Inspirációs fotó vagy hozott anyag alapján is</li>
        <li>Próbával és finomhangolással</li>
        <li>Jellemzően 1–2 hét alatt elkészül</li>
      </ul>
      <a class="btn btn-dark" href="#ajanlatkeres">Ajánlatot kérek</a>
    </div>
  </div>
</section>

<section class="section bg-tint" id="folyamat" aria-labelledby="folyamat-cim">
  <div class="container">
    <div class="section-head center">
      <div class="eyebrow">A folyamat</div>
      <h2 class="h2" id="folyamat-cim">Így készül a ruhád</h2>
      <p class="lead">Hat egyszerű lépés az első beszélgetéstől a kész, rád szabott darabig.</p>
    </div>
    <ol class="process" style="list-style:none;margin:0;padding:0">${steps.map(([ic, t, d], i) => `<li class="step reveal"><div class="step-icon">${ic}</div><div class="step-num">${String(i + 1).padStart(2, "0")}</div><h3>${t}</h3><p>${d}</p></li>`).join("")}</ol>
  </div>
</section>

${configuratorTeaser()}

<section class="section" id="igazitas" aria-labelledby="igazitas-cim">
  <div class="container split">
    <div class="split-body">
      <div class="eyebrow">Törődés</div>
      <h2 class="h2" id="igazitas-cim">Igazítás és javítás</h2>
      <p class="lead">Még a legfinomabb darabok is megérdemlik a törődést.</p>
      <p class="muted">Ha elszakadt, megjavítjuk; ha szükséges, méretre igazítjuk, hogy továbbra is tökéletesen szolgáljon. Hozd be a ruhát a szalonba, és helyben megbeszéljük a teendőket.</p>
      <ul class="checklist">
        <li>Igazítás 3 500 Ft-tól</li>
        <li>Jellemzően 1–3 nap alatt elkészül</li>
      </ul>
      <a class="btn btn-outline" href="#idopont">Időpontot foglalok</a>
    </div>
    <div class="split-media reveal">${pic(slot("fooldal-igazitas", "ZHXenMDNxDUohhIi2cLGZ0mYT4.jpg", "Főoldal – „Igazítás és javítás” rész"), "Ruhaigazítás próbán az In My Style szalonban")}</div>
  </div>
</section>

<section class="section bg-ink" id="rolunk" aria-labelledby="rolunk-cim">
  <div class="container split">
    <div class="split-media media-natural reveal">${pic(slot("fooldal-rolunk", "npAcJL2BvKL0vi51wMBNg1Ozks.png", "Főoldal – Rólunk (sötét sáv)"), "Az In My Style szalon belső tere a II. kerületi Kapás utcában")}</div>
    <div class="split-body">
      <div class="eyebrow" style="color:#a9c6e2">Rólunk</div>
      <h2 class="h2" id="rolunk-cim">Valódi nőknek, valódi nőktől</h2>
      <p class="lead" style="color:#d5dde0">2019 óta Buda szívében, a II. kerületben: exkluzív ruhaüzlet és méretes szabóság a 35 év feletti nőknek, a sportos elegancia jegyében.</p>
      <p style="color:#c9d3d6">Célunk, hogy minden nő megtapasztalja a személyre szabott luxust — akár a hétköznapokban is —, és hogy a ruhái igazán kiemeljék az egyéniségét. Üzleti, sportos megjelenés, kényelem és nőiesség, a megfizethetőség jegyében.</p>
      <ul class="checklist checklist-light" style="color:#e6ecee">
        <li>Személyes konzultáció Mitterer Szilviával</li>
        <li>Tanácsadással egybekötött, személyre szabott kiszolgálás</li>
        <li>Szalonhangulat a II. kerületi Kapás utcában, szezonális frissítőkkel</li>
      </ul>
      <a class="btn btn-light" href="#kapcsolat">Látogass el hozzánk</a>
    </div>
  </div>
</section>

<section class="section" id="velemenyek" aria-labelledby="velemeny-cim">
  <div class="container">
    <div class="section-head center">
      <div class="eyebrow">Vásárlói vélemények</div>
      <h2 class="h2" id="velemeny-cim">Akik már nálunk jártak</h2>
      <p class="lead">Valódi vélemények azoktól, akik már megtapasztalták a tökéletes szabást.</p>
      <a class="rating-badge" href="${SITE.facebook}/reviews" target="_blank" rel="noopener">${I.star}<b>${SITE.fbRating.percent}% ajánlja</b><span>${SITE.fbRating.count} Facebook-értékelés alapján</span></a>
    </div>
    <div class="testimonials">${reviews.map(([n, t]) => `<figure class="testimonial reveal"><div class="testimonial-stars" aria-label="5 csillag">${I.star.repeat(5)}</div><blockquote>„${esc(t)}”</blockquote><figcaption>${esc(n)}</figcaption></figure>`).join("")}</div>
  </div>
</section>

${guestSection()}

${facebookSection()}

<section class="section bg-tint" id="galeria" aria-labelledby="galeria-cim">
  <div class="container">
    <div class="section-head-row">
      <div class="section-head"><div class="eyebrow">Galéria</div><h2 class="h2" id="galeria-cim">Sportos elegancia minden részletben</h2></div>
      <a class="link-arrow" href="/lookbook/">Lookbook megnyitása</a>
    </div>
    <div class="gallery">${gallery.map((g, i) => `<figure class="reveal">${pic(slot(`fooldal-galeria-${i + 1}`, g, `Főoldal – Galéria ${i + 1}. kép`), "In My Style ruha — inspiráció", { sizes: "(max-width: 700px) 50vw, 25vw" })}</figure>`).join("")}</div>
  </div>
</section>

<section class="section-sm" id="szulinap" aria-labelledby="szulinap-cim">
  <div class="container bday">
    <div class="bday-media reveal">${pic(slot("fooldal-szulinap", "s0kyJSUrJ3nebAMkxarE4o4a4.jpg", "Főoldal – Születésnapi élmény az In My Style-ban"), "Születésnapi ünneplés tortával az In My Style szalonban")}</div>
    <div class="bday-body">
      <div class="eyebrow">Szülinap az In My Style-ban</div>
      <h2 class="h2" id="szulinap-cim">Születésnapi élmény az In My Style-ban</h2>
      <p class="lead">Tedd felejthetetlenné a szülinapod, vagy ajándékozz stílusos ünneplést az In My Style-ban!</p>
      <ul class="checklist">
        <li>VIP tagság kedvezményekkel</li>
        <li>Ünnepi dekor és hangulat, mini catering</li>
        <li>Személyre szabott ruhák</li>
        <li>Tanácsadás, coaching</li>
        <li>Egyedi programok igény szerint</li>
      </ul>
      <div class="gift-actions"><a class="btn btn-dark" href="#ajanlatkeres">Érdeklődöm</a><a class="btn btn-outline" href="/szolgaltatasok/szulinap/">Részletek</a></div>
    </div>
  </div>
</section>

<section class="section" id="ajandekutalvany" aria-label="Ajándékkártya és díjmentes konzultáció">
  <div class="container offers">
    <article class="offer reveal">
      <div class="offer-media">${pic(slot("fooldal-ajandekkartya", "8Itt096HFQA0HT3NX6dYMC0PHcM.jpg", "Főoldal – Ajándékkártya"), "In My Style ajándékkártya")}</div>
      <div class="offer-body">
        <div class="eyebrow">Meglepetés</div>
        <h2 class="h3">Ajándékkártya</h2>
        <p class="muted">Lepd meg az ünnepeltet egy In My Style ajándékkártyával: szabadon választható összeggel, bármelyik szolgáltatásunkra beváltható.</p>
        <div class="chips"><span class="chip">Szabadon választható összeg</span><span class="chip">6 hónapig érvényes</span><span class="chip">A szalonban, telefonon vagy e-mailben rendelhető</span><span class="chip">Postán is elküldjük</span></div>
        <a class="btn btn-dark" href="#ajanlatkeres">Ajándékkártyát kérek</a>
      </div>
    </article>
    <article class="offer offer-dark reveal">
      <div class="offer-media">${pic(slot("fooldal-konzultacio", "feher-megkotos-ingruha-szalon.jpg", "Főoldal – Díjmentes konzultáció"), "Az In My Style szalon belső tere")}</div>
      <div class="offer-body">
        <div class="eyebrow">Első lépés</div>
        <h2 class="h3">Díjmentes konzultáció</h2>
        <p class="muted">Gyere el egy kötetlen, körülbelül 30 perces beszélgetésre: megismerjük az elképzelésedet, felvesszük a méreteidet, és együtt választunk anyagot.</p>
        <ul class="checklist checklist-light" style="margin-top:4px">
          <li>Kb. 30 perc, díjmentesen</li>
          <li>Méretvétel és anyagválasztás</li>
          <li>Személyre szabott stílustanács</li>
        </ul>
        <a class="btn btn-light" href="#idopont">Időpontot foglalok</a>
      </div>
    </article>
  </div>
</section>

${quoteSection()}
${faqSection()}
${contactSection()}`;
  return page({
    title: "In My Style – méretre készülő női ruhák, Budapest II. kerület",
    description: "Méretes szabóság 35 év feletti nőknek Budán: egyedi méretre készülő női ruhák, igazítás és válogatott kollekció. Díjmentes konzultáció a II. kerületi szalonban.",
    url: "/",
    image: "/assets/icons/og-image.jpg",
    jsonld: [businessLd, { "@context": "https://schema.org", "@type": "WebSite", name: "In My Style", url: SITE.url + "/", inLanguage: "hu-HU" }, faqLd],
    body,
  });
}

function categoryPage(c) {
  const items = PRODUCTS.filter((p) => p.category === c.slug);
  const crumbs = [["Főoldal", "/"], ["Kollekció", "/#kollekcio"], [c.name, catUrl(c)]];
  const siblings = CATEGORIES.filter((x) => x.group === c.group);
  const body = `
<section class="page-hero" aria-labelledby="kat-cim">
  <div class="page-hero-media">${pic(catHero(c), "", { eager: true })}</div>
  <div class="container">
    ${breadcrumbHtml(crumbs)}
    <div class="eyebrow">${esc(c.tagline)}</div>
    <h1 id="kat-cim">${esc(c.title)}</h1>
    <p class="lead">${esc(c.intro)}</p>
  </div>
</section>

<section class="section" aria-labelledby="darabok-cim">
  <div class="container">
    <div class="section-head-row">
      <div class="section-head"><div class="eyebrow">Most elérhető</div><h2 class="h2" id="darabok-cim">${c.slug === LIMITED ? "Most elérhető limitált darabok" : `${esc(c.name)} — jelenleg elérhető darabok`}</h2></div>
      ${c.slug === LIMITED || ACCESSORY.has(c.slug) ? "" : '<a class="link-arrow" href="#ajanlatkeres">Egyedit szeretnék</a>'}
    </div>
    <div class="product-grid">${items.length ? items.map((p) => productCard(p, { showCat: false })).join("") : c.slug === LIMITED ? `<div class="empty-state"><p>Jelenleg nincs limitált darab készleten. Nézz vissza hamarosan, vagy böngészd a teljes kollekciót!</p><a class="btn btn-dark" href="/kollekcio/">Kollekció</a></div>` : ACCESSORY.has(c.slug) ? `<div class="empty-state"><p>Hamarosan új darabok érkeznek ebbe a kategóriába. Érdeklődj az elérhető készlet felől!</p><a class="btn btn-dark" href="#ajanlatkeres">Érdeklődöm</a></div>` : `<div class="empty-state"><p>Hamarosan új darabok érkeznek ebbe a kategóriába.</p><a class="btn btn-dark" href="#ajanlatkeres">Ajánlatot kérek</a></div>`}</div>
  </div>
</section>
${c.slug !== LIMITED && !ACCESSORY.has(c.slug) && c.gallery && c.gallery.length ? `
<section class="section bg-tint" aria-labelledby="ref-cim">
  <div class="container">
    <div class="section-head"><div class="eyebrow">Referenciák</div><h2 class="h2" id="ref-cim">Ilyeneket készítettünk már</h2><p class="lead">Néhány korábbi, egyedi méretre készült darabunk — inspirációnak.</p></div>
    <div class="product-grid scroll-row">${c.gallery.map((g, i) => `<figure class="product-card-media reveal" style="margin:0">${pic(slot(`kat-${c.slug}-ref-${i + 1}`, g, `${c.name} – kategóriaoldal, Referenciák ${i + 1}. kép`), `${c.name} – In My Style referencia`, { sizes: "(max-width: 700px) 50vw, 25vw" })}</figure>`).join("")}</div>
  </div>
</section>` : ""}
${c.slug === LIMITED ? quoteSection({ subject: `Kategória: ${c.name}`, title: "Érdeklődés a limitált darabokról", lead: "Kérj visszahívást, és amíg a készlet tart, félretesszük neked a kiválasztott darabot.", simple: true }) : ACCESSORY.has(c.slug) ? quoteSection({ subject: `Kategória: ${c.name}`, title: `Kérj ajánlatot — ${c.name}`, lead: "Kérj visszahívást, vagy érdeklődj írásban az elérhető készlet felől.", simple: true }) : quoteSection({ subject: `Kategória: ${c.name}`, title: `Kérj ajánlatot — ${c.name}`, lead: `Kérj visszahívást, vagy add meg előre a méreteidet és az elképzelésedet, és felkészülten várunk a konzultáción.` })}
<section class="section-sm" aria-label="További kategóriák">
  <div class="container">
    <h2 class="h3" style="margin-bottom:18px">További ${c.group === "ruhazat" ? "ruházati" : "kiegészítő"} kategóriák</h2>
    <nav class="cat-chips">${siblings.map((x) => `<a href="${catUrl(x)}"${x.slug === c.slug ? ' aria-current="page"' : ""}>${esc(x.name)}</a>`).join("")}</nav>
  </div>
</section>
${faqSection()}
${contactSection()}`;
  return page({
    title: `${c.title} – In My Style, Budapest`,
    description: `${c.intro} Szalonunk: Budapest II. kerület, Kapás utca 45/B.`.slice(0, 300),
    url: catUrl(c),
    image: `/assets/photos/${catHero(c)}`,
    jsonld: [breadcrumbLd(crumbs), {
      "@context": "https://schema.org", "@type": "CollectionPage", name: c.title, url: SITE.url + catUrl(c),
      mainEntity: { "@type": "ItemList", itemListElement: items.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: SITE.url + prodUrl(p), name: p.name })) },
    }],
    body,
  });
}

function priceNumber(price) {
  const n = String(price || "").split("→").pop().replace(/[^\d]/g, "");
  return n ? Number(n) : null;
}
/* Akciós ár: a táblázatban „32 900 Ft → 23 030 Ft” alakban; az eredeti ár áthúzva jelenik meg. */
function priceParts(price) { const t = String(price || "").split("→").map((x) => x.trim()).filter(Boolean); return t.length > 1 ? { old: t[0], now: t[t.length - 1] } : { now: t[0] || "" }; }
function priceHtml(price, tag = "span", cls = "") { const q = priceParts(price); return (q.old ? `<s class="price-old">${esc(q.old)}</s> ` : "") + `<${tag}${cls ? ` class="${cls}"` : ""}>${esc(q.now)}</${tag}>`; }

function productPage(p) {
  const c = catBySlug[p.category];
  const crumbs = [["Főoldal", "/"], [c.name, catUrl(c)], [p.name, prodUrl(p)]];
  const specs = Object.entries(p.specs || {});
  const related = PRODUCTS.filter((x) => x.slug !== p.slug && x.category === p.category).concat(PRODUCTS.filter((x) => x.slug !== p.slug && x.category !== p.category && x.featured)).slice(0, 4);
  const badges = [];
  const lim = isLimited(p), acc = isAccessory(p);
  badges.push(lim ? '<span class="tag tag-soft">Limitált darab</span>' : acc ? '<span class="tag tag-soft">Kész darab</span>' : p.type === "egyedi" ? '<span class="tag tag-soft">Egyedi méretre készül</span>' : '<span class="tag tag-soft">Kész darab</span>');
  if (p.badge) badges.push(`<span class="tag ${/elfogy/i.test(p.badge) ? "tag-dark" : /kiárus|akci/i.test(p.badge) ? "tag-rose" : "tag-accent"}">${esc(p.badge)}</span>`);
  const num = priceNumber(p.price);
  const productLd = {
    "@context": "https://schema.org", "@type": "Product", name: p.name, description: p.description,
    image: p.photos.map((f) => SITE.url + "/assets/photos/" + f), category: c.name, brand: { "@type": "Brand", name: "In My Style" },
    url: SITE.url + prodUrl(p),
  };
  if (num) productLd.offers = { "@type": "Offer", price: num, priceCurrency: "HUF", url: SITE.url + prodUrl(p), availability: /elfogy/i.test(p.badge || "") ? "https://schema.org/OutOfStock" : "https://schema.org/InStoreOnly", seller: { "@id": SITE.url + "/#szalon" } };

  const body = `
<section class="section-sm" aria-labelledby="termek-cim">
  <div class="container">
    ${breadcrumbHtml(crumbs)}
    <div class="pd">
      <div class="pd-gallery" data-gallery>
        <div class="pd-main">${pic(p.photos[0], p.name, { eager: true })}</div>
        ${p.photos.length > 1 ? `<div class="pd-thumbs">${p.photos.map((f, i) => `<button type="button" data-src="/assets/photos/${f}" aria-label="${i + 1}. kép"${i === 0 ? ' aria-current="true"' : ""}>${pic(f, "", { sizes: "120px" })}</button>`).join("")}</div>` : ""}
      </div>
      <div class="pd-info">
        <div class="badges">${badges.join("")}</div>
        <h1 id="termek-cim" data-view-item="${esc(p.name)}" data-item-category="${esc(c.name)}">${esc(p.name)}</h1>
        <p class="lead">${esc(p.description)}</p>
        <div class="pd-price"><span>Ár</span>${p.price ? priceHtml(p.price, "b") : '<b class="is-quote">Egyeztetés alapján</b>'}</div>
        ${specs.length ? `<dl class="pd-specs">${specs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}<div><dt>Átfutás</dt><dd>${p.type === "egyedi" ? "Jellemzően 1–2 hét" : "Azonnal elvihető"}</dd></div></dl>` : `<dl class="pd-specs"><div><dt>Kategória</dt><dd>${esc(c.name)}</dd></div><div><dt>Átfutás</dt><dd>${p.type === "egyedi" ? "Jellemzően 1–2 hét" : "Azonnal elvihető"}</dd></div></dl>`}
        <div class="pd-actions">
          <a class="btn btn-dark" href="#ajanlatkeres">${lim || acc ? "Érdeklődöm erről a darabról" : "Ajánlatot kérek erre a darabra"}</a>
          <a class="btn btn-outline" href="${SITE.phoneHref}">${I.phone}Hívás</a>
          <button type="button" class="btn btn-outline" data-fav="${p.slug}" aria-pressed="false">${I.heart}<span data-fav-label>Kedvencekhez</span></button>
          <a class="btn btn-outline" href="${SITE.messenger}" target="_blank" rel="noopener">${I.messenger}Messenger</a>
          <a class="btn btn-outline" href="${SITE.whatsapp}?text=${encodeURIComponent(`Szia! Érdekel a(z) „${p.name}” (${SITE.url}${prodUrl(p)}).`)}" target="_blank" rel="noopener">${I.whatsapp}WhatsApp</a>
        </div>
        <div class="pd-note">
          ${lim ? `<h2>Limitált darab</h2>
          <p>Ebből a darabból csak az itt látható méretben, egyetlen példányban van készlet. Más méretben vagy színben nem rendelhető, és egyedileg sem készítjük el. Ha megtetszett, érdemes mielőbb jelentkezni, és amíg a készlet tart, félretesszük neked.</p>` : acc ? `<h2>Kész darab</h2>
          <p>Ez a kiegészítő kész termék, a szalonban megtekinthető és azonnal elvihető. Kérj visszahívást, vagy érdeklődj írásban az elérhető készlet felől.</p>` : `<h2>Rád szabva</h2>
          <p>${p.type === "egyedi" ? "Ez a darab egyedi méretre készül: a konzultáción felvesszük a méreteidet, és közösen kiválasztjuk az anyagot és a színt." : "Ez a darab kész, fix méretű termék. Ha nem a te méreted, szívesen elkészítjük egyedi méretre is, vagy igazítunk rajta."}</p>`}
        </div>
      </div>
    </div>
  </div>
</section>
${lim ? quoteSection({ subject: `Limitált darab: ${p.name}`, title: `Érdeklődés — ${p.name}`, lead: "Kérj visszahívást, és amíg a készlet tart, félretesszük neked ezt a darabot.", simple: true }) : acc ? quoteSection({ subject: `Termék: ${p.name} (${c.name})`, title: `Érdeklődés — ${p.name}`, lead: "Kérj visszahívást, vagy érdeklődj írásban az elérhető készlet felől.", simple: true }) : quoteSection({ subject: `Termék: ${p.name} (${c.name})`, title: `Ajánlatkérés — ${p.name}`, lead: "Kérj visszahívást, vagy add meg előre a méreteidet — a kért darabot egyeztetés után elkészítjük." })}
${related.length ? `<section class="section" aria-labelledby="hasonlo-cim">
  <div class="container">
    <div class="section-head-row"><div class="section-head"><div class="eyebrow">Neked ajánljuk</div><h2 class="h2" id="hasonlo-cim">Hasonló darabok</h2></div><a class="link-arrow" href="${catUrl(c)}">Összes: ${esc(c.name)}</a></div>
    <div class="product-grid">${related.map((x) => productCard(x)).join("")}</div>
  </div>
</section>` : ""}
${contactSection()}`;
  return page({
    title: `${p.name} – ${c.name} | In My Style`,
    description: `${p.description} ${p.price ? `Ár: ${priceParts(p.price).now}.` : "Ár egyeztetés alapján."} In My Style szalon: Budapest II. kerület, Kapás utca 45/B.`,
    url: prodUrl(p),
    image: `/assets/photos/${p.photos[0]}`,
    jsonld: [breadcrumbLd(crumbs), productLd],
    body,
  });
}

function salePage() {
  const items = PRODUCTS.filter((p) => p.sale);
  const crumbs = [["Főoldal", "/"], ["Akció", "/akcio/"]];
  const body = `
<section class="page-hero page-hero-plain" aria-labelledby="akcio-cim">
  <div class="container">
    ${breadcrumbHtml(crumbs)}
    <div class="eyebrow">Kiárusítás</div>
    <h1 id="akcio-cim">Akciós darabok</h1>
    <p class="lead">Korlátozott számú, leárazott darabjaink — amíg a készlet tart. Ha kérdésed van egy adott ruháról, hívj vagy írj nekünk!</p>
  </div>
</section>
<section class="section">
  <div class="container">
    <div class="product-grid">${items.length ? items.map((p) => productCard(p)).join("") : `<div class="empty-state"><p>Jelenleg nincs aktív akció — nézz vissza hamarosan, vagy iratkozz fel a hírlevelünkre!</p><a class="btn btn-dark" href="/#kollekcio">Kollekció megtekintése</a></div>`}</div>
  </div>
</section>
${contactSection()}`;
  return page({
    title: "Akciós női ruhák és kiárusítás – In My Style",
    description: "Leárazott, korlátozott számú darabok az In My Style budapesti szalonjából — amíg a készlet tart.",
    url: "/akcio/", active: "akcio", jsonld: [breadcrumbLd(crumbs)], body,
  });
}



function servicePage(s) {
  const crumbs = [["Főoldal", "/"], ["Szolgáltatások", "/szolgaltatasok/"], [s.name, serviceUrl(s)]];
  const ctaHref = s.ctaHref || "#ajanlatkeres";
  const body = `
<section class="page-hero page-hero-plain" aria-labelledby="szolg-cim">
  <div class="container">
    ${breadcrumbHtml(crumbs)}
    <div class="eyebrow">${esc(s.eyebrow)}</div>
    <h1 id="szolg-cim">${esc(s.h1)}</h1>
    <p class="lead">${esc(s.lead)}</p>
  </div>
</section>
<section class="section" aria-label="${esc(s.name)}">
  <div class="container split">
    <div class="split-media svc-media reveal">${pic(servicePhoto(s), s.alt, { eager: true })}</div>
    <div class="split-body">
      <h2 class="h2">Miről szól?</h2>
      ${s.body.map((t) => `<p>${esc(t)}</p>`).join("\n      ")}
      <ul class="checklist">${s.points.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
      <div class="gift-actions" style="margin-top:28px"><a class="btn btn-dark" style="margin-top:0" href="${ctaHref}">${esc(s.cta)}</a><a class="btn btn-outline" style="margin-top:0" href="${SITE.phoneHref}">${I.phone}Hívás</a></div>
    </div>
  </div>
</section>
<section class="section bg-tint" aria-labelledby="menete-cim">
  <div class="container">
    <div class="section-head center">
      <div class="eyebrow">A folyamat</div>
      <h2 class="h2" id="menete-cim">Hogyan zajlik?</h2>
    </div>
    <ol class="process process-3" style="list-style:none;margin:0;padding:0">${s.steps.map(([t, d], i) => `<li class="step reveal"><div class="step-icon">${[I.chat, I.swatch, I.check][i]}</div><div class="step-num">${String(i + 1).padStart(2, "0")}</div><h3>${esc(t)}</h3><p>${esc(d)}</p></li>`).join("")}</ol>
  </div>
</section>
<section class="section" aria-labelledby="szolg-gyik-cim">
  <div class="container faq-layout">
    <div class="section-head">
      <div class="eyebrow">Gyakori kérdések</div>
      <h2 class="h2" id="szolg-gyik-cim">${esc(s.name)}: amit érdemes tudni</h2>
      <p class="lead">Nem találod a választ? Hívj minket bátran a <a class="link-arrow" href="${SITE.phoneHref}">${SITE.phone}</a> számon.</p>
    </div>
    <div class="faq-list">${s.faq.map(([q, a], i) => `<details${i === 0 ? " open" : ""}><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div>
  </div>
</section>
<section class="section-sm" aria-label="További szolgáltatások"><div class="container">${serviceChips(s)}<p style="margin-top:18px"><a class="link-arrow" href="/szolgaltatasok/">Összes szolgáltatás</a></p></div></section>
${quoteSection({ subject: `Szolgáltatás: ${s.name}`, title: `Érdeklődés — ${s.name}`, lead: "Kérj visszahívást, és egyeztetjük a részleteket.", simple: !s.core || s.slug !== "egyedi-ruhakeszites" })}
${contactSection()}`;
  return page({
    title: s.title, description: s.desc, url: serviceUrl(s), image: `/assets/photos/${servicePhoto(s)}`, active: "szolgaltatasok",
    jsonld: [breadcrumbLd(crumbs),
      { "@context": "https://schema.org", "@type": "Service", name: s.h1, serviceType: s.name, description: s.desc, url: SITE.url + serviceUrl(s), areaServed: { "@type": "City", name: "Budapest" }, provider: { "@type": "ClothingStore", name: "In My Style", url: SITE.url, telephone: SITE.phone } },
      { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: s.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }],
    body,
  });
}

function servicesHubPage() {
  const crumbs = [["Főoldal", "/"], ["Szolgáltatások", "/szolgaltatasok/"]];
  const body = `
<section class="page-hero page-hero-plain" aria-labelledby="szolgok-cim">
  <div class="container">
    ${breadcrumbHtml(crumbs)}
    <div class="eyebrow">Szolgáltatásaink</div>
    <h1 id="szolgok-cim">Minden, amire a ruhatáradnak szüksége van</h1>
    <p class="lead">Egyedi, méretre szabott ruhák, igazítás és javítás, stílustanácsadás és különleges élmények — egy helyen, Budán, a II. kerületben.</p>
  </div>
</section>
<section class="section">
  <div class="container">
    <div class="services services-all">${SERVICES.map((s, i) => `
      <article class="service reveal">
        <a class="service-media" href="${serviceUrl(s)}" tabindex="-1" aria-hidden="true">${pic(servicePhoto(s), s.alt, { sizes: "(max-width: 700px) 100vw, 33vw" })}</a>
        <div class="service-body"><span class="num">${String(i + 1).padStart(2, "0")}</span><h2 class="h3">${esc(s.name)}</h2><p>${esc(s.short)}</p><a class="link-arrow" href="${serviceUrl(s)}">Részletek</a></div>
      </article>`).join("")}
    </div>
    <p style="margin-top:36px">A kész darabokat az <a class="link-arrow" href="/kollekcio/">aktuális kollekcióban</a> találod.</p>
  </div>
</section>
${quoteSection({ subject: "Szolgáltatások", title: "Kérdésed van? Kérj visszahívást!", lead: "Írd meg, miben segíthetünk, és hamarosan jelentkezünk.", simple: true })}
${contactSection()}`;
  return page({
    title: "Szolgáltatások – egyedi ruhakészítés, igazítás, stílustanácsadás | In My Style",
    description: "Az In My Style szolgáltatásai Budán: méretre szabott női ruhák, ruhaigazítás, kapszulagardrób, stílustanácsadás, workshopok, születésnapi élmény és ajándékkártya.",
    url: "/szolgaltatasok/", active: "szolgaltatasok",
    jsonld: [breadcrumbLd(crumbs), { "@context": "https://schema.org", "@type": "ItemList", name: "In My Style szolgáltatások", itemListElement: SERVICES.map((s, i) => ({ "@type": "ListItem", position: i + 1, name: s.name, url: SITE.url + serviceUrl(s) })) }],
    body,
  });
}

/* ================= In My Style Dress Club (alkalmi ruhák közösségi gardróbja) ================= */
function dressClubPage() {
  const crumbs = [["Főoldal", "/"], ["Dress Club", "/dress-club/"]];
  const photo = slot("dress-club-kampany", "dress-club-kampany.jpg", "Dress Club – kampánykép (a Dress Club oldalon)");
  const body = `
<section class="page-hero page-hero-plain" aria-labelledby="dc-cim">
  <div class="container">
    ${breadcrumbHtml(crumbs)}
    <div class="eyebrow">Az exkluzív gardróbközösség</div>
    <h1 id="dc-cim">In My Style Dress Club</h1>
    <p class="lead">A ruhád megérdemel még egy estét.</p>
  </div>
</section>
<section class="section" aria-labelledby="dc-uj-cim">
  <div class="container split">
    <div class="split-media media-natural reveal">${pic(photo, "In My Style Dress Club – különleges ruhák bérelhetően", { eager: true })}</div>
    <div class="split-body">
      <div class="eyebrow">Új fejezet</div>
      <h2 class="h2" id="dc-uj-cim">Különleges ruhák, új élettel</h2>
      <p class="lead">Egy új fejezet kezdődik az In My Style világában… Egy közösség, ahol a különleges ruhák új életre kelnek, az elegancia pedig közös élménnyé válik.</p>
      <p>Elindítjuk alkalmi és különleges ruhák kölcsönzési lehetőségét, egy egészen új szemlélettel.</p>
      <p>Van a gardróbodban olyan gyönyörű alkalmi ruha, amelyet imádsz, de már ritkán viselsz? Túlságosan különleges ahhoz, hogy a szekrényben várakozzon, de megválni sem szeretnél tőle?</p>
      <p><strong>Hozd el az In My Style Dress Club exkluzív közösségi gardróbjába!</strong></p>
      <p>Mi gondoskodunk róla, hogy ruhád újra és újra különleges pillanatok részese lehessen, Te pedig minden kölcsönzés után pénzbeli juttatásban vagy vásárlási jóváírásban részesülhetsz.</p>
      <a class="btn btn-dark" href="#dc-jelentkezes">Alapító klubtag szeretnék lenni</a>
    </div>
  </div>
</section>
<section class="section bg-ink dc-dark" aria-labelledby="dc-alapito-cim">
  <div class="container split">
    <div class="split-body">
      <div class="eyebrow">Most indul</div>
      <h2 class="h2" id="dc-alapito-cim">Most keressük az első 10 alapító klubtagunkat!</h2>
      <p class="lead">Legyél azok között, akik exkluzív alapítói előnyökkel, az elsők között csatlakozhatnak ehhez az új kezdeményezéshez.</p>
      <ul class="checklist checklist-light">
        <li>A ruhád a Tiéd marad. Az élmény tovább él.</li>
        <li>Kevesebb kihasználatlan ruha.</li>
        <li>Több különleges pillanat.</li>
        <li>Végtelen stílus.</li>
      </ul>
    </div>
    <div class="split-body dc-quote">
      <p class="dc-slogan">Egy ruha. Több történet. Végtelen stílus.</p>
      <p>Légy részese valami újnak! Csatlakozz az In My Style Dress Club alapító közösségéhez!</p>
    </div>
  </div>
</section>
<section class="section bg-soft" id="dc-jelentkezes" aria-labelledby="dc-jel-cim">
  <div class="container">
    <div class="section-head center">
      <div class="eyebrow">Jelentkezés</div>
      <h2 class="h2" id="dc-jel-cim">Csatlakozz az alapító klubtagok közé</h2>
      <p class="lead">Add meg az elérhetőségedet, és mesélj röviden a ruháról vagy ruhákról, amelyeket a klubba hoznál. Hamarosan jelentkezünk a részletekkel.</p>
    </div>
    <div class="quote-wrap dc-form"><div class="tab-panel">
      <form name="dressclub" method="POST" action="/koszonjuk/" data-netlify="true" netlify-honeypot="bot-field" data-ajax-form>
        ${hidden("dressclub")}
        <div class="form-grid">
          <div class="field"><label for="dc-nev">Neved</label><input id="dc-nev" type="text" name="nev" autocomplete="name" required></div>
          <div class="field"><label for="dc-tel">Telefonszámod</label><input id="dc-tel" type="tel" name="telefon" autocomplete="tel" inputmode="tel" required></div>
          <div class="field full"><label for="dc-email">E-mail-címed</label><input id="dc-email" type="email" name="email" autocomplete="email" required></div>
          <div class="field full"><label for="dc-ruha">Milyen ruhát hoznál a klubba? <span class="muted">(nem kötelező)</span></label><textarea id="dc-ruha" name="ruha" rows="3" placeholder="Pl. hosszú, flitteres estélyi ruha, 38-as méret"></textarea></div>
          <div class="form-actions full">${privacyNote}<button class="btn btn-dark btn-block" type="submit">Alapító klubtag szeretnék lenni</button>${formStatus}</div>
        </div>
      </form>
    </div></div>
  </div>
</section>
${contactSection()}`;
  return page({
    title: "In My Style Dress Club – alkalmi ruhák közösségi gardróbja, Budapest",
    description: "Az In My Style Dress Club exkluzív gardróbközösség: hozd el ritkán viselt alkalmi ruhádat, és minden kölcsönzés után pénzbeli juttatásban vagy vásárlási jóváírásban részesülhetsz.",
    url: "/dress-club/", image: `/assets/photos/${photo}`, active: "dressclub", jsonld: [breadcrumbLd(crumbs)], body,
  });
}

/* ================= Új oldalak: kollekció (szűrés, keresés), kedvencek, ruhatervező, lookbook ================= */
const COLOR_RULES = [
  ["Fehér", /feh[eé]r|ekr[uü]/], ["Sötétkék", /s[oö]t[eé]tk[eé]k|navy/], ["Kék", /(^|[^t])k[eé]k|vil[aá]gosk[eé]k|[eé]gsz[ií]nk[eé]k/],
  ["Piros", /piros|bord[oó]/], ["Rózsaszín", /r[oó]zsasz[ií]n|pink/], ["Sárga", /s[aá]rga|vajsz[ií]n/],
  ["Bézs és barna", /b[eé]zs|kr[eé]m|teve|drapp|barna|b[oő]r/], ["Fekete", /fekete/], ["Mintás", /mint[aá]s|cs[ií]kos|kock[aá]s|vir[aá]g/],
];
function colorTags(p) {
  const t = (p.name + " " + ((p.specs && p.specs["Szín"]) || "")).toLowerCase();
  return COLOR_RULES.filter(([, re]) => re.test(t)).map(([n]) => n);
}
const priceNum = (p) => priceNumber(p.price) || "";

function collectionPage() {
  const crumbs = [["Főoldal", "/"], ["Kollekció", "/kollekcio/"]];
  const colors = COLOR_RULES.map(([n]) => n).filter((n) => PRODUCTS.some((p) => colorTags(p).includes(n)));
  const cards = PRODUCTS.map((p) => productCard(p, { filterable: true })).join("");
  const chip = (name, val, label) => `<label class="fchip"><input type="checkbox" name="${name}" value="${esc(val)}"><span>${esc(label)}</span></label>`;
  const body = `
<section class="page-hero page-hero-plain" aria-labelledby="koll-cim">
  <div class="container">
    ${breadcrumbHtml(crumbs)}
    <div class="eyebrow">Teljes kollekció</div>
    <h1 id="koll-cim">Kollekció</h1>
    <p class="lead">Egyedi méretre készülő darabok és válogatott, kész ruhák egy helyen. Szűrj kategóriára, színre vagy típusra, és jelöld meg szívvel a kedvenceidet.</p>
  </div>
</section>
<section class="section collection" data-collection>
  <div class="container">
    <form class="filters" data-filters role="search" aria-label="Termékszűrő" onsubmit="return false">
      <div class="filter-search"><label class="sr-only" for="f-q">Keresés a kollekcióban</label><input id="f-q" type="search" name="q" placeholder="Keresés, pl. fehér ing, blézer…" autocomplete="off"></div>
      <div class="filter-row"><span class="filter-label">Kategória</span><div class="fchips">${CATEGORIES.filter((c) => PRODUCTS.some((p) => p.category === c.slug)).map((c) => chip("kat", c.slug, c.name)).join("")}</div></div>
      <div class="filter-row"><span class="filter-label">Szín</span><div class="fchips">${colors.map((c) => chip("szin", c, c)).join("")}</div></div>
      <div class="filter-row"><span class="filter-label">Típus</span><div class="fchips">${chip("tipus", "egyedi", "Egyedi méretre")}${chip("tipus", "import", "Kész darab")}${chip("akcio", "1", "Akciós")}</div></div>
      <div class="filter-bar"><output data-count aria-live="polite">${PRODUCTS.length} darab</output>
        <label class="sort"><span class="sr-only">Rendezés</span><select name="rend"><option value="">Ajánlott sorrend</option><option value="nev">Név szerint</option><option value="ar">Ár szerint</option></select></label>
        <button type="reset" class="link-btn" data-reset>Szűrők törlése</button></div>
    </form>
    <div class="product-grid" data-grid>${cards}</div>
    <div class="empty-state" data-empty hidden><p>Erre a keresésre most nincs kész darab, de egyedi méretre szinte bármit elkészítünk.</p><a class="btn btn-dark" href="/tervezd-meg/">Tervezd meg a ruhád</a></div>
  </div>
</section>
${configuratorTeaser()}
${contactSection()}`;
  return page({
    title: "Kollekció – egyedi méretre készülő női ruhák | In My Style",
    description: "Az In My Style teljes kollekciója: ingek, ingruhák, blézerek, nadrágok és kiegészítők. Szűrj kategóriára, színre, és kérj ajánlatot egyedi méretre.",
    url: "/kollekcio/", active: "kollekcio",
    jsonld: [breadcrumbLd(crumbs), { "@context": "https://schema.org", "@type": "CollectionPage", name: "In My Style kollekció", url: SITE.url + "/kollekcio/",
      mainEntity: { "@type": "ItemList", itemListElement: PRODUCTS.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: SITE.url + prodUrl(p), name: p.name })) } }],
    body,
  });
}

function favoritesPage() {
  const crumbs = [["Főoldal", "/"], ["Kedvenceim", "/kedvencek/"]];
  const body = `
<section class="page-hero page-hero-plain" aria-labelledby="fav-cim">
  <div class="container">${breadcrumbHtml(crumbs)}<div class="eyebrow">Kedvenceim</div><h1 id="fav-cim">A kiválasztott darabjaid</h1>
  <p class="lead">Itt találod a szívvel megjelölt darabokat. Egy kattintással ajánlatot kérhetsz rájuk, és Szilvia a konzultáción már ezekkel készül.</p></div>
</section>
<section class="section" data-favorites>
  <div class="container">
    <div class="product-grid" data-fav-grid></div>
    <div class="empty-state" data-fav-empty hidden><p>Még nincs kedvenced. A kollekcióban a termékképek sarkában lévő szívvel jelölheted meg a tetsző darabokat.</p><a class="btn btn-dark" href="/kollekcio/">Irány a kollekció</a></div>
    <div class="fav-quote" data-fav-quote hidden>
      <h2 class="h3">Ajánlatot kérek a kedvenceimre</h2>
      <form name="kedvencek" method="POST" action="/koszonjuk/" data-netlify="true" netlify-honeypot="bot-field" data-ajax-form>
        ${hidden("kedvencek")}
        <input type="hidden" name="kedvencek" data-fav-field value="">
        <div class="form-grid">
          <div class="field"><label for="fv-nev">Neved</label><input id="fv-nev" type="text" name="nev" autocomplete="name" required></div>
          <div class="field"><label for="fv-tel">Telefonszámod</label><input id="fv-tel" type="tel" name="telefon" autocomplete="tel" inputmode="tel" required></div>
          <div class="field full"><label for="fv-email">E-mail-címed <span class="muted">(nem kötelező)</span></label><input id="fv-email" type="email" name="email" autocomplete="email"></div>
          <div class="field full"><label for="fv-msg">Megjegyzés <span class="muted">(nem kötelező)</span></label><textarea id="fv-msg" name="uzenet" rows="3" placeholder="Pl. melyik színben, milyen alkalomra szeretnéd?"></textarea></div>
          <div class="form-actions full">${privacyNote}<button class="btn btn-dark btn-block" type="submit">Ajánlatot kérek ezekre</button>${formStatus}</div>
        </div>
      </form>
    </div>
  </div>
</section>`;
  return page({ title: "Kedvenceim – In My Style", description: "A kollekcióban szívvel megjelölt darabjaid, egy kattintással ajánlatkéréshez.", url: "/kedvencek/", noindex: true, active: "kedvencek", jsonld: [breadcrumbLd(crumbs)], body });
}

/* --- ruhatervező --- */
const DESIGNER = {
  pieces: [
    ["ing", "Ing", "ing"], ["ingruha", "Ingruha", "ing-ruha"], ["blezer", "Blézer", "blezer"], ["nadrag", "Nadrág", "nadragok"],
    ["szoknya", "Szoknya", "szoknyak"], ["melleny", "Mellény", "mellenyek"], ["alkalmi", "Alkalmi darab", "alkalmi-ruhak"], ["kabat", "Kabát", "kabatok"],
  ],
  cuts: {
    ing: ["Klasszikus", "Megkötős derekú", "Fodros elejű", "Átlapolt, hasított ujjú"],
    ingruha: ["Midi, megkötős", "Hosszú, harang aljú", "Paszpólozott", "Rövid ujjú, nyári"],
    blezer: ["Egysoros", "Kétsoros", "Megkötős derekú", "Hosszított"],
    nadrag: ["Egyenes szárú", "Szivarnadrág", "Bő szárú", "Hétnyolcados"],
    szoknya: ["Ceruzaszoknya", "Midi harangszoknya", "Rakott szoknya", "A-vonalú"],
    melleny: ["Rövid, karcsúsított", "Hosszú, kétsoros", "Megkötős", "Kosztümhöz illő"],
    alkalmi: ["Egyenes ruha", "Overál", "Kosztüm", "Ruha és blézer együttes"],
    kabat: ["Rövid", "Hosszú, egyenes", "Trencs", "Megkötős derekú"],
  },
  fabrics: [["Pamut poplin", "Friss, könnyen kezelhető, ingekhez ideális"], ["Len és vászon", "Légies, nyári darabokhoz"], ["Krep és szövet", "Szép esésű, blézerhez, nadrághoz"], ["Gyapjú-keverék", "Melegebb, formatartó"], ["Selyem hatású", "Fényes, ünnepi hatás"], ["Még nem tudom", "A konzultáción segítünk választani"]],
  colors: [["Fehér", "#ffffff"], ["Ekrü", "#efe6d2"], ["Bézs és teve", "#c8a37a"], ["Sötétkék", "#1c2b45"], ["Világoskék", "#a9c6e2"], ["Piros", "#c0303a"], ["Rózsaszín", "#e58fb0"], ["Fekete", "#1f1f1f"], ["Csíkos vagy mintás", "repeating-linear-gradient(45deg,#fff 0 6px,#e58fb0 6px 12px)"], ["A konzultáción választok", "conic-gradient(#c0303a,#e8c547,#4d81b3,#e58fb0,#c0303a)"]],
  occasions: ["Iroda és tárgyalás", "Hétköznapok", "Ünnep és rendezvény", "Utazás és szabadidő"],
};
function configuratorTeaser() {
  return `<section class="section-sm"><div class="container"><div class="designer-teaser">
  <div><div class="eyebrow">Újdonság</div><h2 class="h3">Tervezd meg a ruhád hét lépésben</h2><p class="muted">Válaszd ki a ruhadarabot, a fazont, az anyagot és a színt, és mi a díjmentes konzultáción valóra váltjuk.</p></div>
  <a class="btn btn-dark" href="/tervezd-meg/">Tervezés indítása</a></div></div></section>`;
}
function designerPage() {
  const crumbs = [["Főoldal", "/"], ["Tervezd meg a ruhád", "/tervezd-meg/"]];
  const catPhoto = (slug) => (catBySlug[slug] ? catHero(catBySlug[slug]) : "");
  /* A Nadrág és a Mellény csempe saját, viselt ruhát mutató fotót kap (az Oldalképek között külön cserélhető). */
  const WORN = { nadrag: ["jahxr9wPPHcxK0AWCJ8AZaeHQnY.jpeg", "Nadrág"], melleny: ["melleny-viselt-sotetkek.jpg", "Mellény"] };
  const piecePhoto = (v, cat) => (WORN[v] ? slot(`tervezo-${v}`, WORN[v][0], `Tervezd meg a ruhád – „${WORN[v][1]}” csempe (viselt ruhát mutató fotó)`) : catPhoto(cat));
  const radio = (name, val, inner, cls = "dopt") => `<label class="${cls}"><input type="radio" name="${name}" value="${esc(val)}" required>${inner}</label>`;
  const drange = (key, label, min, max, val) => `<div class="range-row"><label for="r-${key}">${label}</label><output data-size-output="${key}" for="r-${key}">${val} cm</output><input id="r-${key}" type="range" name="${key}" min="${min}" max="${max}" value="${val}" data-size-input="${key}"></div>`;
  const step = (n, title, hint, inner) => `<fieldset class="dstep" data-step="${n}"><legend><span class="dnum">${n}/7</span>${title}</legend>${hint ? `<p class="muted">${hint}</p>` : ""}${inner}</fieldset>`;
  const body = `
<section class="page-hero page-hero-plain" aria-labelledby="dz-cim">
  <div class="container">${breadcrumbHtml(crumbs)}<div class="eyebrow">Ruhatervező</div><h1 id="dz-cim">Tervezd meg a ruhád</h1>
  <p class="lead">Hét egyszerű lépésben összeállíthatod, milyen darabot szeretnél, és megadhatod a méreteidet. Az elképzelésedet elküldjük Szilviának, aki felhív, és a díjmentes konzultáción együtt véglegesítitek a részleteket.</p></div>
</section>
<section class="section designer" data-designer>
  <div class="container">
    <div class="dprogress" aria-hidden="true"><span data-progress></span></div>
    <form name="ruhatervezo" method="POST" action="/koszonjuk/" data-netlify="true" netlify-honeypot="bot-field" data-ajax-form data-designer-form>
      ${hidden("ruhatervezo")}
      ${step(1, "Milyen ruhadarabot szeretnél?", "", `<div class="dgrid dgrid-img">${DESIGNER.pieces.map(([v, n, cat]) => radio("darab", n, `${piecePhoto(v, cat) ? pic(piecePhoto(v, cat), "", { sizes: "200px" }) : ""}<span>${esc(n)}</span>`, "dopt dopt-img")).join("")}</div>`)}
      ${step(2, "Milyen fazont?", "A fazonokat a konzultáción a te alkatodhoz igazítjuk.", Object.entries(DESIGNER.cuts).map(([k, list]) => `<div class="dgrid" data-cuts="${k}">${list.map((c) => radio("fazon", c, `<span>${esc(c)}</span>`)).join("")}${radio("fazon", "Még nem tudom", "<span>Még nem tudom</span>")}</div>`).join(""))}
      ${step(3, "Milyen anyagból?", "A szalonban nagy anyagválasztékból választhatsz, és hozott anyaggal is dolgozunk.", `<div class="dgrid">${DESIGNER.fabrics.map(([n, d]) => radio("anyag", n, `<span><b>${esc(n)}</b><small>${esc(d)}</small></span>`)).join("")}</div>`)}
      ${step(4, "Milyen színben?", "", `<div class="dgrid dgrid-color">${DESIGNER.colors.map(([n, c]) => radio("szin", n, `<i style="background:${c}"></i><span>${esc(n)}</span>`, "dopt dopt-color")).join("")}</div>`)}
      ${step(5, "Milyen alkalomra?", "", `<div class="dgrid">${DESIGNER.occasions.map((o) => radio("alkalom", o, `<span>${esc(o)}</span>`)).join("")}</div>`)}
      ${step(6, "Add meg a méreteidet", "A csúszkák tájékoztató jellegűek — a pontos méretet mindig személyesen vesszük fel a szalonban.", `<div class="size-tool" data-size-tool>
          ${sizeFigure()}
          <div class="size-fields">
            ${drange("magassag", "Magasság", 150, 190, 168)}
            ${drange("mellboseg", "Mellbőség", 78, 130, 94)}
            ${drange("derekboseg", "Derékbőség", 60, 120, 76)}
            ${drange("csipoboseg", "Csípőbőség", 80, 135, 100)}
          </div>
        </div>`)}
      <fieldset class="dstep" data-step="7"><legend><span class="dnum">7/7</span>Az elképzelésed összefoglalója</legend>
        <dl class="dsummary" data-summary></dl>
        <div class="form-grid">
          <div class="field"><label for="dz-nev">Neved</label><input id="dz-nev" type="text" name="nev" autocomplete="name" required></div>
          <div class="field"><label for="dz-tel">Telefonszámod</label><input id="dz-tel" type="tel" name="telefon" autocomplete="tel" inputmode="tel" required></div>
          <div class="field full"><label for="dz-email">E-mail-címed <span class="muted">(nem kötelező)</span></label><input id="dz-email" type="email" name="email" autocomplete="email"></div>
          <div class="field full"><label for="dz-msg">Még valami? <span class="muted">(nem kötelező)</span></label><textarea id="dz-msg" name="uzenet" rows="3" placeholder="Pl. határidő, inspirációs kép leírása, különleges kérés"></textarea></div>
          <div class="form-actions full">${privacyNote}<button class="btn btn-dark btn-block" type="submit">Elküldöm az elképzelésem</button>${formStatus}</div>
        </div>
      </fieldset>
      <div class="dnav"><button type="button" class="btn btn-outline" data-prev>Vissza</button><button type="button" class="btn btn-dark" data-next>Tovább</button></div>
    </form>
  </div>
</section>`;
  return page({
    title: "Tervezd meg a ruhád – egyedi méretre | In My Style",
    description: "Állítsd össze az álmaid ruháját hét lépésben: ruhadarab, fazon, anyag, szín, alkalom és méret. Szilvia a díjmentes konzultáción valóra váltja.",
    url: "/tervezd-meg/", active: "tervezd", jsonld: [breadcrumbLd(crumbs)], body,
  });
}

/* --- lookbook --- */
const LOOKBOOK = [
  ["hero-szilvia-2.jpg", "Sötétkék kosztüm, rád szabva", "/kategoria/blezer/"],
  ["Y4sAXNy1J7sbea58QacwT0D9O0.jpg", "A tökéletes fehér ing", "/kategoria/ing/"],
  ["rozsaszin-csikos-ingruha.jpg", "Rózsaszín csíkos ingruha", "/termek/rozsaszin-csikos-ingruha/"],
  ["si9qbKa5ffmxJrftg6g3nZ7Uc.jpg", "Szatén ing ünnepi alkalmakra", "/kategoria/ing/"],
  ["FQMYqbBj47O2wVG4AmlnpeY4PY.jpg", "Égszínkék wrap ing fehér nadrággal", "/kategoria/ing-ruha/"],
  ["sotetkek-fodros-ing.jpg", "Sötétkék fodros ing", "/termek/sotetkek-fodros-ing/"],
  ["1ZtdorXsHBKEc4bN2LHremaGBo.jpg", "Csíkos ing, hétköznapi elegancia", "/kategoria/ing/"],
  ["feher-megkotos-ingruha-szalon.jpg", "Fehér ingruha a szalonban", "/termek/feher-megkotos-ingruha/"],
  ["NF5aKztD4zvcFCh6rvT2ToqpNUo.jpg", "Mélykék öves blézerruha", "/kategoria/blezer/"],
  ["megkotos-ing-kek-viselve.jpg", "Megkötős derekú ing", "/termek/megkotos-dereku-ing/"],
  ["PqalPo2E1o6IkCRlDFZGPw2KVeU.jpeg", "Napfényes sárga nyáron", "/kategoria/blezer/"],
  ["feher-ing-hasitott-ujj-utcan.jpg", "Fehér ing hasított ujjal", "/termek/klasszikus-ing-hasitott-ujjal/"],
  ["FuzmlZu4JwbOrfbz9kuZ30Q7XMM.jpg", "Szabott sötétkék nadrágkosztüm", "/kategoria/nadragok/"],
  ["upWGtveMvi615CIZmXjEm2wyQ4.jpg", "Fehér ing szürke nadrággal", "/kategoria/ing/"],
];
function lookbookPage() {
  const crumbs = [["Főoldal", "/"], ["Lookbook", "/lookbook/"]];
  const live = new Set(PRODUCTS.map(prodUrl));
  /* ha egy termék kikerül a táblázatból, a lookbook-kép a kollekcióra mutat, nem egy nem létező oldalra */
  const items = LOOKBOOK.filter(([f]) => fs.existsSync(path.join(ROOT, "assets/photos", f))).map(([f, t, u]) => [f, t, u.startsWith("/termek/") && !live.has(u) ? "/kollekcio/" : u]);
  const body = `
<section class="lookbook" aria-labelledby="lb-cim" data-lookbook>
  <div class="lb-head container">${breadcrumbHtml(crumbs)}<h1 id="lb-cim">Lookbook</h1><p class="lead">Sportos elegancia, kényelem és nőiesség – válogatás az In My Style darabjaiból.</p></div>
  <div class="lb-track" data-lb-track tabindex="0" aria-label="Lookbook képek, lapozható">
    ${items.map(([f, cap, url], i) => `<figure class="lb-slide" aria-label="${i + 1} / ${items.length}">${pic(slot(`lookbook-${i + 1}`, f, `Lookbook – ${i + 1}. kép: ${cap}`), cap, { eager: i < 2 })}<figcaption><span>${String(i + 1).padStart(2, "0")}</span><b>${esc(cap)}</b><a href="${url}">Megnézem →</a></figcaption></figure>`).join("")}
  </div>
  <div class="lb-nav container"><button type="button" class="icon-link" data-lb-prev aria-label="Előző kép">←</button><output data-lb-count>1 / ${items.length}</output><button type="button" class="icon-link" data-lb-next aria-label="Következő kép">→</button><a class="btn btn-dark" href="/tervezd-meg/">Ilyet szeretnék</a></div>
</section>
${contactSection()}`;
  return page({ title: "Lookbook – In My Style, Budapest", description: "Lapozz bele az In My Style lookbookjába: egyedi méretre készült ingek, ingruhák, blézerek és kosztümök, sportos eleganciával.", url: "/lookbook/", active: "lookbook", image: "/assets/photos/" + items[0][0], jsonld: [breadcrumbLd(crumbs)], body });
}

/* --- Facebook-posztok a főoldalon --- */
/* Limitált darabok: a táblázatban a „Limitált darabok” kategóriába tett termékek kerülnek ide. */
function limitedSection() {
  const c = catBySlug["limitalt-darabok"], items = PRODUCTS.filter((p) => p.category === "limitalt-darabok");
  if (!c || !items.length) return "";
  return `<section class="section limited" id="limitalt" aria-labelledby="limitalt-cim">
  <div class="container">
    <div class="section-head-row">
      <div class="section-head">
        <div class="eyebrow">Limitált darabok</div>
        <h2 class="h2" id="limitalt-cim">Csak néhány darab, amíg a készlet tart</h2>
        <p class="lead">${esc(c.intro)}</p>
      </div>
      <a class="link-arrow" href="${catUrl(c)}">Összes limitált darab</a>
    </div>
    <div class="product-grid">${items.slice(0, 4).map((p) => productCard(p)).join("")}</div>
  </div>
</section>`;
}

/* Vendégfotók: a táblázat „Vendégfotók” lapjáról (vagy a data/vendegfotok.json fájlból). */
function guestSection() {
  if (!GUESTS.length) return "";
  return `<section class="section-sm guests" id="vendegfotok" aria-labelledby="vendeg-cim">
  <div class="container">
    <div class="section-head center">
      <div class="eyebrow">Vendégfotók</div>
      <h2 class="h2" id="vendeg-cim">Vendégeink az In My Style ruháikban</h2>
      <p class="lead">Közös pillanatok a szalonból, és fotók, amelyeket vendégeink küldtek nekünk.</p>
    </div>
    <div class="guest-grid">${GUESTS.map((g, i) => `<figure class="guest reveal"><a href="/assets/photos/${g.photo}" data-guest="${i}">${pic(g.photo, g.caption || "Vendégünk In My Style ruhában", { sizes: "(max-width: 700px) 50vw, 25vw" })}</a>${g.caption ? `<figcaption>${esc(g.caption)}</figcaption>` : ""}</figure>`).join("")}</div>
  </div>
</section>`;
}

function facebookSection() {
  const src = `https://www.facebook.com/plugins/page.php?href=${encodeURIComponent(SITE.facebook)}&tabs=timeline&width=500&height=640&small_header=false&adapt_container_width=true&hide_cover=false&show_facepile=true&locale=hu_HU`;
  return `<section class="section bg-soft" id="facebook" aria-labelledby="fb-cim">
  <div class="container fb-layout">
    <div class="split-body">
      <div class="eyebrow">Facebook</div>
      <h2 class="h2" id="fb-cim">Friss hírek a szalonból</h2>
      <p class="lead">Új darabok, akciók és ünnepi nyitvatartás: a Facebook-oldalunkon mindig elsőként jelennek meg.</p>
      <p class="muted">${SITE.fbRating.percent}% ajánl minket ${SITE.fbRating.count} értékelés alapján.</p>
      <div class="hero-actions" style="justify-content:flex-start"><a class="btn btn-dark" href="${SITE.facebook}" target="_blank" rel="noopener">${I.facebook}Kövess a Facebookon</a><a class="btn btn-outline" href="${SITE.messenger}" target="_blank" rel="noopener">${I.messenger}Írj Messengeren</a></div>
    </div>
    <div class="fb-frame" data-click-embed='<iframe src="${src}" width="500" height="640" title="Az In My Style Facebook-oldalának bejegyzései" style="border:none;overflow:hidden" scrolling="no" frameborder="0" allowfullscreen="true" allow="encrypted-media; picture-in-picture; web-share" loading="lazy"></iframe>'>
      <div class="fb-placeholder">${I.facebook}<p>A legfrissebb Facebook-bejegyzéseink itt jelennek meg.</p><button type="button" class="btn btn-dark" data-embed-load>Bejegyzések megjelenítése</button><small>A betöltéssel a Facebook sütiket helyezhet el a böngésződben.</small></div>
    </div>
  </div>
</section>`;
}

function privacyPage() {
  const crumbs = [["Főoldal", "/"], ["Adatkezelési tájékoztató", "/adatkezelesi-tajekoztato/"]];
  const content = fs.readFileSync(path.join(ROOT, "src/content/adatkezeles.html"), "utf8");
  const body = `
<section class="page-hero page-hero-plain"><div class="container">${breadcrumbHtml(crumbs)}<h1>Adatkezelési tájékoztató</h1><p class="lead">Az In My Style (Mitterer Szilvia E.V.) adatkezelési tájékoztatója.</p></div></section>
<section class="section"><div class="container legal">${content}</div></section>`;
  return page({ title: "Adatkezelési tájékoztató – In My Style", description: "Az In My Style (Mitterer Szilvia E.V.) weboldalának adatkezelési tájékoztatója.", url: "/adatkezelesi-tajekoztato/", jsonld: [breadcrumbLd(crumbs)], body });
}

function noticePage({ url, title, h1, lead, noindex = true }) {
  const body = `<section class="section notice"><div class="container">
  <div class="eyebrow no-rule">In My Style</div>
  <h1 class="h1">${h1}</h1>
  <p class="lead">${lead}</p>
  <div class="actions"><a class="btn btn-dark" href="/">Vissza a főoldalra</a><a class="btn btn-outline" href="/#kollekcio">Kollekció</a></div>
</div></section>`;
  return page({ title, description: lead, url, noindex, body });
}

/* ---------------- write ---------------- */
function write(rel, html) {
  const out = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
}
function copyDir(src, dst, filter = () => true) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d, filter);
    else if (filter(s)) fs.copyFileSync(s, d);
  }
}

// adatellenőrzés
const slugs = new Set();
for (const p of PRODUCTS) {
  if (!catBySlug[p.category]) throw new Error(`Ismeretlen kategória: "${p.category}" (${p.name})`);
  if (!p.slug || slugs.has(p.slug)) throw new Error(`Hiányzó vagy ismétlődő termék-slug: ${p.name}`);
  slugs.add(p.slug);
}

fs.rmSync(DIST, { recursive: true, force: true });
copyDir(path.join(ROOT, "assets"), path.join(DIST, "assets"), (f) => !f.includes(`${path.sep}photos${path.sep}`));
copyDir(path.join(ROOT, "css"), path.join(DIST, "css"));
fs.mkdirSync(path.join(DIST, "js"), { recursive: true });
fs.copyFileSync(path.join(ROOT, "js/main.js"), path.join(DIST, "js/main.js"));

write("index.html", homePage());
CATEGORIES.forEach((c) => write(`kategoria/${c.slug}/index.html`, categoryPage(c)));
PRODUCTS.forEach((p) => write(`termek/${p.slug}/index.html`, productPage(p)));
write("akcio/index.html", salePage());
write("dress-club/index.html", dressClubPage());
write("szolgaltatasok/index.html", servicesHubPage());
for (const sv of SERVICES) write(`szolgaltatasok/${sv.slug}/index.html`, servicePage(sv));
write("kollekcio/index.html", collectionPage());
write("kedvencek/index.html", favoritesPage());
write("tervezd-meg/index.html", designerPage());
write("lookbook/index.html", lookbookPage());
write("adatkezelesi-tajekoztato/index.html", privacyPage());
write("koszonjuk/index.html", noticePage({ url: "/koszonjuk/", title: "Köszönjük! – In My Style", h1: "Köszönjük, megkaptuk!", lead: "Hamarosan felvesszük veled a kapcsolatot. Ha sürgős, hívj minket bátran: " + SITE.phone + "." }));
write("404.html", noticePage({ url: "/404.html", title: "Az oldal nem található – In My Style", h1: "Ez az oldal nem található", lead: "Lehet, hogy a keresett oldal megszűnt vagy átköltözött. Nézz körül a kollekcióban, vagy térj vissza a főoldalra." }));

// sitemap + robots + átirányítások
const today = new Date().toISOString().slice(0, 10);
const urls = ["/", "/kollekcio/", "/tervezd-meg/", "/lookbook/", "/akcio/", "/dress-club/", "/szolgaltatasok/", ...SERVICES.map(serviceUrl), "/adatkezelesi-tajekoztato/", ...CATEGORIES.map(catUrl), ...PRODUCTS.map(prodUrl)];
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${SITE.url}${u}</loc><lastmod>${today}</lastmod></url>`).join("\n")}\n</urlset>\n`);
write("robots.txt", `User-agent: *\nAllow: /\nDisallow: /koszonjuk/\n\nSitemap: ${SITE.url}/sitemap.xml\n`);
const redirects = [
  "/index.html / 301",
  "/kategoria.html slug=:slug /kategoria/:slug/ 301",
  "/kategoria.html /#kollekcio 301",
  "/termek.html /#kollekcio 301",
  "/akcio.html /akcio/ 301",
  "/gdpr.html /adatkezelesi-tajekoztato/ 301",
  "/gdpr /adatkezelesi-tajekoztato/ 301",
  "/kategoria_ing /kategoria/ing/ 301",
  "/kategoria_ing/* /kategoria/ing/ 301",
  ...CATEGORIES.filter((c) => c.legacy && c.legacy !== c.slug).map((c) => `/kategoria/${c.legacy}/ /kategoria/${c.slug}/ 301`),
  ...CATEGORIES.filter((c) => c.legacy && c.legacy !== c.slug).map((c) => `/kategoria/${c.legacy} /kategoria/${c.slug}/ 301`),
  ...CATEGORIES.flatMap((c) => (c.aliases || []).flatMap((a) => [`/kategoria/${a}/ /kategoria/${c.slug}/ 301`, `/kategoria/${a} /kategoria/${c.slug}/ 301`])),
];
redirects.push("/kategoria/kituzok/ /#kollekcio 301", "/kategoria/kituzok /#kollekcio 301", "/kategoria/kituzo/ /#kollekcio 301", "/termek/estelyi-overal/ /termek/elegans-overal/ 301", "/termek/feher-ing-hasitott-ujjal/ /termek/klasszikus-ing-hasitott-ujjal/ 301", "/termek/unnepi-kollekcio-darab/ /kategoria/unnepi-kollekcio/ 301");
write("_redirects", redirects.join("\n") + "\n");
write("js/help-data.json", HELP_JSON);
/* Az Oldalképek lap ebből a listából tudja, milyen képhelyek vannak az oldalon. */
write("oldalkepek.json", JSON.stringify(Object.values(SLOTS), null, 1));

// csak a ténylegesen használt fotók kerülnek ki
const used = new Set();
for (const f of fs.readdirSync(DIST, { recursive: true })) {
  if (!String(f).endsWith(".html")) continue;
  const html = fs.readFileSync(path.join(DIST, String(f)), "utf8");
  for (const m of html.matchAll(/\/assets\/photos\/([^"'\s)?]+)/g)) used.add(m[1]);
}
fs.mkdirSync(path.join(DIST, "assets/photos"), { recursive: true });
for (const f of used) {
  const src = path.join(ROOT, "assets/photos", f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(DIST, "assets/photos", f));
}

/* Angol és francia változat (/en/, /fr/) – lásd scripts/i18n.mjs */
const { translateSite } = await import("./i18n.mjs");
translateSite({ DIST, ROOT, PRODUCTS, SITE_URL: SITE.url });

console.log(`Kész: ${CATEGORIES.length} kategória, ${PRODUCTS.length} termék, ${urls.length} URL a sitemapben → dist/`);
