// The files a job changed, folded away, with the changed lines in each. Nothing is read until it is needed.
import { copyButton, diff, el } from './dom.js';

const sums = (f) => [f.added && `+${f.added}`, f.removed && `−${f.removed}`].filter(Boolean).join(' ');
const WORD = { added: 'new', deleted: 'deleted' };

export function createChanges(root, { list, patch, say }) {
  let id = '';
  let stamp = '';
  let got = null;
  let timer = 0;
  let turn = 0;
  let hidden = false;
  const nodes = new Map();
  const total = el('span');
  const files = el('div', { class: 'files' });
  root.append(el('details', {}, el('summary', {}, el('b', {}, 'Changed files'), total), files));

  async function load() {
    const mine = ++turn;
    try {
      const r = await list(id);
      if (mine === turn) {
        got = r;
        draw();
      }
    } catch {
      /* tried again at the next change */
    }
  }
  async function fill(f, node) {
    const body = node.lastElementChild;
    const mine = node.dataset.key;
    if (!body.childElementCount) body.replaceChildren(el('p', {}, 'Reading…'));
    try {
      const text = await patch(id, f.file);
      if (node.dataset.key === mine)
        body.replaceChildren(
          el('div', { class: 'tools' }, copyButton('Copy changes', text)),
          el('pre', {}, diff(text)),
        );
    } catch (e) {
      body.replaceChildren(el('p', {}, e.message));
      node.dataset.key = '';
    }
  }
  function draw() {
    root.hidden = !got?.total;
    if (root.hidden) return;
    total.textContent = `${got.total} file${got.total === 1 ? '' : 's'}  ${sums(got)}`;
    if (hidden) {
      nodes.clear();
      files.replaceChildren(el('p', {}, say('')));
      return;
    }
    const names = new Set(got.files.map((f) => f.file));
    for (const [name, node] of nodes)
      if (!names.has(name)) {
        node.remove();
        nodes.delete(name);
      }
    for (const f of got.files) {
      let node = nodes.get(f.file);
      if (!node) {
        node = el(
          'details',
          {
            class: 'file',
            ontoggle: () => {
              if (node.open && !node.dataset.key) {
                node.dataset.key = stamp;
                void fill(f, node);
              }
            },
          },
          el('summary', {}, el('b', {}, f.file), el('span')),
          el('div', { class: 'block' }),
        );
        nodes.set(f.file, node);
      }
      node.querySelector('span').textContent = [WORD[f.status], sums(f)].filter(Boolean).join(' ');
      if (node.dataset.key && node.dataset.key !== stamp) {
        node.dataset.key = node.open ? stamp : '';
        if (node.open) void fill(f, node);
      }
      files.append(node);
    }
    if (got.total > got.files.length) {
      files.querySelector('.rest')?.remove();
      files.append(el('p', { class: 'rest' }, `And ${got.total - got.files.length} more.`));
    } else files.querySelector('.rest')?.remove();
  }
  return {
    /** Shows this job. The stamp changes when the job may have changed more files. */
    show(next, mark) {
      if (next !== id) {
        id = next;
        stamp = mark;
        got = null;
        turn++;
        clearTimeout(timer);
        timer = 0;
        nodes.clear();
        files.replaceChildren();
        root.hidden = true;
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
      hidden = on;
      nodes.clear();
      files.replaceChildren();
      draw();
    },
  };
}
