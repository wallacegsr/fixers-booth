// The side panel: who is here, what the chosen one is doing, and what you can tell them.
import { createFiles } from './attach.js';
import { createChanges, named } from './changes.js';
import { EVERY, LIVE, STATUS, byTouch, copyButton, diff, el, put, sendOnEnter, readable, soon } from './dom.js';
import { LONG, createLog, join } from './log.js';
import { PLACES, alsoThere, building, createSwap, kindOf, modelName, titleOf } from './places.js';
import { createOffer } from './proposals.js';
import { createReview, message } from './review.js';
import { ORDER } from './seats.js';
import { createSuggest } from './suggest.js';

export const count = (n) =>
  n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1000 ? (n / 1000).toFixed(n < 10_000 ? 1 : 0) + 'k' : String(n);
const span = (ms) => {
  const m = Math.floor(ms / 60_000);
  return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

const bare = (title) => title.replace(/^(?:(?:Build|Fix|Review|Go on with): +)+(?=\S)/, ''); // or every round would add a word
/** Where the last answer of a job can go next: from a plan to a build, from there to a review, and back. */
const HAND_ON = {
  street: {
    to: 'room',
    button: 'Build this',
    title: 'Build this plan',
    start: (t) => `Build: ${t}\n\nCarry out this plan:`,
  },
  room: {
    to: 'alley',
    button: 'Review this',
    title: 'Review this build',
    start: (t, files) =>
      `Review: ${bare(t)}\n\nReview the work below. Check the code itself, not only what is said about it. Compare it with what was asked for, and look for missing parts, bugs, security problems and missing tests. List what you find, the most serious first, with the file and line. If it is fine, say so.\n\nFiles it changed, which may already be committed:\n${named(files)}\n\nWhat the builder said:`,
  },
  alley: {
    to: 'room',
    button: 'Back to Build',
    title: 'Back to Build',
    start: (t) => `Fix: ${bare(t)}\n\nFix what this review found:`,
  },
};
/** For a job that OpenCode can't go on with: a new one in the same place, which gets the conversation. */
const TAKE_OVER = {
  button: 'Go on in a new job',
  title: 'Go on in a new job',
  start: (t) =>
    `Go on with: ${bare(t)}\n\nThe job before this one was cut off by a fault in OpenCode, not by its work. Look at what is already there, and finish what was asked for.`,
};
const handOn = (a) => (a.snag === 'place' ? { ...TAKE_OVER, to: a.place || 'room' } : HAND_ON[a.place]);
/** Why a job can't go on as it is, and what its button does about it. */
const SNAGS = {
  pictures: (a) =>
    `It was given pictures, but the server of ${a.uses.id} can't read them. OpenCode thinks it can. The button corrects that in OpenCode's settings, for all jobs with this model, and lets this one go on.`,
  place: () =>
    'OpenCode lost its place in the conversation with Claude. That is a fault in OpenCode, and this job would stop on it again. A new job can take over with what you both said.',
};
const OPEN = { street: 'Open the new job', room: 'Open the build', alley: 'Open the review' };
/** What you decide about one agent does not wait for something else that is still on its way. */
const AT_ONCE = new Set(['approve', 'deny', 'pause', 'resume', 'stop', 'stop-command']);
const QUIET = new Set(['done', 'idle']);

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
    onSee,
    onFollow,
    fold,
    onFold,
    output,
    files: filesIn,
    commands,
    saved,
    save,
    last,
    onPick,
    changes: listOf,
    patch,
    models,
  },
) {
  let state = null;
  let chosen = 'hermes';
  let hidden = false;
  let view = 'agent';
  let card = null;
  let plan = null;
  let whole = '';
  let known = true; // whether the whole prompt of the open card is here
  let folded = saved('folded'); // the whole list
  let quiet = saved('quiet'); // whether those who finished or are idle are listed one by one
  let more = saved('more'); // time, tokens and so on
  let timed = false; // whether the new job gets a time
  let coming = ''; // a job that was started or restored, until it is in the list
  const drafts = new Map();
  const logs = new Map();
  const reading = new Map();
  const keys = {};
  const $ = (id) => root.querySelector('#' + id);
  const say = (text) => (hidden ? 'Hidden' : text);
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
      had.id || had.dataset.id
        ? n.id === had.id && n.dataset.id === had.dataset.id
        : n.textContent === had.textContent && n.name === had.name && n.value === had.value,
    );
    const next =
      id === 'does'
        ? all.find((n) => !n.matches('.stop'))
        : id === 'list' && all.find((n) => n.getAttribute('aria-pressed') === 'true');
    (same || next || $('more'))?.focus({ preventScroll: true });
  }
  const agent = () =>
    chosen === 'hermes'
      ? {
          id: 'hermes',
          code: 'HERMES',
          title: '',
          repo: '',
          branch: '',
          helpers: 0,
          cached: 0,
          started: 0,
          model: state.places.hermes ? modelName(state.places.hermes) : '',
          ...state.hermes,
        }
      : state.jobs.find((j) => j.id === chosen);
  const link = () => state.links[chosen === 'hermes' ? 'hermes' : 'opencode'];

  /** What Hermes proposes, for an activity window. "before" runs when a card is opened from there. */
  const offers = (before) =>
    createOffer({
      get: () => state,
      open: (c) => {
        before?.();
        void edit(c);
      },
      async put(jobs) {
        // The last one goes first, because each new card goes on top.
        for (const { text, repo, place, mark } of jobs.toReversed())
          if (!(await run({ type: 'card-add', text, repo, to: 'todo', place, mark }, null, true))) return;
        tell(`${jobs.length > 1 ? `${jobs.length} cards added` : 'Added'} to the board, under To do.`);
      },
    });
  const offer = offers();
  const log = createLog($('log'), $('logbar'), {
    say,
    offer: () => chosen === 'hermes' && offer,
    start: fold,
    onFold,
    output: (ref) => output(chosen, ref),
    app: () => !!state.preview && !!agent()?.repo,
    onSee: (to) => onSee(chosen, agent()?.repo, to),
    onBoard: (text) =>
      run({ type: 'card-add', text, repo: '', to: 'todo' }, () => tell('Added to the board, under To do.'), true),
    onType(text) {
      input.focus({ preventScroll: true });
      if (text && !document.execCommand('insertText', false, text))
        input.setRangeText(text, input.selectionStart, input.selectionEnd, 'end');
    },
  });
  readable($('changes'));
  const review = createReview({ onChange: () => changes.said() });
  const how = () => ($('when').hidden ? 'now' : $('talk').querySelector('[name=when]:checked').value);
  let tab = 'log';
  const tabs = [...$('tabs').children];
  function show(name) {
    tab = name;
    for (const b of tabs) b.setAttribute('aria-pressed', String(b.dataset.tab === name));
    $('logbar').dataset.tab = name;
    $('log').hidden = name !== 'log';
    changes.open(name === 'changes');
  }
  for (const b of tabs) b.addEventListener('click', () => show(b.dataset.tab));
  const swap = createSwap($('swap'), {
    load: models,
    run: (a) => run(a),
    onClose() {
      render();
      $('more')?.focus({ preventScroll: true });
    },
  });
  const changes = createChanges($('changes'), {
    tab(of) {
      tabs[1].hidden = !of;
      put(tabs[1].lastElementChild, of ? of.total : '');
      put($('sums'), of?.sums ?? '');
      if (!of && tab === 'changes') show('log');
    },
    home: () => tabs.find((b) => b.dataset.tab === tab),
    list: listOf,
    patch,
    review,
    onList: () => render(),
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
  const files = createFiles({ box: input, button: $('say-add'), strip: $('say-files'), warn: (t) => warn(t) });
  const jobFiles = createFiles({
    box: $('job'),
    button: $('job-add'),
    strip: $('job-files'),
    warn: (t) => warn(t),
  });
  /** Only OpenCode says which files and commands there are. */
  const suggest = createSuggest({
    box: input,
    button: $('say-add'),
    at: () => (chosen === 'hermes' || hidden ? null : { id: chosen }),
    files: filesIn,
    commands,
    pick: files.pick,
  });
  const jobSuggest = createSuggest({
    box: $('job'),
    button: $('job-add'),
    at: () => (via() === 'hermes' || hidden ? null : { repo: $('repo').value }),
    files: filesIn,
    commands,
    pick: jobFiles.pick,
  });
  let told = 0;
  function tell(text, undo) {
    note.replaceChildren(text, undo ? el('button', { type: 'button', class: 'mini', onclick: undo }, 'Undo') : '');
    note.className = 'good';
    note.hidden = false;
    clearTimeout(told);
    const end = () => {
      if (note.matches(':focus-within')) told = setTimeout(end, 1000);
      else if (note.className) note.hidden = true;
    };
    told = setTimeout(end, undo ? 10_000 : 2500);
  }
  const warn = (text) => {
    note.textContent = text;
    note.className = '';
    note.hidden = false;
  };
  const busy = new Set();
  /** Does one thing at a time, except for moves on the board ("beside"), which can take a while. */
  async function run(action, after, beside) {
    const what = AT_ONCE.has(action.type) ? `${action.type} ${action.id}` : '';
    if (busy.has(what) && !beside) return false;
    if (!beside) {
      busy.add(what);
      root.dataset.busy = '';
    }
    note.hidden = true;
    try {
      const back = await act(action);
      after?.(back);
      return true;
    } catch (e) {
      warn(e.message);
      return false;
    } finally {
      if (!beside) {
        busy.delete(what);
        if (!busy.size) delete root.dataset.busy;
      }
    }
  }
  /** Says in an empty box what it is for, and how to send. */
  function ask(box, what, how = 'Enter sends, Ctrl+Enter starts a new line') {
    if (box.ariaLabel === what) return;
    box.ariaLabel = what;
    box.placeholder = byTouch() ? what : `${what}\n${how}`;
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

  /** What agents left running, in words for before it is stopped. */
  const running = (them) => {
    const all = them.flatMap((a) => a.left ?? []);
    return all.length === 1 ? `"${say(all[0].text)}"` : all.length ? `${all.length} commands` : '';
  };
  /** Takes agents off the list. OpenCode keeps them in its archive, so that can be undone. */
  async function archive(them) {
    const left = running(them);
    if (
      left &&
      them.length === 1 &&
      !(await sure(`Archive ${them[0].code}?`, `It left ${left} running. That is stopped too.`, 'Archive'))
    )
      return;
    const gone = [];
    for (const a of them) {
      if (!(await run({ type: 'archive', id: a.id }))) break;
      gone.push(a);
    }
    if (!gone.length) return;
    if (gone.some((a) => a.id === chosen)) choose('hermes');
    const problem = gone.length < them.length && note.textContent;
    tell(
      `${gone.length > 1 ? `${gone.length} agents are` : `${gone[0].code} is`} archived.${problem ? ` ${problem}` : ''}`,
      async () => {
        $('fold').focus({ preventScroll: true });
        for (const a of gone) if (!(await run({ type: 'unarchive', id: a.id }))) return;
        tell(gone.length > 1 ? 'They are back.' : `${gone[0].code} is back.`);
      },
    );
  }

  /** Opens someone, and goes to where they are. */
  function go(id) {
    choose(id, true);
    onFollow(id);
  }
  /** To the next one of those with this status, so that pressing again goes past all of them. */
  function nextOf(status) {
    const all = ranked().filter((a) => a.status === status);
    if (all.length) go(all[(all.findIndex((a) => a.id === chosen) + 1) % all.length].id);
  }
  /** Goes to a job as soon as it is there, unless you went elsewhere meanwhile. */
  function expect(id) {
    coming = id;
    arrive();
  }
  function arrive() {
    if (coming && state.jobs.some((j) => j.id === coming)) go(coming);
  }
  /** Hermes first, and then whoever needs you. */
  const ranked = () => [
    { id: 'hermes', ...state.hermes },
    ...[...state.jobs].sort((a, z) => ORDER[a.status] - ORDER[z.status] || z.started - a.started),
  ];
  function choose(id, focus) {
    coming = '';
    drafts.set(chosen, input.value);
    if (id !== chosen) show('log');
    chosen = id;
    view = 'agent';
    suggest.close();
    card = plan = null;
    back = -1;
    input.value = drafts.get(id) ?? '';
    files.use(id);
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
    let trouble = '';
    try {
      got = await lines(id);
    } catch (e) {
      trouble = e.message;
    }
    if (reading.get(id) !== late) return;
    reading.delete(id); // asked again, or replaced by something newer
    const before = JSON.stringify(logs.get(id));
    logs.set(id, got ? join(got, late) : (logs.get(id) ?? late));
    if (id === chosen) {
      if (trouble) warn(trouble);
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
          ? 'Nothing yet. Hermes takes requests and splits up the work. Ask for something below.'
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
      q.kind === 'permission' &&
      button(
        q.again ? 'Approve for this review' : 'Approve once',
        'main',
        () => yes.ariaDisabled || run({ type: 'approve', id: a.id, ask: q.id }),
        hidden || q.locked,
      );
    if (yes && !yes.disabled) {
      yes.ariaDisabled = 'true'; // it keeps the keyboard, which a disabled button would lose
      setTimeout(() => {
        yes.ariaDisabled = null;
      }, 700);
    }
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
              if (chosen === a.id) input.value = '';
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
              : (q.again ? 'Approving covers only this exact command. ' : '') +
                'Deny stops the job. To let it carry on another way, write why below, then press Deny.',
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
    const [, ...jobs] = ranked();
    const rows = [
      {
        id: 'hermes',
        code: 'HERMES',
        status: state.hermes.status,
        word: state.links.hermes === 'up' ? undefined : '',
        sub:
          state.links.hermes === 'off'
            ? 'Not set up'
            : state.links.hermes === 'down'
              ? 'Not connected'
              : state.hermes.now || 'Ready for a request',
      },
      ...jobs.map((j) => ({
        id: j.id,
        code: j.code,
        status: j.status,
        word: stands(j),
        sub: titleOf(j),
        place: j.place,
      })),
    ];
    const one = (r) =>
      el(
        'button',
        {
          type: 'button',
          class: 'who',
          'data-id': r.id,
          'data-status': r.status,
          'aria-pressed': String(view === 'agent' && r.id === chosen),
          onclick: () => go(r.id),
        },
        el('b', {}, r.code),
        r.place ? kindOf(r.place) : el('small', {}),
        el('span', { class: 'sub' }, say(r.sub)),
        el('i', {}, r.word ?? STATUS[r.status]),
      );
    const tally = (some, s) => {
      const n = some.filter((r) => r.status === s).length;
      return n && `${n} ${s === 'needs' && n > 1 ? 'need you' : STATUS[s].toLowerCase()}`;
    };
    section('list', [rows, chosen, view, quiet, state.links.opencode], () => {
      // Whoever has nothing more to do shares one line. Hermes and the one you are looking at keep their own.
      const still = rows.filter((r) => r.id !== 'hermes' && QUIET.has(r.status) && (quiet || r.id !== chosen));
      if (still.length < 2) return rows.map(one);
      return [
        ...rows.filter((r) => !still.includes(r)).map(one),
        el(
          'div',
          { class: 'still' },
          el(
            'button',
            {
              type: 'button',
              class: 'fold',
              id: 'quiet',
              'aria-expanded': String(quiet),
              onclick() {
                quiet = !quiet;
                save('quiet', quiet);
                render();
              },
            },
            ...[...QUIET].filter((s) => tally(still, s)).map((s) => el('i', { 'data-status': s }, tally(still, s))),
          ),
          el(
            'button',
            {
              type: 'button',
              class: 'mini',
              disabled: state.links.opencode !== 'up',
              async onclick() {
                const left = running(still.map((r) => state.jobs.find((j) => j.id === r.id) ?? {}));
                const text = `They leave this list. You can find them under Archived, and their cards stay on the board.${left && ` They left ${left} running, which is stopped.`}`;
                if (await sure(`Archive these ${still.length} agents?`, text, 'Archive all')) await archive(still);
              },
            },
            'Archive all',
          ),
        ),
        ...(quiet ? still.map(one) : []),
      ];
    });
    // Folded away, the list still says who needs you and who is at work, and takes you there: to the next one each time.
    section('tally', folded && rows.map((r) => [r.id, r.status]), () =>
      (folded ? ['needs', 'error', 'working', 'paused', 'done'] : [])
        .filter((s) => tally(rows, s))
        .slice(0, 2)
        .map((s) =>
          el(
            'button',
            {
              type: 'button',
              'data-id': s,
              'data-status': s,
              title: 'Go there',
              onclick: () => nextOf(s),
            },
            tally(rows, s),
          ),
        ),
    );
    $('list').hidden = folded;
    $('archived').hidden = folded || view === 'new' || state.links.opencode === 'off';
    $('fold').setAttribute('aria-expanded', String(!folded));
    // What had the keyboard goes away with its part of the panel, so it moves on to the other one.
    const lost = (view === 'new' ? detail : fresh).contains(document.activeElement);
    fresh.hidden = view !== 'new';
    detail.hidden = view === 'new';
    if (lost) $(view === 'new' && !byTouch() ? 'job' : 'new').focus({ preventScroll: true });
    const way = view === 'new' ? 'Back' : 'New job';
    if ($('new').textContent !== way) $('new').textContent = way;
    if (view === 'new') return renderNew();
    log.again();
    const a = agent();
    const up = link() === 'up';
    const live = ['working', 'needs', 'paused'].includes(a.status);
    const hermes = a.id === 'hermes';
    section('who', [a.code, a.status, a.place, a.end], () => [
      el('h2', {}, a.code),
      a.place && kindOf(a.place),
      el('span', { class: 'chip', 'data-status': a.status }, stands(a)),
    ]);
    section('does', [a.id, a.status, up, state.canPause], () => [
      !hermes && a.status === 'working' && state.canPause && button('Pause', '', { type: 'pause', id: a.id }, !up),
      a.status === 'paused' && button('Resume', 'main', { type: 'resume', id: a.id }, !up),
      live && !(hermes && a.status === 'paused') && button('Stop', 'stop', { type: 'stop', id: a.id }, !up),
      (a.status === 'done' || a.status === 'error') && button('Mark as seen', '', { type: 'seen', id: a.id }, !up),
    ]);
    section('doing', [a.title, a.now, a.place, a.status, !!a.ask, a.left, up, a.snag, a.uses?.id], () => [
      a.title && el('p', { class: 'about' }, say(titleOf(a))),
      a.now && !a.ask && !QUIET.has(a.status) && el('p', { class: 'now' }, say(a.now)),
      SNAGS[a.snag] && el('p', { class: 'hint' }, SNAGS[a.snag](a)),
      ...(a.left ?? []).map((l) =>
        el(
          'div',
          { class: 'left' },
          el('p', { title: say(l.text) }, 'Still running: ', say(l.text)),
          el(
            'button',
            {
              type: 'button',
              class: 'mini',
              disabled: !up,
              'data-id': l.id,
              title: 'Stops this command. The agent is not told.',
              onclick: () => run({ type: 'stop-command', id: a.id, command: l.id }),
            },
            'Stop it',
          ),
        ),
      ),
    ]);
    const app = hermes ? 'Hermes' : 'OpenCode';
    const page = hermes ? state.pages.hermes : state.pages.opencode && state.pages.opencode + encodeURIComponent(a.id);
    const small = (text, action, off) =>
      el('button', { type: 'button', class: 'mini', disabled: !!off, onclick: action }, text);
    // Where it works and with what. The rest opens below it.
    section(
      'facts',
      [
        a.id,
        live,
        a.repo,
        a.branch,
        a.place,
        a.model,
        page,
        up,
        state.preview,
        swap.for() === a.id,
        more && [a.tokens, a.cached, a.helpers, Math.floor((Date.now() - a.started) / 60_000)],
      ],
      () => {
        const gist = [a.repo && say(a.repo), a.branch && say(a.branch), a.model].filter(Boolean).join(' · ');
        return [
          el(
            'div',
            { class: 'gist' },
            el('p', { title: gist }, gist),
            hermes && !live && small('New conversation', anew, !up),
            hermes && small('History', onHistory, !up),
            !hermes &&
              a.repo &&
              state.preview &&
              small('Preview', () => onSee(a.id, a.repo, { port: 0 }), !up || hidden),
            !hermes && !live && small('Archive', () => archive([a]), !up),
            el(
              'button',
              {
                type: 'button',
                id: 'more',
                class: 'mini',
                'aria-expanded': String(more),
                onclick() {
                  more = !more;
                  save('more', more);
                  render();
                },
              },
              more ? 'Less' : 'More',
            ),
          ),
          more &&
            el(
              'dl',
              {},
              ...[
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
                a.uses && [
                  'Model',
                  el(
                    'button',
                    {
                      type: 'button',
                      disabled: !up,
                      'aria-expanded': String(swap.for() === a.id),
                      title: 'Goes on with another model, or with another effort',
                      onclick: () => {
                        if (swap.for() === a.id) return swap.close();
                        void swap.open(a);
                        return render();
                      },
                    },
                    'Change model',
                  ),
                ],
                a.started && live && ['Running for', span(Date.now() - a.started)],
                ['Tokens', `${count(a.tokens)}${a.cached ? ` + ${count(a.cached)} reused` : ''} tokens`],
                a.helpers && ['Helpers', `${a.helpers} helper${a.helpers > 1 ? 's' : ''}`],
                page && [
                  'Page',
                  el(
                    'a',
                    {
                      href: page,
                      target: '_blank',
                      rel: 'noopener noreferrer',
                      title: `Opens this in ${app}'s own page. You sign in there separately.`,
                    },
                    `Open in ${app}`,
                  ),
                ],
              ]
                .filter(Boolean)
                .map(([k, v]) => el('div', { title: k }, el('dt', { class: 'aloud' }, k), el('dd', {}, v))),
            ),
        ];
      },
    );
    swap.update(a);
    section('ask', [a.id, a.ask], () => askBox(a));
    $('ask').hidden = !a.ask;
    changes.show(a.id === 'hermes' ? '' : a.id, `${a.edited}/${live}`);
    // A build without changes has nothing to review.
    const made =
      a.snag === 'place' ||
      (!!HAND_ON[a.place] && !live && !!answer(a.id) && (a.place !== 'room' || !!changes.now()?.total));
    // Once its last answer has been handed on, this leads to where it went. A newer answer can be handed on again.
    const next = made && state.jobs.findLast((j) => j.from === a.id && j.started >= a.ended);
    const waits = made && !next && state.cards.find((c) => c.from === a.id && c.lane === 'todo' && c.moved >= a.ended);
    section('acts', [a.id, up, made, next?.id, waits?.id, a.snag], () => [
      a.snag === 'pictures' && button('Go on without pictures', 'main', { type: 'no-pictures', id: a.id }, !up),
      next && button(OPEN[next.place], 'main', () => go(next.id)),
      waits && button('Open the card', 'main', () => void edit(waits)),
      made &&
        !next &&
        !waits &&
        button(handOn(a).button, a.snag === 'pictures' ? '' : 'main', () => build(a), !up || hidden),
    ]);
    section('waiting', [a.id, a.waiting, up], () =>
      a.waiting.length
        ? [
            el('h3', {}, 'Not read yet'),
            ...a.waiting.map((w) =>
              el(
                'div',
                {},
                el('p', { title: say(w.text) }, say(w.text)),
                el(
                  'button',
                  { type: 'button', class: 'mini', disabled: !up, 'data-id': w.id, onclick: () => takeBack(a.id, w) },
                  'Take back',
                ),
              ),
            ),
          ]
        : [],
    );
    $('waiting').hidden = !a.waiting.length;
    const when = $('when');
    when.hidden = !live;
    if (asked(a)) ask(input, 'Say why not, then press Deny', 'Enter only adds it as an instruction for later');
    else ask(input, live ? 'Add instructions' : chosen === 'hermes' ? 'Ask Hermes' : 'Give it more to do');
    $('send').disabled = !up;
    suggest.again();
  }
  /** Whether it waits for an approval, and hears why it did not get that. */
  const asked = (a) => a.id !== 'hermes' && a.ask?.kind === 'permission';
  /** One that was stopped is idle too, but that says more. */
  const stands = (a) => (a.status === 'idle' && a.end === 'interrupted' ? STATUS.stopped : STATUS[a.status]);
  async function anew() {
    if (
      await sure(
        'Start a new conversation?',
        'Hermes will not see what was said in this one. Finished work and OpenCode jobs stay as they are.',
        'Start new',
      )
    )
      void run({ type: 'new', id: 'hermes' }, () => input.focus());
  }
  /** What was taken back is ready to be changed, after what you were writing already. */
  const takeBack = (id, w) =>
    run({ type: 'unsay', id, message: w.id }, ({ text }) => {
      const words = text.replace(/(?:^|\n)\[\+ [^\n]*\]$/, '');
      const both = (old) => (old.trim() ? `${old.trimEnd()}\n\n${words}` : words);
      if (chosen === id) {
        input.value = both(input.value);
        input.focus({ preventScroll: true });
      } else drafts.set(id, both(drafts.get(id) ?? ''));
      if (words !== text) warn('Files are not kept here. Add them again if they are still needed.');
    });
  /** Waits until the files are ready to send. Gives nothing when you went elsewhere meanwhile, or pressed twice. */
  let sending = false;
  async function readyToSend(of, place) {
    if (sending) return null;
    sending = true;
    const from = place();
    try {
      const all = await of.ready();
      return place() === from ? all : null;
    } finally {
      sending = false;
    }
  }
  // ---- a new job, or the prompt of a card on the board
  /** When it should start: "now", or how often from the time that was picked. */
  const every = () => (timed ? $('every').value : 'now');
  const later = () => timed && via() !== 'todo' && !LIVE.has(card?.status);
  const local = (t) => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  const setTime = (timing) => {
    timed = !!timing;
    $('every').value = timing?.every ?? '';
    $('at').value = timing ? local(timing.at) : '';
  };
  const picked = () => new Date($('at').value).getTime();
  const timing = () => ({
    to: via(),
    at: picked(),
    every: every(),
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  const where = () => fresh.querySelector('[name=place]:checked').value;
  const aim = (place) => {
    fresh.querySelector(`[name=place][value=${place}]`).checked = true;
  };
  const slot = () => (card ? 'card ' + card.id : plan ? `plan ${plan.id} ${plan.ended}` : 'new');
  /** The last thing an agent said: a plan, what was built, or what a review found. */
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
    $('fresh-title').textContent = card ? 'Card' : plan ? handOn(plan).title : 'New job';
    jobFiles.use(slot());
    $('job-add').hidden = !!live;
    jobSuggest.again();
    $('job-hint').textContent =
      card?.files && !live && !jobFiles.any()
        ? 'The files that went along last time are not kept. Add them again if needed.'
        : '';
    $('along-row').hidden = to === 'hermes' || !(plan || card?.from);
    $('along').disabled = !!live;
    const before = plan ?? state.jobs.find((j) => j.id === card?.from);
    $('along-hint').textContent =
      before?.place === 'room'
        ? 'Says what was asked for, such as the plan, and what you both said. Not what commands printed.'
        : 'What you both said before this, with your files. Not what commands printed.';
    $('repo-row').hidden = to === 'hermes' && !card && every() === 'now';
    const off = to !== 'todo' && state.links[to] === 'down';
    $('via-hint').textContent = off
      ? `${to === 'hermes' ? 'Hermes' : 'OpenCode'} is not connected right now.`
      : live
        ? same
          ? 'It is working on this now.'
          : 'The work so far is stopped first.'
        : {
            opencode: '',
            hermes:
              (state.links.opencode === 'off'
                ? ''
                : 'Good for a big or vague idea: Hermes splits it into jobs for OpenCode, and you put those on the board.') +
              (plan || card?.from ? ' It only gets the text above.' : ''),
            todo: 'Waits on the board. Nothing is sent to an agent.',
          }[to];
    $('where').hidden = to === 'hermes';
    for (const box of $('where').querySelectorAll('input')) box.disabled = !!live;
    const p = PLACES[where()];
    $('where-hint').textContent = `${p.hint} Uses ${modelName(state.places[where()])}.`;
    section('repo', [state.repos, card?.id, to === 'opencode'], () => {
      const was = card ? card.repo : $('repo').value || last('repo');
      return [
        el(
          'option',
          { value: '' },
          !state.repos.length ? 'No projects found' : to === 'opencode' ? 'Pick a project' : 'Optional',
        ),
        ...state.repos.map((r) => el('option', { value: r, selected: r === was }, say(r))),
      ];
    });
    const wait = later();
    const others =
      to === 'opencode' && !wait && !same && where() === 'room' ? building(state.jobs, $('repo').value) : [];
    put(
      $('repo-hint'),
      others.length ? `${alsoThere(others)} here too. Two builds at once can change the same files.` : '',
    );
    $('time-row').hidden = !wait;
    $('later').hidden = to === 'todo' || !!live;
    $('later').setAttribute('aria-pressed', String(wait));
    $('at').disabled = !wait; // or a time that passed keeps the form from being sent
    if (wait && !$('at').value) $('at').value = local(Math.ceil((Date.now() + 60_000) / 3_600_000) * 3_600_000);
    if (wait) $('at').min = local(Date.now());
    $('time-hint').textContent = wait
      ? [
          `Starts ${[soon(picked() || Date.now()), EVERY[every()]].filter(Boolean).join(', then ')}. Fixer's Booth has to be running then.`,
          to === 'hermes' && every() && 'Each time adds to the conversation with Hermes, so it gets longer.',
          !state.saved && 'The board is not saved, so a restart loses this.',
        ]
          .filter(Boolean)
          .join(' ')
      : card?.timing?.every && to !== 'todo'
        ? 'Starts once now. The schedule stays as it is.'
        : '';
    const begin = $('begin');
    begin.textContent = wait
      ? card?.timing
        ? 'Save'
        : 'Schedule'
      : to === 'todo'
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
      (to !== 'todo' && !wait && state.links[to] !== 'up') ||
      !!(live && same) ||
      !!(card && (hidden || card.busy || !known));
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
    setTime(null);
    note.hidden = true;
    $('job').value = drafts.get('new') ?? '';
    fresh.querySelector('[value=opencode]').checked = true;
    render();
    $('repo').value = repo;
    onPick('repo', repo);
    renderNew();
    $('job').focus();
    fresh.scrollIntoView({ block: 'nearest' });
  }
  /** Hands on what a job ended with: a new job with that in it, and what was said before it unless you leave that out. You see it first and can still change it. */
  function build(a) {
    const on = handOn(a);
    const text = on.button === TAKE_OVER.button ? '' : answer(a.id);
    card = null;
    plan = a;
    view = 'new';
    setTime(null);
    note.hidden = true;
    $('job').value = drafts.get(slot()) ?? `${on.start(titleOf(a), changes.now())}\n\n${text}`.trim();
    fresh.querySelector('[value=opencode]').checked = true;
    $('along').checked = true;
    aim(on.to);
    render();
    $('repo').value = state.repos.includes(a.repo) ? a.repo : '';
    renderNew();
    fresh.scrollTop = 0;
    fresh.scrollIntoView({ block: 'nearest' });
    if (text.length >= LONG && text.endsWith('…'))
      warn('This is too long to show whole. All of it goes along with the conversation.');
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
    setTime(to ? null : c.timing);
    fresh.querySelector(
      `[name=via][value=${to ?? c.timing?.to ?? (c.lane === 'done' ? c.by || 'todo' : c.lane)}]`,
    ).checked = true;
    $('along').checked = c.along;
    const box = $('job');
    box.value = say(c.title);
    whole = '';
    known = false;
    render();
    fresh.scrollIntoView({ block: 'nearest' });
    try {
      const text = await prompt(c.id);
      if (card?.id === c.id) {
        whole = text;
        known = true;
        box.value = hidden ? 'Hidden' : text;
        renderNew();
      }
    } catch (e) {
      warn(e.message);
    }
    if (to) {
      warn('Pick a project first, then press Start.');
      $('repo').focus();
    }
  }
  $('fold').addEventListener('click', () => {
    folded = !folded;
    save('folded', folded);
    render();
  });
  $('new').addEventListener('click', () => {
    note.hidden = true;
    if (view === 'new') return close();
    view = 'new';
    aim(here());
    setTime(null);
    $('job').value = drafts.get('new') ?? '';
    // What you last picked here, not what the card had that you just looked at. Whoever is not connected can't start anything.
    const who = ['hermes', 'opencode', 'todo'].find((v) => v === last('who')) ?? 'hermes';
    const other = { hermes: 'opencode', opencode: 'hermes' }[who];
    const able = !other || state.links[who] === 'up' || state.links[other] !== 'up';
    fresh.querySelector(`[name=via][value=${able ? who : other}]`).checked = true;
    coming = '';
    render();
    $('repo').value = state.repos.includes(last('repo')) ? last('repo') : '';
    $('job').focus();
    return undefined;
  });
  $('job').addEventListener('input', () => {
    if (!card) drafts.set(slot(), $('job').value);
  }); // a prompt you were writing is still there when you come back
  $('repo').addEventListener('change', () => card || plan || onPick('repo', $('repo').value));
  for (const r of fresh.querySelectorAll('[name=via]'))
    r.addEventListener('change', () => card || plan || onPick('who', r.value));
  $('later').addEventListener('click', () => {
    timed = !timed;
    renderNew();
    if (timed) $('every').focus();
  });
  fresh.addEventListener('change', () => {
    if (state) renderNew();
  });
  $('at').addEventListener('input', () => {
    if (state) renderNew();
  });
  fresh.addEventListener('submit', async (e) => {
    e.preventDefault();
    jobSuggest.close();
    const sent = await readyToSend(jobFiles, () => view + slot());
    if (!sent) return undefined;
    const text = $('job').value.trim();
    const to = via();
    const repo = $('repo').value;
    const place = to === 'hermes' ? '' : where();
    const along = $('along').checked;
    const origin = plan ? { from: plan.id, along } : {};
    if ($('begin').disabled) return;
    if (!text || (to === 'opencode' && !repo))
      return warn(text ? 'Pick a project first.' : 'Write what you want done.');
    if (sent.length && (to === 'todo' || later()))
      return warn('Files cannot wait on the board. Start it now, or leave them out.');
    if (later()) {
      const at = timing();
      if (!(at.at > Date.now())) return warn('Pick a time that is still to come.');
      return void run(
        card
          ? { type: 'card-edit', card: card.id, text, repo, place, timing: at, along, typed: true }
          : { type: 'card-add', text, repo, to: 'todo', place, timing: at, typed: true, ...origin },
        () => {
          if (!card) drafts.delete(slot());
          close();
          tell(`On the board, under To do. Starts ${soon(at.at)}.`);
        },
      );
    }
    if (!card)
      return void run(
        to === 'hermes'
          ? { type: 'say', id: 'hermes', text, when: 'next', files: sent }
          : { type: 'card-add', text, repo, to, place, files: sent, typed: true, ...origin },
        ({ text: started }) => {
          drafts.delete(slot());
          jobFiles.clear(slot());
          const from = plan && state.jobs.find((j) => j.id === plan.id);
          close();
          if (to === 'hermes') choose('hermes');
          else if (to === 'opencode') expect(started);
          else tell('Added to the board, under To do.');
          if (place && from?.status === 'done') void act({ type: 'seen', id: from.id }).catch(() => {});
        },
      );
    const c = card;
    const over = to === 'todo' && c.timing ? { timing: null } : {};
    const changed =
      !LIVE.has(c.status) &&
      (text !== whole.trim() ||
        repo !== c.repo ||
        (place && place !== c.place) ||
        (c.from && along !== c.along) ||
        'timing' in over);
    if (changed && !(await run({ type: 'card-edit', card: c.id, text, repo, place, along, typed: true, ...over })))
      return;
    if (to === 'todo' && c.lane === 'todo') return close();
    if (await moveCard(c, to, '', { repo, place, again: to === c.lane, files: sent })) {
      jobFiles.clear('card ' + c.id);
      close();
      if (to === 'hermes') choose('hermes');
    }
  });

  $('talk').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = chosen;
    suggest.close();
    const along = await readyToSend(files, () => chosen);
    const text = input.value.trim();
    if (!along) return;
    if (!text) {
      if (along.length) warn('Write what to do with the files first.');
      return;
    }
    const waits = asked(agent());
    void run({ type: 'say', id, text, when: how(), files: along, typed: true }, () => {
      drafts.delete(id);
      files.clear(id);
      back = -1;
      if (chosen === id) input.value = '';
      if (waits) tell('It reads that after you approve or deny what it asks above.');
    });
  });
  for (const box of [input, $('job')]) sendOnEnter(box);
  ask($('job'), 'What should be done?');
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
      } else {
        arrive();
        render();
      }
    },
    choose,
    nextOf,
    expect,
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
      files.hide(on);
      jobFiles.hide(on);
      $('job').value = card ? (on ? 'Hidden' : whole) : $('job').value;
      render();
    },
    run,
    tell,
    warn,
    offers,
  };
}
