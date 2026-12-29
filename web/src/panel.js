// The side panel: who is here, what the chosen one is doing, and what you can tell them.
import { createChanges } from './changes.js';
import { LIVE, STATUS, byTouch, copyButton, diff, el, sendOnEnter, readable } from './dom.js';
import { createLog, join } from './log.js';
import { PLACES, modelName } from './places.js';
import { createReview, message } from './review.js';
import { ORDER } from './seats.js';

export const count = (n) =>
  n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1000 ? (n / 1000).toFixed(n < 10_000 ? 1 : 0) + 'k' : String(n);
const span = (ms) => {
  const m = Math.floor(ms / 60_000);
  return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

export function createPanel(
  root,
  {
    act,
    onChoose,
    onPlace,
    here,
    lines,
    prompt,
    moveCard,
    sure,
    onHistory,
    fold,
    onFold,
    output,
    changes: listOf,
    patch,
  },
) {
  let state = null;
  let chosen = 'hermes';
  let hidden = false;
  let view = 'agent';
  let card = null;
  let plan = null;
  let whole = '';
  const drafts = new Map();
  const logs = new Map();
  const reading = new Map();
  const keys = {};
  const $ = (id) => root.querySelector('#' + id);
  const say = (text) => (hidden ? 'Hidden' : text);
  const list = $('list');
  const detail = $('detail');
  const fresh = $('fresh');
  const input = $('say');
  const note = $('note');
  /** Rebuilds a section only when what it shows has changed, so typing survives updates. */
  function section(id, data, build) {
    const key = JSON.stringify([data, hidden]);
    if (keys[id] === key) return;
    keys[id] = key;
    const box = $(id);
    const had = box.contains(document.activeElement) && document.activeElement !== box ? document.activeElement : null;
    box.replaceChildren(...[build()].flat().filter(Boolean));
    if (!had) return;
    // Whoever uses the keyboard stays where they were: on the same agent or button, or on the one that took its place (Pause becomes Resume).
    const all = [...box.querySelectorAll('button, a, input')];
    const same = all.find((n) =>
      had.dataset.id
        ? n.dataset.id === had.dataset.id
        : n.textContent === had.textContent && n.name === had.name && n.value === had.value,
    );
    (same ?? (id === 'acts' ? all.find((n) => !n.matches('.stop')) : null))?.focus({ preventScroll: true });
  }
  const agent = () =>
    chosen === 'hermes'
      ? {
          id: 'hermes',
          code: 'HERMES',
          title: 'Takes requests and hands out jobs',
          repo: '',
          branch: '',
          helpers: 0,
          queued: 0,
          cached: 0,
          started: 0,
          seen: false,
          ...state.hermes,
        }
      : state.jobs.find((j) => j.id === chosen);
  const link = () => state.links[chosen === 'hermes' ? 'hermes' : 'opencode'];

  const log = createLog($('log'), $('logbar'), {
    say,
    start: fold,
    output: (ref) => output(chosen, ref),
    onBoard: (text) =>
      run({ type: 'card-add', text, repo: '', to: 'todo' }, () => tell('Added to the board, under To do.'), true),
    onType(text) {
      input.focus({ preventScroll: true });
      if (text && !document.execCommand('insertText', false, text))
        input.setRangeText(text, input.selectionStart, input.selectionEnd, 'end');
    },
  });
  log.onFold = onFold;
  readable($('changes'));
  const review = createReview({ onChange: () => changes.said() });
  const how = () => ($('when').hidden ? 'now' : $('talk').querySelector('[name=when]:checked').value);
  const changes = createChanges($('changes'), {
    say,
    list: listOf,
    patch,
    review,
    send(id) {
      const all = [...review.of(id)];
      const text = message(all);
      if (text.length > input.maxLength)
        return warn('These comments are too long to send at once. Shorten or remove some.');
      return run({ type: 'say', id, text, when: how() }, () => {
        review.clear(id, all); // you may have added another one in the meantime
        changes.again();
        tell(`Sent to ${state.jobs.find((j) => j.id === id)?.code ?? 'the agent'}.`);
      });
    },
  });
  let told = 0;
  function tell(text) {
    note.textContent = text;
    note.className = 'good';
    note.hidden = false;
    clearTimeout(told);
    told = setTimeout(() => {
      if (note.className) note.hidden = true;
    }, 2500);
  }
  const warn = (text) => {
    note.textContent = text;
    note.className = '';
    note.hidden = false;
  };
  let busy = false;
  /** Does one thing at a time, except for moves on the board ("beside"), which can take a while. */
  async function run(action, after, beside) {
    if (busy && !beside) return false;
    if (!beside) {
      busy = true;
      root.dataset.busy = '';
    }
    note.hidden = true;
    try {
      await act(action);
      after?.();
      return true;
    } catch (e) {
      warn(e.message);
      return false;
    } finally {
      if (!beside) {
        busy = false;
        delete root.dataset.busy;
      }
    }
  }
  const button = (text, kind, action, off) =>
    el(
      'button',
      {
        type: 'button',
        class: 'act ' + kind,
        disabled: !!off,
        onclick: () => (typeof action === 'function' ? action() : run(action)),
      },
      text,
    );

  function choose(id, focus) {
    drafts.set(chosen, input.value);
    chosen = id;
    view = 'agent';
    card = plan = null;
    back = -1;
    input.value = drafts.get(id) ?? '';
    delete keys.ask;
    note.hidden = true;
    onChoose(id);
    void load(id);
    showLog();
    render();
    if (focus) detail.scrollIntoView({ block: 'nearest' });
  }
  /** Reads what an agent did so far. What it does meanwhile arrives by itself, and is added if the answer does not have it yet. */
  async function load(id) {
    const late = [];
    reading.set(id, late);
    let got = null;
    try {
      got = await lines(id);
    } catch {
      /* new lines still arrive on their own */
    }
    if (reading.get(id) !== late) return;
    reading.delete(id); // asked again, or replaced by something newer
    const before = JSON.stringify(logs.get(id));
    if (got) logs.set(id, join(got, late));
    if (id === chosen) {
      if (!before || JSON.stringify(logs.get(id)) !== before) showLog();
      render();
    }
  }
  function addLine(id, line) {
    reading.get(id)?.push(line);
    const l = logs.get(id);
    if (!l) return;
    l.push(line);
    if (l.length > 120) l.shift();
    if (id === chosen) log.add(line);
  }
  function setLines(id, all) {
    reading.delete(id);
    logs.set(id, all);
    if (id === chosen) showLog();
  }
  const showLog = () =>
    log.show(
      logs.get(chosen) ?? [],
      reading.has(chosen)
        ? 'Reading…'
        : chosen === 'hermes'
          ? 'Nothing yet. Ask Hermes for something below.'
          : 'Nothing yet.',
    );

  function askBox(a) {
    const q = a.ask;
    if (!q) return [];
    const why = () => input.value.trim();
    const app = a.id === 'hermes' ? 'Hermes' : 'OpenCode';
    const head = [
      el('h3', {}, say(q.title)),
      ...q.detail.map((d) => el('pre', {}, say(d))),
      ...q.changes.flatMap((c) => [
        el('p', { class: 'file' }, say(c.file)),
        el('pre', { class: 'change' }, hidden ? 'Hidden' : c.patch ? diff(c.patch) : 'No lines change.'),
      ]),
      q.until > 0 &&
        el(
          'p',
          { class: 'hint' },
          `${app} waits for an answer until ${new Date(q.until).toLocaleTimeString([], { timeStyle: 'short' })}.`,
        ),
    ];
    if (q.kind === 'elsewhere')
      return [
        ...head,
        el('div', { class: 'row' }, button('Skip the question', 'stop', { type: 'deny', id: a.id, ask: q.id })),
      ];
    // The next request can turn up in the same spot while you are still clicking, so approving starts to work a moment later.
    const yes =
      q.kind === 'permission' && button('Approve once', 'main', { type: 'approve', id: a.id, ask: q.id }, true);
    if (yes && !hidden && !q.locked)
      setTimeout(() => {
        yes.disabled = false;
      }, 700);
    if (yes)
      return [
        ...head,
        q.locked && !hidden && el('p', { class: 'locked' }, q.locked),
        el(
          'div',
          { class: 'row' },
          yes,
          button('Deny', 'stop', () =>
            run({ type: 'deny', id: a.id, ask: q.id, why: a.id === 'hermes' ? '' : why() }, () => {
              input.value = '';
            }),
          ),
        ),
        el(
          'p',
          { class: 'hint' },
          hidden
            ? 'Show details to approve this.'
            : a.id === 'hermes'
              ? ''
              : 'Deny stops the job. To let it carry on another way, write why below, then press Deny.',
        ),
      ];
    const form = el(
      'form',
      {
        class: 'question',
        onsubmit: (e) => {
          e.preventDefault();
          const answer = {};
          for (const f of q.fields) {
            const own = form.querySelector(`[data-free="${CSS.escape(f.key)}"]`)?.value.trim();
            const got = [...form.querySelectorAll(`[data-key="${CSS.escape(f.key)}"]`)];
            if (f.type === 'many') answer[f.key] = got.filter((x) => x.checked).map((x) => x.value);
            else if (f.type === 'yesno') answer[f.key] = got.find((x) => x.checked)?.value === 'yes';
            else {
              const v = own || (f.type === 'one' ? got.find((x) => x.checked)?.value : got[0]?.value.trim());
              if (v) answer[f.key] = f.type === 'number' ? Number(v) : v;
              else if (f.required) {
                warn(`Please answer: ${f.label}`);
                return;
              }
            }
          }
          void run({ type: 'reply', id: a.id, ask: q.id, answer });
        },
      },
      ...q.fields.map((f) =>
        el(
          'fieldset',
          {},
          el('legend', { class: (f.hint || f.label) === q.title ? 'same' : '' }, say(f.hint || f.label)),
          ...(f.type === 'yesno'
            ? [
                { value: 'yes', label: 'Yes' },
                { value: 'no', label: 'No' },
              ]
            : f.options
          ).map((o) =>
            el(
              'label',
              { class: 'pick' },
              el('input', {
                type: f.type === 'many' ? 'checkbox' : 'radio',
                name: f.key,
                value: o.value,
                'data-key': f.key,
              }),
              el('span', {}, say(o.label), o.hint && el('small', {}, say(o.hint))),
            ),
          ),
          (f.type === 'text' || f.type === 'number' || f.free) &&
            el('input', {
              type: f.type === 'number' ? 'number' : 'text',
              maxLength: 4000,
              'aria-label': f.free ? 'Your own answer' : f.label,
              placeholder: f.free ? 'Or write your own answer' : '',
              [f.free ? 'data-free' : 'data-key']: f.key,
            }),
        ),
      ),
      el(
        'div',
        { class: 'row' },
        el('button', { class: 'act main', disabled: hidden }, 'Send answer'),
        button('Skip the question', 'stop', { type: 'deny', id: a.id, ask: q.id }),
      ),
    );
    return [...head, form];
  }

  function render() {
    if (!state) return;
    if (chosen !== 'hermes' && !state.jobs.some((j) => j.id === chosen)) {
      choose('hermes');
      return;
    }
    const jobs = [...state.jobs].sort((a, z) => ORDER[a.status] - ORDER[z.status] || z.started - a.started);
    const rows = [
      {
        id: 'hermes',
        code: 'HERMES',
        status: state.hermes.status,
        sub:
          state.links.hermes === 'off'
            ? 'Not set up'
            : state.links.hermes === 'down'
              ? 'Not connected'
              : state.hermes.now || 'Ready for a request',
      },
      ...jobs.map((j) => ({ id: j.id, code: j.code, status: j.status, sub: j.title, place: j.place })),
    ];
    section('list', [rows, chosen, view], () =>
      rows.map((r) =>
        el(
          'button',
          {
            type: 'button',
            class: 'who',
            'data-id': r.id,
            'data-status': r.status,
            'aria-pressed': String(view === 'agent' && r.id === chosen),
            onclick: () => choose(r.id, true),
          },
          el('b', {}, r.code),
          r.place
            ? el(
                'small',
                {
                  role: 'img',
                  lang: 'ja',
                  title: `${PLACES[r.place].name}: ${PLACES[r.place].what}`,
                  'aria-label': PLACES[r.place].name,
                },
                PLACES[r.place].sign,
              )
            : el('small', {}),
          el('span', {}, say(r.sub)),
          el('i', {}, STATUS[r.status]),
        ),
      ),
    );
    fresh.hidden = view !== 'new';
    detail.hidden = view === 'new';
    const way = view === 'new' ? 'Back' : 'New job';
    if ($('new').textContent !== way) $('new').textContent = way;
    if (view === 'new') return renderNew();
    const a = agent();
    const up = link() === 'up';
    const live = ['working', 'needs', 'paused'].includes(a.status);
    section('head', [a.code, a.status, a.title, a.now, !!a.ask], () => [
      el(
        'div',
        { class: 'title' },
        el('h2', {}, a.code),
        el('span', { class: 'chip', 'data-status': a.status }, STATUS[a.status]),
      ),
      el('p', { class: 'about' }, chosen === 'hermes' ? a.title : say(a.title)),
      a.now && !a.ask && el('p', { class: 'now' }, say(a.now)),
    ]);
    section(
      'facts',
      [
        a.id,
        live,
        a.repo,
        a.branch,
        a.tokens,
        a.cached,
        a.helpers,
        a.queued,
        a.place,
        a.model,
        Math.floor((Date.now() - a.started) / 60_000),
      ],
      () => [
        el(
          'dl',
          {},
          ...[
            a.repo && ['Project', say(a.repo)],
            a.branch && ['Branch', say(a.branch)],
            a.place && [
              'Place',
              el(
                'button',
                {
                  type: 'button',
                  title: `${PLACES[a.place].what}: ${PLACES[a.place].hint} Click to go there.`,
                  onclick: () => onPlace(a.place, a.id),
                },
                PLACES[a.place].name,
              ),
            ],
            a.model && ['Model', el('span', { title: a.model }, a.model)],
            a.started && live && ['Running for', span(Date.now() - a.started)],
            ['Tokens', count(a.tokens) + (a.cached ? ` + ${count(a.cached)} reused` : '')],
            a.helpers && ['Helpers', String(a.helpers)],
            a.queued && ['Messages waiting', String(a.queued)],
          ]
            .filter(Boolean)
            .flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]),
        ),
      ],
    );
    section('ask', [a.id, a.ask], () => askBox(a));
    $('ask').hidden = !a.ask;
    const app = a.id === 'hermes' ? 'Hermes' : 'OpenCode';
    const page =
      a.id === 'hermes' ? state.pages.hermes : state.pages.opencode && state.pages.opencode + encodeURIComponent(a.id);
    changes.show(a.id === 'hermes' ? '' : a.id, `${a.edited}/${a.status}`);
    const made = a.place === 'street' && !live && !!answer(a.id);
    section('acts', [a.id, a.status, up, state.canPause, page, made], () => [
      made && button('Build this', 'main', () => build(a), !up || hidden),
      a.id !== 'hermes' &&
        a.status === 'working' &&
        state.canPause &&
        button('Pause', '', { type: 'pause', id: a.id }, !up),
      a.status === 'paused' && button('Resume', 'main', { type: 'resume', id: a.id }, !up),
      ((live && a.id !== 'hermes') || (a.id === 'hermes' && (a.status === 'working' || a.status === 'needs'))) &&
        button('Stop', 'stop', { type: 'stop', id: a.id }, !up),
      (a.status === 'done' || a.status === 'error') && button('Mark as seen', '', { type: 'seen', id: a.id }, !up),
      a.id === 'hermes' &&
        !live &&
        button(
          'New conversation',
          '',
          async () => {
            if (
              await sure(
                'Start a new conversation?',
                'Hermes will not see what was said in this one. Finished work and OpenCode jobs stay as they are.',
                'Start new',
              )
            )
              void run({ type: 'new', id: 'hermes' }, () => input.focus());
          },
          !up,
        ),
      a.id === 'hermes' && button('History', '', onHistory, !up),
      page &&
        el(
          'a',
          {
            class: 'act away-link',
            href: page,
            target: '_blank',
            rel: 'noopener noreferrer',
            title: `Opens this in ${app}'s own page. You sign in there separately.`,
          },
          `Open in ${app}`,
        ),
    ]);
    const when = $('when');
    when.hidden = !live;
    $('say-label').textContent =
      chosen === 'hermes'
        ? live
          ? 'Add instructions'
          : 'Ask Hermes'
        : live
          ? 'Add instructions'
          : 'Give it more to do';
    $('send').disabled = !up;
  }
  // ---- a new job, or the prompt of a card on the board
  const where = () => fresh.querySelector('[name=place]:checked').value;
  const aim = (place) => {
    fresh.querySelector(`[name=place][value=${place}]`).checked = true;
  };
  const slot = () => (plan ? 'plan ' + plan.id : 'new');
  /** The last thing an agent said: for a job that was thinking, its plan. */
  const answer = (id) => (logs.get(id) ?? []).findLast((l) => l.kind === 'agent')?.text ?? '';
  const via = () => fresh.querySelector('[name=via]:checked').value;
  function renderNew() {
    for (const k of ['hermes', 'opencode'])
      fresh.querySelector(`[value=${k}]`).closest('label').hidden = state.links[k] === 'off';
    if (state.links[via()] === 'off')
      fresh.querySelector(`[value=${via() === 'hermes' ? 'opencode' : 'hermes'}]`).checked = true;
    if (card) {
      const now = state.cards.find((c) => c.id === card.id);
      if (now) card = now;
      else {
        warn('That card is no longer there.');
        view = 'agent';
        card = null;
        return render();
      }
    }
    const to = via();
    const live = card && LIVE.has(card.status);
    const same = card && card.lane === to;
    const job = $('job');
    job.readOnly = !!live;
    $('fresh-title').textContent = card ? 'Card' : plan ? 'Build this plan' : 'New job';
    $('via').querySelector('legend').textContent = card ? 'Who should have it?' : 'Who should take it?';
    $('repo-row').hidden = to === 'hermes' && !card;
    $('repo-row').querySelector('label').textContent = to === 'opencode' ? 'Project' : 'Project (optional)';
    $('via-hint').textContent = live
      ? same
        ? 'It is working on this now.'
        : 'The work so far is stopped first.'
      : {
          opencode: '',
          hermes: 'Hermes plans the work and starts OpenCode jobs when it needs them.',
          todo: 'Waits on the board. Nothing is sent to an agent.',
        }[to];
    $('where').hidden = to !== 'opencode';
    for (const box of $('where').querySelectorAll('input')) box.disabled = !!live;
    const p = PLACES[where()];
    $('where-hint').textContent = `At ${p.name}. ${p.hint} Uses ${modelName(state.places[where()])}.`;
    section('repo', [state.repos, card?.id], () => {
      const was = card ? card.repo : $('repo').value;
      return [
        el('option', { value: '' }, state.repos.length ? 'Pick a project' : 'No projects found'),
        ...state.repos.map((r) => el('option', { value: r, selected: r === was }, say(r))),
      ];
    });
    const begin = $('begin');
    begin.textContent =
      to === 'todo'
        ? !card
          ? 'Put on the board'
          : same
            ? 'Save'
            : live
              ? 'Stop and take back'
              : 'Move to To do'
        : live
          ? 'Stop and hand over'
          : card && card.by === to
            ? 'Run again'
            : 'Start';
    begin.disabled =
      (to !== 'todo' && state.links[to] !== 'up') || !!(live && same) || !!(card && (hidden || card.busy));
    section(
      'card-acts',
      card && [card.id, card.lane, card.status, card.ref, state.jobs.some((j) => j.id === card.ref)],
      () =>
        card
          ? [
              card.ref &&
                (card.by === 'hermes' || state.jobs.some((j) => j.id === card.ref)) &&
                button('Show activity', '', () => choose(card.by === 'hermes' ? 'hermes' : card.ref, true)),
              !hidden && copyButton('Copy prompt', () => job.value),
              card.lane !== 'done' &&
                button('Move to Done', '', () => moveCard(card, 'done').then((ok) => ok && close())),
              !live &&
                button('Delete', 'stop', async () => {
                  if (await sure('Delete this card?', 'The work itself is not touched.', 'Delete'))
                    void run({ type: 'card-remove', card: card.id }, close);
                }),
            ]
          : [],
    );
    $('card-acts').querySelector('.mini')?.classList.replace('mini', 'act');
  }
  /** A new OpenCode job in this project. */
  function startIn(repo) {
    card = plan = null;
    view = 'new';
    aim('room');
    note.hidden = true;
    $('job').value = drafts.get('new') ?? '';
    fresh.querySelector('[value=opencode]').checked = true;
    render();
    $('repo').value = repo;
    renderNew();
    $('job').focus();
    fresh.scrollIntoView({ block: 'nearest' });
  }
  /** Hands a plan to someone who builds: a new job with only the plan in it, not the conversation behind it. You see it first and can still change it. */
  function build(a) {
    const text = answer(a.id);
    card = null;
    plan = a;
    view = 'new';
    note.hidden = true;
    $('job').value = drafts.get(slot()) ?? `Build: ${a.title}\n\nCarry out this plan:\n\n${text}`;
    fresh.querySelector('[value=opencode]').checked = true;
    aim('room');
    render();
    $('repo').value = state.repos.includes(a.repo) ? a.repo : '';
    renderNew();
    fresh.scrollTop = 0;
    fresh.scrollIntoView({ block: 'nearest' });
    if (text.length >= 16_000 && text.endsWith('…'))
      warn('This plan is too long to take over whole. Its end is missing here.');
  }
  function close() {
    card = plan = null;
    whole = '';
    view = 'agent';
    $('job').value = '';
    render();
  }
  /** Opens a card. "to" is set when it was dropped on OpenCode and still needs a project. */
  async function edit(c, to) {
    card = c;
    plan = null;
    view = 'new';
    note.hidden = true;
    aim(c.place || 'room');
    fresh.querySelector(`[value=${to ?? (c.lane === 'done' ? c.by || 'todo' : c.lane)}]`).checked = true;
    const box = $('job');
    box.value = say(c.title);
    whole = '';
    render();
    fresh.scrollIntoView({ block: 'nearest' });
    try {
      const text = await prompt(c.id);
      if (card?.id === c.id) {
        whole = text;
        box.value = hidden ? 'Hidden' : text;
      }
    } catch (e) {
      warn(e.message);
    }
    if (to) {
      warn('Pick a project first, then press Start.');
      $('repo').focus();
    }
  }
  $('new').addEventListener('click', () => {
    note.hidden = true;
    if (view === 'new') return close();
    view = 'new';
    aim(here());
    $('job').value = drafts.get('new') ?? '';
    render();
    $('job').focus();
    return undefined;
  });
  $('job').addEventListener('input', () => {
    if (!card) drafts.set(slot(), $('job').value);
  }); // a prompt you were writing is still there when you come back
  fresh.addEventListener('change', () => {
    if (state) renderNew();
  });
  fresh.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('job').value.trim();
    const to = via();
    const repo = $('repo').value;
    const place = to === 'opencode' ? where() : '';
    if ($('begin').disabled) return;
    if (!text || (to === 'opencode' && !repo))
      return warn(text ? 'Pick a project first.' : 'Write what you want done.');
    if (!card)
      return void run(
        to === 'hermes'
          ? { type: 'say', id: 'hermes', text, when: 'next' }
          : { type: 'card-add', text, repo, to, place },
        () => {
          drafts.delete(slot());
          const from = plan && state.jobs.find((j) => j.id === plan.id);
          close();
          if (to === 'hermes') choose('hermes');
          else if (place) tell(`Started in ${PLACES[place].name}.`);
          if (place && from?.status === 'done') void act({ type: 'seen', id: from.id }).catch(() => {});
        },
      );
    const c = card;
    const changed = !LIVE.has(c.status) && (text !== whole.trim() || repo !== c.repo || (place && place !== c.place));
    if (changed && !(await run({ type: 'card-edit', card: c.id, text, repo, place }))) return;
    if (to === 'todo' && c.lane === 'todo') return close();
    if (await moveCard(c, to, '', { repo, place, again: to === c.lane })) {
      close();
      if (to === 'hermes') choose('hermes');
    }
  });

  $('talk').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    const id = chosen;
    void run({ type: 'say', id, text, when: how() }, () => {
      drafts.delete(id);
      back = -1;
      if (chosen === id) input.value = '';
    });
  });
  for (const box of [input, $('job')]) sendOnEnter(box);
  if (!byTouch()) for (const box of [input, $('job')]) box.placeholder = 'Enter sends, Ctrl+Enter starts a new line';
  /** The up and down arrows bring back what you asked before, as in a terminal. */
  let back = -1;
  input.addEventListener('input', () => {
    back = -1;
  });
  input.addEventListener('keydown', (e) => {
    if (
      hidden ||
      (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') ||
      (back < 0 && (input.value || e.key === 'ArrowDown'))
    )
      return;
    const old = log.asked();
    const next = Math.min(old.length - 1, back + (e.key === 'ArrowUp' ? 1 : -1));
    if (!old.length) return;
    e.preventDefault();
    back = next;
    input.value = back < 0 ? '' : old[old.length - 1 - back];
    input.setSelectionRange(input.value.length, input.value.length);
  });
  setInterval(render, 30_000); // keeps "running for" moving
  return {
    update(next) {
      const first = !state;
      state = next;
      if (first) {
        const need = next.jobs.find((j) => j.status === 'needs');
        choose(need?.id ?? 'hermes');
      } else render();
    },
    choose,
    edit,
    startIn,
    focus: () => input.focus({ preventScroll: true }),
    addLine,
    setLines,
    reload: () => {
      logs.clear();
      void load(chosen);
    },
    hide(on) {
      hidden = on;
      log.hide(on);
      changes.hide(on);
      $('job').value = card ? (on ? 'Hidden' : whole) : $('job').value;
      render();
    },
    run,
    tell,
    warn,
  };
}
