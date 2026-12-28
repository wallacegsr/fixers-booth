// The side panel: who is here, what the chosen one is doing, and what you can tell them.
export const STATUS = { idle: 'Idle', working: 'Working', needs: 'Needs you', paused: 'Paused', error: 'Error', done: 'Finished' };
const ORDER = { needs: 0, error: 1, working: 2, paused: 3, done: 4, idle: 5 };

/** Builds an element. Text always goes in as text, so nothing an agent writes can become markup. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null || v === false) continue; if (k.startsWith('on')) node.addEventListener(k.slice(2), v); else if (k === 'class') node.className = v; else if (k in node && !k.includes('-') && k !== 'list') node[k] = v; else node.setAttribute(k, v); }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false)); return node;
}
export const count = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1000 ? (n / 1000).toFixed(n < 10_000 ? 1 : 0) + 'k' : String(n));
const span = (ms) => { const m = Math.floor(ms / 60_000); return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

export function createPanel(root, { act, onChoose, lines }) {
  let state = null; let chosen = 'hermes'; let hidden = false; let view = 'agent'; const drafts = new Map(); const logs = new Map(); const keys = {};
  const $ = (id) => root.querySelector('#' + id); const say = (text) => (hidden ? 'Hidden' : text);
  const list = $('list'); const detail = $('detail'); const fresh = $('fresh'); const log = $('log'); const input = $('say'); const note = $('note');
  /** Rebuilds a section only when what it shows has changed, so typing and focus survive updates. */
  const section = (id, data, build) => { const key = JSON.stringify([data, hidden]); if (keys[id] === key) return; keys[id] = key; $(id).replaceChildren(...[build()].flat().filter(Boolean)); };
  const agent = () => (chosen === 'hermes' ? { id: 'hermes', code: 'HERMES', title: 'Takes requests and hands out jobs', repo: '', branch: '', helpers: 0, queued: 0, cached: 0, started: 0, seen: false, ...state.hermes } : state.jobs.find((j) => j.id === chosen));
  const link = () => state.links[chosen === 'hermes' ? 'hermes' : 'opencode'];

  let pinned = true; log.addEventListener('scroll', () => { pinned = log.scrollTop + log.clientHeight > log.scrollHeight - 30; }); // stay at the newest line unless scrolled up
  new ResizeObserver(() => { if (pinned) log.scrollTop = log.scrollHeight; }).observe(log);
  let busy = false;
  async function run(action, after) { if (busy) return; busy = true; root.dataset.busy = ''; note.hidden = true; try { await act(action); after?.(); } catch (e) { note.textContent = e.message; note.hidden = false; } finally { busy = false; delete root.dataset.busy; } }
  const button = (text, kind, action, off) => el('button', { type: 'button', class: 'act ' + kind, disabled: !!off, onclick: () => (typeof action === 'function' ? action() : run(action)) }, text);

  function choose(id, focus) { drafts.set(chosen, input.value); chosen = id; view = 'agent'; input.value = drafts.get(id) ?? ''; for (const k of ['ask', 'log']) delete keys[k]; note.hidden = true; onChoose(id); void load(id); render(); if (focus) detail.scrollIntoView({ block: 'nearest' }); }
  async function load(id) { try { logs.set(id, await lines(id)); } catch { /* new lines still arrive on their own */ } if (id === chosen) showLog(true); }
  function addLine(id, line) { const l = logs.get(id); if (!l) return; l.push(line); if (l.length > 120) l.shift(); if (id === chosen) showLog(false); }
  function showLog(jump) {
    const all = logs.get(chosen) ?? []; const stick = jump || pinned;
    log.replaceChildren(...(all.length ? all.map((l) => el('li', { class: l.kind }, say(l.text))) : [el('li', { class: 'empty' }, chosen === 'hermes' ? 'Nothing yet. Ask Hermes for something below.' : 'Nothing yet.')])); if (stick) log.scrollTop = log.scrollHeight; pinned = stick;
  }

  function askBox(a) {
    const q = a.ask; if (!q) return []; const why = () => input.value.trim(); const head = [el('h3', {}, say(q.title)), ...q.detail.map((d) => el('pre', {}, say(d)))];
    if (q.kind === 'elsewhere') return [...head, el('div', { class: 'row' }, button('Skip the question', 'stop', { type: 'deny', id: a.id, ask: q.id }))];
    if (q.kind === 'permission') return [...head, el('div', { class: 'row' }, button('Approve once', 'main', { type: 'approve', id: a.id, ask: q.id }, hidden), button('Deny', 'stop', () => run({ type: 'deny', id: a.id, ask: q.id, why: a.id === 'hermes' ? '' : why() }, () => { input.value = ''; }))),
      el('p', { class: 'hint' }, hidden ? 'Show details to approve this.' : a.id === 'hermes' ? '' : 'Deny stops the job. To let it carry on another way, write why below, then press Deny.')];
    const form = el('form', { class: 'question', onsubmit: (e) => {
      e.preventDefault(); const answer = {};
      for (const f of q.fields) { const own = form.querySelector(`[data-free="${CSS.escape(f.key)}"]`)?.value.trim(); const got = [...form.querySelectorAll(`[data-key="${CSS.escape(f.key)}"]`)]; if (f.type === 'many') answer[f.key] = got.filter((x) => x.checked).map((x) => x.value); else if (f.type === 'yesno') answer[f.key] = got.find((x) => x.checked)?.value === 'yes'; else { const v = own || (f.type === 'one' ? got.find((x) => x.checked)?.value : got[0]?.value.trim()); if (v) answer[f.key] = f.type === 'number' ? Number(v) : v; else if (f.required) { note.textContent = `Please answer: ${f.label}`; note.hidden = false; return; } } }
      void run({ type: 'reply', id: a.id, ask: q.id, answer });
    } }, ...q.fields.map((f) => el('fieldset', {}, el('legend', { class: (f.hint || f.label) === q.title ? 'same' : '' }, say(f.hint || f.label)),
      ...(f.type === 'yesno' ? [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] : f.options).map((o) => el('label', { class: 'pick' }, el('input', { type: f.type === 'many' ? 'checkbox' : 'radio', name: f.key, value: o.value, 'data-key': f.key }), el('span', {}, say(o.label), o.hint && el('small', {}, say(o.hint))))),
      (f.type === 'text' || f.type === 'number' || f.free) && el('input', { type: f.type === 'number' ? 'number' : 'text', maxLength: 4000, 'aria-label': f.free ? 'Your own answer' : f.label, placeholder: f.free ? 'Or write your own answer' : '', [f.free ? 'data-free' : 'data-key']: f.key }))), el('div', { class: 'row' }, el('button', { class: 'act main', disabled: hidden }, 'Send answer'), button('Skip the question', 'stop', { type: 'deny', id: a.id, ask: q.id })));
    return [...head, form];
  }

  function render() {
    if (!state) return; if (chosen !== 'hermes' && !state.jobs.some((j) => j.id === chosen)) { choose('hermes'); return; }
    const jobs = [...state.jobs].sort((a, z) => ORDER[a.status] - ORDER[z.status] || z.started - a.started); const rows = [{ id: 'hermes', code: 'HERMES', status: state.hermes.status, sub: state.links.hermes === 'off' ? 'Not set up' : state.links.hermes === 'down' ? 'Not connected' : state.hermes.now || 'Ready for a request' }, ...jobs.map((j) => ({ id: j.id, code: j.code, status: j.status, sub: j.title }))];
    section('list', [rows, chosen, view], () => rows.map((r) => el('button', { type: 'button', class: 'who', 'data-status': r.status, 'aria-pressed': String(view === 'agent' && r.id === chosen), onclick: () => choose(r.id, true) }, el('b', {}, r.code), el('span', {}, say(r.sub)), el('i', {}, STATUS[r.status]))));
    fresh.hidden = view !== 'new'; detail.hidden = view === 'new'; $('new').setAttribute('aria-pressed', String(view === 'new')); if (view === 'new') return renderNew();
    const a = agent(); const up = link() === 'up'; const live = ['working', 'needs', 'paused'].includes(a.status);
    section('head', [a.code, a.status, a.title, a.now, !!a.ask], () => [
      el('div', { class: 'title' }, el('h2', {}, a.code), el('span', { class: 'chip', 'data-status': a.status }, STATUS[a.status])), el('p', { class: 'about' }, chosen === 'hermes' ? a.title : say(a.title)), a.now && !a.ask && el('p', { class: 'now' }, say(a.now))]);
    section('facts', [a.id, live, a.repo, a.branch, a.tokens, a.cached, a.helpers, a.queued, Math.floor((Date.now() - a.started) / 60_000)], () => [
      el('dl', {}, ...[a.repo && ['Project', say(a.repo)], a.branch && ['Branch', say(a.branch)], a.started && live && ['Running for', span(Date.now() - a.started)], ['Tokens', count(a.tokens) + (a.cached ? `, plus ${count(a.cached)} reused` : '')], a.helpers && ['Helpers', String(a.helpers)], a.queued && ['Messages waiting', String(a.queued)]].filter(Boolean).flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]))]);
    section('ask', [a.id, a.ask], () => askBox(a)); $('ask').hidden = !a.ask;
    section('acts', [a.id, a.status, up, state.canPause], () => [
      a.id !== 'hermes' && a.status === 'working' && state.canPause && button('Pause', '', { type: 'pause', id: a.id }, !up), a.status === 'paused' && button('Resume', 'main', { type: 'resume', id: a.id }, !up),
      (live && a.id !== 'hermes' || a.id === 'hermes' && (a.status === 'working' || a.status === 'needs')) && button('Stop', 'stop', { type: 'stop', id: a.id }, !up), (a.status === 'done' || a.status === 'error') && button('Mark as seen', '', { type: 'seen', id: a.id }, !up)]);
    const when = $('when'); when.hidden = !live; $('say-label').textContent = chosen === 'hermes' ? (live ? 'Add instructions' : 'Ask Hermes') : live ? 'Add instructions' : 'Give it more to do'; $('send').disabled = !up;
  }
  function renderNew() {
    const via = fresh.querySelector('[name=via]:checked')?.value; const both = state.links.hermes !== 'off' && state.links.opencode !== 'off'; $('via').hidden = !both; const direct = both ? via === 'opencode' : state.links.opencode !== 'off'; $('repo-row').hidden = !direct; $('via-hint').textContent = direct ? 'Goes straight to OpenCode in the project you pick.' : 'Hermes plans the work and starts OpenCode jobs when it needs them.';
    section('repo', state.repos, () => [el('option', { value: '' }, state.repos.length ? 'Pick a project' : 'No projects found'), ...state.repos.map((r) => el('option', { value: r }, say(r)))]); $('begin').disabled = state.links[direct ? 'opencode' : 'hermes'] !== 'up'; return direct;
  }

  $('new').addEventListener('click', () => { view = view === 'new' ? 'agent' : 'new'; note.hidden = true; render(); if (view === 'new') $('job').focus(); }); fresh.addEventListener('change', () => { if (state) renderNew(); });
  fresh.addEventListener('submit', (e) => { e.preventDefault(); const text = $('job').value.trim(); const direct = renderNew(); const repo = $('repo').value; if (!text || (direct && !repo)) { note.textContent = text ? 'Pick a project first.' : 'Write what you want done.'; note.hidden = false; return; } void run(direct ? { type: 'start', repo, text } : { type: 'say', id: 'hermes', text, when: 'next' }, () => { $('job').value = ''; view = 'agent'; if (!direct) choose('hermes'); else render(); }); });
  $('talk').addEventListener('submit', (e) => { e.preventDefault(); const text = input.value.trim(); if (!text) return; const id = chosen; void run({ type: 'say', id, text, when: $('when').hidden ? 'now' : $('talk').querySelector('[name=when]:checked').value }, () => { drafts.delete(id); if (chosen === id) input.value = ''; }); });
  for (const box of [input, $('job')]) box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); box.form.requestSubmit(); } });
  setInterval(render, 30_000); // keeps "running for" moving
  return { update(next) { const first = !state; state = next; if (first) { const need = next.jobs.find((j) => j.status === 'needs'); choose(need?.id ?? 'hermes'); } else render(); }, choose, addLine, reload: () => { logs.clear(); void load(chosen); }, hide(on) { hidden = on; showLog(false); render(); }, run };
}
