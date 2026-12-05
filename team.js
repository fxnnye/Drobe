// Team-Seite: interne Arbeitsfläche. Wer sie sehen darf, entscheidet allein die Datenbank (is_team, Migration 0071);
// diese Seite zeigt nur an, was die Datenbank herausgibt.
const Team = (() => {
  const SUPABASE_URL = 'https://elffmxtoxvygziiztjhd.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_3goVqjFm8wKraIugwDH5pw_QZGH23tM'; // öffentlicher Schlüssel; der Schutz liegt in der Datenbank
  const COLORS = [['blau', 'Blau'], ['gruen', 'Grün'], ['orange', 'Orange'], ['lila', 'Lila'], ['rot', 'Rot'], ['tuerkis', 'Türkis'], ['pink', 'Pink'], ['gelb', 'Gelb'], ['indigo', 'Indigo'], ['braun', 'Braun']];

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const btn = (label, cls, onclick) => { const b = el('button', cls, label); b.type = 'button'; if (onclick) b.onclick = onclick; return b; };
  const fmt = (d) => new Date(d).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  // Kurz für Übersichten: heute nur die Uhrzeit, sonst der Tag
  const when = (d) => {
    const x = new Date(d), now = new Date();
    if (x.toDateString() === now.toDateString()) return x.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    return x.toLocaleDateString('de-DE', x.getFullYear() === now.getFullYear() ? { day: '2-digit', month: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  let sb = null;
  let state = { me: null, admin: false, members: [], removed: [] };

  let toastTimer = 0;
  function toast(text, bad) {
    const t = $('toast'); t.textContent = text; t.className = bad ? 'bad' : ''; t.hidden = false;
    if (t.showPopover) { try { t.hidePopover(); t.showPopover(); } catch (e) { /* dann liegt der Hinweis unter dem Fenster */ } } // liegt so auch über dem Aufgabenfenster
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { if (t.hidePopover) try { t.hidePopover(); } catch (e) { /* schon zu */ } t.hidden = true; }, bad ? 6000 : 3000);
  }

  /* ---------- Personen ---------- */
  const member = (id) => state.members.find((m) => m.id === id) || null;
  const initials = (name) => {
    const parts = String(name || '?').split(/[._\- ]+/).filter(Boolean);
    return (parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] || '?').slice(0, 2)).toUpperCase();
  };
  // Name und Farbe einer Person; wer nicht mehr im Team ist, bleibt grau mit dem damaligen Namen
  const person = (id, fallback) => member(id) || { id, username: fallback || 'ehemaliges Mitglied', color: '' };
  function avatar(p, cls) {
    const a = el('span', 'av' + (cls ? ' ' + cls : ''), initials(p.username));
    a.dataset.color = p.color || ''; a.title = p.username; a.setAttribute('aria-hidden', 'true');
    return a;
  }
  // Alles, was jemand geschrieben hat: farbiger Balken, Name, Zeitpunkt und gegebenenfalls "bearbeitet von"
  function marked(o, ...content) {
    const p = person(o.by, o.byName);
    const box = el('div', 'marked'); box.dataset.color = p.color || '';
    const meta = el('div', 'muted small', p.username + ' · ' + fmt(o.at));
    if (o.editedAt) meta.textContent += ' · bearbeitet von ' + person(o.editedBy, o.editedByName).username + ', ' + fmt(o.editedAt);
    box.append(...content, meta);
    return box;
  }

  /* ---------- Datenbank ---------- */
  async function call(fn, args, okText) {
    const { data, error } = await sb.rpc(fn, args || {});
    if (error) { console.error(error); toast('Das hat nicht geklappt: ' + error.message, true); await refresh(); return { failed: true }; }
    if (okText) toast(okText);
    return { data };
  }

  /* ---------- Fenster mit automatisch speichernden Feldern (Aufgaben, Ideen) ---------- */
  // o.row: Stand vom Server; o.store(name, value, base) → Antwort von call; o.asValue/o.readable: Umwandeln und Anzeigen;
  // o.onRow(row): nach jedem neuen Stand. Nichts wird unbemerkt überschrieben: bei Abweichung entscheidet die Person.
  function autosave(o) {
    const pending = new Set(), clashes = new Set(), fields = {};
    let row = o.row;
    const asRaw = (v) => (v == null ? '' : String(v));
    const asValue = (name, raw) => o.asValue(name, raw);
    // Server-Stand übernehmen: nur Felder, in denen hier nichts Ungespeichertes steht
    function adopt(next, saved) {
      row = next;
      for (const [name, f] of Object.entries(fields)) {
        if (name === saved) { f.base = next[name]; continue; }
        if (!clashes.has(name) && asValue(name, f.input.value) === f.base) { const same = f.base === next[name]; f.base = next[name]; if (!same) f.input.value = asRaw(next[name]); }
      }
      o.onRow(row);
    }
    function save(name) {
      const f = fields[name];
      if (f.busy) { f.again = true; return; } // erst die laufende Speicherung abwarten, sonst träfe die nächste auf die eigene
      const value = asValue(name, f.input.value);
      f.note.replaceChildren(); clashes.delete(name);
      if (value === f.base) return;
      if (name === 'title' && !value) { f.input.value = f.base; toast('Ein Titel ist nötig.', true); return; }
      const run = (async () => {
        const r = await o.store(name, value, f.base);
        if (r.failed) { clashes.add(name); f.note.replaceChildren(el('span', 'err', 'Noch nicht gespeichert. '), btn('Nochmal versuchen', null, () => save(name))); return; }
        const next = r.data.task || r.data.row;
        if (r.data.ok) {
          const untouched = asValue(name, f.input.value) === value;
          adopt(next, name);
          if (!untouched) f.again = true; // inzwischen weitergetippt
          else if (document.activeElement !== f.input && f.input.value !== asRaw(next[name])) f.input.value = asRaw(next[name]);
          return;
        }
        clashes.add(name); f.again = false;
        const warn = el('div', 'clash'); warn.setAttribute('role', 'alert');
        warn.append(el('b', null, 'Das wurde inzwischen geändert. Deine Eingabe ist noch nicht gespeichert.'),
          el('div', 'muted small', 'Zuletzt bearbeitet von ' + person(next.edited_by, next.edited_by_name).username + ', ' + fmt(next.edited_at) + '. Dort steht jetzt:'),
          el('div', 'their', String(o.readable(name, next[name]))));
        const buttons = el('div', 'row');
        buttons.append(btn('Meine Fassung speichern', 'primary', () => { f.base = next[name]; save(name); }),
          btn('Die andere Fassung behalten', null, () => { clashes.delete(name); f.note.replaceChildren(); f.base = next[name]; f.input.value = asRaw(next[name]); adopt(next, name); }));
        warn.append(buttons); f.note.replaceChildren(warn);
      })();
      f.busy = run; pending.add(run);
      run.finally(() => { pending.delete(run); f.busy = null; if (f.again) { f.again = false; if (!clashes.has(name)) save(name); } });
    }
    function field(name, label, input) {
      const wrap = el('div', 'field f-' + name); const l = el('label'); const note = el('div');
      if (label) l.append(el('span', null, label));
      l.append(input); wrap.append(l, note);
      input.value = asRaw(row[name]); input.setAttribute('aria-label', label || 'Titel');
      fields[name] = { input, base: row[name], note };
      input.addEventListener('change', () => save(name));
      return wrap;
    }
    // Alles sichern; false, wenn noch eine Entscheidung offen ist
    async function flush() {
      const settle = async () => { while (pending.size) await Promise.all([...pending]); };
      await settle();
      for (const name of Object.keys(fields)) if (!clashes.has(name)) save(name); // auch Eingaben, die noch kein Ereignis ausgelöst haben
      await settle();
      return !clashes.size;
    }
    const dirty = () => pending.size > 0 || Object.entries(fields).some(([name, f]) => asValue(name, f.input.value) !== f.base);
    const clashed = (name) => clashes.has(name);
    return { field, adopt, save, flush, dirty, clashed, get row() { return row; } };
  }

  // Das gemeinsame Fenster: Inhalt zeigen; Esc und "Schließen" laufen über close()
  function openSheet(content, close) {
    const dlg = $('sheet');
    dlg.replaceChildren(content);
    dlg.oncancel = (e) => { e.preventDefault(); close(); };
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
    return dlg;
  }

  /* ---------- Ansichten ---------- */
  const leave = []; // Bereiche melden hier an, was beim Abmelden zu beenden ist
  const show = (view) => {
    if (view !== 'team') for (const f of leave) f();
    if (view !== 'team' && $('sheet').open) $('sheet').close();
    for (const v of ['login', 'note', 'team']) $(v + 'View').hidden = v !== view;
  };
  function note(title, text) { $('noteTitle').textContent = title; $('noteText').textContent = text; show('note'); }

  const block = (title, ...content) => { const s = el('section', 'block'); s.append(el('h2', null, title), ...content); return s; };

  function people(box) {
    const list = el('div', 'list');
    for (const m of state.members) {
      const line = el('div', 'line');
      const txt = el('div', 'txt');
      txt.append(el('b', null, m.username + (m.id === state.me ? ' (du)' : '')), el('span', 'muted small', (m.admin ? 'Admin' : 'Teammitglied') + ' · Farbe ' + (COLORS.find((c) => c[0] === m.color) || ['', '?'])[1]));
      line.append(avatar(m, 'big'), txt);
      if (state.admin && m.id !== state.me) line.append(btn('Entfernen', 'quiet', () => setAccess(m.username, false)));
      list.append(line);
    }
    const parts = [block('Im Team', list)];
    if (state.admin) {
      const form = el('form', 'add'); const input = el('input'); input.placeholder = 'Benutzername'; input.maxLength = 20; input.autocapitalize = 'none'; input.autocomplete = 'off'; input.setAttribute('aria-label', 'Benutzername');
      const go = el('button', 'primary', 'Hinzufügen'); go.type = 'submit'; form.append(input, go);
      form.onsubmit = (ev) => { ev.preventDefault(); const name = input.value.trim().toLowerCase(); if (name) setAccess(name, true); };
      parts.push(block('Jemanden ins Team holen', form, el('p', 'muted small', 'Die Person meldet sich mit ihrem eigenen JAWNZ-Konto an. Admins sind automatisch dabei.')));
      if (state.removed.length) {
        const gone = el('div', 'list');
        for (const r of state.removed) {
          const line = el('div', 'line'); const txt = el('div', 'txt'); txt.append(el('b', null, r.username));
          line.append(txt, btn('Wieder hinzufügen', 'quiet', () => setAccess(r.username, true)));
          gone.append(line);
        }
        parts.push(block('Nicht im Team', gone));
      }
    }
    box.replaceChildren(...parts);
  }

  async function setAccess(username, access) {
    if (!access && !window.confirm(username + ' aus dem Team nehmen? Die Person sieht die Team-Seite dann nicht mehr. Ihre Beiträge bleiben.')) return;
    if ((await call('team_set_access', { p_username: username, p_access: access }, access ? username + ' ist jetzt im Team.' : username + ' ist nicht mehr im Team.')).failed) return;
    await refresh();
    draw();
  }

  function profile(box) {
    const mine = person(state.me);
    const grid = el('div', 'swatches');
    for (const [key, label] of COLORS) {
      const used = state.members.filter((m) => m.color === key && m.id !== state.me).map((m) => m.username);
      const b = btn('', 'swatch', async () => {
        if (mine.color === key) return;
        if ((await call('team_set_color', { p_color: key }, 'Farbe gespeichert.')).failed) return;
        await refresh(); draw();
      });
      b.dataset.color = key; b.setAttribute('aria-pressed', String(mine.color === key));
      b.append(el('i'), el('b', null, label), el('small', null, used.length ? used.join(', ') : ''));
      grid.append(b);
    }
    const sample = el('div', 'preview');
    sample.append(marked({ by: state.me, at: new Date() }, el('div', null, 'So sehen deine Beiträge für das Team aus.')));
    box.replaceChildren(block('Meine Farbe', grid), block('Vorschau', sample));
  }

  // Die Arbeitsbereiche (Übersicht, To-dos, Chat, Ideen, Seiten) tragen sich hier ein
  const PAGES = {
    team: { title: 'Mitglieder', render: people, hidden: true },
    profil: { title: 'Mein Profil', render: profile, hidden: true },
  };
  const HOME = 'uebersicht';
  let current = HOME;

  function chrome() {
    $('pages').replaceChildren(...Object.entries(PAGES).filter(([, p]) => !p.hidden).sort((a, b) => a[1].order - b[1].order).map(([id, p]) => {
      const b = btn(p.title, null, () => go(id)); b.setAttribute('aria-selected', String(id === current)); return b;
    }));
    const mine = person(state.me);
    $('me').replaceChildren(avatar(mine, 'mini'), el('span', null, mine.username));
    $('me').setAttribute('aria-current', String(current === 'profil'));
    $('members').setAttribute('aria-current', String(current === 'team'));
    $('adminLink').hidden = !state.admin;
  }

  let drawing = 0;
  // quiet: neu laden, ohne dass die Seite flackert
  async function draw(quiet) {
    const page = PAGES[current], turn = ++drawing;
    chrome();
    $('pageTitle').textContent = page.title;
    document.querySelector('.content').classList.toggle('wide', !!page.wide);
    const box = el('div');
    if (!quiet) $('page').replaceChildren(el('p', 'muted', 'Lade …'));
    try {
      await page.render(box);
      if (turn === drawing) $('page').replaceChildren(box);
    } catch (e) {
      console.error(e);
      if (quiet) toast('Neu laden hat nicht geklappt.', true);
      else if (turn === drawing) $('page').replaceChildren(el('p', 'err', 'Das konnte nicht geladen werden.'), btn('Nochmal versuchen', null, () => draw()));
    }
  }

  const menu = (open) => { $('nav').classList.toggle('open', open); $('menuBtn').setAttribute('aria-expanded', String(open)); };
  async function go(id) {
    const from = PAGES[current];
    // Bereiche mit Ungespeichertem (Seiten) sichern erst und halten bei offenen Entscheidungen fest
    if (id !== current && from && from.flush && !(await from.flush())) { history.replaceState(null, '', '#/' + current); toast('Es gibt noch Ungespeichertes. Bitte zuerst entscheiden.', true); return; }
    current = PAGES[id] ? id : HOME;
    if (location.hash !== '#/' + current) history.replaceState(null, '', '#/' + current);
    menu(false);
    window.scrollTo({ top: 0 });
    await draw();
  }

  /* ---------- Anmeldung ---------- */
  let leaving = false; // true, während man sich selbst abmeldet
  function signedOut(message) { show('login'); $('loginErr').textContent = message || ''; }

  // Mitgliederliste neu holen; false, wenn die Seite danach nicht mehr gezeigt werden darf
  async function refresh() {
    const { data, error } = await sb.rpc('team_enter');
    if (!error) { state = data; return true; }
    console.error(error);
    if (error.code === 'PGRST202') note('Noch nicht eingerichtet', 'In der Datenbank fehlt Migration 0071.');
    else if (/Kein Zugriff|permission denied/i.test(error.message)) {
      const { data: s } = await sb.auth.getSession();
      if (!s.session) signedOut('Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.');
      else note('Kein Zugriff', 'Das Konto ' + s.session.user.email + ' gehört nicht zum Team.');
    } else note('Keine Verbindung', 'Das Team konnte nicht geladen werden.');
    return false;
  }

  async function enter() {
    if (!(await refresh())) return;
    show('team');
    go(location.hash.replace('#/', '') || HOME);
  }

  async function logout() {
    leaving = true;
    try { await sb.auth.signOut(); state = { me: null, admin: false, members: [], removed: [] }; $('page').replaceChildren(); signedOut(); } finally { setTimeout(() => { leaving = false; }, 50); }
  }

  async function start() {
    if (!window.supabase) { signedOut('Die Bibliothek konnte nicht geladen werden. Bitte Seite neu laden.'); $('loginBtn').disabled = true; return; }
    // Gleicher Speicherschlüssel wie die Verwaltung: einmal anmelden gilt für beide, die Sitzung der App bleibt getrennt
    sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'drobe-admin-auth', detectSessionInUrl: false } });
    sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') setTimeout(() => { if (!leaving && !$('teamView').hidden) { $('page').replaceChildren(); signedOut('Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.'); } }, 0); });
    $('loginForm').onsubmit = async (ev) => {
      ev.preventDefault(); $('loginErr').textContent = ''; $('loginBtn').disabled = true;
      try {
        const { error } = await sb.auth.signInWithPassword({ email: $('email').value.trim(), password: $('pass').value });
        if (error) throw error;
        $('pass').value = '';
        await enter();
      } catch (e) { $('loginErr').textContent = 'Anmeldung fehlgeschlagen. E-Mail oder Passwort stimmt nicht.'; }
      $('loginBtn').disabled = false;
    };
    $('logout').onclick = logout;
    $('noteLogout').onclick = logout;
    $('noteRetry').onclick = enter;
    $('menuBtn').onclick = () => menu(!$('nav').classList.contains('open'));
    $('me').onclick = () => go('profil');
    $('members').onclick = () => go('team');
    window.addEventListener('hashchange', () => { const id = location.hash.replace('#/', ''); if (!$('teamView').hidden && id !== current) go(id); });
    let session = null;
    try { session = (await sb.auth.getSession()).data.session; } catch (e) { /* offline */ }
    if (session) enter(); else signedOut();
  }

  // erst starten, wenn auch die Bereiche (team-*.js) geladen sind
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  return {
    PAGES, COLORS, initials, el, btn, fmt, when, toast, call, person, avatar, marked, draw, go, autosave, openSheet, leave,
    get sb() { return sb; }, get state() { return state; }, get current() { return current; },
  };
})();
