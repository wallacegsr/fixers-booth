// The text in Word, Excel and PowerPoint files. Neither agent takes those, but they are zip files with XML in them, and a
// browser can open both by itself.

/** The most that is unpacked from one file. A small file can be made to hold far more. */
const MOST = 60_000_000;
const words = new TextDecoder();

/** Opens a zip file. Gives back how to read one thing in it, as text. */
function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  const parts = new Map();
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const [name, extra, note] = [28, 30, 32].map((o) => v.getUint16(at + o, true));
    parts.set(words.decode(bytes.subarray(at + 46, at + 46 + name)), {
      packed: v.getUint16(at + 10, true) !== 0,
      size: v.getUint32(at + 20, true),
      from: v.getUint32(at + 42, true),
    });
    at += 46 + name + extra + note;
  }
  let room = MOST;
  return async (name) => {
    const p = parts.get(name);
    if (!p) return '';
    const from = p.from + 30 + v.getUint16(p.from + 26, true) + v.getUint16(p.from + 28, true);
    const data = bytes.subarray(from, from + p.size);
    if (!p.packed) return words.decode(data);
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const text = new TextDecoder();
    let out = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return out + text.decode();
      if ((room -= value.length) < 0) throw new Error('Too much in it');
      out += text.decode(value, { stream: true });
    }
  };
}

const SIGNS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) =>
  s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (all, hex, n, name) => {
    const c = hex ? parseInt(hex, 16) : Number(n);
    return name ? (SIGNS[name] ?? all) : c <= 0x10ffff ? String.fromCodePoint(c) : '';
  });
/** Every tag and text in XML. Names come without what is in front of the colon, because makers differ in that. */
const pieces = (xml) => xml.matchAll(/<(\/?)(?:[\w.-]+:)?([\w.-]+)(?![\w.-])([^<>]*?)(\/?)>|[^<]+/g);
/** What an attribute of a tag says. "want" is its name, or a pattern for the whole name. */
function attr(s, want) {
  for (const [, name, value] of s?.matchAll(/\s([^\s="]+)="([^"]*)"/g) ?? [])
    if (typeof want === 'string' ? name === want : want.test(name)) return plain(value);
  return '';
}

/** What a part of the file refers to, such as the sheets of a workbook: by ID, each with where it is and what it is. */
async function links(read, path) {
  const at = path.lastIndexOf('/') + 1;
  const all = new Map();
  for (const [, , name, rest] of pieces(await read(`${path.slice(0, at)}_rels/${path.slice(at)}.rels`)))
    if (name === 'Relationship' && attr(rest, 'TargetMode') !== 'External') {
      const to = new URL(attr(rest, 'Target'), 'http://x/' + path).pathname.slice(1);
      all.set(attr(rest, 'Id'), { to: decodeURIComponent(to), is: attr(rest, 'Type').split('/').at(-1) });
    }
  return all;
}

/** Paragraphs, headings, lists and tables. Word and PowerPoint write them in much the same way. */
function prose(xml) {
  const out = [];
  const rows = []; // a table can be in a cell of another one
  let line = '';
  let sign = '';
  let on = false;
  let about = false;
  let skip = 0;
  const add = (s) => {
    if (rows.length) rows.at(-1).cell += s + ' ';
    else out.push(s);
  };
  for (const [all, close, name, rest, empty] of pieces(xml)) {
    if (!name) {
      if (on && !skip) line += plain(all);
    } else if (name === 'Fallback' || name === 'moveFrom') {
      if (!empty) skip += close ? -1 : 1; // the same once more, for older programs, or where it was before
    } else if (skip) continue;
    else if (name === 't') on = !close && !empty;
    else if (name === 'pPr') about = !close && !empty;
    else if (about && name === 'pStyle') {
      const style = attr(rest, /^(?:\w+:)?val$/);
      const n = style.match(/^(?:Title|Heading ?([1-6]))$/i);
      if (n) sign = '#'.repeat(Number(n[1] ?? 1)) + ' ';
      else if (/^List(?:Bullet|Number)/.test(style)) sign = '- ';
    } else if (about && name === 'numPr') sign ||= '- ';
    else if (name === 'tab' && !about) line += '\t';
    else if (name === 'br' || name === 'cr') line += '\n';
    else if (name === 'p' && (close || empty)) {
      add(line.trim() && sign + line.trimEnd());
      line = sign = '';
    } else if (name === 'tr' && !close) rows.push({ done: [], cell: '' });
    else if (name === 'tc' && close && rows.length) {
      const r = rows.at(-1);
      r.done.push(r.cell.trim().replace(/\s+/g, ' '));
      r.cell = '';
    } else if (name === 'tr' && rows.length) add(`| ${rows.pop().done.join(' | ')} |`);
  }
  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function slides(read, main) {
  const to = await links(read, main);
  const out = [];
  for (const [, , name, rest] of pieces(await read(main)))
    if (name === 'sldId') {
      const text = prose(await read(to.get(attr(rest, /^\w+:id$/))?.to));
      out.push(`## Slide ${out.length + 1}\n\n${text}`.trim());
    }
  return out.join('\n\n');
}

const DAY = 86_400_000;
/** Excel keeps a date as the number of days since 1900, and only how it is shown says that it is one. */
function dated(n, since1904) {
  const t = new Date(Date.UTC(1899, 11, 30) + Math.round((n + (since1904 ? 1462 : 0)) * 86_400) * 1000);
  if (Number.isNaN(t.getTime())) return String(n);
  const [day, time] = t.toISOString().slice(0, 19).split('T');
  const at = time.replace(/:00$/, '');
  return n < 1 ? at : t.getTime() % DAY ? `${day} ${at}` : day;
}
const isDate = (id, code = '') =>
  (id >= 14 && id <= 22) ||
  (id >= 45 && id <= 47) ||
  /[dmyhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|[\\_*]./g, '').replace(/General/gi, ''));

async function sheets(read, main) {
  const to = await links(read, main);
  const part = (is) => read([...to.values()].find((l) => l.is === is)?.to);
  const shared = [];
  let on = false;
  let skip = false;
  for (const [all, close, name, , empty] of pieces(await part('sharedStrings'))) {
    if (name === 'si' && !close) shared.push('');
    else if (name === 'rPh')
      skip = !close; // how it is said in Japanese
    else if (name === 't') on = !close && !empty;
    else if (!name && on && !skip) shared[shared.length - 1] += plain(all);
  }
  const codes = new Map();
  const styles = [];
  let inside = false;
  for (const [, close, name, rest] of pieces(await part('styles'))) {
    if (name === 'numFmt') codes.set(attr(rest, 'numFmtId'), attr(rest, 'formatCode'));
    else if (name === 'cellXfs') inside = !close;
    else if (inside && name === 'xf' && !close)
      styles.push(isDate(Number(attr(rest, 'numFmtId')), codes.get(attr(rest, 'numFmtId'))));
  }
  const book = await read(main);
  const since1904 = /<[\w:]*workbookPr\s[^<>]*date1904="(?:1|true)"/.test(book);
  const out = [];
  for (const [, , name, rest] of pieces(book))
    if (name === 'sheet') {
      const text = table(await read(to.get(attr(rest, /^\w+:id$/))?.to), { shared, styles, since1904 });
      out.push(`## ${attr(rest, 'name')}\n\n${text || '(empty)'}`);
    }
  return out.join('\n\n');
}
/** One sheet, as comma-separated values. A row stays on its own line, also after empty ones. */
function table(xml, { shared, styles, since1904 }) {
  const rows = [];
  let row = [];
  let cell = null;
  let into = '';
  for (const [all, close, name, rest, empty] of pieces(xml)) {
    if (!name) {
      if (into && cell) cell[into] += plain(all);
    } else if (name === 'row' && !close) {
      for (let gap = Math.min(Number(attr(rest, 'r')) - rows.length - 1, 50); gap > 0; gap--) rows.push([]);
      rows.push((row = []));
    } else if (name === 'c' && !close) {
      const col = [...(attr(rest, 'r').match(/^[A-Z]{1,3}/)?.[0] ?? '')].reduce(
        (n, x) => n * 26 + x.charCodeAt(0) - 64,
        0,
      );
      cell = {
        at: col ? col - 1 : row.length,
        t: attr(rest, 't'),
        date: styles[Number(attr(rest, 's'))],
        v: '',
        f: '',
      };
      if (empty) cell = null;
    } else if (name === 'v' || name === 't' || name === 'f') into = close || empty ? '' : name === 'f' ? 'f' : 'v';
    else if (name === 'c' && cell) {
      const { at, t, date, v, f } = cell;
      const is =
        t === 's'
          ? (shared[Number(v)] ?? '')
          : t === 'b'
            ? v === '1'
              ? 'TRUE'
              : 'FALSE'
            : v && (!t || t === 'n') && date
              ? dated(Number(v), since1904)
              : v;
      if (is || f) row[at] = /[",\n]/.test(is) ? `"${is.replaceAll('"', '""')}"` : is || `=${f}`;
      cell = null;
    }
  }
  return rows
    .map((r) => Array.from(r, (c) => c ?? '').join(','))
    .join('\n')
    .trimEnd();
}

const KINDS = {
  word: [prose, 'The text of a Word document. Its layout, pictures, comments and footnotes are left out.'],
  xl: [sheets, 'The values in an Excel workbook, sheet by sheet. Its formulas, charts and layout are left out.'],
  ppt: [slides, 'The text of a presentation, slide by slide. Its layout, pictures and notes are left out.'],
};
/** The text in a file, and a line that says what it is. Gives nothing for a zip file of another kind. */
export async function office(bytes) {
  const read = unzip(bytes);
  const main = [...(await links(read, '')).values()].find((l) => l.is === 'officeDocument')?.to ?? '';
  const [take, what] = KINDS[main.split('/')[0]] ?? [];
  if (!take) return null;
  const text = take === prose ? prose(await read(main)) : await take(read, main);
  return text && `(${what})\n\n${text}`;
}
