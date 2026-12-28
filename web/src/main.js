import { count, createPanel } from './panel.js';
import { createStage } from './stage.js';

const $ = (id) => document.getElementById(id); let state = null; let stage = null; let panel = null; let stream = null; let online = false;
const load = (k) => { try { return localStorage.getItem('booth-' + k); } catch { return null; } }; const keep = (k, v) => { try { localStorage.setItem('booth-' + k, v); } catch { /* private window */ } }; const saved = (k) => load(k) === 'yes'; const save = (k, v) => keep(k, v ? 'yes' : 'no');

async function call(path, body) {
  let r; try { r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('Fixer\'s Booth cannot be reached. Check your connection.'); }
  const data = await r.json().catch(() => ({})); if (r.status === 401 && path !== '/api/login') { door(); throw new Error('Please sign in again.'); } if (!r.ok) throw new Error(data.error ?? 'That did not go through. Try again.'); return data;
}
const act = (action) => call('/api/act', action);

/** The whole room takes on the most urgent thing happening in it. */
function moodOf(s) { if (!online || (s.links.opencode !== 'up' && s.links.hermes !== 'up')) return 'away'; const all = [s.hermes.status, ...s.jobs.map((j) => j.status)]; return ['needs', 'error', 'working', 'paused'].find((m) => all.includes(m)) ?? 'idle'; }
function show() {
  if (!state) return; const total = state.hermes.tokens + state.jobs.reduce((a, j) => a + j.tokens, 0); const mood = moodOf(state); stage?.update(state, mood, Math.min(1, total / state.gauge)); panel.update(state);
  const text = { up: 'connected', down: 'not connected', off: 'not set up' }; for (const k of ['opencode', 'hermes']) { const e = $('link-' + k); const v = online ? state.links[k] : 'down'; e.dataset.link = v; e.title = text[v]; e.querySelector('span').textContent = v === 'up' ? '' : text[v]; }
  $('total').textContent = count(total); $('gauge').title = `The tank is full at ${count(state.gauge)} tokens`; const need = [state.hermes, ...state.jobs].filter((j) => j.status === 'needs').length; document.title = (need ? `(${need}) Needs you - ` : '') + state.name; $('alert').textContent = need ? `${need} waiting for you` : ''; $('alert').hidden = !need;
  const working = state.jobs.filter((j) => j.status === 'working'); const paused = state.jobs.filter((j) => j.status === 'paused'); $('pause-all').hidden = !state.canPause || !working.length; $('resume-all').hidden = !paused.length; $('stop-all').hidden = !(working.length + paused.length + need) && state.hermes.status !== 'working'; $('offline').hidden = online;
}

function open(me) {
  $('door').hidden = true; $('app').hidden = false; $('leave').hidden = me.demo; $('demo').hidden = !me.demo; $('name').textContent = me.name;
  panel ??= createPanel($('side'), { act, onChoose: (id) => stage?.choose(id), lines: (id) => call('/api/lines?id=' + encodeURIComponent(id)).then((r) => r.lines) });
  if (!stage) { try { stage = createStage($('view'), $('labels'), { start: load('place'), onPick: (id) => panel.choose(id), onGo: travel, onLite: (on) => effects(on) }); stage.setLite(saved('lite'), saved('lite')); mark(stage.stats().where); } catch (e) { console.error(e); $('flat').hidden = false; $('places').hidden = true; } }
  stream?.close(); stream = new EventSource('/api/stream');
  stream.addEventListener('state', (e) => { const back = !online; online = true; state = JSON.parse(e.data); show(); if (back) panel.reload(); }); stream.addEventListener('line', (e) => { const { id, line } = JSON.parse(e.data); panel.addLine(id, line); });
  stream.addEventListener('error', async () => { if (!online && stream.readyState !== EventSource.CLOSED) return; online = false; show(); const again = stream.readyState === EventSource.CLOSED; try { const me2 = await call('/api/me'); if (!me2.in) door(); else if (again) setTimeout(() => open(me2), 3000); } catch { if (again) setTimeout(start, 5000); } });
}
function door() { stream?.close(); stream = null; online = false; $('app').hidden = true; $('door').hidden = false; $('password').focus(); }
async function start() { try { const me = await call('/api/me'); $('door-name').textContent = me.name; document.title = me.name; if (me.in) open(me); else door(); } catch (e) { $('door').hidden = false; $('door-note').textContent = e.message; setTimeout(start, 5000); } }

$('door-form').addEventListener('submit', async (e) => { e.preventDefault(); const p = $('password'); $('door-note').textContent = ''; try { await call('/api/login', { password: p.value }); p.value = ''; await start(); } catch (err) { $('door-note').textContent = err.message; p.value = ''; p.focus(); } });
$('leave').addEventListener('click', async () => { await call('/api/logout', {}).catch(() => {}); location.reload(); });
function effects(on) { $('effects').setAttribute('aria-pressed', String(on)); save('lite', on); } $('effects').addEventListener('click', () => { const on = $('effects').getAttribute('aria-pressed') !== 'true'; effects(on); stage?.setLite(on, true); }); $('effects').setAttribute('aria-pressed', String(saved('lite')));
const places = [...document.querySelectorAll('[data-place]')]; function mark(name) { for (const b of places) b.setAttribute('aria-pressed', String(b.dataset.place === name)); }
function travel(to) { const name = stage.go(to); mark(name); keep('place', name); } for (const b of places) b.addEventListener('click', () => travel(b.dataset.place));
const hush = (on) => { $('hide').setAttribute('aria-pressed', String(on)); save('hide', on); panel?.hide(on); }; $('hide').addEventListener('click', () => hush($('hide').getAttribute('aria-pressed') !== 'true'));
async function all(type, from) { for (const id of state.jobs.filter((j) => from.includes(j.status)).map((j) => j.id)) await act({ type, id }).catch((e) => { $('note').textContent = e.message; $('note').hidden = false; }); }
$('pause-all').addEventListener('click', () => all('pause', ['working'])); $('resume-all').addEventListener('click', () => all('resume', ['paused']));
let sure = 0; $('stop-all').addEventListener('click', async (e) => {
  const b = e.currentTarget; if (Date.now() > sure) { sure = Date.now() + 4000; b.textContent = 'Really stop everything?'; setTimeout(() => { b.textContent = 'Stop all'; }, 4000); return; } sure = 0; b.textContent = 'Stop all';
  if (['working', 'needs'].includes(state.hermes.status)) await act({ type: 'stop', id: 'hermes' }).catch(() => {}); await all('stop', ['working', 'paused', 'needs']); // Hermes first, so it cannot start another job meanwhile
});
globalThis.booth = { stats: () => stage?.stats() }; void start().then(() => { if (saved('hide')) hush(true); });
