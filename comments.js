// Kommentare unter einem Teil (Server: Migration 0065). Fehlt sie oder ist man offline, bleibt der Bereich einfach weg.
const COMMENTS_SHOWN = 3;
// „gerade eben“, „5 Min.“, „3 Std.“, danach das Datum
function commentTime(t, now = Date.now()) {
  const min = Math.floor((now - new Date(t).getTime()) / 60000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return min + ' Min.';
  if (min < 24 * 60) return Math.floor(min / 60) + ' Std.';
  const d = new Date(t);
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: '2-digit' }) });
}
// Adresse zum Weiterschicken: in der iPhone-App läuft die Seite unter einer internen Adresse, dort zählt jawnz.de
function shareBase(loc = location, app = !!window.Capacitor) {
  return !app && /^https?:$/.test(loc.protocol) ? loc.origin + loc.pathname : 'https://jawnz.de/';
}
async function shareLink(url) {
  if (navigator.share) {
    try { await navigator.share({ url }); return; } catch (e) { if (e.name === 'AbortError') return; /* sonst kopieren */ }
  }
  try { await navigator.clipboard.writeText(url); toast('Link kopiert'); }
  catch (e) { askConfirm(url, 'OK', true); } // Kopieren gesperrt: Link zum Abschreiben zeigen
}
// Fenster hinter den drei Punkten: nur die Knöpfe, für die es eine Aktion gibt
function openCommentMenu(actions) {
  const d = $('commentMenu');
  for (const [btn, fn] of [['cmShare', actions.share], ['cmReport', actions.report], ['cmDelete', actions.remove]]) {
    $(btn).hidden = !fn;
    $(btn).onclick = fn ? () => { d.close(); fn(); } : null;
  }
  $('cmCancel').onclick = () => d.close();
  d.showModal();
}
// focus: Nummer eines Kommentars aus einem geteilten Link, er wird gezeigt und hervorgehoben
function commentsBox(owner, id, focus) {
  const make = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text; // immer textContent: Texte anderer sind nie HTML
    return e;
  };
  const button = (cls, text, onclick) => { const b = make('button', cls, text); b.type = 'button'; b.onclick = onclick; return b; };
  const raw = (node) => { node.setAttribute('data-no-i18n', ''); return node; }; // Namen und Texte von Leuten nie übersetzen
  const box = make('div', 'comments');
  box.hidden = true;
  const sb = Cloud.client();
  if (!sb || !navigator.onLine) return box;

  const head = make('h3', null, 'Kommentare');
  const count = make('span', 'com-count muted');
  head.append(count);
  const more = button('linkish com-all', '', () => { all = true; paint(); });
  const list = make('ul', 'com-list');
  const empty = make('p', 'com-empty muted small', 'Noch keine Kommentare.');

  const form = make('div', 'com-form'); // kein <form>: das Fenster „Teil“ ist selbst schon eines
  const input = make('input');
  input.type = 'text'; input.maxLength = 500; input.autocomplete = 'off'; input.enterKeyHint = 'send';
  input.placeholder = 'Kommentar schreiben …'; input.setAttribute('aria-label', 'Kommentar schreiben …');
  const send = button('btn primary com-send', 'Senden', () => submit());
  send.disabled = true;
  form.append(input, send);
  const login = button('btn full com-login', 'Anmelden, um zu kommentieren', () => { box.closest('dialog')?.close(); Cloud.showAuth(false); });
  box.append(head, more, list, empty, form, login);

  let data = null, all = false, busy = false;
  const hidden = new Set(); // gerade gemeldete Kommentare sieht man nicht mehr
  const fail = (e) => { console.error(e); toast((e && e.message) || 'Das hat nicht geklappt.'); };
  const open = (name) => { box.closest('dialog')?.close(); location.hash = '#/u/' + name; };

  function row(c) {
    const li = make('li', 'com');
    li.dataset.id = c.id;
    const face = button('com-face', null, () => open(c.user));
    face.setAttribute('aria-label', c.user); face.setAttribute('data-no-i18n', '');
    face.append(Profile.avatarFor(c.user));
    const main = make('div', 'com-main');
    const text = make('p', 'com-text');
    text.append(raw(button('com-user', c.user, () => open(c.user))), ' ', raw(make('span', null, c.body)));
    const meta = make('div', 'com-meta');
    meta.append(make('span', 'muted', commentTime(c.at)));
    const me = Cloud.user();
    if (!c.mine && data.open) {
      meta.append(button('com-action', 'Antworten', () => {
        if (!Cloud.user()) return Cloud.showAuth(false);
        input.value = '@' + c.user + ' ' + input.value.replace(/^\s*(@\S+\s*)?/, '');
        send.disabled = false;
        input.focus();
      }));
    }
    const actions = {
      share: data.open ? () => shareLink(shareBase() + '#/i/' + owner + '/' + id + '/k/' + c.id) : null,
      report: me && !c.mine ? () => Profile.reportComment(c.user, { id: c.id, body: c.body, done: () => { hidden.add(c.id); paint(); } }) : null,
      remove: c.can_delete ? () => remove(c) : null,
    };
    if (actions.share || actions.report || actions.remove) {
      const dots = button('com-more', '•••', () => openCommentMenu(actions));
      dots.setAttribute('aria-label', 'Mehr');
      meta.append(dots);
    }
    main.append(text, meta);
    li.append(face, main);
    return li;
  }
  function paint() {
    const shown = data.list.filter((c) => !hidden.has(c.id));
    const total = Math.max(0, data.total - hidden.size);
    box.hidden = !data.open && !shown.length; // privates Teil ohne Kommentare: nichts zeigen
    count.textContent = total ? ' · ' + total : '';
    more.hidden = all || shown.length <= COMMENTS_SHOWN;
    more.textContent = 'Alle ' + total + ' Kommentare ansehen';
    list.replaceChildren(...(all ? shown : shown.slice(-COMMENTS_SHOWN)).map(row));
    empty.hidden = shown.length > 0;
    form.hidden = !data.open || !Cloud.user();
    login.hidden = !data.open || !!Cloud.user();
  }
  async function load() {
    const r = await sb.rpc('item_comments', { p_username: owner, p_id: id });
    if (r.error) throw r.error;
    if (!r.data || !Array.isArray(r.data.list)) { box.hidden = true; return; }
    data = r.data;
    paint();
    if (focus) { showFocus(focus); focus = null; }
  }
  function showFocus(cid) {
    if (!data.list.some((c) => c.id === cid)) return toast('Diesen Kommentar gibt es nicht mehr.');
    all = true;
    paint();
    const li = [...list.children].find((x) => x.dataset.id === cid);
    li.classList.add('com-focus');
    setTimeout(() => li.scrollIntoView({ block: 'center' }), 400); // erst wenn die Seite steht
  }
  async function remove(c) {
    if (!(await askConfirm('Kommentar löschen?'))) return;
    try {
      const r = await sb.rpc('delete_item_comment', { p_comment: c.id });
      if (r.error) throw r.error;
      await load();
    } catch (e) { fail(e); }
  }
  input.oninput = () => { send.disabled = busy || !input.value.trim(); };
  input.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit(); } };
  async function submit() {
    const text = input.value.trim();
    if (!text || busy) return;
    busy = true; send.disabled = true;
    try {
      const r = await sb.rpc('add_item_comment', { p_username: owner, p_id: id, p_body: text });
      if (r.error) throw r.error;
      input.value = '';
      if (r.data && Array.isArray(r.data.list)) { data = r.data; paint(); }
      input.blur(); // Tastatur zu, damit man den Kommentar sieht
    } catch (err) { fail(err); }
    busy = false; input.oninput();
  }

  load().catch((e) => console.warn('Kommentare nicht geladen', e));
  return box;
}

/* ---------- Likes und Aufrufe (Server: Migration 0068) ----------
   Likes: Zahl der Merker eines öffentlichen Teils, sieht jeder (nie wer). Aufrufe: sieht nur der Besitzer an seinem Teil.
   Fehlt die Migration oder ist man offline, bleibt die Zahl einfach weg. */
const likeLabel = (n) => (n === 1 ? '1 Person hat es gemerkt' : n.toLocaleString('de-DE') + ' Personen haben es gemerkt');
const viewLabel = (n) => (n === 1 ? '1 Aufruf' : n.toLocaleString('de-DE') + ' Aufrufe');
// Likes vieler Teile in einer Anfrage (Feed-Karten): keys = „benutzername/teil-id“, Antwort {key: Zahl}
async function fetchLikes(keys) {
  const sb = Cloud.client();
  if (!sb || !keys.length || !navigator.onLine) return null;
  try {
    const { data, error } = await sb.rpc('item_like_counts', { p_keys: keys.slice(0, 80) });
    return error || !data || typeof data !== 'object' ? null : data; // null: nicht erreichbar, dann keine Zahl zeigen
  } catch (e) { return null; }
}
// Sammelt Wünsche der Karten und fragt sie gemeinsam ab; show(n) wird nur bei n > 0 gerufen
const likeQueue = [];
function likesFor(key, show) {
  likeQueue.push([key, show]);
  if (likeQueue.length > 1) return;
  setTimeout(async () => {
    const batch = likeQueue.splice(0);
    const got = await fetchLikes([...new Set(batch.map(([k]) => k))]);
    for (const [k, fn] of batch) if (got && got[k] > 0) fn(got[k]);
  }, 40);
}
// Kleine Zeile mit Herz und Zahl für eine Feed-Karte
function likeBadge(n) {
  const b = document.createElement('span');
  b.className = 'feed-likes';
  b.textContent = '♥ ' + n.toLocaleString('de-DE');
  b.title = likeLabel(n);
  b.setAttribute('data-no-i18n', '');
  return b;
}
// Block auf der Teil-Seite: Likes für alle, Aufrufe nur wenn `own` (eigenes öffentliches Teil). box.bump(±1) passt die Likes nach „Merken“ an.
function itemStatsBox(owner, id, own) {
  const box = document.createElement('div');
  box.className = 'item-stats';
  box.hidden = true;
  const likes = document.createElement('p'), views = document.createElement('p');
  likes.className = 'item-likes'; views.className = 'item-views';
  likes.hidden = views.hidden = true;
  box.append(likes, views);
  // Zeichen und Text getrennt, damit der Text für sich übersetzt werden kann
  const SVG = {
    heart: '<path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8 3.4 5 6.5 5c2 0 3.5 1.1 4.5 2.6h2C14 6.1 15.5 5 17.5 5c3.1 0 5 3 3.8 6.3-1.8 4.6-9.3 9.2-9.3 9.2z" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
    eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  };
  // Kleines Zeichen wie das Herz auf den Karten (gleiche Form, rot bei Likes)
  const icon = (name) => { const s = document.createElement('span'); s.className = 'stat-ic ' + name; s.setAttribute('aria-hidden', 'true'); s.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18">' + SVG[name] + '</svg>'; return s; };
  const label = (t) => { const s = document.createElement('span'); s.textContent = t; return s; };
  let n = 0, loaded = false;
  const paint = () => {
    likes.hidden = n < 1 && !own; // der Besitzer sieht auch „0 Personen“, andere nur echte Likes
    likes.replaceChildren(...(likes.hidden ? [] : [icon('heart'), label(likeLabel(n))]));
    box.hidden = likes.hidden && views.hidden;
  };
  box.bump = (d) => { if (loaded) { n = Math.max(0, n + d); paint(); } };
  fetchLikes([owner + '/' + id]).then((got) => { if (!got) return; n = got[owner.toLowerCase() + '/' + id] || got[owner + '/' + id] || 0; loaded = true; paint(); });
  if (own && Cloud.client() && navigator.onLine) {
    Cloud.client().rpc('item_views', { p_id: id }).then((r) => {
      if (r.error || r.data == null) return;
      views.replaceChildren(icon('eye'), label(viewLabel(Number(r.data))));
      views.hidden = false;
      box.hidden = false;
    }, () => {});
  }
  return box;
}

/* ---------- Outfits bewerten: Nice oder Trash, daraus eine Temperatur wie bei mydealz (Server: Migration 0069) ----------
   Nice hebt die Temperatur, Trash senkt sie (siehe outfitTemp). Alle sehen die Temperatur, nie wer wie gestimmt hat.
   Beim eigenen Outfit gibt es nur die Anzeige. Fehlt die Migration oder ist man offline, bleibt der Bereich weg. */
// Wie bei mydealz wird es mit steigender Temperatur schwerer: die ersten 10 Stimmen zählen je 10 Grad, die nächsten 20 je 5, danach je 2,5.
// Minus spiegelt das. (Die genaue Formel von mydealz ist nicht öffentlich; das ist eine Annäherung.)
function outfitTemp(up, down) {
  const n = Number(up) - Number(down), m = Math.abs(n);
  const deg = 10 * Math.min(m, 10) + 5 * Math.min(Math.max(m - 10, 0), 20) + 2.5 * Math.max(m - 30, 0);
  return Math.round(n < 0 ? -deg : deg);
}
function outfitVoteBox(owner, id, own) {
  const box = document.createElement('div');
  box.className = 'vote-box';
  box.hidden = true;
  const make = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text != null) e.textContent = text; return e; };
  const trash = make('button', 'btn vote-btn vote-trash', 'Trash'), nice = make('button', 'btn vote-btn vote-nice', 'Nice');
  trash.type = nice.type = 'button';
  const temp = make('span', 'vote-temp');
  temp.setAttribute('aria-live', 'polite');
  temp.setAttribute('data-no-i18n', '');
  box.append(...(own ? [temp] : [trash, temp, nice]));
  let st = null;
  const paint = () => {
    const t = outfitTemp(st.up, st.down);
    temp.textContent = t + '°';
    temp.classList.toggle('hot', t >= 50);
    temp.classList.toggle('cold', t < 0);
    nice.classList.toggle('on', st.mine === 1); nice.setAttribute('aria-pressed', st.mine === 1 ? 'true' : 'false');
    trash.classList.toggle('on', st.mine === -1); trash.setAttribute('aria-pressed', st.mine === -1 ? 'true' : 'false');
    box.hidden = false;
  };
  const take = (d) => { st = { up: Number(d.up) || 0, down: Number(d.down) || 0, mine: Number(d.mine) || 0 }; paint(); };
  const sb = Cloud.client();
  if (!sb || !navigator.onLine) return box;
  sb.rpc('outfit_votes', { p_username: owner, p_id: id }).then((r) => { if (!r.error && r.data) take(r.data); }, () => {});
  const cast = (v) => async () => {
    if (!Cloud.user()) return Cloud.showAuth(false);
    if (!st) return;
    const want = st.mine === v ? 0 : v; // dieselbe Taste noch einmal nimmt die Stimme zurück
    nice.disabled = trash.disabled = true;
    try {
      const { data, error } = await sb.rpc('vote_outfit', { p_username: owner, p_id: id, p_vote: want });
      if (error) throw error;
      take(data);
    } catch (e) { console.error(e); toast((e && e.message) || 'Das Abstimmen hat nicht geklappt.'); }
    nice.disabled = trash.disabled = false;
  };
  nice.onclick = cast(1);
  trash.onclick = cast(-1);
  return box;
}
