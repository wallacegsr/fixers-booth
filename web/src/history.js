// Earlier conversations with Hermes. Hermes keeps them; this shows them, and goes on in one or deletes it when asked to.
import { dialog, el } from './dom.js';
import { createLog } from './log.js';

const DAY = 86_400_000;
const midnight = () => new Date().setHours(0, 0, 0, 0);
const GROUPS = [
  ['Today', 0],
  ['Yesterday', 1],
  ['Previous 7 days', 7],
  ['Previous 30 days', 30],
  ['Older', Infinity],
];
const groupOf = (t) => GROUPS.find(([, days]) => t >= midnight() - days * DAY)[0];
const when = (t) => {
  if (!t) return '';
  const d = new Date(t);
  const old = midnight() - DAY > t;
  return old
    ? d.toLocaleDateString('en', {
        month: 'short',
        day: 'numeric',
        ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
      })
    : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export function createHistory(box, { list, read, output, run, sure, count, onBoard, onDone, offer }) {
  let state = null;
  let hidden = false;
  let talks = [];
  let open = '';
  let got = null;
  let turn = 0;
  const say = (t) => (hidden ? 'Hidden' : t);
  const titleOf = (t) => say(t.title || 'Untitled');
  const names = el('nav', { class: 'talks', 'aria-label': 'Conversations' });
  const find = el('input', {
    type: 'search',
    placeholder: 'Search titles and first words',
    'aria-label': 'Search titles and first words',
    maxLength: 100,
    autocomplete: 'off',
    oninput: () => {
      names.scrollTop = 0;
      drawNames();
    },
    onkeydown: (e) => {
      if (e.key !== 'Escape' || !find.value) return;
      e.preventDefault(); // it empties the box first, and only then closes the window
      find.value = '';
      drawNames();
    },
  });
  /** The ones with all the words in them, in any order. */
  const found = () => {
    const wanted = find.value.toLowerCase().split(/\s+/);
    return talks.filter((t) => wanted.every((w) => `${t.title} ${t.first}`.toLowerCase().includes(w)));
  };
  const head = el('div', { class: 'talk-head' });
  const bar = el('div', { class: 'logbar' }, el('h3', {}, 'Conversation'));
  const text = el('div', { class: 'log', role: 'region', 'aria-label': 'Conversation', tabIndex: 0 });
  const foot = el('div', { class: 'talk-foot' });
  const body = el(
    'section',
    { class: 'talk', hidden: true },
    el(
      'button',
      {
        type: 'button',
        class: 'mini back',
        onclick: () => {
          void show('');
        },
      },
      'All conversations',
    ),
    head,
    bar,
    text,
    foot,
  );
  const problem = el('p', { class: 'hint warn', role: 'alert', hidden: true });
  dialog(box, 'History');
  box.append(problem, el('div', { class: 'two' }, el('div', { class: 'finder' }, find, names), body));
  const log = createLog(text, bar, { say, start: '', output, onBoard, offer });
  const warn = (t) => {
    problem.textContent = t;
    problem.hidden = !t;
  };

  function drawNames() {
    const parts = [];
    let last = '';
    find.hidden = hidden || !talks.length;
    for (const t of found()) {
      const g = groupOf(t.last);
      if (g !== last) parts.push(el('h3', {}, g));
      last = g;
      parts.push(
        el(
          'button',
          {
            type: 'button',
            class: 'talk-name',
            'data-id': t.id,
            'aria-pressed': String(t.id === open),
            onclick: () => void show(t.id),
          },
          el('span', {}, titleOf(t)),
          el('small', {}, t.current ? 'Now' : when(t.last)),
        ),
      );
    }
    const at = names.scrollTop;
    const focus = names.contains(document.activeElement) && document.activeElement.dataset.id;
    names.replaceChildren(
      ...(parts.length
        ? parts
        : [
            el(
              'p',
              { class: 'hint' },
              talks.length
                ? 'Nothing found. This looks at titles and first words, not at everything that was said.'
                : 'No conversations yet. They appear here after your first request to Hermes.',
            ),
          ]),
    );
    names.scrollTop = at;
    if (focus) names.querySelector(`[data-id="${CSS.escape(focus)}"]`)?.focus();
  }
  function drawTalk() {
    const t = talks.find((x) => x.id === open);
    body.hidden = !t;
    box.toggleAttribute('data-open', !!t);
    if (!t) return;
    head.replaceChildren(
      el('h2', {}, titleOf(t)),
      el(
        'small',
        {},
        [
          t.last && new Date(t.last).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }),
          got?.more && 'only the latest part is shown',
        ]
          .filter(Boolean)
          .join(' · '),
      ),
    );
    const busy = ['working', 'needs'].includes(state.hermes.status);
    const size = got && Math.round(got.size / 100) * 100;
    const off = busy || state.links.hermes !== 'up';
    foot.hidden = !got;
    if (!got) return;
    foot.replaceChildren(
      el(
        'p',
        { class: 'hint' },
        t.current
          ? 'You are in this conversation now.'
          : busy
            ? 'Hermes is working. You can go on with this one when it is done.'
            : size > 40_000
              ? `This is a long one. Hermes reads about ${count(size)} tokens again with every request in it, and may say it is too long.`
              : `Hermes reads this again with every request in it: about ${size < 1000 ? 'a thousand' : count(size)} tokens.`,
      ),
      ...(t.current
        ? [
            el(
              'button',
              {
                type: 'button',
                class: 'act',
                onclick: () => {
                  box.close();
                  onDone();
                },
              },
              'Go to it',
            ),
          ]
        : [
            el(
              'button',
              { type: 'button', class: 'act stop', disabled: off, onclick: (e) => void remove(t, e.currentTarget) },
              'Delete',
            ),
            el(
              'button',
              {
                type: 'button',
                class: 'act main',
                disabled: off,
                onclick: async (e) => {
                  e.currentTarget.disabled = true;
                  warn('');
                  try {
                    await run({ type: 'continue', id: 'hermes', talk: t.id });
                    box.close();
                    onDone();
                  } catch (err) {
                    warn(err.message);
                    drawTalk();
                  }
                },
              },
              'Continue',
            ),
          ]),
    );
  }
  async function remove(t, button) {
    const yes = await sure(
      `Delete "${titleOf(t)}"?`,
      "This can't be undone. Hermes deletes the conversation, but its log and its memory can still have parts of it. OpenCode jobs it started, your cards and backups are not deleted.",
      'Delete',
    );
    if (!yes) return;
    warn('');
    button.disabled = true;
    try {
      await run({ type: 'forget', id: 'hermes', talk: t.id });
    } catch (e) {
      drawTalk();
      return warn(e.message);
    }
    const at = found().findIndex((x) => x.id === t.id);
    talks = talks.filter((x) => x.id !== t.id);
    if (open !== t.id) return drawNames();
    await show('');
    const left = names.querySelectorAll('button');
    (left[at] ?? left[left.length - 1] ?? find).focus();
  }
  async function show(id) {
    const mine = ++turn;
    open = id;
    got = null;
    warn('');
    drawNames();
    drawTalk();
    if (!id) return;
    log.show([], 'Reading…');
    try {
      const r = await read(id);
      if (mine !== turn) return;
      got = r;
      log.show(r.lines, 'Nothing was said in this one.');
      drawTalk();
    } catch (e) {
      if (mine === turn) log.show([], e.message);
    }
  }
  async function load() {
    try {
      talks = await list();
      warn('');
    } catch (e) {
      warn(e.message);
    }
    if (!talks.some((t) => t.id === open)) {
      open = '';
      turn++;
    }
    drawNames();
    drawTalk();
  }
  let stood = '';
  return {
    show() {
      find.value = '';
      find.hidden = true;
      box.showModal();
      names.replaceChildren(el('p', { class: 'hint' }, 'Reading…'));
      open = '';
      body.hidden = true;
      box.removeAttribute('data-open');
      void load();
    },
    update(next) {
      state = next;
      const now = next.hermes.status + next.links.hermes;
      if (box.open && now !== stood) drawTalk();
      if (box.open) log.again();
      stood = now;
    },
    hide(on) {
      hidden = on;
      if (on) find.value = '';
      log.hide(on);
      if (box.open) {
        drawNames();
        drawTalk();
      }
    },
  };
}
