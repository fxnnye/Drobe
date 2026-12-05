// Team-Seite, Bereich Chat: Kanäle, Antworten, Reaktionen, Anpinnen, Umwandeln, live (Datenbank: Migration 0073)
(() => {
  const { el, btn, fmt, when, toast, call, person, avatar } = Team;
  const EMOJI = ['👍', '❤️', '😂', '🎉', '👀', '✅'];
  const PAGE = 200;
  const STORE = 'jawnz-team-chat';
  const saved = { channel: '', read: {} };
  try { Object.assign(saved, JSON.parse(localStorage.getItem(STORE)) || {}); } catch (e) { /* neu anfangen */ }
  const remember = () => { try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch (e) { /* egal */ } };

  let channels = [], messages = new Map(), pins = [], latest = {};
  let limit = PAGE, more = false;
  let root = null, listBox = null, pinBox = null, tabBox = null, liveDot = null;
  let live = null, connected = false;
  let thread = null; // { id, draw } solange ein Thread offen ist
  const drafts = new Map(), editing = new Map(), nodes = new Map();
  let pinsOpen = false;

  const me = () => Team.state.me;
  const coarse = () => window.matchMedia('(pointer: coarse)').matches;
  const rows = async (query) => { const { data, error } = await query; if (error) throw error; return data; };
  const channelName = (id) => (channels.find((c) => c.id === id) || {}).name || '';
  const sorted = () => [...messages.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const tops = () => sorted().filter((m) => !m.parent_id);
  const repliesOf = (id) => sorted().filter((m) => m.parent_id === id && !m.deleted_at);

  /* ---------- Laden ---------- */
  async function loadChannels() {
    channels = await rows(Team.sb.from('team_channel').select('id, name, position').order('position').order('created_at'));
    if (!channels.some((c) => c.id === saved.channel)) saved.channel = channels.length ? channels[0].id : '';
  }
  async function loadMessages() {
    const id = saved.channel;
    const [recent, pinned, news] = await Promise.all([
      rows(Team.sb.from('team_message').select('*').eq('channel_id', id).order('created_at', { ascending: false }).limit(limit)),
      rows(Team.sb.from('team_message').select('*').eq('channel_id', id).not('pinned_at', 'is', null).order('pinned_at', { ascending: false })),
      rows(Team.sb.from('team_message').select('channel_id, created_at, created_by').order('created_at', { ascending: false }).limit(200)),
    ]);
    if (id !== saved.channel) return; // inzwischen anderer Kanal
    more = recent.length === limit;
    messages = new Map(recent.map((m) => [m.id, m]));
    pins = pinned;
    // Antworten, deren Anfang älter ist als das Fenster, und angepinnte Nachrichten bekommen ihren Anfang dazu
    const missing = [...new Set(recent.filter((m) => m.parent_id && !messages.has(m.parent_id)).map((m) => m.parent_id))];
    if (missing.length) for (const m of await rows(Team.sb.from('team_message').select('*').in('id', missing))) messages.set(m.id, m);
    latest = {};
    for (const m of news) if (!latest[m.channel_id] && m.created_by !== me()) latest[m.channel_id] = m.created_at;
  }
  function markRead() {
    const last = sorted().pop();
    if (last && !document.hidden) { saved.read[saved.channel] = last.created_at; remember(); }
  }
  const unread = (id) => id !== saved.channel && latest[id] && (!saved.read[id] || latest[id] > saved.read[id]);

  /* ---------- Live ---------- */
  let refreshTimer = 0;
  const visible = () => Team.current === 'chat' && root && root.isConnected;
  async function refresh() {
    if (!visible() && !thread) return;
    try { await loadMessages(); paint(); } catch (e) { console.error(e); }
  }
  const soon = () => { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 150); };
  function incoming(payload) {
    const m = payload.new;
    if (!m || !m.id) { soon(); return; }
    if (!channels.some((c) => c.id === m.channel_id)) { loadChannels().then(paint).catch(() => {}); return; }
    if (m.channel_id !== saved.channel) {
      if (payload.eventType === 'INSERT' && m.created_by !== me()) { latest[m.channel_id] = m.created_at; if (visible()) paintTabs(); }
      return;
    }
    messages.set(m.id, m);
    pins = pins.filter((p) => p.id !== m.id);
    if (m.pinned_at) pins.unshift(m);
    if (visible() || thread) paint();
  }
  function subscribe() {
    if (live) return;
    live = Team.sb.channel('team-chat')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'team_message' }, incoming)
      .subscribe((status) => {
        const now = status === 'SUBSCRIBED';
        if (now && !connected) soon(); // nachholen, was während der Verbindungslücke kam
        connected = now; paintLive();
      });
  }
  Team.leave.push(() => { if (live) { try { Team.sb.removeChannel(live); } catch (e) { /* schon zu */ } } live = null; connected = false; messages = new Map(); pins = []; thread = null; drafts.clear(); editing.clear(); nodes.clear(); });
  // Rückfall, falls die Live-Verbindung nicht steht
  setInterval(() => { if (!connected && !document.hidden && (visible() || thread)) refresh(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && (visible() || thread)) refresh(); });

  async function act(fn, args, okText) {
    const r = await call(fn, args, okText);
    if (!r.failed) await refresh(); // sofort zeigen, auch ohne Live-Verbindung
    return r;
  }

  /* ---------- Nachricht ---------- */
  function linked(text) {
    const box = el('div', 'body');
    for (const part of text.split(/(https?:\/\/[^\s<>"]+)/g)) {
      if (/^https?:\/\//.test(part)) { const a = el('a', null, part); a.href = part; a.target = '_blank'; a.rel = 'noopener noreferrer'; box.append(a); }
      else if (part) box.append(part);
    }
    return box;
  }
  function reactions(m) {
    const bar = el('div', 'reactions');
    for (const e of EMOJI) {
      const who = (m.reactions || {})[e]; if (!who || !who.length) continue;
      const b = btn(e + ' ' + who.length, 'react', () => act('team_message_react', { p_id: m.id, p_emoji: e }));
      const names = who.map((id) => person(id).username).join(', ');
      b.title = names; b.setAttribute('aria-label', e + ' von ' + names); b.setAttribute('aria-pressed', String(who.includes(me())));
      bar.append(b);
    }
    return bar;
  }
  async function convert(m, kind) {
    const r = await call(kind === 'task' ? 'team_message_to_task' : 'team_message_to_idea', { p_id: m.id });
    if (r.failed) return;
    if (kind === 'task') toast(r.data.new ? 'Als Aufgabe unter „Offen“ angelegt.' : 'Daraus gibt es schon eine Aufgabe.');
    else toast(r.data.new ? 'In Ideen abgelegt' + (r.data.folder ? ', Ordner „' + r.data.folder + '“.' : ', ohne Ordner.') : 'Daraus gibt es schon eine Idee.');
    await refresh();
  }
  // Häufiges direkt, Selteneres unter „⋯“
  function tools(m, inThread) {
    const bar = el('div', 'msgtools');
    const picker = el('span', 'picker'); picker.hidden = true;
    const rest = el('span', 'picker'); rest.hidden = true;
    for (const e of EMOJI) { const b = btn(e, 'quiet', () => { picker.hidden = true; act('team_message_react', { p_id: m.id, p_emoji: e }); }); b.setAttribute('aria-label', 'Mit ' + e + ' reagieren'); picker.append(b); }
    const add = btn('☺', 'quiet', () => { picker.hidden = !picker.hidden; rest.hidden = true; }); add.setAttribute('aria-label', 'Reagieren'); add.title = 'Reagieren';
    const more = btn('⋯', 'quiet', () => { rest.hidden = !rest.hidden; picker.hidden = true; }); more.setAttribute('aria-label', 'Mehr'); more.title = 'Mehr';
    bar.append(add);
    if (!inThread && !m.parent_id) bar.append(btn('Antworten', 'quiet', () => openThread(m.id)));
    bar.append(btn('→ Aufgabe', 'quiet', () => convert(m, 'task')), btn('→ Idee', 'quiet', () => convert(m, 'idea')), more, picker, rest);
    rest.append(btn(m.pinned_at ? 'Lösen' : 'Anpinnen', 'quiet', () => act('team_message_pin', { p_id: m.id, p_pinned: !m.pinned_at })));
    if (m.created_by === me()) rest.append(btn('Bearbeiten', 'quiet', () => { editing.set(m.id, { text: m.body, base: m.body }); paint(true); }));
    if (m.created_by === me() || Team.state.admin) rest.append(btn('Löschen', 'quiet', () => { if (window.confirm('Diese Nachricht löschen? Der Text ist dann weg.')) act('team_message_delete', { p_id: m.id }); }));
    return bar;
  }
  function editor(m) {
    const state = editing.get(m.id);
    const box = el('div', 'msgedit'); const area = el('textarea'); area.value = state.text; area.maxLength = 4000; area.setAttribute('aria-label', 'Nachricht bearbeiten');
    area.oninput = () => { state.text = area.value; };
    const done = () => { editing.delete(m.id); paint(true); };
    const store = async () => {
      const v = area.value.trim(); if (!v) return;
      const r = await call('team_message_edit', { p_id: m.id, p_body: v, p_base: state.base }); if (r.failed) return;
      if (!r.data.ok) {
        if (!window.confirm('Die Nachricht wurde inzwischen an anderer Stelle geändert in:\n\n' + r.data.current + '\n\nTrotzdem diese Fassung speichern?')) return;
        if ((await call('team_message_edit', { p_id: m.id, p_body: v, p_base: r.data.current })).failed) return;
      }
      editing.delete(m.id); await refresh(); paint(true);
    };
    const row = el('div', 'tools'); row.append(btn('Speichern', 'primary', store), btn('Abbrechen', 'quiet', done));
    box.append(area, row);
    return box;
  }
  function message(m, inThread) {
    const p = person(m.created_by, m.created_by_name);
    const box = el('article', 'msg' + (m.pinned_at ? ' pinned' : '')); box.dataset.color = p.color || ''; box.dataset.id = m.id;
    const head = el('div', 'msghead'); head.append(avatar(p, 'mini'), el('b', null, p.username), el('span', 'muted small', when(m.created_at)));
    head.lastChild.title = fmt(m.created_at);
    if (m.pinned_at) head.append(el('span', 'tag', 'Angepinnt von ' + person(m.pinned_by, m.pinned_by_name).username));
    box.append(head);
    if (m.deleted_at) box.append(el('div', 'muted body', 'Nachricht gelöscht von ' + person(m.edited_by, m.edited_by_name).username + ', ' + fmt(m.edited_at)));
    else if (editing.has(m.id)) box.append(editor(m));
    else {
      box.append(linked(m.body));
      if (m.edited_at) box.append(el('div', 'muted small', 'bearbeitet von ' + person(m.edited_by, m.edited_by_name).username + ', ' + fmt(m.edited_at)));
    }
    const links = el('div', 'msglinks');
    if (m.task_id) links.append(btn('Aufgabe öffnen', 'chip', () => { thread = null; Team.openTask(m.task_id); }));
    if (m.idea_id) links.append(btn('Idee öffnen', 'chip', () => { thread = null; Team.openIdea(m.idea_id); }));
    if (!inThread && !m.parent_id) {
      const answers = repliesOf(m.id);
      if (answers.length) {
        const last = answers[answers.length - 1];
        links.append(btn(answers.length + (answers.length === 1 ? ' Antwort' : ' Antworten') + ' · zuletzt ' + person(last.created_by, last.created_by_name).username, 'chip', () => openThread(m.id)));
      }
    }
    if (!m.deleted_at) box.append(reactions(m), links, tools(m, inThread)); else box.append(links);
    // Am Touchscreen blendet ein Tipp auf die Nachricht die Aktionen ein
    box.onclick = (e) => { if (!e.target.closest('button, a, textarea')) box.classList.toggle('open'); };
    return box;
  }
  // Nur Geändertes neu aufbauen, damit offene Auswahl und Eingaben bei Live-Updates stehen bleiben
  function reconcile(container, list, inThread, force) {
    const next = list.map((m) => {
      const key = (inThread ? 't:' : 'c:') + m.id;
      const sig = JSON.stringify([m, inThread ? 0 : repliesOf(m.id).map((r) => r.id + r.created_by), editing.has(m.id), Team.state.members.map((x) => x.color)]);
      const old = nodes.get(key);
      if (old && old.sig === sig && !force) return old.node;
      if (old && editing.has(m.id) && !force && old.node.querySelector('textarea')) return old.node;
      const node = message(m, inThread);
      if (old && old.node.classList.contains('open')) node.classList.add('open');
      nodes.set(key, { sig, node });
      return node;
    });
    let at = container.firstChild;
    for (const n of next) { if (n === at) at = at.nextSibling; else container.insertBefore(n, at); }
    while (at) { const gone = at; at = at.nextSibling; gone.remove(); }
  }

  /* ---------- Schreiben ---------- */
  function composer(key, parent, placeholder) {
    const form = el('form', 'composer'); const area = el('textarea'); area.rows = 1; area.maxLength = 4000; area.placeholder = placeholder; area.setAttribute('aria-label', placeholder);
    const go = el('button', 'primary', 'Senden'); go.type = 'submit';
    const grow = () => { area.style.height = 'auto'; area.style.height = Math.min(area.scrollHeight + 2, 180) + 'px'; };
    area.value = drafts.get(key) || '';
    area.oninput = () => { drafts.set(key, area.value); grow(); };
    area.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !coarse()) { e.preventDefault(); form.requestSubmit(); } };
    form.onsubmit = async (ev) => {
      ev.preventDefault(); const body = area.value.trim(); if (!body || go.disabled) return;
      go.disabled = true;
      const r = await call('team_message_send', { p_channel: saved.channel, p_body: body, p_parent: parent });
      go.disabled = false;
      if (r.failed) return;
      area.value = ''; drafts.delete(key); grow();
      messages.set(r.data.message.id, r.data.message); paint(); area.focus();
      if (!parent) toEnd(); else { const end = form.closest('.sheet'); if (end) form.scrollIntoView({ block: 'end' }); }
    };
    form.append(area, go);
    setTimeout(grow, 0);
    return form;
  }
  const toEnd = () => window.scrollTo({ top: document.documentElement.scrollHeight });
  const nearEnd = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 140;

  /* ---------- Thread ---------- */
  function openThread(id) {
    const first = messages.get(id) || pins.find((p) => p.id === id);
    if (!first) { toast('Die Nachricht ist nicht mehr geladen.', true); return; }
    const box = el('div', 'sheet');
    const head = el('div', 'sheethead'); head.append(el('h2', null, 'Antworten in „' + channelName(first.channel_id) + '“'));
    const top = el('div', 'msgs'), answers = el('div', 'msgs replies');
    const close = () => {
      if ((drafts.get('t' + id) || '').trim() && !window.confirm('Die noch nicht gesendete Antwort bleibt als Entwurf stehen. Schließen?')) return;
      thread = null; document.getElementById('sheet').close(); paint();
    };
    head.append(btn('Schließen', 'push', close));
    box.append(head, top, answers, composer('t' + id, id, 'Antworten'));
    thread = {
      id,
      draw(force) {
        const m = messages.get(id) || first;
        reconcile(top, [m], true, force);
        reconcile(answers, sorted().filter((x) => x.parent_id === id), true, force);
      },
    };
    thread.draw(true);
    Team.openSheet(box, close);
  }

  /* ---------- Seite ---------- */
  function paintLive() {
    if (!liveDot) return;
    liveDot.className = 'live small' + (connected ? ' on' : '');
    liveDot.textContent = connected ? 'Live' : 'Verbinde …';
  }
  function paintTabs() {
    const list = channels.map((c) => {
      const b = btn(c.name, 'chip' + (unread(c.id) ? ' unread' : ''), () => switchTo(c.id));
      b.setAttribute('aria-pressed', String(c.id === saved.channel));
      if (unread(c.id)) b.setAttribute('aria-label', c.name + ', neue Nachrichten');
      return b;
    });
    const add = btn('+ Kanal', 'quiet', async () => {
      const name = (window.prompt('Name des neuen Kanals') || '').trim(); if (!name) return;
      const r = await call('team_channel_add', { p_name: name }); if (r.failed) return;
      await loadChannels(); await switchTo(r.data.id);
    });
    tabBox.replaceChildren(...list, add);
  }
  function paintPins() {
    if (!pins.length) { pinBox.replaceChildren(); pinBox.hidden = true; return; }
    pinBox.hidden = false;
    const head = btn((pinsOpen ? '▾ ' : '▸ ') + 'Angepinnt (' + pins.length + ')', 'quiet fold', () => { pinsOpen = !pinsOpen; paintPins(); });
    head.setAttribute('aria-expanded', String(pinsOpen));
    const list = el('div', 'pinlist');
    if (pinsOpen) for (const m of pins) {
      const p = person(m.created_by, m.created_by_name);
      const row = el('div', 'pin'); row.dataset.color = p.color || '';
      const txt = el('div', 'txt'); txt.append(linked(m.body), el('div', 'muted small', p.username + ' · ' + fmt(m.created_at) + ' · angepinnt von ' + person(m.pinned_by, m.pinned_by_name).username));
      row.append(txt);
      if (!m.parent_id) row.append(btn('Thread', 'quiet', () => { if (!messages.has(m.id)) messages.set(m.id, m); openThread(m.id); }));
      row.append(btn('Lösen', 'quiet', () => act('team_message_pin', { p_id: m.id, p_pinned: false })));
      list.append(row);
    }
    pinBox.replaceChildren(head, list);
  }
  function paint(force) {
    if (thread) thread.draw(force);
    if (!root || !root.isConnected) return;
    const stick = nearEnd();
    paintTabs(); paintPins();
    const list = tops();
    reconcile(listBox, list, false, force);
    if (!list.length) listBox.append(el('p', 'empty', 'Noch keine Nachrichten in diesem Kanal.'));
    markRead();
    if (stick && !thread) toEnd();
  }
  async function switchTo(id) {
    saved.channel = id; limit = PAGE; pinsOpen = false; editing.clear(); nodes.clear(); remember();
    await Team.draw(true);
    setTimeout(toEnd, 0);
  }

  // aus Übersicht und Suche: in den Kanal springen, bei einem Treffer die Unterhaltung dazu öffnen
  async function openChannel(id) { saved.channel = id; limit = PAGE; pinsOpen = false; editing.clear(); nodes.clear(); remember(); await Team.go('chat'); setTimeout(toEnd, 30); }
  async function openMessage(id) {
    let hit, around;
    try {
      [hit] = await rows(Team.sb.from('team_message').select('*').eq('id', id));
      if (!hit || hit.deleted_at) { toast('Die Nachricht gibt es nicht mehr.', true); return; }
      const top = hit.parent_id || hit.id;
      around = [...await rows(Team.sb.from('team_message').select('*').eq('id', top)), ...await rows(Team.sb.from('team_message').select('*').eq('parent_id', top))];
    } catch (e) { console.error(e); toast('Die Nachricht konnte nicht geladen werden.', true); return; }
    await openChannel(hit.channel_id);
    if (Team.current !== 'chat') return;
    for (const m of around) if (!messages.has(m.id)) messages.set(m.id, m);
    openThread(hit.parent_id || hit.id);
    const node = document.querySelector('#sheet .msg[data-id="' + hit.id + '"]');
    if (node) { node.classList.add('found-here'); node.scrollIntoView({ block: 'center' }); }
  }
  Team.openChannel = openChannel;
  Team.openMessage = openMessage;

  Team.PAGES.chat = {
    title: 'Chat', order: 2,
    async render(box) {
      await loadChannels(); await loadMessages(); subscribe();
      box.className = 'chat';
      const top = el('div', 'chattop'); tabBox = el('div', 'tabs'); liveDot = el('span'); liveDot.setAttribute('role', 'status');
      top.append(tabBox, liveDot);
      pinBox = el('div', 'pins'); listBox = el('div', 'msgs');
      const older = btn('Ältere Nachrichten laden', 'quiet', async () => { limit += PAGE; await refresh(); older.hidden = !more; });
      older.hidden = !more;
      root = box; nodes.clear();
      const parts = [top, pinBox, older, listBox];
      if (saved.channel) parts.push(composer('c' + saved.channel, null, 'Nachricht an „' + channelName(saved.channel) + '“'));
      box.append(...parts);
      paintLive(); paintTabs(); paintPins();
      reconcile(listBox, tops(), false, true);
      if (!tops().length) listBox.append(el('p', 'empty', 'Noch keine Nachrichten in diesem Kanal.'));
      markRead();
      const first = !root.dataset.shown; root.dataset.shown = '1';
      if (first) setTimeout(toEnd, 30);
    },
  };
})();
