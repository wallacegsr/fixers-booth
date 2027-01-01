// A window with a list of conversations on the left and one of them on the right. The history of Hermes and the archive use it.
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
export const when = (t) => {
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
export const fully = (t) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/**
 * "list" gets what there is and "read" what was said in one. "at" is the time something is listed by, and "side" the word next
 * to its title. "about" and "foot" go above and below the open one. "none" is what an empty list says, and "all" whether that
 * is all there is, so that there is nothing to search. "match" leaves out what doesn't fit, and "more" goes below the list.
 */
export function createReader(
  box,
  {
    title,
    back,
    search,
    tools = [],
    list,
    read,
    output,
    at,
    side,
    about,
    foot,
    none,
    all,
    match,
    onFind,
    more,
    ...rest
  },
) {
  let hidden = false;
  let items = [];
  let open = null;
  let got = null;
  let turn = 0;
  const say = (t) => (hidden ? 'Hidden' : t);
  const titleOf = (t) => say(t.title || 'Untitled');
  const names = el('nav', { class: 'talks', 'aria-label': title });
  const found = () => (match ? match(items, find.value) : items);
  const typed = () => {
    names.scrollTop = 0;
    drawNames();
    onFind?.();
  };
  const find = el('input', {
    type: 'search',
    placeholder: search,
    'aria-label': search,
    maxLength: 100,
    autocomplete: 'off',
    oninput: typed,
    onkeydown: (e) => {
      if (e.key !== 'Escape' || !find.value) return;
      e.preventDefault(); // it empties the box first, and only then closes the window
      find.value = '';
      typed();
    },
  });
  const seek = el('div', { class: 'seek' }, find, ...tools);
  const head = el('div', { class: 'talk-head' });
  const bar = el('div', { class: 'logbar' }, el('h3', {}, 'Conversation'));
  const text = el('div', { class: 'log', role: 'region', 'aria-label': 'Conversation', tabIndex: 0 });
  const below = el('div', { class: 'talk-foot' });
  const body = el(
    'section',
    { class: 'talk', hidden: true },
    el('button', { type: 'button', class: 'mini back', onclick: () => void show(null) }, back),
    head,
    bar,
    text,
    below,
  );
  const problem = el('p', { class: 'hint warn', role: 'alert', hidden: true });
  dialog(box, title);
  box.append(problem, el('div', { class: 'two' }, el('div', { class: 'finder' }, seek, names), body));
  const log = createLog(text, bar, { say, start: '', output: (ref) => output(ref, open?.id), ...rest });
  const warn = (t) => {
    problem.textContent = t;
    problem.hidden = !t;
  };

  function drawNames() {
    const parts = [];
    let last = '';
    seek.hidden = hidden || all(items);
    for (const t of found()) {
      const g = groupOf(at(t));
      if (g !== last) parts.push(el('h3', {}, g));
      last = g;
      parts.push(
        el(
          'button',
          {
            type: 'button',
            class: 'talk-name',
            'data-id': t.id,
            'aria-pressed': String(t.id === open?.id),
            onclick: () => void show(t),
          },
          el('span', {}, titleOf(t)),
          el('small', {}, side(t, say)),
        ),
      );
    }
    const top = names.scrollTop;
    const focus = names.contains(document.activeElement) && document.activeElement.dataset.id;
    names.replaceChildren(...(parts.length ? parts : [el('p', { class: 'hint' }, none(items))]), more?.() || '');
    names.scrollTop = top;
    if (focus) names.querySelector(`[data-id="${CSS.escape(focus)}"]`)?.focus();
  }
  function drawTalk() {
    body.hidden = !open;
    box.toggleAttribute('data-open', !!open);
    if (!open) return;
    head.replaceChildren(
      el('h2', {}, titleOf(open)),
      el('small', {}, [...about(open, say), got?.more && 'only the latest part is shown'].filter(Boolean).join(' · ')),
    );
    below.hidden = !got;
    if (got) below.replaceChildren(...foot(open, got));
  }
  async function show(t) {
    const mine = ++turn;
    open = t;
    got = null;
    warn('');
    drawNames();
    drawTalk();
    if (!t) return;
    log.show([], 'Reading…');
    try {
      const r = await read(t.id);
      if (mine !== turn) return;
      got = r;
      log.show(r.lines, 'Nothing was said in this one.');
      drawTalk();
    } catch (e) {
      if (mine === turn) log.show([], e.message);
    }
  }
  function draw() {
    if (!box.open) return;
    drawNames();
    drawTalk();
  }
  return {
    warn,
    drawTalk,
    again: log.again,
    name: titleOf,
    items: () => items,
    query: () => find.value.trim(),
    set(next) {
      items = next;
      drawNames();
    },
    /** Takes one off the list. */
    async drop(id) {
      const place = found().findIndex((x) => x.id === id);
      items = items.filter((x) => x.id !== id);
      if (open?.id !== id) return drawNames();
      await show(null);
      const left = names.querySelectorAll('button');
      (left[place] ?? left[left.length - 1] ?? find).focus();
    },
    async show() {
      find.value = '';
      seek.hidden = true;
      box.showModal();
      names.replaceChildren(el('p', { class: 'hint' }, 'Reading…'));
      turn++;
      open = got = null;
      warn('');
      drawTalk();
      try {
        items = await list();
        draw();
      } catch (e) {
        items = [];
        names.replaceChildren();
        warn(e.message);
      }
    },
    hide(on) {
      hidden = on;
      if (on) find.value = '';
      log.hide(on);
      draw();
    },
  };
}
