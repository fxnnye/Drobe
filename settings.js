// Farblexikon, Backup, Rechtliches, Konto löschen, Willkommen, Einstellungen (Teil der App, Reihenfolge siehe index.html)
/* ---------- Farblexikon ---------- */
state.colorCount = 2;
function renderColors() {
  const bar = $('colorFilter');
  bar.innerHTML = '';
  [2, 3].forEach((n) => {
    const b = document.createElement('button');
    b.className = 'chip' + (state.colorCount === n ? ' active' : '');
    b.textContent = n + ' Farben';
    b.onclick = () => { state.colorCount = n; renderColors(); };
    bar.appendChild(b);
  });
  const grid = $('colorGrid');
  grid.innerHTML = '';
  COLOR_COMBOS[state.colorCount].forEach((c) => {
    const el = document.createElement('div');
    el.className = 'combo';
    const pal = document.createElement('div');
    pal.className = 'palette';
    c.colors.forEach(([name, hex]) => {
      const s = document.createElement('div');
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      s.style.background = hex;
      s.style.color = (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#111' : '#fff'; // lesbare Schriftfarbe
      s.textContent = name;
      s.title = hex;
      pal.appendChild(s);
    });
    el.appendChild(pal);
    el.insertAdjacentHTML('beforeend', '<b></b><p></p>');
    el.querySelector('b').textContent = c.colors.map((x) => x[0]).join(' + ');
    el.querySelector('p').textContent = c.tip;
    grid.appendChild(el);
  });
}
renderColors();
$('colorsBtn').onclick = () => $('colorsDialog').showModal();
$('colorsClose').onclick = () => $('colorsDialog').close();

/* ---------- Backup ---------- */
const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});
const dataUrlToBlob = async (url) => (await fetch(url)).blob();

const backupDlg = $('backupDialog');
const settingsDlg = $('settingsDialog');
// Schließen mit kurzer Ausblend-Bewegung nach oben (auch beim Tipp daneben und mit Esc)
{
  const nativeClose = settingsDlg.close.bind(settingsDlg);
  settingsDlg.close = (v) => {
    if (!settingsDlg.open || settingsDlg.classList.contains('closing') || matchMedia('(prefers-reduced-motion: reduce), (max-width: 700px)').matches) return nativeClose(v); // am Handy schiebt start.js das Fenster nach unten weg
    settingsDlg.classList.add('closing');
    settingsDlg.addEventListener('animationend', (e) => { if (e.target !== settingsDlg) return; settingsDlg.classList.remove('closing'); nativeClose(v); }, { once: true });
  };
  settingsDlg.addEventListener('cancel', (e) => { e.preventDefault(); settingsDlg.close(); });
}
// Einstellungen: erst eine grobe Liste, ein Klick öffnet den jeweiligen Bereich im selben Fenster
function showSetPanel(name) {
  document.querySelectorAll('.set-panel').forEach((p) => { p.hidden = p.dataset.panel !== name; });
  const panel = document.querySelector(`.set-panel[data-panel="${name}"]`);
  $('setTitle').textContent = name === 'main' ? 'Einstellungen' : panel.dataset.title;
  $('setBack').hidden = name === 'main';
}
document.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => showSetPanel(b.dataset.open); });
$('setBack').onclick = () => showSetPanel('main');
// Hilfetexte stehen nur einmal in hilfe.html; hier wird der passende Abschnitt ins Fenster geholt
function helpSection(html, id) {
  const sec = new DOMParser().parseFromString(html, 'text/html').getElementById(id);
  if (!sec) return null;
  const title = sec.querySelector('h2').textContent;
  sec.querySelector('h2').remove();
  // Verweise auf Rechtstexte öffnen das Fenster in der App statt einer anderen Seite
  const LEGAL = { 'agb.html': 'nutzung', 'impressum.html': 'impressum', 'datenschutz.html': 'datenschutz' };
  sec.querySelectorAll('a').forEach((a) => { const page = LEGAL[a.getAttribute('href')]; if (page) { a.dataset.legal = page; a.setAttribute('href', '#'); } });
  return { title, nodes: [...sec.childNodes] };
}
async function openHelp(id, label) {
  const box = $('helpBody');
  document.querySelector('.set-panel[data-panel=help]').dataset.title = label;
  box.textContent = '…';
  showSetPanel('help');
  try {
    const res = await fetch('hilfe.html');
    const part = res.ok && helpSection(await res.text(), id);
    if (!part) throw new Error('Hilfe');
    box.replaceChildren(...part.nodes);
  } catch (e) {
    box.textContent = 'Die Hilfe konnte nicht geladen werden. Prüfe deine Verbindung und versuche es noch einmal.';
  }
}
document.querySelectorAll('[data-help]').forEach((b) => { b.onclick = () => openHelp(b.dataset.help, b.textContent.trim()); });
document.querySelector('[data-open=push]').addEventListener('click', () => Push.openPanel());
// Computer: Knopf oben rechts in der Kopfzeile; Handy: neben „Bearbeiten“
{
  const mq = matchMedia('(min-width: 701px)');
  const place = () => (mq.matches ? document.querySelector('header.top') : document.querySelector('.me-head')).append($('menuBtn'));
  place(); mq.addEventListener('change', place);
}
$('menuBtn').onclick = () => { showSetPanel('main'); settingsDlg.showModal(); };
$('settingsClose').onclick = () => settingsDlg.close();
$('backupOpen').onclick = () => {
  settingsDlg.close();
  $('backupInfo').textContent = `Aktuell gespeichert: ${items.length} Teile, ${outfits.length} Outfits.`;
  backupDlg.showModal();
};

/* ---------- Rechtliches ---------- */
const legalDlg = $('legalDialog');
function showLegal(page) {
  document.querySelectorAll('[data-legal-page]').forEach((p) => { p.hidden = p.dataset.legalPage !== page; });
  document.querySelectorAll('#legalTabs .chip').forEach((c) => c.classList.toggle('active', c.dataset.legalTab === page));
  $('legalBody').scrollTop = 0;
  if (!legalDlg.open) legalDlg.showModal();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-legal]');
  if (!a) return;
  e.preventDefault();
  showLegal(a.dataset.legal);
});
document.querySelectorAll('#legalTabs .chip').forEach((c) => { c.onclick = () => showLegal(c.dataset.legalTab); });
$('legalClose').onclick = () => legalDlg.close();

/* ---------- Konto löschen ---------- */
$('delName').oninput = () => { $('delGo').disabled = $('delName').value.trim().toLowerCase() !== ((Cloud.user() || {}).name || '\0'); };
document.querySelector('[data-open=delete]').addEventListener('click', () => { $('delName').value = ''; $('delGo').disabled = true; $('delMsg').textContent = ''; });
$('delGo').onclick = async () => {
  const msg = $('delMsg');
  msg.className = 'pw-msg err';
  msg.textContent = '';
  $('delGo').disabled = true;
  try {
    await Cloud.deleteAccount();
  } catch (e) {
    console.error(e);
    msg.textContent = (e && e.message) || 'Das hat nicht geklappt. Dein Konto ist unverändert.';
    $('delGo').disabled = false;
  }
};

/* ---------- Willkommen (nur beim ersten Start ohne Inhalte) ---------- */
function maybeWelcome() {
  try {
    if (localStorage.getItem('jawnz-welcomed') || items.length || outfits.length) return;
    $('welcomeDialog').showModal();
  } catch (e) { /* ohne Speicher: kein Willkommen */ }
}
/* Egal wie geschlossen (Los geht's, X, Esc): nicht nochmal zeigen, im Feed bleiben */
$('welcomeDialog').addEventListener('close', () => {
  try { localStorage.setItem('jawnz-welcomed', '1'); } catch (e) { /* dann erscheint es nochmal */ }
});
$('welcomeGo').onclick = () => $('welcomeDialog').close();
$('welcomeX').onclick = () => $('welcomeDialog').close();

/* ---------- Erscheinungsbild ---------- */
function applyTheme(mode) {
  const root = document.documentElement;
  if (mode === 'light' || mode === 'dark') root.dataset.theme = mode; else delete root.dataset.theme;
  document.querySelectorAll('#themeChips .chip').forEach((c) => c.classList.toggle('active', c.dataset.theme === (mode === 'light' || mode === 'dark' ? mode : 'system')));
  const dark = mode === 'dark' || (mode !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]').content = dark ? '#121212' : '#ffffff';
  // iOS-App: Uhrzeit und Akku müssen zur Farbe der App passen, nicht zum Dunkelmodus des iPhones (sonst legt iOS oben einen dunklen Verlauf darüber)
  try { window.webkit.messageHandlers.jawnzPush.postMessage({ cmd: 'theme', mode: root.dataset.theme || '' }); } catch (e) { /* nur in der iOS-App */ }
}
let themeMode = 'system';
try { themeMode = localStorage.getItem('jawnz-theme') || 'system'; } catch (e) { /* ohne Speicher: automatisch */ }
applyTheme(themeMode);
document.querySelectorAll('#themeChips .chip').forEach((c) => {
  c.onclick = () => {
    themeMode = c.dataset.theme;
    try { localStorage.setItem('jawnz-theme', themeMode); } catch (e) { /* gilt dann nur bis zum Neuladen */ }
    applyTheme(themeMode);
  };
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(themeMode));

/* ---------- Sprache (Liste und Umschalter stehen in i18n.js) ---------- */
document.querySelectorAll('#langChips .chip').forEach((c) => {
  c.classList.toggle('active', c.dataset.lang === LANG);
  c.onclick = () => { if (c.dataset.lang !== LANG) setLang(c.dataset.lang); };
});
// Nur im Browser sitzt die Sprachwahl auch oben in der Kopfzeile, nicht in der iPhone-App und nicht in der installierten Web-App
const inApp = (w = window) => !!w.Capacitor || w.navigator.standalone === true || w.matchMedia('(display-mode: standalone)').matches;
{
  const sel = $('webLangSelect');
  for (const [code, name] of Object.entries(LANGS)) sel.append(new Option(name, code));
  sel.value = LANG;
  $('webLangCode').textContent = LANG.toUpperCase();
  sel.addEventListener('change', () => { if (sel.value !== LANG) setLang(sel.value); });
  $('webLang').hidden = inApp();
}
$('backupClose').onclick = () => backupDlg.close();

$('backupExport').onclick = async () => {
  if (!items.length && !outfits.length) return toast('Es gibt noch nichts zu sichern');
  const btn = $('backupExport');
  btn.disabled = true;
  try {
    const data = {
      app: 'kleiderschrank', version: 2, exported: new Date().toISOString(),
      items: await Promise.all(items.map(async (i) => ({
        id: i.id, name: i.name, category: i.category, created: i.created, scale: i.scale, note: i.note, image: await blobToDataUrl(i.blob),
        ...cleanDetails(i, 'items'),
        source: i.source ? await blobToDataUrl(i.source) : undefined, srcBox: i.source ? i.srcBox : undefined,
        extras: i.extras && i.extras.length ? await Promise.all(i.extras.map(blobToDataUrl)) : undefined,
      }))),
      outfits: await Promise.all(outfits.map(async (o) => ({
        id: o.id, name: o.name, layers: o.layers, bg: o.bg || '#ffffff', created: o.created, thumb: await blobToDataUrl(o.thumb),
        ...cleanDetails(o, 'outfits'),
      }))),
    };
    const file = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = `kleiderschrank-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Backup gespeichert');
  } catch (e) {
    console.error(e);
    toast('Backup fehlgeschlagen');
  } finally {
    btn.disabled = false;
  }
};

const num = (v) => typeof v === 'number' && Number.isFinite(v);
async function importBackup(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
    if (data.app !== 'kleiderschrank' || !Array.isArray(data.items) || !Array.isArray(data.outfits)) throw new Error('format');
  } catch (e) {
    return toast('Das ist keine gültige Backup-Datei');
  }
  const haveItems = new Set(items.map((i) => i.id));
  const haveOutfits = new Set(outfits.map((o) => o.id));
  let addedItems = 0, addedOutfits = 0;
  for (const i of data.items) {
    if (typeof i.id !== 'string' || haveItems.has(i.id) || typeof i.image !== 'string' || !i.image.startsWith('data:image/')) continue;
    const category = CATEGORIES.includes(i.category) ? i.category : (LEGACY[i.category] || 'Shirts');
    const rec = {
      id: i.id, name: String(i.name || 'Neues Teil').slice(0, 60), category,
      blob: await dataUrlToBlob(i.image), created: num(i.created) ? i.created : Date.now(),
    };
    if (num(i.scale) && i.scale >= 0.3 && i.scale <= 3 && i.scale !== 1) rec.scale = i.scale;
    if (typeof i.note === 'string' && i.note.trim()) rec.note = i.note.trim().slice(0, 120);
    Object.assign(rec, cleanDetails(i, 'items'));
    if (typeof i.source === 'string' && i.source.startsWith('data:image/') && i.srcBox && num(i.srcBox.x) && num(i.srcBox.y)) {
      rec.source = await dataUrlToBlob(i.source);
      rec.srcBox = { x: i.srcBox.x, y: i.srcBox.y };
    }
    if (Array.isArray(i.extras)) {
      const more = i.extras.filter((x) => typeof x === 'string' && x.startsWith('data:image/')).slice(0, MAX_EXTRAS);
      if (more.length) rec.extras = await Promise.all(more.map(dataUrlToBlob));
    }
    await dbPut('items', rec);
    items.push(rec);
    addedItems++;
  }
  for (const o of data.outfits) {
    if (typeof o.id !== 'string' || haveOutfits.has(o.id) || typeof o.thumb !== 'string' || !o.thumb.startsWith('data:image/')) continue;
    const layers = (Array.isArray(o.layers) ? o.layers : [])
      .filter((l) => typeof l.itemId === 'string' && num(l.x) && num(l.y) && num(l.w))
      .map(({ itemId, x, y, w, rot }) => ({ itemId, x, y, w, rot: num(rot) ? rot : 0 }));
    const rec = {
      id: o.id, name: String(o.name || 'Outfit').slice(0, 60), layers,
      bg: /^#[0-9a-f]{6}$/i.test(o.bg) ? o.bg : '#ffffff',
      thumb: await dataUrlToBlob(o.thumb), created: num(o.created) ? o.created : Date.now(),
      ...cleanDetails(o, 'outfits'),
    };
    await dbPut('outfits', rec);
    outfits.push(rec);
    addedOutfits++;
  }
  items.sort((a, b) => a.created - b.created);
  renderCloset(); renderOutfits(); renderPicker();
  $('backupInfo').textContent = `Aktuell gespeichert: ${items.length} Teile, ${outfits.length} Outfits.`;
  toast(addedItems || addedOutfits
    ? `${addedItems} Teile und ${addedOutfits} Outfits hinzugefügt`
    : 'Alles aus dem Backup war schon vorhanden');
}
$('backupFile').addEventListener('change', (e) => { if (e.target.files[0]) importBackup(e.target.files[0]); e.target.value = ''; });
const drop = $('backupDrop');
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => { if (e.dataTransfer.files[0]) importBackup(e.dataTransfer.files[0]); });

/* ---------- Mitteilungen (Push) ----------
   Die iOS-Hülle (ios-app/…/AppDelegate.swift) liefert die Geräte-Kennung und den Stand der Erlaubnis über window.JawnzPush;
   die Kennung geht an die Datenbank (push_register), von dort schickt die Edge Function push-send die Mitteilungen über Apple. */
const Push = (() => {
  const bridge = () => window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.jawnzPush;
  const post = (cmd, extra) => { const b = bridge(); if (b) { try { b.postMessage(Object.assign({ cmd }, extra || {})); } catch (e) { /* egal */ } } };
  const KEY = 'jawnz-push-token', ASKED = 'jawnz-push-asked';
  let status = 'unknown', token = null, env = 'production';
  const store = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* egal */ } };
  const load = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  async function register() {
    const sb = Cloud.client();
    if (!token || !sb || !Cloud.user()) return;
    try { await sb.rpc('push_register', { p_token: token, p_env: env }); } catch (e) { /* beim nächsten Start wieder */ }
  }
  function paintState() {
    const box = $('pushState'), text = $('pushStateText'), btn = $('pushEnable');
    if (!bridge()) { box.hidden = true; $('pushWebHint').hidden = false; return; }
    $('pushWebHint').hidden = true;
    box.hidden = false;
    btn.hidden = status !== 'notDetermined' && status !== 'denied';
    if (status === 'authorized') text.textContent = 'Mitteilungen sind auf diesem iPhone an.';
    else if (status === 'denied') { text.textContent = 'Mitteilungen sind für JAWNZ ausgeschaltet. Du kannst sie in den iPhone-Einstellungen unter Mitteilungen → JAWNZ wieder erlauben.'; btn.hidden = true; }
    else if (status === 'notDetermined') text.textContent = 'Erlaube Mitteilungen, damit du nichts verpasst.';
    else text.textContent = '';
  }
  async function loadPrefs() {
    const sb = Cloud.client();
    document.querySelectorAll('[data-push]').forEach((c) => { c.disabled = true; });
    if (!sb || !Cloud.user()) return;
    try {
      const { data, error } = await sb.rpc('push_prefs_get');
      if (error) throw error;
      document.querySelectorAll('[data-push]').forEach((c) => { c.checked = data[c.dataset.push] !== false; c.disabled = false; });
      $('pushMsg').textContent = '';
    } catch (e) { $('pushMsg').textContent = 'Die Einstellungen konnten nicht geladen werden.'; }
  }
  document.querySelectorAll('[data-push]').forEach((c) => {
    c.onchange = async () => {
      const sb = Cloud.client();
      try {
        const { error } = await sb.rpc('push_prefs_set', { p_kind: c.dataset.push, p_on: c.checked });
        if (error) throw error;
        $('pushMsg').textContent = '';
      } catch (e) { c.checked = !c.checked; $('pushMsg').textContent = 'Das hat nicht geklappt.'; }
    };
  });
  $('pushEnable').onclick = () => { store(ASKED, '1'); post('enable'); };
  // Antworten der App-Hülle
  window.JawnzPush = {
    onToken(t, e) { token = t; env = e || 'production'; store(KEY, t); register(); },
    onStatus(s) { status = s; paintState(); },
    onError() { /* z. B. im Simulator ohne Zertifikat: still ignorieren */ },
    onOpen(link) {
      link = String(link || 'messages');
      if (link.startsWith('#/')) location.hash = link;
      else if (typeof showView === 'function') showView('messages');
    },
  };
  return {
    // Nach der Anmeldung: Stand abfragen, Kennung melden; beim allerersten Mal einmal um Erlaubnis bitten
    start() {
      if (!bridge()) return;
      post('ready');
      post('register');
      if (!load(ASKED)) setTimeout(() => { if (status === 'notDetermined') { store(ASKED, '1'); post('enable'); } }, 4000);
    },
    openPanel() { paintState(); post('status'); loadPrefs(); },
    // Beim Abmelden: dieses Gerät von diesem Konto lösen, damit keine fremden Mitteilungen ankommen
    async unregister() {
      const sb = Cloud.client(), t = token || load(KEY);
      if (!sb || !t) return;
      try { await Promise.race([sb.rpc('push_unregister', { p_token: t }), new Promise((r) => setTimeout(r, 2500))]); } catch (e) { /* egal */ }
    },
    setBadge(n) { post('badge', { count: n }); },
  };
})();
