// Team-Seite, Bereich To-dos: Board mit Ziehen, Liste, Archiv und Aufgabenfenster (Datenbank: Migration 0072)
(() => {
  const { el, btn, fmt, when, toast, call, person, avatar, marked } = Team;
  const STATUS = [['offen', 'Offen'], ['arbeit', 'In Arbeit'], ['erledigt', 'Erledigt']];
  const PRIO = [[3, 'Hoch'], [2, 'Normal'], [1, 'Niedrig']];
  const STORE = 'jawnz-team-todos';
  const view = { mode: 'board', mine: false, person: '', category: '', filterOpen: false, doneOpen: false, archive: false };
  try { Object.assign(view, JSON.parse(localStorage.getItem(STORE)) || {}); } catch (e) { /* Standardansicht */ }
  const remember = () => { try { localStorage.setItem(STORE, JSON.stringify(view)); } catch (e) { /* egal */ } };

  let tasks = [], categories = [], root = null;
  let dragging = false, justDragged = false;

  const me = () => Team.state.me;
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const shortDay = (d) => d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + (d.slice(0, 4) === today().slice(0, 4) ? '' : d.slice(0, 4));
  const categoryName = (id) => (categories.find((c) => c.id === id) || {}).name || '';
  const statusName = (s) => (STATUS.find((x) => x[0] === s) || ['', s])[1];

  const rows = async (query) => { const { data, error } = await query; if (error) throw error; return data; };
  async function load() {
    const q = Team.sb.from('team_task').select('*, team_check(done), team_comment(id)');
    [tasks, categories] = await Promise.all([
      rows(view.archive ? q.not('archived_at', 'is', null).order('archived_at', { ascending: false }).limit(200)
        : q.is('archived_at', null).order('position').order('created_at')),
      rows(Team.sb.from('team_category').select('id, name').order('created_at')),
    ]);
  }

  const matches = (t) => (!view.mine || t.assignee === me())
    && (!view.person || (view.person === 'none' ? !t.assignee : t.assignee === view.person))
    && (!view.category || (view.category === 'none' ? !t.category : t.category === view.category));

  /* ---------- Bausteine ---------- */
  function select(options, value, label, onchange) {
    const s = el('select'); s.setAttribute('aria-label', label);
    for (const [v, text] of options) { const o = el('option', null, text); o.value = String(v); s.append(o); }
    s.value = String(value ?? '');
    if (onchange) s.onchange = () => onchange(s.value);
    return s;
  }
  const memberOptions = (first, current, currentName) => {
    const list = [...first, ...Team.state.members.map((m) => [m.id, m.username])];
    if (current && !list.some((o) => o[0] === current)) list.push([current, person(current, currentName).username]); // nicht mehr im Team
    return list;
  };
  const categoryOptions = (first) => [...first, ...categories.map((c) => [c.id, c.name])];

  function tags(t) {
    const box = el('div', 'tags');
    if (t.priority !== 2) box.append(el('span', 'tag prio' + t.priority, t.priority === 3 ? 'Hoch' : 'Niedrig'));
    if (t.category && categoryName(t.category)) box.append(el('span', 'tag', categoryName(t.category)));
    if (t.due) {
      const open = t.status !== 'erledigt', late = open && t.due < today(), now = open && t.due === today();
      box.append(el('span', 'tag' + (late ? ' late' : now ? ' soon' : ''), (late ? 'Überfällig ' : now ? 'Heute ' : 'Fällig ') + shortDay(t.due)));
    }
    const checks = t.team_check || [];
    if (checks.length) box.append(el('span', 'tag', '☑ ' + checks.filter((c) => c.done).length + '/' + checks.length));
    const n = (t.team_comment || []).length;
    if (n) box.append(el('span', 'tag', n + (n === 1 ? ' Kommentar' : ' Kommentare')));
    return box;
  }
  function assignee(t) {
    const box = el('div', 'assignee');
    if (!t.assignee) return box;
    const p = person(t.assignee);
    box.append(avatar(p, 'mini'), el('span', 'small', p.username));
    return box;
  }
  // Wer hat's geschrieben, wer zuletzt geändert
  function byline(t) {
    const box = el('div', 'muted byline', 'von ' + person(t.created_by, t.created_by_name).username + ', ' + when(t.created_at));
    if (t.edited_at) box.append(' · bearbeitet von ' + person(t.edited_by, t.edited_by_name).username + ', ' + when(t.edited_at));
    return box;
  }
  function opens(node, t) {
    node.tabIndex = 0; node.setAttribute('role', 'button'); node.setAttribute('aria-label', 'Aufgabe öffnen: ' + t.title);
    node.onclick = (e) => { if (!justDragged && !e.target.closest('select, button, input')) openTask(t.id); };
    node.onkeydown = (e) => { if (e.target === node && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openTask(t.id); } };
  }

  async function move(t, to, before) {
    const r = await call('team_task_move', { p_id: t.id, p_from: t.status, p_to: to, p_before: before || null });
    if (!r.failed && !r.data.ok) toast('Die Aufgabe wurde inzwischen von jemand anderem verschoben.', true);
    await Team.draw(true);
  }

  /* ---------- Ziehen: mit der Maus sofort, am Touchscreen nach kurzem Halten ---------- */
  document.addEventListener('touchmove', (e) => { if (dragging) e.preventDefault(); }, { passive: false });
  function draggable(card, t) {
    card.addEventListener('pointerdown', (down) => {
      if (down.button !== 0 || down.target.closest('select, button, input')) return;
      const touch = down.pointerType !== 'mouse';
      const start = { x: down.clientX, y: down.clientY };
      let ghost = null, mark = null, target = null, timer = 0;
      const begin = (x, y) => {
        const r = card.getBoundingClientRect();
        dragging = true;
        ghost = card.cloneNode(true); ghost.classList.add('ghost'); ghost.style.width = r.width + 'px';
        ghost.dataset.dx = start.x - r.left; ghost.dataset.dy = start.y - r.top;
        mark = el('div', 'dropmark');
        document.body.append(ghost); card.classList.add('dragsrc'); root.classList.add('dragging');
        over(x, y);
      };
      const over = (x, y) => {
        ghost.style.transform = 'translate(' + (x - ghost.dataset.dx) + 'px,' + (y - ghost.dataset.dy) + 'px) rotate(1.5deg)';
        const col = (document.elementFromPoint(x, y) || document.body).closest('.col');
        for (const c of root.querySelectorAll('.col.over')) if (c !== col) c.classList.remove('over');
        target = null; mark.remove();
        if (col) {
          col.classList.add('over');
          const body = col.querySelector('.colbody');
          const next = [...body.querySelectorAll('.task:not(.dragsrc)')].find((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
          if (next) body.insertBefore(mark, next); else body.append(mark);
          target = { status: col.dataset.status, before: next ? next.dataset.id : null };
        }
        if (y < 70) window.scrollBy(0, -14); else if (y > window.innerHeight - 70) window.scrollBy(0, 14);
      };
      const moved = (e) => {
        if (e.pointerId !== down.pointerId) return;
        if (!ghost) {
          if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 7) return;
          if (touch) { end(); return; } // das war Wischen zum Scrollen
          begin(e.clientX, e.clientY);
        } else over(e.clientX, e.clientY);
      };
      const end = (e) => {
        clearTimeout(timer);
        window.removeEventListener('pointermove', moved); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
        if (!ghost) return;
        ghost.remove(); mark.remove(); card.classList.remove('dragsrc'); root.classList.remove('dragging');
        for (const c of root.querySelectorAll('.col.over')) c.classList.remove('over');
        dragging = false; justDragged = true; setTimeout(() => { justDragged = false; }, 80);
        if (e && e.type === 'pointerup' && target && target.before !== t.id) move(t, target.status, target.before);
      };
      if (touch) timer = setTimeout(() => begin(start.x, start.y), 300);
      window.addEventListener('pointermove', moved); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
    });
  }

  /* ---------- Board ---------- */
  function card(t) {
    const c = el('article', 'task'); c.dataset.id = t.id; c.dataset.color = person(t.created_by).color || '';
    c.append(el('div', 'tasktitle', t.title), tags(t), assignee(t), byline(t));
    opens(c, t); draggable(c, t);
    return c;
  }
  function quickAdd(status) {
    const form = el('form', 'quick'); const input = el('input'); input.placeholder = '+ Neue Aufgabe'; input.maxLength = 200; input.setAttribute('aria-label', 'Neue Aufgabe in ' + statusName(status));
    form.append(input);
    form.onsubmit = async (ev) => {
      ev.preventDefault(); const title = input.value.trim(); if (!title || input.disabled) return;
      input.disabled = true;
      if (await create(title, status)) { input.value = ''; await Team.draw(true); const again = root.querySelector('.col[data-status="' + status + '"] .quick input'); if (again) again.focus(); }
      else input.disabled = false;
    };
    return form;
  }
  // Neue Aufgaben übernehmen den aktiven Filter, damit sie nicht sofort verschwinden
  async function create(title, status) {
    const who = view.mine ? me() : (view.person && view.person !== 'none' ? view.person : null);
    const cat = view.category && view.category !== 'none' ? view.category : null;
    const r = await call('team_task_create', { p_title: title, p_status: status, p_assignee: who, p_category: cat });
    return r.failed ? null : r.data.task;
  }
  async function archiveDone(list) {
    if (!window.confirm(list.length + (list.length === 1 ? ' erledigte Aufgabe' : ' erledigte Aufgaben') + ' ins Archiv legen?')) return;
    for (const t of list) if ((await call('team_task_archive', { p_id: t.id, p_archived: true })).failed) break;
    await Team.draw(true);
  }
  function doneHead(list) {
    const row = el('div', 'colhead');
    const toggle = btn((view.doneOpen ? '▾ ' : '▸ ') + 'Erledigt', 'quiet fold', () => { view.doneOpen = !view.doneOpen; remember(); paint(); });
    toggle.setAttribute('aria-expanded', String(view.doneOpen));
    row.append(toggle, el('span', 'muted small', String(list.length)));
    if (view.doneOpen && list.length) row.append(btn('Archivieren', 'quiet push', () => archiveDone(list)));
    return row;
  }
  function board(list) {
    const wrap = el('div', 'board');
    for (const [status, label] of STATUS) {
      const mine = list.filter((t) => t.status === status);
      const col = el('section', 'col'); col.dataset.status = status;
      const body = el('div', 'colbody');
      if (status === 'erledigt') {
        col.append(doneHead(mine), body);
        if (view.doneOpen) body.append(...mine.map(card));
        else body.append(el('div', 'foldhint muted small', 'Eingeklappt. Aufgaben lassen sich hierher ziehen.'));
      } else {
        const head = el('div', 'colhead'); head.append(el('h2', null, label), el('span', 'muted small', String(mine.length)));
        body.append(...mine.map(card));
        col.append(head, body, quickAdd(status));
      }
      wrap.append(col);
    }
    return wrap;
  }

  /* ---------- Liste ---------- */
  function line(t) {
    const row = el('div', 'taskline'); row.dataset.color = person(t.created_by).color || '';
    const main = el('div', 'txt'); main.append(el('div', 'tasktitle', t.title), tags(t), byline(t));
    const side = el('div', 'side2');
    side.append(assignee(t));
    if (view.archive) side.append(btn('Zurückholen', null, async () => { if (!(await call('team_task_archive', { p_id: t.id, p_archived: false }, 'Aufgabe zurückgeholt.')).failed) Team.draw(true); }));
    else side.append(select(STATUS, t.status, 'Status von ' + t.title, (v) => move(t, v, null)));
    row.append(main, side); opens(row, t);
    return row;
  }
  const byUrgency = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || b.priority - a.priority || a.position - b.position;
  function listView(list) {
    const wrap = el('div');
    for (const [status, label] of STATUS) {
      const mine = list.filter((t) => t.status === status).sort(byUrgency);
      const sec = el('section', 'group');
      if (status === 'erledigt') { sec.append(doneHead(mine)); if (view.doneOpen) sec.append(...mine.map(line)); }
      else { const head = el('div', 'colhead'); head.append(el('h2', null, label), el('span', 'muted small', String(mine.length))); sec.append(head, ...(mine.length ? mine.map(line) : [el('p', 'muted small', 'Nichts hier.')])); }
      wrap.append(sec);
    }
    return wrap;
  }

  /* ---------- Leiste mit Ansicht und Filtern ---------- */
  function toolbar() {
    const bar = el('div', 'toolbar');
    const modes = el('div', 'seg');
    for (const [m, label] of [['board', 'Board'], ['list', 'Liste']]) {
      const b = btn(label, null, async () => { const was = view.archive; view.mode = m; view.archive = false; remember(); if (was) await Team.draw(true); else paint(); });
      b.setAttribute('aria-pressed', String(!view.archive && view.mode === m)); modes.append(b);
    }
    const arch = btn('Archiv', null, async () => { view.archive = true; remember(); await Team.draw(true); });
    arch.setAttribute('aria-pressed', String(view.archive)); modes.append(arch);
    const mine = btn('Meine Aufgaben', 'chip', () => { view.mine = !view.mine; if (view.mine) view.person = ''; remember(); paint(); });
    mine.setAttribute('aria-pressed', String(view.mine));
    const who = select(memberOptions([['', 'Alle Personen'], ['none', 'Niemand zuständig']]), view.person, 'Nach Person filtern', (v) => { view.person = v; view.mine = false; remember(); paint(); });
    const cat = select(categoryOptions([['', 'Alle Kategorien'], ['none', 'Ohne Kategorie']]), view.category, 'Nach Kategorie filtern', (v) => { view.category = v; remember(); paint(); });
    const active = [view.person, view.category].filter(Boolean).length;
    const filter = btn('Filter' + (active ? ' · ' + active : ''), 'chip', () => { view.filterOpen = !view.filterOpen; remember(); paint(); });
    filter.setAttribute('aria-expanded', String(view.filterOpen));
    bar.append(modes, mine, filter);
    if (!view.archive) bar.append(btn('Neue Aufgabe', 'primary push', async () => {
      const t = await create('Neue Aufgabe', 'offen');
      if (t) { await Team.draw(true); openTask(t.id, true); }
    }));
    if (view.filterOpen) {
      const row = el('div', 'filters'); row.append(who, cat);
      if (active) row.append(btn('Zurücksetzen', 'quiet', () => { view.person = ''; view.category = ''; remember(); paint(); }));
      bar.append(row);
    }
    return bar;
  }

  function paint() {
    // gefilterte Person oder Kategorie, die es nicht mehr gibt, nicht weiter filtern
    if (view.person && view.person !== 'none' && !Team.state.members.some((m) => m.id === view.person)) view.person = '';
    if (view.category && view.category !== 'none' && !categories.some((c) => c.id === view.category)) view.category = '';
    const list = tasks.filter(matches);
    let body;
    if (view.archive) { body = el('div', 'group'); body.append(...(list.length ? list.map(line) : [el('p', 'empty', 'Das Archiv ist leer.')])); }
    else body = view.mode === 'list' ? listView(list) : board(list);
    const filtered = view.mine || view.person || view.category;
    root.replaceChildren(toolbar(), ...(filtered ? [el('p', 'muted small filtered', list.length + ' von ' + tasks.length + ' Aufgaben sichtbar')] : []), body);
  }

  /* ---------- Aufgabenfenster ---------- */
  const sheet = () => document.getElementById('sheet');
  let closing = null; // schließt das offene Fenster, nachdem alles gespeichert ist

  async function openTask(id, fresh) {
    let task, checks, comments;
    const fetchParts = async () => {
      [checks, comments] = await Promise.all([
        rows(Team.sb.from('team_check').select('*').eq('task_id', id).order('created_at')),
        rows(Team.sb.from('team_comment').select('*').eq('task_id', id).order('created_at')),
      ]);
    };
    try { [task] = await rows(Team.sb.from('team_task').select('*').eq('id', id)); categories = await rows(Team.sb.from('team_category').select('id, name').order('created_at')); await fetchParts(); }
    catch (e) { console.error(e); toast('Die Aufgabe konnte nicht geladen werden.', true); return; }
    if (!task) { toast('Die Aufgabe gibt es nicht mehr.', true); Team.draw(true); return; }

    const box = el('div', 'sheet');
    const dlg = sheet();
    const meta = el('div');
    const drawMeta = (t) => meta.replaceChildren(marked({ by: t.created_by, byName: t.created_by_name, at: t.created_at, editedAt: t.edited_at, editedBy: t.edited_by, editedByName: t.edited_by_name }));
    const form = Team.autosave({
      row: task, onRow: (t) => { task = t; drawMeta(t); },
      store: (name, value, base) => call('team_task_update', { p_id: id, p_patch: { [name]: value }, p_base: { [name]: base } }),
      asValue: (name, raw) => (name === 'priority' ? Number(raw) : (name === 'title' ? raw.trim() : name === 'description' ? raw : raw || null)),
      readable: (name, v) => {
        if (v == null || v === '') return 'nichts';
        if (name === 'assignee') return person(v).username;
        if (name === 'priority') return (PRIO.find((p) => p[0] === v) || ['', v])[1];
        if (name === 'due') return shortDay(v);
        if (name === 'category') return categoryName(v) || 'unbekannt';
        return v;
      },
    });
    const { field, adopt, save } = form;

    const title = el('input', 'titleinput'); title.maxLength = 200;
    const desc = el('textarea'); desc.maxLength = 5000; desc.placeholder = 'Worum geht es?';
    const due = el('input'); due.type = 'date';
    const who = select(memberOptions([['', 'Niemand']], task.assignee), task.assignee, 'Zuständig');
    const prio = select(PRIO, task.priority, 'Priorität');
    const cat = select(categoryOptions([['', 'Keine']]), task.category, 'Kategorie');
    const grid = el('div', 'fieldgrid');
    grid.append(field('assignee', 'Zuständig', who), field('priority', 'Priorität', prio), field('due', 'Fällig am', due), field('category', 'Kategorie', cat));
    const newCat = btn('+ Kategorie', 'quiet', async () => {
      const name = (window.prompt('Name der neuen Kategorie') || '').trim(); if (!name) return;
      const r = await call('team_category_add', { p_name: name }); if (r.failed) return;
      categories = await rows(Team.sb.from('team_category').select('id, name').order('created_at'));
      const chosen = cat.value;
      cat.replaceChildren(...select(categoryOptions([['', 'Keine']]), '', '').children);
      cat.value = chosen; cat.value = r.data.id; save('category');
    });

    // Checkliste
    const checkBox = el('div', 'checks'), commentBox = el('div', 'comments');
    const reload = async () => { try { await fetchParts(); drawChecks(); drawComments(); } catch (e) { console.error(e); toast('Neu laden hat nicht geklappt.', true); } };
    const act = async (fn, args) => { const r = await call(fn, args); if (!r.failed) await reload(); return r; };
    function drawChecks() {
      checkBox.replaceChildren(...checks.map((c) => {
        const row = el('div', 'checkline'); row.dataset.color = person(c.created_by).color || '';
        const tick = el('input'); tick.type = 'checkbox'; tick.checked = c.done; tick.setAttribute('aria-label', 'Erledigt: ' + c.body);
        tick.onchange = () => act('team_check_set', { p_id: c.id, p_done: tick.checked });
        const mid = el('div', 'txt'); const text = el('input', 'plain' + (c.done ? ' done' : '')); text.value = c.body; text.maxLength = 300; text.setAttribute('aria-label', 'Text des Punkts');
        text.onchange = async () => {
          const v = text.value.trim(); if (!v) { text.value = c.body; return; }
          const r = await call('team_check_edit', { p_id: c.id, p_body: v, p_base: c.body }); if (r.failed) return;
          if (!r.data.ok && window.confirm((r.data.by || 'Jemand') + ' hat den Punkt inzwischen geändert in:\n\n' + r.data.current + '\n\nTrotzdem deine Fassung speichern?')) await call('team_check_edit', { p_id: c.id, p_body: v, p_base: r.data.current });
          await reload();
        };
        let info = person(c.created_by, c.created_by_name).username + ' · ' + fmt(c.created_at);
        if (c.edited_at) info += ' · bearbeitet von ' + person(c.edited_by, c.edited_by_name).username + ', ' + fmt(c.edited_at);
        if (c.done) info += ' · abgehakt von ' + person(c.done_by, c.done_by_name).username + ', ' + fmt(c.done_at);
        mid.append(text, el('div', 'muted small', info));
        const del = btn('×', 'quiet', () => { if (window.confirm('Punkt „' + c.body + '“ entfernen?')) act('team_check_remove', { p_id: c.id }); }); del.setAttribute('aria-label', 'Punkt entfernen');
        row.append(tick, mid, del);
        return row;
      }));
    }
    const addCheck = el('form', 'add'); const checkInput = el('input'); checkInput.placeholder = 'Neuer Punkt'; checkInput.maxLength = 300; checkInput.setAttribute('aria-label', 'Neuer Punkt');
    const checkGo = el('button', null, 'Hinzufügen'); checkGo.type = 'submit'; addCheck.append(checkInput, checkGo);
    addCheck.onsubmit = async (ev) => { ev.preventDefault(); const v = checkInput.value.trim(); if (!v || checkGo.disabled) return; checkGo.disabled = true; if (!(await act('team_check_add', { p_task: id, p_body: v })).failed) checkInput.value = ''; checkGo.disabled = false; checkInput.focus(); };

    // Kommentare
    function drawComments() {
      commentBox.replaceChildren(...comments.map((c) => {
        const text = el('div', 'body', c.body);
        const m = marked({ by: c.created_by, byName: c.created_by_name, at: c.created_at, editedAt: c.edited_at, editedBy: c.edited_by, editedByName: c.edited_by_name }, text);
        const head = el('div', 'who'); const p = person(c.created_by, c.created_by_name); head.append(avatar(p, 'mini'), el('b', 'small', p.username)); m.prepend(head);
        const tools = el('div', 'tools');
        if (c.created_by === me()) tools.append(btn('Bearbeiten', 'quiet', () => editComment(c, text, tools)));
        if (c.created_by === me() || Team.state.admin) tools.append(btn('Löschen', 'quiet', () => { if (window.confirm('Diesen Kommentar löschen?')) act('team_comment_remove', { p_id: c.id }); }));
        if (tools.children.length) m.append(tools);
        return m;
      }));
    }
    function editComment(c, text, tools) {
      const area = el('textarea'); area.value = c.body; area.maxLength = 4000; area.setAttribute('aria-label', 'Kommentar bearbeiten');
      text.replaceChildren(area);
      tools.replaceChildren(btn('Speichern', 'primary', async () => {
        const v = area.value.trim(); if (!v) return;
        const r = await call('team_comment_edit', { p_id: c.id, p_body: v, p_base: c.body }); if (r.failed) return;
        if (!r.data.ok) { if (!window.confirm('Der Kommentar wurde inzwischen an anderer Stelle geändert in:\n\n' + r.data.current + '\n\nTrotzdem diese Fassung speichern?')) return; if ((await call('team_comment_edit', { p_id: c.id, p_body: v, p_base: r.data.current })).failed) return; }
        await reload();
      }), btn('Abbrechen', 'quiet', drawComments));
      area.focus();
    }
    const addComment = el('form', 'addcomment'); const commentInput = el('textarea'); commentInput.placeholder = 'Kommentar schreiben'; commentInput.maxLength = 4000; commentInput.setAttribute('aria-label', 'Kommentar schreiben');
    const commentGo = el('button', 'primary', 'Senden'); commentGo.type = 'submit'; addComment.append(commentInput, commentGo);
    addComment.onsubmit = async (ev) => { ev.preventDefault(); const v = commentInput.value.trim(); if (!v || commentGo.disabled) return; commentGo.disabled = true; if (!(await act('team_comment_add', { p_task: id, p_body: v })).failed) commentInput.value = ''; commentGo.disabled = false; };

    async function close() {
      if (box.contains(document.activeElement)) document.activeElement.blur();
      if (!(await form.flush())) { toast('Es gibt noch Ungespeichertes. Bitte oben entscheiden.', true); return; }
      if ((commentInput.value.trim() || checkInput.value.trim()) && !window.confirm('Der noch nicht gesendete Text geht verloren. Trotzdem schließen?')) return;
      closing = null; dlg.close(); Team.draw(true);
    }
    closing = close;

    const status = select(STATUS, task.status, 'Status', async (v) => {
      const r = await call('team_task_move', { p_id: id, p_from: task.status, p_to: v, p_before: null });
      if (!r.failed && !r.data.ok) toast('Die Aufgabe wurde inzwischen von jemand anderem verschoben.', true);
      const [next] = await rows(Team.sb.from('team_task').select('*').eq('id', id));
      if (next) { status.value = next.status; adopt(next); }
    });
    const head = el('div', 'sheethead'); head.append(status, btn('Schließen', 'push', close));
    const archive = btn(task.archived_at ? 'Aus dem Archiv holen' : 'Ins Archiv', 'quiet', async () => {
      if (!task.archived_at && !window.confirm('Aufgabe ins Archiv legen? Dort kannst du sie jederzeit zurückholen.')) return;
      if ((await call('team_task_archive', { p_id: id, p_archived: !task.archived_at }, task.archived_at ? 'Aufgabe zurückgeholt.' : 'Aufgabe archiviert.')).failed) return;
      closing = null; dlg.close(); Team.draw(true);
    });
    const section = (name, ...content) => { const s = el('section', 'part'); s.append(el('h2', null, name), ...content); return s; };
    box.append(head, field('title', '', title), meta, grid, newCat, field('description', 'Beschreibung', desc),
      section('Checkliste', checkBox, addCheck), section('Kommentare', commentBox, addComment), archive);
    drawMeta(task); drawChecks(); drawComments();
    Team.openSheet(box, close);
    if (fresh) { title.focus(); title.select(); } else head.querySelector('button').focus();
  }

  window.addEventListener('beforeunload', (e) => { if (closing && sheet().open) { e.preventDefault(); e.returnValue = ''; } });
  // Änderungen der anderen holen, ohne beim Tippen oder Ziehen zu stören
  const idle = () => Team.current === 'todos' && !document.hidden && !dragging && !sheet().open && root && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)
    && ![...root.querySelectorAll('.quick input')].some((i) => i.value.trim());
  setInterval(() => { if (idle()) Team.draw(true); }, 30000);
  document.addEventListener('visibilitychange', () => { if (idle()) Team.draw(true); });

  Team.openTask = openTask;
  Team.showMine = () => { view.mine = true; view.person = ''; view.category = ''; view.archive = false; remember(); return Team.go('todos'); };
  Team.PAGES.todos = {
    title: 'To-dos', order: 1, wide: true,
    async render(box) { await load(); box.className = 'todos'; root = box; paint(); },
  };
})();
