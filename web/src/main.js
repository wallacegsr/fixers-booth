import { createAlerts } from './alerts.js';
import { createBoard } from './board.js';
import { LIVE, STATUS, byTouch, dialog, merge, put } from './dom.js';
import { createArchive } from './archive.js';
import { createHistory } from './history.js';
import { count, createPanel } from './panel.js';
import { PLACES, createModels, createTip } from './places.js';
import { createPreview } from './preview.js';
import { createProjects } from './projects.js';
import { URGENT } from './seats.js';
import { createStage } from './stage.js';
import { createUsage } from './usage.js';

const $ = (id) => document.getElementById(id);
let state = null;
let stage = null;
let panel = null;
let board = null;
let alerts = null;
let projects = null;
let preview = null;
let usage = null;
let history = null;
let archive = null;
let models = null;
let data = { saved: true, cards: [] };
let stream = null;
let online = false;
const load = (k) => {
  try {
    return localStorage.getItem('booth-' + k);
  } catch {
    return null;
  }
};
const keep = (k, v) => {
  try {
    localStorage.setItem('booth-' + k, v);
  } catch {
    /* private window */
  }
};
const saved = (k) => load(k) === 'yes';
const save = (k, v) => keep(k, v ? 'yes' : 'no');

/** What this page got when signing in. A cookie alone is not enough, because browsers send those to every port of a host. */
let keys = {};
const mine = () => {
  try {
    return JSON.parse(load('keys')) ?? keys;
  } catch {
    return keys;
  }
};
async function call(path, body) {
  const headers = { 'x-booth-key': mine().key ?? '' };
  let r;
  try {
    r = await fetch(
      path,
      body === undefined
        ? { headers }
        : { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) },
    );
  } catch {
    throw new Error("Fixer's Booth cannot be reached. Check your connection.");
  }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/api/login') {
    door();
    throw new Error('Please sign in again.');
  }
  if (!r.ok) throw new Error(data.error ?? 'That did not go through. Try again.');
  return data;
}
const act = (action) => call('/api/act', action);
const ask = (path, q) => call(`${path}?${new URLSearchParams(q)}`);
/** The page shows the name as it is drawn. A name of your own takes its place, in letters. */
const title = (node, name) => {
  if (name !== node.querySelector('img')?.alt) node.textContent = name;
};
/** Asks before something that cannot be taken back. */
const sure = (title, text, yes) =>
  new Promise((done) => {
    const d = $('sure');
    d.querySelector('h2').textContent = title;
    d.querySelector('p').textContent = text;
    d.querySelector('[value=yes]').textContent = yes;
    d.returnValue = '';
    d.addEventListener('close', () => done(d.returnValue === 'yes'), { once: true });
    d.showModal();
    d.querySelector('[value=""]').focus();
  });
for (const b of $('sure').querySelectorAll('button')) b.addEventListener('click', () => $('sure').close(b.value));

const together = () => saved('together');
/** Who is in a place, and its mood. The street is the lookout: it takes on the mood of everyone, so nobody waits out of sight. */
const look = (name) => {
  const jobs = together() ? state.jobs : state.jobs.filter((j) => j.place === name);
  return { jobs, mood: moodOf(name === 'street' ? state : { ...state, jobs }) };
};
/** The whole room takes on the most urgent thing happening in it. */
function moodOf(s) {
  if (!online || (s.links.opencode !== 'up' && s.links.hermes !== 'up')) return 'away';
  const all = [s.hermes.status, ...s.jobs.map((j) => j.status)];
  return URGENT.find((m) => m !== 'done' && all.includes(m)) ?? 'idle';
}
function show() {
  if (!state) return;
  const total = state.hermes.tokens + state.jobs.reduce((a, j) => a + j.tokens, 0);
  stage?.update(state, look, Math.min(1, total / state.gauge), news, together());
  models.update(state, data.saved);
  marks();
  state.cards = data.cards;
  state.saved = data.saved;
  panel.update(state);
  board.update(state);
  projects.update(state);
  preview.update(state);
  usage.update(state);
  history.update(state);
  archive.update(state);
  placeOf('projects').hidden = state.links.opencode === 'off';
  const text = { up: 'connected', down: 'not connected', off: 'not set up' };
  for (const k of ['opencode', 'hermes']) {
    const e = $('link-' + k);
    const v = online ? state.links[k] : 'down';
    e.dataset.link = v;
    e.title = text[v];
    put(e.querySelector('span'), v === 'up' ? '' : text[v]);
  }
  put($('total'), count(total));
  $('gauge').title = `Shows usage in detail. The tank is full at ${count(state.gauge)} tokens`;
  const need = [state.hermes, ...state.jobs].filter((j) => j.status === 'needs').length;
  document.title = (need ? `(${need}) Needs you - ` : '') + state.name;
  const words = need ? `${need} ${need > 1 ? 'need' : 'needs'} you` : '';
  put($('alert').firstElementChild, words);
  put($('needs'), words); // the button is only there on a small screen
  $('alert').hidden = !need;
  const working = state.jobs.filter((j) => j.status === 'working');
  const paused = state.jobs.filter((j) => j.status === 'paused');
  // One button for both. As long as someone is at work it pauses, then it lets everyone go on.
  const can = state.canPause && working.length > 0;
  $('pause-all').hidden = !can && !paused.length;
  $('pause-all').dataset.does = can ? 'pause' : 'resume';
  put($('pause-all'), can ? 'Pause all' : 'Resume all');
  $('stop-all').hidden = !(working.length + paused.length + need) && state.hermes.status !== 'working';
  $('offline').hidden = online;
}

/** What goes on in a place, for the mark on its tab: the most urgent status and how many have it. */
function news(name) {
  if (!online || !state || together()) return null;
  const mine = state.jobs.filter((j) => j.place === name);
  const top = URGENT.find((k) => k !== 'idle' && mine.some((j) => j.status === k));
  if (!top) return null;
  const n = mine.filter((j) => j.status === top).length;
  return [
    top,
    `${n} ${top === 'needs' ? (n === 1 ? 'needs you' : 'need you') : top === 'error' ? (n === 1 ? 'has an error' : 'have errors') : STATUS[top].toLowerCase()}`,
    n,
  ];
}
function marks() {
  for (const [name, p] of Object.entries(PLACES)) {
    const [top, words, n] = news(name) ?? [];
    const b = placeOf(name);
    const text = `${p.what}: ${p.hint} At ${p.name}, ${p.kind}.${words ? ` ${words}.` : ''}`;
    if (b.getAttribute('aria-label') === text) continue;
    b.setAttribute('aria-label', text);
    if (top) b.dataset.status = top;
    else delete b.dataset.status;
    b.dataset.n = top === 'needs' ? n : '';
  }
  tip.update();
}
/** Opens a job, and goes up to whoever is working on it if you are looking at a scene. */
function meet(id, scroll = true) {
  panel.choose(id, scroll);
  const j = state.jobs.find((x) => x.id === id);
  if (j && stage && !together() && $('app').dataset.view === 'scene') travel(j.place, id);
}

/**
 * Someone picked from the list is shown where they are. The street has everyone, and Hermes is in every place, so there you stay.
 * If you were looking at someone else from close by, you go on to who you picked, or see all of the place again.
 */
function follow(id) {
  if (!stage || $('app').dataset.view !== 'scene') return;
  const { bound, near } = stage.stats();
  const place = state.jobs.find((j) => j.id === id)?.place;
  const all = together();
  if (place && place !== bound && bound !== 'street' && !all) travel(place);
  else if (near && near !== id) travel(bound, place && (all || place === bound) ? id : '');
}

function open(me) {
  $('door').hidden = true;
  $('app').hidden = false;
  $('leave').hidden = me.demo;
  $('demo').hidden = !me.demo;
  title($('name'), me.name);
  $('version').textContent = `Version ${me.version}`;
  measure();
  panel ??= createPanel($('side'), {
    act,
    onChoose: (id) => {
      picked = id;
      stage?.choose(id);
    },
    onFollow: follow,
    onPlace: (name, id) => visit(name, together() ? '' : id),
    here: () => (!together() && $('app').dataset.view === 'scene' ? current() : 'room'),
    lines: (id) => call('/api/lines?id=' + encodeURIComponent(id)).then((r) => r.lines),
    prompt: (id) => call('/api/card?id=' + encodeURIComponent(id)).then((r) => r.text),
    moveCard: (...a) => board.move(...a),
    sure,
    onHistory: () => history.show(),
    fold: load('fold') ?? '',
    onFold: (v) => keep('fold', v),
    output: (id, ref) => ask('/api/output', { id, ref }),
    onSee: (id, repo, to) => {
      if (to.src) preview.still(to.name, to.src);
      else if (to.path) void preview.pictures(id, to.path, to.near);
      else preview.app(repo, to.port, to.page);
    },
    files: (at, q) => ask('/api/files', { ...at, q }).then((r) => r.files),
    commands: (at) => ask('/api/commands', at).then((r) => r.commands),
    saved,
    save,
    last: (what) => load(what) ?? '',
    onPick: keep,
    models: () => call('/api/models'),
    changes: (id) => call('/api/changes?id=' + encodeURIComponent(id)),
    patch: (id, file) =>
      call(`/api/changes?id=${encodeURIComponent(id)}&file=${encodeURIComponent(file)}`).then((r) => r.patch),
  });
  alerts ??= createAlerts($('alerts'), {
    on: saved('alerts'),
    test: () => act({ type: 'alert-test' }),
    onSave: (on) => save('alerts', on),
    onOpen: (id) => (id === 'hermes' ? panel.choose(id, true) : meet(id)),
  });
  board ??= createBoard($('board'), {
    send: (action, after) => panel.run(action, after, true),
    sure,
    onEdit: (c, to) => panel.edit(c, to),
    onOpen: (c) => {
      if (c.by === 'hermes' ? LIVE.has(c.status) : c.lane === 'opencode' && state.jobs.some((j) => j.id === c.ref))
        panel.choose(c.by === 'hermes' ? 'hermes' : c.ref, true);
      else panel.edit(c);
    },
  });
  usage ??= createUsage($('usage'), $('usage-box'), {
    count,
    spent: (days) => ask('/api/spent', { days }).then((r) => r.models),
    plans: () => call('/api/plans').then((r) => r.trouble),
  });
  models ??= createModels($('models'), {
    load: () => call('/api/models'),
    set: act,
    offers: () => call('/api/offers').then((r) => r.offers),
  });
  const offers = panel.offers(() => $('history-box').close());
  const onBoard = (text) =>
    panel.run(
      { type: 'card-add', text, repo: '', to: 'todo' },
      () => panel.tell('Added to the board, under To do.'),
      true,
    );
  history ??= createHistory($('history-box'), {
    list: () => call('/api/talks').then((r) => r.talks),
    read: (id) => ask('/api/talk', { id }),
    output: (ref) => ask('/api/output', { id: 'hermes', ref }),
    run: act,
    sure,
    count,
    onBoard,
    offer: () => offers,
    onDone: () => {
      panel.choose('hermes', true);
      if (!byTouch()) panel.focus();
    },
  });
  archive ??= createArchive($('archive-box'), {
    list: (what) => ask('/api/archive', what),
    read: (id) => ask('/api/archived', { id }),
    output: (ref, id) => ask('/api/output', { id, ref }),
    onBoard,
    async restore(id) {
      await act({ type: 'unarchive', id });
      panel.expect(id);
    },
  });
  projects ??= createProjects($('projects'), {
    send: (action, after) => panel.run(action, after, true),
    sure,
    refresh: () => call('/api/projects'),
    look: (repo) => ask('/api/project', { repo }),
    patch: (repo, file) => ask('/api/project', { repo, file }).then((r) => r.patch),
    onJob: (repo) => panel.startIn(repo),
    onPreview: (repo) => preview.app(repo),
    warn: panel.warn,
  });
  preview ??= createPreview($('preview'), {
    list: (id, path, near) => ask('/api/pictures', [['id', id], ['path', path], ...near.map((n) => ['near', n])]),
    read: (path) => ask('/api/picture', { path }).then((r) => r.src),
    look: (repo) => ask('/api/apps', { repo }),
    act,
    onOpen: () => travel('preview'),
    onBack: () => travel(load('place') ?? 'street'),
  });
  if (!stage && FLAT.has(load('place'))) travel(load('place'));
  stream?.close();
  stream = new EventSource('/api/stream?key=' + encodeURIComponent(mine().stream ?? ''));
  stream.addEventListener('state', (e) => {
    const was = online && state?.links.opencode;
    const back = !online;
    online = true;
    state = merge(state, JSON.parse(e.data));
    show();
    if (back || (was === 'down' && state.links.opencode === 'up')) panel.reload(); // what was said meanwhile
    const now = [state.hermes, ...state.jobs].map((a) => a.status + a.ask?.id).join();
    if (now !== stood) told = 0; // so that whoever is here is known to have seen this
    stood = now;
    // Coming to the page counts as being here. A page that connects again by itself does not.
    if (!greeted) {
      here();
      // The agents go first: making the scene takes longer than everything else.
      if (!tried && !FLAT.has(load('place')))
        requestAnimationFrame(() => setTimeout(() => tried || travel(load('place') ?? 'street')));
    }
    greeted = true;
    alerts.watch(state);
  });
  stream.addEventListener('line', (e) => {
    const { id, line } = JSON.parse(e.data);
    panel.addLine(id, line);
  });
  stream.addEventListener('lines', (e) => {
    const { id, lines } = JSON.parse(e.data);
    panel.setLines(id, lines);
  });
  stream.addEventListener('cards', (e) => {
    data = JSON.parse(e.data);
    if (!state) return;
    state.cards = data.cards;
    state.saved = data.saved;
    board.update(state);
    panel.update(state);
    history.update(state);
    archive.update(state);
  });
  stream.addEventListener('error', async () => {
    if (!online && stream.readyState !== EventSource.CLOSED) return;
    online = false;
    put($('offline'), LOST);
    show();
    const again = stream.readyState === EventSource.CLOSED;
    try {
      const me2 = await call('/api/me');
      put($('offline'), me2.full ? FULL : LOST);
      if (!me2.in) door();
      else if (again) setTimeout(() => open(me2), 3000);
    } catch {
      if (again) setTimeout(start, 5000);
    }
  });
}
const LOST = 'Not connected. Trying again…';
const FULL = 'This is open in too many tabs or on too many devices. Close one of them.';
/** Tells the server that someone is at the page, so it does not send alerts to a phone as well. Only when that is set up. */
let told = 0;
let greeted = false;
let stood = '';
const here = () => {
  if (!state?.alerts || !stream || document.hidden || Date.now() - told < 20_000) return;
  told = Date.now();
  void call('/api/here', {}).catch(() => {});
};
for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'focus', 'visibilitychange'])
  addEventListener(type, here, { passive: true, capture: true });
function door() {
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  stream?.close();
  stream = null;
  online = false;
  greeted = false;
  $('app').hidden = true;
  $('door').hidden = false;
  $('password').focus();
}
async function start() {
  try {
    const me = await call('/api/me');
    title($('door-name'), me.name);
    document.title = me.name;
    if (me.in) open(me);
    else door();
  } catch (e) {
    if ($('app').hidden) {
      $('door').hidden = false;
      $('door-note').textContent = e.message;
    }
    setTimeout(start, 5000);
  }
} // an open page stays as it is and says it is not connected

$('door-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const p = $('password');
  $('door-note').textContent = '';
  try {
    const { key, stream: live } = await call('/api/login', { password: p.value });
    keys = { key, stream: live };
    keep('keys', JSON.stringify(keys));
    p.value = '';
    await start();
  } catch (err) {
    $('door-note').textContent = err.message;
    p.value = '';
    p.focus();
  }
});
$('leave').addEventListener('click', async () => {
  await call('/api/logout', {}).catch(() => {});
  keep('keys', '');
  location.reload();
});
dialog($('settings-box'), 'Settings');
for (const id of ['settings', 'where-models'])
  $(id).addEventListener('click', () => {
    $('settings-box').showModal();
    void models.show();
    alerts.show();
  });
$('effects').checked = saved('lite');
$('effects').addEventListener('change', (e) => {
  save('lite', e.target.checked);
  stage?.setLite(e.target.checked, true);
});
$('together').checked = together();
$('together').addEventListener('change', (e) => {
  save('together', e.target.checked);
  show();
});
const places = [...document.querySelectorAll('[data-place]')];
const placeOf = (name) => places.find((b) => b.dataset.place === name);
const tip = createTip($('tip'), Object.keys(PLACES).map(placeOf), news);
const FLAT = new Set(['board', 'projects', 'preview']);
$('gauge').addEventListener('click', () => usage?.show());
function mark(name) {
  for (const b of places) b.setAttribute('aria-pressed', String(b.dataset.place === name));
}
let tried = false;
let picked = null;
/** Makes the scene, the first time someone goes there. */
function build(start) {
  tried = true;
  try {
    stage = createStage($('view'), $('labels'), {
      start,
      onPick: (id) => panel.choose(id),
      onVisit: (id) => meet(id, false),
      onGo: (name) => travel(name),
      // Going light by itself is not remembered: that may have been one slow moment.
      onLite: () => {
        $('effects').checked = true;
      },
    });
  } catch (e) {
    console.error(e);
    $('flat').hidden = false;
    $('flat').nextElementSibling.hidden = true;
    for (const b of places) b.hidden = !FLAT.has(b.dataset.place);
    return;
  }
  stage.setLite(saved('lite'), saved('lite'));
  stage.choose(picked);
  show();
}
/** Goes to a place, or to the board, the projects or a preview. The scene stops drawing while one of those is open. */
function travel(to, who) {
  const shut = !FLAT.has(to) && folded();
  if (!tried && !FLAT.has(to) && !shut) build(to);
  const flat = FLAT.has(to) || (tried && !stage);
  const name = FLAT.has(to) ? to : stage ? stage.go(to, who) : shut ? to : 'board';
  for (const id of ['view', 'labels']) $(id).hidden = flat || shut;
  $('app').dataset.view = flat ? 'flat' : 'scene';
  $('app').toggleAttribute('data-shut', shut);
  $('scene').setAttribute('aria-expanded', String(!shut));
  board.open(name === 'board');
  projects.open(name === 'projects');
  preview.open(name === 'preview');
  mark(name);
  if (name !== 'preview') keep('place', name); // that is where Back leads
}
/** On a small screen the scene can be folded away, and then it isn't drawn either. Going to a place opens it again. */
const narrow = matchMedia('(max-width: 860px)');
const folded = () => narrow.matches && saved('shut');
const visit = (name, who) => {
  if (!FLAT.has(name) && narrow.matches) save('shut', false);
  travel(name, who);
};
const current = () => load('place') ?? 'street';
$('scene').addEventListener('click', () => {
  save('shut', !saved('shut'));
  travel(current());
});
narrow.addEventListener('change', () => $('app').dataset.view === 'scene' && travel(current()));
for (const b of places) b.addEventListener('click', () => visit(b.dataset.place));
$('archived').addEventListener('click', () => archive.show());
$('home').addEventListener('click', () => visit('street')); // the street shows everyone, so that is the main view
const hush = (on) => {
  $('hide').textContent = on ? 'Show details' : 'Hide details';
  $('hide').classList.toggle('on', on);
  save('hide', on);
  panel?.hide(on);
  board?.hide(on);
  projects?.hide(on);
  preview?.hide(on);
  history?.hide(on);
  archive?.hide(on);
  alerts?.hide(on);
};
$('hide').addEventListener('click', () => hush(!$('hide').classList.contains('on')));
async function all(type, which) {
  for (const id of state.jobs.filter(which).map((j) => j.id))
    await act({ type, id }).catch((e) => {
      $('note').textContent = e.message;
      $('note').hidden = false;
    });
}
$('pause-all').addEventListener('click', (e) => {
  const type = e.currentTarget.dataset.does;
  void all(type, (j) => j.status === (type === 'pause' ? 'working' : 'paused'));
});
$('alert').firstElementChild.addEventListener('click', () => panel.nextOf('needs'));
$('stop-all').addEventListener('click', async () => {
  const text =
    'Every agent stops where it is, and so does what they left running in the background. What they changed so far stays.';
  if (!(await sure('Stop everything?', text, 'Stop all'))) return;
  if (['working', 'needs'].includes(state.hermes.status)) await act({ type: 'stop', id: 'hermes' }).catch(() => {});
  await all('stop', (j) => ['working', 'paused', 'needs'].includes(j.status) || j.left.length); // Hermes first, so it cannot start another job meanwhile
});
// On a low screen, the rest makes room while you are writing. It comes back a moment later, or it would push away the button you
// are just pressing.
let writing = 0;
$('side').addEventListener('focusin', (e) => {
  if (!e.target.closest('form')) return;
  clearTimeout(writing);
  $('app').dataset.writing = '';
});
$('side').addEventListener('focusout', () => {
  clearTimeout(writing);
  writing = setTimeout(() => delete $('app').dataset.writing, 500);
});
// The panel can be made wider, for long output. The width is remembered.
const grip = $('grip');
const width = (px) => {
  const w = px ? Math.round(Math.max(300, Math.min(innerWidth * 0.7, px))) : 0;
  if (w) $('app').style.setProperty('--side', w + 'px');
  else $('app').style.removeProperty('--side');
  keep('side', w || '');
  measure();
};
const measure = () => {
  const w = $('side').offsetWidth;
  if (w) {
    grip.setAttribute('aria-valuenow', w);
    grip.setAttribute('aria-valuemax', Math.round(innerWidth * 0.7));
  }
};
grip.addEventListener('focus', measure);
if (Number(load('side'))) width(Number(load('side')));
grip.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  grip.setPointerCapture(e.pointerId);
});
grip.addEventListener('pointermove', (e) => {
  if (grip.hasPointerCapture(e.pointerId)) width(innerWidth - e.clientX);
});
grip.addEventListener('dblclick', () => width(0));
grip.addEventListener('keydown', (e) => {
  const by = { ArrowLeft: 24, ArrowRight: -24 }[e.key];
  if (by) {
    e.preventDefault();
    width($('side').offsetWidth + by);
  }
});
globalThis.booth = { stats: () => stage?.stats() };
void start().then(() => {
  if (saved('hide')) hush(true);
});
