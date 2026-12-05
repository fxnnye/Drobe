// Team-Seite, Bereich Seiten: Seitenbaum, Blöcke mit „/“, automatisches Speichern (Datenbank: Migration 0074)
(() => {
  const { el, btn, fmt, when, toast, call, person, avatar } = Team;
  // Art, Name, Suchwörter für „/“
  const KINDS = [['text', 'Text', 'text absatz'], ['heading', 'Überschrift', 'überschrift ueberschrift titel h'], ['todo', 'Checkliste', 'checkliste todo aufgabe haken'],
    ['bullet', 'Aufzählung', 'aufzählung aufzaehlung liste punkt'], ['link', 'Link', 'link url'], ['image', 'Bild', 'bild foto'], ['divider', 'Trennlinie', 'trennlinie linie divider']];
  const kindName = (k) => (KINDS.find((x) => x[0] === k) || ['', k])[1];
  const STORE = 'jawnz-team-pages';
  const view = { page: '', closed: {} };
  try { Object.assign(view, JSON.parse(localStorage.getItem(STORE)) || {}); } catch (e) { /* neu anfangen */ }
  const remember = () => { try { localStorage.setItem(STORE, JSON.stringify(view)); } catch (e) { /* egal */ } };

  let pages = [], blocks = [], root = null, treeBox = null, docBox = null;
  let doc = null; // die offene Seite: { id, nodes, form, ... }
  let onPhone = false; // am Handy: Liste oder Seite
  let archiveOpen = false, removedOpen = false;
  const signed = new Map();

  const rows = async (query) => { const { data, error } = await query; if (error) throw error; return data; };
  const me = () => Team.state.me;
  const live = () => pages.filter((p) => !p.archived_at);
  const byId = (id) => pages.find((p) => p.id === id) || null;
  const childrenOf = (id) => live().filter((p) => (id ? p.parent_id === id : !p.parent_id || !live().some((x) => x.id === p.parent_id)));
  const below = (id) => { const out = new Set([id]); let grew = true; while (grew) { grew = false; for (const p of pages) if (p.parent_id && out.has(p.parent_id) && !out.has(p.id)) { out.add(p.id); grew = true; } } return out; };
  const visible = () => Team.current === 'seiten' && root && root.isConnected;

  async function loadPages() { pages = await rows(Team.sb.from('team_page').select('*').order('created_at')); }
  const loadBlocks = async (id) => (id ? rows(Team.sb.from('team_block').select('*').eq('page_id', id).order('position').order('created_at')) : []);

  /* ---------- Sichern ---------- */
  // Alles Offene speichern; false, wenn noch eine Entscheidung aussteht
  async function flush() {
    if (!doc) return true;
    let ok = await doc.form.flush();
    for (const n of [...doc.nodes.values()]) if (n.form && !(await n.form.flush())) ok = false;
    const draft = doc.starter.value.trim();
    if (draft && !draft.startsWith('/')) { doc.starter.value = ''; if (!(await add('text', null, { body: draft }, true))) { doc.starter.value = draft; ok = false; } }
    return ok;
  }
  const dirty = () => !!doc && (doc.form.dirty() || [...doc.nodes.values()].some((n) => n.form && n.form.dirty()) || !!doc.starter.value.trim());
  window.addEventListener('beforeunload', (e) => { if (visible() && dirty()) { e.preventDefault(); e.returnValue = ''; } });
  // beim Tippen nach kurzer Pause speichern
  function typing(form, name, input, skip) {
    let timer = 0;
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { if (!form.clashed(name) && !(skip && skip())) form.save(name); }, 900); });
  }
  // Höhe an den Text anpassen; erst möglich, wenn das Feld sichtbar auf der Seite steht
  function grow(area, tries) {
    if (!area.isConnected || !area.offsetWidth) { if ((tries || 0) < 20) setTimeout(() => grow(area, (tries || 0) + 1), 50); return; }
    area.style.height = 'auto'; area.style.height = area.scrollHeight + 2 + 'px';
  }
  const regrow = () => { if (doc) for (const a of doc.box.querySelectorAll('textarea')) grow(a); };
  window.addEventListener('resize', () => { if (visible()) regrow(); });

  /* ---------- „/“-Menü ---------- */
  function slash(input, pick, active) {
    const menu = el('div', 'slash'); menu.hidden = true; menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', 'Block einfügen');
    let hits = [], at = 0;
    const close = () => { menu.hidden = true; };
    const choose = (k) => { close(); pick(k); };
    function paint() {
      menu.replaceChildren(...hits.map(([k, label], i) => {
        const b = btn(label, 'quiet', () => choose(k)); b.setAttribute('role', 'option'); b.setAttribute('aria-selected', String(i === at));
        b.onpointerdown = (e) => e.preventDefault(); // Eingabe behält den Fokus
        return b;
      }));
    }
    input.addEventListener('input', () => {
      const v = input.value;
      if (!v.startsWith('/') || v.includes('\n') || (active && !active())) return close();
      const q = v.slice(1).trim().toLowerCase();
      hits = KINDS.filter((k) => !q || k[2].split(' ').some((w) => w.startsWith(q))); at = 0;
      menu.hidden = !hits.length; paint();
    });
    input.addEventListener('keydown', (e) => {
      if (menu.hidden) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); choose(hits[at][0]); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    input.addEventListener('blur', () => setTimeout(close, 150));
    return menu;
  }

  /* ---------- Bilder (privater Speicher, kurzlebige Adressen) ---------- */
  async function address(path, again) {
    const old = signed.get(path);
    if (!again && old && old.until > Date.now()) return old.url;
    const { data, error } = await Team.sb.storage.from('team').createSignedUrl(path, 3600);
    if (error) throw error;
    signed.set(path, { url: data.signedUrl, until: Date.now() + 50 * 60000 });
    return data.signedUrl;
  }
  function picture(row) {
    const box = el('div', 'picture');
    const load = async (again) => {
      const fail = () => box.replaceChildren(el('span', 'muted small', 'Das Bild lädt gerade nicht.'), btn('Nochmal versuchen', 'quiet', () => load(true)));
      try {
        const url = await address(row.path, again);
        const img = el('img'); img.alt = row.body || 'Bild'; img.loading = 'lazy';
        const link = el('a'); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.append(img);
        img.onerror = () => { if (!again) load(true); else fail(); }; // abgelaufene Adresse einmal erneuern
        img.src = url; box.replaceChildren(link);
      } catch (e) { console.error(e); fail(); }
    };
    box.append(el('span', 'muted small', 'Bild lädt …')); load(false);
    return box;
  }
  async function shrink(file) {
    if (file.type === 'image/gif') return file;
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = el('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = (type) => new Promise((done) => c.toBlob(done, type, 0.85));
    let out = await blob('image/webp');
    if (!out || out.type !== 'image/webp') { // z. B. Safari: JPEG, durchsichtige Flächen weiß
      const g = c.getContext('2d'); g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      out = await blob('image/jpeg');
    }
    return out;
  }
  function pickImage(after, replaced) {
    const input = el('input'); input.type = 'file'; input.accept = 'image/jpeg,image/png,image/webp,image/gif';
    input.onchange = async () => {
      const file = input.files && input.files[0]; if (!file) return;
      toast('Bild wird hochgeladen …');
      try {
        const blob = await shrink(file);
        if (blob.size > 5242880) { toast('Das Bild ist größer als 5 MB.', true); return; }
        const path = me() + '/' + crypto.randomUUID() + '.' + (blob.type.split('/')[1] || 'jpg');
        const { error } = await Team.sb.storage.from('team').upload(path, blob, { contentType: blob.type });
        if (error) throw error;
        if (await add('image', after, { path }) && replaced) await remove(replaced);
      } catch (e) { console.error(e); toast('Das Bild konnte nicht hochgeladen werden.', true); }
    };
    input.click();
  }

  /* ---------- Blöcke anlegen und entfernen ---------- */
  async function add(kind, after, extra, quiet) {
    const o = extra || {};
    const r = await call('team_block_add', { p_page: doc.id, p_kind: kind, p_after: after || null, p_body: o.body || '', p_url: o.url || '', p_path: o.path || null });
    if (r.failed) return null;
    if (!quiet) {
      await sync();
      const n = doc && doc.nodes.get(r.data.block.id);
      if (n && n.focus) n.focus(); else if (doc && !after) doc.starter.focus();
    }
    return r.data.block;
  }
  async function remove(id) { if (!(await call('team_block_archive', { p_id: id, p_archived: true })).failed) await sync(); }
  // Auswahl aus dem „/“-Menü eines leeren Blocks: der neue Block tritt an seine Stelle
  async function replace(id, kind) {
    const n = doc.nodes.get(id); if (n.input) n.input.value = '';
    if (kind === 'image') { pickImage(id, id); return; }
    const made = await add(kind, id, {}, true); if (!made) return;
    await call('team_block_archive', { p_id: id, p_archived: true });
    await sync(); const next = doc.nodes.get(made.id); if (next && next.focus) next.focus();
  }

  /* ---------- Ein Block ---------- */
  function blockNode(row) {
    const box = el('div', 'blk blk-' + row.kind); box.dataset.id = row.id;
    const main = el('div', 'blkmain'), who = el('div', 'blkwho'), menu = el('div', 'blkmenu'); menu.hidden = true;
    const node = { box, row, kind: row.kind, form: null, input: null, focus: null, check: null };
    node.meta = (r) => {
      node.row = r;
      const p = person(r.created_by, r.created_by_name); box.dataset.color = p.color || '';
      const first = el('div', 'by'); first.append(avatar(p, 'mini'), el('span', null, p.username + ' · ' + when(r.created_at))); first.title = fmt(r.created_at);
      who.replaceChildren(first);
      if (r.edited_at) who.append(el('div', null, 'bearbeitet von ' + person(r.edited_by, r.edited_by_name).username + ', ' + when(r.edited_at)));
      if (node.check) {
        node.check.checked = r.done; box.classList.toggle('done', r.done);
        if (r.done) who.append(el('div', null, 'abgehakt von ' + person(r.done_by, r.done_by_name).username + ', ' + when(r.done_at)));
      }
    };
    if (row.kind !== 'divider') {
      node.form = Team.autosave({
        row, onRow: (r) => node.meta(r),
        asValue: (name, raw) => (name === 'url' ? (raw.trim() && !/^[a-z]+:/i.test(raw.trim()) ? 'https://' + raw.trim() : raw.trim()) : raw),
        readable: (name, v) => v || 'nichts',
        async store(name, value, base) {
          const send = () => call('team_block_update', { p_id: row.id, p_patch: { [name]: value }, p_base: { [name]: base } });
          let r = await send();
          if (!r.failed && r.data.gone) {
            const by = person(r.data.row.edited_by, r.data.row.edited_by_name).username;
            if (!window.confirm(by + ' hat diesen Block inzwischen entfernt. Wiederherstellen und deine Fassung speichern?\n\nDeine Fassung: ' + value)) return { data: { ok: true, row: r.data.row } };
            if ((await call('team_block_archive', { p_id: row.id, p_archived: false })).failed) return { failed: true };
            r = await send();
          }
          return r;
        },
      });
    }
    const field = (name, input, label) => { const w = node.form.field(name, '', input); input.setAttribute('aria-label', label); return w; };
    const area = (cls, placeholder) => {
      const a = el('textarea', cls); a.rows = 1; a.maxLength = 10000; a.placeholder = placeholder;
      const w = field('body', a, kindName(row.kind));
      const empty = () => node.row.body === '';
      const list = slash(a, (k) => replace(row.id, k), empty);
      typing(node.form, 'body', a, () => empty() && a.value.startsWith('/'));
      a.addEventListener('input', () => grow(a));
      a.addEventListener('keydown', async (e) => {
        if (e.isComposing || e.defaultPrevented) return;
        const single = row.kind !== 'text';
        if (e.key === 'Enter' && single && !e.shiftKey) {
          e.preventDefault();
          if (!a.value && (row.kind === 'todo' || row.kind === 'bullet')) { if (!(await call('team_block_update', { p_id: row.id, p_patch: { kind: 'text' }, p_base: { kind: row.kind } })).failed) { await sync(); doc.nodes.get(row.id).focus(); } return; }
          if (await node.form.flush()) await add(row.kind === 'heading' ? 'text' : row.kind, row.id);
        } else if (e.key === 'Backspace' && !a.value && empty()) { e.preventDefault(); const prev = box.previousElementSibling; await remove(row.id); const p = prev && doc.nodes.get(prev.dataset.id); if (p && p.focus) p.focus(); }
      });
      node.input = a; node.focus = () => { a.focus(); a.setSelectionRange(a.value.length, a.value.length); };
      setTimeout(() => grow(a), 0);
      const wrap = el('div', 'grow'); wrap.append(w, list);
      return wrap;
    };
    if (row.kind === 'heading') main.append(area('blockinput heading', 'Überschrift'));
    else if (row.kind === 'text') main.append(area('blockinput', 'Text, oder „/“ für Blöcke'));
    else if (row.kind === 'bullet') main.append(el('span', 'dot', '•'), area('blockinput', 'Punkt'));
    else if (row.kind === 'todo') {
      node.check = el('input'); node.check.type = 'checkbox'; node.check.setAttribute('aria-label', 'Erledigt');
      node.check.onchange = async () => { await call('team_block_done', { p_id: row.id, p_done: node.check.checked }); await sync(); };
      main.append(node.check, area('blockinput', 'Zu erledigen'));
    } else if (row.kind === 'divider') main.append(el('hr'));
    else if (row.kind === 'image') {
      const caption = el('input', 'blockinput caption'); caption.maxLength = 300; caption.placeholder = 'Bildunterschrift';
      const w = field('body', caption, 'Bildunterschrift'); typing(node.form, 'body', caption);
      node.input = caption;
      const col = el('div', 'grow'); col.append(picture(row), w); main.append(col);
    } else if (row.kind === 'link') {
      const col = el('div', 'grow'), shown = el('div', 'linkshown'), edit = el('div', 'linkedit');
      const url = el('input'); url.type = 'url'; url.inputMode = 'url'; url.maxLength = 2000; url.placeholder = 'https://…';
      const label = el('input'); label.maxLength = 300; label.placeholder = 'Beschriftung (freiwillig)';
      edit.append(field('url', url, 'Adresse'), field('body', label, 'Beschriftung'), btn('Fertig', null, async () => { if (await node.form.flush()) { editing = false; draw(); } }));
      typing(node.form, 'body', label);
      let editing = !row.url;
      const draw = () => {
        const r = node.form.row;
        edit.hidden = !editing; shown.hidden = editing;
        if (!r.url) { edit.hidden = false; shown.hidden = true; return; }
        const a = el('a', null, r.body || r.url); a.href = /^https?:\/\//i.test(r.url) ? r.url : '#'; a.target = '_blank'; a.rel = 'noopener noreferrer';
        shown.replaceChildren(a, btn('Ändern', 'quiet', () => { editing = true; draw(); url.focus(); }));
      };
      const meta = node.meta; node.meta = (r) => { meta(r); if (!edit.contains(document.activeElement)) draw(); };
      col.append(shown, edit); main.append(col); node.focus = () => url.focus();
      setTimeout(draw, 0);
    }
    const open = btn('⋯', 'quiet blkopen', () => { menu.hidden = !menu.hidden; open.setAttribute('aria-expanded', String(!menu.hidden)); });
    open.setAttribute('aria-label', 'Block-Menü'); open.setAttribute('aria-expanded', 'false');
    const act = (label, fn) => btn(label, 'quiet', () => { menu.hidden = true; fn(); });
    const move = async (step) => { await call('team_block_move', { p_id: row.id, p_step: step }); await sync(); };
    menu.append(act('+ Darunter', () => add('text', row.id)), act('↑ Hoch', () => move(-1)), act('↓ Runter', () => move(1)),
      act('Entfernen', () => remove(row.id)));
    box.append(main, who, open, menu);
    node.meta(row);
    return node;
  }

  function paintBlocks() {
    const active = blocks.filter((b) => !b.archived_at);
    const held = document.activeElement, from = held && held.selectionStart, to = held && held.selectionEnd;
    const keep = new Set();
    let at = doc.list.firstChild;
    for (const row of active) {
      let n = doc.nodes.get(row.id);
      if (!n || n.kind !== row.kind) { if (n) { if (at === n.box) at = at.nextSibling; n.box.remove(); } n = blockNode(row); doc.nodes.set(row.id, n); }
      else if (n.form) n.form.adopt(row); // übernimmt nur Felder ohne eigene ungespeicherte Eingabe
      else n.meta(row);
      if (n.input && n.input.tagName === 'TEXTAREA') setTimeout(() => grow(n.input), 0);
      keep.add(row.id);
      if (n.box === at) at = at.nextSibling; else doc.list.insertBefore(n.box, at);
    }
    for (const [id, n] of doc.nodes) {
      if (keep.has(id)) continue;
      // von anderen entfernt, hier steht aber noch Ungespeichertes: stehen lassen und nachfragen
      if (n.form && n.form.dirty() && blocks.some((b) => b.id === id && b.archived_at)) { if (!n.asking) { n.asking = true; n.form.flush().finally(() => { n.asking = false; }); } continue; }
      n.box.remove(); doc.nodes.delete(id);
    }
    if (held && held !== document.activeElement && doc.list.contains(held)) { held.focus(); if (from != null && held.setSelectionRange) held.setSelectionRange(from, to); }
    const gone = blocks.filter((b) => b.archived_at && (b.body.trim() || b.url || b.path || b.kind === 'divider'));
    doc.removed.replaceChildren();
    if (!gone.length) return;
    const head = btn((removedOpen ? '▾ ' : '▸ ') + 'Entfernte Blöcke (' + gone.length + ')', 'quiet', () => { removedOpen = !removedOpen; paintBlocks(); });
    head.setAttribute('aria-expanded', String(removedOpen));
    doc.removed.append(head);
    if (removedOpen) for (const b of gone) {
      const line = el('div', 'line'), txt = el('div', 'txt');
      txt.append(el('div', 'excerpt', b.body || b.url || kindName(b.kind)), el('span', 'muted small', kindName(b.kind) + ' · entfernt von ' + person(b.edited_by, b.edited_by_name).username + ', ' + fmt(b.edited_at)));
      line.append(txt, btn('Zurückholen', null, async () => { await call('team_block_archive', { p_id: b.id, p_archived: false }); await sync(); }));
      doc.removed.append(line);
    }
  }

  /* ---------- Die offene Seite ---------- */
  function buildDoc(page) {
    const d = { id: page.id, nodes: new Map() };
    const bar = el('div', 'docbar'); d.crumbs = el('div', 'crumbs muted small'); d.actions = el('div', 'docactions');
    bar.append(btn('← Alle Seiten', 'quiet back', async () => { if (await flush()) { onPhone = false; shell(); } else toast('Es gibt noch Ungespeichertes. Bitte zuerst entscheiden.', true); }), d.crumbs, d.actions);
    d.banner = el('div');
    d.meta = el('div', 'muted small docmeta');
    d.form = Team.autosave({
      row: page, onRow: (p) => { pages = pages.map((x) => (x.id === p.id ? p : x)); paintMeta(p); paintTree(); },
      store: (name, value, base) => call('team_page_update', { p_id: d.id, p_patch: { [name]: value }, p_base: { [name]: base } }),
      asValue: (name, raw) => raw.trim(), readable: (name, v) => v,
    });
    const title = el('input', 'doctitle'); title.maxLength = 200; title.placeholder = 'Titel';
    const titleField = d.form.field('title', '', title); title.setAttribute('aria-label', 'Seitentitel');
    typing(d.form, 'title', title, () => !title.value.trim());
    d.title = title;
    d.list = el('div', 'blocks');
    d.starter = el('textarea', 'blockinput starter'); d.starter.rows = 1; d.starter.maxLength = 10000; d.starter.placeholder = 'Schreiben, oder „/“ für Blöcke'; d.starter.setAttribute('aria-label', 'Neuer Block');
    const pick = (kind) => { d.starter.value = ''; if (kind === 'image') pickImage(null); else add(kind, null); };
    const menu = slash(d.starter, pick);
    d.starter.addEventListener('input', () => grow(d.starter));
    d.starter.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.defaultPrevented) return;
      e.preventDefault(); const body = d.starter.value.trim(); if (!body) return;
      d.starter.value = ''; grow(d.starter);
      if (await add('text', null, { body }, true)) { await sync(); d.starter.focus(); } else d.starter.value = body;
    });
    const plus = btn('+ Block', 'quiet', () => { if (!menu.hidden) { menu.hidden = true; return; } d.starter.value = '/'; d.starter.focus(); d.starter.dispatchEvent(new Event('input')); });
    const start = el('div', 'startrow'); const wrap = el('div', 'grow'); wrap.append(d.starter, menu); start.append(plus, wrap);
    d.removed = el('div', 'removed');
    d.box = el('div'); d.box.append(bar, d.banner, titleField, d.meta, d.list, start, d.removed);
    doc = d;
    paintMeta(page);
    return d;
  }
  function paintMeta(p) {
    if (!doc || doc.id !== p.id) return;
    let text = 'von ' + person(p.created_by, p.created_by_name).username + ', ' + fmt(p.created_at);
    if (p.edited_at) text += ' · bearbeitet von ' + person(p.edited_by, p.edited_by_name).username + ', ' + fmt(p.edited_at);
    doc.meta.textContent = text; doc.meta.dataset.color = person(p.created_by).color || '';
    const path = []; for (let up = byId(p.parent_id), i = 0; up && i < 20; up = byId(up.parent_id), i++) path.unshift(up);
    doc.crumbs.replaceChildren(...path.flatMap((x) => [btn(x.title, 'quiet', () => open(x.id)), el('span', null, '/')]));
    if (!doc.actions.contains(document.activeElement)) {
      const move = el('select'); move.setAttribute('aria-label', 'Seite verschieben');
      const mine = below(p.id);
      for (const [v, label] of [['-', 'Verschieben …'], ['', 'Oberste Ebene'], ...live().filter((x) => !mine.has(x.id)).map((x) => [x.id, 'unter „' + x.title + '“'])]) { const o = el('option', null, label); o.value = v; move.append(o); }
      move.onchange = async () => {
        const to = move.value || null; if (move.value === '-') return;
        const r = await call('team_page_update', { p_id: p.id, p_patch: { parent_id: to }, p_base: { parent_id: byId(p.id).parent_id } });
        if (!r.failed && !r.data.ok) toast('Die Seite wurde inzwischen von jemand anderem verschoben.', true);
        move.blur(); await sync();
      };
      doc.actions.replaceChildren(btn('+ Unterseite', 'quiet', () => create(p.id)), move, btn('Archivieren', 'quiet', () => archive(p.id)));
    }
    doc.banner.replaceChildren();
    if (p.archived_at) {
      const w = el('div', 'clash'); w.setAttribute('role', 'alert');
      w.append(el('b', null, person(p.edited_by, p.edited_by_name).username + ' hat diese Seite archiviert.'), btn('Zurückholen', null, async () => { await call('team_page_archive', { p_id: p.id, p_archived: false }); await sync(); }));
      doc.banner.append(w);
    }
  }

  /* ---------- Seitenbaum ---------- */
  function paintTree() {
    if (!treeBox) return;
    const branch = (parent, depth) => childrenOf(parent).flatMap((p) => {
      const kids = childrenOf(p.id), shut = !!view.closed[p.id];
      const row = el('div', 'node'); row.style.setProperty('--depth', Math.min(depth, 6));
      const fold = btn(kids.length ? (shut ? '▸' : '▾') : '', 'quiet twist', () => { view.closed[p.id] = !shut; remember(); paintTree(); });
      fold.disabled = !kids.length; fold.setAttribute('aria-label', (shut ? 'Ausklappen: ' : 'Einklappen: ') + p.title);
      const name = btn(p.title, 'quiet name', () => open(p.id)); name.setAttribute('aria-current', String(!!doc && doc.id === p.id));
      const sub = btn('+', 'quiet sub', () => create(p.id)); sub.setAttribute('aria-label', 'Unterseite in ' + p.title); sub.title = 'Unterseite';
      row.append(fold, name, sub);
      return [row, ...(shut ? [] : branch(p.id, depth + 1))];
    });
    const parts = [btn('+ Neue Seite', 'primary', () => create(null)), ...branch(null, 0)];
    if (!live().length) parts.push(el('p', 'empty', 'Noch keine Seite.'));
    // im Archiv nur die obersten: deren Unterseiten kommen beim Zurückholen mit
    const old = pages.filter((p) => p.archived_at && !(byId(p.parent_id) && byId(p.parent_id).archived_at === p.archived_at));
    if (old.length) {
      const head = btn((archiveOpen ? '▾ ' : '▸ ') + 'Archiv (' + old.length + ')', 'quiet arch', () => { archiveOpen = !archiveOpen; paintTree(); });
      head.setAttribute('aria-expanded', String(archiveOpen)); parts.push(head);
      if (archiveOpen) for (const p of old) {
        const line = el('div', 'line'), txt = el('div', 'txt');
        txt.append(el('div', null, p.title), el('span', 'muted small', person(p.edited_by, p.edited_by_name).username + ', ' + when(p.edited_at)));
        line.append(txt, btn('Zurück', 'quiet', async () => { if (!(await call('team_page_archive', { p_id: p.id, p_archived: false }, 'Seite zurückgeholt.')).failed) { await sync(); open(p.id); } }));
        parts.push(line);
      }
    }
    treeBox.replaceChildren(...parts);
  }
  function shell() {
    if (!root) return;
    root.classList.toggle('reading', onPhone && !!doc);
    if (doc) { if (doc.box.parentNode !== docBox) docBox.replaceChildren(doc.box); }
    else docBox.replaceChildren(el('p', 'empty', live().length ? 'Wähle links eine Seite.' : 'Lege deine erste Seite an.'));
    paintTree();
    setTimeout(regrow, 0);
  }

  async function create(parent) {
    if (!(await flush())) { toast('Es gibt noch Ungespeichertes. Bitte zuerst entscheiden.', true); return; }
    const r = await call('team_page_create', { p_title: 'Neue Seite', p_parent: parent });
    if (r.failed) return;
    if (parent) view.closed[parent] = false;
    await loadPages(); await open(r.data.page.id);
    doc.title.focus(); doc.title.select();
  }
  async function archive(id) {
    const n = [...below(id)].filter((x) => x !== id && byId(x) && !byId(x).archived_at).length;
    if (!window.confirm('Seite ins Archiv legen?' + (n ? ' Ihre ' + n + (n === 1 ? ' Unterseite kommt' : ' Unterseiten kommen') + ' mit.' : '') + ' Du kannst sie dort zurückholen.')) return;
    if (!(await flush())) return;
    if ((await call('team_page_archive', { p_id: id, p_archived: true }, 'Seite archiviert.')).failed) return;
    doc = null; view.page = ''; onPhone = false; remember(); await loadPages(); shell();
  }
  let opening = 0;
  async function open(id) {
    if (doc && doc.id !== id && !(await flush())) { toast('Es gibt noch Ungespeichertes. Bitte zuerst entscheiden.', true); return; }
    onPhone = true;
    if (doc && doc.id === id) { shell(); return; }
    const turn = ++opening;
    let next;
    try { next = await loadBlocks(id); } catch (e) { console.error(e); toast('Die Seite konnte nicht geladen werden.', true); return; }
    if (turn !== opening || !byId(id)) return;
    view.page = id; remember(); removedOpen = false;
    blocks = next; buildDoc(byId(id)); shell(); paintBlocks();
    window.scrollTo({ top: 0 });
  }
  // Stand der anderen holen, ohne eigene Eingaben anzurühren
  let syncing = 0;
  async function sync() {
    const turn = ++syncing, id = doc && doc.id;
    try {
      const [next] = await Promise.all([loadBlocks(id), loadPages()]);
      if (turn !== syncing || !visible() || (doc && doc.id) !== id) return;
      if (doc) { blocks = next; const p = byId(id); if (p) { doc.form.adopt(p); } paintBlocks(); }
      paintTree();
    } catch (e) { console.error(e); }
  }
  setInterval(() => { if (visible() && !document.hidden) sync(); }, 10000);
  document.addEventListener('visibilitychange', () => { if (visible() && !document.hidden) sync(); });
  Team.leave.push(() => { doc = null; pages = []; blocks = []; root = treeBox = docBox = null; signed.clear(); });

  // aus Übersicht und Suche: Seite zeigen, auf Wunsch beim gefundenen Block
  Team.openPage = async (id, blockId) => {
    view.page = id; remember();
    await Team.go('seiten');
    if (!visible()) return;
    if (!byId(id)) { toast('Die Seite gibt es nicht mehr.', true); return; }
    await open(id);
    const n = blockId && doc && doc.nodes.get(blockId);
    if (n) { n.box.scrollIntoView({ block: 'center' }); flashing(n.box); }
  };
  const flashing = (node) => { node.classList.add('found-here'); setTimeout(() => node.classList.remove('found-here'), 2500); };

  Team.PAGES.seiten = {
    title: 'Seiten', order: 4, wide: true,
    flush: () => (visible() ? flush() : Promise.resolve(true)),
    async render(box) {
      await loadPages();
      const keep = byId(view.page) && !byId(view.page).archived_at ? view.page : (childrenOf(null)[0] || {}).id;
      const next = keep ? await loadBlocks(keep) : [];
      box.className = 'notes'; root = box; doc = null;
      treeBox = el('div', 'tree'); docBox = el('div', 'doc'); box.append(treeBox, docBox);
      if (keep) { blocks = next; buildDoc(byId(keep)); }
      shell();
      if (doc) paintBlocks();
    },
  };
})();
