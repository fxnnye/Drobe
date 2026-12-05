// Bilder laden, Bild-Vektor (CLIP), Farbe aus dem freigestellten Bild (Teil der App, Reihenfolge siehe index.html)
/* ---------- Bilder ---------- */
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}
function canvasBlob(canvas, type, q) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, q));
}

/* ---------- Platzsparend speichern ---------- */
// Beim Bearbeiten wird verlustfrei gearbeitet (PNG). Erst ganz zum Schluss, nach dem Freistellen, wird für das Speichern umgewandelt:
// WebP ist viel kleiner und behält die Durchsichtigkeit. Kann der Browser selbst kein WebP erzeugen (Safari, iPhone), rechnet der
// mitgelieferte Encoder (libwebp in vendor/webp, wird erst beim ersten Bedarf geladen). Lädt der nicht, werden Fotos ohne
// durchsichtige Stellen als JPEG gespeichert; freigestellte Bilder bleiben PNG, damit der Hintergrund weg bleibt.
let webpModule = null;
function loadWebpEncoder() {
  if (!webpModule) {
    webpModule = (async () => {
      const [{ default: factory }, res] = await Promise.all([import('./vendor/webp/webp_enc.js'), fetch('vendor/webp/webp_enc.wasm')]);
      if (!res.ok) throw new Error('WebP-Encoder: ' + res.status);
      return factory({ noInitialRun: true, wasmBinary: await res.arrayBuffer() });
    })().catch((e) => { webpModule = null; throw e; }); // z. B. offline: beim nächsten Bild noch einmal
  }
  return webpModule;
}
// Einstellungen von libwebp (alle Felder sind Pflicht); Durchsichtigkeit bleibt in voller Güte
const WEBP_OPTIONS = {
  target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50, filter_strength: 60, filter_sharpness: 0, filter_type: 1, partitions: 0,
  segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0, partition_limit: 0, alpha_compression: 1, alpha_filtering: 1,
  alpha_quality: 100, lossless: 0, exact: 0, image_hint: 0, emulate_jpeg_size: 0, thread_level: 0, low_memory: 0, near_lossless: 100,
  use_delta_palette: 0, use_sharp_yuv: 0,
};
async function encodeWebp(canvas, q) {
  const encoder = await loadWebpEncoder();
  const { width, height } = canvas;
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const out = encoder.encode(pixels, width, height, { ...WEBP_OPTIONS, quality: Math.round(q * 100) });
  if (!out) throw new Error('WebP-Encoder: Fehler beim Umwandeln');
  return new Blob([out], { type: 'image/webp' });
}
function isSolid(canvas) {
  const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return false;
  return true;
}
async function encodeSmall(canvas, q = 0.8) {
  const own = await canvasBlob(canvas, 'image/webp', q);
  if (own && own.type === 'image/webp') return own;
  try { return await encodeWebp(canvas, q); } catch (e) { console.warn('Ohne WebP gespeichert', e); }
  if (isSolid(canvas)) return canvasBlob(canvas, 'image/jpeg', Math.min(0.9, q + 0.04));
  return canvasBlob(canvas, 'image/png');
}
// Fertiges Bild fürs Speichern umwandeln; wird es dadurch nicht kleiner, bleibt es, wie es ist
async function toStore(blob) {
  if (!blob || blob.type === 'image/webp') return blob;
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    const out = await encodeSmall(c);
    c.width = c.height = 0;
    return out && out.size < blob.size ? out : blob;
  } catch (e) {
    console.warn('Bild bleibt unverändert', e);
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}


/* ---------- Ähnliche Teile: Bild-Vektor (CLIP) im Browser berechnen ---------- */
const EMBED_LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2/+esm';
const EMBED_MODEL = 'Xenova/clip-vit-base-patch32';
let embedder = null;
// Solange das Freistellen läuft (großes KI-Modell), werden die Bildmodelle weder geladen noch benutzt: am Handy würde der Speicher knapp
let heavyBusy = 0;
// Im Browser am Handy (nicht in der iPhone-App) reicht der Arbeitsspeicher nicht für beide KI-Modelle: die Seite wird dann
// einfach beendet. Deshalb läuft dort beim Hochladen nur das Freistellen, nichts lädt von selbst das große Bildmodell.
const phoneBrowser = () => matchMedia('(pointer: coarse)').matches && !window.webkit?.messageHandlers?.jawnzCut;
const busyErr = () => new Error('Freistellen läuft, Bildmodell pausiert');
async function loadEmbedder() {
  if (!embedder) {
    if (heavyBusy) throw busyErr();
    embedder = (async () => {
      const T = await import(EMBED_LIB);
      const processor = await T.AutoProcessor.from_pretrained(EMBED_MODEL);
      const model = await T.CLIPVisionModelWithProjection.from_pretrained(EMBED_MODEL, { dtype: 'q8' });
      return { T, processor, model };
    })().catch((e) => { embedder = null; throw e; });
  }
  return embedder;
}
// Vektor (512 Zahlen, normiert) zu einem Teilbild; durchsichtiger Hintergrund wird weiß
async function embedBlob(blob) {
  const { T, processor, model } = await loadEmbedder();
  const url = URL.createObjectURL(blob);
  let img;
  try { img = await loadImage(url); } finally { URL.revokeObjectURL(url); }
  const c = document.createElement('canvas'); c.width = 224; c.height = 224;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 224, 224);
  const k = Math.min(224 / img.naturalWidth, 224 / img.naturalHeight);
  g.drawImage(img, (224 - img.naturalWidth * k) / 2, (224 - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
  const raw = await T.RawImage.fromBlob(await canvasBlob(c, 'image/jpeg', 0.92));
  const { image_embeds } = await model(await processor(raw));
  return Array.from(image_embeds.normalize().data, (v) => Math.round(v * 1e4) / 1e4);
}
// Kleidungsart automatisch erkennen (CLIP, ohne Training): Bild-Vektor gegen Textbeschreibungen je Kategorie vergleichen
const CLASS_PROMPTS = {
  Jacken: ['a photo of a jacket', 'a photo of a coat', 'a photo of a bomber jacket', 'a photo of a puffer jacket'],
  Pullover: ['a photo of a hoodie', 'a photo of a sweater', 'a photo of a sweatshirt', 'a photo of a knitted jumper'],
  Shirts: ['a photo of a t-shirt', 'a photo of a shirt', 'a photo of a polo shirt', 'a photo of a tank top'],
  Hosen: ['a photo of pants', 'a photo of jeans', 'a photo of trousers', 'a photo of shorts'],
  Schuhe: ['a photo of shoes', 'a photo of sneakers', 'a photo of boots', 'a photo of sandals'],
  Taschen: ['a photo of a bag', 'a photo of a backpack', 'a photo of a handbag', 'a photo of a shoulder bag'],
  Schmuck: ['a photo of jewelry', 'a photo of a necklace', 'a photo of a ring', 'a photo of a watch'],
  Caps: ['a photo of a cap', 'a photo of a beanie', 'a photo of a hat'],
  Gürtel: ['a photo of a belt', 'a photo of a leather belt'],
};
let textModel = null;
function loadTextModel() {
  if (!textModel) {
    if (heavyBusy) return Promise.reject(busyErr());
    textModel = (async () => {
      const { T } = await loadEmbedder();
      const tok = await T.AutoTokenizer.from_pretrained(EMBED_MODEL);
      const tm = await T.CLIPTextModelWithProjection.from_pretrained(EMBED_MODEL, { dtype: 'q8' });
      return { tok, tm };
    })().catch((e) => { textModel = null; throw e; });
  }
  return textModel;
}
// Bildmodelle (Bild und Text) aus dem Speicher nehmen; beim nächsten Gebrauch werden sie neu geladen (aus dem Cache, ohne Download)
async function releaseEmbedder() {
  const parts = [embedder, textModel];
  embedder = null; textModel = null;
  for (const p of parts) {
    try { const m = await p; if (m) for (const k of ['model', 'tm']) if (m[k] && m[k].dispose) await m[k].dispose(); } catch (e) { /* war nie geladen */ }
  }
}
const textVec = async (p) => {
  const { tok, tm } = await loadTextModel();
  const { text_embeds } = await tm(tok([p], { padding: true, truncation: true }));
  return Float32Array.from(text_embeds.normalize().data);
};
let textEmbs = null;
function loadTextEmbs() {
  if (!textEmbs) {
    textEmbs = (async () => {
      const { tok, tm } = await loadTextModel();
      const out = [];
      for (const [cat, ps] of Object.entries(CLASS_PROMPTS)) {
        for (const p of ps) {
          const { text_embeds } = await tm(tok([p], { padding: true, truncation: true }));
          out.push({ cat, v: text_embeds.normalize().data });
        }
      }
      return out;
    })().catch((e) => { textEmbs = null; throw e; });
  }
  return textEmbs;
}
// Liefert [Kategorie, Wahrscheinlichkeit] für das wahrscheinlichste Ergebnis
async function classifyBlob(blob) {
  const [emb, texts] = await Promise.all([embedBlob(blob), loadTextEmbs()]);
  const best = {};
  for (const t of texts) {
    let s = 0;
    for (let i = 0; i < emb.length; i++) s += emb[i] * t.v[i];
    best[t.cat] = Math.max(best[t.cat] ?? -9, s);
  }
  const cats = Object.keys(best), ex = cats.map((c) => Math.exp(100 * best[c])), z = ex.reduce((a, b) => a + b, 0);
  return cats.map((c, i) => [c, ex[i] / z]).sort((a, b) => b[1] - a[1])[0];
}
// Fotosuche: aus dem Foto auch Marke (Logo, Aufdruck, Schriftzug) und Farbe erkennen, nicht nur den Gesamteindruck
const COLOR_EN = { Schwarz: 'black', Weiß: 'white', Grau: 'gray', Beige: 'beige', Braun: 'brown', Rot: 'red', Orange: 'orange', Gelb: 'yellow', Grün: 'green', Blau: 'blue', Lila: 'purple', Rosa: 'pink' };
const dotv = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const softTop = (scores) => { const ex = scores.map((s) => Math.exp(100 * s)), z = ex.reduce((a, b) => a + b, 0); let k = 0; ex.forEach((e, i) => { if (e > ex[k]) k = i; }); return [k, ex[k] / z]; };
// Marken, die man am Logo oder Aufdruck erkennt (klein gehalten, damit die einmalige Berechnung schnell geht)
const LOGO_BRANDS = ['Nike', 'Adidas', 'Puma', 'New Balance', 'Reebok', 'Converse', 'Vans', 'Jordan', 'Under Armour', 'Champion', 'Lacoste', 'Fila', 'Kappa', 'Stüssy', 'Supreme', 'Palace', 'Carhartt', 'Patagonia', 'The North Face', 'Stone Island', 'Moncler', 'Ralph Lauren', 'Tommy Hilfiger', 'Calvin Klein', "Levi's", 'Gucci', 'Louis Vuitton', 'Balenciaga', 'Off-White', 'Essentials', 'Bape', 'Comme des Garçons', 'Burberry', 'Versace', 'Prada', 'Dior', 'Chanel', 'Diesel', 'Hugo Boss', 'Gap', 'Trapstar', 'Corteiz', 'Chrome Hearts', 'Kith', 'Obey', 'Thrasher', 'Hollister', 'Abercrombie & Fitch', 'Guess', 'Dickies', 'Columbia', 'Salomon', 'Asics', 'Timberland', 'Arc\'teryx'];
// Mehrere Texte in einem Durchgang (stapelweise, mit Pausen, damit die Seite nicht einfriert)
async function textVecs(prompts) {
  const { tok, tm } = await loadTextModel();
  const out = [];
  for (let i = 0; i < prompts.length; i += 8) {
    const { text_embeds } = await tm(tok(prompts.slice(i, i + 8), { padding: true, truncation: true }));
    const n = text_embeds.dims[0], d = text_embeds.dims[1], data = text_embeds.normalize().data;
    for (let r = 0; r < n; r++) out.push(Float32Array.from(data.slice(r * d, (r + 1) * d)));
    await new Promise((res) => setTimeout(res, 0));
  }
  return out;
}
let brandVecs = null;
function loadBrandVecs() {
  if (!brandVecs) {
    brandVecs = (async () => {
      const KEY = 'jawnz-brandvec-v2', names = LOGO_BRANDS;
      try {
        const c = JSON.parse(localStorage.getItem(KEY));
        if (c && c.n === names.join('|') && c.v.length === names.length) return names.map((b, i) => ({ b, v: Float32Array.from(c.v[i]) }));
      } catch (e) { /* neu berechnen */ }
      const vs = await textVecs(names.map((b) => `a photo of clothing with the ${b} logo`));
      const out = names.map((b, i) => ({ b, v: vs[i] }));
      try { localStorage.setItem(KEY, JSON.stringify({ n: names.join('|'), v: out.map((x) => Array.from(x.v, (n) => Math.round(n * 1e4) / 1e4)) })); } catch (e) { /* Speicher voll: egal */ }
      return out;
    })().catch((e) => { brandVecs = null; throw e; });
  }
  return brandVecs;
}
let colorVecs = null;
const loadColorVecs = () => colorVecs || (colorVecs = textVecs(Object.values(COLOR_EN).map((en) => `a ${en} piece of clothing`)).then((vs) => Object.keys(COLOR_EN).map((de, i) => ({ de, v: vs[i] }))).catch((e) => { colorVecs = null; throw e; }));
let plainVecs = null;
const loadPlainVecs = () => plainVecs || (plainVecs = textVecs(['a plain piece of clothing without any logo or print', 'a photo of clothing', 'a garment with a graphic print']).catch((e) => { plainVecs = null; throw e; }));
// Liefert { emb, brand, color }: Bild-Vektor plus – nur bei klarer Erkennung – Marke und Farbe
async function describePhoto(blob) {
  const emb = await embedBlob(blob);
  const out = { emb, brand: null, color: null };
  try {
    const [bv, pv, cv] = await Promise.all([loadBrandVecs(), loadPlainVecs(), loadColorVecs()]);
    const [k, p] = softTop([...bv.map((x) => dotv(emb, x.v)), ...pv.map((v) => dotv(emb, v))]);
    if (k < bv.length && p >= 0.5) out.brand = bv[k].b;
    const [ci, cp] = softTop(cv.map((x) => dotv(emb, x.v)));
    if (cp >= 0.45) out.color = cv[ci].de;
  } catch (e) { console.warn('Marken-/Farberkennung nicht möglich', e); }
  return out;
}
// Öffentliche Teile ohne Vektor nach und nach berechnen (im Hintergrund, einmalig pro Teil)
let embedBusy = false;
async function backfillEmbeddings() {
  if (embedBusy || phoneBrowser() || !navigator.onLine || !Cloud.user()) return; // Vektoren fürs Handy rechnet später der Computer
  const todo = items.filter((i) => !i.emb && i.blob && visOf(i) !== 'private');
  if (!todo.length) return;
  embedBusy = true;
  try {
    for (const it of todo) {
      it.emb = await embedBlob(it.blob);
      await dbPut('items', it);
    }
  } catch (e) { console.warn('Vektor-Berechnung nicht möglich', e); } finally { embedBusy = false; }
}
setTimeout(() => backfillEmbeddings(), 8000);

$('itSimilar').addEventListener('click', async () => {
  const it = state.editingItem, box = $('itSimilarBox'), btn = $('itSimilar');
  if (!it || !Cloud.user()) { box.replaceChildren(Object.assign(document.createElement('p'), { className: 'muted small', textContent: 'Dafür musst du angemeldet sein.' })); return; }
  btn.disabled = true;
  const note = (t) => box.replaceChildren(Object.assign(document.createElement('p'), { className: 'muted small', textContent: t }));
  note('Suche ähnliche Teile … (beim ersten Mal wird ein kleines Bildmodell geladen)');
  try {
    const emb = it.emb || (it.emb = await embedBlob(it.blob));
    await dbPut('items', it);
    const { data, error } = await Cloud.client().rpc('similar_public_items', { p_emb: '[' + emb.join(',') + ']' });
    if (error) throw error;
    if (!data || !data.length) return note('Noch keine ähnlichen öffentlichen Teile von anderen.');
    await Profile.showItems(data, box, () => false);
  } catch (e) { console.error(e); note('Die Suche nach ähnlichen Teilen hat nicht geklappt.'); } finally { btn.disabled = false; }
});

/* ---------- Farbe automatisch aus dem freigestellten Bild ---------- */
const COLORS = ['Schwarz', 'Weiß', 'Grau', 'Beige', 'Braun', 'Rot', 'Orange', 'Gelb', 'Grün', 'Blau', 'Lila', 'Rosa'];
function hslOf(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
// Farbton → Name (für Flächen, die einen erkennbaren Farbton haben)
function hueName(h, s, l) {
  if (h >= 15 && h < 65 && s < 0.5 && l >= 0.45) return 'Beige';
  if (h >= 10 && h < 50 && l < 0.42) return 'Braun';
  if (h < 15 || h >= 345) return l > 0.7 ? 'Rosa' : 'Rot';
  if (h < 45) return 'Orange';
  if (h < 70) return 'Gelb';
  if (h < 165) return 'Grün';
  if (h < 255) return 'Blau';
  if (h < 295) return 'Lila';
  return 'Rosa';
}
// Dunkle Flächen mit Farbton bleiben Farbe (Navy, Dunkelgrün, Bordeaux), nur wirklich dunkle oder farblose werden Schwarz; blasse Töne bleiben Farbe statt Grau
function colorName(r, g, b) {
  const [h, s, l] = hslOf(r, g, b);
  if (l < 0.08 || (l < 0.16 && s < 0.25)) return 'Schwarz';
  if (l > 0.9 && s < 0.4) return 'Weiß';
  // Helle, blasse Flächen (Creme, Off-White) haben in HSL oft hohe Sättigung, sind aber praktisch weiß/beige
  const ch = (Math.max(r, g, b) - Math.min(r, g, b));
  if (l > 0.72 && ch < 70 && h >= 20 && h < 120) return h < 65 && ch >= 25 ? 'Beige' : 'Weiß';
  if (s < 0.08) return l > 0.82 ? 'Weiß' : (h >= 15 && h < 65 && s >= 0.05 && l >= 0.45) ? 'Beige' : 'Grau';
  return hueName(h, s, l);
}
// Häufigste Farbe der sichtbaren Pixel; nur bei freigestellten Bildern (mit durchsichtigem Hintergrund), sonst null
async function detectColor(blob) {
  try {
    const url = URL.createObjectURL(blob);
    let img;
    try { img = await loadImage(url); } finally { URL.revokeObjectURL(url); }
    const k = Math.min(1, 120 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data;
    const sum = {}; let seen = 0, clear = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 40) { clear++; continue; }
      if (px[i + 3] < 200) continue;
      seen++;
      const n = colorName(px[i], px[i + 1], px[i + 2]);
      const s = sum[n] || (sum[n] = { n: 0, r: 0, g: 0, b: 0 });
      s.n++; s.r += px[i]; s.g += px[i + 1]; s.b += px[i + 2];
    }
    if (seen < 30 || clear < w * h * 0.03) return null;
    // Grau und Beige liegen eng beieinander und Schatten mischen sie: erst zusammenfassen, dann nach dem Farbstich entscheiden
    if (sum.Grau && sum.Beige) {
      for (const k of ['n', 'r', 'g', 'b']) sum.Grau[k] += sum.Beige[k];
      delete sum.Beige;
    }
    let [name, top] = Object.entries(sum).sort((x, y) => y[1].n - x[1].n)[0];
    if (name === 'Grau' || name === 'Beige') {
      const warm = (top.r - top.b) / top.n, light = (top.r + top.g + top.b) / (3 * top.n * 255);
      if (warm >= 9 && light >= 0.4) name = 'Beige';
      else {
        // Grau mit erkennbarem Farbstich (egal welcher Farbe) zählt als diese Farbe
        const m = [top.r, top.g, top.b].map((v) => v / top.n), chroma = Math.max(...m) - Math.min(...m);
        const [h, s, l] = hslOf(...m);
        name = chroma >= 10 && light > 0.2 && l < 0.9 ? hueName(h, Math.max(s, 0.2), l) : 'Grau';
      }
    }
    const hex = '#' + [top.r, top.g, top.b].map((v) => Math.round(v / top.n).toString(16).padStart(2, '0')).join('');
    return { color: name, hex };
  } catch (e) { return null; }
}
const applyColor = (rec, c) => { if (c) { rec.color = c.color; rec.hex = c.hex; } };

/* ---------- Pipette: Farbe selbst aus dem Foto wählen ---------- */
// Genaue Farbtöne [Name, Hex, Farbe im Filter]; zu einem gewählten Hex-Code zählt der Ton, der fürs Auge am nächsten liegt
const SHADES = [
  ['Schwarz', '#111111', 'Schwarz'], ['Anthrazit', '#36383b', 'Grau'], ['Dunkelgrau', '#55575a', 'Grau'], ['Grau', '#8c8c8c', 'Grau'], ['Hellgrau', '#c9cacc', 'Grau'],
  ['Weiß', '#ffffff', 'Weiß'], ['Off-White', '#f3f1ec', 'Weiß'],
  ['Creme', '#f2e8cf', 'Beige'], ['Ecru', '#e3d9c0', 'Beige'], ['Beige', '#d8c3a5', 'Beige'], ['Sand', '#c9b48f', 'Beige'], ['Khaki', '#a39a6b', 'Beige'],
  ['Taupe', '#8b7d6f', 'Braun'], ['Camel', '#b98a52', 'Braun'], ['Cognac', '#9a5b2e', 'Braun'], ['Braun', '#6b4a32', 'Braun'], ['Dunkelbraun', '#3f2b1e', 'Braun'],
  ['Rot', '#c4202e', 'Rot'], ['Koralle', '#ee6a5f', 'Rot'], ['Dunkelrot', '#931a1c', 'Rot'], ['Bordeaux', '#6d1f2f', 'Rot'],
  ['Orange', '#ee7a1a', 'Orange'], ['Apricot', '#f4b183', 'Orange'], ['Terracotta', '#c1633f', 'Orange'], ['Rostrot', '#a4482a', 'Orange'],
  ['Gelb', '#f5d21f', 'Gelb'], ['Hellgelb', '#f7e98e', 'Gelb'], ['Senfgelb', '#d6a516', 'Gelb'], ['Neongelb', '#d7f524', 'Gelb'],
  ['Grün', '#2e9e4b', 'Grün'], ['Hellgrün', '#8fd16a', 'Grün'], ['Mint', '#b4e4cb', 'Grün'], ['Salbeigrün', '#9caf88', 'Grün'], ['Oliv', '#6b6f3a', 'Grün'], ['Dunkelgrün', '#2f4a3a', 'Grün'], ['Flaschengrün', '#0f5132', 'Grün'],
  ['Blau', '#2f6fd6', 'Blau'], ['Königsblau', '#2a46c0', 'Blau'], ['Dunkelblau', '#1d3573', 'Blau'], ['Navy', '#1f2a44', 'Blau'], ['Jeansblau', '#4a6a94', 'Blau'], ['Hellblau', '#a9c4e0', 'Blau'], ['Babyblau', '#cfe2f3', 'Blau'], ['Petrol', '#14606b', 'Blau'], ['Türkis', '#2fbfb3', 'Blau'],
  ['Lila', '#7d3c98', 'Lila'], ['Flieder', '#b9a1d1', 'Lila'], ['Aubergine', '#4a2342', 'Lila'],
  ['Rosa', '#e8b4bc', 'Rosa'], ['Altrosa', '#c08a8f', 'Rosa'], ['Pink', '#e83e8c', 'Rosa'], ['Fuchsia', '#c2187a', 'Rosa'],
];
const rgbOfHex = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOfRgb = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
// CIELAB: Abstände darin entsprechen ungefähr dem, was das Auge als ähnlich sieht
function labOf(hex) {
  const [r, g, b] = rgbOfHex(hex).map((v) => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; });
  const f = (t) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
let shadeLabs = null;
function exactShade(hex) {
  shadeLabs = shadeLabs || SHADES.map((s) => labOf(s[1]));
  const p = labOf(hex);
  let best = 0, dist = Infinity;
  shadeLabs.forEach((q, i) => { const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (d < dist) { dist = d; best = i; } });
  return { name: SHADES[best][0], base: SHADES[best][2], hex: hex.toLowerCase() };
}
// Selbst gewählter Ton eines Teils: eigene Teile tragen hex und pick, öffentliche liefern ihn als shade
function shadeOf(it) {
  const hex = it.shade || (it.pick ? it.hex : '');
  return /^#[0-9a-f]{6}$/.test(hex || '') ? hex : null;
}
function shadeNode(hex) {
  const box = document.createElement('span'); box.className = 'shade';
  const dot = document.createElement('i'); dot.style.background = hex;
  const name = document.createElement('span'); name.textContent = exactShade(hex).name;
  const code = document.createElement('span'); code.className = 'shade-hex'; code.setAttribute('data-no-i18n', ''); code.textContent = hex.toUpperCase();
  box.append(dot, name, code);
  return box;
}
// Zeile „Farbe“ in den Angaben: mit selbst gewähltem Ton statt nur der Grundfarbe
function colorValue(dd, it) { const hex = shadeOf(it); if (hex) dd.replaceChildren(shadeNode(hex)); }
// Farbfeld im Formular: gewählten Ton merken (Filterfarbe wird dazu eingestellt) oder wieder vergessen
function setShade(select, hex, keepValue) {
  const line = select.closest('.color-field').querySelector('.shade-line');
  if (hex) {
    select.dataset.hex = hex;
    if (!keepValue) select.value = exactShade(hex).base;
    line.replaceChildren(shadeNode(hex));
  } else {
    delete select.dataset.hex;
    line.replaceChildren();
  }
  line.hidden = !hex;
}
document.addEventListener('change', (e) => { if (e.target.dataset && e.target.dataset.hex && e.target.closest('.color-field')) setShade(e.target, ''); }); // Farbe von Hand umgestellt

// Durchschnitt der sichtbaren Pixel rund um den Punkt (gleicht Stoffkorn und Bildrauschen aus); null auf durchsichtigem Hintergrund
function pipetteSample(g, x, y) {
  const x0 = Math.max(0, x - 2), y0 = Math.max(0, y - 2), w = Math.min(g.canvas.width, x + 3) - x0, h = Math.min(g.canvas.height, y + 3) - y0;
  if (w <= 0 || h <= 0 || g.getImageData(x, y, 1, 1).data[3] < 200) return null;
  const px = g.getImageData(x0, y0, w, h).data, sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] >= 200) { n++; for (let k = 0; k < 3; k++) sum[k] += px[i + k]; }
  return hexOfRgb(sum.map((v) => v / n));
}
// Öffnet das Foto groß; antippen oder ziehen wählt die Stelle. Liefert den Hex-Code oder null (abgebrochen)
async function openPipette(src, start) {
  const img = await loadImage(src);
  const d = $('pipDialog'), c = $('pipCanvas'), loupe = $('pipLoupe');
  const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
  c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, c.width, c.height);
  let hex = null, down = false;
  const show = (h) => {
    hex = h;
    $('pipSwatch').style.background = h || 'transparent';
    $('pipName').textContent = h ? exactShade(h).name : 'Noch keine Stelle gewählt';
    $('pipHex').textContent = h ? h.toUpperCase() : '';
    $('pipBase').textContent = h ? 'Im Filter unter: ' + exactShade(h).base : '';
    $('pipOk').disabled = !h;
  };
  const pick = (e) => {
    const r = c.getBoundingClientRect();
    const x = Math.min(c.width - 1, Math.max(0, Math.floor((e.clientX - r.left) / r.width * c.width)));
    const y = Math.min(c.height - 1, Math.max(0, Math.floor((e.clientY - r.top) / r.height * c.height)));
    const h = pipetteSample(g, x, y);
    if (h) show(h); // daneben (Hintergrund): die letzte Wahl bleibt
    // Lupe über dem Finger: zeigt genau, welche Stelle gemeint ist
    const l = loupe.getContext('2d'), size = loupe.width, area = 22;
    l.imageSmoothingEnabled = false;
    l.clearRect(0, 0, size, size);
    l.drawImage(c, x - area / 2, y - area / 2, area, area, 0, 0, size, size);
    l.lineWidth = 3; l.strokeStyle = '#fff'; l.strokeRect(size / 2 - 9, size / 2 - 9, 18, 18);
    l.lineWidth = 1; l.strokeStyle = '#000'; l.strokeRect(size / 2 - 11, size / 2 - 11, 22, 22);
    const stage = c.parentElement.getBoundingClientRect(), px = e.clientX - stage.left, py = e.clientY - stage.top;
    loupe.style.left = px + 'px';
    loupe.style.top = (py > 130 ? py - 80 : py + 80) + 'px';
    loupe.hidden = false;
  };
  c.onpointerdown = (e) => { down = true; try { c.setPointerCapture(e.pointerId); } catch (err) { /* egal */ } pick(e); };
  c.onpointermove = (e) => { if (down) pick(e); };
  c.onpointerup = c.onpointercancel = () => { down = false; loupe.hidden = true; };
  loupe.hidden = true;
  show(start || null);
  return new Promise((resolve) => {
    const done = (v) => { d.onclose = null; if (d.open) d.close(); resolve(v); };
    $('pipOk').onclick = () => done(hex);
    $('pipCancel').onclick = () => done(null);
    d.onclose = () => { if (!d.open) done(null); }; // Esc
    d.showModal();
  });
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-pip]');
  if (!b) return;
  const select = $(b.dataset.pip), img = $(b.dataset.preview);
  if (!img.getAttribute('src') || (b.dataset.pip === 'upColor' && !upCur)) return toast('Erst ein Foto hochladen');
  try {
    const hex = await openPipette(img.src, select.dataset.hex);
    if (hex) setShade(select, hex);
  } catch (err) { console.error(err); toast('Konnte das Foto nicht laden'); }
});
// Stellt Teile frei: Hintergrund wird vom Rand aus entfernt, wenn er einfarbig ist (z. B. weißer
// Produktfoto-Hintergrund). Danach auf den sichtbaren Bereich zugeschnitten. Sonst bleibt das Bild unverändert.
function cutOut(canvas, tol = 30) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const px = (x, y) => (y * w + x) * 4;
  const corners = [px(0, 0), px(w - 1, 0), px(0, h - 1), px(w - 1, h - 1)].map((i) => [d[i], d[i + 1], d[i + 2]]);
  const bg = [0, 1, 2].map((k) => Math.round(corners.reduce((s, c) => s + c[k], 0) / 4));
  const near = (i) => Math.max(Math.abs(d[i] - bg[0]), Math.abs(d[i + 1] - bg[1]), Math.abs(d[i + 2] - bg[2])) <= tol;
  if (!corners.every((c) => Math.max(...c.map((v, k) => Math.abs(v - bg[k]))) <= tol)) return canvas; // Hintergrund nicht einfarbig

  const gone = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0, tail = 0;
  const push = (x, y) => {
    const p = y * w + x;
    if (!gone[p] && near(p * 4)) { gone[p] = 1; queue[tail++] = p; }
  };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (head < tail) {
    const p = queue[head++], x = p % w, y = (p - x) / w;
    if (x > 0) push(x - 1, y);
    if (x < w - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < h - 1) push(x, y + 1);
  }
  if (tail < w * h * 0.05 || tail > w * h * 0.97) return canvas; // nichts oder fast alles erkannt: lieber nicht anfassen

  let minX = w, minY = h, maxX = 0, maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (gone[p]) { d[p * 4 + 3] = 0; continue; }
      // Randpixel leicht abschwächen, damit kein heller Saum bleibt
      const edge = (x > 0 && gone[p - 1]) || (x < w - 1 && gone[p + 1]) || (y > 0 && gone[p - w]) || (y < h - 1 && gone[p + w]);
      if (edge) d[p * 4 + 3] = 150;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  ctx.putImageData(img, 0, 0);
  const out = document.createElement('canvas');
  out.width = maxX - minX + 1; out.height = maxY - minY + 1;
  out.getContext('2d').drawImage(canvas, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

// Verkleinert Uploads auf max. 1200px (nie hochskaliert). Das Ergebnis ist die Arbeitskopie (verlustfrei); umgewandelt wird erst beim Speichern (toStore)
async function shrink(file, removeBg) {
  const src = URL.createObjectURL(file);
  try {
    const img = await loadImage(src);
    const scale = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
    let c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    if (removeBg) c = cutOut(c);
    return await canvasBlob(c, 'image/png');
  } finally {
    URL.revokeObjectURL(src);
  }
}

/* ---------- Ausbessern: Hintergrund in zurückgeholten Stellen wieder entfernen ---------- */
// Farben so umrechnen, dass Schatten (Helligkeit) weniger zählen als der Farbton
const fixColor = (d, i) => {
  const r = d[i], g = d[i + 1], b = d[i + 2], y = 0.299 * r + 0.587 * g + 0.114 * b;
  return [y * 0.7, (b - y) * 0.9, (r - y) * 1.1];
};
// Die häufigsten Farben einer Pixelmenge (k-means); Gruppen unter 2 % zählen nicht
function fixPalette(data, list, k = 10) {
  if (!list.length) return [];
  const step = Math.max(1, Math.floor(list.length / 4000));
  const pts = [];
  for (let i = 0; i < list.length; i += step) pts.push(fixColor(data, list[i] * 4));
  const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const centers = [pts[0]];
  while (centers.length < k) { // Startfarben: jeweils die, die am weitesten von allen bisherigen weg ist
    let far = null, max = 40;
    for (const p of pts) { const d = Math.min(...centers.map((c) => dist(p, c))); if (d > max) { max = d; far = p; } }
    if (!far) break;
    centers.push(far);
  }
  let counts = [];
  for (let round = 0; round < 6; round++) {
    const sum = centers.map(() => [0, 0, 0]);
    counts = centers.map(() => 0);
    for (const p of pts) {
      let best = 0, bd = Infinity;
      centers.forEach((c, j) => { const d = dist(p, c); if (d < bd) { bd = d; best = j; } });
      counts[best]++;
      for (let a = 0; a < 3; a++) sum[best][a] += p[a];
    }
    centers.forEach((c, j) => { if (counts[j]) centers[j] = sum[j].map((v) => v / counts[j]); });
  }
  const min = pts.length * 0.02;
  return centers.filter((c, j) => counts[j] >= min);
}
// cur: aktuelles Bild (RGBA), src: Ausgangsfoto in gleicher Größe, mask: 1 = hier wurde zurückgeholt.
// Macht darin alles durchsichtig, was wie der Hintergrund aussieht. Verändert cur und liefert die Zahl der entfernten Pixel,
// oder -1, wenn es zu wenig zum Vergleichen gibt.
function refineRestored(cur, src, mask, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    const x = p % w, y = (p - x) / w;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return 0;
  const pad = Math.round(Math.max(40, Math.max(x1 - x0, y1 - y0) * 0.6)), frame = Math.max(2, Math.round(Math.min(w, h) * 0.03));
  // Vergleichsfarben: behaltenes Teil (überall) gegen Entferntes in der Nähe und am Fotorand
  const fg = [], bg = [];
  for (let p = 0; p < mask.length; p++) {
    if (mask[p]) continue;
    const a = cur[p * 4 + 3];
    if (a >= 250) fg.push(p);
    else if (a <= 5 && src[p * 4 + 3] > 200) {
      const x = p % w, y = (p - x) / w;
      if ((x >= x0 - pad && x <= x1 + pad && y >= y0 - pad && y <= y1 + pad) || x < frame || y < frame || x >= w - frame || y >= h - frame) bg.push(p);
    }
  }
  if (fg.length < 50 || bg.length < 50) return -1;
  const front = fixPalette(cur, fg), back = fixPalette(src, bg);
  const near = (c, list) => { let m = Infinity; for (const q of list) { const d = (c[0] - q[0]) ** 2 + (c[1] - q[1]) ** 2 + (c[2] - q[2]) ** 2; if (d < m) m = d; } return Math.sqrt(m); };
  // 1 = Hintergrund. Im Zweifel bleibt der Pixel: man hat ihn ja absichtlich zurückgeholt
  let isBg = new Uint8Array(w * h);
  const open = [];
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p] || !cur[p * 4 + 3]) continue;
    open.push(p);
    const c = fixColor(src, p * 4), db = near(c, back), df = near(c, front);
    if (db < 34 && df > 14 && db < df * 0.8) isBg[p] = 1; // nah an einer Farbe des Teils: immer behalten
  }
  const nb = (p) => { const x = p % w, y = (p - x) / w, out = []; if (x > 0) out.push(p - 1); if (x < w - 1) out.push(p + 1); if (y > 0) out.push(p - w); if (y < h - 1) out.push(p + w); return out; };
  const gone = (p) => (mask[p] ? isBg[p] || !cur[p * 4 + 3] : cur[p * 4 + 3] < 128);
  for (let round = 0; round < 2; round++) { // glätten: einzelne Ausreißer richten sich nach ihren Nachbarn
    const next = isBg.slice();
    for (const p of open) {
      const x = p % w, y = (p - x) / w;
      let n = 0, total = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) continue;
        total++; if (gone(p + dy * w + dx)) n++;
      }
      if (n >= total - 2) next[p] = 1; else if (n <= 2) next[p] = 0;
    }
    isBg = next;
  }
  // Kleine Inseln ohne Verbindung zum Teil sind Reste vom Hintergrund
  const seen = new Uint8Array(w * h), minSize = Math.max(60, Math.round(open.length * 0.03));
  for (const start of open) {
    if (seen[start] || isBg[start]) continue;
    const group = [start];
    let attached = false;
    seen[start] = 1;
    for (let i = 0; i < group.length; i++) {
      for (const q of nb(group[i])) {
        if (!mask[q]) { if (cur[q * 4 + 3] >= 128) attached = true; continue; }
        if (!seen[q] && !isBg[q] && cur[q * 4 + 3]) { seen[q] = 1; group.push(q); }
      }
    }
    if (!attached && group.length < minSize) for (const p of group) isBg[p] = 1;
  }
  // Kleine Löcher mitten im Teil (z. B. helle Waschung) sind kein Hintergrund: sie haben keine Verbindung nach draußen
  const done = new Uint8Array(w * h), maxHole = Math.max(60, Math.round(open.length * 0.02));
  for (const start of open) {
    if (done[start] || !isBg[start]) continue;
    const group = [start];
    let outside = false;
    done[start] = 1;
    for (let i = 0; i < group.length; i++) {
      for (const q of nb(group[i])) {
        if (!cur[q * 4 + 3] || (!mask[q] && cur[q * 4 + 3] < 128)) outside = true;
        else if (mask[q] && isBg[q] && !done[q]) { done[q] = 1; group.push(q); }
      }
    }
    if (!outside && group.length < maxHole) for (const p of group) isBg[p] = 0;
  }
  let removed = 0;
  for (const p of open) if (isBg[p]) { cur[p * 4 + 3] = 0; removed++; }
  for (const p of open) if (!isBg[p] && nb(p).some((q) => mask[q] && isBg[q])) cur[p * 4 + 3] = Math.min(cur[p * 4 + 3], 170); // weiche Kante
  return removed;
}
