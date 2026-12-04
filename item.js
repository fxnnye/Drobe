// Teil bearbeiten (Teil der App, Reihenfolge siehe index.html)
/* Teil bearbeiten */
const dlg = $('itemDialog');
$('itScale').oninput = (e) => { $('itScaleVal').textContent = e.target.value + ' %'; };

// Reiter beim Bearbeiten: 'info' (Angaben), 'vis' (Sichtbarkeit und Preis), 'photo' (Foto bearbeiten)
function setItemTab(tab) {
  if (tab !== 'photo' && dlg.classList.contains('tooling')) stopDraw(); // Radierer und Einzeichnen gehören zum Foto
  for (const p of dlg.querySelectorAll('.it-panel')) p.hidden = p.dataset.panel !== tab;
  for (const b of $('itTabs').children) { const on = b.dataset.tab === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); }
  dlg.classList.toggle('editing', tab === 'photo'); // beim Foto bleibt die Vorschau groß (am Computer auch beim Scrollen oben)
  dlg.classList.remove('turning');
}
$('itTabs').addEventListener('click', (e) => { const b = e.target.closest('.it-tab'); if (b) { setItemTab(b.dataset.tab); dlg.scrollTop = 0; } });
// Handy: Solange man an den Dreh-Reglern ist, bleibt das Foto oben stehen (außer es würde die Regler verdecken); die nächste Berührung woanders löst es wieder
dlg.addEventListener('pointerdown', (e) => {
  const row = e.target.closest('.rotate'), box = dlg.querySelector('.up-preview');
  dlg.classList.toggle('turning', !!row && row.getBoundingClientRect().top - dlg.getBoundingClientRect().top > box.offsetHeight);
});

// Titelbild ersetzen: neues Bild an die Stelle des alten setzen; Name, Kategorie und Angaben bleiben, Werkzeuge starten von vorn.
// Wie beim Hinzufügen wird der Hintergrund sofort entfernt.
$('itReplace').onclick = () => $('itReplaceFile').click();
$('itReplaceFile').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || !f.type.startsWith('image/') || !itCur || itCur.busy || itCur.queue > 0) return;
  try {
    const orig = await shrink(f);
    if (!itCur) return; // Dialog wurde inzwischen geschlossen
    if (itCur.url) URL.revokeObjectURL(itCur.url);
    itCur = { orig, src: orig, pendingBox: null, hadSource: false, cut: null, useCut: false, busy: false, url: null, angle: 0, history: [], erased: false, replaced: true, extras: itCur.extras, extrasChanged: itCur.extrasChanged };
    $('itAngle').value = 0;
    stopDraw();
    doRemoveBg(ctxIt);
  } catch (err) {
    console.error(err);
    toast('Konnte das Foto nicht laden');
  }
};

// Weitere Fotos: dazunehmen, entfernen oder eines zum Titelbild machen. Gespeichert wird erst mit „Speichern“.
function refreshItemPhoto() {
  const u = itCur;
  if (!u) return;
  renderTools(u, ctxIt);
  const locked = u.busy || u.queue > 0 || !!u.loading;
  $('itemSave').disabled = locked || (u.replaced && !u.cleared); // ein neues Titelbild nie mit Hintergrund speichern
  photoRow($('itPhotos'), [
    { blob: u.useCut ? u.cut : u.orig, label: 'Titelbild', on: true },
    ...u.extras.map((blob, i) => ({
      blob,
      pick: locked ? null : () => { stopDraw(); swapCover(u, i); u.replaced = true; u.extrasChanged = true; $('itAngle').value = 0; doRemoveBg(ctxIt); },
      remove: locked ? null : () => { u.extras.splice(i, 1); u.extrasChanged = true; refreshItemPhoto(); },
    })),
  ], u.extras.length < MAX_EXTRAS && !locked ? () => $('itMoreFile').click() : null);
}
$('itMoreFile').onchange = async (e) => {
  const files = [...e.target.files].filter((f) => f.type.startsWith('image/'));
  e.target.value = '';
  const u = itCur;
  if (!u || !files.length) return;
  u.loading = true; refreshItemPhoto();
  for (const f of files) {
    if (u.extras.length >= MAX_EXTRAS) { toast(`Höchstens ${MAX_EXTRAS + 1} Fotos je Teil`); break; }
    try { u.extras.push(await shrink(f)); u.extrasChanged = true; } catch (err) { console.error(err); toast('Konnte das Foto nicht laden'); }
    if (itCur !== u) break;
  }
  u.loading = false;
  // inzwischen wurde das Titelbild ersetzt: die Liste gehört jetzt zum neuen Stand
  if (itCur && itCur.extras === u.extras) { itCur.extrasChanged = itCur.extrasChanged || u.extrasChanged; refreshItemPhoto(); }
};
// Ansicht: die weiteren Fotos als Leiste unter dem Titelbild, antippen zeigt sie groß
function showPhotos(it, on = 0) {
  const row = $('itViewPhotos'), more = it.extras || [];
  row.hidden = !more.length;
  if (!more.length) return photoRow(row, []);
  const all = [{ src: urlFor(it) }, ...more.map((blob) => ({ blob }))];
  photoRow(row, all.map((p, i) => ({ ...p, on: i === on, pick: () => {
    setZoom(1);
    showPhotos(it, i);
    const img = $('itemPreview');
    if (itCur) itCur.seq = (itCur.seq || 0) + 1; // eine noch laufende Vorschau darf die Wahl nicht überschreiben
    img.src = row.querySelectorAll('img')[i].src;
    img.classList.toggle('plain', i > 0); // echte Fotos werden nicht eingefärbt
  } })));
}

// Größenregler im Teil-Dialog: Schuhe dürfen größer eingestellt werden als alles andere
const scaleMax = (category) => (category === 'Schuhe' ? 200 : 150);
$('itemCategory').addEventListener('change', () => {
  const max = scaleMax($('itemCategory').value);
  $('itScale').max = max;
  if (+$('itScale').value > max) $('itScale').value = max;
  $('itScaleVal').textContent = $('itScale').value + ' %';
});

// Ansicht wie bei anderen Nutzern; erst „Bearbeiten“ zeigt die Felder
function setViewing(on) { dlg.classList.toggle('viewing', on); }
function buildItemView(it) {
  const v = $('itView');
  v.replaceChildren();
  const h = document.createElement('h2'); h.className = 'item-name'; h.textContent = it.name || 'Teil'; if (it.name) h.setAttribute('data-no-i18n', ''); v.append(h);
  if (it.price != null) { const p = document.createElement('p'); p.className = 'item-price'; p.textContent = Number(it.price).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }); v.append(p); }
  const dl = document.createElement('dl'); dl.className = 'item-facts';
  for (const [k, val] of [['Marke', it.brand], ['Größe', it.size], ['Zustand', it.cond], ['Farbe', it.color], ['Kategorie', it.category], ['Seltenheit', it.rarity && it.rarity !== 'Alltag' ? it.rarity : ''], ['Artikelnummer', it.sku], ['Sichtbarkeit', VIS.items[visOf(it)]]]) {
    if (!val) continue;
    const row = document.createElement('div'); row.className = 'item-fact';
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = val;
    if (k === 'Farbe') colorValue(dd, it);
    row.append(dt, dd); dl.append(row);
  }
  v.append(dl);
  if (it.note) v.append(noteBlock(it.note));
  if (Array.isArray(it.history) && it.history.length) v.append(ownHistory(it));
  const me = Cloud.user();
  if (me && visOf(it) !== 'private') v.insertBefore(itemStatsBox(me.name, it.id, true), dl); // Likes und Aufrufe
  if (me) v.append(commentsBox(me.name, it.id));
}
// Verlauf: wer das Teil vor mir hatte (bei gekauften Teilen)
function ownHistory(it) {
  const box = document.createElement('div'); box.className = 'item-history';
  const h = document.createElement('h3'); h.textContent = 'Verlauf'; box.append(h);
  const ul = document.createElement('ul');
  const day = (t) => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  for (const e of it.history) {
    const li = document.createElement('li');
    li.textContent = '@' + (e.user || '?') + (e.at ? ' · bis ' + day(e.at) : '');
    ul.append(li);
  }
  const li = document.createElement('li'); li.textContent = 'Du' + (it.bought ? ' · seit ' + day(it.bought) : '');
  ul.append(li);
  box.append(ul);
  return box;
}
$('itEditStart').onclick = () => {
  setViewing(false);
  $('itemPreview').classList.remove('plain');
  refreshItemPhoto(); // zeigt wieder das Titelbild
  setItemTab('info');
  dlg.scrollTop = 0;
  if (matchMedia('(pointer: fine)').matches) $('itemName').focus({ preventScroll: true }); // am Handy würde sofort die Tastatur alles verdecken
};
function openItemDialog(it) {
  state.editingItem = it;
  stopDraw();
  activeCtx = ctxIt;
  // Bildzustand fürs Bearbeiten: startet mit dem gespeicherten Bild, gespeichert wird nur bei Änderungen
  itCur = { orig: it.blob, src: it.source || it.blob, pendingBox: it.source ? it.srcBox : null, hadSource: false, cut: null, useCut: false, busy: false, url: null, angle: 0, history: [], erased: false, extras: [...(it.extras || [])], extrasChanged: false };
  $('itAngle').value = 0;
  $('itemCategory').value = it.category;
  $('itScale').max = scaleMax(it.category);
  $('itScale').value = Math.round((it.scale || 1) * 100);
  $('itScaleVal').textContent = $('itScale').value + ' %';
  setItemTab('info');
  $('itemPreview').src = urlFor(it);
  $('itemPreview').classList.remove('plain');
  refreshItemPhoto();
  showPhotos(it);
  $('itemName').value = it.name;
  $('itemNote').value = it.note || '';
  fillDetails('itd', it);
  $('itSimilarBox').replaceChildren();
  buildItemView(it);
  setViewing(true);
  dlg.showModal();
  growIn(dlg);
}
$('itemForm').addEventListener('submit', async (e) => {
  if (e.submitter && e.submitter.value === 'save') {
    const it = state.editingItem;
    const prevColor = it.color, prevAuto = !!it.hex && !it.pick; // hex ohne pick: automatisch erkannte Farbe
    if (!readDetails('itd', 'items', it)) { setItemTab('vis'); return e.preventDefault(); } // Preis falsch: Dialog bleibt offen und zeigt das Feld
    it.name = $('itemName').value.trim() || it.name;
    it.category = $('itemCategory').value;
    const note = $('itemNote').value.trim();
    if (note) it.note = note; else delete it.note;
    const scale = +$('itScale').value / 100;
    if (scale === 1) delete it.scale; else it.scale = scale;
    const u = itCur;
    if (u && upEdited(u)) { // bearbeitetes Bild dauerhaft übernehmen
      const res = await upResult(u);
      it.blob = await toStore(res.blob);
      delete it.emb; // Bild geändert: Vektor neu berechnen
      if (!it.pick && it.color === prevColor && (prevAuto || !prevColor)) { const c = await detectColor(it.blob); if (c) applyColor(it, c); else { delete it.color; delete it.hex; } } // Farbe nur neu, wenn sie nicht von Hand geändert wurde
      if (res.source) { it.source = await toStore(res.source); it.srcBox = res.srcBox; } else { delete it.source; delete it.srcBox; }
      renewUrl(it.id);
      aspects.delete(it.id);
    }
    if (u && u.extrasChanged) {
      const more = [];
      for (const x of u.extras) more.push(await toStore(x));
      it.extras = more;
    }
    await dbPut('items', it);
    renderCloset();
    renderPicker();
    renderStage();
    if (typeof Profile !== 'undefined') Profile.refreshOwnItem();
  }
});
dlg.addEventListener('close', () => {
  stopDraw();
  if (itCur && itCur.url) URL.revokeObjectURL(itCur.url);
  itCur = null;
  photoRow($('itPhotos'), []);
  photoRow($('itViewPhotos'), []);
  activeCtx = ctxUp; // die Werkzeuge auf der Hinzufügen-Seite gelten wieder
});
// Teil endgültig entfernen: Datenbank, Bild-Zwischenspeicher und Outfits (Aufrufer zeichnet danach neu)
async function dropItem(it) {
  await dbDel('items', it.id);
  items = items.filter((i) => i.id !== it.id);
  URL.revokeObjectURL(urls.get(it.id));
  urls.delete(it.id);
  aspects.delete(it.id);
  state.outfit.layers = state.outfit.layers.filter((l) => l.itemId !== it.id);
}
$('itemDelete').addEventListener('click', async () => {
  const it = state.editingItem;
  const used = outfits.filter((o) => o.layers.some((l) => l.itemId === it.id)).length;
  const msg = used
    ? `„${it.name}" wird in ${used} Outfit(s) verwendet und verschwindet dort. Trotzdem löschen?`
    : `„${it.name}" löschen?`;
  if (!(await askConfirm(msg))) return;
  await dropItem(it);
  dlg.close();
  renderCloset();
  renderOutfits();
  if (typeof Profile !== 'undefined') Profile.refreshOwnItem();
});
