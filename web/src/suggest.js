// The list that opens where you write a prompt: files of the project after "@", commands of OpenCode after "/", and behind
// "+ Add" everything that can be added. What you pick goes in as plain text, so you see exactly what is sent.
import { byTouch, el } from './dom.js';

const quoted = (path) => (/\s/.test(path) ? `"${path}"` : path);
/** What is being typed in front of the cursor: a command, which has to come first, or a file. */
export function typing(before) {
  const command = before.match(/^\/(\S*)$/);
  if (command) return { kind: 'command', word: command[1], from: 0 };
  const file = before.match(/(?:^|[\s("'])@([^\s@"']*)$/);
  return file && { kind: 'file', word: file[1], from: before.length - file[1].length - 1 };
}
/** The commands that fit, with those that start that way first. */
export function fitting(commands, word) {
  const w = word.toLowerCase();
  const at = (c) => c.name.toLowerCase().indexOf(w);
  return commands.filter((c) => at(c) >= 0).sort((a, b) => Number(at(a) > 0) - Number(at(b) > 0));
}

let count = 0;
/**
 * "at" says where to look: { id } for a job, { repo } for a project (empty when none was picked yet), or nothing when there are
 * only files of your own to add. "pick" opens those.
 */
export function createSuggest({ box, button, at, files, commands, pick }) {
  const id = `suggest-${++count}`;
  const list = el('div', { id, class: 'suggest', role: 'listbox', hidden: true });
  document.body.append(list);
  box.setAttribute('aria-autocomplete', 'list');
  let rows = [];
  let on = 0;
  let asked = 0;
  let picked = false;
  let known = null; // the commands, for as long as the list is open
  const isOpen = () => !list.hidden;
  function close() {
    asked++;
    known = null;
    list.hidden = true;
    rows = [];
    box.removeAttribute('aria-controls');
    box.removeAttribute('aria-activedescendant');
  }
  function mark(n) {
    on = n;
    [...list.children].forEach((c, i) => c.setAttribute('aria-selected', String(!!rows.length && i === n)));
    const now = rows.length ? list.children[n] : null;
    now?.scrollIntoView({ block: 'nearest' });
    if (now) box.setAttribute('aria-activedescendant', now.id);
    else box.removeAttribute('aria-activedescendant');
  }
  /** Above the box, or below it when there is more room. It is outside the panel, which would cut it off. */
  function place() {
    const b = box.getBoundingClientRect();
    const up = b.top > innerHeight - b.bottom;
    list.style.left = `${b.left}px`;
    list.style.width = `${b.width}px`;
    list.style.top = up ? '' : `${b.bottom + 4}px`;
    list.style.bottom = up ? `${innerHeight - b.top + 4}px` : '';
    list.style.maxHeight = `${Math.min(300, (up ? b.top : innerHeight - b.bottom) - 12)}px`;
  }
  /** Shows rows to pick from, or only a few words. */
  function show(name, all, words = '') {
    rows = all;
    list.ariaLabel = name;
    list.replaceChildren(
      ...(all.length
        ? all.map((r, i) =>
            el(
              'div',
              {
                id: `${id}-${i}`,
                role: 'option',
                onpointermove: () => on !== i && mark(i),
                onclick: () => take(r),
              },
              el('b', {}, r.label),
              r.about && el('span', {}, r.about),
            ),
          )
        : [el('p', {}, words)]),
    );
    list.hidden = false;
    box.setAttribute('aria-controls', id);
    place();
    mark(0);
  }
  /** Puts text in the box the way typing does, so it can be undone. "done" is when nothing more has to be picked for it. */
  function put(from, to, text, done = false) {
    picked = done;
    box.focus({ preventScroll: true });
    box.setSelectionRange(from, to);
    if (document.execCommand('insertText', false, text)) return;
    box.setRangeText(text, from, to, 'end');
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function take(row) {
    close();
    row.take();
  }
  async function look() {
    const where = at();
    const end = box.selectionStart;
    const now = where && !box.readOnly && end === box.selectionEnd && typing(box.value.slice(0, end));
    if (!now) return close();
    const name = now.kind === 'file' ? 'Files in the project' : 'Commands of OpenCode';
    if ('repo' in where && !where.repo)
      return show(name, [], 'Pick a project first. Then its files and commands show here.');
    const mine = ++asked;
    const slow = setTimeout(() => mine === asked && !rows.length && show(name, [], 'Looking…'), 250);
    try {
      const got =
        now.kind === 'file' ? await files(where, now.word) : fitting(await (known ??= commands(where)), now.word);
      if (mine !== asked) return undefined;
      /** What was typed makes way for what was picked, with a space behind it. */
      const swap = (text) => {
        const spaced = /^\s/.test(box.value.slice(end));
        put(now.from, end, spaced ? text : text + ' ', true);
        if (spaced) box.setSelectionRange(now.from + text.length + 1, now.from + text.length + 1);
      };
      const all =
        now.kind === 'command'
          ? got.map((c) => ({ label: `/${c.name}`, about: c.about, take: () => swap(`/${c.name}`) }))
          : got.map((path) => ({
              label: path,
              // A folder opens, so you can go on to what is in it.
              take: () =>
                path.endsWith('/') && !/\s/.test(path) ? put(now.from, end, `@${path}`) : swap(quoted(path)),
            }));
      if (now.kind === 'file' && now.word.endsWith('/') && got.length)
        all.unshift({ label: now.word, about: 'The whole folder', take: () => swap(now.word) });
      if (all.length) show(name, all);
      else if (now.word) close();
      else show(name, [], 'Nothing here yet.');
    } catch (e) {
      known = null;
      if (mine === asked) show(name, [], e.message);
    } finally {
      clearTimeout(slow);
    }
    return undefined;
  }
  function menu() {
    const start = box.selectionStart;
    show('Add', [
      { label: 'Files and pictures', about: 'Ctrl+U, paste or drop', take: pick },
      {
        label: 'File in the project',
        about: '@',
        take: () => put(start, start, /\S$/.test(box.value.slice(0, start)) ? ' @' : '@'),
      },
      {
        label: 'Command',
        about: '/',
        take() {
          const has = box.value.startsWith('/') ? box.value.match(/^\/\S*/)[0].length : 0;
          put(0, has, '/');
          if (box.value.length === 1) return;
          if (!/^\/\s/.test(box.value)) put(1, 1, ' ');
          box.setSelectionRange(1, 1);
          void look();
        },
      },
    ]);
    if (!byTouch()) box.focus({ preventScroll: true });
  }
  box.addEventListener('input', () => {
    if (picked) close();
    else void look();
    picked = false;
  });
  box.addEventListener('blur', () => document.activeElement !== button && close());
  // Before anything else that listens to these keys: Enter would send, and the arrows bring back earlier prompts.
  box.addEventListener(
    'keydown',
    (e) => {
      if (!isOpen() || e.isComposing || e.keyCode === 229) return;
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return close(); // the cursor goes elsewhere
      if (e.key === 'Escape') close();
      else if (!rows.length || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      else if (e.key === 'ArrowDown') mark((on + 1) % rows.length);
      else if (e.key === 'ArrowUp') mark((on + rows.length - 1) % rows.length);
      else if (e.key === 'Enter' && rows[on].label === box.value)
        return close(); // the whole command is there already, so this sends it
      else if (e.key === 'Enter' || e.key === 'Tab') take(rows[on]);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  box.addEventListener('click', () => isOpen() && close());
  list.addEventListener('pointerdown', (e) => e.preventDefault()); // the cursor stays in the box
  list.addEventListener('mousedown', (e) => e.preventDefault());
  document.addEventListener('pointerdown', (e) => {
    if (isOpen() && !list.contains(e.target) && !button.contains(e.target)) close();
  });
  addEventListener('resize', () => isOpen() && (box.offsetParent ? place() : close()));
  button.addEventListener('click', () => {
    if (isOpen()) close();
    else if (at()) menu();
    else pick();
  });
  return {
    close,
    /** Says on the button what it does here. */
    again() {
      const all = !!at();
      const label = all ? '+ Add' : '+ Add files';
      if (button.textContent === label) return;
      button.textContent = label;
      button.title = all
        ? 'Files and pictures, a file in the project, or a command'
        : 'Pictures, text, code, PDF, Word, Excel and PowerPoint (Ctrl+U)';
    },
  };
}
