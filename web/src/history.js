// Earlier conversations with Hermes. Hermes keeps them; this shows them, and goes on in one when asked to.
import { el } from './dom.js';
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

export function createHistory(box, { list, read, output, run, count, onBoard, onDone }) {
  let state = null;
  let hidden = false;
  let talks = [];
  let open = '';
  let got = null;
  let turn = 0;
  const say = (t) => (hidden ? 'Hidden' : t);
  const titleOf = (t) => say(t.title || 'Untitled');
  const names = el('nav', { class: 'talks', 'aria-label': 'Conversations' });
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
  box.append(
    el(
      'header',
      {},
      el('h2', {}, 'History'),
      el('button', { type: 'button', class: 'act', onclick: () => box.close() }, 'Close'),
    ),
    problem,
    el('div', { class: 'two' }, names, body),
  );
  box.addEventListener('click', (e) => {
    if (e.target === box) box.close();
  });
  const log = createLog(text, bar, { say, start: '', output, onBoard });
  const warn = (t) => {
    problem.textContent = t;
    problem.hidden = !t;
  };

  function drawNames() {
    const parts = [];
    let last = '';
    for (const t of talks) {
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
        : [el('p', { class: 'hint' }, 'No conversations yet. They appear here after your first request to Hermes.')]),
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
      t.current
        ? el(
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
          )
        : el(
            'button',
            {
              type: 'button',
              class: 'act main',
              disabled: busy || state.links.hermes !== 'up',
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
    );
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
      stood = now;
    },
    hide(on) {
      hidden = on;
      log.hide(on);
      if (box.open) {
        drawNames();
        drawTalk();
      }
    },
  };
}
