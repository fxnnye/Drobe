// Öffentliche Profile: Ansicht für Gäste und Besucher (#/u/<name>), Vorschau des eigenen Profils.
// Besucher bekommen Daten nur über die Funktion `public_profile` auf dem Server (siehe supabase-phase3.sql):
// Was nicht öffentlich ist, wird dort gar nicht erst ausgeliefert. Dieser Code zeigt nur an, was zurückkommt.
const Profile = (() => {
  const parseHash = () => { const m = /^#\/u\/([a-z0-9._-]{3,20})$/i.exec(location.hash); return m ? m[1].toLowerCase() : null; };
  const parseItemHash = () => { const m = /^#\/i\/([a-z0-9._-]{3,20})\/([A-Za-z0-9_-]{1,40})(?:\/k\/([A-Za-z0-9-]{1,40}))?$/.exec(location.hash); return m ? { name: m[1].toLowerCase(), id: m[2], comment: m[3] } : null; }; // „/k/…“: Link auf einen Kommentar
  const parseOutfitHash = () => { const m = /^#\/o\/([a-z0-9._-]{3,20})\/([A-Za-z0-9_-]{1,40})$/.exec(location.hash); return m ? { name: m[1].toLowerCase(), id: m[2] } : null; };
  const parseBrandHash = () => { const m = /^#\/m\/([^/]{1,200})$/.exec(location.hash); try { return m ? decodeURIComponent(m[1]).trim().slice(0, 40) || null : null; } catch (e) { return null; } };
  const parseMineHash = () => { const m = /^#\/t\/([A-Za-z0-9_-]{1,40})$/.exec(location.hash); return m ? m[1] : null; }; // eigenes Teil (nur Handy)
  const brandLink = (name) => '#/m/' + encodeURIComponent(name);
  const outfitLink = (name, id) => '#/o/' + name + '/' + id;
  const itemLink = (name, id) => '#/i/' + name + '/' + id;
  const profileLink = (name) => shareBase() + '#/u/' + name;
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text; // immer textContent: Inhalte anderer Nutzer sind nie HTML
    return e;
  };
  const body = document.body;
  let viewing = false;
  let started = false;

  /* ---------- Öffentliche Ansicht ---------- */
  async function signedUrls(sb, paths) {
    const out = {};
    for (let attempt = 0; attempt < 3; attempt++) { // fehlende Links (kurzer Netzfehler) werden noch zweimal angefragt
      const todo = [...new Set(paths)].filter((x) => x && !out[x]);
      if (!todo.length) break;
      if (attempt) await new Promise((r) => setTimeout(r, 600 * attempt));
      for (let i = 0; i < todo.length; i += 200) {
        try {
          const { data } = await sb.storage.from('images').createSignedUrls(todo.slice(i, i + 200), 3600);
          for (const r of data || []) if (r.signedUrl) out[r.path] = r.signedUrl;
        } catch (e) { /* nächster Versuch */ }
      }
    }
    for (const p of paths) if (p && !out[p]) out[p] = emptyLink('images', p); // die Bild-Absicherung holt ihn später
    return out;
  }
  // Raster und Feed laden die kleine Vorschau (…-t); gibt es sie noch nicht, kommt das große Bild
  async function thumbUrls(sb, paths) {
    const out = {};
    const uniq = [...new Set(paths)].filter(Boolean);
    for (let i = 0; i < uniq.length; i += 200) {
      try {
        const part = uniq.slice(i, i + 200);
        const { data } = await sb.storage.from('images').createSignedUrls(part.map((x) => x + '-t'), 3600);
        for (const r of data || []) if (r.signedUrl && r.path) out[r.path.slice(0, -2)] = r.signedUrl;
      } catch (e) { /* dann das große Bild */ }
    }
    const rest = uniq.filter((x) => !out[x]);
    if (rest.length) Object.assign(out, await signedUrls(sb, rest));
    return out;
  }
  // Weitere Fotos eines Teils („…-p1“ bis „…-p7“): es zeigt sich nur, wofür der Speicher einen Link ausstellt, also was es gibt und was man sehen darf
  async function extraUrls(sb, path) {
    try {
      const paths = Array.from({ length: MAX_EXTRAS }, (_, i) => `${path}-p${i + 1}`);
      const { data } = await sb.storage.from('images').createSignedUrls(paths, 3600);
      const by = new Map((data || []).filter((r) => r.signedUrl).map((r) => [r.path, r.signedUrl]));
      const out = [];
      for (const p of paths) { if (!by.has(p)) break; out.push(by.get(p)); }
      return out;
    } catch (e) { return []; }
  }
  const money = (n) => Number(n).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  const raw = (node) => { node.setAttribute('data-no-i18n', ''); return node; }; // Namen und Texte von Leuten nie übersetzen

  // Kompakte Karte für „Teile in diesem Outfit“ (am Handy als Zeile); überall sonst steht die Feed-Karte
  function card(rec, urls, open) {
    const c = el('div', 'card');
    const img = el('button', 'img');
    img.type = 'button';
    img.onclick = open;
    img.setAttribute('aria-label', (rec.name || 'Teil') + ' ansehen');
    if (urls[rec.path]) { const i = el('img'); i.alt = ''; i.loading = 'lazy'; i.decoding = 'async'; i.dataset.cat = rec.category || ''; i.src = urls[rec.path]; img.append(i); }
    const meta = el('div', 'meta');
    meta.append(raw(el('b', null, rec.name || '')));
    const sub = [rec.brand, rec.size].filter(Boolean).join(' · ');
    if (sub) meta.append(el('span', null, sub));
    if (rec.vis === 'sale' && rec.price != null) meta.append(el('b', 'feed-price', money(rec.price)));
    c.append(img, meta);
    return c;
  }
  function section(title, cards, cls) {
    const s = el('div', 'pub-section');
    s.append(el('h3', null, title));
    const g = el('div', 'grid' + (cls ? ' ' + cls : ''));
    g.append(...cards);
    s.append(g);
    return s;
  }

  // Hinweis in der öffentlichen Ansicht: Ladeanzeige, Fehler mit „Nochmal versuchen“ oder schlichter Text
  function message(box, text, opts = {}) {
    box.querySelector('.pub-msg')?.remove();
    if (opts.loading && !opts.skel) { const l = el('div', 'loading pub-msg'); l.setAttribute('role', 'status'); l.append(el('span', 'spinner'), el('span', null, text)); return box.append(l); }
    if (opts.loading) { const l = el('div', 'pub-skel pub-msg'); l.setAttribute('role', 'status'); l.setAttribute('aria-label', text); l.innerHTML = '<div class="skeleton sk-head"></div><div class="skeleton line"></div><div class="skeleton line short"></div><div class="sk-grid"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>'; return box.append(l); }
    if (opts.retry) { const n = el('div', 'notice error pub-msg'); n.setAttribute('role', 'alert'); n.append(el('p', null, text)); const b = el('button', 'btn', 'Nochmal versuchen'); b.type = 'button'; b.onclick = opts.retry; n.append(b); return box.append(n); }
    box.append(el('p', 'muted pub-msg', text));
  }

  async function render(name) {
    const box = $('publicView');
    box.replaceChildren();
    const fromAdmin = new URLSearchParams(location.search).get('verwaltung') === name; // aus admin.html geöffnet: Zurück führt dorthin
    const back = el('button', 'btn pub-back back-btn', fromAdmin ? 'Zurück zur Verwaltung' : Cloud.user() ? 'Zurück' : 'Zur Startseite');
    back.type = 'button';
    back.onclick = fromAdmin ? () => { location.href = 'admin.html'; } : leave;
    box.append(back);
    message(box, 'Lade …', { loading: true, skel: true });
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return message(box, 'Zum Ansehen von Profilen brauchst du eine Internetverbindung.', { retry: () => render(name) });
    let data, urls = {};
    try {
      const res = await sb.rpc('public_profile', { p_username: name });
      if (res.error) throw res.error;
      data = res.data;
      if (data && Cloud.user()) await loadBlocks(sb);
      if (data) urls = await thumbUrls(sb, [...data.items, ...data.outfits].map((r) => r.path));
    } catch (e) {
      console.error(e);
      if (name === parseHash()) message(box, 'Das Profil konnte nicht geladen werden.', { retry: () => render(name) });
      return;
    }
    if (name !== parseHash()) return; // inzwischen woanders hin gewechselt
    box.querySelector('.pub-msg')?.remove();
    if (!data) return message(box, 'Dieses Profil gibt es nicht.');

    const me = Cloud.user();
    const own = !!me && me.name === data.username;
    const cnt = (k, one, many) => k + ' ' + (k === 1 ? one : many);
    const head = el('div', 'me-head');
    const av = el('span', 'avatar');
    paintAvatar(av, own ? ownAvatar : null, data.username);
    const info = el('div', 'me-info');
    info.append(el('strong', null, data.username));
    info.append(el('span', 'muted small', [cnt(data.items.length, 'Teil', 'Teile'), cnt(data.outfits.length, 'Outfit', 'Outfits')].join(' · ')));
    const social = el('span', 'muted small me-social');
    const fBtn = el('button', 'linkish', data.followers + ' Follower'), gBtn = el('button', 'linkish', 'Folge ich');
    fBtn.type = gBtn.type = 'button';
    social.append(fBtn, ' · ', gBtn);
    info.append(social);
    let people = null;
    fBtn.onclick = () => openPeople('followers', data.username, people);
    gBtn.onclick = () => openPeople('following', data.username, people);
    fetchPeople(data.username).then((pp) => { if (!pp) return; people = pp; fBtn.textContent = pp.followers.length + ' Follower'; gBtn.textContent = pp.following.length + ' Folge ich'; });
    if (data.bio) info.append(raw(el('span', 'small pub-bio', data.bio)));
    const rvBtn = el('button', 'linkish', '0 Bewertungen');
    rvBtn.type = 'button';
    rvBtn.onclick = () => openReviews(data.username);
    social.append(' · ', rvBtn);
    fetchReviews(data.username).then((r) => { if (r && r.count) rvBtn.textContent = ratingText(r); });
    head.append(av, info);
    box.append(head);
    if (!own) avatarOf(data.username).then((url) => { if (url) paintAvatar(av, url, data.username); });
    if (me && !own) {
      const bar = el('div', 'pub-tools');
      const refreshPeople = () => {
        fetchPeople(data.username).then((pp) => {
          if (!pp) return;
          people = pp;
          fBtn.textContent = pp.followers.length + ' Follower';
          gBtn.textContent = pp.following.length + ' Folge ich';
        });
      };
      const fb = toggle(el('button', 'btn follow-btn'), 'toggle_follow', { p_username: data.username }, follows, data.username, ['Folgen', 'Du folgst'], refreshPeople);
      fb.type = 'button';
      const messageBtn = el('button', 'btn message-btn', 'Nachricht');
      messageBtn.type = 'button';
      messageBtn.onclick = () => openUserChat(data.username);
      head.append(fb, messageBtn);
      const rb = el('button', 'btn', 'Melden');
      rb.type = 'button';
      rb.onclick = () => askReport(data.username, null);
      const bb = el('button', 'btn', blocked.has(data.username) ? 'Entsperren' : 'Sperren');
      bb.type = 'button';
      bb.onclick = async () => {
        const on = !blocked.has(data.username);
        if (on && !(await askConfirm(data.username + ' sperren? Die Person kann dir dann nichts mehr schicken.', 'Sperren'))) return;
        bb.disabled = true;
        try {
          const { error } = await Cloud.client().rpc('set_block', { p_username: data.username, p_block: on });
          if (error) throw error;
          on ? blocked.add(data.username) : blocked.delete(data.username);
          bb.textContent = on ? 'Entsperren' : 'Sperren';
          toast(on ? 'Gesperrt' : 'Entsperrt');
        } catch (e) { console.error(e); toast('Das hat nicht geklappt.'); }
        bb.disabled = false;
      };
      bar.append(rb, bb);
      box.append(bar);
    }

    // Gleicher Aufbau wie das eigene Profil: Reiter Schrank und Outfits; im Schrank Kategorie-Chips
    if (!data.items.length && !data.outfits.length) { box.append(el('p', 'muted', 'Hier ist noch nichts öffentlich.')); return; }
    const tabs = el('div', 'subtabs');
    tabs.setAttribute('role', 'tablist');
    const pane = el('div');
    let tab = data.items.length || !data.outfits.length ? 'closet' : 'outfits';
    const tabDefs = [['closet', 'Schrank'], ['outfits', 'Outfits', data.outfits.length]];
    const grid = (cards, cls) => { const g = el('div', 'grid' + (cls ? ' ' + cls : '')); g.append(...cards); return g; };
    // Teile und Outfits sehen überall aus wie im Feed; im Profil ohne die Zeile mit dem Namen, der steht schon oben
    const own1 = (rec) => ({ ...rec, username: data.username });
    const itemTile = (it) => feedCard(own1(it), urls, 'items', { owner: false });
    // Kategorien wie im eigenen Schrank (große Kacheln mit Unterkategorien)
    state.profileFilter = 'Alle';
    const catRow = el('div', 'filter-row'), chips = el('div', 'chips'), catList = el('div');
    chips.id = 'pubFilter';
    catRow.append(chips);
    const paintCats = () => {
      renderChips(chips, 'profileFilter', paintCats);
      const list = byCategory(data.items.filter((i) => matchesFilter(i, state.profileFilter)));
      catList.replaceChildren(list.length ? grid(list.map(itemTile)) : el('p', 'muted', 'Nichts in dieser Kategorie.'));
    };
    // Die Reiter werden nur einmal gebaut, damit der schwarze Strich beim Wechsel gleiten kann (placeIndicator in feed.js)
    const tabBtns = new Map();
    for (const [k, label, count] of tabDefs) {
      const b2 = el('button', 'subtab');
      b2.type = 'button';
      b2.setAttribute('role', 'tab');
      b2.append(label);
      if (count != null) { b2.append(' '); b2.append(el('span', 'badge', String(count))); }
      b2.onclick = () => { tab = k; paint(); };
      tabs.append(b2);
      tabBtns.set(k, b2);
    }
    const paint = () => {
      tabBtns.forEach((b2, k) => b2.classList.toggle('active', k === tab));
      placeIndicator(tabs);
      pane.replaceChildren();
      if (tab === 'closet') {
        pane.append(catRow, catList);
        paintCats();
      } else if (tab === 'outfits') {
        pane.append(data.outfits.length ? grid(data.outfits.map((o) => feedCard(own1(o), urls, 'outfits', { owner: false })), 'outfits') : el('p', 'muted', 'Keine öffentlichen Outfits.'));
      }
    };
    box.append(tabs, pane);
    paint();
  }


  // Kleines Herz unten rechts im Bild: Teil oder Outfit eines anderen merken (Gast: Anmeldung)
  const HEART = (on) => '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8 3.4 5 6.5 5c2 0 3.5 1.1 4.5 2.6h2C14 6.1 15.5 5 17.5 5c3.1 0 5 3 3.8 6.3-1.8 4.6-9.3 9.2-9.3 9.2z" fill="' + (on ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
  function withHeart(c, kind, username, id) {
    const img = c.querySelector('.img');
    if (!img) return;
    const wrap = el('div', 'img-wrap');
    img.replaceWith(wrap);
    const hb = el('button', 'heart-btn');
    hb.type = 'button';
    hb.setAttribute('aria-label', 'Merken');
    const set = kind === 'outfit' ? savedOutfits : saved, key = username + '/' + id;
    const rpcName = kind === 'outfit' ? 'toggle_outfit_save' : 'toggle_save';
    const args = kind === 'outfit' ? { p_username: username, p_id: id } : { p_username: username, p_item: id };
    let likeN = 0; // Zahl der Merker, steht neben dem Herz
    const paintH = () => { const on = set.has(key); hb.innerHTML = HEART(on) + (likeN > 0 ? '<span class="heart-n">' + likeN.toLocaleString('de-DE') + '</span>' : ''); hb.classList.toggle('has-n', likeN > 0); hb.classList.toggle('on', on); hb.setAttribute('aria-pressed', on ? 'true' : 'false'); };
    paintH();
    hb.onclick = async (e) => {
      e.stopPropagation();
      if (!Cloud.user()) return Cloud.showAuth(false);
      hb.disabled = true;
      try {
        const { data, error } = await Cloud.client().rpc(rpcName, args);
        if (error) throw error;
        data ? set.add(key) : set.delete(key);
        if (kind !== 'outfit' && (likeN > 0 || data)) likeN = Math.max(0, likeN + (data ? 1 : -1));
        showCounts();
        paintH();
      } catch (err) { console.error(err); toast((err && err.message) || 'Das hat nicht geklappt.'); }
      hb.disabled = false;
    };
    wrap.append(img, hb);
    return (n) => { likeN = n; paintH(); };
  }

  // Ansicht eines fremden öffentlichen Inhalts mitschreiben (Grundlage für den Feed); stört nie die Anzeige
  function logView(kind, username, id) {
    const sb = Cloud.client(), me = Cloud.user();
    if (!sb || !me || me.name === username || !navigator.onLine) return;
    sb.rpc('log_view', { p_username: username, p_kind: kind, p_id: id }).then(() => {}, () => {});
  }

  /* ---------- Outfit-Seite (#/o/<name>/<id>): das Outfit und seine öffentlichen Teile ---------- */
  async function renderOutfit(name, id) {
    const box = $('publicView');
    box.replaceChildren();
    const same = () => { const h = parseOutfitHash(); return h && h.name === name && h.id === id; };
    const back = el('button', 'btn pub-back back-btn', 'Zurück');
    back.type = 'button';
    back.onclick = () => { if (history.length > 1) history.back(); else leave(); };
    box.append(back);
    message(box, 'Lade …', { loading: true });
    const meU = Cloud.user();
    const mine = (meU && meU.name === name) || (!meU && name === 'ich');
    const lo = mine ? outfits.find((x) => x.id === id) : null;
    const sb = Cloud.client();
    if (!lo && (!sb || !navigator.onLine)) return message(box, 'Zum Ansehen brauchst du eine Internetverbindung.', { retry: () => renderOutfit(name, id) });
    let data, urls = {};
    try {
      if (lo) { // eigenes Outfit: alle Teile aus dem lokalen Schrank, auch private
        const seen = new Set(), its = [];
        let miss = 0;
        for (const l of lo.layers) { if (seen.has(l.itemId)) continue; seen.add(l.itemId); const it = itemById(l.itemId); if (it) its.push(it); else miss++; }
        data = { username: meU ? meU.name : 'ich', id: lo.id, name: lo.name, path: '__o', local: lo, total: its.length + miss, items: its.map((it) => ({ ...it, path: '__i' + it.id, vis: visOf(it) })), localItems: its };
        urls = { __o: URL.createObjectURL(lo.thumb) };
        its.forEach((it) => { urls['__i' + it.id] = urlFor(it); });
      } else {
      const res = await sb.rpc('public_outfit', { p_username: name, p_id: id });
      if (res.error) throw res.error;
      data = res.data;
      if (data) urls = await signedUrls(sb, [data.path, ...data.items.map((r) => r.path)]);
      }
    } catch (e) {
      console.error(e);
      if (same()) message(box, 'Das Outfit konnte nicht geladen werden.', { retry: () => renderOutfit(name, id) });
      return;
    }
    if (!same()) return;
    box.querySelector('.pub-msg')?.remove();
    if (!data) return message(box, 'Dieses Outfit ist nicht mehr verfügbar.');
    if (!data.local) logView('outfit', data.username, data.id);

    const page = el('div', 'outfit-page');
    const photo = el('div', 'outfit-photo');
    if (urls[data.path]) { const i = el('img'); i.alt = data.name || 'Outfit'; i.src = urls[data.path]; photo.append(i); }
    const info = el('div', 'outfit-info');
    info.append(data.name ? raw(el('h2', 'item-name', data.name)) : el('h2', 'item-name', 'Outfit'));
    const owner = el('button', 'seller');
    owner.type = 'button';
    const on = el('span', 'seller-name');
    on.append(el('b', null, data.username), el('span', 'muted small', 'Zum Profil'));
    owner.append(avatarFor(data.username), on);
    owner.onclick = () => { location.hash = '#/u/' + data.username; };
    if (data.username !== 'ich') info.append(owner);
    const h = el('h3', 'outfit-sub', 'Teile in diesem Outfit');
    info.append(h);
    if (data.items.length) {
      const grid = el('div', 'grid outfit-items');
      for (const it of data.items) {
        if (data.local) { const rec = itemById(it.id); grid.append(card({ ...it, vis: null }, urls, () => showOwnItem(rec))); continue; }
        grid.append(card(it, urls, () => { location.hash = itemLink(data.username, it.id); }));
      }
      info.append(grid);
    } else {
      info.append(el('p', 'muted', 'Die Teile dieses Outfits sind nicht öffentlich.'));
    }
    const hidden = data.total - data.items.length;
    if (data.local) {
      if (hidden > 0) info.append(el('p', 'muted small', hidden === 1 ? 'Ein Teil wurde aus dem Schrank gelöscht.' : hidden + ' Teile wurden aus dem Schrank gelöscht.'));
      const eb = el('button', 'btn primary full', 'Bearbeiten');
      eb.type = 'button';
      eb.onclick = () => { leave(); editOutfit(data.local); };
      info.append(eb);
    } else if (hidden > 0 && data.items.length) info.append(el('p', 'muted small', hidden === 1 ? 'Ein weiteres Teil ist privat.' : hidden + ' weitere Teile sind privat.'));
    const me2 = Cloud.user();
    if (!data.local && !(me2 && me2.name === data.username)) { // fremdes Outfit: mit eigenen Teilen nachbauen
      const acts = el('div', 'outfit-actions');
      const sv = el('button', 'btn save-btn');
      sv.type = 'button';
      if (!Cloud.user()) { sv.textContent = '♡ Outfit merken'; sv.onclick = () => Cloud.showAuth(false); }
      else toggle(sv, 'toggle_outfit_save', { p_username: data.username, p_id: data.id }, savedOutfits, data.username + '/' + data.id, ['♡ Outfit merken', '♥ Gemerkt']);
      const cp = el('button', 'btn primary', 'Outfit nachbauen');
      cp.type = 'button';
      acts.append(sv, cp);
      cp.onclick = me2 ? () => rebuildOutfit(data) : () => Cloud.showAuth(false);
      const hint = el('p', 'muted small', 'Setzt passende Teile aus deinem Schrank ein. Danach kannst du sie in der Liste austauschen.');
      info.insertBefore(hint, h); info.insertBefore(acts, hint);
    }
    page.append(photo, info);
    box.append(page);

    // Staff Pick: Kennzeichnung für alle; Admins und Moderatoren können das Teil auswählen oder wieder entfernen
    if (it.vis !== 'private') (async () => {
      const sb = Cloud.client();
      if (!sb) return;
      let st;
      try { const r = await sb.rpc('staff_pick_state', { p_username: data.username, p_id: id }); if (r.error) return; st = r.data; } catch (e) { return; }
      if (!st || !same()) return;
      const pickBox = info.querySelector('.pick-box');
      const paint = () => {
        pickBadge.hidden = !st.picked;
        if (!pickBox || !st.can) return;
        pickBox.hidden = false;
        pickBox.replaceChildren();
        const b = el('button', 'btn full', st.picked ? 'Aus Staff Picks entfernen' : 'Zu Staff Picks hinzufügen');
        b.type = 'button';
        b.onclick = async () => {
          b.disabled = true;
          try {
            const r = await sb.rpc('staff_pick_set', { p_username: data.username, p_id: id, p_on: !st.picked });
            if (r.error) throw r.error;
            st = { ...st, picked: !st.picked };
            document.dispatchEvent(new Event('picks-changed')); // Feed beim nächsten Mal neu laden
          } catch (e) { toast(e.message || 'Das hat nicht geklappt.'); }
          paint();
        };
        pickBox.append(b);
      };
      paint();
    })();
  }

  // Outfit eines anderen als Vorlage: für jedes Teil das passende aus dem eigenen Schrank (gleiche Kategorie, am liebsten gleiche Marke und gleicher Name)
  async function rebuildOutfit(data) {
    if (!items.length) { toast('Dein Schrank ist noch leer. Lade zuerst Teile hoch.'); showView('add'); return; }
    state.outfit = { id: null, name: (data.name || 'Outfit') + ' (nachgebaut)', bg: '#ffffff', layers: [] };
    state.selected = null;
    history.pushState(null, '', location.pathname + location.search);
    await route();
    showView('builder');
    const low = (s) => String(s || '').toLowerCase();
    const used = new Set();
    let placed = 0;
    for (const src of data.items) {
      const cands = items.filter((i) => i.category === src.category && !used.has(i.id));
      if (!cands.length) continue;
      const pick = cands.find((i) => low(i.brand) === low(src.brand) && low(i.name) === low(src.name)) || cands.slice().sort((a, b) => (b.created || 0) - (a.created || 0))[0];
      used.add(pick.id);
      await addLayer(pick);
      placed++;
    }
    const total = data.items.length;
    toast(placed ? placed + ' von ' + total + ' Teilen eingesetzt. Tippe ein Teil in der Liste, um es zu tauschen.' : 'Kein passendes Teil in deinem Schrank gefunden. Wähle Teile aus der Liste.');
  }

  /* ---------- Legit-Check durch die Community ---------- */
  const LEGIT_LIMIT = 5; // ab so vielen Fake-Stimmen wird das Teil eingefroren (Server: Migration 0052)
  function legitBox(owner, id, own, loggedIn, askLogin, same, onFrozen) {
    const box = el('div', 'legit');
    box.hidden = true;
    const sb = Cloud.client();
    if (!sb) return box;
    const render = (d) => {
      if (!d || !same()) return;
      box.hidden = false;
      box.replaceChildren();
      box.append(el('h3', null, 'Legit-Check'));
      box.append(el('p', 'muted small', 'Die Community entscheidet mit, ob dieses Teil echt ist.'));
      const counts = el('p', 'legit-counts');
      counts.append(el('span', 'legit-real', '\u2713 ' + d.real + ' echt'), el('span', 'legit-fake', '\u2717 ' + d.fake + ' fake'));
      box.append(counts);
      if (d.status === 'frozen') box.append(el('p', 'legit-frozen', 'Eingefroren: Dieses Teil wird gerade vom JAWNZ-Team geprüft. Neue Anfragen sind erst danach möglich.'));
      else if (d.status === 'cleared') box.append(el('p', 'legit-ok', 'Vom JAWNZ-Team geprüft.'));
      else if (d.fake > 0) box.append(el('p', 'muted small', 'Ab ' + LEGIT_LIMIT + ' Fake-Stimmen wird das Teil eingefroren und vom Team geprüft.'));
      if (onFrozen) onFrozen(d.status === 'frozen');
      if (own || d.status === 'cleared') return;
      const row = el('div', 'legit-row');
      for (const [v, label] of [['real', 'Sieht echt aus'], ['fake', 'Sieht fake aus']]) {
        const b = el('button', 'btn' + (d.mine === v ? ' primary' : ''), label);
        b.type = 'button';
        b.setAttribute('aria-pressed', d.mine === v ? 'true' : 'false');
        b.onclick = async () => {
          if (!loggedIn) return askLogin();
          row.querySelectorAll('button').forEach((x) => { x.disabled = true; });
          try {
            const r = await sb.rpc('legit_vote', { p_username: owner, p_id: id, p_verdict: d.mine === v ? null : v });
            if (r.error) throw r.error;
            render(r.data);
            if (r.data && r.data.mine) toast('Danke für deine Stimme');
          } catch (e) {
            console.error(e);
            toast((e && e.message) || 'Das hat nicht geklappt.');
            render(d);
          }
        };
        row.append(b);
      }
      box.append(row);
    };
    if (navigator.onLine) sb.rpc('legit_info', { p_username: owner, p_id: id }).then((r) => { if (!r.error) render(r.data); }, () => {}); // Migration 0052 fehlt noch: dann ohne Legit-Check
    return box;
  }

  /* ---------- Detailseite eines Teils (#/i/<name>/<id>) ---------- */
  // Kauf-Knöpfe: am Handy in der festen Leiste unten (#buyBar), am Computer neben dem Foto unter dem Preis
  const phoneWidth = matchMedia('(max-width: 700px)');
  let buyBar = null;
  function placeBuy() {
    if (!buyBar) return;
    if (phoneWidth.matches) $('buyBar').replaceChildren(buyBar.node);
    else { buyBar.slot.append(buyBar.node); $('buyBar').replaceChildren(); }
  }
  phoneWidth.addEventListener('change', placeBuy);
  phoneWidth.addEventListener('change', () => { const brand = parseBrandHash(); if (brand) renderBrand(brand); }); // Handy und Computer sind verschieden aufgebaut
  async function renderItem(name, id, comment) {
    const box = $('publicView');
    box.replaceChildren();
    const same = () => { const h = parseItemHash(); return h && h.name === name && h.id === id; };
    const back = el('button', 'btn pub-back back-btn', 'Zurück');
    back.type = 'button';
    back.onclick = () => { if (history.length > 1) history.back(); else leave(); };
    box.append(back);
    message(box, 'Lade …', { loading: true });
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return message(box, 'Zum Ansehen brauchst du eine Internetverbindung.', { retry: () => renderItem(name, id, comment) });
    let data, urls = {};
    try {
      const res = await sb.rpc('public_profile', { p_username: name });
      if (res.error) throw res.error;
      data = res.data;
      if (data && Cloud.user()) await loadBlocks(sb);
      if (data) urls = await signedUrls(sb, data.items.map((r) => r.path));
    } catch (e) {
      console.error(e);
      if (same()) message(box, 'Das Teil konnte nicht geladen werden.', { retry: () => renderItem(name, id, comment) });
      return;
    }
    if (!same()) return;
    box.querySelector('.pub-msg')?.remove();
    const it = data && data.items.find((x) => x.id === id);
    if (!it) return message(box, 'Dieses Teil ist nicht mehr verfügbar.');

    const me = Cloud.user();
    const own = !!me && me.name === data.username;
    logView('item', data.username, id);
    const askLogin = () => Cloud.showAuth(false);

    const page = el('div', 'item-page');
    const photo = el('div', 'item-photo');
    if (urls[it.path]) { const i = el('img'); i.alt = it.name || ''; i.dataset.cat = it.category || ''; i.src = urls[it.path]; photo.append(i); }
    const info = el('div', 'item-info');
    info.append(it.name ? raw(el('h2', 'item-name', it.name)) : el('h2', 'item-name', 'Teil'));
    const pickBadge = el('span', 'pick-badge', 'Staff Pick');
    pickBadge.hidden = true;
    info.append(pickBadge);
    const sub = subLine('p', 'item-sub muted', [[it.brand, true], [it.size, true], [it.cond]]);
    if (sub) info.append(sub);
    if (sub && it.brand) { // Marke antippen: alle Teile dieser Marke
      const b = el('button', 'brand-link', it.brand);
      b.type = 'button';
      b.onclick = () => openBrand(it.brand);
      sub.firstChild.replaceChildren(b);
    }
    if (it.vis === 'sale' && it.price != null) info.append(el('p', 'item-price', money(it.price)));
    const stats = itemStatsBox(data.username, id, own && it.vis !== 'private'); // Likes für alle, Aufrufe nur für den Besitzer
    info.append(stats);
    let goBtn = null;
    buyBar = null;
    if (!own) { // „Merken“ und darunter bzw. daneben: bei Teilen „Zum Verkauf“ die Kaufanfrage, sonst nur eine Nachricht. Am Handy fest am unteren Rand
      const buy = el('div', 'item-buy');
      goBtn = el('button', 'btn primary full', it.vis === 'sale' ? 'Kaufanfrage senden' : 'Nachricht schicken');
      goBtn.type = 'button';
      goBtn.onclick = me ? () => askInterest('interest', data.username, it) : askLogin;
      buy.append(saveBtn(it, data.username, 'full', (on) => stats.bump(on ? 1 : -1)), goBtn);
      const slot = el('div', 'item-buy-slot');
      info.append(slot);
      page.dataset.buy = '1';
      buyBar = { node: buy, slot };
      placeBuy();
    }

    const seller = el('button', 'seller');
    seller.type = 'button';
    const sn = el('span', 'seller-name');
    const rated = el('span', 'muted small seller-rating', 'Zum Profil');
    sn.append(raw(el('b', null, data.username)), rated);
    seller.append(avatarFor(data.username), sn);
    seller.onclick = () => { location.hash = '#/u/' + data.username; };
    info.append(seller);
    fetchReviews(data.username).then((r) => { if (r && same()) rated.textContent = r.count ? ratingText(r) : 'Noch keine Bewertungen'; });

    const facts = el('dl', 'item-facts');
    for (const [k, v] of [['Farbe', it.color], ['Kategorie', it.category], ['Seltenheit', it.rarity && it.rarity !== 'Alltag' ? it.rarity : '']]) {
      if (!v) continue;
      const row = el('div', 'item-fact');
      row.append(el('dt', null, k), el('dd', null, v));
      if (k === 'Farbe') colorValue(row.lastChild, it);
      facts.append(row);
    }
    if (facts.children.length) info.append(facts);
    if (it.vis !== 'private') { // Notizen sind öffentlich, sobald das Teil öffentlich ist
      const slot = el('div', 'item-note-slot');
      info.append(slot);
      Cloud.client()?.rpc('public_item_note', { p_username: data.username, p_id: id }).then((r) => {
        if (!r.error && r.data && same()) slot.append(noteBlock(r.data));
      }, () => {}); // Migration 0050 fehlt noch: dann eben ohne Notizen
    }

    // Verlauf der Besitzer: öffentlich, wenn das Teil schon einmal den Besitzer gewechselt hat
    if (it.vis !== 'private') {
      const hist = el('div', 'item-history');
      hist.hidden = true;
      info.append(hist);
      Cloud.client()?.rpc('item_history', { p_username: data.username, p_id: id }).then((r) => {
        if (r.error || !same() || !Array.isArray(r.data) || !r.data.length) return;
        hist.append(...historyParts(data.username, ['Aktueller Besitzer'], r.data));
        hist.hidden = false;
      }, () => {}); // Migration 0060 fehlt noch: dann ohne Verlauf
    }

    if (it.vis !== 'private') info.append(legitBox(data.username, id, own, !!me, askLogin, same, (frozen) => { if (goBtn) goBtn.disabled = frozen; }));

    const pickBox = el('div', 'pick-box'); // Knopf für Admins und Helfer, auch beim eigenen Teil
    pickBox.hidden = true;
    info.append(pickBox);
    if (!own) {
      const rp = el('button', 'pub-report', 'Melden');
      rp.type = 'button';
      rp.onclick = me ? () => askReport(data.username, it) : askLogin;
      info.append(rp);
    }
    info.append(commentsBox(data.username, id, comment)); // ganz unten, nach „Melden“ (das gehört zum Teil)
    page.append(photo, info);
    box.append(page);
    extraUrls(sb, it.path).then((more) => { if (more.length && same() && photo.isConnected) photoGallery(photo, more, it.name); });

    const more = data.items.filter((x) => x.id !== id).slice(0, 6);
    if (more.length) {
      box.append(section('Mehr von ' + data.username, more.map((x) => feedCard({ ...x, username: data.username }, urls, 'items', { owner: false }))));
    }
  }

  /* ---------- Eigenes Teil am Handy (#/t/<id>): aufgebaut wie die Teil-Seite anderer, unten „Bearbeiten“ ---------- */
  let ownPhotoUrls = []; // Adressen der weiteren Fotos, beim nächsten Aufbau wieder freigeben
  // Antippen eines eigenen Teils: am Handy als Seite, am Computer wie bisher im Fenster
  function showOwnItem(it) {
    if (!phoneWidth.matches) return openItemDialog(it);
    location.hash = '#/t/' + it.id;
  }
  function renderOwnItem(id) {
    const box = $('publicView');
    box.replaceChildren();
    ownPhotoUrls.forEach((u) => URL.revokeObjectURL(u));
    ownPhotoUrls = [];
    const back = el('button', 'btn pub-back back-btn', 'Zurück');
    back.type = 'button';
    back.onclick = () => { if (history.length > 1) history.back(); else leave(); };
    box.append(back);
    buyBar = null;
    const it = itemById(id);
    if (!it) return message(box, 'Dieses Teil ist nicht mehr verfügbar.');

    const page = el('div', 'item-page');
    const photo = el('div', 'item-photo');
    const img = el('img');
    img.alt = it.name || ''; img.dataset.cat = it.category || ''; img.src = urlFor(it);
    photo.append(img);
    const info = el('div', 'item-info');
    info.append(it.name ? raw(el('h2', 'item-name', it.name)) : el('h2', 'item-name', 'Teil'));
    const sub = subLine('p', 'item-sub muted', [[it.brand, true], [it.size, true], [it.cond]]);
    if (sub) info.append(sub);
    if (sub && it.brand) { // Marke antippen: alle Teile dieser Marke
      const b = el('button', 'brand-link', it.brand);
      b.type = 'button';
      b.onclick = () => openBrand(it.brand);
      sub.firstChild.replaceChildren(b);
    }
    if (it.price != null) info.append(el('p', 'item-price', money(it.price)));
    const me0 = Cloud.user();
    if (me0 && visOf(it) !== 'private') info.append(itemStatsBox(me0.name, it.id, true));
    const bar = el('div', 'item-buy');
    const edit = el('button', 'btn primary full', 'Bearbeiten');
    edit.type = 'button';
    edit.onclick = () => { openItemDialog(it); $('itEditStart').click(); };
    bar.append(edit);
    const slot = el('div', 'item-buy-slot');
    info.append(slot);
    page.dataset.buy = '1';
    buyBar = { node: bar, slot };
    placeBuy();

    const facts = el('dl', 'item-facts');
    for (const [k, v, own] of [['Farbe', it.color], ['Kategorie', it.category], ['Seltenheit', it.rarity && it.rarity !== 'Alltag' ? it.rarity : ''], ['Artikelnummer', it.sku, true], ['Sichtbarkeit', VIS.items[visOf(it)]]]) {
      if (!v) continue;
      const row = el('div', 'item-fact');
      row.append(el('dt', null, k), own ? raw(el('dd', null, v)) : el('dd', null, v));
      if (k === 'Farbe') colorValue(row.lastChild, it);
      facts.append(row);
    }
    info.append(facts);
    if (it.note) info.append(noteBlock(it.note));
    if (Array.isArray(it.history) && it.history.length) info.append(ownHistory(it));
    const me = Cloud.user();
    if (me) info.append(commentsBox(me.name, it.id)); // ganz unten, wie bei anderen
    page.append(photo, info);
    box.append(page);
    if (it.extras && it.extras.length) {
      ownPhotoUrls = it.extras.map((b) => URL.createObjectURL(b));
      photoGallery(photo, ownPhotoUrls, it.name);
    }
  }
  // Nach Speichern oder Löschen: offene Seite neu aufbauen; ist das Teil weg, geht es zurück
  function refreshOwnItem() {
    const id = parseMineHash();
    if (!id) return;
    if (itemById(id)) renderOwnItem(id);
    else if (history.length > 1) history.back();
    else leave();
  }

  /* ---------- Bewertungen (nach einem erfolgreichen Kauf) ---------- */
  const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
  const ratingText = (r) => '★ ' + Number(r.avg).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' · ' + r.count + (r.count === 1 ? ' Bewertung' : ' Bewertungen');
  async function fetchReviews(name) {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return null;
    try { const { data, error } = await sb.rpc('user_reviews', { p_username: name }); if (error) throw error; return data; } catch (e) { return null; } // Migration 0039 fehlt noch oder kein Netz
  }
  async function openReviews(name) {
    const d = $('reviewsDialog'), list = $('revList');
    $('revTitle').textContent = 'Bewertungen von ' + name;
    $('revSummary').textContent = '';
    list.replaceChildren(); message(list, 'Lade …', { loading: true });
    if (!d.open) d.showModal();
    const r = await fetchReviews(name);
    list.replaceChildren();
    if (!r) return message(list, 'Die Bewertungen konnten nicht geladen werden.');
    if (!r.count) return list.append(el('p', 'muted', 'Noch keine Bewertungen.'));
    $('revSummary').textContent = ratingText(r);
    for (const x of r.items) list.append(reviewRow(x, d));
  }
  const reviewDate = (x) => new Date(x.at).toLocaleDateString('de-DE');
  // Wie ein Kommentar, mit Profilbild; oben Name und Sterne, darunter der Text und das Datum
  function reviewRow(x, d) {
    const raw = (node) => { node.setAttribute('data-no-i18n', ''); return node; };
    const open = () => { d.close(); location.hash = '#/u/' + x.from; };
    const button = (cls, text) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = open; return b; };
    const row = el('div', 'rev-item com');
    const face = raw(button('com-face'));
    face.setAttribute('aria-label', x.from);
    face.append(avatarFor(x.from));
    const main = el('div', 'com-main');
    const head = el('p', 'com-text');
    const rating = el('span', 'rev-stars', stars(x.rating));
    rating.setAttribute('aria-label', x.rating + ' von 5 Sternen');
    head.append(raw(button('com-user', x.from)), ' ', rating);
    main.append(head);
    if (x.comment) main.append(raw(el('p', 'com-text rev-body', x.comment)));
    const meta = el('div', 'com-meta');
    meta.append(el('span', 'muted', reviewDate(x)));
    main.append(meta);
    row.append(face, main);
    return row;
  }
  // Bewertung abgeben: Sterne wählen, optional ein kurzer Text; löst auf, wenn der Dialog zu ist
  function askReview(offerId, other) {
    const d = $('reviewDialog');
    let rating = null;
    $('rvTitle').textContent = 'Bewertung für ' + other;
    $('rvText').value = ''; $('rvError').textContent = '';
    const zero = document.querySelector('#rvStars .rv-zero');
    const btns = [...document.querySelectorAll('#rvStars button:not(.rv-zero)')];
    const paint = () => {
      btns.forEach((b, i) => { b.textContent = i < rating ? '★' : '☆'; b.setAttribute('aria-pressed', i < rating); });
      zero.setAttribute('aria-pressed', rating === 0);
    };
    zero.onclick = () => { rating = 0; paint(); };
    btns.forEach((b, i) => { b.onclick = () => { rating = i + 1; paint(); }; });
    paint();
    return new Promise((resolve) => {
      const done = () => { d.onclose = null; if (d.open) d.close(); resolve(); };
      $('rvCancel').onclick = done;
      d.onclose = done;
      $('rvSend').onclick = async () => {
        if (rating === null) { $('rvError').textContent = 'Bitte wähle 0 bis 5 Sterne.'; return; }
        $('rvSend').disabled = true;
        try {
          const { error } = await Cloud.client().rpc('leave_review', { p_offer: offerId, p_rating: rating, p_comment: $('rvText').value });
          if (error) throw error;
          toast('Danke für deine Bewertung');
          done();
        } catch (e) { console.error(e); $('rvError').textContent = (e && e.message) || 'Das hat nicht geklappt.'; }
        $('rvSend').disabled = false;
      };
      d.showModal();
    });
  }
  async function loadOwnRating() {
    const u = Cloud.user();
    const b = $('meRating');
    if (!u) return;
    b.onclick = () => openReviews(u.name);
    const r = await fetchReviews(u.name);
    if (r) b.textContent = r.count ? ratingText(r) : '0 Bewertungen';
  }

  /* ---------- Folgen und Merken ---------- */
  const follows = new Set(); // Benutzernamen, denen ich folge
  const saved = new Set();
  const savedOutfits = new Set();   // „benutzername/teil-id“ der gemerkten Teile
  let followerCount = 0;
  function showCounts() {
    $('meFollowers').textContent = followerCount + ' Follower';
    $('meFollowing').textContent = follows.size + ' Folge ich';
  }
  async function loadSocial() {
    const sb = Cloud.client();
    if (!sb || !Cloud.user() || !navigator.onLine) return;
    try {
      const [f, v, fr] = await Promise.all([sb.rpc('my_follows'), sb.rpc('my_save_ids'), sb.rpc('my_followers')]);
      if (!f.error) { follows.clear(); (f.data || []).forEach((n) => follows.add(n)); }
      if (!v.error) { saved.clear(); (v.data || []).forEach((n) => saved.add(n)); }
      sb.rpc('my_outfit_save_ids').then((r) => { if (!r.error) { savedOutfits.clear(); (r.data || []).forEach((n) => savedOutfits.add(n)); } }, () => {});
      if (!fr.error) followerCount = (fr.data || []).length;
      showCounts();
    } catch (e) { console.error(e); /* Funktionen fehlen noch oder kein Netz: dann gilt der letzte Stand */ }
  }
  // Schalter für Folgen oder Merken; `rpcName` liefert den neuen Zustand zurück
  function toggle(btn, rpcName, args, set, key, labels, afterChange) {
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        const { data, error } = await Cloud.client().rpc(rpcName, args);
        if (error) throw error;
        data ? set.add(key) : set.delete(key);
        showCounts();
        btn.textContent = data ? labels[1] : labels[0];
        btn.classList.toggle('on', !!data);
        if (afterChange) afterChange(data);
      } catch (e) { console.error(e); toast((e && e.message) || 'Das hat nicht geklappt.'); }
      btn.disabled = false;
    };
    const on = set.has(key);
    btn.textContent = on ? labels[1] : labels[0];
    btn.classList.toggle('on', on);
    return btn;
  }

  // Merken-Knopf eines fremden Teils; ohne Konto führt er zur Anmeldung
  function saveBtn(it, username, cls, onChange) {
    const b = el('button', 'btn save-btn ' + cls);
    b.type = 'button';
    if (!Cloud.user()) { b.textContent = '♡ Merken'; b.onclick = () => Cloud.showAuth(false); return b; }
    return toggle(b, 'toggle_save', { p_username: username, p_item: it.id }, saved, username + '/' + it.id, ['♡ Merken', '♥ Gemerkt'], onChange);
  }

  // Listen unter „Profil“: wer mir folgt und wem ich folge
  async function loadPeople(which, box) {
    const sb = Cloud.client();
    if (!sb || !Cloud.user() || !navigator.onLine) return message(box, 'Dafür brauchst du eine Internetverbindung.', { retry: () => loadPeople(which, box) });
    message(box, 'Lade …', { loading: true });
    try {
      const { data, error } = await sb.rpc(which === 'followers' ? 'my_followers' : 'my_follows');
      if (error) throw error;
      const names = data || [];
      if (which === 'following') { follows.clear(); names.forEach((n) => follows.add(n)); } else followerCount = names.length;
      showCounts();
      box.replaceChildren();
      if (!names.length) return message(box, which === 'followers' ? 'Dir folgt noch niemand.' : 'Du folgst noch niemandem. Über „Suche“ findest du Mitglieder.');
      for (const n of names) {
        const b = el('button', 'member');
        b.type = 'button';
        b.append(avatarFor(n, 'md'), el('span', null, n));
        b.onclick = () => { location.hash = '#/u/' + n; };
        box.append(b);
      }
    } catch (e) { console.error(e); message(box, 'Die Liste konnte nicht geladen werden.', { retry: () => loadPeople(which, box) }); }
  }

  // Marke und Name eines Teils; steht die Marke schon vorn im Namen, nicht doppelt („Supreme Supreme …“)
  const brandName = (it) => [it.brand && it.name && it.name.toLowerCase().startsWith(it.brand.toLowerCase()) ? '' : it.brand, it.name].filter(Boolean).join(' ');

  // Die alte Anzeige hinter einer Unterhaltung, auch nach Verkauf und Übergabe
  async function showOldItem(it) {
    const d = $('oldItemDialog'), box = $('oldItemBody');
    $('oldItemTitle').textContent = 'Anzeige';
    box.replaceChildren();
    const ph = el('div', 'item-photo');
    box.append(ph);
    box.append(el('h3', 'item-name', brandName(it) || 'Teil'));
    if (it.amount != null) box.append(el('p', 'item-price', money(it.amount)));
    const facts = el('dl', 'item-facts');
    for (const [k, v] of [['Größe', it.size], ['Zustand', it.cond], ['Farbe', it.color], ['Kategorie', it.category], ['Seltenheit', it.rarity && it.rarity !== 'Alltag' ? it.rarity : ''], ['Verkäufer', it.seller ? '@' + it.seller : ''], ['Status', ORDER_STATE_OLD[it.state] || '']]) {
      if (!v) continue;
      const row = el('div', 'item-fact');
      row.append(el('dt', null, k), el('dd', null, v));
      if (k === 'Farbe') colorValue(row.lastChild, it);
      facts.append(row);
    }
    box.append(facts, el('p', 'muted small', 'Diese Anzeige ist nicht mehr öffentlich.'));
    if (!d.open) d.showModal();
    const sb = Cloud.client();
    if (sb && it.path) signedUrls(sb, [it.path]).then((u) => { if (u[it.path] && d.open) { const i = el('img'); i.alt = it.name || ''; i.dataset.cat = it.category || ''; i.src = u[it.path]; ph.append(i); } });
  }
  const ORDER_STATE_OLD = { open: 'Angebot offen', accepted: 'reserviert', declined: 'Angebot abgelehnt', withdrawn: 'Angebot zurückgezogen', sold: 'verkauft, wartet auf Erhalt', done: 'verkauft und übergeben' };

  // Bestellverlauf: meine Käufe und Verkäufe (angenommene Angebote)
  const ORDER_STATE = { reserved: 'reserviert', sold: 'verkauft, wartet auf Erhalt', done: 'abgeschlossen' };
  async function openOrders() {
    const d = $('ordersDialog'), box = $('ordersList'), sb = Cloud.client();
    if (!d.open) d.showModal();
    if (!sb || !navigator.onLine) return message(box, 'Dafür brauchst du eine Internetverbindung.');
    message(box, 'Lade …', { loading: true });
    try {
      const { data, error } = await sb.rpc('my_orders');
      if (error) throw error;
      box.replaceChildren();
      if (!data || !data.length) return message(box, 'Noch keine Bestellungen.');
      for (const o of data) {
        const b = el('button', 'member order');
        b.type = 'button';
        const t = el('span', 'order-text');
        t.append(el('b', null, brandName(o)),
          el('span', 'muted small', (o.buyer ? 'Gekauft von @' : 'Verkauft an @') + o.other + ' · ' + new Date(o.at).toLocaleDateString('de-DE')),
          el('span', 'muted small', ORDER_STATE[o.state] || o.state));
        b.append(t, el('b', 'order-price', money(o.amount)));
        b.onclick = () => { d.close(); openOrderChat(o); };
        box.append(b);
      }
    } catch (e) { console.error(e); message(box, 'Der Bestellverlauf konnte nicht geladen werden.', { retry: openOrders }); }
  }

  // Die Unterhaltung, in der die Bestellung vereinbart wurde: gleiche Person, gleiche Seite, gleiches Teil.
  // Lässt sie sich nicht eindeutig finden, öffnet sich der Chat mit der Person.
  function orderThread(list, o) {
    const mine = list.filter((m) => m.kind === 'interest' && m.other === o.other && m.mine === !!o.buyer);
    return mine.find((m) => m.record_name === o.name) || (mine.length === 1 ? mine[0] : null);
  }
  async function openOrderChat(o) {
    let m = null;
    try {
      const { data, error } = await Cloud.client().rpc('my_threads');
      if (error) throw error;
      m = orderThread(data || [], o);
    } catch (e) { console.error(e); }
    if (!m) return openUserChat(o.other);
    inboxTab = sideOf(m); // „Zurück“ führt in die passende Liste
    showView('messages');
    openThread(m);
  }

  // Liste im Fenster: eigene Follower/Folge ich (name leer) oder die eines fremden Profils
  async function openPeople(which, name, known) {
    const d = $('peopleDialog'), box = $('peopleList');
    $('peopleTitle').textContent = which === 'followers' ? 'Follower' : 'Folge ich';
    box.replaceChildren();
    box.onclick = (e) => { if (e.target.closest('.member')) d.close(); };
    if (!d.open) d.showModal();
    if (!name) return loadPeople(which, box);
    message(box, 'Lade …', { loading: true });
    const people = known || await fetchPeople(name);
    box.replaceChildren();
    const names = people && people[which];
    if (!names) return message(box, 'Die Liste konnte nicht geladen werden.');
    if (!names.length) return message(box, which === 'followers' ? 'Noch keine Follower.' : 'Folgt noch niemandem.');
    for (const n of names) {
      const b = el('button', 'member');
      b.type = 'button';
      b.append(avatarFor(n, 'md'), el('span', null, n));
      b.onclick = () => { location.hash = '#/u/' + n; };
      box.append(b);
    }
  }
  async function fetchPeople(name) {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return null;
    try { const { data, error } = await sb.rpc('profile_people', { p_username: name }); if (error) throw error; return data; } catch (e) { return null; } // Migration 0041 fehlt noch
  }

  /* ---------- Melden und Sperren ---------- */
  const blocked = new Set();
  async function loadBlocks(sb) {
    try {
      const { data, error } = await sb.rpc('my_blocks');
      if (error) throw error;
      blocked.clear();
      (data || []).forEach((n) => blocked.add(n));
    } catch (e) { console.error(e); }
  }
  let repCtx = null;
  function askReport(user, rec, comment) {
    repCtx = { user, id: rec ? rec.id : null, comment };
    $('repWhat').textContent = user + (rec ? ' · ' + (rec.name || '') : '') + (comment ? ' · „' + comment.body + '“' : '');
    $('repReason').value = 'betrug';
    $('repNote').value = '';
    $('repError').textContent = '';
    $('reportDialog').showModal();
  }
  async function sendReport() {
    const c = repCtx, sb = Cloud.client();
    if (!c || !sb) return;
    $('repSend').disabled = true;
    try {
      const reason = $('repReason').value, note = $('repNote').value.trim() || null;
      const { error } = c.comment
        ? await sb.rpc('report_comment', { p_comment: c.comment.id, p_reason: reason, p_note: note })
        : await sb.rpc('report_user', { p_username: c.user, p_reason: reason, p_record_id: c.id, p_note: note });
      if (error) throw error;
      $('reportDialog').close();
      c.comment?.done();
      toast('Danke, wir schauen es uns an');
    } catch (e) {
      console.error(e);
      $('repError').textContent = (e && e.message) || 'Das hat nicht geklappt.';
    } finally { $('repSend').disabled = false; }
  }

  /* ---------- Interesse / Kaufanfrage ---------- */
  let intCtx = null;
  function askInterest(kind, to, rec) {
    intCtx = { kind, to, rec };
    const buy = rec.vis === 'sale';
    $('intTitle').textContent = buy ? 'Kaufanfrage' : 'Nachricht schicken';
    $('intMsgLbl').textContent = buy ? 'Nachricht (optional)' : 'Nachricht';
    $('intPayHint').hidden = $('intNoPay').hidden = !buy;
    $('intWhat').textContent = to + ' · ' + (rec.name || '');
    $('intMsg').value = '';
    $('intError').textContent = '';
    $('intMsg').placeholder = buy ? 'z. B. Ist es noch da?' : 'z. B. Wie fällt die Größe aus?';
    const priced = buy && rec.price != null;
    $('intAmtWrap').hidden = $('intAmtHint').hidden = !priced;
    if (priced) {
      $('intAmt').value = String(rec.price).replace('.', ',');
      $('intAmtHint').textContent = 'Preis ' + money(rec.price) + '. Du kannst höchstens 25 % darunter bieten, mindestens ' + money(Math.ceil(rec.price * 75) / 100) + '.';
    }
    $('interestDialog').showModal();
  }
  async function sendInterest() {
    const c = intCtx, sb = Cloud.client();
    if (!c || !sb) return;
    const buy = c.rec.vis === 'sale', text = $('intMsg').value.trim();
    if (!buy && !text) { $('intError').textContent = 'Bitte schreib etwas.'; return; }
    let amount = null;
    if (!$('intAmtWrap').hidden) {
      amount = Number($('intAmt').value.trim().replace(',', '.'));
      const price = Number(c.rec.price), min = Math.ceil(price * 75) / 100;
      if (!isFinite(amount) || !$('intAmt').value.trim()) { $('intError').textContent = 'Bitte gib dein Angebot ein.'; return; }
      if (amount > price) { $('intError').textContent = 'Das Angebot darf nicht über dem Preis liegen.'; return; }
      if (amount < min) { $('intError').textContent = 'Dein Angebot darf höchstens 25 % unter dem Preis liegen (mindestens ' + money(min) + ').'; return; }
    }
    $('intSend').disabled = true;
    try {
      // Nur Nachricht: Gibt es zu dem Teil schon eine Unterhaltung, kommt sie dort dazu (send_interest würde die erste überschreiben)
      let old = null;
      if (!buy) {
        const r = await sb.rpc('my_threads');
        if (r.error) throw r.error;
        old = (r.data || []).find((t) => t.kind === 'interest' && t.mine && t.other === c.to && t.record_id === c.rec.id);
      }
      const { error } = old
        ? await sb.rpc('send_reply', { p_interest: old.id, p_body: text, p_image: null })
        : await sb.rpc('send_interest', {
          p_to: c.to, p_kind: c.kind, p_record_id: c.rec.id,
          p_message: text || null, p_ref_item: null,
          ...(amount != null ? { p_amount: amount } : {}),
        });
      if (error) throw error;
      $('interestDialog').close();
      toast(buy ? 'Anfrage gesendet' : 'Nachricht gesendet');
      history.pushState(null, '', location.pathname + location.search); // weiter zu den Nachrichten, dort läuft die Unterhaltung
      await route();
      showView('messages');
    } catch (e) {
      console.error(e);
      $('intError').textContent = (e && e.message) || 'Das hat nicht geklappt.';
    } finally { $('intSend').disabled = false; }
  }

  /* ---------- Mitteilungen ---------- */
  async function loadInbox(markRead) {
    const sb = Cloud.client();
    if (!sb || !Cloud.user() || !navigator.onLine) return;
    let list;
    const lbox = $('inboxList');
    if (markRead && !lbox.children.length) { const sk = el('div', 'inbox-skel'); sk.setAttribute('role', 'status'); sk.setAttribute('aria-label', 'Lade Nachrichten'); sk.innerHTML = '<div class="skeleton"></div>'.repeat(4); lbox.replaceChildren(sk); }
    try {
      const { data, error } = await sb.rpc('my_threads');
      if (error) throw error;
      list = data || [];
    } catch (e) {
      console.error(e);
      if (markRead) { lbox.replaceChildren(); const n = el('div', 'notice error'); n.append(el('p', null, 'Die Nachrichten konnten nicht geladen werden.')); const b = el('button', 'btn', 'Nochmal versuchen'); b.type = 'button'; b.onclick = () => loadInbox(true); n.append(b); lbox.append(n); }
      return;
    }
    const unread = list.filter((x) => x.unread).length;
    $('inboxBadge').textContent = unread ? String(unread) : '';
    if (typeof Push !== 'undefined') Push.setBadge(unread);
    $('menuBtn').classList.toggle('has-unread', unread > 0 && !markRead);
    if (!markRead) return;
    inboxData = list;
    renderInbox();
  }
  // Kaufen = ich habe angefragt (oder mir bietet jemand etwas zu meinem Wunsch an), Verkaufen = jemand fragt nach meinem Teil (oder ich biete an)
  let inboxData = [], inboxTab = 'buy';
  const sideOf = (m) => (m.kind === 'team' || m.kind === 'direct' ? 'buy' : ((m.kind === 'interest') === m.mine ? 'buy' : 'sell'));
  // „heute“, „gestern“, sonst nur Tag und Monat (Jahr nur, wenn es ein anderes ist)
  function relDay(t) {
    const d = new Date(t), now = new Date();
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
    const ago = Math.round((day(now) - day(d)) / 864e5);
    if (ago <= 0) return 'heute';
    if (ago === 1) return 'gestern';
    return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', ...(d.getFullYear() === now.getFullYear() ? {} : { year: '2-digit' }) });
  }
  async function renderInbox() {
    const sb = Cloud.client();
    const box = $('inboxList');
    const buyN = inboxData.filter((m) => sideOf(m) === 'buy' && m.unread).length, sellN = inboxData.filter((m) => sideOf(m) === 'sell' && m.unread).length;
    $('msgBuyBadge').textContent = buyN || ''; $('msgSellBadge').textContent = sellN || '';
    document.querySelectorAll('#msgTabs .msg-tab[data-tab]').forEach((t) => { t.classList.toggle('active', t.dataset.tab === inboxTab); t.setAttribute('aria-selected', String(t.dataset.tab === inboxTab)); });
    const list = inboxData.filter((m) => sideOf(m) === inboxTab);
    $('inboxEmpty').classList.toggle('show', !thread && !list.length); // bei offenem Chat nie darüber zeigen
    if (!list.length) setEmpty($('inboxEmpty'), inboxTab === 'buy'
      ? { ic: 'chat', title: 'Keine Kauf-Nachrichten', text: 'Wenn du bei einem Teil nachfragst, erscheint die Unterhaltung hier.' }
      : { ic: 'chat', title: 'Keine Verkaufs-Nachrichten', text: 'Fragt jemand nach einem deiner Teile, erscheint es hier.' });
    box.replaceChildren();
    const rows = [];
    for (const m of list) {
      const row = el('button', 'inbox-item thread-row msg-row' + (m.unread ? ' unread' : ''));
      row.type = 'button';
      const subject = m.kind === 'team' ? 'Nachricht von JAWNZ' : m.kind === 'direct' ? 'Chat mit @' + m.other : m.kind === 'interest'
        ? (m.mine ? 'Interesse an „' : 'Interesse an deinem „') + (m.record_name || 'Teil') + '“'
        : (m.mine ? 'Zu „' : 'Zu deinem Wunsch „') + (m.record_name || 'Wunsch') + '“' + (m.ref_name ? ': ' + m.ref_name : '');
      const team = m.kind === 'team';
      // wie bei Vinted: links die Person, in der Mitte Name, Datum und letzte Nachricht, rechts das Foto vom Teil
      const face = team ? el('span', 'avatar msg-face msg-team', 'J') : avatarFor(m.other, 'msg-face');
      const main = el('span', 'msg-main');
      const top = el('span', 'thread-top');
      top.append(team ? el('b', 'msg-title', 'JAWNZ') : raw(el('b', 'msg-title', m.other)), el('span', 'muted small msg-date', relDay(m.last_at)));
      main.append(top);
      if (m.last_text) main.append(el('span', 'thread-last', (m.last_mine ? 'Du: ' : '') + m.last_text));
      if (!team && m.kind !== 'direct') main.append(raw(el('span', 'small msg-name', m.record_name || m.record_brand || 'Teil')));
      row.append(face, main);
      if (!team && m.kind !== 'direct') {
        const thumb = el('span', 'msg-thumb');
        const own = m.record_id && !m.mine && m.kind === 'interest' && typeof itemById === 'function' ? itemById(m.record_id) : null; // mein eigenes Teil: Foto liegt lokal
        if (own && own.blob) { const i = el('img'); i.alt = ''; i.src = urlFor(own); thumb.append(i); }
        else if (m.record_path) rows.push({ m, thumb });
        row.append(thumb);
      }
      row.onclick = () => openThread(m, subject);
      box.append(row);
    }
    if (rows.length && sb) { // Fotos der Teile nachladen (nur öffentliche sind abrufbar)
      const urls = await thumbUrls(sb, [...new Set(rows.map((r) => r.m.record_path))]);
      for (const { m, thumb } of rows) if (urls[m.record_path]) { const i = el('img'); i.alt = ''; i.src = urls[m.record_path]; thumb.append(i); }
    }
  }

  /* ---------- Unterhaltung ---------- */
  let thread = null, threadTimer = 0;
  function leaveThread() {
    clearInterval(threadTimer);
    thread = null;
    $('threadPane').hidden = true;
    document.body.classList.remove('in-thread');
    $('inboxList').hidden = false;
    $('msgTabs').hidden = false;
    document.querySelector('#view-messages .page-title').hidden = false;
  }
  function closeThread() { leaveThread(); loadInbox(true); }
  // Angebot der Unterhaltung als Karte: Verkäufer nimmt an oder lehnt ab, Käufer zieht zurück, nach der Annahme „verkauft“ oder wieder anbieten
  const OFFER_STATUS = { open: 'offen', accepted: 'angenommen', declined: 'abgelehnt', withdrawn: 'zurückgezogen' };
  function renderOffer(o) {
    const box = $('threadOffer');
    box.replaceChildren();
    $('threadItemAct').replaceChildren();
    box.hidden = !o;
    if (!o) return;
    const price = o.none ? '' : Number(o.amount).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
    const counter = !!o.by_seller; // Gegenangebot: der Verkäufer hat den Preis genannt, der Käufer antwortet
    if (!o.none) box.append(el('b', null, counter ? 'Gegenangebot' : 'Angebot'), el('span', null, price), el('span', 'offer-status', o.listing === 'sold' ? 'verkauft' : OFFER_STATUS[o.status] || o.status));
    const actions = el('div', 'offer-actions');
    const act = (label, cls, fn) => {
      const b = el('button', cls, label); b.type = 'button';
      b.onclick = async () => {
        b.disabled = true;
        try { await fn(); } catch (e) { console.error(e); toast((e && e.message) || 'Das hat nicht geklappt'); }
        refreshThread(true);
      };
      actions.append(b);
    };
    const rpc = async (name, args) => { const { error } = await Cloud.client().rpc(name, args); if (error) throw error; };
    // can_offer kommt vom Server (Migration 0067): der Verkäufer kann einen Preis nennen, solange das Teil frei ist
    const canCounter = !!(o.seller && o.can_offer);
    if (o.none) {
      // Der Knopf sitzt rechts im grauen Feld mit dem Teil, eine eigene Karte gibt es nicht (Handy: „Verhandeln“, Computer: „Angebot machen“)
      const phone = window.matchMedia('(max-width: 700px)').matches;
      const b = el('button', 'btn primary', phone ? 'Verhandeln' : 'Angebot machen'); b.type = 'button';
      b.onclick = () => askCounter(o);
      $('threadItemAct').append(b);
      box.hidden = true;
      return;
    } else if (o.listing === 'sold') {
      box.append(el('p', 'muted small offer-note', 'Dieses Teil ist verkauft.'));
      if (o.status === 'accepted') {
        if (!o.confirmed) {
          if (o.buyer) {
            box.append(el('p', 'muted small offer-note', 'Hast du das Teil bekommen und passt alles? Dann bestätige den Erhalt: Es landet in deinem Kleiderschrank, danach könnt ihr euch bewerten.'));
            act('Erhalt bestätigen, alles passt', 'btn primary', async () => {
              if (!(await askConfirm('Teil erhalten und alles in Ordnung? Es kommt in deinen Kleiderschrank und verschwindet beim Verkäufer.', 'Alles passt'))) return;
              await rpc('confirm_receipt', { p_offer: o.id });
              toast('Bestätigt, das Teil kommt in deinen Kleiderschrank');
              if (typeof Cloud !== 'undefined') Cloud.sync();
            });
          } else box.append(el('p', 'muted small offer-note', 'Sobald der Käufer den Erhalt bestätigt, wechselt das Teil in seinen Kleiderschrank. Danach könnt ihr euch bewerten.'));
        } else if (o.reviewed) box.append(el('p', 'muted small offer-note', 'Du hast diesen Kauf bewertet.'));
        else act('Bewertung abgeben', 'btn primary', () => askReview(o.id, thread.other));
      }
    } else if (o.status === 'open' && (counter ? o.seller : o.buyer)) { // mein Angebot, die andere Seite ist dran
      box.append(el('p', 'muted small offer-note', counter ? 'Der Käufer hat noch nicht geantwortet.' : 'Der Verkäufer hat noch nicht geantwortet.'));
      act('Zurückziehen', 'btn', () => rpc('answer_offer', { p_offer: o.id, p_action: 'withdraw' }));
    } else if (o.status === 'open') {
      if (counter) box.append(el('p', 'muted small offer-note', 'Der Verkäufer schlägt dir diesen Preis vor.'));
      act('Annehmen', 'btn primary', () => rpc('answer_offer', { p_offer: o.id, p_action: 'accept' }));
      if (canCounter) act('Gegenangebot', 'btn', () => askCounter(o));
      act('Ablehnen', 'btn', () => rpc('answer_offer', { p_offer: o.id, p_action: 'decline' }));
    } else if (o.status !== 'accepted') { // abgelehnt oder zurückgezogen: der Verkäufer kann trotzdem einen Preis nennen
      if (canCounter) act('Gegenangebot senden', 'btn', () => askCounter(o));
    } else {
      box.append(el('p', 'muted small offer-note', 'Die Bezahlung läuft direkt zwischen euch. Empfohlen: PayPal „Waren und Dienstleistungen“, sonst gibt es bei Betrug kein Geld zurück.'));
      if (o.seller) {
        act('Als verkauft markieren', 'btn primary', async () => {
          if (!(await askConfirm('Als verkauft markieren? Das Teil wird privat gestellt. Es wechselt in den Kleiderschrank des Käufers, sobald er den Erhalt bestätigt.', 'Verkauft'))) return;
          await rpc('mark_sold', { p_item: o.item_id });
          const it = typeof itemById === 'function' ? itemById(o.item_id) : null;
          if (it) {
            applyVisibility(it, 'private');
            await dbPut('items', it);
            if (typeof renderCloset === 'function') renderCloset();
          }
          toast('Als verkauft markiert');
        });
        act('Wieder anbieten', 'btn', async () => { await rpc('release_listing', { p_item: o.item_id }); toast('Wieder im Angebot'); });
      }
    }
    if (actions.children.length) box.append(actions);
  }
  /* Gegenangebot: der Verkäufer nennt im Chat seinen Preis */
  let cntCtx = null;
  function askCounter(o) {
    if (!thread) return;
    cntCtx = { thread: thread.id, price: o.price != null ? Number(o.price) : null };
    $('cntTitle').textContent = o.none ? 'Angebot machen' : 'Gegenangebot';
    $('cntWhat').textContent = thread.other + ' · ' + $('threadItem').textContent;
    $('cntHint').textContent = o.price == null ? 'Das Teil steht nicht zum Verkauf. Nimmt der Käufer an, wird es zu diesem Preis reserviert.'
      : 'Verkaufspreis ' + money(o.price) + (o.none ? '.' : ', geboten wurden ' + money(o.amount) + '.');
    $('cntAmt').value = '';
    $('cntError').textContent = '';
    $('cntSend').disabled = false;
    $('counterDialog').showModal();
  }
  async function sendCounter() {
    const c = cntCtx, sb = Cloud.client();
    if (!c || !sb || $('cntSend').disabled) return;
    const text = $('cntAmt').value.trim().replace(',', '.'), amount = Number(text);
    if (!text || !isFinite(amount) || amount < 1) { $('cntError').textContent = 'Bitte gib deinen Preis ein (mindestens 1 €).'; return; }
    if (c.price != null && amount > c.price) { $('cntError').textContent = 'Dein Preis darf nicht über dem Verkaufspreis liegen.'; return; }
    if (amount > 100000) { $('cntError').textContent = 'Der Preis darf höchstens 100.000 € sein.'; return; }
    $('cntSend').disabled = true;
    try {
      const { error } = await sb.rpc('send_counter_offer', { p_thread: c.thread, p_amount: Math.round(amount * 100) / 100 });
      if (error) throw error;
      $('counterDialog').close();
      toast('Gegenangebot gesendet');
      refreshThread(true);
    } catch (e) {
      console.error(e);
      $('cntError').textContent = (e && e.message) || 'Das hat nicht geklappt.';
    }
    $('cntSend').disabled = false;
  }
  async function refreshOffer() {
    const sb = Cloud.client();
    if (!thread || !sb) return;
    const id = thread.id;
    try {
      const { data, error } = await sb.rpc('thread_offer', { p_thread: id });
      if (error) throw error;
      if (thread && thread.id === id) renderOffer(data);
    } catch (e) { console.error(e); }
  }
  async function refreshThread(scroll) {
    const sb = Cloud.client();
    if (!thread || !sb) return;
    const id = thread.id;
    refreshOffer();
    let msgs;
    try {
      const { data, error } = await sb.rpc('thread_messages', { p_interest: id });
      if (error) throw error;
      msgs = data || [];
    } catch (e) {
      console.error(e);
      const b = $('threadMsgs');
      if (thread && thread.id === id && b.querySelector('.loading')) {
        b.replaceChildren();
        const n = el('div', 'notice error'); n.append(el('p', null, 'Die Unterhaltung konnte nicht geladen werden.'));
        const r = el('button', 'btn', 'Nochmal versuchen'); r.type = 'button'; r.onclick = () => refreshThread(true); n.append(r);
        b.append(n);
      }
      return;
    }
    if (!thread || thread.id !== id) return;
    const box = $('threadMsgs');
    const atEnd = scroll || box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    const paths = msgs.filter((m) => m.image).map((m) => m.image);
    let urls = {};
    if (paths.length) {
      try {
        const { data } = await sb.storage.from('chat').createSignedUrls(paths, 3600);
        for (const r of data || []) if (r.signedUrl) urls[r.path] = r.signedUrl;
      } catch (e) { /* die Bild-Absicherung holt die Links einzeln nach */ }
      if (!thread || thread.id !== id) return;
    }
    box.replaceChildren();
    for (const m of msgs) {
      const b = el('div', 'bubble' + (m.system ? ' system' : m.mine ? ' mine' : ''));
      if (m.system) b.append(el('b', 'bot-tag', 'JAWNZ Bot'));
      if (m.image) {
        const a = el('a', 'bubble-img');
        a.href = urls[m.image] || emptyLink('chat', m.image); a.target = '_blank'; a.rel = 'noopener';
        const im = el('img'); im.alt = 'Foto'; im.loading = 'lazy'; im.src = urls[m.image] || emptyLink('chat', m.image);
        im.onload = () => { if (atEnd) box.scrollTop = box.scrollHeight; };
        a.append(im); b.append(a);
      }
      if (m.text) b.append(m.system ? el('span', null, m.text) : raw(el('span', null, m.text)));
      b.append( el('time', 'muted small', new Date(m.at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })));
      box.append(b);
    }
    if (atEnd) box.scrollTop = box.scrollHeight;
  }
  function openThread(m, subject) {
    thread = { id: m.id, other: m.other, kind: m.kind };
    $('inboxList').hidden = true;
    $('msgTabs').hidden = true;
    $('inboxEmpty').classList.remove('show');
    document.querySelector('#view-messages .page-title').hidden = true;
    $('threadPane').hidden = false;
    document.body.classList.add('in-thread');
    // Team-Nachrichten: der graue Kasten „JAWNZ“ steht oben neben „Zurück“, Absender und Bildplatz entfallen
    const isTeam = m.kind === 'team', isDirect = m.kind === 'direct', headBox = document.querySelector('#threadPane .thread-head');
    $('threadWho').hidden = isTeam; $('threadThumb').hidden = isTeam;
    $('threadItemBox').hidden = isDirect;
    $('threadItemBox').classList.toggle('in-head', isTeam);
    $('threadItemWrap').hidden = isTeam || isDirect;
    if (isTeam) headBox.append($('threadItemBox')); else $('threadItemWrap').prepend($('threadItemBox'));
    $('threadWho').replaceChildren(m.kind === 'team' ? el('span', 'avatar md', 'J') : avatarFor(m.other, 'md'), el('span', null, m.kind === 'team' ? 'JAWNZ' : m.other));
    // Das Teil, um das es geht: kleines Bild, Name und Art der Anfrage
    $('threadItem').textContent = isDirect ? '' : m.kind === 'team' ? 'JAWNZ' : (m.record_name || (m.kind === 'interest' ? 'Teil' : 'Wunsch'));
    $('threadAbout').textContent = isDirect ? '' : m.kind === 'team' ? 'Nachricht von JAWNZ' : m.kind === 'interest'
      ? (m.mine ? 'Deine Anfrage zu diesem Teil' : 'Anfrage zu deinem Teil')
      : (m.mine ? 'Dein Angebot zu diesem Wunsch' : 'Angebot zu deinem Wunsch') + (m.ref_name ? ': ' + m.ref_name : '');
    const th = $('threadThumb');
    th.replaceChildren();
    const ownIt = m.record_id && !m.mine && m.kind === 'interest' && typeof itemById === 'function' ? itemById(m.record_id) : null;
    if (ownIt && ownIt.blob) { const i = el('img'); i.alt = ''; i.src = urlFor(ownIt); th.append(i); }
    else if (m.record_path && m.kind !== 'team' && Cloud.client()) thumbUrls(Cloud.client(), [m.record_path]).then((u) => { if (u[m.record_path] && thread && thread.id === m.id) { const i = el('img'); i.alt = ''; i.src = u[m.record_path]; th.replaceChildren(i); } });
    const owner = m.mine ? m.other : (Cloud.user() && Cloud.user().name);
    const box = $('threadItemBox');
    box.disabled = !(m.kind === 'interest' && m.record_id && owner);
    box.onclick = async () => {
      if (box.disabled) return;
      const sb = Cloud.client();
      let it = null;
      try { if (sb && navigator.onLine) { const r = await sb.rpc('thread_item', { p_thread: m.id }); if (!r.error) it = r.data; } } catch (e) { /* Migration 0051 fehlt noch: dann wie bisher zum Teil */ }
      if (!it || it.available) { location.hash = itemLink(owner, m.record_id); return; }
      showOldItem(it); // Anzeige ist nicht mehr öffentlich (verkauft oder übergeben): trotzdem ansehen
    };
    $('threadOffer').hidden = true;
    $('threadErr').hidden = true;
    $('threadInput').value = '';
    const tl = el('div', 'loading'); tl.append(el('span', 'spinner'), el('span', null, 'Lade …'));
    $('threadMsgs').replaceChildren(tl);
    refreshThread(true);
    clearInterval(threadTimer);
    threadTimer = setInterval(() => { if (document.hidden || !$('threadPane').offsetParent) return; refreshThread(false); }, 10000);
  }

  // Direktchat wie bei Instagram: einer je Person, ohne Teil. Die Datenbank gibt immer denselben zurück,
  // Kauf-Unterhaltungen mit derselben Person bleiben davon getrennt.
  async function openUserChat(name) {
    const sb = Cloud.client();
    if (!sb || !Cloud.user()) { loginGate('Nachrichten'); return; }
    if (!navigator.onLine) { toast('Für Nachrichten brauchst du eine Internetverbindung.'); return; }
    try {
      const { data: id, error } = await sb.rpc('open_direct_chat', { p_username: name });
      if (error) throw error;
      if (!id) throw new Error('Der Chat konnte nicht geöffnet werden.');
      history.pushState(null, '', location.pathname + location.search);
      await route();
      showView('messages');
      openThread({ id, other: name, kind: 'direct' });
    } catch (e) {
      console.error(e);
      toast((e && e.message) || 'Der Chat konnte nicht geöffnet werden.');
    }
  }
  // Foto verkleinern (längste Seite 1280 px) und als JPEG ablegen
  function shrinkPhoto(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('Foto'))), 'image/jpeg', 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Foto')); };
      img.src = url;
    });
  }
  async function sendReply(e, file) {
    if (e) e.preventDefault();
    const text = $('threadInput').value.trim();
    const sb = Cloud.client();
    if ((!text && !file) || !thread || !sb) return;
    const err = $('threadErr');
    err.hidden = true;
    if (!navigator.onLine) { err.textContent = 'Dafür brauchst du eine Internetverbindung.'; err.hidden = false; return; }
    const btn = $('threadForm').querySelector('button');
    btn.disabled = true;
    try {
      let path = null;
      if (file) {
        const blob = await shrinkPhoto(file);
        path = thread.id + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)) + '.jpg';
        const up = await sb.storage.from('chat').upload(path, blob, { contentType: 'image/jpeg' });
        if (up.error) throw up.error;
      }
      const { error } = await sb.rpc('send_reply', { p_interest: thread.id, p_body: text, p_image: path });
      if (error) throw error;
      $('threadInput').value = '';
      await refreshThread(true);
    } catch (x) {
      console.error(x);
      err.textContent = (x && x.message) || 'Senden hat nicht geklappt.';
      err.hidden = false;
    }
    btn.disabled = false;
  }
  function wireThread() {
    $('threadBack').onclick = closeThread;
    $('threadWho').onclick = () => { if (thread && thread.kind !== 'team') location.hash = '#/u/' + thread.other; };
    $('threadForm').onsubmit = (e) => sendReply(e);
    $('threadPhoto').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) sendReply(null, f); };
  }

  /* ---------- Eigenes Profil: Foto und Text ---------- */
  let ownCity = '';
  let ownBio = '';
  let ownAvatar = null; // Data-URL oder null
  let pendingAvatar; // undefined = unverändert, '' = entfernen, sonst neue Data-URL
  // Zeigt ein Profilbild, sonst den Anfangsbuchstaben
  function paintAvatar(node, url, name) {
    node.replaceChildren();
    node.classList.toggle('has-img', !!url);
    if (url) { const i = el('img'); i.alt = ''; i.src = url; node.append(i); } else node.textContent = ((name || '?')[0] || '?').toUpperCase();
  }
  // Profilbild anderer: einmal je Name vom Server holen und merken, dann den Buchstaben ersetzen
  const avatarCache = new Map();
  function avatarOf(name) {
    if (!avatarCache.has(name)) {
      const sb = Cloud.client();
      avatarCache.set(name, sb && navigator.onLine
        // ein fehlgeschlagener Abruf wird nicht gemerkt, damit das Bild beim nächsten Anzeigen noch einmal geholt wird
        ? sb.rpc('profile_avatar', { p_username: name }).then((r) => { if (r.error) { avatarCache.delete(name); return null; } return r.data || null; }, () => { avatarCache.delete(name); return null; })
        : Promise.resolve(null));
      if (!sb || !navigator.onLine) { const p = avatarCache.get(name); avatarCache.delete(name); return p; }
    }
    return avatarCache.get(name);
  }
  function avatarFor(name, cls) {
    const a = el('span', 'avatar' + (cls ? ' ' + cls : ''));
    paintAvatar(a, null, name);
    const me = Cloud.user();
    if (me && me.name === name && ownAvatar) paintAvatar(a, ownAvatar, name);
    else avatarOf(name).then((url) => { if (url) paintAvatar(a, url, name); });
    return a;
  }
  function paintOwnAvatars() {
    const u = Cloud.user();
    if ($('meAvatar')) paintAvatar($('meAvatar'), ownAvatar, u && u.name);
  }
  async function loadOwnText() {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return;
    try {
      const { data, error } = await sb.rpc('my_profile_text');
      if (error) throw error;
      $('profBio').value = (data && data.bio) || '';
      ownBio = (data && data.bio) || '';
      renderMeHead();
      ownCity = (data && data.city) || ''; // wird nicht mehr angezeigt oder bearbeitet, bleibt beim Speichern aber unverändert
      ownAvatar = (data && data.avatar) || null;
      paintOwnAvatars();
    } catch (e) { console.error(e); }
  }
  // Ausschnitt wählen: Bild verschieben und zoomen, Ergebnis 256 × 256 px
  const crop = { bmp: null, zoom: 1, x: 0, y: 0 }; // x, y: Verschiebung des Bildmittelpunkts in Zeichenpixeln
  const CN = 256;
  function cropDraw() {
    const c = $('pfCanvas'), g = c.getContext('2d'), b = crop.bmp;
    if (!b) return;
    const s = Math.max(CN / b.width, CN / b.height) * crop.zoom, w = b.width * s, h = b.height * s;
    const mx = (w - CN) / 2, my = (h - CN) / 2; // so weit darf verschoben werden, dass der Rand nie leer bleibt
    crop.x = Math.max(-mx, Math.min(mx, crop.x));
    crop.y = Math.max(-my, Math.min(my, crop.y));
    g.fillStyle = '#fff'; g.fillRect(0, 0, CN, CN);
    g.drawImage(b, (CN - w) / 2 + crop.x, (CN - h) / 2 + crop.y, w, h);
  }
  function cropResult() { cropDraw(); return $('pfCanvas').toDataURL('image/jpeg', 0.85); }
  async function startCrop(file) {
    if (crop.bmp && crop.bmp.close) crop.bmp.close();
    crop.bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    crop.zoom = 1; crop.x = 0; crop.y = 0;
    $('pfCrop').hidden = false;
    cropDraw();
  }
  // Zoom um einen Punkt (f: Abstand zur Mitte in Zeichenpixeln); nie weiter heraus als bis das Bild den Kreis füllt
  function cropZoomTo(z, fx, fy) {
    z = Math.max(1, Math.min(5, z));
    const r = z / crop.zoom;
    crop.x = fx - (fx - crop.x) * r; crop.y = fy - (fy - crop.y) * r;
    crop.zoom = z;
    cropDraw();
  }
  function wireCrop() {
    const c = $('pfCanvas');
    const pts = new Map(); // aktive Finger/Maus
    let last = null; // Stand der Geste: Mittelpunkt und Fingerabstand
    const k = () => CN / c.getBoundingClientRect().width;
    const local = (cx, cy) => { const r = c.getBoundingClientRect(); return [(cx - r.left - r.width / 2) * k(), (cy - r.top - r.height / 2) * k()]; };
    const gesture = () => {
      const p = [...pts.values()];
      const mx = p.reduce((s, q) => s + q.x, 0) / p.length, my = p.reduce((s, q) => s + q.y, 0) / p.length;
      return { mx, my, d: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 };
    };
    c.onpointerdown = (e) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); c.setPointerCapture(e.pointerId); last = gesture(); };
    c.onpointermove = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const g = gesture();
      crop.x += (g.mx - last.mx) * k(); crop.y += (g.my - last.my) * k();
      if (g.d && last.d) { const [fx, fy] = local(g.mx, g.my); cropZoomTo(crop.zoom * g.d / last.d, fx, fy); } else cropDraw();
      last = g;
    };
    c.onpointerup = c.onpointercancel = (e) => { pts.delete(e.pointerId); last = pts.size ? gesture() : null; };
    c.addEventListener('wheel', (e) => { e.preventDefault(); const [fx, fy] = local(e.clientX, e.clientY); cropZoomTo(crop.zoom * Math.exp(-e.deltaY / 300), fx, fy); }, { passive: false });
  }
  function openProfileEdit() {
    const u = Cloud.user();
    if (!u) return;
    pendingAvatar = undefined;
    $('pfCrop').hidden = true;
    $('pfAvatar').hidden = false;
    $('profMsg').textContent = '';
    $('profLink').value = profileLink(u.name);
    paintAvatar($('pfAvatar'), ownAvatar, u.name);
    $('pfPhotoDel').hidden = !ownAvatar;
    $('profileDialog').showModal();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // kein Fokusrahmen auf dem ersten Knopf
    loadOwnText().then(() => { if (pendingAvatar === undefined) { paintAvatar($('pfAvatar'), ownAvatar, u.name); $('pfPhotoDel').hidden = !ownAvatar; } });
  }
  async function saveOwnText() {
    const msg = $('profMsg');
    msg.className = 'pw-msg err';
    if (!Cloud.client() || !navigator.onLine) { msg.textContent = 'Dafür brauchst du eine Internetverbindung.'; return; }
    $('profTextSave').disabled = true;
    try {
      const sb = Cloud.client();
      const { error } = await sb.rpc('update_my_profile', { p_bio: $('profBio').value, p_city: ownCity });
      if (error) throw error;
      ownBio = $('profBio').value.trim();
      renderMeHead();
      if (!$('pfCrop').hidden) pendingAvatar = cropResult();
      if (pendingAvatar !== undefined) {
        const r = await sb.rpc('set_my_avatar', { p_avatar: pendingAvatar });
        if (r.error) throw r.error;
        ownAvatar = pendingAvatar || null;
        paintOwnAvatars();
      }
      $('profileDialog').close();
      toast('Profil gespeichert');
    } catch (e) { console.error(e); msg.textContent = 'Das hat nicht geklappt. Läuft die neueste Datenbank-Version?'; }
    $('profTextSave').disabled = false;
  }

  // Rückmeldung an den Melder: einmal zeigen, was aus den eigenen Meldungen wurde
  const OUTCOME = {
    hidden: 'Der gemeldete Eintrag wurde versteckt.',
    banned: 'Das Konto wurde gesperrt.',
    dismissed: 'Wir haben keinen Verstoß festgestellt.',
    done: 'Wir haben sie bearbeitet.',
  };
  async function checkReportUpdates() {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return;
    try {
      const { data, error } = await sb.rpc('my_report_updates');
      if (error || !Array.isArray(data) || !data.length) return;
      const text = data.length === 1
        ? 'Deine Meldung zu ' + (data[0].target || 'einem Konto') + ': ' + (OUTCOME[data[0].outcome] || OUTCOME.done)
        : data.map((r) => (r.target || 'Konto') + ': ' + (OUTCOME[r.outcome] || OUTCOME.done)).join('\n');
      await sb.rpc('ack_report_updates', { p_ids: data.map((r) => r.id) });
      await askConfirm('Danke für deine Meldung.\n' + text, 'OK', true);
    } catch (e) { /* Migration 0019 fehlt noch oder kein Netz */ }
  }
  /* ---------- Navigation ---------- */
  let routeKey = '';
  async function route() {
    const name = parseHash(), itm = parseItemHash(), otf = parseOutfitHash(), brand = parseBrandHash(), mine = parseMineHash();
    const was = viewing, prevKey = routeKey;
    viewing = !!name || !!itm || !!otf || !!brand || !!mine;
    routeKey = location.hash;
    const shrink = was && !viewing ? shrinkOut($('publicView'), prevKey) : null; // Rückbewegung vorbereiten, solange die Seite noch da ist
    body.classList.toggle('viewing-profile', viewing);
    body.classList.toggle('viewing-own', !!mine); // am Handy mit Logo, wie die Teil-Seite aus dem Feed
    body.classList.toggle('viewing-item', !!itm || !!mine); // Teil-Seite (fremd oder eigen): am Handy ohne Logo
    body.classList.toggle('viewing-brand', !!brand); // sieht am Handy aus wie die Suche (ohne Logo)
    if (brand || prevKey.startsWith('#/m/')) document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === (brand ? 'search' : topTab(state.view)))); // unten gehört die Marke zur Suche
    $('publicView').hidden = !viewing;
    $('landing').hidden = viewing || !body.classList.contains('guest');
    if (shrink) shrink();
    if (viewing) growIn($('publicView'), true, location.hash);
    if (name) await render(name);
    else if (itm) await renderItem(itm.name, itm.id, itm.comment);
    else if (otf) await renderOutfit(otf.name, otf.id);
    else if (brand) await renderBrand(brand);
    else if (mine) renderOwnItem(mine);
  }
  function leave() {
    const q = new URLSearchParams(location.search);
    q.delete('verwaltung'); // wer in der App weitergeht, ist nicht mehr „aus der Verwaltung“ da
    history.pushState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
    route();
  }

  function wire() {
    window.addEventListener('hashchange', route);
    document.querySelector('.tabs').addEventListener('click', () => { if (viewing) leave(); });
    $('meProfile').onclick = openProfileEdit;
    wireCrop();
    $('pfCancel').onclick = () => $('profileDialog').close();
    $('pfPhoto').onclick = () => $('pfFile').click();
    $('pfFile').onchange = async () => {
      const f = $('pfFile').files[0];
      $('pfFile').value = '';
      if (!f) return;
      try {
        await startCrop(f);
        pendingAvatar = null; // wird beim Speichern aus dem Ausschnitt erzeugt
        $('pfAvatar').hidden = true;
        $('pfPhotoDel').hidden = false;
      } catch (e) { console.error(e); toast('Das Bild konnte nicht gelesen werden.'); }
    };
    $('pfPhotoDel').onclick = () => { pendingAvatar = ''; $('pfCrop').hidden = true; $('pfAvatar').hidden = false; paintAvatar($('pfAvatar'), null, Cloud.user().name); $('pfPhotoDel').hidden = true; };
    $('profTextSave').onclick = saveOwnText;
    $('revClose').onclick = () => $('reviewsDialog').close();
    $('oldItemClose').onclick = () => $('oldItemDialog').close();
    $('ordersClose').onclick = () => $('ordersDialog').close();
    $('msgOrders').onclick = openOrders;
    $('peopleClose').onclick = () => $('peopleDialog').close();
    document.querySelectorAll('#msgTabs .msg-tab[data-tab]').forEach((t) => { t.onclick = () => { inboxTab = t.dataset.tab; renderInbox(); }; });
    $('intCancel').onclick = () => $('interestDialog').close();
    $('cntCancel').onclick = () => $('counterDialog').close();
    $('cntSend').onclick = sendCounter;
    $('cntAmt').onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendCounter(); } };
    $('repCancel').onclick = () => $('reportDialog').close();
    $('repSend').onclick = sendReport;
    $('intSend').onclick = sendInterest;
    $('profCopy').onclick = async () => {
      const text = $('profLink').value;
      try { await navigator.clipboard.writeText(text); toast('Link kopiert'); }
      catch (e) { $('profLink').select(); toast('Link markiert, bitte kopieren'); }
    };
    $('profPreview').onclick = async () => {
      const u = Cloud.user();
      if (!u) return;
      $('profileDialog').close();
      toast('Einen Moment …');
      try { await Cloud.sync(); } catch (e) { /* Vorschau zeigt dann den letzten Serverstand */ }
      location.hash = '#/u/' + u.name;
    };
  }

  // Wird vom Konto-Code nach dem Start (Gast oder angemeldet) aufgerufen
  async function start() {
    if (!started) { started = true; wire(); wireThread(); }
    if (Cloud.user()) { if (typeof Push !== 'undefined') Push.start(); loadInbox(false); loadSocial(); loadOwnText(); loadOwnRating(); checkReportUpdates(); }
    await route();
  }

  // Mitglieder nach Benutzername suchen (nur Profile mit öffentlichen Einträgen)
  async function search(q) {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) throw new Error('offline');
    const { data, error } = await sb.rpc('search_profiles', { p_query: q });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }

  // Öffentliche Teile anderer nach Marke oder Name suchen (Marke, Name oder Kategorie enthalten jedes Suchwort)
  async function fetchItems(q, f) {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) throw new Error('offline');
    const { data, error } = await sb.rpc('search_public_items', { p_query: q, p_color: (f && f.color) || null, p_size: (f && f.size) || null, p_brand: (f && f.brand) || null });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }
  // Treffer als Karten in `box` zeigen
  async function showItems(list, box, stale) {
    const sb = Cloud.client();
    box.replaceChildren();
    if (!list.length) return box.append(el('p', 'muted', 'Keine passenden Teile gefunden. Gefunden werden nur Teile, die andere öffentlich gestellt haben.'));
    const urls = await thumbUrls(sb, list.map((r) => r.path));
    if (stale()) return;
    box.replaceChildren();
    const grid = el('div', 'grid');
    for (const it of list) grid.append(feedCard(it, urls, 'items'));
    box.append(grid);
  }

  /* ---------- Markenseite (#/m/<marke>): alle öffentlichen Teile genau dieser Marke, weiter filterbar ---------- */
  let brandView = null; // Filter und Stelle der gezeigten Marke, damit „Zurück“ von einem Teil alles wieder so vorfindet
  // Marke antippen beginnt immer ohne alte Filter
  function openBrand(name) {
    brandView = null;
    noShrink = true; // vorwärts, also keine Rückbewegung der offenen Seite
    location.hash = brandLink(name);
  }
  const sameBrandKey = (s) => brandKey(s || '') || String(s || '').trim().toLowerCase();
  // Die Datenbank vergleicht Buchstaben genau: auch die bekannte Schreibweise und die ohne Sonderzeichen abfragen (Stüssy/Stussy, Levi's/Levis)
  function brandSpellings(name) {
    const known = KNOWN_BRANDS.find((b) => sameBrandKey(b) === sameBrandKey(name));
    const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f'’.]/g, '');
    return [...new Set([name, plain(name), known, known && plain(known)].filter(Boolean).map((s) => s.toLowerCase()))];
  }
  // Am Handy ist die Marke ein Filterfeld wie in der Suche. Eine gewählte oder bekannte Marke gilt genau (die Datenbank
  // findet auch Marken, die den Namen nur enthalten, etwa „Carhartt WIP“ bei „Carhartt“), halb Getipptes auch als Wortteil.
  async function brandItems(f) {
    const q = f.q.trim().length >= 2 ? f.q.trim() : '', brand = f.brand.trim(), size = f.size.trim();
    const offer = (list) => list.filter((r) => !f.kind || r.vis === f.kind);
    if (!brand && !q && !f.color && !size) return offer(await feed('items', null, null)); // alles geleert: wie in der Suche die neuesten Teile
    const spellings = brand ? brandSpellings(brand) : [null];
    const lists = await Promise.all(spellings.map((b) => fetchRelated(q, { color: f.color, size, brand: b })));
    const seen = new Set();
    let list = lists.flat().filter((r) => { const id = r.username + '/' + r.id; return !seen.has(id) && !!seen.add(id); });
    if (brand) {
      const key = sameBrandKey(brand);
      list = list.filter((r) => (f.exact ? sameBrandKey(r.brand) === key : sameBrandKey(r.brand).includes(key)));
    }
    return offer(list);
  }
  // Am Handy sieht die Seite aus wie die Ergebnisse der Suche: oben Zurück und Suchfeld, darunter die Filter mit der Marke.
  // Am Computer: Name der Marke, darunter Textfeld und Filter.
  async function renderBrand(name) {
    const box = $('publicView'), phone = phoneSearch();
    box.replaceChildren();
    const memo = brandView && brandView.name === name ? brandView : (brandView = { name, brand: name, exact: true, q: '', kind: '', color: '', size: '', y: 0 });
    const back = el('button', (phone ? 'so-back' : 'btn') + ' pub-back back-btn', phone ? '' : 'Zurück');
    back.type = 'button';
    back.setAttribute('aria-label', 'Zurück');
    back.onclick = () => { if (history.length > 1) history.back(); else leave(); };
    let token = 0, timer = null;
    const later = () => { clearTimeout(timer); timer = setTimeout(load, 300); };
    const field = (node, key, label) => {
      node.value = memo[key];
      node.setAttribute('aria-label', label);
      node.addEventListener('input', () => { memo[key] = node.value; later(); });
      return node;
    };
    const input = (placeholder, max) => Object.assign(el('input'), { type: 'text', placeholder, maxLength: max, autocomplete: 'off' });
    const select = (options) => { const s = el('select'); for (const [value, text] of options) s.append(new Option(text, value)); return s; };
    const search = field(input(phone ? '' : 'Teil suchen', 60), 'q', 'In dieser Marke suchen'); // am Handy leer: die Marke steht im Filter
    const filters = [
      field(select([['', 'Alle Angebote'], ['public', 'Öffentlich'], ['sale', 'Kaufen']]), 'kind', 'Angebot'),
      field(select([['', 'Farbe'], ...COLORS.map((c) => [c, c])]), 'color', 'Farbe'),
      field(input('Größe', 20), 'size', 'Größe'),
    ];
    const bar = el('div', 'so-filters brand-filters');
    const results = el('div', 'brand-results');
    results.addEventListener('click', (e) => { if (e.target.closest('.card')) memo.y = window.scrollY; }, true);
    if (phone) {
      const head = el('div', 'so-head brand-head'), wrap = el('div', 'so-field');
      for (const [k, v] of [['autocapitalize', 'off'], ['autocorrect', 'off'], ['spellcheck', 'false'], ['enterkeyhint', 'search']]) search.setAttribute(k, v);
      search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search.blur(); } });
      // Lupe und Foto-Knopf wie im Suchfeld der Suche; ein Foto führt zur Fotosuche
      const camera = document.querySelector('#view-search .so-photo').cloneNode(true), file = camera.querySelector('input');
      file.removeAttribute('id');
      file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) searchByPhoto(f); });
      wrap.append(document.querySelector('#view-search .so-lens').cloneNode(true), search, camera);
      head.append(back, wrap);
      const brand = input('Marke', 40);
      brand.value = memo.brand;
      brand.setAttribute('aria-label', 'Marke');
      const known = (v) => KNOWN_BRANDS.some((b) => sameBrandKey(b) === sameBrandKey(v));
      brand.addEventListener('input', () => { memo.brand = brand.value; memo.exact = known(brand.value); later(); });
      brand.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); brand.blur(); } });
      brand.addEventListener('brandtake', () => { memo.brand = brand.value; memo.exact = true; brand.blur(); clearTimeout(timer); load(); });
      bar.append(...filters, brand);
      brandSuggest(brand); // dieselben Vorschläge wie beim Hochladen
      box.append(head, bar, results);
    } else {
      bar.append(search, ...filters);
      box.append(back, raw(el('h2', 'brand-title', name)), bar, results);
    }
    async function load() {
      const my = ++token, stale = () => my !== token || !results.isConnected;
      if (stale()) return;
      const fail = (text) => { results.replaceChildren(); message(results, text, { retry: load }); };
      if (!Cloud.client() || !navigator.onLine) return fail('Für die Suche brauchst du eine Internetverbindung.');
      const grid = el('div', 'grid');
      results.replaceChildren(grid);
      skeletons(grid, 4);
      try {
        const list = await brandItems(memo);
        if (stale()) return;
        await showItems(list, results, stale);
        if (!stale() && memo.y) { window.scrollTo(0, memo.y); memo.y = 0; }
      } catch (e) { console.error(e); if (!stale()) fail('Die Suche ist gerade nicht verfügbar.'); }
    }
    window.scrollTo(0, 0);
    await load();
  }

  /* ---------- Feed ---------- */
  // kind: items, outfits, following (Teile von Profilen, denen ich folge) oder saved (gemerkte Teile, ohne Nachladen)
  async function feed(kind, before, color) {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) throw new Error('offline');
    if (kind === 'saved') {
      if (before) return [];
      const { data, error } = await sb.rpc('my_saves');
      if (error) throw error;
      const list = Array.isArray(data) ? data.slice() : [];
      try { const o = await sb.rpc('my_outfit_saves'); if (!o.error && Array.isArray(o.data)) list.push(...o.data); } catch (e) { /* Funktion fehlt noch */ }
      return list.sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')));
    }
    if (kind === 'picks') {
      const { data, error } = await sb.rpc('staff_pick_list');
      if (error) throw error;
      return before ? [] : (Array.isArray(data) ? data : []);
    }
    if (kind === 'foryou') {
      const { data, error } = await sb.rpc('feed_ranked', { p_offset: before || 0 });
      if (error) throw error;
      return Array.isArray(data) ? data : [];
    }
    const args = { p_kind: kind === 'outfits' ? 'outfits' : 'items', p_before: before || null, p_color: color || null };
    if (kind === 'following') args.p_mode = 'following';
    const { data, error } = await sb.rpc('feed_public', args);
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }
  // Stufe des Feeds (0 = neueste zuerst); ohne Netz oder bei Fehlern bleibt alles wie bisher
  async function feedStage() {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return 0;
    try { const { data, error } = await sb.rpc('feed_stage'); return error ? 0 : Number(data) || 0; } catch (e) { return 0; }
  }
  // Zeile „Marke · Größe · Zustand“: jede Angabe einzeln, damit nur feste Wörter übersetzt werden (true = vom Nutzer eingegeben)
  function subLine(tag, cls, parts) {
    const used = parts.filter(([text]) => text);
    if (!used.length) return null;
    const line = el(tag, cls + ' sub-line');
    for (const [text, own] of used) { const s = el('span', null, text); line.append(own ? raw(s) : s); }
    return line;
  }
  // Karte wie bei Vinted: Besitzer oben, Foto, darunter Marke (sonst Name), Größe · Zustand und Preis
  function feedCard(rec, urls, kind, opts = {}) {
    const c = el('div', 'card feed-card' + (kind === 'items' ? '' : ' feed-outfit'));
    const open = () => { location.hash = kind === 'items' ? itemLink(rec.username, rec.id) : outfitLink(rec.username, rec.id); };
    const owner = el('button', 'feed-owner');
    owner.type = 'button';
    owner.append(avatarFor(rec.username, 'sm'), raw(el('span', null, rec.username)));
    owner.onclick = () => { location.hash = '#/u/' + rec.username; };
    const img = el('button', 'img feed-img');
    img.type = 'button';
    img.setAttribute('aria-label', (rec.name || 'Eintrag') + ' von ' + rec.username + ' ansehen');
    if (urls[rec.path]) { const i = el('img'); i.alt = ''; i.loading = 'lazy'; i.decoding = 'async'; i.dataset.cat = rec.category || ''; i.src = urls[rec.path]; img.append(i); }
    img.onclick = open;
    const meta = el('div', 'meta');
    if (kind === 'items') {
      meta.append(raw(el('span', 'feed-name', rec.brand || rec.name || '')));
      const sub = subLine('span', 'muted small', [[rec.size, true], [rec.cond]]);
      if (sub) meta.append(sub);
      if (rec.vis === 'sale') meta.append(el('b', 'feed-price', rec.price != null ? money(rec.price) : 'Zum Verkauf'));
    } else {
      meta.append(rec.name ? raw(el('b', null, rec.name)) : el('b', null, 'Outfit'));
    }
    if (opts.owner === false) c.append(img, meta); else c.append(owner, img, meta);
    const me3 = Cloud.user();
    const setN = !me3 || me3.name !== rec.username ? withHeart(c, kind === 'items' ? 'item' : 'outfit', rec.username, rec.id) : null;
    if (kind === 'items' && rec.username && rec.id) likesFor(rec.username + '/' + rec.id, (n) => (setN ? setN(n) : meta.append(likeBadge(n))));
    return c;
  }
  async function showFeed(list, grid, kind) {
    const sb = Cloud.client();
    const urls = list.length ? await thumbUrls(sb, list.map((r) => r.path)) : {};
    const shape = kind === 'outfits' ? 'outfits' : 'items';
    for (const rec of list) grid.append(feedCard(rec, urls, rec.outfit ? 'outfits' : shape));
  }

  // Verlauf der Besitzer: oben, wer das Teil jetzt hat, darunter die Vorbesitzer vom neuesten zum ältesten. Namen führen zum Profil.
  function historyParts(current, currentNotes, former) {
    const day = (t) => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const ul = el('ul');
    const row = (name, notes, now) => {
      const li = el('li', now ? 'now' : null), b = el(name ? 'button' : 'div', 'hist-row');
      const text = el('span', 'hist-text'), sub = el('span', 'hist-sub');
      for (const n of notes) sub.append(el('span', null, n));
      text.append(raw(el('b', null, name ? '@' + name : '@?')), sub);
      b.append(avatarFor(name || '?', 'hist-av'), text);
      if (name) {
        b.type = 'button';
        b.onclick = () => { const d = b.closest('dialog'); if (d) d.close(); location.hash = '#/u/' + name; };
      }
      li.append(b);
      ul.append(li);
    };
    row(current, currentNotes, true);
    for (const e of [...former].reverse()) row(e.user, e.at ? ['bis ' + day(e.at)] : [], false);
    return [el('h3', null, 'Verlauf'), ul];
  }

  // Bilder öffentlicher Teile für die Startseite
  async function welcomePics(count) {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return [];
    const list = (await feed('items', null, null)).slice(0, count);
    const urls = await thumbUrls(sb, list.map((r) => r.path));
    return list.map((r) => urls[r.path]).filter(Boolean);
  }

  return { welcomePics, historyParts, showOwnItem, refreshOwnItem, avatarFor, reportComment: (user, comment) => askReport(user, null, comment), paintOwnAvatars, getOwnBio: () => ownBio, loadPeople, openPeople, openUserChat, openBrand, leave, start, search, fetchItems, showItems, feed, feedStage, showFeed, loadInbox, leaveThread };
})();
