// Team-Seite, Bereich Ideen: Sammlung mit Ordnern (Datenbank: Migration 0073)
(() => {
  const { el, btn, when, toast, call, person, marked } = Team;
  const STORE = 'jawnz-team-ideas';
  const view = { folder: '', archive: false }; // folder: '' alle, 'none' ohne Ordner, sonst Kennung
  try { Object.assign(view, JSON.parse(localStorage.getItem(STORE)) || {}); } catch (e) { /* Standardansicht */ }
  const remember = () => { try { localStorage.setItem(STORE, JSON.stringify(view)); } catch (e) { /* egal */ } };
  let ideas = [], folders = [], root = null;

  const rows = async (query) => { const { data, error } = await query; if (error) throw error; return data; };
  const folderName = (id) => (folders.find((f) => f.id === id) || {}).name || '';
  const loadFolders = async () => { folders = await rows(Team.sb.from('team_folder').select('id, name').order('created_at').order('name')); };
  async function load() {
    const q = Team.sb.from('team_idea').select('*');
    [ideas] = await Promise.all([
      rows(view.archive ? q.not('archived_at', 'is', null).order('archived_at', { ascending: false }).limit(300) : q.is('archived_at', null).order('created_at', { ascending: false })),
      loadFolders(),
    ]);
  }
  const inFolder = (i, f) => !f || (f === 'none' ? !i.folder : i.folder === f);

  async function newFolder() {
    const name = (window.prompt('Name des neuen Ordners') || '').trim(); if (!name) return null;
    const r = await call('team_folder_add', { p_name: name }); if (r.failed) return null;
    await loadFolders();
    return r.data.id;
  }

  function card(i) {
    const p = person(i.created_by, i.created_by_name);
    const c = el('article', 'idea'); c.dataset.color = p.color || ''; c.dataset.id = i.id;
    c.append(el('div', 'tasktitle', i.title));
    if (i.body && i.body.trim() !== i.title) c.append(el('div', 'excerpt muted', i.body));
    if (i.folder && !view.folder) c.append(el('span', 'tag', folderName(i.folder)));
    const by = el('div', 'muted byline', 'von ' + p.username + ', ' + when(i.created_at));
    if (i.edited_at) by.append(' · bearbeitet von ' + person(i.edited_by, i.edited_by_name).username + ', ' + when(i.edited_at));
    c.append(by);
    c.tabIndex = 0; c.setAttribute('role', 'button'); c.setAttribute('aria-label', 'Idee öffnen: ' + i.title);
    c.onclick = () => openIdea(i.id);
    c.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openIdea(i.id); } };
    return c;
  }

  function paint() {
    if (view.folder && view.folder !== 'none' && !folders.some((f) => f.id === view.folder)) view.folder = '';
    const bar = el('div', 'toolbar');
    const chip = (id, label) => {
      const n = ideas.filter((i) => inFolder(i, id)).length;
      const b = btn(label, 'chip', () => { view.folder = id; remember(); paint(); }); b.setAttribute('aria-pressed', String(view.folder === id));
      b.append(el('span', 'n', String(n)));
      return b;
    };
    bar.append(chip('', 'Alle'), ...folders.map((f) => chip(f.id, f.name)));
    if (ideas.some((i) => !i.folder) || view.folder === 'none') bar.append(chip('none', 'Ohne Ordner'));
    bar.append(btn('+ Ordner', 'quiet', async () => { const id = await newFolder(); if (id) { view.folder = id; remember(); paint(); } }));
    const foot = el('div', 'footrow');
    const arch = btn(view.archive ? '← Zurück zu den Ideen' : 'Archiv', 'quiet', async () => { view.archive = !view.archive; remember(); await Team.draw(true); });
    foot.append(arch);
    if (!view.archive) bar.append(btn('Neue Idee', 'primary push', async () => {
      const r = await call('team_idea_create', { p_title: 'Neue Idee', p_folder: view.folder && view.folder !== 'none' ? view.folder : null });
      if (!r.failed) { await Team.draw(true); openIdea(r.data.idea.id, true); }
    }));
    const list = ideas.filter((i) => inFolder(i, view.folder));
    let body;
    if (list.length) { body = el('div', 'ideas'); body.append(...list.map(card)); }
    else body = el('p', 'empty', view.archive ? 'Hier ist nichts archiviert.' : 'In diesem Ordner liegt noch keine Idee.');
    root.replaceChildren(bar, body, foot);
  }

  async function openIdea(id, fresh) {
    let idea;
    try { [idea] = await rows(Team.sb.from('team_idea').select('*').eq('id', id)); await loadFolders(); }
    catch (e) { console.error(e); toast('Die Idee konnte nicht geladen werden.', true); return; }
    if (!idea) { toast('Die Idee gibt es nicht mehr.', true); return; }
    const box = el('div', 'sheet'), meta = el('div');
    const drawMeta = (i) => meta.replaceChildren(marked({ by: i.created_by, byName: i.created_by_name, at: i.created_at, editedAt: i.edited_at, editedBy: i.edited_by, editedByName: i.edited_by_name }));
    const form = Team.autosave({
      row: idea, onRow: (i) => { idea = i; drawMeta(i); },
      store: (name, value, base) => call('team_idea_update', { p_id: id, p_patch: { [name]: value }, p_base: { [name]: base } }),
      asValue: (name, raw) => (name === 'title' ? raw.trim() : name === 'body' ? raw : raw || null),
      readable: (name, v) => (name === 'folder' ? folderName(v) || 'ohne Ordner' : v || 'nichts'),
    });
    const title = el('input', 'titleinput'); title.maxLength = 200;
    const text = el('textarea', 'ideatext'); text.maxLength = 10000; text.placeholder = 'Beschreib die Idee';
    const folder = el('select');
    const fill = () => { folder.replaceChildren(...[['', 'Ohne Ordner'], ...folders.map((f) => [f.id, f.name])].map(([v, l]) => { const o = el('option', null, l); o.value = v; return o; })); };
    fill();
    const folderField = form.field('folder', 'Ordner', folder);
    const addFolder = btn('+ Ordner', 'quiet', async () => { const nid = await newFolder(); if (!nid) return; fill(); folder.value = nid; form.save('folder'); });
    const close = async () => {
      if (box.contains(document.activeElement)) document.activeElement.blur();
      if (!(await form.flush())) { toast('Es gibt noch Ungespeichertes. Bitte oben entscheiden.', true); return; }
      document.getElementById('sheet').close(); Team.draw(true);
    };
    const head = el('div', 'sheethead'); head.append(el('h2', null, 'Idee'), btn('Schließen', 'push', close));
    const archive = btn(idea.archived_at ? 'Aus dem Archiv holen' : 'Ins Archiv', 'quiet', async () => {
      if (!idea.archived_at && !window.confirm('Idee ins Archiv legen? Dort kannst du sie jederzeit zurückholen.')) return;
      if (!(await form.flush())) return;
      if ((await call('team_idea_archive', { p_id: id, p_archived: !idea.archived_at }, idea.archived_at ? 'Idee zurückgeholt.' : 'Idee archiviert.')).failed) return;
      document.getElementById('sheet').close(); Team.draw(true);
    });
    box.append(head, form.field('title', '', title), meta, folderField, addFolder, form.field('body', 'Text', text), archive);
    drawMeta(idea);
    Team.openSheet(box, close);
    if (fresh) { title.focus(); title.select(); } else head.querySelector('button').focus();
  }

  Team.openIdea = openIdea;
  Team.PAGES.ideen = {
    title: 'Ideen', order: 3, wide: true,
    async render(box) { await load(); root = box; paint(); },
  };
})();
