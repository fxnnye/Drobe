// Mini-Testlauf ohne Werkzeuge: Die App läuft im Rahmen #app, `W('name')` holt Funktionen und Konstanten aus ihr.
const out = document.getElementById('out');
const results = [];
let section = null;
const tests = [];
const test = (name, fn) => tests.push({ section, name, fn });
const group = (name) => { section = name; };

const eq = (a, b, msg) => {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((msg ? msg + ': ' : '') + 'erwartet ' + y + ', bekommen ' + x);
};
const ok = (v, msg) => { if (!v) throw new Error(msg || 'war nicht wahr'); };
const frame = document.getElementById('app');
const W = (code) => frame.contentWindow.eval(code); // läuft im Kontext der App (auch const/let)
// Der Rahmen ist so schmal wie ein Handy: abgemeldet kommt zuerst die Startseite. Wir merken uns das und überspringen sie.
let welcomeAtStart = false, closedBySkip = false;
const ready = new Promise((res) => frame.addEventListener('load', () => setTimeout(async () => {
  const d = frame.contentDocument;
  for (let i = 0; i < 50 && d.getElementById('welcome').hidden; i++) await new Promise((r) => setTimeout(r, 100));
  welcomeAtStart = !d.getElementById('welcome').hidden;
  if (welcomeAtStart) d.getElementById('wlSkip').click();
  closedBySkip = d.getElementById('welcome').hidden && !d.body.classList.contains('locked');
  res();
}, 800)));
const text = async (path) => (await fetch('../' + path, { cache: 'no-store' })).text();
const png = (w, h, draw) => new Promise((res) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), c); c.toBlob(res, 'image/png'); });

/* ---------- Markenvorschläge ---------- */
group('Markenvorschläge');
for (const [typed, want] of [['adidsa', 'Adidas'], ['nik', 'Nike'], ['stussy', 'Stüssy'], ['levis', "Levi's"], ['north face', 'The North Face'], ['hm', 'H&M'], ['comme des garcons', 'Comme des Garçons'], ['new balence', 'New Balance']]) {
  test('brandMatches ' + typed + ' → ' + want, () => eq(W('brandMatches')(typed)[0], want));
}
test('brandMatches: Unsinn → keine Vorschläge', () => eq(W('brandMatches')('qqxzvv'), []));
test('brandMatches: leere Eingabe → keine Vorschläge', () => eq(W('brandMatches')('  '), []));
test('brandMatches: eigene Schreibweise steht vor der Liste', () => eq(W('brandMatches')('nik', ['Nikeish'])[0], 'Nikeish'));
test('brandMatches: höchstens 5 Vorschläge', () => ok(W('brandMatches')('a').length <= 5));

group('Größenvorschläge');
test('sizeMatches: ohne Kategorie alle Gruppen in fester Reihenfolge', () => eq(W('sizeMatches')('', '').map(([g]) => g), ['Kleidung', 'Schuhe', 'Hosen', 'Einheitsgröße']));
test('sizeMatches: Schuhe zeigt nur Schuhgrößen und One Size', () => eq(W('sizeMatches')('', 'Schuhe').map(([g]) => g), ['Schuhe', 'Einheitsgröße']));
test('sizeMatches: Jacken zeigt nur Kleidergrößen und One Size', () => eq(W('sizeMatches')('', 'Jacken').map(([g]) => g), ['Kleidung', 'Einheitsgröße']));
test('sizeMatches: Hosen zeigt W-Größen und Kleidergrößen', () => eq(W('sizeMatches')('', 'Hosen').map(([g]) => g), ['Kleidung', 'Hosen', 'Einheitsgröße']));
test('sizeMatches: Caps, Gürtel, Taschen und Schmuck zeigen nur One Size', () => ['Caps', 'Gürtel', 'Taschen', 'Schmuck'].forEach((c) => eq(W('sizeMatches')('', c), [['Einheitsgröße', ['One Size']]], c)));
test('sizeMatches: One Size steht ganz unten', () => { const g = W('sizeMatches')('', 'Jacken'); eq(g[g.length - 1][1], ['One Size']); });
test('sizeMatches: Schuhgrößen 36 bis 48', () => { const s = W('sizeMatches')('', 'Schuhe')[0][1]; eq([s[0], s[s.length - 1], s.length], ['36', '48', 13]); });
test('sizeMatches: xl findet XL zuerst', () => eq(W('sizeMatches')('xl', 'Jacken')[0][1][0], 'XL'));
test('sizeMatches: 42 findet nur Schuhgröße', () => eq(W('sizeMatches')('42', ''), [['Schuhe', ['42']]]));
test('sizeMatches: Unsinn findet nichts', () => eq(W('sizeMatches')('qqq', 'Jacken'), []));

/* ---------- Verwandte Suchbegriffe ---------- */
group('Verwandte Suchbegriffe');
test('expandQuery: sneaker findet Schuhe und Jordan', () => { const v = W('expandQuery')('sneaker'); eq(v[0], 'sneaker'); ok(v.includes('schuhe') && v.includes('jordan'), v.join(', ')); });
test('expandQuery: hoodie findet Pullover', () => ok(W('expandQuery')('Hoodie').includes('pullover')));
test('expandQuery: Mehrzahl und Anfang des Wortes', () => { ok(W('expandQuery')('sneakers').includes('schuhe')); ok(W('expandQuery')('hoodi').includes('pullover')); });
test('expandQuery: Marke bleibt erhalten', () => ok(W('expandQuery')('nike sneaker').includes('nike schuhe')));
test('expandQuery: Modell mit Leerzeichen', () => ok(W('expandQuery')('air force 1').includes('schuhe 1') || W('expandQuery')('air force 1').some((x) => x.includes('schuhe'))));
test('expandQuery: Unbekanntes bleibt unverändert', () => eq(W('expandQuery')('qqxzvv'), ['qqxzvv']));
test('expandQuery: höchstens 5 Anfragen', () => ok(W('expandQuery')('sneaker hoodie jacke').length <= 5));
test('expandQuery: keine doppelten Anfragen', () => { const v = W('expandQuery')('schuhe'); eq(v.length, new Set(v).size); });

/* ---------- Sammelaktionen im Schrank ---------- */
group('Sichtbarkeit sammelweise');
const vis = (rec, v) => { const r = JSON.parse(JSON.stringify(rec)); W('applyVisibility')(r, v); return r; };
test('applyVisibility: privat entfernt vis, Marke bleibt', () => eq(vis({ name: 'A', brand: 'Nike', vis: 'public' }, 'private'), { name: 'A', brand: 'Nike' }));
test('applyVisibility: öffentlich setzt vis', () => eq(vis({ name: 'A' }, 'public').vis, 'public'));
test('applyVisibility: Verkauf → öffentlich behält den Preis', () => { const r = vis({ name: 'A', vis: 'sale', price: 50 }, 'public'); eq([r.vis, r.price], ['public', 50]); });


group('IDs');
test('uid liefert UUIDs (v4) und keine Doppelten', () => {
  const ids = Array.from({ length: 500 }, () => W('uid')());
  ok(ids.every((i) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(i)), 'kein UUID v4');
  eq(new Set(ids).size, ids.length);
});

/* ---------- Farben ---------- */
group('Marke im Namen');
test('brandInName findet die Marke als ganzes Wort', () => {
  eq(W('brandInName')('Nike Air Max 90'), 'Nike'); eq(W('brandInName')('Vintage New Balance 574'), 'New Balance');
  eq(W('brandInName')('Blaue Jacke'), null); eq(W('brandInName')('Pumas Schuhe'), null);
});
group('Farben');
const NAMES = [
  [[0, 0, 0], 'Schwarz'], [[235, 232, 200], 'Beige'], [[232, 235, 205], 'Weiß'], [[28, 36, 70], 'Blau'], [[255, 255, 255], 'Weiß'], [[140, 140, 140], 'Grau'], [[216, 195, 165], 'Beige'], [[201, 180, 143], 'Beige'],
  [[107, 74, 50], 'Braun'], [[196, 32, 46], 'Rot'], [[30, 60, 160], 'Blau'], [[26, 34, 56], 'Blau'], [[45, 12, 18], 'Rot'], [[16, 40, 26], 'Grün'], [[44, 20, 60], 'Lila'], [[215, 235, 215], 'Grün'], [[235, 215, 220], 'Rosa'], [[40, 52, 70], 'Blau'], [[170, 200, 230], 'Blau'], [[200, 210, 222], 'Blau'], [[120, 140, 170], 'Blau'], [[60, 140, 70], 'Grün'], [[255, 200, 0], 'Gelb'],
  [[255, 140, 0], 'Orange'], [[120, 60, 180], 'Lila'], [[240, 170, 190], 'Rosa'], [[60, 62, 66], 'Grau'],
];
for (const [rgb, name] of NAMES) test('colorName ' + rgb.join(',') + ' → ' + name, () => eq(W('colorName')(...rgb), name));

const swatch = (fill, shade) => png(100, 100, (g) => { g.fillStyle = fill; g.fillRect(20, 20, 60, 60); if (shade) { g.fillStyle = shade; g.fillRect(20, 20, 60, 15); } });
for (const [label, fill, shade, want] of [
  ['Beige', '#d8c3a5', null, 'Beige'], ['Beige mit Schatten', '#d8c3a5', '#8a7f70', 'Beige'], ['Sand', '#c9b48f', null, 'Beige'],
  ['Grau', '#8c8c8c', null, 'Grau'], ['Hellgrau', '#d0d0d0', null, 'Grau'], ['Anthrazit', '#3a3d40', null, 'Grau'], ['Schwarz', '#101010', null, 'Schwarz'],
  ['Jeansblau', '#4a6a94', null, 'Blau'], ['Dunkelblau wird Blau', '#1f2a44', null, 'Blau'], ['Hellblau wird Blau', '#a9c4e0', null, 'Blau'], ['Mattes Hellblau', '#c5ced9', null, 'Blau'],
]) test('detectColor ' + label, async () => eq((await W('detectColor')(await swatch(fill, shade))).color, want));
test('detectColor: Foto ohne durchsichtigen Hintergrund → keine Farbe', async () => {
  eq(await W('detectColor')(await png(100, 100, (g) => { g.fillStyle = '#c0392b'; g.fillRect(0, 0, 100, 100); })), null);
});

/* ---------- Angaben prüfen (cleanDetails) ---------- */
group('Angaben prüfen');
const cd = (src, kind = 'items') => W('cleanDetails')(src, kind);
test('privat wird nicht gespeichert (Standard)', () => eq(cd({ vis: 'private' }), {}));
test('ungültige Sichtbarkeit entfällt', () => eq(cd({ vis: 'hacker' }), {}));
test('öffentlich bleibt', () => eq(cd({ vis: 'public' }), { vis: 'public' }));
test('Preis bleibt auch ohne Verkauf', () => eq(cd({ vis: 'public', price: 20 }), { vis: 'public', price: 20 }));
test('Preis bei Verkauf', () => eq(cd({ vis: 'sale', price: 20 }), { vis: 'sale', price: 20 }));
test('negativer Preis entfällt', () => eq(cd({ vis: 'sale', price: -1 }), { vis: 'sale' }));
test('absurder Preis entfällt', () => eq(cd({ vis: 'sale', price: 1e9 }), { vis: 'sale' }));
test('Zustand nur aus der Liste', () => eq(cd({ cond: 'Neu / DS' }), { cond: 'Neu / DS' }) && eq(cd({ cond: 'Kaputt' }), {}));
test('Marke wird auf 40 Zeichen gekürzt', () => eq(cd({ brand: 'x'.repeat(100) }).brand.length, 40));
test('Farbe nur aus der Liste, hex nur gültig', () => {
  eq(cd({ color: 'Beige', hex: '#aabbcc' }), { color: 'Beige', hex: '#aabbcc' });
  eq(cd({ color: 'Beige', hex: 'rot' }), { color: 'Beige' });
  eq(cd({ color: 'Türkis' }), {});
});

/* ---------- Kleinteile ---------- */
group('Kleinteile');
test('wrapAngle', () => { const f = W('wrapAngle'); eq(f(270), -90); eq(f(-270), 90); eq(f(180), -180); eq(f(0), 0); });
test('Zuschnitt ignoriert verirrte Pünktchen, behält das Teil', () => {
  const doc = frame.contentDocument, f = W('trimAlphaBox');
  const mk = (w, h, draw) => { const c = doc.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#000'; draw(x); return c; };
  const a = f(mk(400, 400, (x) => { x.fillRect(150, 160, 100, 80); x.fillRect(2, 3, 2, 2); }));        // Teil + Pünktchen in der Ecke
  eq([a.canvas.width, a.canvas.height], [100, 80]);
  const b = f(mk(300, 200, (x) => { x.fillRect(0, 0, 300, 200); }));                                    // volles Bild bleibt
  eq([b.canvas.width, b.canvas.height], [300, 200]);
  const c = f(mk(300, 40, (x) => { x.fillRect(10, 15, 280, 6); }));                                     // dünnes Teil (Gürtel, Schnürsenkel) bleibt
  eq([c.canvas.width, c.canvas.height], [280, 6]);
});

// Einheitliche Größen im Outfit-Bauer
const tall = (category, aspect, name = '') => W('fitWidth')({ category, name }, aspect) * aspect / W('STAGE_RATIO'); // Länge im Outfit
const near = (list, msg) => ok(Math.max(...list) - Math.min(...list) < 0.001, msg + ': ' + list.map((v) => v.toFixed(3)).join(', '));
test('Outfit: lange Hosen sind gleich lang, egal wie breit sie fotografiert sind', () => near([1.6, 2, 2.4, 3].map((a) => tall('Hosen', a)), 'Hosen'));
test('Outfit: Shirts, Pullover und Jacken sind je Kategorie gleich lang', () => {
  for (const c of ['Shirts', 'Pullover', 'Jacken']) near([0.85, 1, 1.2, 1.45].map((a) => tall(c, a)), c);
});
test('Outfit: Hose ist länger als das Shirt, aber höchstens anderthalbmal so lang und nicht breiter', () => {
  const ratio = tall('Hosen', 2) / tall('Shirts', 1);
  ok(ratio > 1.2 && ratio <= 1.5, 'Verhältnis ' + ratio.toFixed(2));
  for (const a of [1.6, 2, 2.4]) ok(W('fitWidth')({ category: 'Hosen' }, a) < W('fitWidth')({ category: 'Shirts' }, 1), 'Hose breiter als Shirt bei ' + a);
});
test('Outfit: Mäntel sind länger, kurze Hosen kürzer', () => {
  ok(tall('Jacken', 1.3, 'Wollmantel') > tall('Jacken', 1.3, 'Bomber') * 1.25, 'Mantel');
  ok(tall('Jacken', 1.8) > tall('Jacken', 1.2) * 1.25, 'sehr lange Jacke');
  ok(tall('Hosen', 1, '') < tall('Hosen', 2) * 0.6 && tall('Hosen', 1.4, 'Cargo Shorts') < tall('Hosen', 2) * 0.6, 'Shorts');
});

test('Outfit: der Gürtel ist gut sichtbar, aber schmaler als das Shirt', () => {
  const rolled = W('fitWidth')({ category: 'Gürtel' }, 0.55), shirt = W('fitWidth')({ category: 'Shirts' }, 1);
  ok(rolled >= 0.2 && rolled < shirt / 2, 'Breite ' + rolled.toFixed(3));
});
test('Neue Version wird erkannt, die gleiche oder eine alte nicht', () => {
  const f = W('newerBuild');
  eq([f('  const BUILD = 351; // x', 350), f('const BUILD = 350;', 350), f('const BUILD = 349;', 350), f('<html>', 350)], [351, 0, 0, 0]);
});

test('Einstellungen: die Hilfetexte kommen aus hilfe.html, Verweise bleiben in der App', async () => {
  const html = await text('hilfe.html');
  for (const b of frame.contentDocument.querySelectorAll('[data-help]')) ok(W('helpSection')(html, b.dataset.help), 'Abschnitt fehlt: ' + b.dataset.help);
  const box = frame.contentDocument.createElement('div');
  box.append(...W('helpSection')(html, 'handel').nodes);
  eq([...box.querySelectorAll('a[href$=".html"]')].length, 0, 'Verweis führt aus der App');
  ok(box.querySelector('a[data-legal=nutzung]'), 'AGB-Verweis fehlt');
});

// Bild-Links aus dem Netz und gespeicherte Bilder
const signed = (exp) => 'https://x.supabase.co/storage/v1/object/sign/images/u1/items-a%20b?token=a.' + btoa(JSON.stringify({ exp })).replace(/=+$/, '') + '.c&r=2';
test('Abgelaufener Bild-Link wird erkannt, ein gültiger nicht', () => {
  const now = 1000000000000;
  eq(W('signedLink')(signed(now / 1000 - 60), now), { bucket: 'images', path: 'u1/items-a b', stale: true });
  eq([W('signedLink')(signed(now / 1000 + 600), now).stale, W('signedLink')('https://x.de/bild.png', now)], [false, null]);
  eq(W('signedLink')(W('emptyLink')('chat', 'u1/foto 1.jpg'), now), { bucket: 'chat', path: 'u1/foto 1.jpg', stale: true });
});
test('Neue Bild-Adresse: schon angezeigte Bilder bekommen sie, keins zeigt ins Leere', async () => {
  const w = frame.contentWindow, d = w.document;
  const blob = await png(4, 4, (c) => c.fillRect(0, 0, 4, 4));
  const rec = { id: 'test-renew', blob, created: 1 };
  W('items').push(rec);
  const img = d.createElement('img'); d.body.append(img);
  try {
    const old = W('urlFor')(rec); img.src = old;
    W('renewUrl')(rec.id);
    const next = img.getAttribute('src');
    ok(next !== old && next === W('urlFor')(rec), 'Adresse nicht ersetzt');
    await new Promise((res, rej) => { const i = d.createElement('img'); i.onload = res; i.onerror = () => rej(new Error('neue Adresse lädt nicht')); i.src = next; });
  } finally {
    img.remove(); W('urls').delete(rec.id); W('items').splice(W('items').indexOf(rec), 1);
  }
});

const until = async (fn, ms = 6000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, 50)); } return true; };
test('Kaputtes Bild wird nie angezeigt und nach der Reparatur wieder sichtbar', async () => {
  const w = frame.contentWindow, d = w.document;
  const good = await png(4, 4, (c) => c.fillRect(0, 0, 4, 4));
  const id = 'test-repair', before = W('db'); // ohne Anmeldung ist keine Datenbank offen
  w.eval("openDb('jawnz-test-bilder').then((d) => { db = d; window.__testDb = true; })");
  ok(await until(() => w.__testDb), 'Test-Datenbank ging nicht auf');
  await W('tx')('items', 'readwrite', (o) => o.put({ id, blob: good, created: 1 }));
  const rec = { id, blob: new w.Blob(['kaputt'], { type: 'image/png' }), created: 1 };
  W('items').push(rec);
  const img = d.createElement('img'); d.body.append(img);
  try {
    img.src = W('urlFor')(rec);
    ok(await until(() => img.classList.contains('img-wait')), 'Fehler nicht abgefangen');
    eq(w.getComputedStyle(img).opacity, '0', 'Kaputt-Zeichen sichtbar');
    ok(await until(() => !img.classList.contains('img-wait') && img.naturalWidth === 4), 'nicht repariert');
  } finally {
    img.remove(); W('urls').delete(id); W('items').splice(W('items').indexOf(rec), 1);
    await W('rawDel')('items', id);
    W('db').close(); delete w.__testDb; w.__before = before; w.eval('db = window.__before; delete window.__before');
    w.indexedDB.deleteDatabase('jawnz-test-bilder');
  }
});
test('Bild aus dem Netz, das nicht lädt: wird versteckt und erneut angefragt', async () => {
  const d = frame.contentWindow.document;
  const img = d.createElement('img'); d.body.append(img);
  try {
    img.src = new URL('../gibt-es-nicht.png', location.href).href;
    ok(await until(() => img.classList.contains('img-wait') && /[?&]r=2-/.test(img.src)), 'kein zweiter Versuch: ' + img.src);
  } finally { img.remove(); }
});

// Beiges Foto mit blauem Teil; rechts fehlt ein Streifen (fälschlich entfernt), zurückgeholt wird grob mit Hintergrund
const fixCase = () => {
  const w = 120, h = 120, src = new Uint8ClampedArray(w * h * 4), cur = new Uint8ClampedArray(w * h * 4), mask = new Uint8Array(w * h);
  const part = (x, y) => x >= 25 && x < 90 && y >= 25 && y < 95;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, noise = (x * 7 + y * 13) % 9, c = part(x, y) ? [30 + noise, 50 + noise, 90 + noise] : [212 - noise, 204 - noise, 188 - noise];
    src.set([...c, 255], p * 4);
    mask[p] = x >= 66 && x < 104 && y >= 40 && y < 80 ? 1 : 0;
    cur.set([...c, mask[p] || (part(x, y) && x < 70) ? 255 : 0], p * 4);
  }
  return { w, h, src, cur, mask, part };
};
test('Ausbessern: Hintergrund in zurückgeholten Stellen verschwindet, das Teil bleibt', () => {
  const { w, h, src, cur, mask, part } = fixCase();
  const removed = W('refineRestored')(cur, src, mask, w, h);
  let lost = 0, left = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (!mask[p]) continue;
    if (part(x, y) && !cur[p * 4 + 3]) lost++;
    if (!part(x, y) && cur[p * 4 + 3]) left++;
  }
  ok(removed > 400, 'entfernt: ' + removed); eq([lost, left], [0, 0], 'verloren / übrig');
});
test('Ausbessern: ein heller Fleck mitten im zurückgeholten Teil bleibt', () => {
  const { w, h, src, cur, mask } = fixCase();
  for (let y = 55; y < 61; y++) for (let x = 76; x < 82; x++) { const p = (y * w + x) * 4; src.set([210, 202, 186, 255], p); cur.set([210, 202, 186, 255], p); }
  W('refineRestored')(cur, src, mask, w, h);
  ok(cur[(58 * w + 79) * 4 + 3] > 0, 'Loch im Teil');
});
test('Ausbessern: ändert nichts außerhalb der zurückgeholten Stellen', () => {
  const { w, h, src, cur, mask } = fixCase(), before = cur.slice();
  W('refineRestored')(cur, src, mask, w, h);
  ok(mask.every((m, p) => m || cur[p * 4 + 3] === before[p * 4 + 3]));
});
test('Ausbessern: ohne Vergleichsfarben passiert nichts', () => {
  const w = 40, h = 40, src = new Uint8ClampedArray(w * h * 4).fill(255), cur = src.slice(), mask = new Uint8Array(w * h).fill(1);
  eq(W('refineRestored')(cur, src, mask, w, h), -1);
});

test('Outfit-Anordnung am Handy: flach hingelegt, Einheitsgrößen, nichts gestapelt', async () => {
  const doc = frame.contentDocument;
  const mk = async (name, cat, asp) => { const c = doc.createElement('canvas'); c.width = 300; c.height = Math.round(300 * asp); c.getContext('2d').fillRect(0, 0, c.width, c.height); return { id: 'p_' + name, name, category: cat, blob: await new Promise((r) => c.toBlob(r, 'image/png')), created: 1 }; };
  const st = W('state'), setItems = W('(v) => { items = v; }'), saveItems = W('items'), saveOutfit = st.outfit;
  try {
    const mine = [await mk('jacke', 'Jacken', 0.9), await mk('hoodie', 'Pullover', 1.1), await mk('jeans', 'Hosen', 1.7), await mk('schuhe', 'Schuhe', 0.7), await mk('guertel', 'Gürtel', 0.2), await mk('cap', 'Caps', 0.8), await mk('tasche', 'Taschen', 0.9)];
    setItems(mine);
    const L = (n) => st.outfit.layers.find((l) => l.itemId === 'p_' + n);
    const H = (l) => l.w * W('aspects').get(l.itemId) / W('STAGE_RATIO');
    const over = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + H(a), b.y + H(b)) - Math.max(a.y, b.y));
    const check = (what, names) => {
      const a = st.outfit.layers;
      ok(a.every((l) => l.x >= 0.009 && l.x + l.w <= 0.991 && l.y >= 0.009 && l.y + H(l) <= 0.991), 'in der Fläche: ' + what);
      const y0 = Math.min(...a.map((l) => l.y)), y1 = Math.max(...a.map((l) => l.y + H(l)));
      ok(Math.abs((y0 + y1) / 2 - 0.5) < 0.001, 'in der Höhenmitte: ' + what);
      for (const n of names) {
        const f = names.includes('jacke') && (n === 'jacke' || n === 'hoodie') ? W('TWO_TOPS') : 1; // nebeneinander etwas kleiner
        ok(Math.abs(L(n).w - L(n).fit * f * W('phoneWidth')(mine.find((m) => m.name === n), W('aspects').get('p_' + n), W('torsos').get('p_' + n))) < 0.0001, 'Einheitsgröße: ' + n + ' bei ' + what);
      }
        for (const p of names) for (const q of names) if (p < q) ok(over(L(p), L(q)) < 0.003, 'liegt nicht übereinander: ' + p + ' / ' + q + ' ' + over(L(p), L(q)).toFixed(4));
    };
    st.outfit = { id: null, name: '', bg: '#fff', layers: [] };
    await W('addLayer')(mine[2]); check('nur Hose', ['jeans']);
    ok(Math.abs(L('jeans').x + L('jeans').w / 2 - 0.5) < 0.001, 'einzelnes Teil mittig');
    st.outfit = { id: null, name: '', bg: '#fff', layers: [] };
    for (const it of mine.slice(1, 4)) await W('addLayer')(it);
    check('ein Oberteil', ['hoodie', 'jeans', 'schuhe']);
    ok(L('jeans').y >= L('hoodie').y + H(L('hoodie')) + 0.01, 'Hose mit Abstand unter dem Oberteil');
    ok(L('schuhe').x < L('jeans').x && Math.abs(L('schuhe').y + H(L('schuhe')) - L('jeans').y - H(L('jeans'))) < 0.001, 'Schuhe links unten neben der Hose');
    await W('addLayer')(mine[0]);
    check('zwei Oberteile', ['jacke', 'hoodie', 'jeans', 'schuhe']);
    ok(L('hoodie').y >= L('jacke').y + H(L('jacke')) + 0.01 && L('jeans').y >= L('hoodie').y + H(L('hoodie')) + 0.01, 'Jacke, Pullover, Hose untereinander');
    ok(L('jacke').x + L('jacke').w / 2 < L('hoodie').x + L('hoodie').w / 2 - 0.1, 'Jacke leicht links, Pullover leicht rechts');
    ok(L('schuhe').x < L('jeans').x && Math.abs(L('schuhe').y + H(L('schuhe')) - L('jeans').y - H(L('jeans'))) < 0.001, 'Schuhe links neben der Hose');
    ok(Math.abs(L('jacke').fit - L('jeans').fit) < 0.0001 && L('jeans').fit > 0.7, 'alles gleichmäßig eingepasst');
    for (const it of mine.slice(4)) await W('addLayer')(it);
    check('mit Accessoires', ['jacke', 'hoodie', 'jeans', 'schuhe']);
    ok(L('cap').x > 0.6 && L('cap').y < L('hoodie').y && L('tasche').x < 0.2, 'Cap rechts oben, Tasche links');
    // von Hand verschobene Teile bleiben liegen
    const cap = L('cap'); cap.manual = true; cap.x = 0.7; cap.y = 0.1;
    await W('relayout')();
    eq([cap.x, cap.y], [0.7, 0.1]);
  } finally { setItems(saveItems); st.outfit = saveOutfit; }
});

test('Einheitsgrößen am Handy: Hosen gleich lang, Schuhe gleich groß, Mäntel und Shorts anders', () => {
  const f = W('phoneWidth'), R = W('STAGE_RATIO');
  const len = (c, a) => f({ category: c, name: '' }, a) * a / R;
  near([1.5, 1.6, 2, 2.6].map((a) => len('Hosen', a)), 'Hosen');
  near([0.4, 0.7, 1, 1.4].map((a) => f({ category: 'Schuhe', name: '' }, a) * Math.max(1, a)), 'Schuhe');
  for (const c of ['Jacken', 'Shirts', 'Pullover']) {
    near([0.6, 0.65, 0.75].map((t) => f({ category: c, name: '' }, 0.75, t) * t), c + ': gleicher Rumpf');
    for (const a of [0.5, 0.9, 1.4]) for (const t of [0, 0.3, 0.6, 1]) ok(f({ category: c, name: '' }, a, t) <= 0.821 && len(c, a) <= 0.43, c + ' in den Grenzen');
  }
  eq(f({ category: 'Shirts', name: '' }, 0.9, 0.7), f({ category: 'Pullover', name: '' }, 0.9, 0.7));
  ok(len('Hosen', 1) < len('Hosen', 2) * 0.6, 'Shorts bleiben kürzer');
  ok(f({ category: 'Jacken', name: 'Wollmantel' }, 1.5) * 1.5 / R > f({ category: 'Jacken', name: '' }, 1.5, 0.8) * 1.5 / R, 'Mäntel bleiben länger');
});

test('Rumpf zählt, nicht die Ärmel: Hoodie wirkt so groß wie das T-Shirt', () => {
  const doc = frame.contentDocument, torso = W('torsoOf'), f = W('phoneWidth');
  // Beide mit demselben Rumpf (100 × 130); T-Shirt mit kurzen Ärmeln, Hoodie mit abstehenden langen Ärmeln und Kapuze
  const draw = (w, h, paint) => { const c = doc.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); paint(x); return c; };
  const poly = (x, pts) => { x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.fill(); };
  const tee = draw(150, 130, (x) => { x.fillRect(25, 0, 100, 130); x.fillRect(0, 0, 150, 40); });
  const hoodie = draw(240, 162, (x) => { x.fillRect(100, 0, 40, 32); x.fillRect(70, 32, 100, 130); poly(x, [[70, 32], [70, 62], [18, 140], [0, 128]]); poly(x, [[170, 32], [170, 62], [222, 140], [240, 128]]); });
  const inStage = (c, cat) => f({ category: cat, name: '' }, c.height / c.width, torso(c)) * 100 / c.width; // Rumpfbreite im Outfit
  const t = inStage(tee, 'Shirts'), h = inStage(hoodie, 'Pullover');
  ok(Math.abs(h / t - 1) < 0.12, 'Rumpf Hoodie ' + h.toFixed(3) + ' / T-Shirt ' + t.toFixed(3));
});

test('Outfit bauen am Handy: Unterkategorien in einer Zeile, die gewählte Kategorie bleibt sichtbar', async () => {
  const d = frame.contentDocument, w = frame.contentWindow, st = W('state'), guest = d.body.classList.contains('guest'), view = st.view, filter = st.pickerFilter;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  d.body.classList.remove('guest');
  try {
    st.pickerFilter = 'Alle';
    W('showView')('builder');
    await wait(400);
    const el = d.getElementById('pickerFilter'), chip = (t) => [...el.querySelectorAll('.chip')].find((c) => c.textContent === t);
    chip('Oberteile').click();
    await wait(700);
    const sub = el.querySelector('.subchips'), r = (n) => n.getBoundingClientRect(), box = r(el);
    eq(w.getComputedStyle(sub).flexDirection, 'row');
    ok(box.height <= 48, 'Zeile bleibt niedrig: ' + box.height);
    // im Hintergrund laufen Bewegungen langsamer: darum warten, bis die Kategorie angekommen ist
    const middle = async (t) => {
      const off = () => { const c = r(chip(t)), b = r(el); return (c.left + c.right - b.left - b.right) / 2; };
      for (let i = 0; i < 80 && Math.abs(off()) >= 3; i++) await wait(100);
      ok(Math.abs(off()) < 3, t + ' in der Mitte, daneben um ' + Math.round(off()));
    };
    await middle('Oberteile');
    for (const t of ['Pullover', 'Hosen']) { chip(t).click(); await wait(700); await middle(t); }
    eq(el.querySelectorAll('.subchips').length, 0);
    // selbst gewischt: neu zeichnen ohne neue Wahl springt nicht zurück
    el.scrollLeft = 0; W('renderPicker')(); await wait(500);
    eq(el.scrollLeft, 0);
  } finally { st.pickerFilter = filter; W('showView')(view); if (guest) d.body.classList.add('guest'); }
});

test('Dunkles Design: Teile stehen auf heller Fläche, Outfits behalten ihren Hintergrund', async () => {
  const d = frame.contentDocument, w = frame.contentWindow, root = d.documentElement, theme = root.getAttribute('data-theme');
  const box = d.createElement('div');
  box.innerHTML = '<div class="grid"><div class="card" id="tCard"><div class="img"><img alt=""></div></div><div class="card add-card" id="tAdd"><div class="img"></div></div></div><div class="grid outfits"><div class="card" id="tOutfit"><div class="img"><img alt=""></div></div></div><button class="pick" id="tPick"><img alt=""></button><span class="msg-thumb sm" id="tMsg"><img alt=""></span>';
  d.body.appendChild(box);
  box.querySelectorAll('*').forEach((n) => { n.style.transition = 'none'; });
  const bg = (n) => w.getComputedStyle(d.querySelector(n)).backgroundColor, light = 'rgb(228, 228, 228)';
  try {
    root.setAttribute('data-theme', 'dark');
    for (const n of ['#tCard .img', '#tPick', '#tMsg']) eq([n, bg(n)], [n, light]);
    eq(w.getComputedStyle(d.querySelector('#tCard img')).mixBlendMode, 'multiply');
    eq(bg('#tOutfit .img'), 'rgb(255, 255, 255)');
    ok(bg('#tAdd .img') !== light, 'Kachel „Neu“ bleibt dunkel');
    root.setAttribute('data-theme', 'light');
    ok(bg('#tCard .img') !== light && bg('#tPick') !== light, 'hell unverändert');
  } finally { box.remove(); if (theme === null) root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme); }
});

// Probefotos: grau hinterlegt, weiß hinterlegt, freigestellt (Form wie ein Hosenpaar)
function testPhoto(d, kind) {
  const c = d.createElement('canvas'); c.width = 60; c.height = 90;
  const x = c.getContext('2d');
  if (kind !== 'cut') { x.fillStyle = kind === 'white' ? '#fff' : '#f2f2f4'; x.fillRect(0, 0, 60, 90); }
  x.fillStyle = '#234';
  x.beginPath(); [[10, 8], [50, 8], [56, 82], [40, 82], [30, 30], [20, 82], [4, 82]].forEach(([px, py]) => x.lineTo(px, py)); x.fill();
  return c;
}

test('Fotos: freigestellte bekommen einen Schatten, grau hinterlegte füllen die Kachel, weiß hinterlegte bleiben', async () => {
  const d = frame.contentDocument, w = frame.contentWindow, width = frame.style.width;
  const box = d.createElement('div'), urls = [];
  box.innerHTML = '<div class="grid"><div class="card"><div class="img" id="oGray"></div></div><div class="card"><div class="img" id="oWhite"></div></div><div class="card"><div class="img" id="oCut"></div></div></div><div class="grid outfits"><div class="card"><div class="img" id="oOutfit"></div></div></div><div class="item-photo" id="oPage"></div><button class="pick" id="oPick"></button><span class="msg-thumb" id="oMsg"></span>';
  const url = async (kind) => { const u = w.URL.createObjectURL(await new Promise((r) => testPhoto(d, kind).toBlob(r))); urls.push(u); return u; };
  const load = async (id, src) => { const i = d.createElement('img'); d.getElementById(id).appendChild(i); await new Promise((r) => { i.onload = r; i.src = src; }); return i; };
  try {
    d.body.appendChild(box);
    const gray = await url('gray'), white = await url('white'), cut = await url('cut');
    const g = await load('oGray', gray), wh = await load('oWhite', white), c = await load('oCut', cut);
    const outfit = await load('oOutfit', gray), page = await load('oPage', cut), pick = await load('oPick', cut), msg = await load('oMsg', cut);
    await until(() => g.classList.contains('own-bg') && [c, page, pick].every((i) => i.classList.contains('cut')));
    await new Promise((r) => setTimeout(r, 300));
    const state = (i) => [i.classList.contains('own-bg'), i.classList.contains('cut'), !!i.previousElementSibling?.matches('.cut-shadow')];
    eq([g, wh, c, outfit, page, pick, msg].map(state), [[true, false, false], [false, false, false], [false, true, true], [false, false, false], [false, true, true], [false, true, true], [false, false, false]]);
    const css = (n) => w.getComputedStyle(n), mid = (n) => { const r = n.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    for (const px of ['400px', '900px']) {
      frame.style.width = px; await new Promise((r) => setTimeout(r, 150));
      eq(css(g).objectFit, 'cover', px);
      eq([css(wh).objectFit, css(c).objectFit, css(c).mixBlendMode], ['contain', 'contain', 'normal'], px);
      for (const i of [c, page]) { // der Schatten liegt deckungsgleich hinter dem Teil und fängt keine Klicks ab
        const shade = i.previousElementSibling, a = mid(shade), b = mid(i);
        ok(Math.abs(a[0] - b[0]) < 1.5 && Math.abs(a[1] - (i === page ? b[1] - 7 : b[1])) < 1.5, px + ' Mitte ' + a.map(Math.round) + ' / ' + b.map(Math.round));
        eq(css(shade).pointerEvents, 'none');
      }
      const tile = c.parentElement.getBoundingClientRect(), r = c.getBoundingClientRect();
      ok(tile.bottom - r.bottom > r.top - tile.top + 3, px + ': unten mehr Platz');
    }
    await new Promise((r) => { c.onload = r; c.src = gray; }); // anderes Foto an derselben Stelle: Schatten weg
    await until(() => c.classList.contains('own-bg'));
    eq(state(c), [true, false, false]);
    eq(c.parentElement.querySelectorAll('.cut-shadow').length, 0);
  } finally { frame.style.width = width; box.remove(); urls.forEach((u) => w.URL.revokeObjectURL(u)); }
});

test('Schatten: nur für echte Freisteller, nicht für volle Fotos oder gedrehte Rechtecke', async () => {
  const d = frame.contentDocument;
  const turned = d.createElement('canvas'); turned.width = turned.height = 100;
  const x = turned.getContext('2d'); x.translate(50, 50); x.rotate(0.3); x.fillRect(-30, -35, 60, 70);
  const check = (c) => W('isCutOut')(W('photoMask')(c));
  eq([check(testPhoto(d, 'cut')), check(testPhoto(d, 'gray')), check(turned)], [true, false, false]);
});

test('Schatten: Art nach Kategorie, sonst Mittelweg', () => {
  eq(['Schuhe', 'Taschen', 'Caps', 'Jacken', 'Hosen', 'Shirts', 'Schmuck', ''].map((c) => W('shadowType')(c)), ['standing', 'standing', 'standing', 'flat', 'flat', 'flat', 'neutral', 'neutral']);
});

test('Schatten: kommt aus der Form, liegt unten und ist bei stehenden Teilen unter der Kante kräftiger', async () => {
  const d = frame.contentDocument, mask = W('photoMask')(testPhoto(d, 'cut'));
  const read = async (type) => {
    const s = W('renderShadow')(mask, type), img = new Image();
    await new Promise((r) => { img.onload = r; img.src = s.url; });
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    // Punkt in Foto-Koordinaten (60 × 90) auf den Schatten umrechnen
    return (px, py) => x.getImageData(Math.round(mask.mx + px * mask.iw / 60), Math.round(mask.my + py * mask.ih / 90), 1, 1).data;
  };
  const standing = await read('standing'), flat = await read('flat');
  const under = standing(12, 83)[3], gap = standing(30, 83)[3], above = standing(30, 0)[3];
  ok(under > gap + 15, `unter dem Bein ${under}, in der Lücke ${gap}`);
  ok(above < 8, 'oben fast nichts: ' + above);
  ok(under > flat(12, 83)[3] + 10, 'stehend kräftiger als flach');
  const rgb = standing(12, 83), want = W('SHADOW').color;
  ok(want.every((v, i) => Math.abs(rgb[i] - v) < 6), 'warmer dunkler Ton: ' + [...rgb]);
});

test('Schatten: wird je Foto nur einmal gerechnet', async () => {
  const d = frame.contentDocument, w = frame.contentWindow, box = d.createElement('div');
  box.innerHTML = '<div class="grid"><div class="card"><div class="img"></div></div><div class="card"><div class="img"></div></div></div>';
  const u = w.URL.createObjectURL(await new Promise((r) => testPhoto(d, 'cut').toBlob(r)));
  W('window.__render = renderShadow; window.__runs = 0; renderShadow = (...a) => { window.__runs++; return window.__render(...a); }');
  try {
    d.body.appendChild(box);
    const imgs = [...box.querySelectorAll('.img')].map((t) => { const i = d.createElement('img'); t.appendChild(i); i.src = u; return i; });
    await until(() => imgs.every((i) => i.classList.contains('cut')));
    imgs[0].dispatchEvent(new w.Event('load'));
    await new Promise((r) => setTimeout(r, 300));
    eq([W('window.__runs'), box.querySelectorAll('.cut-shadow').length], [1, 2]);
  } finally { W('renderShadow = window.__render'); box.remove(); w.URL.revokeObjectURL(u); }
});

test('Outfit bauen am Handy: Speichern oben neben dem Pfeil, darunter Bild und Auswahl', async () => {
  const d = frame.contentDocument, w = frame.contentWindow, css = (n) => w.getComputedStyle(n);
  const guest = d.body.classList.contains('guest'), view = W('state').view;
  d.body.classList.remove('guest');
  try {
    W('showView')('builder');
    await new Promise((r) => setTimeout(r, 500));
    const top = d.getElementById('saveOutfitTop'), back = d.getElementById('builderBack');
    ok(css(top).display !== 'none' && css(d.getElementById('saveOutfit')).display === 'none', 'nur ein Speichern-Knopf');
    const t = top.getBoundingClientRect(), b = back.getBoundingClientRect();
    ok(Math.abs((t.top + t.bottom) / 2 - (b.top + b.bottom) / 2) < 2 && t.left > b.right, 'oben rechts neben dem Pfeil');
    const y = (n) => d.querySelector(n).getBoundingClientRect().top;
    const order = ['#builderBack', '#stage', '.picker', '#outfitName', '#swatches', '#outfitVis', '#newOutfit'].map(y);
    ok(order.every((v, i) => !i || v > order[i - 1]), 'Reihenfolge: ' + order.map(Math.round).join(', '));
  } finally { W('showView')(view); if (guest) d.body.classList.add('guest'); }
});

test('Outfit-Anordnung am Computer: Jacke rechts oben, Oberteil davor, Hose darunter, Schuhe links unten', async () => {
  const doc = frame.contentDocument;
  const mk = async (name, cat, asp) => { const c = doc.createElement('canvas'); c.width = 300; c.height = Math.round(300 * asp); c.getContext('2d').fillRect(0, 0, c.width, c.height); return { id: 't_' + name, name, category: cat, blob: await new Promise((r) => c.toBlob(r, 'image/png')), created: 1 }; };
  const st = W('state'), setItems = W('(v) => { items = v; }'), saveItems = W('items'), saveOutfit = st.outfit;
  const wasPhone = W('phoneBuilder');
  try {
    W('phoneBuilder = () => false');
    const mine = [await mk('brille', 'Schmuck', 0.33), await mk('beanie', 'Caps', 1), await mk('jacke', 'Jacken', 1), await mk('hoodie', 'Pullover', 1.22), await mk('jeans', 'Hosen', 1.8), await mk('tasche', 'Taschen', 0.82), await mk('schuhe', 'Schuhe', 0.38), await mk('guertel', 'Gürtel', 0.12)];
    setItems(mine);
    st.outfit = { id: null, name: '', bg: '#fff', layers: [] };
    for (const it of mine) await W('addLayer')(it);
    const L = (n) => st.outfit.layers.find((l) => l.itemId === 't_' + n);
    const H = (l) => l.w * W('aspects').get(l.itemId) / W('STAGE_RATIO');
    ok(L('jacke').x > L('hoodie').x && L('jacke').y < L('hoodie').y, 'Jacke rechts oben hinter dem Oberteil');
    ok(L('jeans').y >= L('hoodie').y + H(L('hoodie')) - 0.01, 'Hose unter dem Oberteil');
    ok(L('tasche').x < 0.3 && L('tasche').y > L('brille').y, 'Tasche links oben bei den Accessoires');
    ok(L('guertel').x > 0.5 && Math.abs(L('guertel').y - L('jeans').y) < 0.02, 'Gürtel rechts neben der Hose auf Bundhöhe');
    ok(L('schuhe').x < 0.1 && L('schuhe').y > 0.7, 'Schuhe links unten');
    ok(L('brille').x < 0.3 && L('beanie').x > L('brille').x && L('beanie').x < 0.35 && L('beanie').y < 0.1, 'Schmuck links oben, Cap etwas weiter innen');
    ok(Math.max(...['jacke', 'hoodie', 'jeans', 'schuhe'].map((n) => L(n).y + H(L(n)))) > 0.9, 'Collage füllt die Fläche bis fast nach unten');
    for (const l of st.outfit.layers) ok(l.x >= 0 && l.y >= 0 && l.x + l.w <= 1.0001 && l.y + H(l) <= 1.0001, 'bleibt in der Fläche: ' + l.itemId);
  } finally { W('(f) => { phoneBuilder = f; }')(wasPhone); setItems(saveItems); st.outfit = saveOutfit; }
});

test('Oberteile: Jacke und Pullover mischbar, höchstens zwei, Pullover an der Shirt-Stelle', async () => {
  const doc = frame.contentDocument;
  const mk = async (name, cat) => { const c = doc.createElement('canvas'); c.width = 300; c.height = 300; c.getContext('2d').fillRect(0, 0, 300, 300); return { id: 'o_' + name, name, category: cat, blob: await new Promise((r) => c.toBlob(r, 'image/png')), created: 1 }; };
  const st = W('state'), setItems = W('(v) => { items = v; }'), saveItems = W('items'), saveOutfit = st.outfit;
  try {
    const mine = [await mk('jacke', 'Jacken'), await mk('pulli', 'Pullover'), await mk('shirt', 'Shirts')];
    setItems(mine);
    st.outfit = { id: null, name: '', bg: '#fff', layers: [] };
    await W('addLayer')(mine[0]); await W('addLayer')(mine[1]);
    eq(st.outfit.layers.length, 2, 'Jacke und Pullover zusammen');
    ok(st.outfit.layers.find((l) => l.itemId === 'o_jacke').x < st.outfit.layers.find((l) => l.itemId === 'o_pulli').x, 'am Handy: Jacke links, Pullover rechts');
    await W('addLayer')(mine[2]);
    eq(st.outfit.layers.map((l) => l.itemId).sort(), ['o_pulli', 'o_shirt'], 'drittes Oberteil ersetzt das älteste');
  } finally { setItems(saveItems); st.outfit = saveOutfit; }
});

/* ---------- Fehlerprotokoll (Client) ---------- */
group('Fehlerprotokoll');
test('meldet Fehler gekürzt, ohne Adressteil, ohne Doppelte; ignoriert Rauschen', async () => {
  const w = frame.contentWindow;
  const calls = [];
  const realClient = w.eval('Cloud.client');
  w.eval('Cloud.client = () => ({ rpc: (n, a) => { window.__calls.push([n, a]); return Promise.resolve({}); } })');
  w.__calls = calls;
  try {
    w.history.replaceState(null, '', w.location.pathname + '#/u/geheim');
    w.eval("Errors.report('Boom ' + 'x'.repeat(900), 'stack\\n' + 'y'.repeat(5000))");
    w.eval("Errors.report('Boom ' + 'x'.repeat(900), 'stack\\n' + 'y'.repeat(5000))"); // doppelt
    w.eval("Errors.report('Failed to fetch', 's')");                                  // Rauschen
    await new Promise((r) => setTimeout(r, 900));
    eq(calls.length, 1, 'Anzahl der Meldungen');
    const [name, args] = calls[0];
    eq(name, 'log_client_error');
    ok(args.p_message.length <= 400 && args.p_stack.length <= 1500, 'nicht gekürzt');
    ok(!args.p_page.includes('geheim') && !args.p_page.includes('#'), 'Adressteil wurde mitgeschickt');
    eq(args.p_build, w.eval('Errors.BUILD'));
  } finally { w.__real = realClient; w.eval('Cloud.client = window.__real'); }
});

/* ---------- Sprache ---------- */
group('Sprache');
test('Standardsprache ist Deutsch, t() lässt deutschen Text unverändert', () => {
  eq(W('LANG'), 'de');
  eq(W("t('Abbrechen')"), 'Abbrechen');
  eq(W("t('{n} Teile', { n: 3 })"), '3 Teile');
});
test('Sprachliste: nur Einträge mit Text, Muster sind gültig', () => {
  const d = W('I18N').en;
  const bad = Object.entries(d).filter(([k, v]) => !k.trim() || typeof v !== 'string' || !v.trim());
  eq(bad, []);
  ok(Object.keys(d).length > 100, 'zu wenige Einträge');
  for (const [re, rep] of W('I18N_PATTERNS').en) ok(Object.prototype.toString.call(re) === '[object RegExp]' && ['string', 'function'].includes(typeof rep)); // Funktionen übersetzen Satzteile mit
});
test('Sprachliste: Kategorien, Zustände und Farben der App sind übersetzt', () => {
  const d = W('I18N').en;
  const need = [...W('COLORS'), ...['Neu / DS', 'Sehr gut', 'Gut', 'Getragen'], ...W('CATEGORIES').filter((c) => typeof c === 'string')];
  eq(need.filter((x) => d[x] === undefined), []);
});
test('Englisch: Texte werden übersetzt, Auswahlwerte bleiben deutsch', async () => {
  localStorage.setItem('jawnz-lang', 'en');
  const f = document.createElement('iframe');
  f.style.cssText = 'width:420px;height:700px;position:absolute;left:-9999px';
  f.src = '../index.html';
  document.body.append(f);
  try {
    await new Promise((res) => f.addEventListener('load', () => setTimeout(res, 1200)));
    localStorage.removeItem('jawnz-lang');
    const w = f.contentWindow, d = w.document;
    eq(w.eval('LANG'), 'en');
    eq(d.documentElement.lang, 'en');
    eq(d.querySelector('[data-open=theme]').textContent.trim(), 'Appearance');
    eq(d.querySelector('[data-open=lang]').textContent.trim(), 'Language');
    const opts = [...d.querySelectorAll('#upCond option')].map((o) => [o.textContent.trim(), o.value]);
    eq(opts.slice(1), [['New / DS', 'Neu / DS'], ['Very good', 'Sehr gut'], ['Good', 'Gut'], ['Worn', 'Getragen']]);
    // später eingefügte Texte und Listeneinträge werden auch übersetzt
    const sel = d.createElement('select');
    d.body.append(sel);
    sel.append(new w.Option('Schwarz'));
    await new Promise((r) => setTimeout(r, 50));
    eq([sel.options[0].textContent, sel.value], ['Black', 'Schwarz']);
    sel.remove();
    // Rechtstexte bleiben deutsch
    const legal = d.getElementById('legalBody');
    ok(legal.hasAttribute('data-no-i18n') && legal.textContent.includes('Angaben gemäß § 5 DDG'), 'Rechtstexte müssen deutsch bleiben');
  } finally { localStorage.removeItem('jawnz-lang'); f.remove(); }
});
test('Englisch: Sätze mit Zahlen, Namen und Serverfehler', async () => {
  localStorage.setItem('jawnz-lang', 'en');
  const f = document.createElement('iframe');
  f.style.cssText = 'width:420px;height:700px;position:absolute;left:-9999px';
  f.src = '../index.html';
  document.body.append(f);
  try {
    await new Promise((res) => f.addEventListener('load', () => setTimeout(res, 1200)));
    localStorage.removeItem('jawnz-lang');
    const w = f.contentWindow;
    const tr = (x) => w.eval('trText(' + JSON.stringify(x) + ')');
    eq(tr('3 Teile hinzugefügt'), '3 items added');
    eq(tr('1 Teil'), '1 item'); eq(tr('5 Teile'), '5 items');
    eq(tr('Foto 2'), 'Photo 2');
    eq(tr('Höchstens 8 Fotos je Teil'), 'At most 8 photos per item');
    eq(tr('Kein Zugriff.'), 'No access.');
    eq(tr('Das bist du selbst.'), 'That is you.');
    eq(tr('Annehmen'), 'Accept'); eq(tr('Als verkauft markieren'), 'Mark as sold');
    eq(tr('Angebot abgelehnt.'), 'Offer declined.');
    eq([tr('Gegenangebot'), tr('Gegenangebot: 45,00 €.'), tr('Gegenangebot abgelehnt.')], ['Counter-offer', 'Counter-offer: 45,00 €.', 'Counter-offer declined.']);
    eq(tr('Verkaufspreis 50,00 €, geboten wurden 40,00 €.'), 'Listed at 50,00 €, offered 40,00 €.');
    eq(tr('Aktuell gespeichert: 4 Teile, 2 Outfits.'), 'Currently saved: 4 items, 2 outfits.');
    eq(tr('24 Teile · 3 Outfits'), '24 items · 3 outfits');
    eq(tr('3 Teile · 1 fehlt · Öffentlich'), '3 items · 1 missing · Public');
    eq(tr('★ 4,5 · 2 Bewertungen'), '★ 4,5 · 2 reviews');
    eq([tr('♡ Merken'), tr('♥ Gemerkt'), tr('Zum Verkauf'), tr('Folgen'), tr('✓ 2 echt')], ['♡ Save', '♥ Saved', 'For sale', 'Follow', '✓ 2 real']);
    eq(tr('1 Teil: Öffentlich'), '1 item: Public');
    eq(tr('3 Teile löschen? 2 Outfits verwenden davon Teile, sie verschwinden dort. Das lässt sich nicht rückgängig machen.'), 'Delete 3 items? 2 outfits use some of them; they will disappear there. This cannot be undone.');
    eq(tr('Um dein Profil zu nutzen, musst du dich anmelden.'), 'To use your profile you need to sign in.');
    eq(tr('Danke für deine Meldung.\nDeine Meldung zu mara: Das Konto wurde gesperrt.'), 'Thanks for your report.\nYour report about mara: The account was blocked.');
  } finally { localStorage.removeItem('jawnz-lang'); f.remove(); }
});

test('Bilder aus dem Netz werden bei Fehlern neu versucht', async () => {
  const d = frame.contentWindow.document;
  const i = d.createElement('img');
  i.src = '../nicht-da-' + Date.now() + '.png';
  d.body.append(i);
  await new Promise((r) => setTimeout(r, 1800));
  const n = Number(i.dataset.retry || 0);
  i.remove();
  ok(n >= 1, 'kaputtes Bild wurde nicht neu versucht');
});

test('Sprache umschalten: Chips für Deutsch und English vorhanden', () => {
  eq([...frame.contentDocument.querySelectorAll('#langChips .chip')].map((c) => c.dataset.lang), ['de', 'en']);
  ok(frame.contentDocument.querySelector('#langChips .chip[data-lang=de]').classList.contains('active'));
});

test('alte Speicherschlüssel drobe-* werden zu jawnz-* übernommen', async () => {
  localStorage.setItem('drobe-theme', 'dark'); localStorage.setItem('drobe-welcomed', '1'); localStorage.setItem('jawnz-showcase-x', 'neu'); localStorage.setItem('drobe-showcase-x', 'alt');
  const f = document.createElement('iframe');
  f.style.cssText = 'width:420px;height:700px;position:absolute;left:-9999px';
  f.src = '../index.html';
  document.body.append(f);
  try {
    await new Promise((res) => f.addEventListener('load', () => setTimeout(res, 800)));
    eq([localStorage.getItem('jawnz-theme'), localStorage.getItem('jawnz-welcomed'), localStorage.getItem('drobe-theme'), localStorage.getItem('drobe-welcomed')], ['dark', '1', null, null]);
    eq(localStorage.getItem('jawnz-showcase-x'), 'neu', 'vorhandener neuer Wert wird nicht überschrieben');
    eq(localStorage.getItem('drobe-showcase-x'), null);
  } finally { for (const k of ['jawnz-theme', 'jawnz-welcomed', 'jawnz-showcase-x', 'drobe-showcase-x', 'drobe-theme', 'drobe-welcomed']) localStorage.removeItem(k); f.remove(); }
});

/* ---------- Aufbau der App ---------- */
group('Aufbau');
test('sw.js hat genau 1500 Byte', async () => eq(new TextEncoder().encode(await text('sw.js')).length, 1500));
test('sw.js: Cache-Version passt zu errors.js', async () => {
  const m = /drobe-v(\d+)/.exec(await text('sw.js'));
  eq(Number(m[1]), W('Errors').BUILD);
});
test('sw.js cached alle Skripte aus index.html', async () => {
  const sw = await text('sw.js'), html = await text('index.html');
  const list = [...html.matchAll(/<script src="([a-z-]+\.js)"/g)].map((x) => x[1]).filter((f) => !f.startsWith('vendor'));
  const missing = list.filter((f) => !sw.includes("'" + f.replace('.js', '') + "'") && !sw.includes("'" + f + "'"));
  eq(missing, []);
});
test('alle Skripte aus index.html lassen sich laden', async () => {
  const html = await text('index.html');
  for (const f of [...html.matchAll(/<script src="([^"]+)"/g)].map((x) => x[1])) ok((await fetch('../' + f)).ok, f + ' fehlt');
});
test('jede $("id") im Code gibt es in index.html', async () => {
  const html = await text('index.html');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]));
  const files = [...html.matchAll(/<script src="([a-z-]+\.js)"/g)].map((x) => x[1]);
  const missing = [];
  for (const f of files) {
    const js = await text(f);
    for (const x of js.matchAll(/\$\('([A-Za-z0-9_-]+)'\)/g)) if (!ids.has(x[1]) && !/^(itd|wsd|upd)/.test(x[1]) && !js.includes("id = '" + x[1]) && !js.includes('id="' + x[1])) missing.push(f + ': ' + x[1]); // itd…/wsd…: Felder, die aus dem Präfix gebaut werden
  }
  eq([...new Set(missing)], []);
});
test('Team-Seite: alle Dateien da, jede $("id") aus team.js steht in team.html, nicht für Suchmaschinen', async () => {
  const html = await text('team.html');
  let js = '';
  for (const x of html.matchAll(/src="(team[a-z-]*\.js)"/g)) js += await text(x[1]);
  for (const x of html.matchAll(/(?:src|href)="([a-z/-]+\.(?:js|css))"/g)) ok((await fetch('../' + x[1])).ok, x[1] + ' fehlt');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]));
  eq([...js.matchAll(/(?:\$|getElementById)\('([A-Za-z0-9_-]+)'\)/g)].map((x) => x[1]).filter((i) => !ids.has(i)), []);
  ok(/name="robots" content="noindex/.test(html), 'noindex fehlt');
});
test('Team-Chat: Reaktionen in Seite und Datenbank gleich, live nur über die Nachrichtentabelle', async () => {
  const js = await text('team-chat.js'), sql = await text('supabase/migrations/0073_team_chat_ideen.sql');
  eq([.../p_emoji not in \(([^)]*)\)/.exec(sql)[1].matchAll(/'([^']+)'/g)].map((x) => x[1]), [.../const EMOJI = \[(.*)\];/.exec(js)[1].matchAll(/'([^']+)'/g)].map((x) => x[1]));
  eq([...sql.matchAll(/add table public\.([a-z_]+)/g)].map((x) => x[1]), ['team_message']);
  ok(!/delete from public\.team_message/.test(sql), 'Nachrichten dürfen nie entfernt werden (Live-Löschungen umgehen die Leserechte)');
});
test('Team-Seiten: Blockarten in Seite und Datenbank gleich, Bilder privat, nichts wird endgültig gelöscht', async () => {
  const js = await text('team-pages.js'), sql = await text('supabase/migrations/0074_team_seiten.sql');
  const inSql = [.../check \(kind in \(([^)]*)\)/.exec(sql)[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1]).sort();
  eq([.../const KINDS = \[([\s\S]*?)\]\];/.exec(js)[1].matchAll(/(?:^|\[)'([a-z]+)', '/g)].map((x) => x[1]).sort(), inSql);
  ok(/values \('team', 'team', false,/.test(sql), 'Der Bilderspeicher muss privat sein');
  ok(!/getPublicUrl/.test(js), 'Team-Bilder nur über kurzlebige Adressen');
  ok(!/delete from public\.team_(page|block)/.test(sql), 'Löschen heißt Archivieren');
});
test('Team-Übersicht und Suche: liest nur, sucht nur in Team-Tabellen, Platzhalter wörtlich', async () => {
  const js = await text('team-home.js'), html = await text('team.html');
  ok(html.includes('src="team-home.js"'), 'team-home.js nicht eingebunden');
  ok(!/\.(rpc|insert|update|upsert|delete)\(/.test(js), 'Die Übersicht darf nichts ändern');
  eq([...js.matchAll(/(?:from|hit)\('([a-z_]+)'/g)].map((x) => x[1]).filter((t) => !t.startsWith('team_')), []);
  const escape = eval(/const pattern = (\(q\) => .*?);\n/.exec(js)[1]);
  eq(escape('100%_a\\b'), '%100\\%\\_a\\\\b%');
});
test('Team-Farben: Seite, Stylesheet und Datenbank kennen dieselben', async () => {
  const js = await text('team.js'), css = await text('team.css'), sql = await text('supabase/migrations/0071_team_fundament.sql');
  const inJs = [.../const COLORS = \[(.*)\];/.exec(js)[1].matchAll(/\['([a-z]+)'/g)].map((x) => x[1]).sort();
  const inSql = [.../check \(color in \(([^)]*)\)/.exec(sql)[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1]).sort();
  eq(inSql, inJs);
  eq(inJs.filter((c) => !css.includes('[data-color="' + c + '"]') || !css.includes('--c-' + c + ':')), []);
});
test('App startet ohne Fehler im Gastmodus', () => { ok(frame.contentWindow.document.body.classList.contains('guest'), 'Gastansicht fehlt'); });

test('Chat am Handy: bei offener Tastatur endet die Unterhaltung darüber, iOS hält die Seite fest', async () => {
  const d = frame.contentDocument, w = frame.contentWindow, width = frame.style.width, webkit = w.webkit, sent = [];
  const pane = d.getElementById('threadPane'), input = d.getElementById('threadInput'), section = d.getElementById('view-messages');
  const before = section.className;
  try {
    frame.style.width = '400px';
    section.classList.add('active'); // nur sichtbar machen, ohne Anmeldung und Laden
    pane.hidden = false; d.body.classList.add('in-thread');
    await new Promise((r) => setTimeout(r, 150));
    const closed = pane.getBoundingClientRect().height;
    ok(closed > 360, 'Unterhaltung ist nicht sichtbar: ' + closed);
    d.documentElement.style.setProperty('--kb', '300px'); d.body.classList.add('kb-open');
    eq(Math.round(closed - pane.getBoundingClientRect().height), 300, 'Unterhaltung wird um die Tastatur kürzer');
    w.webkit = { messageHandlers: { jawnzPush: { postMessage: (m) => sent.push(m) } } };
    input.dispatchEvent(new w.Event('focus'));
    input.dispatchEvent(new w.Event('blur'));
    eq(sent.map((m) => [m.cmd, m.on]), [['chatInput', true], ['chatInput', false]]);
  } finally {
    w.webkit = webkit; frame.style.width = width;
    d.body.classList.remove('kb-open'); d.documentElement.style.removeProperty('--kb');
    W('Profile').leaveThread();
    section.className = before;
  }
});

/* ---------- Gegenangebote im Chat ---------- */
group('Angebote');
// Unterhaltung mit nachgebautem Server: offer ist die aktuelle Antwort von thread_offer
const withOffer = async (offer, fn) => {
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user, view = W('state.view');
  const calls = [], state = { offer: { id: 'o1', status: 'open', amount: 40, price: 50, listing: 'active', item_id: 'x', by_seller: false, buyer: false, seller: false, can_offer: true, ...offer }, fail: null };
  const sb = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'open_direct_chat') return { data: 'angebot-chat', error: null };
      if (name === 'thread_offer') return { data: { ...state.offer }, error: null };
      if (name === 'send_counter_offer') {
        if (state.fail) return { data: null, error: { message: state.fail } };
        delete state.offer.none;
        Object.assign(state.offer, { id: 'o2', status: 'open', amount: args.p_amount, by_seller: true, can_offer: true });
      }
      return { data: [], error: null };
    },
  };
  const card = d.getElementById('threadOffer');
  const buttons = () => [...card.querySelectorAll('.offer-actions button')].map((b) => b.textContent);
  const press = (label) => [...card.querySelectorAll('.offer-actions button')].find((b) => b.textContent === label).click();
  try {
    C.client = () => sb;
    C.user = () => ({ id: 'me', name: 'ich' });
    await W('Profile').openUserChat('mara');
    ok(await until(() => (!card.hidden && card.textContent.length > 0) || d.getElementById('threadItemAct').children.length), 'Angebotskarte fehlt');
    await fn({ d, w, calls, state, card, buttons, press });
  } finally {
    d.getElementById('counterDialog').close();
    W('Profile').leaveThread();
    card.replaceChildren(); card.hidden = true;
    C.client = client; C.user = user; W('showView')(view);
  }
};

test('Verkäufer: Annehmen, Gegenangebot, Ablehnen', () => withOffer({ seller: true }, async ({ d, calls, card, buttons, press }) => {
  eq(buttons(), ['Annehmen', 'Gegenangebot', 'Ablehnen']);
  press('Gegenangebot');
  const dlg = d.getElementById('counterDialog'), amt = d.getElementById('cntAmt'), err = d.getElementById('cntError'), send = d.getElementById('cntSend');
  ok(dlg.open, 'Fenster fehlt');
  ok(d.getElementById('cntHint').textContent.includes('50,00') && d.getElementById('cntHint').textContent.includes('40,00'), 'Preise fehlen');
  for (const [value, text] of [['', 'mindestens 1'], ['abc', 'mindestens 1'], ['0', 'mindestens 1'], ['50,01', 'nicht über']]) {
    amt.value = value; send.click();
    await until(() => err.textContent.includes(text));
    ok(err.textContent.includes(text), 'Hinweis bei „' + value + '“: ' + err.textContent);
  }
  eq(calls.filter(([n]) => n === 'send_counter_offer').length, 0, 'ungültiger Preis wurde gesendet');
  amt.value = '45,50'; send.click();
  ok(await until(() => card.textContent.includes('Gegenangebot') && card.textContent.includes('45,50')), 'Gegenangebot fehlt in der Karte');
  eq(calls.filter(([n]) => n === 'send_counter_offer').map(([, a]) => a.p_amount), [45.5]);
  ok(await until(() => !dlg.open), 'Fenster bleibt offen');
  eq(buttons(), ['Zurückziehen']);
  ok(card.textContent.includes('Der Käufer hat noch nicht geantwortet.'));
}));

test('Gegenangebot: Fehler vom Server bleibt im Fenster stehen', () => withOffer({ seller: true }, async ({ d, state, press }) => {
  state.fail = 'Das Teil ist gerade reserviert, verkauft oder nicht mehr im Angebot.';
  press('Gegenangebot');
  d.getElementById('cntAmt').value = '45'; d.getElementById('cntSend').click();
  ok(await until(() => d.getElementById('cntError').textContent === state.fail), 'Fehler fehlt');
  ok(d.getElementById('counterDialog').open);
  eq(d.getElementById('cntSend').disabled, false);
}));

test('Käufer beantwortet das Gegenangebot', () => withOffer({ buyer: true, by_seller: true }, async ({ calls, card, buttons, press }) => {
  eq(card.querySelector('b').textContent, 'Gegenangebot');
  eq(buttons(), ['Annehmen', 'Ablehnen']);
  press('Annehmen');
  ok(await until(() => calls.some(([n, a]) => n === 'answer_offer' && a.p_offer === 'o1' && a.p_action === 'accept')), 'Annehmen kam nicht an');
}));

test('Käufer mit eigenem Angebot wartet nur', () => withOffer({ buyer: true }, async ({ card, buttons }) => {
  eq(card.querySelector('b').textContent, 'Angebot');
  eq(buttons(), ['Zurückziehen']);
}));

test('Gegenangebot-Knopf: auch nach Ablehnen, nicht bei reserviertem Teil oder vor der Datenbank-Änderung', async () => {
  await withOffer({ seller: true, status: 'declined' }, async ({ buttons }) => eq(buttons(), ['Gegenangebot senden']));
  await withOffer({ buyer: true, status: 'declined' }, async ({ buttons }) => eq(buttons(), []));
  await withOffer({ seller: true, status: 'declined', listing: 'reserved', can_offer: false }, async ({ buttons }) => eq(buttons(), []));
  await withOffer({ seller: true, can_offer: undefined }, async ({ buttons }) => eq(buttons(), ['Annehmen', 'Ablehnen']));
});

test('Verkäufer macht ein Angebot, auch ohne Angebot des Käufers und ohne Verkaufspreis', () => withOffer({ none: true, seller: true, id: undefined, amount: undefined, price: null, listing: undefined, status: undefined }, async ({ d, calls, card }) => {
  // Handy: „Verhandeln“ sitzt rechts im grauen Feld mit dem Teil, keine eigene Karte
  const act = d.getElementById('threadItemAct'), item = d.getElementById('threadItemBox');
  ok(await until(() => act.querySelector('button')), 'Knopf fehlt im grauen Feld');
  eq(act.textContent, 'Verhandeln');
  eq(card.hidden, true, 'eigene Karte sollte fehlen');
  const a = act.getBoundingClientRect(), b = item.getBoundingClientRect();
  ok(a.right <= b.right && a.right > b.right - 40, 'Knopf sitzt nicht rechts im Feld');
  act.querySelector('button').click();
  const dlg = d.getElementById('counterDialog'), err = d.getElementById('cntError');
  ok(dlg.open, 'Fenster fehlt');
  eq(d.getElementById('cntTitle').textContent, 'Angebot machen');
  ok(d.getElementById('cntHint').textContent.includes('nicht zum Verkauf'), 'Hinweis zum Preis fehlt: ' + d.getElementById('cntHint').textContent);
  d.getElementById('cntAmt').value = '100001'; d.getElementById('cntSend').click();
  ok(await until(() => err.textContent.includes('100.000')), 'Obergrenze fehlt');
  d.getElementById('cntAmt').value = '250'; d.getElementById('cntSend').click();
  ok(await until(() => calls.some(([n, a]) => n === 'send_counter_offer' && a.p_amount === 250)), 'Angebot kam nicht an');
  ok(await until(() => card.textContent.includes('Gegenangebot') && card.textContent.includes('250')), 'Angebot fehlt in der Karte');
}));

test('Computer: „Angebot machen“ sitzt rechts im grauen Feld mit dem Teil', async () => {
  const width = frame.style.width;
  frame.style.width = '1100px';
  await new Promise((r) => setTimeout(r, 300));
  try {
    await withOffer({ none: true, seller: true, id: undefined, amount: undefined, price: null, listing: undefined, status: undefined }, async ({ d, card }) => {
      const act = d.getElementById('threadItemAct'), item = d.getElementById('threadItemBox');
      ok(await until(() => act.querySelector('button')), 'Knopf fehlt im grauen Feld');
      eq(act.textContent, 'Angebot machen');
      eq(card.hidden, true, 'eigene Karte sollte am Computer fehlen');
      const a = act.getBoundingClientRect(), b = item.getBoundingClientRect();
      ok(a.top >= b.top && a.bottom <= b.bottom, 'Knopf liegt nicht auf der Höhe des Felds');
      ok(a.right <= b.right && a.right > b.right - 40, 'Knopf sitzt nicht rechts im Feld');
      act.querySelector('button').click();
      ok(d.getElementById('counterDialog').open, 'Fenster fehlt');
    });
  } finally { frame.style.width = width; }
});

/* ---------- Live: die echte Datenbank ohne Anmeldung ---------- */
group('Live (ohne Anmeldung)');
let API = null;
const api = async () => {
  if (API) return API;
  const js = await text('cloud.js');
  API = { url: /SUPABASE_URL = '([^']+)'/.exec(js)[1], key: /SUPABASE_KEY = '([^']+)'/.exec(js)[1] };
  return API;
};
const rpc = async (name, args = {}) => {
  const { url, key } = await api();
  const r = await fetch(url + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const denied = (r) => r.status === 401 || r.status === 403 || r.status === 404 || (r.body && (r.body.code === '42501' || r.body.code === 'PGRST202'));
for (const [fn, args] of [
  ['my_threads', {}], ['my_follows', {}], ['my_followers', {}], ['my_username', {}], ['my_saves', {}], ['my_save_ids', {}], ['my_blocks', {}], ['my_interests', {}],
  ['is_admin', {}], ['has_role', { p_role: 'admin' }], ['protected_from_me', { p_user: 'x' }], ['is_team', {}], ['team_enter', {}], ['team_page_create', { p_title: 'x' }], ['team_page_update', { p_id: '00000000-0000-0000-0000-000000000000', p_patch: {}, p_base: {} }], ['team_page_archive', { p_id: '00000000-0000-0000-0000-000000000000', p_archived: true }], ['team_block_add', { p_page: '00000000-0000-0000-0000-000000000000', p_kind: 'text' }], ['team_block_update', { p_id: '00000000-0000-0000-0000-000000000000', p_patch: {}, p_base: {} }], ['team_block_done', { p_id: '00000000-0000-0000-0000-000000000000', p_done: true }], ['team_block_move', { p_id: '00000000-0000-0000-0000-000000000000', p_step: 1 }], ['team_block_archive', { p_id: '00000000-0000-0000-0000-000000000000', p_archived: true }], ['team_channel_add', { p_name: 'x' }], ['team_folder_add', { p_name: 'x' }], ['team_message_send', { p_channel: '00000000-0000-0000-0000-000000000000', p_body: 'x' }], ['team_message_edit', { p_id: '00000000-0000-0000-0000-000000000000', p_body: 'x', p_base: 'x' }], ['team_message_delete', { p_id: '00000000-0000-0000-0000-000000000000' }], ['team_message_react', { p_id: '00000000-0000-0000-0000-000000000000', p_emoji: '👍' }], ['team_message_pin', { p_id: '00000000-0000-0000-0000-000000000000', p_pinned: true }], ['team_message_to_task', { p_id: '00000000-0000-0000-0000-000000000000' }], ['team_message_to_idea', { p_id: '00000000-0000-0000-0000-000000000000' }], ['team_idea_create', { p_title: 'x' }], ['team_idea_update', { p_id: '00000000-0000-0000-0000-000000000000', p_patch: {}, p_base: {} }], ['team_idea_archive', { p_id: '00000000-0000-0000-0000-000000000000', p_archived: true }], ['team_category_add', { p_name: 'x' }], ['team_task_create', { p_title: 'x' }], ['team_task_update', { p_id: '00000000-0000-0000-0000-000000000000', p_patch: {}, p_base: {} }], ['team_task_move', { p_id: '00000000-0000-0000-0000-000000000000', p_from: 'offen', p_to: 'offen' }], ['team_task_archive', { p_id: '00000000-0000-0000-0000-000000000000', p_archived: true }], ['team_check_add', { p_task: '00000000-0000-0000-0000-000000000000', p_body: 'x' }], ['team_check_set', { p_id: '00000000-0000-0000-0000-000000000000', p_done: true }], ['team_check_edit', { p_id: '00000000-0000-0000-0000-000000000000', p_body: 'x', p_base: 'x' }], ['team_check_remove', { p_id: '00000000-0000-0000-0000-000000000000' }], ['team_comment_add', { p_task: '00000000-0000-0000-0000-000000000000', p_body: 'x' }], ['team_comment_edit', { p_id: '00000000-0000-0000-0000-000000000000', p_body: 'x', p_base: 'x' }], ['team_comment_remove', { p_id: '00000000-0000-0000-0000-000000000000' }], ['team_set_color', { p_color: 'blau' }], ['team_set_access', { p_username: 'x', p_access: true }], ['admin_set_flex', { p_username: 'fxnnye', p_kind: 'item', p_id: 'x' }], ['admin_remove_flex', { p_entry: '00000000-0000-0000-0000-000000000000' }], ['answer_offer', { p_offer: '00000000-0000-0000-0000-000000000000', p_action: 'accept' }], ['admin_reports', {}], ['admin_errors', {}], ['admin_overview', {}], ['admin_members', {}], ['admin_set_ban', { p_username: 'x', p_ban: true }], ['admin_member_content', { p_username: 'x' }], ['admin_remove_content', { p_username: 'x', p_kind: 'items', p_id: 'x' }], ['admin_log_list', {}], ['admin_send_message', { p_username: 'x', p_text: 'x' }], ['admin_thread', { p_username: 'x' }], ['admin_member_id', { p_username: 'x' }], ['admin_delete_account', { p_username: 'x' }], ['admin_reports_for', { p_username: 'x' }], ['admin_legit_clear', { p_report: '00000000-0000-0000-0000-000000000000' }], ['admin_legit_clear_item', { p_username: 'x', p_id: 'x' }], ['admin_legit_list', {}], ['admin_legit_votes', { p_username: 'x', p_id: 'x' }], ['admin_legit_fake', { p_username: 'x', p_id: 'x' }], ['admin_listings', {}], ['admin_orders', {}], ['admin_open_transfers', {}], ['admin_order_chat', { p_offer: '00000000-0000-0000-0000-000000000000' }], ['admin_force_receipt', { p_offer: '00000000-0000-0000-0000-000000000000' }], ['admin_undo_sale', { p_offer: '00000000-0000-0000-0000-000000000000' }], ['admin_reviews', {}], ['admin_review_delete', { p_id: '00000000-0000-0000-0000-000000000000' }], ['admin_hidden_list', {}], ['admin_set_hidden', { p_username: 'x', p_kind: 'items', p_id: 'x', p_hidden: true }], ['admin_banned_list', {}], ['admin_flex_list', {}], ['admin_roles_list', {}], ['admin_set_role', { p_username: 'x', p_role: 'admin', p_grant: true }], ['delete_my_account', {}], ['my_profile_text', {}],
  ['update_my_profile', { p_bio: 'x', p_city: 'y' }], ['toggle_follow', { p_username: 'fxnnye' }], ['toggle_save', { p_username: 'fxnnye', p_item: 'x' }],
  ['open_direct_chat', { p_username: 'fxnnye' }], ['send_counter_offer', { p_thread: '00000000-0000-0000-0000-000000000000', p_amount: 1 }],
  ['send_interest', { p_to: 'fxnnye', p_kind: 'interest', p_record_id: 'x' }], ['report_user', { p_username: 'fxnnye', p_reason: 'spam' }],
  ['add_item_comment', { p_username: 'fxnnye', p_id: 'x', p_body: 'x' }], ['delete_item_comment', { p_comment: '00000000-0000-0000-0000-000000000000' }], ['report_comment', { p_comment: '00000000-0000-0000-0000-000000000000', p_reason: 'spam' }],
  ['set_block', { p_username: 'fxnnye', p_block: true }], ['send_reply', { p_interest: '00000000-0000-0000-0000-000000000000', p_body: 'x' }],
  ['thread_offer', { p_thread: '00000000-0000-0000-0000-000000000000' }], ['mark_sold', { p_item: 'x' }], ['release_listing', { p_item: 'x' }], ['answer_offer', { p_offer: '00000000-0000-0000-0000-000000000000', p_action: 'accept' }], ['item_vis', { p_id: 'x' }], ['item_price', { p_id: 'x' }], ['apply_row', { p_user: '00000000-0000-0000-0000-000000000000', p_kind: 'items', p_id: 'x', d: {}, p_updated: '2026-01-01T00:00:00Z' }],
  ['sync_pull', {}], ['sync_push', { p_kind: 'items', p_id: 'x', p_data: {} }], ['similar_public_items', { p_emb: '[]' }], ['find_public_items', { p_brand: 'a', p_query: 'b' }],
]) test('ohne Anmeldung gesperrt: ' + fn, async () => { const r = await rpc(fn, args); ok(denied(r), fn + ' ist ohne Anmeldung erreichbar: ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 120)); });

test('Tabellen sind direkt nicht lesbar', async () => {
  const { url, key } = await api();
  for (const t of ['item_comment', 'records', 'items', 'outfits', 'profiles', 'interests', 'replies', 'thread', 'message', 'offer', 'offer_item', 'flex_week', 'flex_entry', 'reports', 'follows', 'saves', 'blocks', 'admins', 'client_errors', 'team_person', 'team_activity', 'team_category', 'team_task', 'team_check', 'team_comment', 'team_channel', 'team_message', 'team_folder', 'team_idea', 'team_page', 'team_block']) {
    const r = await fetch(url + '/rest/v1/' + t + '?select=*&limit=1', { headers: { apikey: key } });
    const b = await r.json().catch(() => null);
    ok(r.status >= 400 || (Array.isArray(b) && b.length === 0), t + ' liefert Daten ohne Anmeldung');
  }
});
test('feed_public liefert eine Liste, nur freigegebene Felder', async () => {
  const r = await rpc('feed_public', { p_kind: 'items' });
  eq(r.status, 200); ok(Array.isArray(r.body));
  const allowed = new Set(['username', 'id', 'path', 'name', 'category', 'brand', 'size', 'cond', 'rarity', 'color', 'shade', 'vis', 'price', 'ts']);
  for (const it of r.body) for (const k of Object.keys(it)) ok(allowed.has(k), 'unerwartetes Feld im Feed: ' + k);
  for (const it of r.body) ok(['public', 'sale'].includes(it.vis), 'privates Teil im Feed');
});
test('schema_version passt zur App und ist ohne Anmeldung lesbar', async () => {
  const r = await rpc('schema_version');
  eq(r.status, 200); eq(r.body, W('Cloud').SCHEMA);
  const { url, key } = await api();
  const t = await fetch(url + '/rest/v1/schema_info?select=*', { headers: { apikey: key } });
  ok(t.status >= 400 || (await t.json()).length === 0, 'schema_info direkt lesbar');
});
test('Listen in der Datenbank stimmen mit der App überein (Kategorie, Zustand)', async () => {
  const { url, key } = await api();
  const get = async (t) => (await (await fetch(url + '/rest/v1/' + t + '?select=key,name_de,name_en&order=sort', { headers: { apikey: key } })).json());
  const cats = await get('categories'), conds = await get('conditions');
  eq(cats.map((c) => c.key), W('CATEGORIES'));
  eq(conds.map((c) => c.key), W('CONDS'));
  ok([...cats, ...conds].every((x) => x.name_de && x.name_en), 'Name fehlt');
});
test('item_image ist ohne Anmeldung nicht lesbar und nicht beschreibbar', async () => {
  const { url, key } = await api();
  const g = await fetch(url + '/rest/v1/item_image?select=*&limit=1', { headers: { apikey: key } });
  const gb = await g.json().catch(() => null);
  ok(g.status >= 400 || (Array.isArray(gb) && gb.length === 0), 'item_image liefert Daten ohne Anmeldung');
  const p = await fetch(url + '/rest/v1/item_image', { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ item_id: 'x', user_id: '00000000-0000-0000-0000-000000000000', role: 'main', path: 'x/x' }) });
  ok(p.status >= 400, 'item_image ohne Anmeldung beschreibbar');
});
test('listing ist ohne Anmeldung nicht lesbar und nicht beschreibbar', async () => {
  const { url, key } = await api();
  const g = await fetch(url + '/rest/v1/listing?select=*&limit=1', { headers: { apikey: key } });
  const gb = await g.json().catch(() => null);
  ok(g.status >= 400 || (Array.isArray(gb) && gb.length === 0), 'listing liefert Daten ohne Anmeldung');
  const p = await fetch(url + '/rest/v1/listing', { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ item_id: 'x', user_id: '00000000-0000-0000-0000-000000000000', price_cents: 1 }) });
  ok(p.status >= 400, 'listing ohne Anmeldung beschreibbar');
});
test('user_role ist ohne Anmeldung nicht lesbar und nicht beschreibbar', async () => {
  const { url, key } = await api();
  const g = await fetch(url + '/rest/v1/user_role?select=*&limit=1', { headers: { apikey: key } });
  const gb = await g.json().catch(() => null);
  ok(g.status >= 400 || (Array.isArray(gb) && gb.length === 0), 'user_role liefert Daten ohne Anmeldung');
  const p = await fetch(url + '/rest/v1/user_role', { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: '00000000-0000-0000-0000-000000000000', role: 'admin' }) });
  ok(p.status >= 400, 'user_role ohne Anmeldung beschreibbar');
});
test('current_flex ist öffentlich lesbar und liefert eine Liste im Feed-Format', async () => {
  const r = await rpc('current_flex');
  eq(r.status, 200); ok(Array.isArray(r.body));
  const allowed = new Set(['entry', 'note', 'week', 'username', 'id', 'path', 'name', 'brand', 'size', 'cond', 'rarity', 'color', 'shade', 'vis', 'price', 'ts', 'outfit']);
  for (const it of r.body) { for (const k of Object.keys(it)) ok(allowed.has(k), 'unerwartetes Feld im Flex: ' + k); ok(['public', 'sale'].includes(it.vis), 'privates im Flex'); }
});
test('feed_stage liefert 0, 1 oder 2; Kernfunktion ist gesperrt', async () => {
  const r = await rpc('feed_stage', {});
  eq(r.status, 200); ok([0, 1, 2].includes(r.body), 'feed_stage: ' + JSON.stringify(r.body));
  const c = await rpc('feed_rank_core', { p_user: '00000000-0000-0000-0000-000000000001', p_stage: 2, p_offset: 0 });
  ok(c.status >= 400, 'feed_rank_core ist öffentlich aufrufbar');
});
test('feed_ranked liefert nur freigegebene Felder', async () => {
  const r = await rpc('feed_ranked', { p_offset: 0 });
  eq(r.status, 200); ok(Array.isArray(r.body)); ok(r.body.length <= 30, 'mehr als 30 Einträge');
  const allowed = new Set(['username', 'id', 'path', 'name', 'category', 'brand', 'size', 'cond', 'rarity', 'color', 'shade', 'vis', 'price', 'ts', 'outfit']);
  for (const it of r.body) for (const k of Object.keys(it)) ok(allowed.has(k), 'unerwartetes Feld: ' + k);
  for (const it of r.body) ok(['public', 'sale'].includes(it.vis), 'privater Eintrag');
});
test('public_profile: unbekannter Name → null, bekannter nur erlaubte Felder', async () => {
  eq((await rpc('public_profile', { p_username: 'gibt-es-nicht-xyz' })).body, null);
  const all = (await rpc('feed_public', { p_kind: 'items' })).body;
  if (!all.length) return;
  const p = (await rpc('public_profile', { p_username: all[0].username })).body;
  const allowed = new Set(['username', 'bio', 'city', 'followers', 'showcase', 'items', 'outfits']);
  for (const k of Object.keys(p)) ok(allowed.has(k), 'unerwartetes Profil-Feld: ' + k);
  for (const it of p.items) { ok(!('note' in it) && !('link' in it) && !('emb' in it), 'private Felder in public_profile'); }
});
test('Mitgliedersuche liefert eine Liste', async () => { const r = await rpc('search_profiles', { p_query: 'fx' }); ok(Array.isArray(r.body)); });
test('Fehlerprotokoll nimmt Meldungen an, aber nur gekürzt', async () => {
  const r = await rpc('log_client_error', { p_message: 'Test-Meldung aus den automatischen Tests', p_stack: 'x'.repeat(5000), p_page: '/tests', p_build: 0 });
  ok(r.status === 200 || r.status === 204, 'log_client_error: ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 100));
});
test('Bilder-Liste ohne Anmeldung zeigt höchstens Konto-Ordner', async () => {
  const { url, key } = await api();
  const r = await fetch(url + '/storage/v1/object/list/images', { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: '', limit: 5 }) });
  const b = await r.json().catch(() => null);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  ok(r.status >= 400 || (Array.isArray(b) && b.every((o) => uuid.test(o.name))), 'Liste der Bilder zeigt mehr als Ordner öffentlicher Konten');
});
test('Ausgangsfotos (…-src) und private Bilder sind für Fremde nicht sichtbar', async () => {
  const { url, key } = await api();
  const feed = (await rpc('feed_public', { p_kind: 'items' })).body;
  if (!feed.length) return;
  const folder = feed[0].path.split('/')[0];
  const r = await fetch(url + '/storage/v1/object/list/images', { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: folder, limit: 100 }) });
  const names = (await r.json()).map((o) => o.name);
  ok(names.every((n) => !n.endsWith('-src')), 'Ausgangsfoto sichtbar: ' + names.find((n) => n.endsWith('-src')));
  const publicIds = new Set((await rpc('public_profile', { p_username: feed[0].username })).body.items.map((i) => 'items-' + i.id));
  const extra = names.filter((n) => n.startsWith('items-') && !publicIds.has(n.replace(/-(t|p[1-7])$/, ''))); // Vorschau (…-t) und weitere Fotos (…-p1 bis -p7) eines öffentlichen Teils sind erlaubt
  eq(extra, [], 'Bilder nicht-öffentlicher Teile sichtbar');
});
test('Hochladen ohne Anmeldung ist gesperrt', async () => {
  const { url, key } = await api();
  const r = await fetch(url + '/storage/v1/object/images/test/anon.txt', { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'text/plain' }, body: 'x' });
  ok(r.status >= 400, 'Upload ohne Anmeldung hat geklappt: ' + r.status);
});

test('Suche am Handy: Suchfenster mit Reitern, Ergebnisse ohne Reiter, zurück und schließen', async () => {
  const w = frame.contentWindow, d = w.document, input = d.getElementById('soInput');
  const el = (id) => d.getElementById(id), shown = (id) => w.getComputedStyle(el(id)).display !== 'none';
  const bar = () => [shown('searchMode'), shown('soClose'), shown('soBack')];
  const stage = () => W('state').soStage;
  const enter = () => input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  const history = w.localStorage.getItem('jawnz-search-history'), view = W('state').view;
  w.localStorage.setItem('jawnz-search-history', '[]');
  W('showView')('search');
  try {
    eq([stage(), ...bar()], ['home', false, false, false]);
    input.dispatchEvent(new w.Event('focus'));
    eq([stage(), ...bar()], ['open', true, true, false]);
    d.querySelector('#searchMode [data-mode=members]').click();
    ok(shown('soMembersEmpty'), 'leerer Mitglieder-Reiter fehlt');
    d.querySelector('#searchMode [data-mode=items]').click();
    input.value = 'n'; enter();
    eq(stage(), 'open', 'ein Zeichen reicht nicht');
    input.value = 'nike'; enter();
    eq([stage(), ...bar()], ['results', false, false, true]);
    ok(!el('soFilters').hidden && !shown('soMembersEmpty'), 'Filter fehlen');
    el('soBack').click();
    ok(await until(() => stage() === 'open'), 'Zurück führt nicht ins Suchfenster');
    ok(el('soFilters').hidden && shown('searchMode') && input.value === 'nike');
    el('soClose').click();
    eq([stage(), input.value, ...bar()], ['home', '', false, false, false]);
    input.dispatchEvent(new w.Event('focus'));
    ok(!el('soHistory').hidden && el('soHistory').textContent.includes('nike'), 'Verlauf fehlt');
    d.querySelector('#searchMode [data-mode=members]').click();
    ok(el('soHistory').hidden && shown('soMembersEmpty'), 'Artikel-Verlauf steht bei Mitgliedern');
  } finally {
    W('resetSearch')(); W('runSearch')();
    if (history === null) w.localStorage.removeItem('jawnz-search-history'); else w.localStorage.setItem('jawnz-search-history', history);
    W('showView')(view);
  }
});

test('Marke antippen: eigene Seite nur mit dieser Marke, weiter filterbar, Zurück führt zum Teil', async () => {
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user, view = W('state.view');
  const history = w.localStorage.getItem('jawnz-search-history');
  const row = (id, brand, vis) => ({ username: 'mara', id, path: 'p' + id, name: 'Teil ' + id, category: 'Oberteile', brand, size: 'M', vis, price: vis === 'sale' ? 40 : null });
  const found = [row('a', 'Stüssy', 'public'), row('b', 'stussy', 'sale'), row('c', 'Stüssy Sport', 'public')];
  const calls = [];
  const chain = () => new Proxy(function () {}, { get: (t, k) => (k === 'then' ? (res) => res({ data: null, error: null }) : chain()), apply: () => chain() });
  const sb = {
    rpc: async (n, args) => {
      if (n === 'public_profile') return { data: { username: 'mara', items: [found[0]], outfits: [], showcase: [], followers: 0 }, error: null };
      if (n === 'search_public_items') { calls.push(args); return { data: found.filter((r) => r.brand.toLowerCase().includes(args.p_brand)), error: null }; }
      return { data: null, error: null };
    },
    from: () => chain(), storage: { from: () => ({ createSignedUrls: async (ps) => ({ data: ps.map((path) => ({ path, signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' })) }) }) },
  };
  const q = (s) => [...d.querySelectorAll('#publicView ' + s)];
  const cards = () => q('.brand-results .feed-card').length;
  const set = (label, value) => { const n = d.querySelector('.brand-filters [aria-label="' + label + '"]'); n.value = value; n.dispatchEvent(new w.Event('input', { bubbles: true })); };
  try {
    C.client = () => sb; C.user = () => null;
    w.localStorage.setItem('jawnz-search-history', '[]');
    w.location.hash = '#/i/mara/a';
    ok(await until(() => q('.brand-link').length === 1), 'Marke im Teil ist nicht antippbar');
    q('.brand-link')[0].click();
    ok(await until(() => cards() === 2), 'Treffer der Marke fehlen: ' + cards());
    eq(w.location.hash, '#/m/St%C3%BCssy'); // beide Schreibweisen, nicht „Stüssy Sport“
    const tab = () => [...d.querySelectorAll('.tab.active')].map((t) => t.dataset.view);
    eq(tab(), ['search']);
    set('Angebot', 'sale');
    ok(await until(() => cards() === 1), 'Angebot filtert nicht');
    set('Angebot', ''); set('Farbe', 'Schwarz'); set('Größe', 'M');
    ok(await until(() => calls.some((a) => a.p_color === 'Schwarz' && a.p_size === 'M')), 'Farbe und Größe fehlen in der Abfrage');
    ok(await until(() => cards() === 2));
    q('.brand-results .img')[0].click();
    ok(await until(() => q('.item-page').length === 1), 'Teil öffnet sich nicht');
    q('.pub-back')[0].click();
    ok(await until(() => cards() === 2), 'Zurück führt nicht zur Marke');
    const values = () => [...d.querySelectorAll('.brand-filters select, .brand-filters input')].map((n) => n.value);
    eq(values(), ['', 'Schwarz', 'M', 'Stüssy']);
    // Am Handy wie die Suche: Zurück und Suchfeld oben, Marke vorausgewählt im Filter, mit Vorschlägen wie beim Hochladen
    const head = q('.brand-head')[0];
    ok(head && head.querySelector('.so-lens') && head.querySelector('.so-photo input') && !q('.brand-title').length, 'Suchleiste fehlt');
    eq([head.querySelector('input[type=text]').value, head.querySelector('input[type=text]').placeholder], ['', '']); // im Suchfeld steht nichts
    ok(w.getComputedStyle(head.querySelector('.so-back')).display !== 'none', 'Zurück fehlt');
    set('Marke', 'stü');
    ok(await until(() => cards() === 3), 'halb getippte Marke findet nicht alle passenden: ' + cards());
    [...q('.brand-filters .brand-opt')].find((b) => b.textContent === 'Stüssy').click();
    ok(await until(() => cards() === 2 && !q('.brand-filters .brand-opt').length), 'gewählter Vorschlag gilt nicht genau');
    q('.pub-back')[0].click();
    ok(await until(() => w.location.hash === '#/i/mara/a' && q('.item-page').length === 1), 'Zurück führt nicht zum Teil');
    ok(await until(() => tab()[0] !== 'search' || W('state').view === 'search'), 'unterer Reiter bleibt auf Suche');
    // Vorschlag in der Suche: öffnet dieselbe Seite ohne alte Filter und steht im Verlauf
    w.location.hash = '';
    ok(await until(() => d.getElementById('publicView').hidden));
    const box = d.createElement('div');
    W('renderSuggestions')([found[0]], 'stüs', box);
    [...box.querySelectorAll('.so-suggest')].find((b) => b.textContent.includes('Marke')).click();
    ok(await until(() => !d.getElementById('publicView').hidden && q('.brand-head').length === 1 && cards() === 2), 'Vorschlag öffnet die Marke nicht');
    eq(values(), ['', '', '', 'Stüssy']);
    eq(JSON.parse(w.localStorage.getItem('jawnz-search-history')), [{ q: 'Stüssy', mode: 'brand' }]);
  } finally {
    w.location.hash = ''; await new Promise((r) => setTimeout(r, 500));
    C.client = client; C.user = user; W('showView')(view);
    if (history === null) w.localStorage.removeItem('jawnz-search-history'); else w.localStorage.setItem('jawnz-search-history', history);
  }
});

test('Suche am Handy: der Marke-Filter schlägt Marken vor wie beim Hochladen', () => {
  const w = frame.contentWindow, d = w.document, input = d.getElementById('fBrand'), before = input.value;
  const opts = () => [...d.querySelectorAll('#soFilters .brand-opt')].map((b) => b.textContent);
  const shownResults = W('state').showResults;
  try {
    W('state').showResults = true; // die Filter gibt es nur bei den Ergebnissen
    input.value = 'supr'; input.dispatchEvent(new w.Event('input', { bubbles: true }));
    ok(opts().includes('Supreme'), opts().join(', '));
    [...d.querySelectorAll('#soFilters .brand-opt')].find((b) => b.textContent === 'Supreme').click();
    eq([input.value, opts()], ['Supreme', []]);
  } finally { W('state').showResults = shownResults; input.value = before; W('runSearch')(); }
});

test('Sprachwahl oben: im Browser sichtbar, in der App nicht', () => {
  const w = frame.contentWindow, d = w.document, sel = d.getElementById('webLangSelect');
  const fake = (o) => ({ navigator: {}, matchMedia: () => ({ matches: false }), ...o });
  const inApp = W('inApp');
  eq([inApp(fake({})), inApp(fake({ Capacitor: {} })), inApp(fake({ navigator: { standalone: true } })), inApp(fake({ matchMedia: () => ({ matches: true }) }))], [false, true, true, true]);
  eq([...sel.options].map((o) => [o.value, o.textContent]), [['de', 'Deutsch'], ['en', 'English']]);
  eq([sel.value, d.getElementById('webLang').hidden], [W('LANG'), inApp()]);
});
test('Sprachwahl oben: nur für Besucher, angemeldet steht sie in den Einstellungen', () => {
  const w = frame.contentWindow, d = w.document, b = d.body, bar = d.getElementById('meBar'), lang = d.getElementById('webLang');
  const classes = b.className, barHidden = bar.hidden, langHidden = lang.hidden;
  const shown = (cls, profile) => { b.className = cls; bar.hidden = !profile; return w.getComputedStyle(lang).display !== 'none'; };
  try {
    lang.hidden = false;
    eq([shown('guest', false), shown('guest not-feed', false)], [false, false], 'Handy'); // am Handy steht die Sprache auf der Startseite
    frame.style.width = '1100px';
    eq([shown('guest', false), shown('guest not-feed', false)], [true, true], 'Computer');
    eq([shown('', false), shown('not-feed', false), shown('not-feed', true)], [false, false, false]);
    ok(d.querySelector('[data-open=lang]') && d.getElementById('langChips'), 'Sprache fehlt in den Einstellungen');
  } finally { frame.style.width = ''; b.className = classes; bar.hidden = barHidden; lang.hidden = langHidden; }
});

test('Handy: Teil bearbeiten in einer Zeile, graue Fotofläche, kein „Ziehen“-Hinweis', () => {
  const w = frame.contentWindow, d = w.document, dlg = d.getElementById('itemDialog'), box = dlg.querySelector('.up-preview'), classes = dlg.className;
  const css = (n) => w.getComputedStyle(n);
  try {
    eq(css(d.getElementById('itEditRow')).flexWrap, 'nowrap');
    dlg.className = '';
    eq(css(box).backgroundImage, 'none');
    dlg.className = 'tooling';
    ok(css(box).backgroundImage.includes('gradient'), 'beim Radieren fehlt das Karomuster');
    for (const n of d.querySelectorAll('.mouse-only')) eq(css(n).display, 'none');
    ok(d.querySelectorAll('.touch-only').length >= 2 && css(d.querySelector('.touch-only')).display !== 'none', 'Hinweis für das Handy fehlt');
  } finally { dlg.className = classes; }
});
test('Teile-Fotos: Weiß nimmt überall das Grau der Fläche an, beim Radieren nicht', () => {
  const w = frame.contentWindow, d = w.document, root = d.documentElement, theme = root.getAttribute('data-theme'), dlg = d.getElementById('itemDialog'), classes = dlg.className;
  const host = d.createElement('div');
  host.innerHTML = '<div class="card"><div class="img"><img alt=""></div></div><div class="item-photo"><img alt=""></div><button class="pick"><img alt=""></button><span class="msg-thumb"><img alt=""></span>';
  d.body.append(host);
  const modes = () => [...host.querySelectorAll('img'), d.getElementById('itemPreview')].map((i) => w.getComputedStyle(i).mixBlendMode);
  try {
    dlg.className = '';
    root.setAttribute('data-theme', 'light');
    eq(modes(), Array(5).fill('multiply'));
    dlg.className = 'tooling';
    eq(w.getComputedStyle(d.getElementById('itemPreview')).mixBlendMode, 'normal');
    dlg.className = '';
    root.setAttribute('data-theme', 'dark');
    eq(modes(), Array(5).fill('multiply')); // dunkel: Teile stehen auch auf heller Fläche
  } finally { if (theme === null) root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme); dlg.className = classes; host.remove(); }
});
test('Fremde Teile sehen überall wie im Feed aus, Kauf-Knöpfe stehen unten fest', async () => {
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user, view = W('state.view');
  const its = ['a', 'b'].map((id, i) => ({ id, path: 'p' + id, name: 'Teil ' + id, category: i ? 'Hosen' : 'Oberteile', brand: 'Nike', size: 'M', vis: i ? 'sale' : 'public', price: i ? 90 : null }));
  const rpc = { public_profile: { username: 'mara', items: its, outfits: [{ id: 'o', path: 'po', name: 'Look' }], showcase: ['a'], followers: 0 } };
  const chain = () => new Proxy(function () {}, { get: (t, k) => (k === 'then' ? (res) => res({ data: null, error: null }) : chain()), apply: () => chain() });
  const sb = { rpc: async (n) => ({ data: rpc[n] || null, error: null }), from: () => chain(), storage: { from: () => ({ createSignedUrls: async (ps) => ({ data: ps.map((path) => ({ path, signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' })) }) }) } };
  const wait = () => new Promise((r) => setTimeout(r, 700)), q = (s) => [...d.querySelectorAll('#publicView ' + s)];
  try {
    C.client = () => sb; C.user = () => null;
    w.location.hash = '#/u/mara'; await wait();
    eq([q('.pub-showcase').length, q('.feed-card').length, q('.feed-owner').length, q('#pubFilter .chip').length > 4], [0, 2, 0, true]); // kein Showcase, auch wenn der Server noch einen liefert
    ok(!d.getElementById('publicView').textContent.includes('Öffentlich'), '„Öffentlich“ steht noch im fremden Profil');
    q('#pubFilter .chip').find((c) => c.textContent === 'Hosen').click();
    eq(q('.feed-card').length, 1);
    w.location.hash = '#/i/mara/b'; await wait();
    const kids = q('.item-info > *'), at = (s) => kids.findIndex((n) => n.matches(s));
    const order = ['.item-name', '.item-sub', '.item-price', '.seller', '.item-facts'].map(at);
    ok(order.every((n, i) => n >= 0 && (!i || n > order[i - 1])), kids.map((n) => n.className).join(' | '));
    eq([...q('.item-sub span')].map((n) => n.textContent), ['Nike', 'M']);
    ok(!q('.item-facts dt').some((n) => ['Marke', 'Größe', 'Zustand'].includes(n.textContent)), 'Marke/Größe stehen doppelt');
    const bar = d.getElementById('buyBar');
    eq([[...bar.querySelectorAll('.btn')].map((b) => b.classList.contains('save-btn') ? 'merken' : b.textContent), w.getComputedStyle(bar).position], [['merken', 'Kaufanfrage senden'], 'fixed']);
    eq(q('.pub-section .feed-name').map((n) => n.textContent), ['Nike']);
    eq(q('.pub-section .feed-card').length, 1);
    w.location.hash = ''; await wait();
    eq(w.getComputedStyle(bar).display, 'none');
  } finally { w.location.hash = ''; await wait(); C.client = client; C.user = user; W('showView')(view); }
});

test('Folgen-Knopf: Button ist rot und Counts werden aktualisiert', async () => {
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user;
  const profile = { username: 'mara', items: [], outfits: [], showcase: [], followers: 0 };
  let followed = false;
  const sb = {
    rpc: async (name) => {
      if (name === 'public_profile') return { data: profile, error: null };
      if (name === 'toggle_follow') { followed = !followed; return { data: followed, error: null }; }
      if (name === 'profile_people') return { data: { followers: followed ? ['ich'] : [], following: [] }, error: null };
      return { data: [], error: null };
    },
  };
  const expected = d.createElement('span');
  expected.style.backgroundColor = 'var(--red)';
  expected.style.color = '#fff';
  d.body.append(expected);
  const wait = () => new Promise((r) => setTimeout(r, 700));
  try {
    C.client = () => sb;
    C.user = () => ({ id: 'me', name: 'ich' });
    await W('Profile').loadPeople('following', d.createElement('div'));
    w.location.hash = '#/u/mara';
    ok(await until(() => d.querySelector('#publicView .follow-btn')), 'Folgen-Knopf fehlt');
    const btn = d.querySelector('#publicView .follow-btn');
    eq(btn.textContent, 'Folgen');
    eq([w.getComputedStyle(btn).backgroundColor, w.getComputedStyle(btn).color], [w.getComputedStyle(expected).backgroundColor, w.getComputedStyle(expected).color], 'Knopf ist nicht rot mit weißer Schrift');
    btn.click();
    ok(await until(() => btn.classList.contains('on')), 'Folgen-Status wurde nicht übernommen');
    eq(btn.textContent, 'Du folgst');
    ok(await until(() => d.querySelector('#publicView .me-social button').textContent === '1 Follower'), 'Follower-Zahl wurde nicht aktualisiert');
    eq(d.getElementById('meFollowing').textContent, '1 Folge ich');
  } finally {
    w.location.hash = '';
    await wait();
    expected.remove();
    C.client = client;
    C.user = user;
  }
});

test('Nachricht-Button öffnet den Direktchat mit dem Profil', async () => {
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user, view = W('state.view');
  const calls = [];
  const sb = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'public_profile') return { data: { username: 'mara', items: [], outfits: [], showcase: [], followers: 0 }, error: null };
      if (name === 'profile_people') return { data: { followers: [], following: [] }, error: null };
      if (name === 'open_direct_chat') return { data: 'direct-thread-id', error: null };
      if (name === 'thread_messages') return { data: [], error: null };
      if (name === 'thread_offer') return { data: null, error: null };
      return { data: [], error: null };
    },
  };
  const wait = () => new Promise((r) => setTimeout(r, 700));
  try {
    C.client = () => sb;
    C.user = () => ({ id: 'me', name: 'ich' });
    await W('Profile').loadPeople('following', d.createElement('div'));
    w.location.hash = '#/u/mara';
    ok(await until(() => d.querySelector('#publicView .message-btn')), 'Nachricht-Button fehlt');
    d.querySelector('#publicView .message-btn').click();
    ok(await until(() => !d.getElementById('threadPane').hidden), 'Direktchat wurde nicht geöffnet');
    ok(calls.some(([name, args]) => name === 'open_direct_chat' && args.p_username === 'mara'), 'Direktchat wurde nicht angefordert');
    ok(d.getElementById('threadWho').textContent.includes('mara'), 'Chatpartner fehlt im Chatkopf');
    eq(d.getElementById('threadItemBox').hidden, true);
    eq(w.getComputedStyle(d.getElementById('threadItemBox')).display, 'none', 'Leerer Teil-Kasten ist im Direktchat sichtbar');
    await wait(); // die Nachrichtenliste lädt im Hintergrund fertig
    eq(d.getElementById('inboxEmpty').classList.contains('show'), false, 'Hinweis „keine Nachrichten“ steht über dem Chat');
  } finally {
    w.location.hash = '';
    W('Profile').leaveThread();
    C.client = client;
    C.user = user;
    W('showView')(view);
    await wait();
  }
});

test('Nachricht öffnet immer denselben Direktchat, nie eine Kauf-Unterhaltung', async () => {
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user, view = W('state.view');
  const buy = { id: 'buy-thread', other: 'mara', kind: 'interest', mine: true, record_id: 'item-1', record_name: 'Jacke' };
  const opened = [];
  const sb = {
    rpc: async (name, args) => {
      if (name === 'my_threads') return { data: [buy], error: null };
      if (name === 'open_direct_chat') return { data: 'direct-thread-id', error: null };
      if (name === 'thread_messages') { opened.push(args.p_interest); return { data: [], error: null }; }
      if (name === 'thread_offer') return { data: null, error: null };
      return { data: [], error: null };
    },
  };
  try {
    C.client = () => sb;
    C.user = () => ({ id: 'me', name: 'ich' });
    for (const time of ['beim ersten Mal', 'später noch einmal']) {
      await W('Profile').openUserChat('mara');
      ok(await until(() => opened.includes('direct-thread-id')), 'Direktchat wurde ' + time + ' nicht geladen');
      ok(d.getElementById('threadWho').textContent.includes('mara'), 'Chatpartner fehlt ' + time);
      eq(d.getElementById('threadItemBox').hidden, true, 'Direktchat zeigt ' + time + ' ein Teil');
      eq(d.getElementById('threadItem').textContent, '');
      W('Profile').leaveThread();
    }
    eq([...new Set(opened)], ['direct-thread-id'], 'Es wurde eine andere Unterhaltung geöffnet');
  } finally {
    W('Profile').leaveThread();
    C.client = client;
    C.user = user;
    W('showView')(view);
  }
});

test('Bestellverlauf: Klick auf eine Bestellung öffnet den Chat zu diesem Teil, sonst den Chat mit der Person', async () => {
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user, view = W('state.view');
  const orders = [
    { id: 'o1', buyer: false, other: 'mara', brand: 'Supreme', name: 'Tee', amount: 90, state: 'done', at: new Date().toISOString() },
    { id: 'o2', buyer: false, other: 'tom', brand: 'Levi', name: 'Levi Hose', amount: 20, state: 'done', at: new Date().toISOString() },
  ];
  const threads = [
    { id: 'gekauft', other: 'mara', kind: 'interest', mine: true, record_id: 'a', record_name: 'Tee' },
    { id: 'anderes', other: 'mara', kind: 'interest', mine: false, record_id: 'b', record_name: 'Jacke' },
    { id: 'richtig', other: 'mara', kind: 'interest', mine: false, record_id: 'c', record_name: 'Tee' },
  ];
  const opened = [];
  const sb = {
    rpc: async (name, args) => {
      if (name === 'my_orders') return { data: orders, error: null };
      if (name === 'my_threads') return { data: threads, error: null };
      if (name === 'open_direct_chat') return { data: 'direkt-' + args.p_username, error: null };
      if (name === 'thread_messages') { opened.push(args.p_interest); return { data: [], error: null }; }
      return { data: null, error: null };
    },
    from: () => ({ select: () => ({}) }), channel: () => ({}), removeChannel() {}, storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) },
  };
  const click = async (n) => {
    d.getElementById('msgOrders').click();
    ok(await until(() => d.querySelectorAll('#ordersList .order').length === 2), 'Bestellungen fehlen');
    d.querySelectorAll('#ordersList .order')[n].click();
  };
  try {
    C.client = () => sb;
    C.user = () => ({ id: 'me', name: 'ich' });
    await click(0);
    eq([...d.querySelectorAll('#ordersList .order-text b')].map((b) => b.textContent), ['Supreme Tee', 'Levi Hose']); // Marke nie doppelt
    ok(await until(() => opened.includes('richtig')), 'Chat zum Teil nicht geöffnet: ' + opened);
    ok(d.getElementById('threadWho').textContent.includes('mara'), 'Chatpartner fehlt');
    W('Profile').leaveThread();
    await click(1);
    ok(await until(() => opened.includes('direkt-tom')), 'Chat mit der Person nicht geöffnet: ' + opened);
  } finally {
    W('Profile').leaveThread();
    if (d.getElementById('ordersDialog').open) w.HTMLDialogElement.prototype.close.call(d.getElementById('ordersDialog'));
    d.getElementById('ordersList').replaceChildren();
    d.querySelector('#msgTabs .msg-tab[data-tab="buy"]').click(); // die Liste wieder wie vorher
    C.client = client;
    C.user = user;
    W('showView')(view);
  }
});

test('Nachrichtenliste: Person links, heute/gestern, Teil rechts, JAWNZ ohne leeres Kästchen', async () => {
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user, view = W('state.view');
  const ago = (n) => new Date(Date.now() - n * 864e5).toISOString();
  const threads = [
    { id: 't1', kind: 'interest', mine: true, other: 'mara', record_id: 'x', record_name: 'Hoodie', record_brand: 'Nike', last_text: 'Hallo', last_at: ago(0) },
    { id: 't2', kind: 'team', other: 'jawnz', last_text: 'Willkommen', last_at: ago(1) },
  ];
  const chain = () => new Proxy(function () {}, { get: (t, k) => (k === 'then' ? (res) => res({ data: [], error: null }) : chain()), apply: () => chain() });
  const sb = { rpc: async (n) => ({ data: n === 'my_threads' ? threads : null, error: null }), from: () => chain(), channel: () => chain(), removeChannel() {}, storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) } };
  const guest = d.body.classList.contains('guest');
  try {
    C.client = () => sb; C.user = () => ({ id: 'me', name: 'ich' });
    d.body.classList.remove('guest');
    W('showView')('messages'); await new Promise((r) => setTimeout(r, 700));
    const rows = [...d.querySelectorAll('#inboxList .msg-row')];
    eq(rows.map((r) => [r.querySelector('.msg-title').textContent, r.querySelector('.msg-date').textContent]), [['mara', 'heute'], ['JAWNZ', 'gestern']]);
    eq(rows.map((r) => [r.firstElementChild.classList.contains('msg-face'), !!r.querySelector('.msg-thumb')]), [[true, true], [true, false]]);
    eq(rows[0].lastElementChild.className, 'msg-thumb');
  } finally { C.client = client; C.user = user; d.getElementById('inboxList').replaceChildren(); d.body.classList.toggle('guest', guest); W('showView')(view); }
});

test('iOS-App: das gewählte Erscheinungsbild geht an die App, damit Uhrzeit und Akku dazu passen', () => {
  const w = frame.contentWindow, root = w.document.documentElement, before = root.dataset.theme, kit = w.webkit, sent = [];
  try {
    Object.defineProperty(w, 'webkit', { configurable: true, writable: true, value: { messageHandlers: { jawnzPush: { postMessage: (m) => sent.push(m.cmd + ':' + m.mode) } } } });
    for (const mode of ['light', 'dark', 'system']) W('applyTheme')(mode);
    eq(sent, ['theme:light', 'theme:dark', 'theme:']);
  } finally { w.webkit = kit; W('applyTheme')(before || 'system'); }
});

test('Computer: die Reiter sehen aus wie am Handy (Text mit Strich darunter)', async () => {
  const w = frame.contentWindow, d = w.document, width = frame.style.width;
  try {
    frame.style.width = '1100px'; await new Promise((r) => setTimeout(r, 250));
    for (const q of ['#feedSwitch .chip', '#searchMode .chip', '#legalTabs .chip']) {
      const c = w.getComputedStyle(d.querySelector(q));
      eq([q, c.borderTopWidth, c.borderBottomWidth, c.borderTopLeftRadius, c.fontSize], [q, '0px', '2px', '0px', '17px']);
    }
  } finally { frame.style.width = width; await new Promise((r) => setTimeout(r, 250)); }
});

test('Computer: die Kategorien im Schrank verteilen sich gleichmäßig über die Breite', async () => {
  const w = frame.contentWindow, d = w.document, width = frame.style.width, view = W('state.view'), cls = d.body.className;
  try {
    frame.style.width = '1100px'; d.body.classList.remove('guest'); W('showView')('closet'); W('renderCloset')(); await new Promise((r) => setTimeout(r, 700));
    const box = d.getElementById('closetFilter'), chips = [...box.querySelectorAll(':scope > .chip')];
    ok(chips.length >= 4, 'Kategorien fehlen');
    const widths = chips.map((c) => c.offsetWidth), last = chips.at(-1);
    ok(Math.max(...widths) - Math.min(...widths) <= 1, 'ungleich breit: ' + widths.join(' '));
    ok(Math.abs(last.offsetLeft + last.offsetWidth - chips[0].offsetLeft - box.offsetWidth) <= 2, 'Breite nicht ausgefüllt');
  } finally { frame.style.width = width; W('showView')(view); d.body.className = cls; await new Promise((r) => setTimeout(r, 250)); }
});

test('Computer: Unterkategorien schließen sich an ihrem Platz neben der Hauptkategorie', async () => {
  const w = frame.contentWindow, d = w.document, width = frame.style.width, view = W('state.view'), cls = d.body.className, st = W('state'), filter = st.closetFilter;
  try {
    frame.style.width = '1100px'; d.body.classList.remove('guest'); st.closetFilter = 'Alle'; W('showView')('closet'); W('renderCloset')(); await new Promise((r) => setTimeout(r, 300));
    const box = d.getElementById('closetFilter'), chip = (t) => [...box.querySelectorAll(':scope > .chip')].find((c) => c.textContent === t);
    chip('Oberteile').click(); await new Promise((r) => setTimeout(r, 500));
    chip('Alle').click();
    const old = box.querySelector(':scope > .subchips.leave');
    ok(old, 'Block verschwindet ohne Übergang');
    eq(old.previousElementSibling.textContent, 'Oberteile');
  } finally { st.closetFilter = filter; frame.style.width = width; W('renderCloset')(); W('showView')(view); d.body.className = cls; await new Promise((r) => setTimeout(r, 500)); }
});

test('Handy: Fenster kommen von unten, Zurück ist ein Pfeil, Schließen ein ✕', () => {
  const w = frame.contentWindow, d = w.document;
  const css = (n) => w.getComputedStyle(n);
  eq([...d.querySelectorAll('dialog')].filter((n) => n.id !== 'uploadDialog' && !n.classList.contains('bsheet')).map((n) => n.id), []);
  for (const id of ['ordersDialog', 'peopleDialog', 'reviewsDialog', 'settingsDialog', 'colorsDialog', 'legalDialog', 'backupDialog', 'itemDialog', 'oldItemDialog']) {
    const n = d.getElementById(id);
    eq([id, n.querySelectorAll('.dlg-x').length, css(n.querySelector('.x-close')).display], [id, 1, 'none']);
  }
  for (const id of ['oldItemDialog', 'ordersDialog']) eq([id, css(d.querySelector('#' + id + ' .dlg-x')).display], [id, 'none']); // diese beiden haben am Handy bewusst kein ✕
  for (const id of ['threadBack', 'builderBack']) eq([id, css(d.getElementById(id)).fontSize], [id, '0px']);
  ok(d.getElementById('soClose').getAttribute('aria-label') === 'Schließen' && d.getElementById('builderBack').getAttribute('aria-label') === 'Zurück', 'Beschriftung fehlt');
});

test('Notizen stehen als eigener Abschnitt linksbündig, mit Zeilenumbrüchen', () => {
  const w = frame.contentWindow, d = w.document, host = d.createElement('div');
  host.append(W('noteBlock')('  Gekauft in Berlin\n\n\n\nNur kalt waschen  '));
  d.body.append(host);
  try {
    const p = host.querySelector('.item-note p');
    eq([host.querySelector('.item-note h3').textContent, p.textContent, p.hasAttribute('data-no-i18n')], ['Notizen', 'Gekauft in Berlin\n\nNur kalt waschen', true]);
    eq([w.getComputedStyle(p).whiteSpace, ['left', 'start'].includes(w.getComputedStyle(p).textAlign)], ['pre-line', true]);
  } finally { host.remove(); }
});

test('Schrank unter „Alle“: nach Kategorie wie in den Filtern, innerhalb gleich wie bisher', () => {
  const mixed = ['Schuhe', 'Taschen', 'Hosen', 'Shirts', 'Jacken', 'Unbekannt', 'Pullover', 'Hosen', 'Gürtel'].map((category, n) => ({ category, n }));
  const out = W('byCategory')(mixed);
  eq(out.map((i) => i.category), ['Jacken', 'Pullover', 'Shirts', 'Hosen', 'Hosen', 'Schuhe', 'Taschen', 'Gürtel', 'Unbekannt']);
  eq(out.filter((i) => i.category === 'Hosen').map((i) => i.n), [2, 7]);
  eq(mixed[0].category, 'Schuhe'); // die eigene Liste bleibt unverändert
  const order = W("['Alle', ...TOP].flatMap((f) => GROUPS[f] || (f === 'Alle' ? [] : [f]))");
  eq([...order], [...W('CATEGORIES')]);
});

test('Notiz-Texte stimmen: bei öffentlichen Teilen für andere sichtbar', () => {
  const d = frame.contentWindow.document, all = d.body.textContent;
  ok(!/Notizen[^.]*bleiben( immer)? privat/.test(all), 'Es steht noch da, Notizen blieben privat');
  for (const id of ['upNote', 'itemNote']) ok(/sehen andere deine Notizen/.test(d.getElementById(id).closest('label').textContent), id + ' ohne Hinweis');
  ok(/auch deine Notizen/.test(d.querySelector('[data-legal-page=datenschutz]').textContent), 'Datenschutz ohne Hinweis');
});

test('Texte passen zur Voreinstellung: neue Teile und Outfits starten auf „Öffentlich“', () => {
  const d = frame.contentWindow.document;
  eq([d.getElementById('upVis').value, W('outfitVisOf')({}), W('outfitVisOf')({ id: 'x' })], ['public', 'public', 'private']);
  ok(!/(zuerst|standardmäßig) privat|Privat ist der Standard/.test(d.body.textContent), 'Es steht noch da, alles sei zuerst privat');
  for (const sel of ['#welcomeDialog', '[data-legal-page=datenschutz]']) ok(/auf „Öffentlich“ voreingestellt/.test(d.querySelector(sel).textContent), sel + ' nennt die Voreinstellung nicht');
});

test('Teil bearbeiten: drei Reiter, nichts verschachtelt', () => {
  const w = frame.contentWindow, d = w.document, dlg = d.getElementById('itemDialog'), classes = dlg.className;
  const open = () => [...dlg.querySelectorAll('.it-panel')].filter((p) => !p.hidden).map((p) => p.dataset.panel);
  const tab = (n) => dlg.querySelector('.it-tab[data-tab=' + n + ']').click();
  try {
    eq([dlg.querySelectorAll('details').length, d.getElementById('itEditToggle')], [0, null]);
    for (const [n, field] of [['vis', 'itdprice'], ['photo', 'itRemove'], ['info', 'itdbrand']]) {
      tab(n);
      eq([open(), dlg.classList.contains('editing'), !!d.getElementById(field).closest('.it-panel:not([hidden])')], [[n], n === 'photo', true]);
    }
    for (const id of ['itemName', 'itemCategory', 'itdsize', 'itdcond', 'itdcolor', 'itemNote', 'itemDelete']) ok(d.getElementById(id).closest('[data-panel=info]'), id + ' fehlt bei den Angaben');
    for (const id of ['itdvis', 'itdprice']) ok(d.getElementById(id).closest('[data-panel=vis]'), id + ' fehlt bei der Sichtbarkeit');
    eq([...d.getElementById('itEditRow').querySelectorAll('.btn')].map((b) => b.textContent.trim()), ['Abbrechen', 'Speichern']);
  } finally { tab('info'); dlg.className = classes; }
});

test('Teil bearbeiten am Handy: Foto scrollt mit, steht nur beim Radieren und Drehen', () => {
  const w = frame.contentWindow, d = w.document, dlg = d.getElementById('itemDialog'), box = dlg.querySelector('.up-preview'), classes = dlg.className;
  const pos = (cls) => { dlg.className = cls; return w.getComputedStyle(box).position; };
  try {
    eq([pos('editing'), pos('editing tooling'), pos('editing turning')], ['relative', 'sticky', 'sticky']);
    dlg.className = 'editing turning';
    d.getElementById('itemName').dispatchEvent(new w.Event('pointerdown', { bubbles: true }));
    ok(!dlg.classList.contains('turning'), 'Foto bleibt nach dem Drehen stehen');
  } finally { dlg.className = classes; }
});

test('Eigenes Profil: Beschreibung ist im Profilkopf sichtbar', async () => {
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user;
  const sb = { rpc: async (name) => name === 'my_profile_text' ? { data: { bio: 'Vintage-Fan' }, error: null } : { data: null, error: null } };
  try {
    C.client = () => sb;
    C.user = () => ({ id: 'me', name: 'ich' });
    d.getElementById('meProfile').click();
    ok(await until(() => d.getElementById('meBio').textContent === 'Vintage-Fan'), 'Beschreibung fehlt im eigenen Profil');
    eq(d.getElementById('meBio').hidden, false);
  } finally {
    if (d.getElementById('profileDialog').open) d.getElementById('profileDialog').close();
    C.client = client;
    C.user = user;
  }
});

/* ---------- Fotos: platzsparend speichern, mehrere je Teil, Titelbild immer freigestellt ---------- */
group('Feed');
test('Feed: „Nur Kaufen“ zeigt nur Teile zum Verkauf, blättert dafür weiter und gilt nicht bei Outfits', async () => {
  const w = frame.contentWindow, d = w.document, P = W('Profile'), feed = W('feed');
  const real = { feed: P.feed, show: P.showFeed }, before = { ...feed };
  const page = (from, sale) => Array.from({ length: 30 }, (_, i) => ({ username: 'a', id: 'p' + (from + i), ts: 1000 - from - i, vis: sale.includes(i) ? 'sale' : 'public' }));
  const asked = [], shown = [];
  P.feed = async (kind, b) => { asked.push([kind, b]); return kind === 'outfits' ? [{ id: 'o', vis: 'public', ts: 1 }] : !b ? page(0, [3]) : [{ username: 'a', id: 'x', ts: 1, vis: 'sale' }, { username: 'a', id: 'y', ts: 0, vis: 'public' }]; };
  P.showFeed = async (list, grid) => { shown.push(list.map((r) => r.id)); for (const r of list) grid.append(d.createElement('div')); };
  const bar = d.getElementById('feedFilterBtn'), menu = d.getElementById('feedFilterDialog'), [all, buy] = menu.querySelectorAll('.ff-opt');
  const idle = () => until(() => !feed.loading);
  try {
    await idle();
    Object.assign(feed, { kind: 'items', stageChecked: true, ranked: false, saleOnly: false });
    bar.click(); ok(menu.open, 'Filterfenster fehlt');
    buy.click(); ok(await idle());
    ok(await until(() => !menu.open), 'Filterfenster bleibt offen');
    ok(bar.classList.contains('active'), 'Knopf zeigt den Filter nicht an');
    eq(shown.pop(), ['p3', 'x'], 'nur die Teile zum Verkauf, auch von der zweiten Seite');
    eq(asked.map((a) => a[1]), [null, 971]);
    eq([buy.getAttribute('aria-pressed'), all.getAttribute('aria-pressed')], ['true', 'false']);
    all.click(); ok(await idle());
    eq(shown.pop().length, 30, '„Alle“ zeigt wieder alles');
    buy.click(); ok(await idle());
    d.querySelector('#feedSwitch [data-kind="outfits"]').click(); ok(await idle());
    eq(d.getElementById('feedTools').hidden, true, 'bei Outfits weder Staff Picks noch Filter');
    eq(shown.pop(), ['o']);
    d.querySelector('#feedSwitch [data-kind="foryou"]').click(); ok(await idle());
    eq(d.getElementById('feedTools').hidden, false);
    const picks = d.getElementById('picksBtn');
    picks.click(); ok(await idle());
    eq([asked.at(-1)[0], picks.getAttribute('aria-pressed'), d.querySelector('#feedSwitch .chip.active').dataset.kind], ['picks', 'true', 'foryou'], 'Staff Picks gehören zu „Für dich“');
    ok(picks.getBoundingClientRect().right <= bar.getBoundingClientRect().left, 'Staff Picks links, Filter rechts');
    picks.click(); ok(await idle());
    eq(picks.getAttribute('aria-pressed'), 'false');
    // während des Ladens umgeschaltet: am Ende steht das zuletzt Gewählte da
    all.click(); buy.click(); all.click(); ok(await until(() => !feed.loading && shown.at(-1)?.length === 30), 'alter Stand blieb stehen');
  } finally {
    await idle();
    if (feed.saleOnly) { all.click(); await idle(); }
    P.feed = real.feed; P.showFeed = real.show;
    Object.assign(feed, before, { loading: false, loadedAt: 0 });
    d.getElementById('feedGrid').replaceChildren(); d.getElementById('feedMore').hidden = true; bar.hidden = false;
    d.querySelectorAll('#feedSwitch .chip').forEach((c) => c.classList.toggle('active', c.dataset.kind === 'foryou'));
  }
});
group('Fotos');
const noisy = () => png(240, 240, (c) => { const d = c.createImageData(240, 240); for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : (Math.random() * 60 + 90) | 0; c.putImageData(d, 0, 0); });
const cutPhoto = () => png(240, 240, (c) => { for (let y = 40; y < 200; y += 2) { c.fillStyle = 'rgb(' + y + ',40,90)'; c.fillRect(40, y, 160, 2); } });
const alphaAt = async (blob, x, y) => { const img = await createImageBitmap(blob); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(x, y, 1, 1).data[3]; };
test('Speichern als WebP: kleiner, Durchsichtiges bleibt durchsichtig', async () => {
  const w = frame.contentWindow, solid = await noisy(), cut = await cutPhoto();
  const a = await w.toStore(solid), b = await w.toStore(cut);
  eq(a.type, 'image/webp'); ok(a.size < solid.size, 'nicht kleiner');
  ok(b.size <= cut.size, 'Freisteller wurde größer');
  eq(await alphaAt(b, 2, 2), 0, 'Ecke nicht durchsichtig');
});
// So verhält sich Safari: Wer WebP verlangt, bekommt PNG
async function withoutOwnWebp(fn) {
  const w = frame.contentWindow, proto = w.HTMLCanvasElement.prototype, orig = proto.toBlob;
  proto.toBlob = function (cb, type, q) { return orig.call(this, cb, type === 'image/webp' ? 'image/png' : type, q); };
  try { await fn(w); } finally { proto.toBlob = orig; }
}
test('Ohne eigenes WebP (Safari): der mitgelieferte Encoder erzeugt WebP mit richtigen Farben und Durchsichtigkeit', () => withoutOwnWebp(async (w) => {
  const solid = await noisy(), a = await w.toStore(solid);
  eq(a.type, 'image/webp'); ok(a.size < solid.size, 'nicht kleiner');
  const b = await w.encodeSmall(await (async () => {
    const c = w.document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); g.fillStyle = 'rgb(200, 40, 90)'; g.fillRect(16, 16, 32, 32); return c;
  })());
  eq(b.type, 'image/webp');
  eq(await alphaAt(b, 2, 2), 0, 'Ecke nicht durchsichtig');
  const img = await createImageBitmap(b), c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const [r, gr, bl, al] = g.getImageData(32, 32, 1, 1).data;
  ok(Math.abs(r - 200) < 12 && Math.abs(gr - 40) < 12 && Math.abs(bl - 90) < 12 && al === 255, 'Farbe falsch: ' + [r, gr, bl, al]);
}));
test('Lädt der Encoder nicht: Fotos als JPEG, Freisteller bleiben PNG mit Durchsichtigkeit', () => withoutOwnWebp(async (w) => {
  const load = w.loadWebpEncoder;
  w.loadWebpEncoder = async () => { throw new Error('offline'); };
  try {
    eq((await w.toStore(await noisy())).type, 'image/jpeg');
    const b = await w.toStore(await cutPhoto());
    eq(b.type, 'image/png'); eq(await alphaAt(b, 2, 2), 0);
  } finally { w.loadWebpEncoder = load; }
}));
test('Beim Bearbeiten wird verlustfrei gearbeitet, umgewandelt erst am Ende', async () => {
  const w = frame.contentWindow, small = await w.shrink(await noisy());
  eq(small.type, 'image/png');
  eq((await w.rotateBlob(small, 90)).type, 'image/png');
});

test('Vorschaubilder: auch bei leerem Schrank endet die Warteschlange', async () => {
  const w = frame.contentWindow;
  w.__saved = W('items').splice(0);
  try {
    W('tbQueue').push('weg-1', 'weg-2');
    const run = w.tbWork();
    eq(W('tbQueue').length, 0);
    await run;
  } finally { W('items').push(...w.__saved); delete w.__saved; }
});

// Eigene Test-Datenbank; Freistellen und Art-Erkennung sind ersetzt
async function withPhotoApp(fn) {
  const w = frame.contentWindow, d = w.document, before = W('db');
  w.eval("openDb('jawnz-test-fotos').then((x) => { db = x; window.__testDb = true; })");
  ok(await until(() => w.__testDb), 'Test-Datenbank ging nicht auf');
  const cutFn = w.removeBackground, classify = w.classifyBlob, had = W('items').length;
  const fake = { calls: [], fail: false };
  const cut = await cutPhoto();
  w.removeBackground = async (blob) => { fake.calls.push(blob); if (fake.fail) throw new Error('Hintergrund nicht erkannt'); return new w.Blob([cut], { type: 'image/png' }); };
  w.classifyBlob = async () => ['Shirts', 1];
  const files = async (n) => Promise.all(Array.from({ length: n }, async (_, i) => new w.File([await noisy()], 'foto' + (i + 1) + '.png', { type: 'image/png' })));
  try { await fn({ w, d, fake, files, $: (id) => d.getElementById(id) }); }
  finally {
    w.endUpload();
    if (d.getElementById('itemDialog').open) d.getElementById('itemDialog').close();
    w.removeBackground = cutFn; w.classifyBlob = classify;
    W('items').splice(had);
    W('db').close(); delete w.__testDb; w.__before = before; w.eval('db = window.__before; delete window.__before');
    w.indexedDB.deleteDatabase('jawnz-test-fotos');
  }
}
test('Hinzufügen: mehrere Fotos werden ein Teil, ohne freigestelltes Titelbild geht nichts', () => withPhotoApp(async ({ w, fake, files, $ }) => {
  const count = () => W('items').length, start = count();
  const tiles = () => $('upPhotos').querySelectorAll('.photo-tile').length;
  fake.fail = true;
  await w.addFiles(await files(3));
  ok(await until(() => $('upRemove').textContent === 'Erneut versuchen'), 'Freistellen startet nicht von selbst: ' + $('upRemove').textContent);
  eq([tiles(), $('upRemove').hidden, $('upAdd').disabled], [3, false, true]);
  ['upBrand', 'upSize'].forEach((id) => { $(id).value = 'M'; }); $('upCond').value = 'Gut';
  $('upAdd').click();
  await new Promise((r) => setTimeout(r, 300));
  eq(count(), start, 'ohne Freistellen gespeichert');
  fake.fail = false;
  $('upRemove').click();
  ok(await until(() => !$('upAdd').disabled), 'nach dem Freistellen nicht freigegeben');
  eq([$('upRemove').hidden, $('upBatch'), $('upAll')], [true, null, null]);
  $('upAdd').click();
  ok(await until(() => count() === start + 1), 'Teil nicht gespeichert');
  const rec = W('items')[start];
  eq([rec.blob.type, rec.source.type, rec.extras.map((b) => b.type)], ['image/webp', 'image/webp', ['image/webp', 'image/webp']]);
  eq(await alphaAt(rec.blob, 0, 0), 255, 'Titelbild nicht zugeschnitten');
  eq($('uploadDialog').open, false);
}));
test('Hinzufügen: anderes Foto zum Titelbild machen stellt auch dieses frei, höchstens 8 Fotos', () => withPhotoApp(async ({ w, fake, files, $ }) => {
  await w.addFiles(await files(10));
  ok(await until(() => !$('upAdd').disabled), 'nicht fertig');
  eq([$('upPhotos').querySelectorAll('.photo-tile').length, $('upPhotos').querySelectorAll('.photo-add').length], [8, 0]);
  const second = W('upCur').extras[0], first = W('upCur').src;
  $('upPhotos').querySelectorAll('.photo-pick')[1].click();
  ok(await until(() => fake.calls.length === 2 && !$('upAdd').disabled), 'neues Titelbild nicht freigestellt');
  eq([fake.calls[1] === second, W('upCur').extras[0] === first], [true, true]);
  $('upPhotos').querySelector('.photo-x').click();
  eq([$('upPhotos').querySelectorAll('.photo-tile').length, $('upPhotos').querySelectorAll('.photo-add').length], [7, 1]);
}));
test('Bearbeiten: neues Titelbild wird freigestellt, sonst kein Speichern; weitere Fotos dazunehmen', () => withPhotoApp(async ({ w, fake, files, $ }) => {
  const rec = { id: 'foto-edit', name: 'Jacke', category: 'Jacken', blob: new w.Blob([await cutPhoto()], { type: 'image/png' }), created: 1, brand: 'Nike', size: 'M', cond: 'Gut' };
  W('items').push(rec);
  await W('rawPut')('items', rec);
  const pick = async (input, n) => { const dt = new w.DataTransfer(); (await files(n)).forEach((f) => dt.items.add(f)); $(input).files = dt.files; $(input).dispatchEvent(new w.Event('change')); };
  w.openItemDialog(rec);
  $('itEditStart').click();
  fake.fail = true;
  await pick('itReplaceFile', 1);
  ok(await until(() => $('itRemove').textContent === 'Erneut versuchen'), 'Ersatzfoto wird nicht von selbst freigestellt');
  eq($('itemSave').disabled, true);
  fake.fail = false;
  $('itRemove').click();
  ok(await until(() => !$('itemSave').disabled), 'Speichern bleibt gesperrt');
  await pick('itMoreFile', 2);
  ok(await until(() => $('itPhotos').querySelectorAll('.photo-tile').length === 3 && !$('itemSave').disabled), 'weitere Fotos fehlen');
  $('itemSave').click();
  ok(await until(() => rec.extras && rec.extras.length === 2 && !$('itemDialog').open), 'nicht gespeichert');
  w.openItemDialog(rec);
  eq([$('itViewPhotos').hidden, $('itViewPhotos').querySelectorAll('img').length], [false, 3]);
  $('itViewPhotos').querySelectorAll('.photo-pick')[2].click();
  eq($('itemPreview').classList.contains('plain'), true);
}));
test('Eigenes Teil: am Handy eine Seite wie bei anderen mit „Bearbeiten“ unten, am Computer das Fenster', async () => {
  const w = frame.contentWindow, d = w.document, width = frame.style.width, P = W('Profile'), list = W('items');
  const blob = await png(40, 40, (x) => { x.fillStyle = '#333'; x.fillRect(8, 8, 24, 24); });
  const rec = { id: 'eigenes1', name: 'Jacke', category: 'Jacken', brand: 'Yeezy', size: 'XL', cond: 'Gut', price: 350, vis: 'sale', blob };
  const wait = () => new Promise((r) => setTimeout(r, 400));
  const dlg = d.getElementById('itemDialog');
  const shut = () => { if (dlg.open) w.HTMLDialogElement.prototype.close.call(dlg); }; // ohne Ausfahr-Bewegung, die läuft im unsichtbaren Rahmen nicht sicher zu Ende
  list.push(rec);
  try {
    frame.style.width = '390px'; await wait();
    shut(); // Rest eines früheren Tests
    P.showOwnItem(rec); await wait();
    eq([w.location.hash, d.getElementById('itemDialog').open, d.body.classList.contains('viewing-own')], ['#/t/eigenes1', false, true]);
    ok(d.body.classList.contains('viewing-item'), 'Teil-Seite ohne viewing-item'); // Klasse, mit der das Logo am Handy verschwindet
    const view = d.getElementById('publicView'), bar = d.getElementById('buyBar');
    eq([view.querySelector('.item-name').textContent, [...view.querySelectorAll('.item-sub span')].map((n) => n.textContent), !!view.querySelector('.pub-back')], ['Jacke', ['Yeezy', 'XL', 'Gut'], true]);
    eq([[...bar.querySelectorAll('.btn')].map((b) => b.textContent), w.getComputedStyle(bar).position], [['Bearbeiten'], 'fixed']);
    rec.name = 'Neue Jacke'; P.refreshOwnItem();
    eq(view.querySelector('.item-name').textContent, 'Neue Jacke');
    bar.querySelector('.btn').click(); await wait();
    eq([d.getElementById('itemDialog').open, d.getElementById('itemDialog').classList.contains('viewing')], [true, false]);
    shut(); await wait();
    w.history.back(); await wait();
    eq([view.hidden, d.body.classList.contains('viewing-own'), d.body.classList.contains('viewing-item')], [true, false, false]);
    frame.style.width = '1000px'; await wait();
    P.showOwnItem(rec); await wait();
    eq([w.location.hash, d.getElementById('itemDialog').open], ['', true]);
  } finally {
    shut();
    if (w.location.hash) { w.history.replaceState(null, '', w.location.pathname + w.location.search); w.dispatchEvent(new w.HashChangeEvent('hashchange')); }
    frame.style.width = width; list.splice(list.indexOf(rec), 1); await wait();
  }
});
test('Anzeige-Fenster zum Chat am Handy: Foto füllt die Kachel, kein ✕, Überschrift direkt unter dem Griff', async () => {
  const w = frame.contentWindow, d = w.document, width = frame.style.width, dlg = d.getElementById('oldItemDialog'), box = d.getElementById('oldItemBody');
  const wait = () => new Promise((r) => setTimeout(r, 500));
  try {
    frame.style.width = '390px'; await wait();
    const ph = d.createElement('div'), img = d.createElement('img');
    ph.className = 'item-photo'; ph.append(img); box.replaceChildren(ph);
    dlg.showModal(); await wait();
    eq(Math.round(img.offsetHeight), Math.round(ph.clientHeight));
    eq(w.getComputedStyle(dlg.querySelector('.dlg-x')).display, 'none');
    const gap = d.getElementById('oldItemTitle').getBoundingClientRect().top - dlg.getBoundingClientRect().top;
    ok(gap < 50, 'Überschrift steht zu tief: ' + Math.round(gap));
  } finally { if (dlg.open) w.HTMLDialogElement.prototype.close.call(dlg); box.replaceChildren(); frame.style.width = width; await wait(); }
});
test('Abgleich: weitere Fotos hochladen, entfernen, auf neuem Gerät holen, mit dem Teil löschen', () => withPhotoApp(async ({ w }) => {
  const code = await text('cloud.js');
  w.eval(code.replace('const Cloud = (() => {', 'window.__sync = (() => {').replace('return { boot,', 'return { use: (c, u) => { sb = c; user = u; }, flush, pull, boot,'));
  const C = w.__sync, store = new Map(), rows = new Map();
  const sb = {
    storage: { from: () => ({
      upload: async (p, b) => { store.set(p, b); return { error: null }; },
      download: async (p) => (store.has(p) ? { data: store.get(p), error: null } : { data: null, error: {} }),
      remove: async (ps) => { ps.forEach((p) => store.delete(p)); return { error: null }; },
    }) },
    rpc: async (n, a) => {
      if (n === 'sync_push') rows.set(a.p_id, JSON.parse(JSON.stringify(a.p_data)));
      return { data: n === 'sync_pull' ? [...rows].map(([id, data]) => ({ kind: 'items', id, data })) : null, error: null };
    },
  };
  const blob = (n) => new w.Blob(['x'.repeat(n)], { type: 'image/webp' });
  const names = () => [...store.keys()].filter((k) => !k.endsWith('-t')).sort();
  const get = () => W('tx')('items', 'readonly', (o) => o.get('f1'));
  const send = async (op) => { C.queue('items', 'f1', op); await C.flush(); };
  try {
    C.use(sb, { id: 'u1', name: 'test' });
    await W('rawPut')('items', { id: 'f1', blob: blob(10), extras: [blob(20), blob(30)], created: 1, updated: 1 });
    await send('put');
    eq(names(), ['u1/items-f1', 'u1/items-f1-p1', 'u1/items-f1-p2']);
    eq([rows.get('f1').photos, 'extras' in rows.get('f1')], [['20', '30'], false]);
    const rec = await get();
    rec.extras = [rec.extras[1]]; rec.updated = 2;
    await W('rawPut')('items', rec);
    await send('put');
    eq([names(), store.get('u1/items-f1-p1').size, rows.get('f1').photos], [['u1/items-f1', 'u1/items-f1-p1'], 30, ['30']]);
    await W('rawDel')('items', 'f1');
    await C.pull();
    const back = await get();
    eq([back.extras.map((b) => b.size), 'photos' in back], [[30], false]);
    await W('rawDel')('items', 'f1');
    await send('del');
    eq(names(), []);
  } finally {
    C.use(null, null);
    w.localStorage.removeItem('jawnz-pending-u1');
    delete w.__sync;
  }
}));
test('Teil-Seite: mehrere Fotos zum Wischen mit einem Punkt je Foto', () => {
  const w = frame.contentWindow, d = w.document, host = d.createElement('div'), first = d.createElement('div');
  first.className = 'item-photo'; host.append(first); d.body.append(host);
  try {
    const gif = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
    w.photoGallery(first, [gif, gif], 'Jacke');
    eq([host.querySelectorAll('.gal-track > .item-photo').length, host.querySelectorAll('.gal-dot').length, host.querySelectorAll('.gal-dot.on').length], [3, 3, 1]);
    eq(host.querySelector('.gal-track > .item-photo') === first, true);
  } finally { host.remove(); }
});

group('Kommentare');
// Gespielter Server: merkt sich die Aufrufe und verwaltet die Kommentare wie Migration 0065
function commentServer(list, opts = {}) {
  const calls = [], state = { list: list.map((c, i) => ({ id: 'c' + i, at: new Date(Date.now() - (list.length - i) * 60000).toISOString(), mine: false, can_delete: false, ...c })), open: opts.open !== false };
  const answer = () => ({ data: { open: state.open, total: state.list.length, list: state.list.slice() }, error: null });
  const sb = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (opts.fail && name === 'item_comments') return { data: null, error: { message: 'function does not exist' } };
      if (name === 'item_comments') return answer();
      if (name === 'add_item_comment') { state.list.push({ id: 'neu' + calls.length, user: 'ich', body: args.p_body, at: new Date().toISOString(), mine: true, can_delete: true }); return answer(); }
      if (name === 'delete_item_comment') { state.list = state.list.filter((c) => c.id !== args.p_comment); return { data: { ok: true }, error: null }; }
      if (name === 'public_profile') return { data: { username: 'mara', items: [{ id: 'a', path: 'pa', name: 'Jacke', brand: 'Gucci', vis: 'public' }], outfits: [], showcase: [], followers: 0 }, error: null };
      return { data: null, error: null };
    },
    storage: { from: () => ({ createSignedUrls: async (paths) => ({ data: paths.map((p) => ({ path: p, signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' })), error: null }), list: async () => ({ data: [], error: null }) }) },
  };
  return { sb, calls, state };
}
async function withComments(server, user, fn) {
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, current = C.user;
  const host = d.createElement('div'); d.body.append(host);
  try {
    C.client = () => server.sb;
    C.user = () => user;
    const box = W('commentsBox')('mara', 'a');
    host.append(box);
    await fn(box, d, w);
  } finally { host.remove(); C.client = client; C.user = current; }
}
const ich = { id: 'me', name: 'ich' };
const actions = (li) => [...li.querySelectorAll('.com-action')].map((b) => b.textContent);
// Öffnet das Drei-Punkte-Fenster eines Kommentars und gibt die sichtbaren Knöpfe zurück
function menu(d, li) {
  li.querySelector('.com-more').click();
  const dlg = d.getElementById('commentMenu');
  ok(dlg.open, 'Fenster mit den Aktionen fehlt');
  return [...dlg.querySelectorAll('.btn')].filter((b) => !b.hidden).map((b) => b.textContent);
}
const closed = async (d, id) => ok(await until(() => !d.getElementById(id).open), id + ' bleibt offen');
test('Zeit unter einem Kommentar: gerade eben, Minuten, Stunden, Datum', () => {
  const t = W('commentTime'), now = new Date(2026, 11, 1, 12, 0).getTime();
  eq([t(now - 20000, now), t(now - 5 * 60000, now), t(now - 3 * 3600000, now), t(new Date(2026, 10, 2, 9, 0).getTime(), now)], ['gerade eben', '5 Min.', '3 Std.', '02.11.']);
});
test('Kommentare: die neuesten drei, „Alle ansehen“, drei Punkte mit passenden Aktionen, Text nie als HTML', async () => {
  const server = commentServer([
    { user: 'a', body: 'eins' }, { user: 'b', body: 'zwei' }, { user: 'c', body: '<img src=x onerror="window.__xss=1">' },
    { user: 'ich', body: 'meins', mine: true, can_delete: true }, { user: 'd', body: 'fünf', can_delete: true },
  ]);
  await withComments(server, ich, async (box, d, w) => {
    ok(await until(() => !box.hidden), 'Bereich bleibt verborgen');
    eq(box.querySelectorAll('.com').length, 3);
    eq(box.querySelector('h3').textContent, 'Kommentare · 5');
    eq(box.querySelector('.com-all').textContent, 'Alle 5 Kommentare ansehen');
    box.querySelector('.com-all').click();
    const rows = [...box.querySelectorAll('.com')];
    eq([rows.length, box.querySelector('.com-all').hidden], [5, true]);
    eq(rows.map((li) => li.querySelector('.com-user').textContent), ['a', 'b', 'c', 'ich', 'd']);
    eq(rows[2].querySelector('.com-text span').textContent, '<img src=x onerror="window.__xss=1">');
    eq([rows[2].querySelectorAll('.com-text img').length, w.__xss], [0, undefined]);
    eq([actions(rows[0]), actions(rows[3])], [['Antworten'], []]);
    eq(box.querySelectorAll('.com-more').length, 5);
    for (const [i, want] of [[0, ['Teilen', 'Melden', 'Abbrechen']], [3, ['Teilen', 'Löschen', 'Abbrechen']], [4, ['Teilen', 'Melden', 'Löschen', 'Abbrechen']]]) {
      eq(menu(d, rows[i]), want, 'Kommentar ' + i);
      d.getElementById('cmCancel').click();
      await closed(d, 'commentMenu');
    }
  });
});
test('Kommentar schreiben: leer geht nicht, Enter sendet, Antworten setzt den Namen davor', async () => {
  const server = commentServer([{ user: 'mara', body: 'Hallo' }]);
  await withComments(server, ich, async (box, d, w) => {
    ok(await until(() => !box.hidden), 'Bereich bleibt verborgen');
    const input = box.querySelector('.com-form input'), send = box.querySelector('.com-send');
    const type = (v) => { input.value = v; input.dispatchEvent(new w.Event('input')); };
    eq(send.disabled, true);
    type('   ');
    eq(send.disabled, true);
    input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    ok(!server.calls.some(([n]) => n === 'add_item_comment'), 'leerer Kommentar wurde gesendet');
    box.querySelector('.com-action').click();
    eq([input.value, send.disabled], ['@mara ', false]);
    type('@mara  sehr schön ');
    input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    ok(await until(() => box.querySelectorAll('.com').length === 2), 'neuer Kommentar fehlt');
    eq(server.calls.find(([n]) => n === 'add_item_comment')[1], { p_username: 'mara', p_id: 'a', p_body: '@mara  sehr schön' });
    eq([input.value, send.disabled, box.querySelector('.com-empty').hidden], ['', true, true]);
  });
});
test('Handy: die drei Punkte stehen rechts am Rand, auf Höhe des Profilbilds', async () => {
  const server = commentServer([{ user: 'mara', body: 'schön', can_delete: true }]);
  await withComments(server, ich, async (box) => {
    ok(await until(() => box.querySelector('.com-more')), 'drei Punkte fehlen');
    const more = box.querySelector('.com-more');
    const a = more.getBoundingClientRect(), r = box.querySelector('.com').getBoundingClientRect();
    ok(a.right > r.right - 12, 'drei Punkte stehen nicht rechts: ' + Math.round(a.right) + ' von ' + Math.round(r.right));
    const f = box.querySelector('.com-face').getBoundingClientRect();
    ok(Math.abs((a.top + a.bottom) / 2 - (f.top + f.bottom) / 2) <= 2, 'drei Punkte nicht auf Höhe des Profilbilds: ' + [a.top, a.bottom, f.top, f.bottom].map(Math.round));
  });
});
test('Kommentar löschen fragt vorher nach', async () => {
  const server = commentServer([{ user: 'ich', body: 'weg damit', mine: true, can_delete: true }]);
  await withComments(server, ich, async (box, d) => {
    ok(await until(() => box.querySelector('.com-more')), 'drei Punkte fehlen');
    const remove = async () => { menu(d, box.querySelector('.com')); d.getElementById('cmDelete').click(); await closed(d, 'commentMenu'); };
    await remove();
    ok(d.getElementById('confirmDialog').open, 'keine Rückfrage');
    d.getElementById('confirmNo').click();
    ok(!server.calls.some(([n]) => n === 'delete_item_comment'), 'trotz Nein gelöscht');
    await new Promise((r) => setTimeout(r, 50)); // das Schließen der Rückfrage meldet sich erst danach
    await remove();
    d.getElementById('confirmYes').click();
    ok(await until(() => box.querySelectorAll('.com').length === 0), 'Kommentar noch da');
    eq(box.querySelector('.com-empty').hidden, false);
  });
});
test('Kommentar melden: geht an report_comment und verschwindet für mich', async () => {
  const server = commentServer([{ user: 'mara', body: 'blöd' }]);
  await withComments(server, ich, async (box, d) => {
    ok(await until(() => box.querySelector('.com-more')), 'drei Punkte fehlen');
    menu(d, box.querySelector('.com'));
    d.getElementById('cmReport').click();
    ok(d.getElementById('reportDialog').open, 'Meldefenster fehlt');
    d.getElementById('repReason').value = 'belaestigung';
    d.getElementById('repSend').click();
    ok(await until(() => box.querySelectorAll('.com').length === 0), 'gemeldeter Kommentar noch sichtbar');
    eq(server.calls.find(([n]) => n === 'report_comment')[1], { p_comment: 'c0', p_reason: 'belaestigung', p_note: null });
    ok(!server.calls.some(([n]) => n === 'report_user'), 'als Person gemeldet');
  });
});
test('Kommentar teilen: Link führt genau zu diesem Kommentar, ohne Teilen-Fenster wird kopiert', async () => {
  const server = commentServer([{ user: 'mara', body: 'Hallo' }]);
  await withComments(server, ich, async (box, d, w) => {
    ok(await until(() => box.querySelector('.com-more')), 'drei Punkte fehlen');
    const shared = [], copied = [];
    const share = async () => { menu(d, box.querySelector('.com')); d.getElementById('cmShare').click(); await closed(d, 'commentMenu'); };
    Object.defineProperty(w.navigator, 'share', { configurable: true, value: async (x) => { shared.push(x); } });
    Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: { writeText: async (x) => { copied.push(x); } } });
    try {
      await share();
      const url = w.location.origin + w.location.pathname + '#/i/mara/a/k/c0';
      eq([shared, copied], [[{ url }], []]);
      Object.defineProperty(w.navigator, 'share', { configurable: true, value: undefined });
      await share();
      ok(await until(() => copied.length === 1), 'nicht kopiert');
      eq([copied[0], d.getElementById('toast').textContent], [url, 'Link kopiert']);
    } finally { delete w.navigator.share; delete w.navigator.clipboard; }
  });
});
test('Geteilte Links zeigen in der iPhone-App auf jawnz.de', () => {
  const base = W('shareBase');
  eq([base({ protocol: 'capacitor:', origin: 'capacitor://localhost', pathname: '/' }, true), base({ protocol: 'https:', origin: 'https://localhost', pathname: '/' }, true),
    base({ protocol: 'https:', origin: 'https://jawnz.de', pathname: '/' }, false)], ['https://jawnz.de/', 'https://jawnz.de/', 'https://jawnz.de/']);
});
test('Privates Teil: Kommentar lässt sich löschen, aber nicht teilen', async () => {
  const server = commentServer([{ user: 'mara', body: 'alt', can_delete: true }], { open: false });
  await withComments(server, ich, async (box, d) => {
    ok(await until(() => box.querySelector('.com-more')), 'drei Punkte fehlen');
    eq(menu(d, box.querySelector('.com')), ['Melden', 'Löschen', 'Abbrechen']);
    d.getElementById('cmCancel').click();
    await closed(d, 'commentMenu');
  });
});
test('Link auf einen Kommentar: alle aufgeklappt, der gemeinte hervorgehoben', async () => {
  const server = commentServer([1, 2, 3, 4, 5].map((n) => ({ user: 'u' + n + 'x', body: 'Nummer ' + n })));
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user;
  try {
    C.client = () => server.sb;
    C.user = () => ich;
    w.location.hash = '#/i/mara/a/k/c1';
    ok(await until(() => d.querySelector('#publicView .com-focus')), 'Kommentar nicht hervorgehoben');
    eq([d.querySelectorAll('#publicView .com').length, d.querySelector('#publicView .com-focus .com-text span').textContent], [5, 'Nummer 2']);
    w.location.hash = '#/i/mara/a/k/gibt-es-nicht';
    ok(await until(() => d.getElementById('toast').textContent === 'Diesen Kommentar gibt es nicht mehr.'), 'kein Hinweis');
    eq(d.querySelectorAll('#publicView .com-focus').length, 0);
  } finally {
    w.location.hash = '';
    C.client = client; C.user = user;
    await new Promise((r) => setTimeout(r, 400));
  }
});
test('Ohne Anmeldung lesen, aber nicht schreiben', async () => {
  const server = commentServer([{ user: 'mara', body: 'Hallo' }]);
  await withComments(server, null, async (box, d) => {
    ok(await until(() => !box.hidden), 'Bereich bleibt verborgen');
    eq([box.querySelector('.com-form').hidden, box.querySelector('.com-login').hidden], [true, false]);
    eq(menu(d, box.querySelector('.com')), ['Teilen', 'Abbrechen']);
    d.getElementById('cmCancel').click();
    await closed(d, 'commentMenu');
  });
});
test('Kommentare bleiben weg: privates Teil ohne Kommentare oder Migration fehlt', async () => {
  for (const server of [commentServer([], { open: false }), commentServer([{ user: 'a', body: 'x' }], { fail: true })]) {
    await withComments(server, ich, async (box, d, w) => {
      ok(await until(() => server.calls.some(([n]) => n === 'item_comments')), 'nicht geladen');
      await new Promise((r) => setTimeout(r, 50));
      eq([box.hidden, w.getComputedStyle(box).display], [true, 'none']);
    });
  }
});
test('Teil-Seite zeigt die Kommentare unter dem Teil', async () => {
  const server = commentServer([{ user: 'mara', body: 'Meins' }]);
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user;
  try {
    C.client = () => server.sb;
    C.user = () => ich;
    w.location.hash = '#/i/mara/a';
    // erst warten, bis diese Seite lädt (sonst zählt noch die vorige)
    ok(await until(() => server.calls.some(([n]) => n === 'item_comments') && d.querySelector('#publicView .item-info .comments:not([hidden]) .com')), 'Kommentare fehlen auf der Teil-Seite');
    eq(server.calls.find(([n]) => n === 'item_comments')[1], { p_username: 'mara', p_id: 'a' });
  } finally {
    w.location.hash = '';
    C.client = client; C.user = user;
    await new Promise((r) => setTimeout(r, 400));
  }
});
test('Eigenes Teil: Kommentare stehen auch in meiner Ansicht', async () => {
  const server = commentServer([{ user: 'mara', body: 'Schön', can_delete: true }]);
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user;
  try {
    C.client = () => server.sb;
    C.user = () => ich;
    W('buildItemView')({ id: 'a', name: 'Jacke', category: 'Jacken' });
    ok(await until(() => d.querySelector('#itView .comments .com')), 'Kommentare fehlen');
    eq(server.calls.find(([n]) => n === 'item_comments')[1], { p_username: 'ich', p_id: 'a' });
  } finally { d.getElementById('itView').replaceChildren(); C.client = client; C.user = user; }
});
test('Eigene Teil-Seite am Handy: Kommentare stehen ganz unten', async () => {
  const server = commentServer([{ user: 'mara', body: 'Stark', can_delete: true }]);
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user, list = W('items'), width = frame.style.width;
  const blob = await png(40, 40, (x) => { x.fillStyle = '#333'; x.fillRect(8, 8, 24, 24); });
  const rec = { id: 'eigenes2', name: 'Jacke', category: 'Jacken', vis: 'public', blob };
  list.push(rec);
  try {
    frame.style.width = '390px'; await new Promise((r) => setTimeout(r, 400));
    C.client = () => server.sb;
    C.user = () => ich;
    W('Profile').showOwnItem(rec);
    // auf den eigenen Aufruf warten, sonst zählt noch die vorige Seite
    ok(await until(() => server.calls.some(([n]) => n === 'item_comments') && d.querySelector('#publicView .item-info > .comments:last-child .com')), 'Kommentare fehlen auf der eigenen Seite');
    eq(server.calls.find(([n]) => n === 'item_comments')[1], { p_username: 'ich', p_id: 'eigenes2' });
  } finally {
    if (w.location.hash) { w.history.replaceState(null, '', w.location.pathname + w.location.search); w.dispatchEvent(new w.HashChangeEvent('hashchange')); }
    C.client = client; C.user = user; frame.style.width = width; list.splice(list.indexOf(rec), 1);
    await new Promise((r) => setTimeout(r, 400));
  }
});
test('iPhone-App: Tastaturwechsel lässt die Seite beim Kommentarfeld, im Chat geht sie nach oben', () => {
  const w = frame.contentWindow, d = w.document, scrollTo = w.scrollTo, calls = [];
  const plain = d.createElement('input'), form = d.createElement('div'), chat = d.createElement('input');
  form.className = 'thread-form'; form.append(chat); d.body.append(plain, form);
  try {
    w.scrollTo = (...a) => calls.push(a);
    plain.focus(); w.JawnzKB(300);
    eq(calls.length, 0);
    chat.focus(); w.JawnzKB(300);
    eq(calls, [[0, 0]]);
  } finally { chat.blur(); w.JawnzKB(0); w.scrollTo = scrollTo; plain.remove(); form.remove(); }
});
test('Teil aus dem Chat geöffnet: Menüleiste bleibt da, die Kaufleiste sitzt fest darauf', async () => {
  const w = frame.contentWindow, d = w.document, b = d.body, width = frame.style.width, view = w.eval('state.view');
  const wait = () => new Promise((r) => setTimeout(r, 400));
  const shown = () => w.getComputedStyle(d.querySelector('nav.tabs')).display !== 'none';
  try {
    frame.style.width = '390px'; await wait();
    b.classList.add('in-thread');
    eq(shown(), false);
    b.classList.add('viewing-profile');
    eq(shown(), true);
    b.classList.remove('viewing-profile');
    W('showView')('feed'); // die Tests laufen ohne Anmeldung, Feed ist immer offen
    eq([b.classList.contains('in-thread'), shown()], [false, true]);
  } finally { b.classList.remove('in-thread', 'viewing-profile'); W('showView')(view); frame.style.width = width; await wait(); }
});
test('Fremdes Teil: Kaufen nur bei „Zum Verkauf“, sonst nur eine Nachricht zum Teil', async () => {
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user, width = frame.style.width;
  const calls = []; let threads = [];
  const items = [{ id: 'nur', path: 'p1', name: 'Jacke', vis: 'public' }, { id: 'kauf', path: 'p2', name: 'Hose', vis: 'sale', price: 40 }];
  const sb = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'public_profile') return { data: { username: 'mara', items, outfits: [], showcase: [], followers: 0 }, error: null };
      if (name === 'my_threads') return { data: threads, error: null };
      return { data: null, error: null };
    },
    storage: { from: () => ({ createSignedUrls: async (paths) => ({ data: paths.map((p) => ({ path: p, signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' })), error: null }), list: async () => ({ data: [], error: null }) }) },
  };
  const wait = () => new Promise((r) => setTimeout(r, 500));
  const $ = (id) => d.getElementById(id);
  const go = () => $('buyBar').querySelector('.btn.primary');
  const sent = () => calls.filter(([n]) => n === 'send_interest' || n === 'send_reply');
  const shut = () => { if ($('interestDialog').open) w.HTMLDialogElement.prototype.close.call($('interestDialog')); };
  try {
    frame.style.width = '390px';
    C.client = () => sb; C.user = () => ich;
    w.location.hash = '#/i/mara/kauf';
    ok(await until(() => go() && go().textContent === 'Kaufanfrage senden'), 'Kaufknopf fehlt');
    w.location.hash = '#/i/mara/nur';
    ok(await until(() => go() && go().textContent === 'Nachricht schicken'), 'Nachrichtknopf fehlt');
    go().click();
    eq([$('intTitle').textContent, $('intMsgLbl').textContent, $('intAmtWrap').hidden, $('intPayHint').hidden, $('intNoPay').hidden], ['Nachricht schicken', 'Nachricht', true, true, true]);
    $('intSend').click(); await wait();
    eq([$('intError').textContent, sent().length], ['Bitte schreib etwas.', 0]);
    $('intMsg').value = 'Welche Maße?'; $('intSend').click();
    ok(await until(() => sent().length === 1), 'nicht gesendet');
    eq(sent()[0], ['send_interest', { p_to: 'mara', p_kind: 'interest', p_record_id: 'nur', p_message: 'Welche Maße?', p_ref_item: null }]);
    await wait(); shut();
    threads = [{ id: 't1', kind: 'interest', mine: true, other: 'mara', record_id: 'nur' }];
    w.location.hash = '#/i/mara/nur';
    ok(await until(() => go() && go().textContent === 'Nachricht schicken'), 'Nachrichtknopf fehlt');
    go().click(); $('intMsg').value = 'Noch eine Frage'; $('intSend').click();
    ok(await until(() => sent().length === 2), 'zweite Nachricht nicht gesendet');
    eq(sent()[1], ['send_reply', { p_interest: 't1', p_body: 'Noch eine Frage', p_image: null }]);
    await wait();
  } finally {
    shut();
    C.client = client; C.user = user;
    if (w.location.hash) { w.history.replaceState(null, '', w.location.pathname + w.location.search); w.dispatchEvent(new w.HashChangeEvent('hashchange')); }
    W('showView')('feed'); frame.style.width = width; await wait();
  }
});

test('Bewertungen wie Kommentare (Profilbild, Name, Sterne), am Handy und am Computer', async () => {
  const d = frame.contentDocument, w = frame.contentWindow, C = W('Cloud'), client = C.client, current = C.user, width = frame.style.width;
  const chain = () => new Proxy(function () {}, { get: (t, k) => (k === 'then' ? (res) => res({ data: null, error: null }) : chain()), apply: () => chain() });
  const sb = {
    rpc: async (n) => {
      if (n === 'public_profile') return { data: { username: 'revi', items: [], outfits: [], showcase: [], followers: 0 }, error: null };
      if (n === 'user_reviews') return { data: { count: 1, avg: 4, items: [{ from: 'mara', rating: 4, comment: 'alles super', at: '2026-11-30T10:00:00Z' }] }, error: null };
      return { data: null, error: null };
    },
    from: () => chain(), storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) },
  };
  const dialog = d.getElementById('reviewsDialog');
  const open = async (px) => {
    frame.style.width = px; await new Promise((r) => setTimeout(r, 150));
    [...d.querySelectorAll('#publicView .me-social button')].pop().click();
    ok(await until(() => dialog.open && dialog.querySelector('.rev-item')), 'Bewertung fehlt');
    return dialog.querySelector('.rev-item');
  };
  try {
    C.client = () => sb; C.user = () => null;
    w.location.hash = '#/u/revi';
    ok(await until(() => d.querySelectorAll('#publicView .me-social button').length === 3), 'Profil fehlt');
    const phone = await open('390px');
    eq([!!phone.querySelector('.com-face .avatar'), phone.querySelector('.com-user').textContent, phone.querySelector('.com-text .rev-stars').textContent, phone.querySelector('.rev-body').textContent],
      [true, 'mara', '★★★★☆', 'alles super']);
    dialog.close();
    const desk = await open('1100px');
    eq([!!desk.querySelector('.com-face .avatar'), desk.querySelector('.com-user').textContent, desk.querySelector('.rev-body').textContent], [true, 'mara', 'alles super']);
  } finally { dialog.close(); frame.style.width = width; C.client = client; C.user = current; w.location.hash = ''; await until(() => d.getElementById('publicView').hidden); }
});

/* ---------- Likes und Aufrufe ---------- */
group('Likes und Aufrufe');
// Gespielter Server wie Migration 0068: Likes für jeden, Aufrufe nur für den Besitzer
function statsServer(likes, views, opts = {}) {
  const calls = [];
  return { calls, sb: { rpc: async (name, args) => {
    calls.push([name, args]);
    if (opts.fail) return { data: null, error: { message: 'function does not exist' } };
    if (name === 'item_like_counts') return { data: Object.fromEntries(args.p_keys.filter((k) => likes[k]).map((k) => [k, likes[k]])), error: null };
    if (name === 'item_views') return { data: views, error: null };
    return { data: null, error: null };
  } } };
}
async function withStats(server, user, fn) {
  const w = frame.contentWindow, C = W('Cloud'), client = C.client, current = C.user;
  try { C.client = () => server.sb; C.user = () => user; await fn(w); } finally { C.client = client; C.user = current; }
}
test('Kein Hinweis „So sehen andere dein …“ mehr, weder am Teil noch am Profil', async () => {
  const code = await (await frame.contentWindow.fetch('profile.js')).text();
  ok(!/So sehen andere dein (Teil|Profil)/.test(code), 'Hinweis ist noch da');
});
test('Likes-Text: eine Person, viele Personen, Aufrufe', () => {
  eq([W('likeLabel')(1), W('likeLabel')(1234), W('viewLabel')(1), W('viewLabel')(7)], ['1 Person hat es gemerkt', '1.234 Personen haben es gemerkt', '1 Aufruf', '7 Aufrufe']);
});
test('Fremdes Teil: Likes als Zahl, aber keine Aufrufe und kein Aufruf-Abruf', async () => {
  const server = statsServer({ 'mara/a': 3 }, 99);
  await withStats(server, { id: 'me', name: 'ich' }, async () => {
    const box = W('itemStatsBox')('mara', 'a', false);
    ok(await until(() => !box.hidden), 'Likes fehlen');
    eq(box.querySelector('.item-likes').textContent, '3 Personen haben es gemerkt');
    eq(box.querySelector('.item-views').hidden, true);
    ok([...box.children].every((p) => p.hidden || !p.textContent.includes('Aufruf')), 'Aufrufe sichtbar');
    ok(!server.calls.some(([n]) => n === 'item_views'), 'Aufrufe wurden abgefragt');
    box.bump(1);
    eq(box.querySelector('.item-likes').textContent, '4 Personen haben es gemerkt');
  });
});
test('Gast sieht Likes (ohne Anmeldung)', async () => {
  await withStats(statsServer({ 'mara/a': 1 }, 0), null, async () => {
    const box = W('itemStatsBox')('mara', 'a', false);
    ok(await until(() => !box.hidden), 'Likes fehlen');
    eq(box.querySelector('.item-likes').textContent, '1 Person hat es gemerkt');
  });
});
test('Eigenes Teil: Likes und Aufrufe mit Hinweis, dass nur du sie siehst', async () => {
  const server = statsServer({ 'ich/a': 2 }, 12);
  await withStats(server, { id: 'me', name: 'ich' }, async () => {
    const box = W('itemStatsBox')('ich', 'a', true);
    ok(await until(() => !box.querySelector('.item-views').hidden), 'Aufrufe fehlen');
    eq(box.querySelector('.item-views').textContent, '12 Aufrufe');
    eq(box.querySelector('.item-likes').textContent, '2 Personen haben es gemerkt');
    eq(server.calls.find(([n]) => n === 'item_views')[1], { p_id: 'a' });
  });
});
test('Eigenes Teil ohne Likes: Besitzer sieht „0 Personen“, Fremde sehen nichts', async () => {
  await withStats(statsServer({}, 3), { id: 'me', name: 'ich' }, async () => {
    const mine = W('itemStatsBox')('ich', 'a', true), other = W('itemStatsBox')('mara', 'a', false);
    ok(await until(() => !mine.querySelector('.item-views').hidden), 'Aufrufe fehlen');
    eq(mine.querySelector('.item-likes').textContent, '0 Personen haben es gemerkt');
    await new Promise((r) => setTimeout(r, 120));
    eq(other.hidden, true);
  });
});
test('Ohne Likes und ohne Aufrufe-Funktion bleibt der Block weg', async () => {
  await withStats(statsServer({}, 0, { fail: true }), { id: 'me', name: 'ich' }, async () => {
    const box = W('itemStatsBox')('ich', 'a', true);
    await new Promise((r) => setTimeout(r, 120));
    eq(box.hidden, true);
  });
});
test('Feed-Karten: Likes aller Karten in einer Anfrage, Karte ohne Likes zeigt nichts', async () => {
  const server = statsServer({ 'mara/a': 5 }, 0);
  await withStats(server, null, async (w) => {
    const metas = [w.document.createElement('div'), w.document.createElement('div')];
    W('likesFor')('mara/a', (n) => metas[0].append(W('likeBadge')(n)));
    W('likesFor')('mara/b', (n) => metas[1].append(W('likeBadge')(n)));
    ok(await until(() => metas[0].children.length === 1), 'Likes fehlen');
    eq(metas[0].textContent, '♥ 5');
    eq(metas[1].children.length, 0);
    eq(server.calls.filter(([n]) => n === 'item_like_counts').length, 1);
  });
});
test('Migration 0068: Likes ohne Namen für alle, Aufrufe nur für den Besitzer, Besitzer und Doppeltes zählen nicht', async () => {
  const sql = await text('supabase/migrations/0068_likes_und_aufrufe.sql');
  ok(/grant execute on function public\.item_like_counts\(text\[\]\) to anon, authenticated/.test(sql), 'Likes nicht für alle');
  ok(/revoke all on function public\.item_views\(text\) from public, anon/.test(sql), 'Aufrufe für Gäste offen');
  ok(/v\.owner_id = auth\.uid\(\)/.test(sql), 'Aufrufe nicht auf Besitzer beschränkt');
  ok(/target = me then return/.test(sql), 'eigene Aufrufe zählen');
  ok(/on conflict do nothing;\s*get diagnostics n = row_count/.test(sql), 'Tagessperre fehlt');
  ok(!/jsonb_build_object\([^)]*user_id/.test(sql.split('item_like_counts')[1].split('item_views')[0]), 'Likes geben Namen preis');
  ok(/revoke all on public\.item_view_totals from anon, authenticated/.test(sql), 'Zähler offen lesbar');
});

group('Pipette');
test('Pipette: ein Hex-Code bekommt den genauen Ton und die passende Filterfarbe', () => {
  const x = W('exactShade');
  for (const [hex, name, base] of [['#1f2a44', 'Navy', 'Blau'], ['#6D1F2F', 'Bordeaux', 'Rot'], ['#222222', 'Schwarz', 'Schwarz'], ['#fdfdfd', 'Weiß', 'Weiß'], ['#6c703c', 'Oliv', 'Grün'], ['#d6a516', 'Senfgelb', 'Gelb']]) eq([x(hex).name, x(hex).base], [name, base], hex);
  ok(W('SHADES').every((s) => W('COLORS').includes(s[2])), 'Ton ohne gültige Filterfarbe');
});
test('Pipette: die gewählte Stelle zählt, durchsichtiger Hintergrund nicht', async () => {
  const c = document.createElement('canvas'); c.width = 20; c.height = 10;
  const g = c.getContext('2d'); g.fillStyle = '#1f2a44'; g.fillRect(0, 0, 10, 10);
  eq(W('pipetteSample')(g, 5, 5), '#1f2a44');
  eq(W('pipetteSample')(g, 9, 5), '#1f2a44', 'Rand mischt nichts Durchsichtiges bei');
  eq(W('pipetteSample')(g, 15, 5), null);
});
test('Pipette: gewählter Ton wird gespeichert, bleibt beim Bearbeiten und stellt die Filterfarbe ein', () => {
  eq(W('cleanDetails({ color: "Blau", hex: "#1f2a44", pick: true }, "items")'), { color: 'Blau', hex: '#1f2a44', pick: true });
  eq(W('cleanDetails({ color: "Blau", hex: "#1f2a44" }, "items")'), { color: 'Blau', hex: '#1f2a44' });
  const r = JSON.parse(W(`(() => {
    const rec = { color: 'Blau', hex: '#1f2a44', pick: true }, sel = document.getElementById('itdcolor'), out = {};
    fillDetails('itd', rec);
    out.shown = sel.closest('.color-field').querySelector('.shade-line').textContent;
    readDetails('itd', 'items', rec); out.kept = [rec.color, rec.hex, rec.pick];
    setShade(sel, '#6d1f2f'); readDetails('itd', 'items', rec); out.picked = [rec.color, rec.hex, rec.pick];
    sel.value = 'Grün'; sel.dispatchEvent(new Event('change', { bubbles: true })); readDetails('itd', 'items', rec); out.manual = [rec.color, rec.hex || null, rec.pick || null];
    fillDetails('itd', {});
    return JSON.stringify(out);
  })()`));
  eq(r.shown, 'Navy#1F2A44');
  eq(r.kept, ['Blau', '#1f2a44', true]);
  eq(r.picked, ['Rot', '#6d1f2f', true]);
  eq(r.manual, ['Grün', null, null]);
});
test('Pipette: Dialog liefert die angetippte Farbe', async () => {
  const blob = await png(40, 40, (g) => { g.fillStyle = '#6d1f2f'; g.fillRect(0, 0, 40, 40); });
  const url = URL.createObjectURL(blob);
  try {
    const done = W('openPipette')(url);
    const doc = frame.contentDocument, d = doc.getElementById('pipDialog');
    for (let i = 0; i < 50 && !d.open; i++) await new Promise((r) => setTimeout(r, 40));
    ok(d.open, 'Dialog nicht offen');
    ok(doc.getElementById('pipOk').disabled, 'ohne Wahl schon übernehmbar');
    const c = doc.getElementById('pipCanvas'), b = c.getBoundingClientRect();
    c.onpointerdown({ clientX: b.left + b.width / 2, clientY: b.top + b.height / 2, pointerId: 1 });
    eq(doc.getElementById('pipName').textContent, 'Bordeaux');
    doc.getElementById('pipOk').click();
    eq(await done, '#6d1f2f');
    d.getAnimations().forEach((a) => a.finish()); // am Handy fährt das Fenster erst hinaus (im unsichtbaren Fenster läuft das nicht von selbst)
    for (let i = 0; i < 50 && d.open; i++) await new Promise((r) => setTimeout(r, 40));
    ok(!d.open, 'Dialog bleibt offen');
  } finally { URL.revokeObjectURL(url); }
});

test('Pipette am Handy: Farbe steht in eigener Zeile, die Paare darüber bleiben auf einer Höhe', async () => {
  const d = frame.contentDocument, width = frame.style.width, dlg = d.getElementById('itemDialog');
  frame.style.width = '400px';
  try {
    W('fillDetails')('itd', { color: 'Grau', hex: '#373737', pick: true });
    dlg.show();
    W('setItemTab')('info'); dlg.classList.remove('viewing');
    const box = (id) => d.getElementById(id).getBoundingClientRect();
    eq(Math.round(box('itdbrand').top), Math.round(box('itdsize').top), 'Marke und Größe');
    eq(Math.round(box('itdcond').top), Math.round(box('itdrarity').top), 'Zustand und Seltenheit');
    ok(box('itdcolor').top > box('itdcond').bottom, 'Farbe nicht unter dem Paar');
    ok(box('itdsku').top > box('itdcolor').bottom, 'Artikelnummer nicht zuletzt');
  } finally { dlg.close(); W('fillDetails')('itd', {}); frame.style.width = width; }
});

group('Verlauf der Besitzer');
test('Verlauf: jetziger Besitzer oben, Vorbesitzer vom neuesten zum ältesten, Namen führen zum Profil', async () => {
  const w = frame.contentWindow, d = w.document, hash = w.location.hash;
  const box = d.createElement('div'); box.className = 'item-history';
  box.append(...W('Profile').historyParts('claudius', ['Aktueller Besitzer'], [{ user: 'erste', at: '2026-01-05T10:00:00Z' }, { user: 'zweite', at: '2026-11-30T10:00:00Z' }]));
  d.body.append(box);
  try {
    const rows = [...box.querySelectorAll('li')];
    eq(rows.map((li) => li.querySelector('b').textContent), ['@claudius', '@zweite', '@erste']);
    ok(rows[0].classList.contains('now'), 'jetziger Besitzer nicht hervorgehoben');
    ok(/30\.11\.2026/.test(rows[1].querySelector('.hist-sub').textContent), 'Datum fehlt');
    rows[1].querySelector('button').click();
    eq(w.location.hash, '#/u/zweite');
  } finally {
    box.remove();
    W('Profile').leave();
    w.history.replaceState(null, '', w.location.pathname + w.location.search + hash);
    W('showView')('feed');
  }
});

group('Startseite für Abgemeldete');
test('Startseite: kommt beim Öffnen, lässt sich überspringen, danach Feed ohne Kopfzeile', () => {
  const d = frame.contentDocument, w = frame.contentWindow, css = (n) => w.getComputedStyle(n);
  ok(welcomeAtStart, 'Startseite kam beim Öffnen nicht');
  ok(closedBySkip, 'Überspringen schließt nicht');
  W('Cloud').closeWelcome(); // frühere Tests dürfen sie geöffnet haben
  eq([css(d.querySelector('.top h1')).display, css(d.getElementById('guestActions')).display], ['none', 'none']);
});
test('Startseite: Hinzufügen, Nachrichten und Profil holen sie zurück, Anmelden führt wieder dahin', () => {
  const d = frame.contentDocument, welcome = d.getElementById('welcome'), auth = d.getElementById('auth'), view = W('state').view;
  try {
    for (const name of ['add', 'messages', 'me']) {
      W('showView')(name);
      ok(!welcome.hidden && d.body.classList.contains('locked'), name);
      eq(W('state').view, view);
      d.getElementById('wlSkip').click();
      eq([welcome.hidden, W('state').view], [true, 'feed'], name);
    }
    W('showView')('me');
    d.getElementById('wlLogin').click();
    eq([welcome.hidden, auth.hidden], [true, false]);
    d.getElementById('authCancel').click();
    eq([welcome.hidden, auth.hidden], [false, true]);
  } finally { d.getElementById('wlSkip').click(); W('showView')(view); }
});

group('Hochladen am Handy');
test('Handy-Browser: beim Hochladen lädt nur das Freistellen, nicht das große Bildmodell', async () => {
  const w = frame.contentWindow, classify = w.classifyBlob, cut = w.removeBackground, mm = w.matchMedia;
  let classified = 0;
  w.classifyBlob = async () => { classified++; return ['Shirts', 1]; };
  w.removeBackground = async (b) => b;
  try {
    for (const [coarse, want] of [[true, 0], [false, 1]]) {
      classified = 0;
      w.matchMedia = (q) => (q === '(pointer: coarse)' ? { matches: coarse } : mm.call(w, q));
      eq(W('phoneBrowser')(), coarse);
      const blob = await png(40, 40, (g) => { g.fillStyle = '#c00'; g.fillRect(5, 5, 30, 30); });
      await W('addFiles')([new w.File([blob], 'teil.png', { type: 'image/png' })]);
      await new Promise((r) => setTimeout(r, 400));
      eq(classified, want, coarse ? 'Handy' : 'Computer');
      eq(w.localStorage.getItem('jawnz-upload-step'), null, 'Merkzettel bleibt stehen');
      W('endUpload')();
    }
  } finally { w.matchMedia = mm; w.classifyBlob = classify; w.removeBackground = cut; W('endUpload')(); }
});
test('Hochladen: ein mittendrin beendeter Schritt landet beim nächsten Start im Fehlerprotokoll', () => {
  const w = frame.contentWindow, E = W('Errors'), report = E.report, got = [];
  E.report = (m) => got.push(m);
  try {
    W('uploadStep')('Freistellen'); W('reportLostUpload')(); W('reportLostUpload')();
    eq(got.length, 1); ok(/^Upload unterbrochen beim Freistellen/.test(got[0]), got[0]);
  } finally { E.report = report; }
});

test('Staff Pick: Kennzeichnung und Knopf stehen auf der Teil-Seite, die Outfit-Seite lädt ohne Fehler', async () => {
  const w = frame.contentWindow, d = w.document, C = W('Cloud'), client = C.client, user = C.user, view = W('state.view');
  const rpc = { public_profile: { username: 'mara', items: [{ id: 'a', path: 'pa', name: 'Teil', category: 'Hosen', brand: 'Nike', size: 'M', vis: 'public' }], outfits: [{ id: 'o', path: 'po', name: 'Look', items: [] }], followers: 0 }, staff_pick_state: { picked: true, can: true } };
  const chain = () => new Proxy(function () {}, { get: (x, k) => (k === 'then' ? (res) => res({ data: null, error: null }) : chain()), apply: () => chain() });
  const sb = { rpc: async (n) => ({ data: rpc[n] || null, error: null }), from: () => chain(), storage: { from: () => ({ createSignedUrls: async (ps) => ({ data: ps.map((path) => ({ path, signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' })) }) }) } };
  const wait = () => new Promise((r) => setTimeout(r, 700)), errors = [];
  const onErr = (e) => errors.push(String((e.reason && e.reason.message) || e.message));
  w.addEventListener('unhandledrejection', onErr); w.addEventListener('error', onErr);
  try {
    C.client = () => sb; C.user = () => null;
    w.location.hash = '#/i/mara/a'; await wait();
    eq([d.querySelector('#publicView .pick-badge').hidden, d.querySelector('#publicView .pick-box').textContent], [false, 'Aus Staff Picks entfernen']);
    w.location.hash = '#/o/mara/o'; await wait();
    eq(errors, []);
  } finally { w.removeEventListener('unhandledrejection', onErr); w.removeEventListener('error', onErr); w.location.hash = ''; await wait(); C.client = client; C.user = user; W('showView')(view); }
});

group('Tastatur');
test('Handy: beim Schreiben verschwindet die untere Leiste, danach ist sie wieder da', async () => {
  const w = frame.contentWindow, d = w.document, tabs = d.querySelector('.tabs'), shown = () => w.getComputedStyle(tabs).display !== 'none';
  const text = d.createElement('input'), box = d.createElement('input'); box.type = 'checkbox';
  d.body.append(text, box);
  const wait = () => new Promise((r) => setTimeout(r, 150));
  const fire = (n) => n.dispatchEvent(new w.FocusEvent('focusin', { bubbles: true }));
  try {
    ok(shown(), 'Leiste fehlt schon vorher');
    fire(text); ok(!shown(), 'Leiste steht noch beim Schreiben');
    text.dispatchEvent(new w.FocusEvent('focusout', { bubbles: true })); await wait(); ok(shown(), 'Leiste kommt nicht wieder');
    fire(box); ok(shown(), 'Häkchen blendet die Leiste aus');
  } finally { text.remove(); box.remove(); d.body.classList.remove('typing'); }
});

/* ---------- Lauf ---------- */
(async () => {
  await ready;
  let pass = 0, fail = 0, last = null, box = null;
  const only = new URLSearchParams(location.search).get('nur'); // z. B. ?nur=Fotos: nur diesen Abschnitt
  for (const t of tests.filter((x) => !only || x.section === only)) {
    if (t.section !== last) { last = t.section; const h = document.createElement('h2'); h.textContent = t.section; out.append(h); }
    const row = document.createElement('div');
    row.className = 't';
    try { await t.fn(); row.classList.add('pass'); row.textContent = t.name; pass++; }
    catch (e) { row.classList.add('fail'); row.textContent = t.name; const w = document.createElement('span'); w.className = 'why'; w.textContent = e.message; row.append(w); fail++; }
    out.append(row);
    results.push({ section: t.section, name: t.name, ok: row.classList.contains('pass'), why: row.querySelector('.why')?.textContent || '' });
  }
  const sum = document.getElementById('sum');
  sum.className = 'sum ' + (fail ? 'bad' : 'ok');
  sum.textContent = fail ? fail + ' von ' + (pass + fail) + ' Tests fehlgeschlagen' : 'Alle ' + pass + ' Tests bestanden';
  document.title = (fail ? 'FAIL ' : 'PASS ') + pass + '/' + (pass + fail);
  window.__results = { pass, fail, results };
  // Für die Prüfung vor dem Commit (.githooks/pre-commit): Ergebnis an deren kleinen Server melden
  if (new URLSearchParams(location.search).has('report')) fetch('/__result', { method: 'POST', body: JSON.stringify({ pass, fail, failed: results.filter((r) => !r.ok) }) });
})();
