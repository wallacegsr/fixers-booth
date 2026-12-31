// Shows an answer the way it was meant: headings, lists, tables, bold and links. Agents write these with the signs of Markdown.
// Only text and a fixed set of elements come out, so nothing in an answer can become markup, load anything or run.
import { el } from './dom.js';

const DEEP = 6;
const HEAD = /^ {0,3}(#{1,6})[ \t]+(\S.*)$/;
const ITEM = /^( *)([-*+]|\d{1,9}[.)])(?:[ \t]+(\S.*)|[ \t]*)$/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const blank = (l) => !l.trim();
const indent = (l) => l.length - l.trimStart().length;
const rule = (l) => RULE.test(l.replace(/[ \t]/g, ''));

/** The cells of a table row. A stroke inside code or after a backslash belongs to the text. */
function cells(line) {
  const all = [];
  let cell = '';
  let code = false;
  const s = line.trim();
  for (let i = s[0] === '|' ? 1 : 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') {
      cell += '|';
      i++;
    } else if (s[i] === '|' && !code) {
      all.push(cell.trim());
      cell = '';
    } else {
      if (s[i] === '`') code = !code;
      cell += s[i];
    }
  }
  if (cell.trim() || !s.endsWith('|')) all.push(cell.trim());
  return all;
}
/** Whether a table starts here: a row with strokes, and under it one with only dashes. */
function sides(lines, i) {
  const under = lines[i + 1];
  if (!lines[i].includes('|') || !under?.includes('-') || !/^[ \t|:-]+$/.test(under)) return null;
  const marks = cells(under);
  if (marks.length !== cells(lines[i]).length || !marks.every((m) => /^:?-+:?$/.test(m))) return null;
  return marks.map((m) => (m.endsWith(':') ? (m.startsWith(':') ? 'center' : 'right') : ''));
}
/** Whether something other than more text starts here. */
const starts = (lines, i) => {
  const l = lines[i];
  const item = l.match(ITEM);
  return (
    HEAD.test(l) ||
    /^ {0,3}>/.test(l) ||
    rule(l) ||
    !!(item?.[3] && (!/\d/.test(item[2]) || parseInt(item[2], 10) === 1)) ||
    !!sides(lines, i)
  );
};

/** Splits text into blocks. */
export function blocks(text, depth = 0) {
  const lines = (Array.isArray(text) ? text : text.split('\n')).map((l) =>
    l.replace(/^[ \t]+/, (s) => s.replaceAll('\t', '    ')),
  );
  const out = [];
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (blank(l)) {
      i++;
      continue;
    }
    const head = l.match(HEAD);
    if (head) {
      let t = head[2].trimEnd();
      let end = t.length;
      while (t[end - 1] === '#') end--;
      if (end < t.length && (!end || /\s/.test(t[end - 1]))) t = t.slice(0, end).trimEnd();
      if (t) out.push({ is: 'head', level: head[1].length, text: t });
      i++;
      continue;
    }
    if (rule(l)) {
      out.push({ is: 'rule' });
      i++;
      continue;
    }
    if (depth < DEEP && /^ {0,3}>/.test(l)) {
      const inside = [];
      for (; i < lines.length && /^ {0,3}>/.test(lines[i]); i++) inside.push(lines[i].replace(/^ {0,3}> ?/, ''));
      out.push({ is: 'quote', blocks: blocks(inside, depth + 1) });
      continue;
    }
    const align = sides(lines, i);
    if (align) {
      const head2 = cells(l);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) {
        const row = cells(lines[i]);
        const last = align.length - 1; // what does not fit goes there, so nothing gets lost
        rows.push(row.length > last + 1 ? [...row.slice(0, last), row.slice(last).join(' | ')] : row);
      }
      out.push({ is: 'table', head: head2, align, rows });
      continue;
    }
    const first = l.match(ITEM);
    if (depth < DEEP && first) {
      const from = first[1].length;
      const numbered = /\d/.test(first[2]);
      const items = [];
      for (;;) {
        const m = lines[i]?.match(ITEM);
        if (!m || Math.abs(m[1].length - from) > 1 || /\d/.test(m[2]) !== numbered || rule(lines[i])) break;
        const inside = [m[3] ?? ''];
        const mine = m[1].length + m[2].length + 1;
        i++;
        // What is further in belongs to this item, also after an empty line.
        for (;;) {
          let j = i;
          while (j < lines.length && blank(lines[j])) j++;
          if (j >= lines.length || indent(lines[j]) < from + 2) break;
          for (; i < j; i++) inside.push('');
          inside.push(lines[i].slice(Math.min(indent(lines[i]), mine)));
          i++;
        }
        const task = inside[0].match(/^\[([ xX])\][ \t]+(\S.*)$/);
        if (task) inside[0] = task[2];
        items.push({
          ...(numbered ? { n: parseInt(m[2], 10) } : {}),
          ...(task ? { done: task[1] !== ' ' } : {}),
          blocks: blocks(inside, depth + 1),
        });
        let next = i;
        while (next < lines.length && blank(lines[next])) next++;
        const more = lines[next]?.match(ITEM);
        if (more && Math.abs(more[1].length - from) <= 1 && /\d/.test(more[2]) === numbered) i = next;
      }
      out.push({ is: 'list', numbered, items });
      continue;
    }
    // Everything else is text, or a drawing when all of it is set in.
    const part = [l];
    for (i++; i < lines.length && !blank(lines[i]) && !starts(lines, i); i++) {
      if (/^=+\s*$/.test(lines[i])) break;
      part.push(lines[i]);
    }
    const line = lines[i]?.trim() ?? '';
    if (part.length === 1 && /^(?:=+|-{3,})$/.test(line)) {
      out.push({ is: 'head', level: line[0] === '=' ? 1 : 2, text: l.trim() });
      i++;
      continue;
    }
    const least = Math.min(...part.map(indent));
    out.push({ is: least >= 4 ? 'drawing' : 'text', text: part.map((x) => x.slice(least).trimEnd()).join('\n') });
  }
  return out;
}

const WORD = /[\p{L}\p{N}_]/u;
const SIGN = /[!-/:-@[-`{-~]/;
/** What stands between the round brackets of a link: an address, and sometimes a title. Anything else is just text. */
const GOAL = /^(?:<([^<>\n]+)>|([^\s<>]+))(?:\s+("[^"]*"|'[^']*'|\([^()]*\)))?$/;
/** Where a mark such as ** is closed again. What is inside code does not count. */
function closing(s, from, mark) {
  for (let i = from; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '`') {
      let n = 1;
      while (s[i + n] === '`') n++;
      const end = s.indexOf('`'.repeat(n), i + n);
      i = end < 0 ? i + n - 1 : end + n - 1;
    } else if (s.startsWith(mark, i)) {
      let run = mark.length;
      while (s[i + run] === mark[0]) run++;
      const at = i + run - mark.length;
      const fits = mark.length === 2 || run !== 2;
      if (i > from && fits && !/\s/.test(s[i - 1]) && !(mark.length === 1 && WORD.test(s[i + run] ?? ' '))) return at;
      i += run - 1;
    }
  }
  return -1;
}
/** The end of an address written out in a sentence. The full stop after it is not part of it. */
function ending(s, from) {
  let end = from;
  let open = 0; // brackets that are not closed, or below zero for too many closed ones
  for (; end < s.length && end - from < 2000 && !/[\s<>"`|]/.test(s[end]); end++)
    open += s[end] === '(' ? 1 : s[end] === ')' ? -1 : 0;
  for (; end > from; end--) {
    const c = s[end - 1];
    if (c === ')') {
      if (open >= 0) break;
      open++;
    } else if (!/[.,;:!?'*_~\]]/.test(c)) break;
  }
  return end;
}
/** The other end of a bracket, not too far away. */
function pair(s, from, open, close, most) {
  let deep = 0;
  for (let i = from; i < s.length && i - from < most; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === open) deep++;
    else if (s[i] === close && !--deep) return i;
  }
  return -1;
}
/** Splits a line of text into plain text, bold, italic, struck out, code and links. */
export function inline(s, depth = 0) {
  const out = [];
  const none = new Set(); // marks that are never closed, so each is only looked for once
  let plain = '';
  const add = (part) => {
    if (plain) out.push(plain);
    plain = '';
    out.push(part);
  };
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '\\' && SIGN.test(s[i + 1] ?? '')) {
      plain += s[i + 1];
      i += 2;
      continue;
    }
    if (c === '`') {
      let n = 1;
      while (s[i + n] === '`') n++;
      const ticks = '`'.repeat(n);
      let end = none.has(ticks) ? -1 : s.indexOf(ticks, i + n);
      while (end >= 0 && s[end + n] === '`') {
        let past = end + n;
        while (s[past] === '`') past++;
        end = s.indexOf(ticks, past);
      }
      if (end >= 0) {
        const code = s.slice(i + n, end);
        add({ is: 'code', text: code.startsWith(' ') && code.endsWith(' ') && code.trim() ? code.slice(1, -1) : code });
        i = end + n;
      } else {
        none.add(ticks);
        plain += ticks;
        i += n;
      }
      continue;
    }
    if (depth < DEEP && (c === '*' || c === '_' || c === '~')) {
      const two = s[i + 1] === c;
      const mark = two ? c + c : c;
      const before = s[i - 1] ?? ' ';
      const after = s[i + mark.length] ?? ' ';
      const free = !WORD.test(before) && (two || !'/\\.'.includes(before));
      // Two low strokes can mean bold too, but here that is nearly always a name such as __init__.
      const known = mark === '**' || (free && ['*', '_', '~~'].includes(mark));
      if (known && !none.has(mark) && !/\s/.test(after)) {
        const end = closing(s, i + mark.length, mark);
        if (end > 0) {
          add({
            is: two ? (c === '~' ? 'del' : 'strong') : 'em',
            parts: inline(s.slice(i + mark.length, end), depth + 1),
          });
          i = end + mark.length;
          continue;
        }
        none.add(mark);
      }
      let run = 1;
      while (s[i + run] === c) run++;
      plain += s.slice(i, i + run);
      i += run;
      continue;
    }
    const image = c === '!' && s[i + 1] === '[';
    if (depth < DEEP && (c === '[' || image)) {
      const from = image ? i + 1 : i;
      const end = pair(s, from, '[', ']', 600);
      const last = end > 0 && s[end + 1] === '(' ? pair(s, end + 1, '(', ')', 2000) : -1;
      const goal =
        last > 0 &&
        s
          .slice(end + 2, last)
          .trim()
          .match(GOAL);
      const to = goal ? (goal[1] ?? goal[2]) : '';
      // Code such as list[0](x) looks like a link too.
      if (to && (image || !WORD.test(s[i - 1] ?? ' ') || address(to))) {
        const label = s.slice(from + 1, end);
        add({
          is: 'link',
          to,
          title: goal[3]?.slice(1, -1),
          parts: inline(label || (image ? 'picture' : to), depth + 1),
        });
        i = last + 1;
        continue;
      }
    }
    if (c === 'h' && /^https?:\/\/[^\s<>]/.test(s.slice(i, i + 9)) && !WORD.test(s[i - 1] ?? ' ')) {
      const end = ending(s, i);
      const to = s.slice(i, end);
      add({ is: 'link', to, parts: [to] });
      i = end;
      continue;
    }
    if (c === '<') {
      const line = s.slice(i, i + 6).match(/^<br ?\/?>/i);
      if (line) {
        plain += '\n';
        i += line[0].length;
        continue;
      }
      if (/^https?:/.test(s.slice(i + 1, i + 7))) {
        const end = s.indexOf('>', i);
        if (end > 0 && end - i < 2000 && !/\s/.test(s.slice(i, end))) {
          const to = s.slice(i + 1, end);
          add({ is: 'link', to, parts: [to] });
          i = end + 1;
          continue;
        }
      }
    }
    plain += c;
    i++;
  }
  if (plain) out.push(plain);
  return out;
}

/** Only addresses of web pages and mail can be opened. */
export function address(to) {
  try {
    const u = new URL(to);
    return /^(?:https?|mailto):$/.test(u.protocol) ? u : null;
  } catch {
    return null;
  }
}
// ---- what can be opened here besides links: pictures an agent named, and pages of the app it works on
const PICTURE = /\.(?:png|jpe?g|gif|webp|svg)$/i;
const SHOTS = /shot|screen|picture|image|render|capture|gallery/i;
const APP = /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})([/?#]\S*)?$/i;
const PATHS = /(?<=^|[\s("'])((?:[\w@+.~-]*\/)+[\w@+.~-]*|[\w@+.~-]+\.(?:png|jpe?g|gif|webp|svg))/gi;
/** The folders an answer names. A picture that stands there without one is often in one of these. */
export function folders(text) {
  const all = new Set(
    [...text.matchAll(/(?<=^|[\s`"'(*])(?:[\w@+.~-]*\/)+/gm)].map((m) => m[0]).filter((f) => f.length > 1),
  );
  const first = (f) => (SHOTS.test(f) ? 0 : 2) + (/^[~.]{0,2}\//.test(f) ? 0 : 1);
  return [...all].sort((a, b) => first(a) - first(b)).slice(0, 5);
}
/** What a piece of text leads to: "path" for pictures, or "port" and "page" for an app. "shots" is whether folders have pictures here. */
export function goal(text, { app, shots }) {
  if (text.length > 1000 || /[\n{}<>$]/.test(text)) return null;
  const [, port, page = '/'] = text.match(APP) ?? [];
  if (port) return app ? { port: Number(port), page: page.replace(/^(?!\/)/, '/') } : null;
  if (/^\/[^\s?]*\?\S*$/.test(text)) return app ? { port: 0, page: text } : null;
  const path = text.replace(/^file:\/\//, '');
  if (/^[a-z][\w+.-]*:|^\/\//i.test(path)) return null;
  if (PICTURE.test(path))
    return path.includes('*') ? (path.includes('/') ? { path: path.replace(/[^/]*\*.*/, '') } : null) : { path };
  const folder = /^(?:[~.]{0,2}\/)?(?:[^/\s*?]+\/)*[^/\s*?]+\/?$/.test(path) && path.includes('/');
  if (folder && (path.endsWith('/') ? shots : path[0] === '/' && SHOTS.test(path) && !/\.\w+$/.test(path)))
    return { path };
  return null;
}
let see = null; // set while an answer is drawn
/** A piece of an answer that opens something here. Without a goal it stays what it was. */
function opens(text, node) {
  const to = see && goal(text, see);
  if (!to) return node;
  const { open } = see;
  const go = (e) => {
    e.preventDefault();
    open(to);
  };
  return el('a', { href: '#', class: 'see', title: 'Open it here', onclick: go }, node);
}
/** Text with the paths in it made to open. */
function plain(text) {
  if (!see) return [text];
  return text
    .split(PATHS)
    .map((t, i) => {
      if (i % 2 === 0) return t;
      const end = t.match(/(?<!\.)\.*$/)[0]; // the full stop of the sentence
      const path = end ? t.slice(0, -end.length) : t;
      const node = opens(path, path);
      return node === path ? t : [node, end];
    })
    .flat();
}
const words = (parts) => parts.map((p) => (typeof p === 'string' ? p : (p.text ?? words(p.parts)))).join('');
const bare = (s) => s.replace(/^https?:\/\//, '').replace(/\/$/, '');
function link({ to, title, parts }) {
  const u = address(to);
  const label = words(parts);
  const here = see && goal(to, see);
  if (here) {
    const own = see;
    see = null; // no link inside a link
    const inside = draw(parts);
    see = own;
    return [opens(to, el('span', {}, ...inside)), label === to ? '' : el('small', {}, ` (${to})`)];
  }
  if (!u)
    return [...draw(parts), bare(label) === bare(to) && !title ? '' : ` (${[to, title].filter(Boolean).join(' ')})`];
  // A link can say one thing and lead somewhere else, so where it leads is always there to see.
  // That includes an address with a name before the @, which can look like another site.
  const plain = !u.username && !u.password && (bare(label) === bare(to) || bare(label) === bare(u.href));
  const where = u.protocol === 'mailto:' ? u.pathname : u.host;
  return [
    el(
      'a',
      { href: u.href, target: '_blank', rel: 'noopener noreferrer', title: [u.href, title].filter(Boolean).join('\n') },
      ...draw(parts),
    ),
    plain ? '' : el('small', {}, ` (${where})`),
  ];
}
function draw(parts) {
  return parts.flatMap((p) => {
    if (typeof p === 'string') return plain(p);
    if (p.is === 'code') return opens(p.text, el('code', {}, p.text));
    if (p.is === 'link') return link(p);
    return el(p.is, {}, ...draw(p.parts));
  });
}
const shown = (text) => draw(inline(text));
function block(b) {
  switch (b.is) {
    case 'head':
      return el('h' + Math.min(6, b.level + 2), {}, ...shown(b.text));
    case 'rule':
      return el('hr');
    case 'quote':
      return el('blockquote', {}, ...b.blocks.map(block));
    case 'table':
      return el(
        'div',
        { class: 'wide', tabIndex: 0 },
        el(
          'table',
          {},
          el('thead', {}, el('tr', {}, ...b.head.map((c, i) => el('th', { class: b.align[i] }, ...shown(c))))),
          el(
            'tbody',
            {},
            ...b.rows.map((r) => el('tr', {}, ...r.map((c, i) => el('td', { class: b.align[i] }, ...shown(c))))),
          ),
        ),
      );
    case 'list':
      return el(
        b.numbered ? 'ol' : 'ul',
        {},
        ...b.items.map((item) =>
          el(
            'li',
            { value: item.n, class: item.done === undefined ? '' : 'task' },
            item.done === undefined ? '' : el('span', {}, item.done ? '☑ ' : '☐ '),
            ...item.blocks.map(block),
          ),
        ),
      );
    case 'drawing':
      return el('pre', {}, b.text);
    default:
      return el('p', {}, ...shown(b.text));
  }
}
/** "with" says what can be opened from here, and how: see goal(). Without it, only links can. */
export function format(text, how = null) {
  see = how;
  try {
    return el('div', { class: 'md' }, ...blocks(text).map(block));
  } finally {
    see = null;
  }
}
/** Whether an answer is about pictures, so that a folder in it is likely to have some. */
export const pictured = (text) => SHOTS.test(text) || /\.(?:png|jpe?g|gif|webp|svg)\b/i.test(text);
/** A line without the signs, for when it stands alone. */
export const unsigned = (line) => words(inline(line.replace(/^[ \t]*(?:#{1,6}|>|[-*+]|\d{1,9}[.)])[ \t]+/, '')));
