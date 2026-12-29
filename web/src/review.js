// Comments on changed lines. They wait here until you send them to the agent, all in one message.
import { el } from './dom.js';

/** Which line of the file each line of a patch is: "new" for what is there now, "old" for what was taken out. */
export function numbered(patch) {
  let was = 0;
  let is = 0;
  return patch.split('\n').map((text) => {
    const at = text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (at) {
      was = Number(at[1]);
      is = Number(at[2]);
      return { text };
    }
    if (!was && !is) return { text };
    if (text.startsWith('-')) return { text, side: 'old', line: was++ };
    if (text.startsWith('+')) return { text, side: 'new', line: is++ };
    if (text && !text.startsWith(' ')) return { text }; // such as "\ No newline at end of file", or where a long patch was cut off
    was++;
    return { text, side: 'new', line: is++ };
  });
}
const short = (s) => (s.length > 200 ? s.slice(0, 199) + '…' : s);
/** What the agent gets: where each comment belongs, the line itself, and what you wrote. */
export function message(comments) {
  const by = [...comments].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return [
    by.length === 1 ? 'A comment on your changes:' : `${by.length} comments on your changes:`,
    ...by.map(
      (c) =>
        `${c.file}, ${c.side === 'old' ? `line ${c.line} before your change, which you removed` : `line ${c.line}`}:\n> ${short(c.text)}\n${c.note}`,
    ),
  ].join('\n\n');
}

/** Lines you can comment on: with the mouse, by touch, or with the arrow keys and Enter. */
export function createReview({ onChange }) {
  const all = new Map(); // by job
  const of = (id) => all.get(id) ?? [];
  const keep = (id, list) => {
    if (list.length) all.set(id, list);
    else all.delete(id);
    onChange();
  };
  const voice = el('p', { class: 'unseen', role: 'status' }); // says which line the arrow keys are at
  document.body.append(voice);
  const same = (a, b) => a.file === b.file && a.side === b.side && a.text === b.text;
  /** The line a comment is about, also when it has moved because something above it changed. */
  const find = (rows, c) =>
    rows
      .filter((r) => r.side && same({ ...r, file: c.file }, c))
      .sort((a, b) => Math.abs(a.line - c.line) - Math.abs(b.line - c.line))[0];

  /**
   * Draws a patch. "done" is called when someone has finished writing, for what had to wait. "before" is what this takes the place
   * of, so the line you were at stays picked.
   */
  function lines(id, file, patch, done, before) {
    const rows = numbered(patch);
    const pre = el('pre', {
      class: 'review',
      tabIndex: 0,
      role: 'group',
      'aria-label': `Changes in ${file}. Use the arrow keys to pick a line and Enter to comment on it.`,
    });
    let on = null;
    const plus = el('button', { type: 'button', class: 'add', tabIndex: -1, title: 'Comment on this line' }, '+');
    const pick = (r) => {
      if (on === r) return;
      on?.node.classList.remove('on');
      on = r;
      if (!r) return plus.remove();
      r.node.classList.add('on');
      r.node.prepend(plus);
      return undefined;
    };
    const writing = () => pre.querySelector('form');
    function write(r, old) {
      const open = writing();
      if (open) return open.querySelector('textarea').focus();
      const box = el('textarea', {
        rows: 2,
        maxLength: 2000,
        value: old?.note ?? '',
        placeholder: 'What should change here?',
        'aria-label': `Comment on line ${r.line}`,
      });
      const close = () => {
        form.remove();
        pre.focus({ preventScroll: true });
        done();
      };
      /** Keeps what is written, also when you go to another agent in the middle of it. */
      const save = () => {
        const note = box.value.trim();
        const rest = of(id).filter((c) => c !== old);
        keep(id, note ? [...rest, { file, side: r.side, line: r.line, text: r.text, note }] : rest);
      };
      const form = el(
        'form',
        {
          class: 'remark',
          onsubmit: (e) => {
            e.preventDefault();
            save();
            draw();
            close();
          },
          onkeydown: (e) => {
            e.stopPropagation();
            if (e.key === 'Escape') close();
            if (e.key === 'Enter' && !e.isComposing && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
              e.preventDefault();
              form.requestSubmit();
            }
          },
        },
        box,
        el('button', { class: 'mini' }, old ? 'Save' : 'Add comment'),
        el('button', { type: 'button', class: 'mini', onclick: close }, 'Cancel'),
      );
      form.leave = () => box.value.trim() && save();
      r.node.after(form);
      box.focus();
      return undefined;
    }
    function draw() {
      for (const n of pre.querySelectorAll('.remark:not(form)')) n.remove();
      for (const c of of(id).filter((x) => x.file === file)) {
        const r = find(rows, c);
        if (r) c.line = r.line;
        const node = el(
          'div',
          { class: 'remark' },
          el('p', {}, r ? c.note : `On a line that has changed since: ${c.note}`),
          r && el('button', { type: 'button', class: 'mini', onclick: () => write(r, c) }, 'Edit'),
          el(
            'button',
            {
              type: 'button',
              class: 'mini',
              onclick: () => {
                keep(
                  id,
                  of(id).filter((x) => x !== c),
                );
                draw();
                pre.focus({ preventScroll: true });
              },
            },
            'Remove',
          ),
        );
        if (r) r.node.after(node);
        else pre.prepend(node);
      }
    }
    for (const r of rows) {
      r.node = el('span', { class: { '+': 'plus', '-': 'minus', '@': 'at' }[r.text[0]] ?? '' }, r.text + '\n');
      r.node.row = r;
    }
    pre.append(...rows.map((r) => r.node));
    const under = (e) => e.target.closest?.('pre > span')?.row;
    // Nothing moves while someone is selecting text.
    pre.addEventListener('pointermove', (e) => {
      const r = !e.buttons && e.pointerType === 'mouse' && under(e);
      if (r) pick(r.side ? r : null);
    });
    pre.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse' && !pre.contains(document.activeElement)) pick(null);
    });
    pre.addEventListener('click', (e) => {
      if (e.target === plus) return write(on);
      const r = under(e);
      if (r?.side && getSelection().isCollapsed) pick(r);
      return undefined;
    });
    pre.addEventListener('keydown', (e) => {
      if (e.target !== pre) return;
      const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (by) {
        e.preventDefault();
        const can = rows.filter((r) => r.side);
        const i = can.indexOf(on);
        pick(can[Math.max(0, Math.min(can.length - 1, i < 0 ? 0 : i + by))] ?? null);
        on?.node.scrollIntoView({ block: 'nearest' });
        if (on)
          voice.textContent = `Line ${on.line}${{ '+': ', new', '-': ', removed' }[on.text[0]] ?? ''}: ${on.text.slice(1)}`;
      } else if (e.key === 'Enter' && on) {
        e.preventDefault();
        write(on);
      }
    });
    draw();
    const was = before?.picked();
    if (was) pick(find(rows, { ...was, file }) ?? null);
    return Object.assign(pre, { redraw: draw, picked: () => on });
  }
  return {
    lines,
    of,
    /** Forgets these comments, or all of them. */
    clear: (id, some) => keep(id, some ? of(id).filter((c) => !some.includes(c)) : []),
  };
}
