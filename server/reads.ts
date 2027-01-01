// Tells whether a command line can do nothing but read the project, so that nobody has to approve it. It knows a fixed set
// of characters, commands and options. Whatever else is in the line, it is for a person to decide: a wrong "no" costs a
// click, a wrong "yes" could cost the project.
import { posix } from 'node:path';
import { fits, type Rule } from './places.ts';

/** Where a command shows files that are not named in the line. Some names may not be among them, and "find" looks for those first. */
export interface Tree {
  /** A folder or a file, seen from the project. */
  at: string;
  /** What may not be there, if it is not about secrets. */
  not?: string;
  /** The names it is limited to, such as "*.ts". When it is empty, it shows any. */
  only: string[];
  /** Folders that are left out. */
  skip: string[];
  /** Whether it also shows files that start with a dot. */
  hidden: boolean;
  /** How many folders deep it goes, or 0 when there is no limit. */
  deep: number;
  /** Git only shows all files of a folder when the project is not in Git. */
  bare: boolean;
}
export interface Reading {
  /** The files it shows, seen from the project. The rules for reading files count for these too. */
  files: string[];
  /** Whether it can show files that are not named in it. */
  wide: boolean;
  trees: Tree[];
}
/** One word as the command gets it. What is not certain about it goes along to whatever it becomes a part of. */
interface Word {
  text: string;
  /** The shell puts the names of files in its place. */
  glob?: boolean;
  /** There can be more than one. Not so for "$f", which is always one name. */
  many?: boolean;
  /** A name with a space in it would become several words here. */
  split?: boolean;
  /** Git gives this one. When Git fails, there is no word at all. */
  git?: boolean;
  /** It has the "$?" of the command before it in it, which can be any number. */
  code?: boolean;
}
/** A part of a word as it stands in the line: text, a variable, or "{a,b}". "bare" is for what has no quotes around it. */
type Part =
  | { text: string; bare: boolean; glob?: boolean; git?: boolean; code?: boolean }
  | { name: string; bare: boolean }
  | { any: string[] };
type Raw = Part[];
interface Simple {
  words: Raw[];
  /** Files after a "<". */
  from: string[];
  then: string;
}
/** A command, or a "for" loop with the commands in it. */
type Step = Simple | { name: string; values: Raw[]; body: Step[]; then: string };
/** What a command looks at. For "names", it says no more than that something is there, or how big it is. */
interface Look {
  files?: Word[];
  names?: Word[];
  wide?: boolean;
  /** Folders it shows everything from, and what that is limited to. */
  trees?: Word[];
  limits?: Partial<Tree>;
}
type Tool = (words: Word[]) => Look | null;

const END = /\n|;|\|\|?|&&/y;
const SOURCE = /< ?[\w./-]+(?=[ \t\n;|]|$)/y;
/** Output that goes nowhere. Any other ">" can write a file. */
const SINK = /(?:[12]?>{1,2} ?\/dev\/null|2>&1)(?=[ \t\n;|&]|$)/y;
/** A variable, but not the forms that some shell reads in a way of its own, such as "$f:h", "$f[1]" and "$f{a,b}". */
const NAME = /\$(?:\{([a-z_]\w*)\}(?!\[)|([a-z_]\w*)(?![\w[:{]))/iy;
/** The only command that may stand in the middle of a word: it gives the name of a commit. */
const FORK = /\$\(git merge-base [\w@][\w@./~^-]* [\w@][\w@./~^-]*\)/y;
const COMMIT = 'a0b1c2';
/** Where that may be in a word. When Git fails, the rest of it has to be harmless as well: "$B--output=x" would be an option. */
const WITH_COMMIT = new RegExp(
  String.raw`^(?:[\w@][\w@./~^-]*\.{2,3})?${COMMIT}(?:[~^]\d*)?(?:\.{2,3}[\w@./~^-]*|:[\w./-]*)?$`,
);
const BRACES = /\{[\w./*-]*(?:,[\w./*-]*)+\}/y;
/** A remark, as long as it would be harmless if a shell did not take it as one. */
const REMARK = /#[^'"`$\\;|&<>(){}[\]*~=\r\0\n]*(?=\n|$)/y;
/** Names of variables that mean nothing to a shell or a program, unlike "path" in zsh or PAGER. */
const OWN =
  /^(?:[a-z]|base|commit|dir|file|files|item|key|line|log|mod|name|out|part|pattern|pkg|range|ref|repo|rev|root|sha|src|test|word)$/i;
const at = (what: RegExp, line: string, i: number): string => {
  what.lastIndex = i;
  return what.exec(line)?.[0] ?? '';
};
const visible = (c: string | undefined): c is string => c !== undefined && /^[^\0-\x08\x0b-\x1f\x7f]$/u.test(c);

/** The commands in a line, each with what comes after it. Null for anything that sh, bash and zsh could take in another way. */
function split(line: string): Simple[] | null {
  const all: Simple[] = [];
  let words: Raw[] = [];
  let word: Raw | null = null;
  let from: string[] = [];
  let sunk = false;
  const add = (text: string, bare = false, glob = false): void => {
    word ??= [];
    const last = word.at(-1);
    if (last && 'text' in last && last.bare === bare && !last.git && !last.code) {
      last.text += text;
      last.glob ||= glob;
    } else word.push({ text, bare, glob });
  };
  /** What a "$" stands for, or 0 when it is something else. Otherwise how long it is. */
  const dollar = (i: number, bare: boolean): number => {
    const name = at(NAME, line, i);
    const fork = name ? '' : at(FORK, line, i);
    if (name) (word ??= []).push({ name: name.replace(/\W/g, ''), bare });
    else if (fork) (word ??= []).push({ text: COMMIT, bare, git: true });
    else if (line[i + 1] === '?') (word ??= []).push({ text: '0', bare, code: true });
    else return 0;
    return name.length || fork.length || 2;
  };
  const flush = (): void => {
    if (word) words.push(word);
    word = null;
  };
  for (let i = 0; i < line.length;) {
    const c = line[i]!;
    const now = word as Raw | null;
    const last = now?.at(-1);
    const before = !last ? '' : 'any' in last ? '{' : 'text' in last && last.bare ? last.text.slice(-1) : '"';
    const source = now ? '' : at(SOURCE, line, i);
    const sink = now ? '' : at(SINK, line, i);
    const end = at(END, line, i);
    const remark = now || words.length || sunk || from.length ? '' : at(REMARK, line, i);
    if (sink) {
      sunk = true;
      i += sink.length;
    } else if (source) {
      from.push(source.replace(/^< ?/, ''));
      i += source.length;
    } else if (remark) i += remark.length;
    else if (end) {
      flush();
      if (words.length) all.push({ words, from, then: end });
      else if (end !== '\n' || sunk || from.length) return null; // zsh starts a program for a ">" on its own
      words = [];
      from = [];
      sunk = false;
      i += end.length;
    } else if (c === ' ' || c === '\t') {
      flush();
      i++;
    } else if (c === "'") {
      const to = line.indexOf("'", i + 1);
      const text = line.slice(i + 1, to);
      if (to < 0 || text.endsWith('\\') || ![...text].every(visible)) return null;
      add(text);
      i = to + 1;
    } else if (c === '"') {
      add('');
      for (i++; line[i] !== '"'; i++) {
        if (line[i] === '$' && !/["| )]/.test(line[i + 1] ?? '')) {
          const size = dollar(i, false);
          if (!size) return null;
          i += size - 1;
          continue;
        }
        if (line[i] === '\\' && '"\\$`'.includes(line[i + 1] ?? ' ')) i++;
        else if (line[i] === '`' || (line[i] === '\\' && line[i + 1] === '\n')) return null;
        if (!visible(line[i])) return null;
        add(line[i]!);
      }
      i++;
    } else if (c === '\\') {
      if (line[i + 1] !== '\n') {
        if (!/^[!-~ ]$/.test(line[i + 1] ?? '')) return null;
        add(line[i + 1]!);
      } else if (now) return null; // the next line would go on with this word, and with the name of a variable in it
      i += 2;
    } else if (c === '$') {
      const size = dollar(i, true);
      if (!size) return null;
      i += size;
    } else if (c === '{') {
      const any = at(BRACES, line, i);
      const ref = before === '@' ? at(/\{\w+\}/y, line, i) : ''; // as in stash@{0}
      if (ref) add(ref, true);
      else if (any) (word ??= []).push({ any: any.slice(1, -1).split(',') });
      else return null;
      i += (ref || any).length;
    } else {
      if (!/[\w@%+=:,./^~!*?[\]-]/.test(c)) return null;
      if ((c === '~' || c === '=') && /^[=:{"]?$/.test(before)) return null; // a home folder, or in zsh the place of a program
      add(c, true, '*?['.includes(c));
      i++;
    }
  }
  flush();
  if (words.length) all.push({ words, from, then: '' });
  else if (sunk || from.length) return null;
  return all;
}
/** A word without quotes or anything else in it that the shell fills in. Only those can be words such as "for". */
const plain = (w: Raw | undefined): string => {
  const [p] = w ?? [];
  return w?.length === 1 && 'text' in p! && p.bare && !p.glob ? p.text : '';
};
/** Puts the loops in a list of commands together. In a loop, the list ends with "done". */
function nest(list: Simple[], inside = false): { steps: Step[]; rest: Simple[]; then: string } | null {
  const steps: Step[] = [];
  while (list.length) {
    const [{ words, from, then }, ...rest] = list as [Simple, ...Simple[]];
    const word = plain(words[0]);
    if (/^(?:for|do|done)$/.test(word) && from.length) return null;
    if (word === 'done') return inside && words.length === 1 && steps.length ? { steps, rest, then } : null;
    if (word !== 'for') {
      steps.push({ words, from, then });
      list = rest;
      continue;
    }
    const name = plain(words[1]);
    const [next, ...more] = rest;
    if (!OWN.test(name) || plain(words[2]) !== 'in' || !/^[;\n]$/.test(then) || plain(next?.words[0]) !== 'do')
      return null;
    const first = next!.words.slice(1);
    if (!first.length && (next!.then !== '\n' || next!.from.length)) return null;
    const loop = nest(first.length ? [{ ...next!, words: first }, ...more] : more, true);
    if (!loop) return null;
    steps.push({ name, values: words.slice(3), body: loop.steps, then: loop.then });
    list = loop.rest;
  }
  return inside ? null : { steps, rest: [], then: '' };
}
/**
 * The words that one in the line stands for, with what is in the variables. Null when that is not certain. Only sh leaves
 * "{a,b}" as it is, so a word with that in it is always looked at in both ways.
 */
function expand(raw: Raw, known: Map<string, Word>, sh: boolean): Word[] | null {
  let all: Word[] = [{ text: '' }];
  for (const p of raw) {
    if ('any' in p && !sh) {
      all = all.flatMap((w) =>
        p.any.map((a) => {
          const glob = w.glob || a.includes('*');
          return { ...w, text: w.text + a, glob, many: w.many || a.includes('*') };
        }),
      );
      if (all.length > 50) return null;
      continue;
    }
    const own = 'any' in p ? { text: `{${p.any}}`, glob: p.any.some((a) => a.includes('*')) } : p;
    const v: Word | undefined = 'name' in own ? known.get(own.name) : { many: own.glob, ...own };
    if (!v) return null;
    // Without quotes, the shell looks once more at what is in a variable.
    const again = 'name' in p && p.bare;
    if (again && !(v.glob ? /^[\w@%+=:,./{}-]*[*?[][\w@%+:,.*?[\]{}-]*$/ : /^[\w@%+=:,./{}-]+$/).test(v.text))
      return null;
    for (const w of all) {
      if (again && v.glob && w.text) return null; // its name comes from another folder than the one that is looked at
      w.text += v.text;
      w.glob ||= v.glob;
      w.many ||= 'name' in p ? again && v.glob : v.many;
      w.split ||= again && v.glob;
      w.git ||= v.git;
      w.code ||= v.code;
    }
  }
  // A pattern can find "..", when it has a dot of its own in front.
  if (all.some((w) => w.glob && w.text.split('/').some((part) => /^\..*[*?[]/.test(part)))) return null;
  return !sh && raw.some((p) => 'any' in p) && all.some((w) => !w.text) ? null : all;
}
/** Whether this is exactly what a command gets. */
const sure = (w: Word | undefined): boolean => !!w && !w.glob && !w.git && !w.code;

/**
 * Takes the options off a command, or null when one is not in the list. "plain" are the letters without a value, with "#"
 * for a number such as -5, and "takes" the ones with a value. A long one is written "name", "name=" when it needs a value,
 * "name?" when it may have one, and "name:" when programs disagree about that, so that it has to come with a "=". Some
 * programs stop looking for options at the first file: "mixed" says that there is one after a file, and "late" has the values
 * that are files for those programs. "order" has the names as they came.
 */
function options(
  words: Word[],
  plain: string,
  takes = '',
  long = '',
): { rest: Word[]; values: (...names: string[]) => Word[]; order: string[]; mixed: boolean; late: Word[] } | null {
  const known = long.split(' ');
  const rest: Word[] = [];
  const late: Word[] = [];
  const seen: { name: string; value: Word }[] = [];
  let mixed = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    const value = (own: string | undefined): Word | null => {
      if (own !== undefined) return { ...w, text: own };
      const next = words[++i];
      if (!next || next.glob || next.git || next.text.startsWith('-')) return null;
      if (rest.length) late.push(next);
      return next;
    };
    const none = { text: '' };
    if (w.text === '--') {
      rest.push(...words.slice(i + 1));
      break;
    }
    if (!/^-./.test(w.text)) {
      rest.push(w);
      continue;
    }
    mixed ||= rest.length > 0;
    if (plain.includes('#') && /^-\d+$/.test(w.text)) continue;
    else if (w.text.startsWith('--')) {
      const [, name = '', own] = /^--([a-z\d-]+)(?:=(.*))?$/s.exec(w.text) ?? [];
      const kind = ['', '=', '?', ':'].find((k) => name && known.includes(name + k));
      if (kind === undefined || (kind === '' && own !== undefined) || (kind === ':' && !own)) return null;
      const v = kind === '=' ? value(own) : none;
      if (!v) return null;
      seen.push({ name, value: v });
    } else if (w.glob) {
      return null; // a file could be called "-n"
    } else
      for (let k = 1; k < w.text.length; k++) {
        const name = w.text[k]!;
        if (name !== '#' && plain.includes(name)) seen.push({ name, value: none });
        else if (/[a-z]/i.test(name) && takes.includes(name)) {
          const v = value(w.text.slice(k + 1) || undefined);
          if (!v) return null;
          seen.push({ name, value: v });
          break;
        } else return null;
      }
  }
  return {
    ...{ rest, late, mixed },
    order: seen.map((s) => s.name),
    values: (...names) => seen.filter((s) => names.includes(s.name)).map((s) => s.value),
  };
}
const shows =
  (plain: string, takes = '', long = ''): Tool =>
  (words) => {
    const o = options(words, plain, takes, long);
    return o && { files: [...o.rest, ...o.late] };
  };
const lists =
  (plain: string, takes = '', long = ''): Tool =>
  (words) => {
    const o = options(words, plain, takes, long);
    return o && { names: [...o.rest, ...o.late] };
  };
const says: Tool = (words) => ({ names: words.filter((w) => w.glob) });
const names: Tool = (words) => ({ names: words.filter((w) => !w.text.startsWith('-')) });

/**
 * The names that a search is limited to, for "find". A folder in front of a name only makes it stricter. Without a name it
 * could be any, and what starts with "!" is left out of the search instead.
 */
function only(patterns: Word[]): string[] {
  const all = patterns
    .map((p) => p.text)
    .filter((p) => !p.startsWith('!'))
    .flatMap((p) => {
      const [, before = '', ends, after = ''] = /^([^{}]*)\{([^{}]+)\}([^{}]*)$/.exec(p) ?? [];
      return (ends ? ends.split(',').map((e) => before + e + after) : [p]).map((t) => t.slice(t.lastIndexOf('/') + 1));
    });
  return all.every((t) => /^[\w.*?-]+$/.test(t) && !t.includes('**')) ? [...new Set(all)] : [];
}

const HERE: Word = { text: '.' };
/** What rg means by "-t ts". */
const KINDS: Record<string, string> = {
  css: '*.{css,scss}',
  go: '*.go',
  html: '*.{htm,html,ejs}',
  js: '*.{js,jsx,vue,cjs,mjs}',
  md: '*.{markdown,md,mdown,mdwn,mdx,mkd,mkdn}',
  py: '*.{py,pyi}',
  rust: '*.rs',
  ts: '*.{ts,tsx,cts,mts}',
};
const grep: Tool = (words) => {
  const o = options(
    words,
    'abcEFGHhIiLlnoPqrsvwxyZz#',
    'eABCm',
    'include= exclude= exclude-dir= regexp= context: after-context= before-context= max-count= color? colour? count extended-regexp files-with-matches files-without-match fixed-strings ignore-case invert-match line-number no-filename no-messages only-matching perl-regexp quiet recursive text with-filename word-regexp',
  );
  if (!o) return null;
  const own = o.values('e', 'regexp').length > 0;
  const files = own ? o.rest : o.rest.slice(1);
  if (!own && (!o.rest.length || o.rest[0]!.many)) return null; // the shell could make several words of it
  if (!o.values('r', 'recursive').length) return { files: [...files, ...o.late] };
  // Unlike rg, this also looks in files that Git ignores, such as .env.
  const skip = o.values('exclude-dir').map((w) => w.text);
  // When the first one is an "--exclude", it also looks in files that none of them is about.
  const named = o.order.find((n) => n === 'include' || n === 'exclude') === 'include';
  return {
    files: [...files, ...o.late],
    trees: files.length ? files : [HERE],
    limits: {
      hidden: true,
      only: named ? only(o.values('include')) : [],
      skip: skip.filter((t) => /^[\w.-]+$/.test(t)),
    },
  };
};
const rg: Tool = (words) => {
  const o = options(
    words,
    'cFHhiIlNnoPpqSsUuvwx0.',
    'eABCmMgtTj',
    'hidden no-ignore no-ignore-vcs glob= iglob= regexp= type= type-not= context= after-context= before-context= max-count= max-depth= max-columns= sort= color= case-sensitive count count-matches files files-with-matches files-without-match fixed-strings heading ignore-case invert-match json line-number line-regexp multiline multiline-dotall no-filename no-heading no-line-number only-matching pcre2 smart-case stats trim type-list vimgrep with-filename word-regexp',
  );
  if (!o) return null;
  const mode = o.values('files', 'type-list').length > 0;
  if (mode && !o.order.some((n) => /^(?:c|l|count.*|files-with.*|json)$/.test(n))) return { names: o.rest }; // the last of these wins
  const own = o.values('e', 'regexp').length > 0;
  if (!own && (!o.rest.length || o.rest[0]!.many)) return null;
  const files = own ? o.rest : o.rest.slice(1);
  // It leaves out hidden files, until a pattern or a kind of file asks for some.
  const kinds = o.values('t', 'type').map((w) => ({ text: Object.hasOwn(KINDS, w.text) ? KINDS[w.text]! : '*' }));
  const wanted = o.values('g', 'glob', 'iglob').filter((w) => !w.text.startsWith('!'));
  const hidden = wanted.length + kinds.length > 0 || o.values('.', 'u', 'hidden').length > 0;
  return {
    files,
    trees: files.length ? files : [HERE],
    limits: { hidden, only: only(wanted.length ? wanted : kinds) },
  };
};

const FIND = new Set(
  '-H -L -P -E -x -not -o -a -or -and -print -print0 -prune -empty -depth -ls -mount -xdev -name -iname -path -ipath -wholename -iwholename -regex -iregex -regextype -type -xtype -maxdepth -mindepth -size -mtime -mmin -atime -amin -ctime -cmin -newer -perm -user -group -printf'.split(
    ' ',
  ),
);
const find: Tool = (words) =>
  words.every((w) => !w.many && (!w.text.startsWith('-') || FIND.has(w.text) || /^-\d+[a-zA-Z]?$/.test(w.text)))
    ? { names: words.filter((w) => !w.text.startsWith('-')) }
    : null;

/** The programs of these three are read here, so they have to be certain, and come before the files. */
const program = (w: Word | undefined): string => (sure(w) ? w!.text : '');
/** A set of characters. Programs disagree about where "[]/]" ends, so a "]" or the sign around the pattern can't be in it. */
const set = (end: string): string => String.raw`\[\^?(?:\[:[a-z]+:\]|[^\]\[\\\n${end}])+\]`;
const pattern = (end: string): string => String.raw`(?:[^\\[\n${end}]|\\[^\n]|${set(end)})+`;
/** What sed may do: print, leave out or count lines, stop, or replace text in what it prints. It can also write files and run programs. */
const WHERE = String.raw`(?:\d+|\$|/${pattern('/')}/)`;
const SWAP = [...'/|,#@:%']
  .map(
    (c) =>
      String.raw`s${c === '|' ? '\\|' : c}${pattern(c)}${c === '|' ? '\\|' : c}(?:[^\\\n${c}]|\\[^\n])*${c === '|' ? '\\|' : c}[gIp\d]*`,
  )
  .join('|');
const DOES = String.raw`(?:${WHERE}(?:,(?:${WHERE}|\+\d+))?)? ?!?(?:[pdq=]|${SWAP})`;
const SED = new RegExp(String.raw`^[ \t\n]*${DOES}(?:[ \t]*[;\n][ \t\n]*${DOES})*[ \t]*[;\n]?[ \t\n]*$`);
const sed: Tool = (words) => {
  const o = options(words, 'nErsu', 'e', 'quiet silent regexp-extended expression=');
  if (!o || o.mixed) return null;
  const own = o.values('e', 'expression');
  const scripts = own.length ? own : o.rest.slice(0, 1);
  if (!scripts.length || !scripts.every((w) => SED.test(program(w)))) return null;
  return { files: o.rest.slice(own.length ? 0 : 1) };
};
/** What an awk program is made of, as far as it only prints. Other names in capitals are for its own use, such as ENVIRON and ARGV. */
const AWK =
  /[ \t]+|\n|"(?:[^"\\\n]|\\[^\n])*"|\d+(?:\.\d+)?(?![\w.])|[A-Za-z_]\w*|&&|\|\||[=!<>]=|\+\+|--|[-+*%]=?|[!~<>=?:,;(){}[\]$]/y;
const AWK_PATTERN = new RegExp(String.raw`/(?!=)${pattern('/')}/`, 'y');
const AWK_DOES = new Set('break continue delete do else exit for if in next print printf while'.split(' '));
const AWK_CALLS = new Set(
  'cos exp gensub gsub index int length log match sin split sprintf sqrt strftime sub substr systime tolower toupper'.split(
    ' ',
  ),
);
const AWK_NOT = new Set(
  'case close default eval extension fflush func function getline include load namespace nextfile return switch system'.split(
    ' ',
  ),
);
const AWK_KNOWN = new Set('BEGIN END FILENAME FNR FS NF NR OFS ORS RLENGTH RS RSTART'.split(' '));
/** Whether an awk program can only print. It can also write files, run programs and read others, with ">", "|" and a few names. */
function prints(code: string): boolean {
  let last = '';
  let depth = 0;
  let printing = false;
  for (let i = 0; i < code.length;) {
    let token = at(AWK, code, i);
    if (!token && code[i] === '/') {
      const value = /^(?:\d.*|\]|[a-z_]\w*|N[FR]|FNR)$/.test(last) && !AWK_DOES.has(last) && !AWK_CALLS.has(last);
      if (value) token = code[i + 1] === '=' ? '' : '/';
      else if (!last || /^(?:[({,;!~\n}]|&&|\|\|)$/.test(last)) token = at(AWK_PATTERN, code, i);
    }
    if (!token) return false;
    i += token.length;
    if (/^[ \t]/.test(token)) continue;
    if (/^[A-Za-z_]/.test(token)) {
      const calls = /^\s*\(/.test(code.slice(i));
      if (
        !AWK_DOES.has(token) &&
        !AWK_CALLS.has(token) &&
        (calls || !(AWK_KNOWN.has(token) || /^(?:[a-z_]\w*|[A-Z])$/.test(token)))
      )
        return false;
      if (AWK_NOT.has(token)) return false;
      if (token.startsWith('print')) printing = true;
    }
    if (token === '(') depth++;
    if (token === ')') depth--;
    // A line can go on after some signs. Everywhere else, its end is also the end of what it prints.
    if (/^[;}]$/.test(token) || (token === '\n' && !depth && !/^(?:[,{(?:]|&&|\|\||else|do)$/.test(last)))
      printing = false;
    if (token.startsWith('>') && printing) return false;
    if (token !== '\n' || !printing) last = token;
  }
  return depth === 0;
}
const awk: Tool = (words) => {
  const o = options(words, '', 'Fv');
  const [code, ...files] = o?.rest ?? [];
  if (!o || o.mixed || !program(code) || !prints(code!.text) || files.some((w) => w.text.includes('='))) return null;
  return o.values('F', 'v').every(sure) && o.values('v').every((v) => /^[a-z]\w*=/.test(v.text)) ? { files } : null;
};
/** jq only reads, but it can also show the variables of the shell, and those can hold passwords. */
const jq: Tool = (words) => {
  const o = options(words, 'cCejMnrsS', '', 'compact-output exit-status raw-output slurp sort-keys tab');
  const filter = program(o?.rest[0]);
  if (!filter || /\benv\b|import|include|input_filename|modulemeta|__/i.test(filter)) return null;
  return { files: o!.rest.slice(1) };
};

/** The parts of Git that only look, each with its short options. No long one here changes something in any of them. */
const GIT: Record<string, [plain: string, takes: string, shows: boolean]> = {
  status: ['bsuvz', '', false],
  diff: ['abpqRstuwzWMCU', 'GS', true],
  'diff-tree': ['abcmprstuvwzRWMCU', 'GS', true],
  log: ['abcgimpqrstuwzEFMCU#', 'GLSn', true],
  show: ['abcimpqrstuwzMCU#', 'GLSn', true],
  blame: ['bcefFlnpstwMC', 'L', true],
  grep: ['acEFGHhIiLlnopPqvwWz#', 'eABCm', true],
  'cat-file': ['epst', '', true],
  'ls-files': ['cdikmostuvz', '', false],
  'ls-tree': ['dlrtz', '', false],
  'rev-parse': ['', '', false],
  'rev-list': ['#', 'n', false],
  'merge-base': ['a', '', false],
  'check-ignore': ['nqv', '', false],
  'for-each-ref': ['', '', false],
  branch: ['arv', '', false],
  describe: ['', '', false],
  reflog: ['#', 'n', false],
  remote: ['v', '', false],
  shortlog: ['ens', '', false],
  'show-ref': ['dhs', '', false],
  stash: ['pu', '', true],
  tag: ['ln', '', false],
  worktree: ['', '', false],
};
/** The ones that can also change something, with what has to come first for them to only look. Otherwise nothing may follow. */
const GIT_PART: Record<string, RegExp> = {
  branch: /^$/,
  reflog: /^(?:show\b.*)?$/,
  remote: /^(?:get-url [\w.-]+)?$/,
  stash: /^(?:list|show(?: stash@\{\d+\})?)$/,
  tag: /^$/,
  worktree: /^list$/,
};
/** With one of these, names are what a list is limited to, and not what to make. */
const GIT_LIST = ['list', 'contains', 'no-contains', 'merged', 'no-merged', 'points-at'];
const GIT_LONG =
  'abbrev-commit abbrev-ref? after? all all-match always ancestry-path author? before? boundary branch cached check cherry-mark cherry-pick color? committer? compact-summary contains? count? cumulative date? date-order decorate? deleted diff-algorithm= diff-filter? dirstat? exact-match exclude-standard exit-code extended-regexp find-copies? find-renames? first-parent fixed-strings follow format? full-history full-index function-context git-dir graph grep? heads histogram ignore-all-space ignore-blank-lines ignore-case ignore-space-change ignored? invert-grep is-ancestor is-inside-work-tree left-only left-right list long match= max-count? merge-base merged? merges minimal modified name-only name-status no-color no-decorate no-ext-diff no-merged? no-merges no-patch no-renames no-textconv no-walk numbered numstat object-type oneline others patch patience perl-regexp pickaxe-all points-at? pickaxe-regex porcelain? pretty? quiet raw regexp-ignore-case relative? remotes? reverse right-only short? shortstat show-current show-prefix show-toplevel since? skip= sort= source staged stat? summary tags text topo-order unified? until? untracked-files? verbose verify word-diff?';
const git: Tool = (words) => {
  const [part, ...rest] = words.filter((w, i) => i || w.text !== '--no-pager');
  if (!part || !sure(part) || !Object.hasOwn(GIT, part.text)) return null;
  const [short, takes, content] = GIT[part.text]!;
  // A number for these is in the same word, or not there at all.
  const o = options(
    rest.map((w) => ({ ...w, text: w.text.replace(/^-(?:(u)(?:no|normal|all)|([MCU])\d+%?)$/, '-$1$2') })),
    short,
    takes,
    GIT_LONG,
  );
  const only = GIT_PART[part.text];
  if (!o) return null;
  if (only) {
    const list =
      /^(?:branch|tag)$/.test(part.text) && o.values(...GIT_LIST, ...(part.text === 'tag' ? ['l'] : [])).length > 0;
    // "git stash -p list" is about a file called "list".
    const first = !o.rest.length || o.rest[0]!.text === rest[0]!.text;
    if (!rest.every((w) => sure(w) || (w.git && list && !w.glob && !w.code))) return null;
    return list || (first && only.test(o.rest.map((w) => w.text).join(' '))) ? { wide: content } : null;
  }
  const what = part.text === 'grep' && !o.values('e').length ? o.rest.shift() : { text: '' };
  if (!what || what.many) return null;
  // Without a project in Git, this compares two folders, with everything in them.
  const apart = part.text === 'diff' && { trees: o.rest, limits: { hidden: true, bare: true } };
  return content ? { files: o.rest, wide: true, ...apart } : { names: o.rest };
};

/**
 * Only whether something is there. The shells calculate with what stands next to signs such as "-eq", and zsh runs commands
 * that it finds in there.
 */
const test: Tool = (words) => {
  const all = words.slice(words[0]?.text === '!' ? 1 : 0);
  if (all.length > 1 && /^-[defhLnrswxz]$/.test(all[0]!.text)) all.shift();
  const [what, ...more] = all;
  return what && !more.length && !what.many && !what.git && !what.code && !/^[-=(!]/.test(what.text)
    ? { names: [what] }
    : null;
};
const version: Tool = (words) => (words.length === 1 && /^(?:-v|-V|--version)$/.test(words[0]!.text) ? {} : null);

const TOOLS: Record<string, Tool> = {
  '[': (words) => (words.at(-1)?.text === ']' ? test(words.slice(0, -1)) : null),
  awk,
  basename: says,
  cat: shows('AbeEnstTuv', '', 'number number-nonblank show-all squeeze-blank'),
  cmp: shows('bls'),
  column: shows('tx', 'cs'),
  comm: shows('123'),
  command: (words) => (words[0]?.text === '-v' ? names(words) : null),
  cut: shows('sn', 'bcdf', 'delimiter= fields= characters= only-delimited'),
  date: (words) => (words.every((w) => /^(?:-u|\+.*)$/.test(w.text)) ? {} : null),
  diff: (words) => {
    const o = options(
      words,
      'abBdiNpqrstuwy#',
      'U',
      'brief unified? color? ignore-all-space ignore-blank-lines ignore-space-change side-by-side recursive exclude=',
    );
    const files = o && [...o.rest, ...o.late];
    return files && { files, trees: files, limits: { hidden: true } }; // of two folders, it shows the files in them
  },
  dirname: says,
  du: lists('achkmsxHP', 'd', 'all apparent-size human-readable max-depth= summarize total'),
  echo: says,
  egrep: grep,
  false: says,
  fgrep: grep,
  file: lists('b'),
  find,
  git,
  grep,
  head: shows('qv#', 'cn', 'bytes= lines= quiet verbose'),
  jq,
  ls: names,
  md5sum: shows(''),
  nl: shows('p', 'bnsvw'),
  node: version,
  paste: shows('s', 'd'),
  // zsh calculates for "%d", and can run a command to do so. "%n" changes a variable.
  printf: (words) => (/^(?!-)(?:[^%]|%%|%-?\d*s)+$/.test(program(words[0])) ? says(words) : null),
  pwd: says,
  readlink: lists('f'),
  realpath: lists(''),
  rg,
  sed,
  seq: says,
  sha256sum: shows(''),
  sort: shows('bdfghiMnRruVs', 'kt', 'numeric-sort reverse unique version-sort'),
  stat: names,
  tac: shows(''),
  tail: shows('qv#', 'cn', 'bytes= lines= quiet verbose'), // not -f, which never ends
  test,
  tr: (words) => options(words, 'cCds') && {},
  // It gives "-Io" two values from the words after it, and "-o" writes a file.
  tree: (words) =>
    words.some((w) => /^-\w*[ILP]./.test(w.text))
      ? null
      : lists('aACdDFghinpsu', 'ILP', 'dirsfirst gitignore noreport prune')(words),
  true: says,
  type: names,
  uniq: (words) => (options(words, 'cdiu', 'fsw')?.rest.length === 0 ? {} : null), // a second name would be written to
  wc: lists('clmwL', '', 'bytes chars lines words'),
  which: names,
};

/** What a line reads in a project, or null when it may do anything else. "workdir" is the folder it starts in, if that is given. */
export function reads(line: string, project: string, workdir = project): Reading | null {
  if (!project.startsWith('/') || line.length > 5000 || /[:~]/.test(workdir.replace(project, ''))) return null;
  /** The path from the project, or null when it is outside. */
  const inside = (text: string, from: string): string | null => {
    const own = text === project || text.startsWith(project + '/');
    if ((text.startsWith('/') && !own) || text.split(/[/:]/).includes('..')) return null;
    return own ? posix.relative(project, text) || '.' : posix.join(from, text).replace(/(?<=.)\/$/, '');
  };
  const start = inside(workdir, '.');
  const steps = nest(split(line) ?? [])?.steps;
  if (start === null || !steps?.length) return null;
  const got: Reading = { files: [], wide: false, trees: [] };
  /** Every folder that a command could be in by now: nobody knows which "cd" works. */
  let from = [start];
  const known = new Map<string, Word>();
  /** Git also runs to fill in a commit, and only here may it do so. */
  const fill = (raw: Raw, sh = false): Word[] | null =>
    raw.some((p) => 'git' in p && p.git) && from.some((f) => f !== '.') ? null : expand(raw, known, sh);
  const ways = (all: Raw[]): boolean[] => (all.some((raw) => raw.some((p) => 'any' in p)) ? [false, true] : [false]);
  let left = 400;

  const tree = (at: string, more: Partial<Tree> = {}): void => {
    const t: Tree = { at, only: [], skip: [], hidden: false, deep: 0, bare: false, ...more };
    if (!got.trees.some((x) => JSON.stringify(x) === JSON.stringify(t))) got.trees.push(t);
  };
  /** What a pattern for names stands for: the names in a folder, or some folders deep. */
  const match = (w: Word, f: string, show: boolean, name: string): void => {
    const path = inside(w.text, f)!;
    const parts = path.split('/');
    const first = parts.findIndex((p) => /[*?[]/.test(p));
    const last = parts.at(-1)!;
    const at = parts.slice(0, first).join('/') || '.';
    const deep = path.includes('**') ? 0 : parts.length - first;
    if (show) tree(at, { deep, only: /^[\w.*?-]+$/.test(last) ? [last] : [] });
    if (w.split) tree(at, { deep, not: '*[[:space:]*?[\\\\]*' }); // the shell would take such a name for something else
    if (/^[*?[]/.test(w.text) && name !== 'echo') tree(at, { deep: 1, not: '-*' }); // it could look like an option
    if (name === 'awk') tree(at, { deep, not: '*=*' }); // and "a=b" like a variable
  };
  const look = ([name, ...rest]: [Word, ...Word[]]): boolean => {
    let dirs = from;
    if ((!sure(name) && name.text !== '[') || !Object.hasOwn(TOOLS, name.text)) return false;
    const git = name.text === 'git';
    const echo = name.text === 'echo';
    // Without a commit, the next word takes its place.
    if (!echo && rest.some((w) => w.git && (!git || !WITH_COMMIT.test(w.text)))) return false;
    if (!echo && name.text !== 'printf' && rest.some((w) => w.code)) return false;
    if (git && rest[0]?.text === '-C' && sure(rest[1])) {
      if (!from.every((f) => inside(rest[1]!.text, f) === '.')) return false;
      dirs = ['.'];
      rest = rest.slice(2);
    }
    const seen = TOOLS[name.text]!(rest);
    // Another folder can have Git settings of its own that came with the project, and those can start a program.
    if (!seen || (git && dirs.some((f) => f !== '.'))) return false;
    got.wide ||= !!seen.wide || !!seen.trees;
    for (const f of dirs) {
      for (const w of seen.trees ?? []) {
        const path = inside(w.text, f);
        if (path === null) return false;
        const parts = path.split('/');
        const first = parts.findIndex((p) => w.glob && /[*?[]/.test(p));
        tree((first < 0 ? path : parts.slice(0, first).join('/')) || '.', seen.limits);
      }
      for (const w of rest) if (w.glob && inside(w.text, f) !== null) match(w, f, !!seen.files?.includes(w), name.text);
      for (const w of [...(seen.names ?? []), ...(seen.files ?? [])]) {
        const path = inside(w.text, f);
        if (path === null) return false;
        if (!seen.files?.includes(w)) continue;
        got.wide ||= !!w.glob;
        got.files.push(path);
        const part = git ? w.text.lastIndexOf(':') + 1 : 0; // as in HEAD:src/index.ts
        if (part) got.files.push(posix.normalize(w.text.slice(part) || '.'));
      }
    }
    return true;
  };
  /**
   * Goes through the steps. "runs" is whether they run at all, because only then a variable has the value that it gets here.
   * "again" is for a loop that goes round who knows how often.
   */
  const walk = (list: Step[], always: boolean, again = false): boolean => {
    let runs = always;
    for (const [i, step] of list.entries()) {
      if (--left < 0) return false;
      const before = list[i - 1]?.then ?? ';';
      runs = before === ';' || before === '\n' ? always : before === '&&' && runs;
      const alone = step.then !== '|' && before !== '|'; // in a pipe, it changes nothing for what comes after
      if ('body' in step) {
        const values: Word[] = [];
        if (!step.values.length) return false;
        for (const sh of ways(step.values))
          for (const raw of step.values) {
            const words = fill(raw, sh);
            if (!words || words.some((w) => w.split || (w.glob && from.some((f) => inside(w.text, f) === null))))
              return false;
            values.push(...words);
          }
        const was = new Map(known);
        const dirs = from;
        for (const v of values) {
          known.set(step.name, v);
          if (!walk(step.body, runs, again || values.some((x) => x.glob || x.git))) return false;
        }
        from = [...new Set([...dirs, ...from])];
        for (const [name, v] of known) if (name === step.name || was.get(name) !== v) known.delete(name);
        runs = false;
        continue;
      }
      const [first, ...others] = step.words;
      const [head, ...tail] = first!;
      const [, name = '', value = ''] = (head && 'text' in head && head.bare && /^(\w+)=(.*)$/s.exec(head.text)) || [];
      if (name) {
        const now = fill([{ text: value, bare: true, glob: /[*?[]/.test(value) }, ...tail]);
        if (!runs || again || !alone || others.length || step.from.length || !OWN.test(name)) return false;
        if (now?.length !== 1 || now[0]!.glob) return false;
        known.set(name, now[0]!);
        runs &&= !now[0]!.git; // Git can fail, and then what comes after "&&" does not run
        continue;
      }
      for (const sh of ways(step.words)) {
        const words: Word[] = [];
        for (const raw of step.words) {
          const more = fill(raw, sh);
          if (!more) return false;
          words.push(...more);
        }
        if (words[0]!.text === 'cd') {
          const [, to, ...more] = words;
          const next = to && sure(to) && /^[^-+]/.test(to.text) ? from.map((f) => inside(to.text, f)) : [null];
          if (more.length || again || next.includes(null)) return false;
          const root = runs && alone && to!.text.startsWith('/') && next[0] === '.'; // that one is always there
          from = root ? ['.'] : [...new Set([...from, ...(next as string[])])];
          if (from.length > 20) return false;
        } else if (!look(words as [Word, ...Word[]])) return false;
      }
      for (const text of step.from)
        for (const f of from) {
          const path = inside(text, f);
          if (path === null) return false;
          got.files.push(path);
        }
      runs = false;
    }
    return true;
  };
  return walk(steps, true) && got.trees.length <= 12 ? got : null;
}
/** Looks for it in a folder. There is nothing to find when the second argument says "git" and Git works there, or when the third is not there. */
export const HUNT =
  'cd -- "$1" || exit; [ -n "$2" ] && git rev-parse --git-dir >/dev/null 2>&1 && exit; [ -e "$3" ] || exit 0; shift 2; find -H "$@"';
const any = (names: string[]): string[] => ['(', ...names.flatMap((n) => ['-o', '-iname', n]).slice(1), ')'];
/** What "find" has to look for in the project before such a command can run. When it finds anything, it is for a person to decide. */
export const hunt = ({ at, not, only, skip, hidden, deep }: Tree): string[] => [
  './' + at,
  ...['-mindepth', '1'], // what is named in the line counts as a name
  ...(deep ? ['-maxdepth', String(deep)] : []),
  ...(skip.length ? ['-type', 'd', '(', ...skip.flatMap((n) => ['-o', '-name', n]).slice(1), ')', '-prune', '-o'] : []),
  ...(not ? ['-name', not] : [...any(['*.env', '*.env.*']), '!', '-iname', '*.env.example']),
  ...(hidden || not ? [] : ['!', '-name', '.*']),
  ...(only.length ? any(only) : []),
  ...['-print', '-quit'],
];

const allows = (rules: Rule[], action: string, what: string): boolean =>
  rules.findLast((r) => fits(r.action, action) && fits(r.resource, what))?.effect === 'allow';
/** Whether someone's own rules let an agent run these commands without asking. */
export const runs = (rules: Rule[], commands: string[]): boolean =>
  commands.length > 0 && commands.every((c) => allows(rules, 'shell', c));
/**
 * Whether someone's own rules let an agent run these commands and read these files without asking. A rule about reading
 * is meant for the agent's own tool, but "cat" shows the same.
 */
export function free(rules: Rule[], { files, wide }: Reading, commands: string[]): boolean {
  const lets = (action: string, what: string): boolean => allows(rules, action, what);
  const own = rules.filter((r) => fits(r.action, 'read'));
  const last = own.slice(
    Math.max(
      0,
      own.findLastIndex((r) => r.resource === '*'),
    ),
  );
  return (
    runs(rules, commands) &&
    lets('read', 'any') &&
    // What is not named can't be compared with a rule. The usual one, for .env, is taken care of above.
    (!wide || last.every((r) => r.effect === 'allow' || /^\*\.env(\.\*)?$/.test(r.resource))) &&
    files.every((f) => [f, f.toLowerCase(), ...(wide ? [f + '/any'] : [])].every((path) => lets('read', path)))
  );
}
