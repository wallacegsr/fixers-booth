// The terminal: what an agent did and said. New lines are added below the old ones without
// touching them, so text you are selecting stays selected.
import { byTouch, copyButton, diff, el, readable } from './dom.js';
import { folders, format, pictured, unsigned } from './format.js';
import { proposal } from './proposals.js';

const MOST = 140;
const TALL = 12;
/** An answer that is longer than this was cut off there. */
export const LONG = 16_000;
/** What to know before an answer is handed on: that it is not all there, or that something in it was masked. */
export const lacks = (l) =>
  [
    l?.text.length >= LONG &&
      l.text.endsWith('…') &&
      'This is too long to show whole. All of it goes along with the conversation.',
    l?.masked &&
      'Where it says [hidden], something looked like a key or password. The new job does not get that, so check that nothing else is missing.',
  ]
    .filter(Boolean)
    .join(' ');
const lines = (n) => `${n} line${n === 1 ? '' : 's'}`;
const isJob = (code) => code.lang.toLowerCase() === 'job';
/** Splits an answer into text and fenced code. A job that Hermes proposes can have code of its own in it, whatever its fence. */
export function split(text) {
  const parts = [];
  let code = null;
  let inner = false;
  let rest = [];
  const flush = () => {
    const t = rest.join('\n');
    if (t.trim()) parts.push({ text: t.replace(/^(?:[ \t]*\n)+/, '').trimEnd() });
    rest = [];
  };
  for (const line of text.split('\n')) {
    // Code can start right after the sign of a list. It ends with a line that has nothing else on it.
    const m = line.match(/^([ \t]*)((?:[-*+]|\d{1,9}[.)])[ \t]+)?(`{3,}|~{3,})(.*)$/);
    const lang = m?.[4].trim() ?? '';
    const set = m ? m[1].length + (m[2]?.length ?? 0) : 0;
    if (!code && m && !(m[3][0] === '`' && lang.includes('`'))) {
      if (m[2]) rest.push((m[1] + m[2]).trimEnd());
      flush();
      code = { fence: m[3], lang, body: [], set };
    } else if (code && !inner && m && !m[2] && m[3].startsWith(code.fence) && !lang && set <= code.set + 3) {
      parts.push({ code: code.body.join('\n'), lang: code.lang });
      code = null;
    } else if (code) {
      if (m && isJob(code) && m[3].startsWith(code.fence) && !lang.includes('`')) inner = !!lang;
      // Code under an item of a list is set in as far as the item.
      const from = Math.min(code.set, line.length - line.trimStart().length);
      code.body.push(line.slice(from));
    } else rest.push(line);
  }
  if (code) parts.push({ code: code.body.join('\n'), lang: code.lang });
  flush();
  return parts;
}

/** Adds lines that arrived while others were being read. Those can already be among the last ones read; the same words further back were said before. */
export function join(read, late) {
  const same = (l) => JSON.stringify([l.kind, l.ref, l.text]);
  const last = late.length ? read.slice(-late.length).map(same) : [];
  return [
    ...read,
    ...late.filter((l) => {
      const i = last.indexOf(same(l));
      if (i >= 0) last.splice(i, 1);
      return i < 0;
    }),
  ];
}

/**
 * Adds a line, and why a step failed right after that step: steps that run side by side can fail in any order.
 * If the step is no longer there, its failure is left out as well.
 */
export function put(all, l) {
  if (l.kind !== 'error' || !l.ref) all.push(l);
  else {
    const i = all.findLastIndex((s) => s.kind === 'tool' && s.ref === l.ref);
    if (i >= 0 && all[i + 1]?.ref !== l.ref) all.splice(i + 1, 0, l);
  }
  return all;
}

export function createLog(log, bar, { say, start, onBoard, onFold, onType, onSee, app, output, offer }) {
  let all = [];
  let empty = '';
  let hidden = false;
  let pinned = true;
  let fold = start; // fold: 'all', 'none', or '' for steps closed and the rest open
  const selecting = () => {
    const s = getSelection();
    return !!s && !s.isCollapsed && log.contains(s.anchorNode);
  };
  const down = () => {
    if (pinned && !selecting()) log.scrollTop = log.scrollHeight;
  };
  const place = () => {
    pinned = log.scrollTop + log.clientHeight > log.scrollHeight - 30;
  };
  log.addEventListener('scroll', place);
  log.addEventListener('toggle', place, true); // opening something to read it also means: stay here
  new ResizeObserver(down).observe(log);

  const folding = (kind, open, title, count, ...body) =>
    el(
      'details',
      { class: kind, open: fold ? fold === 'none' : open },
      el('summary', {}, el('b', {}, title), el('span', {}, count)),
      ...body,
    );
  const block = (text, open, tall, show = (t) => el('p', {}, t), name = (t) => t) => {
    const n = text.split('\n').length;
    if (hidden) return el('p', {}, say(text));
    return n > tall || (tall === TALL && text.length > 1400)
      ? folding('long', open, name(text.split('\n')[0]).slice(0, 120), n > 1 ? lines(n) : 'Long', show(text))
      : show(text);
  };
  /** One step. Opening it asks for what it printed, or why it failed. */
  const rows = new WeakMap();
  const step = (l) => {
    const row = el(
      'li',
      { class: l.kind },
      l.ref && !hidden
        ? el(
            'details',
            { class: 'out', ontoggle: (e) => void reveal(e.currentTarget, l) },
            el('summary', {}, el('span', {}, l.text)),
            el('div', { class: 'block' }),
          )
        : say(l.text),
    );
    rows.set(l, row);
    return row;
  };
  async function reveal(node, l) {
    if (!node.open || node.dataset.done !== undefined) return;
    const body = node.lastElementChild;
    body.replaceChildren(el('p', {}, 'Reading…'));
    node.dataset.done = '';
    try {
      const { text, pictures = [] } = await output(l.ref);
      body.replaceChildren(
        ...(text
          ? [
              el('div', { class: 'tools' }, copyButton('Copy output', text)),
              el('pre', {}, text.startsWith('@@ ') ? diff(text) : text),
            ]
          : []),
        ...pictures.map((src) =>
          el(
            'button',
            {
              type: 'button',
              class: 'look',
              title: 'Open it larger',
              onclick: () => onSee?.({ name: l.text.split('/').at(-1), src }),
            },
            el('img', { src, alt: l.text }),
          ),
        ),
      );
    } catch (e) {
      body.replaceChildren(el('p', {}, e.message));
      delete node.dataset.done;
    }
    if (node.isConnected && node.open) node.scrollIntoView({ block: 'nearest' });
    place();
  }
  function count(node) {
    const n = node.steps.filter((s) => s.kind === 'tool').length;
    const bad = node.steps.length - n;
    node.querySelector('b').textContent = `${n} step${n === 1 ? '' : 's'}`;
    node.querySelector('.bad').textContent = bad ? `${bad} failed` : '';
  }
  function add(l) {
    const last = log.lastElementChild;
    if (l.kind === 'error' && l.ref) {
      const row = rows.get(all[all.indexOf(l) - 1]);
      if (!row) return;
      const node = row.closest('.msg');
      put(node.steps, l);
      count(node);
      (row.querySelector('summary') ?? row).append(
        el('small', { class: 'bad', title: hidden ? '' : l.text }, 'failed'),
      );
      return;
    }
    if (l.kind === 'tool' && last?.steps) {
      last.steps.push(l);
      last.querySelector('ol').append(step(l));
      last.querySelector('summary span').textContent = say(l.text);
      count(last);
      return;
    }
    if (l.kind === 'tool') {
      const node = el(
        'div',
        { class: 'msg tool' },
        folding('steps', false, '1 step', say(l.text), el('ol', {}, step(l))),
      );
      node.steps = [l];
      node.querySelector('b').after(el('small', { class: 'bad' }));
      node.prepend(tools(() => node.steps.map((s) => s.text).join('\n')));
      node.querySelector('summary').addEventListener('click', () => {
        const [only, more] = node.querySelectorAll('.out');
        if (only && !more && !only.closest('.steps').open) only.open = true;
      });
      log.append(node);
      return;
    }
    const see = onSee && {
      app: !!app?.(),
      shots: pictured(l.text),
      open: (to) => onSee({ ...to, near: folders(l.text) }),
    };
    const code = (title, text, copy, all = text, ...more) =>
      el(
        'div',
        { class: more.length ? 'block job' : 'block' },
        el('div', { class: 'tools' }, copyButton(copy, all)),
        folding('code', true, title, text && lines(text.split('\n').length), text && el('pre', {}, text)),
        ...more,
      );
    const offers = offer?.();
    const jobs = [];
    const body =
      l.kind === 'agent' && !hidden
        ? split(l.text).map((p, i, parts) => {
            if (p.code === undefined) return block(p.text, true, 30, (t) => format(t, see), unsigned);
            const j = offers && isJob(p) && proposal(p.code);
            if (!j) return code(p.lang || 'code', p.code, 'Copy code');
            const cut = i === parts.length - 1 && l.text.length >= LONG && l.text.endsWith('…');
            if (!cut) jobs.push(j);
            return code(
              j.title,
              j.body,
              'Copy prompt',
              j.text,
              cut
                ? el('p', { class: 'offer' }, 'The rest of this job is missing. Ask Hermes for it again, on its own.')
                : offers.one(j),
            );
          })
        : [block(l.text, false, TALL)];
    if (jobs.length > 1) body.push(offers.all(jobs));
    log.append(el('div', { class: 'msg ' + l.kind }, tools(l.text, l.kind === 'you'), ...body));
  }
  const tools = (text, card) =>
    !hidden &&
    el(
      'div',
      { class: 'tools' },
      card && el('button', { type: 'button', class: 'mini', onclick: () => onBoard(text) }, 'To board'),
      copyButton('Copy', text),
    );
  function rebuild() {
    log.replaceChildren();
    if (!all.length) log.append(el('p', { class: 'empty' }, empty));
    for (const l of all) add(l);
  }
  /** What "Copy all" gives: plain text that reads like a terminal session. */
  const transcript = () =>
    all.map((l) => (({ you: '> ', tool: '  $ ', note: '  # ', error: '  ! ' })[l.kind] ?? '') + l.text).join('\n');

  const every = el('button', {
    type: 'button',
    class: 'mini',
    onclick: () => {
      fold = fold === 'all' ? 'none' : 'all';
      for (const d of log.querySelectorAll('details'))
        if (fold === 'all' || !d.matches('.out')) d.open = fold === 'none';
      name();
      onFold?.(fold);
      down();
    },
  });
  const name = () => {
    every.textContent = fold === 'all' ? 'Expand all' : 'Collapse all';
  };
  name();
  const copyAll = copyButton('Copy all', transcript);
  bar.append(every, copyAll);

  readable(log);
  // Like a terminal: typing or pasting here goes to the prompt, if there is one.
  if (onType) {
    log.addEventListener('keydown', (e) => {
      if (e.target !== log || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.key.length === 1 && e.key !== ' ') onType('');
      else if (e.key === 'Enter') {
        e.preventDefault();
        onType('');
      }
    });
    log.addEventListener('click', (e) => {
      if (!byTouch() && !selecting() && !e.target.closest('button,summary,a')) onType('');
    });
    document.addEventListener('paste', (e) => {
      if (document.querySelector('dialog[open]')) return;
      if (!log.contains(document.activeElement) && document.activeElement !== document.body) return;
      const text = e.clipboardData?.getData('text/plain');
      if (text && log.offsetParent) {
        e.preventDefault();
        onType(text);
      }
    });
  }

  return {
    show(list, whenEmpty) {
      all = list.reduce(put, []);
      empty = whenEmpty;
      pinned = true;
      rebuild();
      log.scrollTop = log.scrollHeight;
    },
    add(line) {
      if (!all.length) log.replaceChildren();
      put(all, line);
      add(line);
      while (all.length > MOST && log.children.length > 1 && !selecting()) {
        const first = log.firstElementChild;
        all.splice(0, first.steps?.length ?? 1);
        first.remove();
      }
      down();
    },
    hide(on) {
      hidden = on;
      copyAll.hidden = on;
      rebuild();
      down();
    },
    /** Something else changed, such as the board. */
    again() {
      for (const row of log.querySelectorAll('.offer')) row.again?.();
    },
    asked: () => all.filter((l) => l.kind === 'you').map((l) => l.text),
  };
}
