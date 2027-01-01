// The files a job changed, folded away, with the changed lines in each. Nothing is read until it is needed.
import { copyButton, diff, el } from './dom.js';

const sums = (f) => [f.added && `+${f.added}`, f.removed && `−${f.removed}`].filter(Boolean).join(' ');
const WORD = { added: 'new', deleted: 'deleted' };
/** The files as a list for an agent, as far as they fit. */
export function named({ files, total }) {
  const rows = [];
  for (let room = 2000; rows.length < files.length;) {
    const f = files[rows.length];
    const row = `- ${f.file.replace(/\s+/g, ' ')}${WORD[f.status] ? ` (${WORD[f.status]})` : ''}`;
    if ((room -= row.length + 1) < 0) break;
    rows.push(row);
  }
  if (total > rows.length) rows.push(`- and ${total - rows.length} more`);
  return rows.join('\n');
}

/**
 * "review" adds comments on lines, with "send" to pass them on. "picked" adds a box to each file, and is told which are ticked, or
 * null for all of them. "onList" is told when there is a new list. Without "tab" the list folds away by itself. With it, the list opens
 * and closes with a button elsewhere: "tab" gets how many files there are and how many lines changed, or nothing if there is no list.
 */
export function createChanges(root, { list, patch, review, send, picked, onList, tab, home }) {
  let id = '';
  let stamp = '';
  let got = null;
  let read = null; // the stamp the list belongs to
  let timer = 0;
  let turn = 0;
  let hidden = false;
  let open = !tab;
  const nodes = new Map();
  const left = new Set(); // files without a tick
  const met = new Set();
  const total = el('span');
  const files = el('div', { class: 'files' });
  const every = el('input', {
    type: 'checkbox',
    onchange: () => {
      for (const f of got.files)
        if (every.checked) left.delete(f.file);
        else left.add(f.file);
      ticks();
    },
  });
  const all = picked && el('label', { class: 'every' }, every, 'All files');
  const bar = review && el('div', { class: 'send', hidden: true });
  const body = tab ? files : el('details', {}, el('summary', {}, el('b', {}, 'Changed files'), total), all, files);
  root.append(...[body, bar].filter(Boolean));
  /** The boxes, and what they add up to. */
  function ticks() {
    if (!picked || !got) return;
    const on = got.files.filter((f) => !left.has(f.file)).map((f) => f.file);
    for (const [name, node] of nodes) node.parentNode.firstElementChild.checked = !left.has(name);
    every.checked = on.length === got.files.length;
    every.indeterminate = on.length > 0 && !every.checked;
    picked(every.checked ? null : on, got.total);
  }

  async function load() {
    const mine = ++turn;
    const at = stamp;
    try {
      const r = await list(id);
      if (mine === turn) {
        got = r;
        read = at;
        draw();
        onList?.();
      }
    } catch {
      /* tried again at the next change */
    }
  }
  const writing = (node) => !!node.querySelector('form');
  function fresh(f, node) {
    node.dataset.key = stamp;
    return fill(f, node);
  }
  /** Brings a file you just opened or closed into view. Only the list moves, and not the page around it. */
  function reveal(node) {
    if (!node.isConnected) return; // you went to another job meanwhile
    const [it, list] = [node.getBoundingClientRect(), files.getBoundingClientRect()];
    files.scrollTop += Math.min(it.top - list.top, Math.max(0, it.bottom - list.bottom));
  }
  /** What had to wait while someone was writing. */
  function finished(f, node) {
    if (!got?.files.some((x) => x.file === f.file)) draw();
    else if (!node.dataset.key && node.open) void fresh(f, node);
  }
  /** Before another job or project takes this place. */
  const leave = () => {
    for (const form of root.querySelectorAll('form.remark')) form.leave();
  };
  const empty = () => !got?.total && !(bar && !bar.hidden) && !root.querySelector('form.remark');
  /** Comments that were not sent yet stay in sight, also when the list is closed. */
  function there() {
    tab?.(empty() ? null : { total: got?.total ?? 0, sums: got ? sums(got) : '' });
    if (tab) files.hidden = !open;
    root.hidden = empty() || (!open && !(bar && !bar.hidden));
  }
  async function fill(f, node) {
    const body = node.lastElementChild;
    const mine = node.dataset.key;
    if (!body.childElementCount) body.replaceChildren(el('p', {}, 'Reading…'));
    try {
      const text = await patch(id, f.file);
      if (writing(node)) node.dataset.key = '';
      else if (node.dataset.key === mine && node.shown !== text) {
        const old = body.querySelector('pre');
        const at = old?.contains(document.activeElement);
        const pre = review ? review.lines(id, f.file, text, () => finished(f, node), old) : el('pre', {}, diff(text));
        const [x, y] = [old?.scrollLeft ?? 0, files.scrollTop];
        body.replaceChildren(el('div', { class: 'tools' }, copyButton('Copy changes', text)), pre);
        node.shown = text;
        pre.scrollLeft = x;
        files.scrollTop = y;
        if (at) pre.focus({ preventScroll: true });
      }
    } catch (e) {
      node.shown = null;
      if (!writing(node)) body.replaceChildren(el('p', {}, e.message));
      node.dataset.key = '';
    }
  }
  function draw() {
    said();
    there();
    if (!got) return;
    total.textContent = `${got.total} file${got.total === 1 ? '' : 's'}  ${sums(got)}`;
    if (hidden) {
      nodes.clear();
      files.replaceChildren(el('p', {}, 'Hidden'));
      if (all) all.hidden = true;
      return;
    }
    const names = new Set(got.files.map((f) => f.file));
    for (const [name, node] of nodes)
      if (!names.has(name) && !writing(node)) {
        (picked ? node.parentNode : node).remove();
        nodes.delete(name);
      }
    for (const name of met)
      if (!names.has(name)) {
        met.delete(name);
        left.delete(name);
      }
    const some = left.size > 0; // once you have picked, a file that turns up later is not in your commit by itself
    for (const name of names)
      if (!met.has(name)) {
        met.add(name);
        if (some) left.add(name);
      }
    let at = files.firstChild;
    for (const f of got.files) {
      let node = nodes.get(f.file);
      if (!node) {
        node = el(
          'details',
          {
            class: 'file',
            ontoggle: async () => {
              if (node.open && !node.dataset.key && !writing(node)) await fresh(f, node);
              reveal(node);
            },
          },
          el('summary', {}, el('b', {}, f.file), el('span')),
          el('div', { class: 'block' }),
        );
        nodes.set(f.file, node);
        if (picked)
          el(
            'div',
            { class: 'choice' },
            el('input', {
              type: 'checkbox',
              'aria-label': `Commit ${f.file}`,
              onchange: (e) => {
                if (e.target.checked) left.delete(f.file);
                else left.add(f.file);
                ticks();
              },
            }),
            node,
          );
      }
      node.querySelector('span').textContent = [WORD[f.status], sums(f)].filter(Boolean).join(' ');
      if (node.dataset.key && node.dataset.key !== stamp) {
        node.dataset.key = '';
        if (node.open && !writing(node)) void fresh(f, node); // whoever is writing a comment is not disturbed
      }
      const row = picked ? node.parentNode : node;
      if (row === at) at = at.nextSibling;
      else files.insertBefore(row, at); // what is in its place stays there, so writing in it goes on
    }
    if (all) all.hidden = got.files.length < 2;
    ticks();
    while (at) {
      const next = at.nextSibling;
      if (!at.querySelector('form')) at.remove();
      at = next;
    }
    if (got.total > got.files.length)
      files.append(el('p', { class: 'rest' }, `And ${got.total - got.files.length} more.`));
  }
  /** What waits to be sent, if anything. */
  function said() {
    if (!bar) return;
    const n = id && !hidden ? review.of(id).length : 0;
    const key = n && `${id} ${n}`;
    if (bar.key === key) return; // so a button you are at stays there
    bar.key = key;
    const at = bar.contains(document.activeElement);
    bar.hidden = !n;
    if (at && !n) (home?.() ?? root.querySelector('summary'))?.focus({ preventScroll: true });
    if (!n) return;
    bar.replaceChildren(
      el('span', {}, n === 1 ? '1 comment, not sent yet' : `${n} comments, not sent yet`),
      el('button', { type: 'button', class: 'act main', onclick: () => send(id) }, 'Send'),
      el(
        'button',
        {
          type: 'button',
          class: 'act',
          onclick: () => {
            review.clear(id);
            again();
          },
        },
        'Discard',
      ),
    );
  }
  /** Draws open files anew, for comments that have gone. */
  function again() {
    for (const pre of files.querySelectorAll('pre.review')) pre.redraw();
  }
  return {
    said() {
      said();
      there();
    },
    /** Opens or closes the list. */
    open(on) {
      open = on;
      there();
    },
    again,
    /** The files, once the list is up to date. */
    now: () => (read === stamp ? got : null),
    /** Shows this job. The stamp changes when the job may have changed more files. */
    show(next, mark) {
      if (next !== id) {
        leave();
        id = next;
        stamp = mark;
        got = read = null;
        turn++;
        clearTimeout(timer);
        timer = 0;
        nodes.clear();
        left.clear();
        met.clear();
        files.replaceChildren();
        said();
        there();
        if (id) void load();
      } else if (id && mark !== stamp) {
        stamp = mark;
        timer ||= setTimeout(() => {
          timer = 0;
          void load();
        }, 1200);
      }
    },
    hide(on) {
      leave();
      hidden = on;
      nodes.clear();
      files.replaceChildren();
      draw();
    },
  };
}
