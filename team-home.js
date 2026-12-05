// Team-Seite, Startansicht: meine To-dos, bald Fälliges, letzte Aktivitäten und die Suche.
// Liest nur; was jemand sehen darf, entscheidet auch hier allein die Datenbank.
(() => {
  const { el, btn, fmt, when, toast, person, avatar } = Team;
  const SOON = 7; // Tage
  let query = '', turn = 0, moreActivity = false;

  const rows = async (q) => { const { data, error } = await q; if (error) throw error; return data; };
  const day = (offset) => { const d = new Date(Date.now() + offset * 864e5); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const shortDay = (d) => d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + (d.slice(0, 4) === day(0).slice(0, 4) ? '' : d.slice(0, 4));

  // Eine anklickbare Zeile: Farbe der Person, Titel, darunter Kleingedrucktes mit Initialen
  function entry(by, byName, title, info, open, extra) {
    const p = person(by, byName);
    const b = btn('', 'entry', open); b.dataset.color = p.color || '';
    const txt = el('span', 'txt'); txt.append(el('span', 'entrytitle'));
    txt.firstChild.append(...[].concat(title));
    const small = el('span', 'muted small'); small.append(...[].concat(info));
    txt.append(small);
    b.append(avatar(p, 'mini'), txt);
    if (extra) b.append(extra);
    return b;
  }
  const section = (title, list, empty, action) => {
    const s = el('section', 'block'), head = el('div', 'blockhead');
    head.append(el('h2', null, title)); if (action) head.append(action);
    const body = el('div', 'entries'); body.append(...(list.length ? list : [el('p', 'muted small', empty)]));
    s.append(head, body);
    return s;
  };

  /* ---------- Übersicht ---------- */
  const byUrgency = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || b.priority - a.priority || a.position - b.position;
  function dueTag(t) {
    const box = el('span', 'tags');
    if (t.priority === 3) box.append(el('span', 'tag prio3', 'Hoch'));
    if (t.due) {
      const late = t.due < day(0), now = t.due === day(0);
      box.append(el('span', 'tag' + (late ? ' late' : now ? ' soon' : ''), (late ? 'Überfällig ' : now ? 'Heute ' : 'Fällig ') + shortDay(t.due)));
    }
    return box;
  }
  function taskEntry(t, showWho) {
    const who = t.assignee ? person(t.assignee) : null;
    const info = (showWho ? (who ? 'zuständig: ' + who.username : 'niemand zuständig') : (t.status === 'arbeit' ? 'In Arbeit' : 'Offen')) + ' · von ' + person(t.created_by, t.created_by_name).username + ', ' + when(t.created_at);
    return entry(t.created_by, t.created_by_name, t.title, info, () => Team.openTask(t.id), dueTag(t));
  }
  const OPEN = {
    aufgabe: (id) => Team.openTask(id), idee: (id) => Team.openIdea(id), seite: (id) => Team.openPage(id),
    chat: (id) => Team.openChannel(id), kanal: (id) => Team.openChannel(id),
  };
  async function overview() {
    const [tasks, activity] = await Promise.all([
      rows(Team.sb.from('team_task').select('id, title, status, assignee, priority, due, position, created_by, created_by_name, created_at').is('archived_at', null).in('status', ['offen', 'arbeit']).order('position')),
      rows(Team.sb.from('team_activity').select('id, actor, actor_name, action, kind, target, title, created_at').order('created_at', { ascending: false }).limit(moreActivity ? 40 : 8)),
    ]);
    const mine = tasks.filter((t) => t.assignee === Team.state.me).sort(byUrgency);
    // Was schon unter „Meine“ steht, nicht doppelt zeigen
    const soon = tasks.filter((t) => t.assignee !== Team.state.me && t.due && t.due <= day(SOON)).sort(byUrgency);
    const all = mine.length > 6 ? btn('Alle ' + mine.length + ' ansehen', 'quiet', () => Team.showMine()) : null;
    const feed = activity.map((a) => {
      const open = OPEN[a.kind] && a.target ? () => OPEN[a.kind](a.target) : null;
      const e = entry(a.actor, a.actor_name, [el('b', null, person(a.actor, a.actor_name).username), ' ' + a.action], (a.title ? a.title + ' · ' : '') + when(a.created_at), open);
      e.disabled = !open; e.title = fmt(a.created_at);
      return e;
    });
    const wrap = el('div', 'home'), left = el('div'), right = el('div');
    left.append(section('Meine offenen To-dos', mine.slice(0, 6).map((t) => taskEntry(t)), 'Dir ist gerade nichts zugeteilt.', all));
    left.append(section('Bald fällig im Team', soon.slice(0, 6).map((t) => taskEntry(t, true)), 'In den nächsten ' + SOON + ' Tagen ist sonst nichts fällig.',
      soon.length > 6 ? btn('Zu den To-dos', 'quiet', () => Team.go('todos')) : null));
    right.append(section('Zuletzt passiert', feed, 'Noch ist nichts passiert.',
      !moreActivity && activity.length === 8 ? btn('Mehr', 'quiet', () => { moreActivity = true; Team.draw(true); }) : null));
    wrap.append(left, right);
    return wrap;
  }

  /* ---------- Suche ---------- */
  // % und _ wörtlich suchen
  const pattern = (q) => '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
  // Ausschnitt um die Fundstelle, die Fundstelle markiert
  function snippet(text, q) {
    const flat = String(text || '').replace(/\s+/g, ' ').trim();
    const at = flat.toLowerCase().indexOf(q.toLowerCase());
    if (at < 0) return [flat.slice(0, 110) + (flat.length > 110 ? ' …' : '')];
    const from = Math.max(0, at - 40), to = Math.min(flat.length, at + q.length + 70);
    return [(from ? '… ' : '') + flat.slice(from, at), el('mark', null, flat.slice(at, at + q.length)), flat.slice(at + q.length, to) + (to < flat.length ? ' …' : '')];
  }
  const LIMIT = 25;
  async function find(q) {
    const like = pattern(q);
    const hit = (table, columns, column, filter) => {
      let query_ = Team.sb.from(table).select(columns).ilike(column, like);
      if (filter) query_ = filter(query_);
      return rows(query_.order('created_at', { ascending: false }).limit(LIMIT));
    };
    const TASK = 'id, title, description, archived_at, created_by, created_by_name, created_at';
    const PART = 'id, task_id, body, created_by, created_by_name, created_at';
    const IDEA = 'id, title, body, archived_at, created_by, created_by_name, created_at';
    const PAGE = 'id, title, archived_at, created_by, created_by_name, created_at';
    const BLOCK = 'id, page_id, body, url, created_by, created_by_name, created_at';
    const live = (x) => x.is('archived_at', null);
    const [taskTitles, taskTexts, checks, comments, messages, ideaTitles, ideaTexts, pageTitles, blockTexts, blockLinks, channels] = await Promise.all([
      hit('team_task', TASK, 'title'), hit('team_task', TASK, 'description'), hit('team_check', PART, 'body'), hit('team_comment', PART, 'body'),
      hit('team_message', 'id, channel_id, parent_id, body, created_by, created_by_name, created_at', 'body', (x) => x.is('deleted_at', null)),
      hit('team_idea', IDEA, 'title'), hit('team_idea', IDEA, 'body'),
      hit('team_page', PAGE, 'title'), hit('team_block', BLOCK, 'body', live), hit('team_block', BLOCK, 'url', live),
      rows(Team.sb.from('team_channel').select('id, name')),
    ]);
    // Fundstellen in Checklisten, Kommentaren und Blöcken brauchen den Titel ihrer Aufgabe oder Seite
    const missing = async (table, columns, have, ids) => {
      const need = [...new Set(ids.filter((i) => !have.has(i)))];
      if (need.length) for (const r of await rows(Team.sb.from(table).select(columns).in('id', need))) have.set(r.id, r);
      return have;
    };
    const tasks = new Map([...taskTitles, ...taskTexts].map((t) => [t.id, t]));
    const pages = new Map(pageTitles.map((p) => [p.id, p]));
    await Promise.all([
      missing('team_task', TASK, tasks, [...checks, ...comments].map((x) => x.task_id)),
      missing('team_page', PAGE, pages, [...blockTexts, ...blockLinks].map((x) => x.page_id)),
    ]);

    const old = (x) => (x.archived_at ? ' · im Archiv' : '');
    const line = (who, title, where, text, open) => entry(who.created_by, who.created_by_name, title,
      [...(text != null ? [...snippet(text, q), el('br')] : []), where + ' · ' + person(who.created_by, who.created_by_name).username + ', ' + when(who.created_at)], open);
    // jede Aufgabe, Idee und Seite nur einmal, mit der ersten Fundstelle
    const once = () => { const seen = new Set(), out = []; return { out, add(key, make) { if (!seen.has(key)) { seen.add(key); out.push(make()); } } }; };
    const t = once();
    for (const x of taskTitles) t.add(x.id, () => line(x, snippet(x.title, q), 'Aufgabe' + old(x), x.description || null, () => Team.openTask(x.id)));
    for (const x of taskTexts) t.add(x.id, () => line(x, x.title, 'Beschreibung' + old(x), x.description, () => Team.openTask(x.id)));
    for (const [list, where] of [[checks, 'Checkliste'], [comments, 'Kommentar']]) for (const c of list) {
      const task = tasks.get(c.task_id); if (task) t.add(task.id, () => line(c, task.title, where + old(task), c.body, () => Team.openTask(task.id)));
    }
    const chat = messages.map((m) => {
      const name = (channels.find((c) => c.id === m.channel_id) || {}).name || '?';
      return line(m, 'in „' + name + '“', m.parent_id ? 'Antwort' : 'Nachricht', m.body, () => Team.openMessage(m.id));
    });
    const i = once();
    for (const x of ideaTitles) i.add(x.id, () => line(x, snippet(x.title, q), 'Idee' + old(x), x.body || null, () => Team.openIdea(x.id)));
    for (const x of ideaTexts) i.add(x.id, () => line(x, x.title, 'Idee' + old(x), x.body, () => Team.openIdea(x.id)));
    const s = once();
    for (const x of pageTitles) s.add(x.id, () => line(x, snippet(x.title, q), 'Seite' + old(x), null, () => Team.openPage(x.id)));
    for (const [list, column] of [[blockTexts, 'body'], [blockLinks, 'url']]) for (const b of list) {
      const page = pages.get(b.page_id); if (page) s.add(page.id, () => line(b, page.title, 'Seite' + old(page), b[column], () => Team.openPage(page.id, b.id)));
    }
    const full = [taskTitles, taskTexts, checks, comments, messages, ideaTitles, ideaTexts, pageTitles, blockTexts, blockLinks].some((l) => l.length === LIMIT);
    return { groups: [['Aufgaben', t.out], ['Chat', chat], ['Ideen', i.out], ['Seiten', s.out]], full };
  }
  async function results(q) {
    const { groups, full } = await find(q);
    const wrap = el('div', 'found');
    for (const [title, list] of groups) if (list.length) wrap.append(section(title + ' (' + list.length + ')', list, ''));
    if (!wrap.children.length) wrap.append(el('p', 'empty', 'Nichts gefunden für „' + q + '“.'));
    else if (full) wrap.append(el('p', 'muted small', 'Es gibt noch mehr Treffer. Ein genauerer Suchbegriff hilft.'));
    return wrap;
  }

  const searching = () => query.trim().length >= 2;
  async function render(box) {
    const input = el('input', 'search'); input.type = 'search'; input.value = query; input.maxLength = 100;
    input.placeholder = 'Alles durchsuchen'; input.title = 'Aufgaben, Chat, Ideen und Seiten'; input.setAttribute('aria-label', 'Suche');
    const out = el('div'); out.setAttribute('aria-live', 'polite');
    let timer = 0;
    // nur die neueste Antwort zählt
    async function show() {
      const mine = ++turn;
      try {
        const next = searching() ? await results(query.trim()) : await overview();
        if (mine === turn) out.replaceChildren(next);
      } catch (e) {
        console.error(e); if (mine !== turn) return;
        out.replaceChildren(el('p', 'err', searching() ? 'Die Suche hat nicht geklappt.' : 'Das konnte nicht geladen werden.'), btn('Nochmal versuchen', null, show));
      }
    }
    input.oninput = () => { query = input.value; clearTimeout(timer); timer = setTimeout(show, 300); };
    input.onkeydown = (e) => { if (e.key === 'Enter') { clearTimeout(timer); show(); } else if (e.key === 'Escape' && query) { e.preventDefault(); query = input.value = ''; show(); } };
    box.append(input, out);
    await show();
  }

  // Übersicht frisch halten, solange niemand sucht oder ein Fenster offen hat
  const idle = () => Team.current === 'uebersicht' && !document.hidden && !query && !document.getElementById('sheet').open;
  setInterval(() => { if (idle()) Team.draw(true); }, 60000);
  document.addEventListener('visibilitychange', () => { if (idle()) Team.draw(true); });
  Team.leave.push(() => { query = ''; moreActivity = false; turn++; });

  Team.PAGES.uebersicht = { title: 'Übersicht', order: 0, wide: true, render };
})();
