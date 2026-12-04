// Details und Sichtbarkeit eines Teils; Prüfen und Kürzen der Angaben (Teil der App, Reihenfolge siehe index.html)
/* ---------- Mehrere Fotos auf der Teil-Seite: seitlich wischen, Punkte zeigen die Stelle (mit Maus auch Pfeile) ---------- */
// `first` ist die schon sichtbare Foto-Fläche (.item-photo), `urls` sind die weiteren Fotos
function photoGallery(first, urls, alt) {
  const make = (tag, cls) => { const n = document.createElement(tag); n.className = cls; if (tag === 'button') n.type = 'button'; return n; };
  const box = make('div', 'gallery'), track = make('div', 'gal-track'), dots = make('div', 'gal-dots');
  first.replaceWith(box);
  track.append(first);
  for (const url of urls) {
    const slide = make('div', 'item-photo'), img = document.createElement('img');
    img.alt = alt || ''; img.src = url;
    slide.append(img); track.append(slide);
  }
  const total = urls.length + 1;
  const at = () => Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
  const go = (i) => track.scrollTo({ left: Math.max(0, Math.min(total - 1, i)) * track.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  const prev = make('button', 'gal-arrow gal-prev'), next = make('button', 'gal-arrow gal-next');
  prev.textContent = '‹'; next.textContent = '›';
  prev.setAttribute('aria-label', 'Voriges Foto'); next.setAttribute('aria-label', 'Nächstes Foto');
  prev.onclick = () => go(at() - 1); next.onclick = () => go(at() + 1);
  for (let i = 0; i < total; i++) {
    const d = make('button', 'gal-dot');
    d.setAttribute('aria-label', 'Foto ' + (i + 1));
    d.onclick = () => go(i);
    dots.append(d);
  }
  const mark = () => { const i = at(); [...dots.children].forEach((d, j) => d.classList.toggle('on', i === j)); prev.hidden = i <= 0; next.hidden = i >= total - 1; };
  track.addEventListener('scroll', mark, { passive: true });
  const view = make('div', 'gal-view');
  view.append(track, prev, next);
  box.append(view, dots);
  mark();
  return box;
}

/* ---------- Details und Sichtbarkeit ---------- */
// Fehlt `vis` an einem Eintrag, gilt er als privat (so bei allen alten Teilen). Neu angelegte starten auf „Öffentlich“ (upload.js, outfits.js).
const DETAIL_TEXT = { brand: ['Marke', 40], size: ['Größe', 20], sku: ['Artikelnummer (vom Etikett)', 40] };
const CONDS = ['Neu / DS', 'Sehr gut', 'Gut', 'Getragen'];
const RARITIES = ['Alltag', 'Rare', 'Grail'];
const VIS = {
  items: { private: 'Privat', public: 'Öffentlich', sale: 'Zum Verkauf' },
  outfits: { private: 'Privat', public: 'Öffentlich' },
};
const visOf = (rec) => rec.vis || 'private';
const PRICE_MAX = 100000;

// Prüft und kürzt die Detailfelder eines Eintrags (für Backup-Import und Speichern): unbekannte oder ungültige Werte entfallen
function cleanDetails(src, kind) {
  const out = {};
  if (kind !== 'outfits') {
    for (const [k, [, max]] of Object.entries(DETAIL_TEXT)) {
      if (typeof src[k] === 'string' && src[k].trim()) out[k] = src[k].trim().slice(0, max);
    }
  }
  if (kind === 'items') {
    if (CONDS.includes(src.cond)) out.cond = src.cond;
    if (RARITIES.includes(src.rarity)) out.rarity = src.rarity;
    if (COLORS.includes(src.color)) { out.color = src.color; if (/^#[0-9a-f]{6}$/.test(src.hex || '')) { out.hex = src.hex; if (src.pick === true) out.pick = true; } } // pick: mit der Pipette gewählt
  }
  if (src.vis && src.vis !== 'private' && VIS[kind][src.vis]) out.vis = src.vis;
  if (kind === 'items' && num(src.price) && src.price >= 0 && src.price <= PRICE_MAX) out.price = src.price;
  return out;
}

const DETAIL_KEYS = [...Object.keys(DETAIL_TEXT), 'cond', 'rarity', 'color', 'hex', 'pick', 'vis', 'price'];
const setDetails = (rec, clean) => { for (const k of DETAIL_KEYS) delete rec[k]; Object.assign(rec, clean); };

// Baut die Detailfelder in einen Dialog (p = Präfix der Feld-IDs): Angaben in box, Sichtbarkeit und Preis in visBox
function buildDetails(box, visBox, p, kind) {
  const text = (k, cls = '') => { const [label, max] = DETAIL_TEXT[k]; return `<label class="field${cls}">${label}<input type="text" id="${p}${k}" maxlength="${max}"></label>`; };
  const sel = (id, label, opts) => `<label class="field">${label}<select id="${p}${id}">${opts}</select></label>`;
  const visOpts = Object.entries(VIS[kind]).map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  const extra = kind === 'items'
    ? sel('cond', 'Zustand', '<option value="">–</option>' + CONDS.map((c) => `<option>${c}</option>`).join(''))
      + `<div class="field color-field"><label for="${p}color">Farbe</label><div class="color-row"><select id="${p}color"><option value="">–</option>${COLORS.map((c) => `<option>${c}</option>`).join('')}</select><button class="pip-btn" type="button" data-pip="${p}color" data-preview="itemPreview" title="Farbe mit der Pipette wählen" aria-label="Farbe mit der Pipette wählen"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 22 1-4 9.5-9.5 3 3L6 21l-4 1Z"/><path d="m11 7 6 6"/><path d="m14.5 6.5 2.8-2.8a2.1 2.1 0 0 1 3 3L17.5 9.5"/></svg></button></div><span class="shade-line" hidden></span></div>`
      + sel('rarity', 'Seltenheit', '<option value="">–</option>' + RARITIES.map((c) => `<option>${c}</option>`).join(''))
    : '';
  const sale = kind === 'items'
    ? `<label class="field" id="${p}priceRow">Preis (€, optional)<input type="text" id="${p}price" inputmode="decimal" maxlength="9"></label>`
    : '';
  box.innerHTML = `<div class="more-grid">${text('brand')}${text('size')}${extra}${text('sku', ' it-wide')}</div>`; // selten gebraucht: Artikelnummer zuletzt
  visBox.innerHTML = `${sel('vis', 'Sichtbarkeit', visOpts)}${sale}
    <p class="muted small">Bei „Öffentlich“ und „Zum Verkauf“ sehen andere das Teil samt Notizen.</p>`;
}
function fillDetails(p, rec) {
  for (const k of Object.keys(DETAIL_TEXT)) $(p + k).value = rec[k] || '';
  if ($(p + 'cond')) { $(p + 'cond').value = rec.cond || ''; $(p + 'rarity').value = rec.rarity || ''; $(p + 'color').value = rec.color || ''; setShade($(p + 'color'), rec.pick ? rec.hex : '', true); }
  $(p + 'vis').value = visOf(rec);
  if ($(p + 'price')) $(p + 'price').value = rec.price != null ? String(rec.price).replace('.', ',') : '';
}
// Liest die Felder zurück in den Eintrag; false, wenn der Preis nicht stimmt
function readDetails(p, kind, rec) {
  const src = { vis: $(p + 'vis').value };
  for (const k of Object.keys(DETAIL_TEXT)) src[k] = $(p + k).value;
  if (kind === 'items') {
    src.cond = $(p + 'cond').value; src.rarity = $(p + 'rarity').value; src.color = $(p + 'color').value; const shade = $(p + 'color').dataset.hex; src.pick = !!shade; src.hex = shade || (src.color && src.color === rec.color && !rec.pick ? rec.hex : '');
    const raw = $(p + 'price').value.trim().replace(',', '.');
    if (raw) {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0 || n > PRICE_MAX) { toast('Der Preis sieht nicht richtig aus'); return false; }
      src.price = Math.round(n * 100) / 100;
    }
  }
  setDetails(rec, cleanDetails(src, kind));
  return true;
}
const visLabel = (rec, kind) => (visOf(rec) === 'private' ? '' : VIS[kind][visOf(rec)]);

// Eigene Rückfrage statt confirm(), das in eingebetteten Browsern oft stumm „Nein“ liefert
function askConfirm(text, yesLabel = 'Löschen', info = false) { // info: nur ein Hinweis mit einem Knopf
  const d = $('confirmDialog');
  $('confirmText').textContent = text;
  $('confirmNo').hidden = info;
  $('confirmYes').textContent = yesLabel;
  return new Promise((resolve) => {
    const done = (v) => {
      $('confirmYes').onclick = $('confirmNo').onclick = d.onclose = null;
      if (d.open) d.close();
      resolve(v);
    };
    $('confirmYes').onclick = () => done(true);
    $('confirmNo').onclick = () => done(false);
    d.onclose = () => { if (!d.open) done(false); }; // Esc; ein spätes Ereignis der vorigen Rückfrage zählt nicht
    d.showModal();
  });
}

// Kurzes Vibrieren in der iOS-App (über die Brücke in AppDelegate.swift); im Browser passiert nichts
function haptic(kind = 'light') {
  const b = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.jawnzPush;
  if (b) { try { b.postMessage({ cmd: 'haptic', kind }); } catch (e) { /* egal */ } }
}
function toast(msg) {
  const t = $('toast');
  const bad = /nicht|Fehler|konnte|fehlt|falsch|Limit|zu viele/i.test(msg); // Fehlermeldungen sehen anders aus und bleiben länger
  t.textContent = msg;
  t.classList.toggle('error', bad);
  if (bad) haptic('error');
  t.setAttribute('role', bad ? 'alert' : 'status');
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), bad ? 4200 : 2200);
}
// Platzhalter-Karten, solange etwas lädt
function skeletons(parent, n = 6) {
  const els = [];
  for (let i = 0; i < n; i++) {
    const s = document.createElement('div');
    s.className = 'skeleton-card';
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<div class="skeleton img"></div><div class="skeleton line"></div><div class="skeleton line short"></div>';
    els.push(s);
  }
  parent.append(...els);
  return () => els.forEach((s) => s.remove());
}
// Fehlerhinweis mit „Nochmal versuchen“
function errorNotice(box, text, retry) {
  const n = document.createElement('div');
  n.className = 'notice error';
  n.setAttribute('role', 'alert');
  const p = document.createElement('p');
  p.textContent = text;
  n.append(p);
  if (retry) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn'; b.textContent = 'Nochmal versuchen';
    b.onclick = retry;
    n.append(b);
  }
  box.append(n);
  return n;
}

/* ---------- Markenvorschläge (wie bei Vinted): man tippt, bekommt die richtige Schreibweise vorgeschlagen, kann die eigene aber behalten ---------- */
const KNOWN_BRANDS = ['Nike', 'Adidas', 'Puma', 'New Balance', 'Reebok', 'Asics', 'Converse', 'Vans', 'Jordan', 'Under Armour', 'Fila', 'Kappa', 'Umbro', 'Champion', 'Lacoste', 'Fred Perry', 'Ellesse', 'Diadora', 'Saucony', 'Hoka', 'On', 'Salomon', 'Mizuno', 'Brooks', 'Skechers', 'Timberland', 'Dr. Martens', 'Birkenstock', 'Crocs', 'UGG', 'Clarks', 'Camper', 'Stüssy', 'Supreme', 'Palace', 'Carhartt', 'Carhartt WIP', 'Dickies', 'Patagonia', 'The North Face', 'Arc\'teryx', 'Columbia', 'Helly Hansen', 'Fjällräven', 'Napapijri', 'Moncler', 'Canada Goose', 'Stone Island', 'C.P. Company', 'Barbour', 'Burberry', 'Belstaff', 'Woolrich', 'Ralph Lauren', 'Polo Ralph Lauren', 'Tommy Hilfiger', 'Calvin Klein', 'Levi\'s', 'Wrangler', 'Lee', 'Diesel', 'G-Star RAW', 'Pepe Jeans', 'Replay', 'Jack & Jones', 'Only', 'Vero Moda', 'Pull&Bear', 'Bershka', 'Zara', 'H&M', 'Mango', 'Massimo Dutti', 'Stradivarius', 'Uniqlo', 'COS', 'Arket', '& Other Stories', 'Weekday', 'Monki', 'Primark', 'C&A', 'Gap', 'Old Navy', 'Banana Republic', 'J.Crew', 'American Eagle', 'Abercrombie & Fitch', 'Hollister', 'Brandy Melville', 'Urban Outfitters', 'ASOS', 'Topshop', 'River Island', 'Next', 'Marks & Spencer', 'Boss', 'Hugo', 'Hugo Boss', 'Armani', 'Emporio Armani', 'Armani Exchange', 'Versace', 'Gucci', 'Prada', 'Miu Miu', 'Fendi', 'Dolce & Gabbana', 'Valentino', 'Balenciaga', 'Saint Laurent', 'Givenchy', 'Louis Vuitton', 'Dior', 'Chanel', 'Hermès', 'Celine', 'Loewe', 'Bottega Veneta', 'Burberry', 'Alexander McQueen', 'Off-White', 'Palm Angels', 'Fear of God', 'Essentials', 'Amiri', 'Rhude', 'Represent', 'Trapstar', 'Corteiz', 'Gallery Dept', 'Chrome Hearts', 'Kith', 'Aimé Leon Dore', 'Noah', 'Human Made', 'Bape', 'A Bathing Ape', 'Comme des Garçons', 'Maison Margiela', 'Acne Studios', 'Ami Paris', 'A.P.C.', 'Sandro', 'Maje', 'Zadig & Voltaire', 'Isabel Marant', 'Jacquemus', 'Lemaire', 'Marni', 'Jil Sander', 'Issey Miyake', 'Yohji Yamamoto', 'Rick Owens', 'Ann Demeulemeester', 'Raf Simons', 'Vetements', 'Y-3', 'Ader Error', 'Wales Bonner', 'Marine Serre', 'Kenzo', 'Moschino', 'Etro', 'Missoni', 'Pinko', 'Liu Jo', 'Guess', 'Michael Kors', 'Kate Spade', 'Coach', 'Tory Burch', 'Marc Jacobs', 'Ted Baker', 'Paul Smith', 'Vivienne Westwood', 'Superdry', 'Hackett', 'Gant', 'Scotch & Soda', 'Selected', 'S.Oliver', 'Tom Tailor', 'Esprit', 'Marc O\'Polo', 'Closed', 'Drykorn', 'Bogner', 'Peuterey', 'Lyle & Scott', 'Pringle', 'Sun68', 'Aritzia', 'Lululemon', 'Gymshark', 'Alo Yoga', 'Sweaty Betty', 'Vuori', 'Oakley', 'Ray-Ban', 'Maui Jim', 'Casio', 'G-Shock', 'Seiko', 'Rolex', 'Omega', 'Swatch', 'Daniel Wellington', 'Fossil', 'Pandora', 'Swarovski', 'Tiffany & Co.', 'Cartier', 'Thomas Sabo', 'Bulgari', 'Eastpak', 'Herschel', 'Jansport', 'Kånken', 'Longchamp', 'Rimowa', 'Samsonite', 'Tumi', 'Mammut', 'Jack Wolfskin', 'Vaude', 'Maier Sports', 'Schöffel', 'Odlo', 'Icebreaker', 'Smartwool', 'Falke', 'Happy Socks', 'Stance', 'Hanes', 'Fruit of the Loom', 'Gildan', 'Russell Athletic', 'Starter', 'Mitchell & Ness', 'New Era', 'Kangol', 'Stetson', 'Brixton', 'Rains', 'Hunter', 'Blundstone', 'Red Wing', 'Allen Edmonds', 'Church\'s', 'Tod\'s', 'Geox', 'Ecco', 'Gabor', 'Vagabond', 'Dune', 'Steve Madden', 'Public Desire', 'Boohoo', 'Shein', 'Pretty Little Thing', 'Fashion Nova', 'NA-KD', 'Nelly', 'Reserved', 'Cropp', 'House', 'Sinsay', 'Tally Weijl', 'Terranova', 'Orsay', 'Takko', 'KiK', 'Bonprix', 'Ernsting\'s Family', 'Wolford', 'Hunkemöller', 'Triumph', 'Schiesser', 'Sloggi', 'Calzedonia', 'Intimissimi', 'Victoria\'s Secret', 'Oysho', 'Nanushka', 'Ganni', 'Rotate', 'Cecilie Bahnsen', 'Samsøe Samsøe', 'Norse Projects', 'Wood Wood', 'Soulland', 'Han Kjøbenhavn', 'Daily Paper', 'Patta', 'Filling Pieces', 'Axel Arigato', 'Common Projects', 'Veja', 'Golden Goose', 'Autry', 'Karhu', 'Merrell', 'Teva', 'Keen', 'Sorel', 'Kickers', 'Pointer', 'Lonsdale', 'Ben Sherman', 'Farah', 'Gabicci', 'Sergio Tacchini', 'Hummel', 'Joma', 'Erima', 'Jako', 'Macron', 'Errea', 'Le Coq Sportif', 'Kappa Kontroll', 'Peak Performance', 'Tretorn', 'Sail Racing', 'Musto', 'Henri Lloyd', 'Gill', 'Quiksilver', 'Billabong', 'Volcom', 'Rip Curl', 'O\'Neill', 'Roxy', 'Element', 'Santa Cruz', 'Thrasher', 'Obey', 'Huf', 'Brain Dead', 'Polar Skate Co.', 'Hockey', 'Butter Goods', 'Pleasures', 'Cav Empt', 'Neighborhood', 'Wacko Maria', 'Sacai', 'Undercover', 'Junya Watanabe', 'Needles', 'Kapital', 'Beams', 'Nanamica', 'Snow Peak', 'Gramicci', 'Taion', 'Orslow'];
const brandKey = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
function levenshtein(a, b) {
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
// Vorschläge zu einer Eingabe: erst eigene und bekannte Marken, die passen, dann ähnliche (Tippfehler); `own` sind die schon benutzten Schreibweisen
function brandMatches(q, own = [], limit = 5) {
  const nq = brandKey(q);
  if (!nq) return [];
  const seen = new Set(), pool = [];
  for (const b of own) if (b && !seen.has(brandKey(b))) { seen.add(brandKey(b)); pool.push({ b, own: true }); }
  for (const b of KNOWN_BRANDS) if (!seen.has(brandKey(b))) { seen.add(brandKey(b)); pool.push({ b, own: false }); }
  const tol = nq.length <= 2 ? 0 : nq.length <= 4 ? 1 : 2;
  const scored = [];
  for (const { b, own: mine } of pool) {
    const nb = brandKey(b);
    const words = b.split(/[\s\-&]+/).map(brandKey).filter(Boolean);
    let s;
    if (nb === nq) s = 0;
    else if (nb.startsWith(nq)) s = 1;
    else if (words.some((w) => w.startsWith(nq))) s = 2;
    else if (nq.length >= 3 && nb.includes(nq)) s = 3;
    else if (tol) {
      const d = Math.min(levenshtein(nq, nb), levenshtein(nq, nb.slice(0, nq.length)), levenshtein(nq, nb.slice(0, nq.length + 1)));
      if (d <= tol) s = 4 + d;
    }
    if (s !== undefined) scored.push({ b, s, mine });
  }
  scored.sort((x, y) => x.s - y.s || (y.mine - x.mine) || x.b.length - y.b.length || x.b.localeCompare(y.b));
  return scored.slice(0, limit).map((x) => x.b);
}
// Steht eine bekannte oder schon benutzte Marke im Namen (als ganzes Wort), kommt genau eine Marke zurück (die längste), sonst null
function brandInName(name, own = []) {
  const words = String(name).split(/[^\p{L}\p{N}]+/u).map(brandKey).filter(Boolean);
  if (!words.length) return null;
  const text = ' ' + words.join(' ') + ' ';
  const seen = new Set(); let best = null;
  for (const b of [...own, ...KNOWN_BRANDS]) {
    if (!b) continue;
    const parts = String(b).split(/[\s\-&]+/).map(brandKey).filter(Boolean);
    const k = parts.join(' ');
    if (!k || k.replace(/ /g, '').length < 3 || seen.has(k)) continue;
    seen.add(k);
    if (text.includes(' ' + k + ' ') && (!best || k.length > best.k.length)) best = { b, k };
  }
  return best ? best.b : null;
}
// Hängt die Vorschlagsliste unter ein Markenfeld. Die Liste enthält immer auch „so lassen“ mit der eigenen Schreibweise.
// Ein angetippter Vorschlag meldet sich als „brandtake“; `when` schränkt ein, wann es Vorschläge gibt.
function brandSuggest(input, when) {
  if (!input) return;
  const list = document.createElement('div');
  list.className = 'brand-list';
  list.hidden = true;
  input.after(list);
  let accepted = null; // Schreibweise, die der Nutzer bestätigt hat: dazu erscheint keine Liste mehr
  const used = () => [...(typeof items !== 'undefined' ? items : [])].map((r) => r.brand).filter(Boolean);
  const hide = () => { list.hidden = true; list.replaceChildren(); };
  const take = (value) => { input.value = value; accepted = value; hide(); input.dispatchEvent(new Event('brandtake')); };
  const row = (label, value, cls) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'brand-opt' + (cls ? ' ' + cls : ''); b.textContent = label;
    b.onclick = () => take(value);
    list.appendChild(b);
  };
  const show = () => {
    const q = input.value.trim();
    hide();
    if (!q || q === accepted || (when && !when())) return;
    const found = brandMatches(q, used());
    if (found.includes(q)) return; // genau so geschrieben wie ein bekannter Name
    found.forEach((b) => row(b, b));
    row('„' + q + '“ so lassen', q, 'keep');
    list.hidden = false;
  };
  input.addEventListener('input', () => { accepted = null; show(); });
  input.addEventListener('focus', show);
  input.addEventListener('blur', hide);
  list.addEventListener('mousedown', (e) => e.preventDefault()); // Tippen auf einen Vorschlag nimmt dem Feld nicht den Fokus
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('autocorrect', 'off');
}

/* ---------- Größenvorschläge: scrollbare Liste (Kleidung, Schuhe, Hosen); eigene Eingabe bleibt möglich ---------- */
const SIZE_GROUPS = {
  Kleidung: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  Schuhe: Array.from({ length: 13 }, (_, i) => String(36 + i)),
  Hosen: Array.from({ length: 15 }, (_, i) => 'W' + (26 + i)),
  Einheitsgröße: ['One Size'],
};
// Je nach Kategorie nur die passenden Größen; ohne (bekannte) Kategorie die ganze Liste. Reihenfolge fest, One Size ganz unten.
const SIZE_BY_CATEGORY = {
  Jacken: ['Kleidung'], Pullover: ['Kleidung'], Shirts: ['Kleidung'],
  Hosen: ['Kleidung', 'Hosen'], // Jogger und Shorts gibt es oft in S bis XL
  Schuhe: ['Schuhe'],
  Caps: [], Gürtel: [], Taschen: [], Schmuck: [], // nur One Size
};
const sizeOrder = (category) => {
  const allowed = SIZE_BY_CATEGORY[category];
  return Object.keys(SIZE_GROUPS).filter((g) => !allowed || g === 'Einheitsgröße' || allowed.includes(g));
};
// Passende Größen zu einer Eingabe, gruppiert; ohne Eingabe die ganze Liste
function sizeMatches(q, category) {
  const nq = brandKey(q);
  return sizeOrder(category).map((g) => {
    const all = SIZE_GROUPS[g];
    const hit = !nq ? all : [...all.filter((s) => brandKey(s).startsWith(nq)), ...all.filter((s) => !brandKey(s).startsWith(nq) && brandKey(s).includes(nq))];
    return [g, hit];
  }).filter(([, hit]) => hit.length);
}
function sizeSuggest(input, categoryId) {
  if (!input) return;
  const list = document.createElement('div');
  list.className = 'brand-list size-list';
  list.hidden = true;
  input.after(list);
  let accepted = null;
  const hide = () => { list.hidden = true; list.replaceChildren(); };
  const take = (v) => { input.value = v; accepted = v; hide(); };
  const row = (label, value, cls) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'brand-opt' + (cls ? ' ' + cls : ''); b.textContent = label;
    b.onclick = () => take(value);
    list.appendChild(b);
  };
  const show = () => {
    const q = input.value.trim();
    hide();
    if (q && q === accepted) return;
    const groups = sizeMatches(q, categoryId && $(categoryId) ? $(categoryId).value : '');
    if (q && groups.some(([, hit]) => hit.includes(q))) return; // genau eine Größe aus der Liste
    for (const [g, hit] of groups) {
      const h = document.createElement('div');
      h.className = 'size-head'; h.textContent = g;
      list.appendChild(h);
      hit.forEach((s) => row(s, s));
    }
    if (q) row('„' + q + '“ so lassen', q, 'keep');
    if (!list.children.length) return;
    list.hidden = false;
  };
  input.addEventListener('input', () => { accepted = null; show(); });
  input.addEventListener('focus', show);
  input.addEventListener('blur', hide);
  list.addEventListener('mousedown', (e) => e.preventDefault());
  input.setAttribute('autocomplete', 'off');
}
