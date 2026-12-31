// Tells whether a command line can do nothing but read the project, so that nobody has to approve it. It knows a fixed set
// of characters, commands and options. Whatever else is in the line, it is for a person to decide: a wrong "no" costs a
// click, a wrong "yes" could cost the project.
import { posix } from 'node:path';
import { fits, type Rule } from './places.ts';

export interface Reading {
  /** The files it shows, seen from the project. The rules for reading files count for these too. */
  files: string[];
  /** Whether it can show files that are not named in it. */
  wide: boolean;
}
/** One word as the command gets it. With "glob", the shell puts the names of files in its place. */
interface Word {
  text: string;
  glob: boolean;
}
/** What a command looks at. For "names", it says no more than that something is there, or how big it is. */
interface Look {
  files?: Word[];
  names?: Word[];
  wide?: boolean;
}
type Tool = (words: Word[]) => Look | null;

const END = /\n|;|\|\|?|&&/y;
/** Output that goes nowhere. Any other ">" can write a file. */
const SINK = /(?:[12]?>{1,2} ?\/dev\/null|2>&1)(?=[ \t\n;|&]|$)/y;
const at = (what: RegExp, line: string, i: number): string => {
  what.lastIndex = i;
  return what.exec(line)?.[0] ?? '';
};
const visible = (c: string | undefined): c is string => c !== undefined && c >= ' ' && c !== '\x7f';

/** The commands in a line, each with what comes after it. Null for anything that sh, bash and zsh could take in another way. */
function split(line: string): { words: Word[]; then: string }[] | null {
  const all: { words: Word[]; then: string }[] = [];
  let words: Word[] = [];
  let word: Word | null = null;
  let sunk = false;
  const add = (text: string): void => {
    word = { text: (word?.text ?? '') + text, glob: word?.glob ?? false };
  };
  const flush = (): void => {
    if (word) words.push(word);
    word = null;
  };
  for (let i = 0; i < line.length;) {
    const c = line[i]!;
    const now = word as Word | null;
    const sink = now ? '' : at(SINK, line, i);
    const end = at(END, line, i);
    if (sink) {
      sunk = true;
      i += sink.length;
    } else if (end) {
      flush();
      if (words.length) all.push({ words, then: end });
      else if (end !== '\n' || sunk) return null; // zsh starts a program for a ">" on its own
      words = [];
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
        if (line[i] === '\\' && '"\\$`'.includes(line[i + 1] ?? ' ')) i++;
        else if (line[i] === '$' || line[i] === '`' || (line[i] === '\\' && line[i + 1] === '\n')) return null;
        if (!visible(line[i])) return null;
        add(line[i]!);
      }
      i++;
    } else if (c === '\\') {
      if (line[i + 1] !== '\n') {
        if (!visible(line[i + 1]) || line[i + 1]! > '~') return null;
        add(line[i + 1]!);
      }
      i += 2;
    } else {
      if (!/[\w@%+=:,./^~!*?[\]-]/.test(c)) return null;
      if ((c === '~' && (!now?.text || /[=:]$/.test(now.text))) || (c === '=' && !now?.text)) return null; // a home folder, or in zsh the place of a program
      add(c);
      if ('*?['.includes(c)) word!.glob = true;
      i++;
    }
  }
  flush();
  if (words.length) all.push({ words, then: '' });
  else if (sunk) return null;
  return all;
}

/** Names that the shell fills in could look like options when nothing stands before them. */
const loose = (w: Word): boolean => w.glob && /^[*?[]/.test(w.text);

/**
 * Takes the options off a command, or null when one is not in the list. "plain" are the letters without a value, with "#"
 * for a number such as -5, and "takes" the ones with a value. A long one is written "name", "name=" when it needs a value and
 * "name?" when it may have one.
 */
function options(
  words: Word[],
  plain: string,
  takes = '',
  long = '',
): { rest: Word[]; values: (...names: string[]) => Word[] } | null {
  const known = long.split(' ');
  const rest: Word[] = [];
  const seen: { name: string; value: Word }[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    const value = (own: string | undefined): Word | null => {
      if (own) return { text: own, glob: w.glob };
      const next = words[++i];
      return !next || next.glob || next.text.startsWith('-') ? null : next;
    };
    const none = { text: '', glob: false };
    if (w.text === '--') {
      rest.push(...words.slice(i + 1));
      break;
    }
    if (!/^-./.test(w.text)) rest.push(w);
    else if (plain.includes('#') && /^-\d+$/.test(w.text)) continue;
    else if (w.text.startsWith('--')) {
      const [, name = '', own] = /^--([a-z\d-]+)(?:=(.*))?$/.exec(w.text) ?? [];
      const kind = ['', '=', '?'].find((k) => name && known.includes(name + k));
      if (kind === undefined || (kind === '' && own !== undefined)) return null;
      const v = kind === '=' ? value(own) : none;
      if (!v) return null;
      seen.push({ name, value: v });
    } else
      for (let k = 1; k < w.text.length; k++) {
        const name = w.text[k]!;
        if (name !== '#' && plain.includes(name)) seen.push({ name, value: none });
        else if (/[a-z]/i.test(name) && takes.includes(name)) {
          const v = value(w.text.slice(k + 1));
          if (!v) return null;
          seen.push({ name, value: v });
          break;
        } else return null;
      }
  }
  return { rest, values: (...names) => seen.filter((s) => names.includes(s.name)).map((s) => s.value) };
}
const shows =
  (plain: string, takes = '', long = ''): Tool =>
  (words) => {
    const o = options(words, plain, takes, long);
    return o && { files: o.rest };
  };
const lists =
  (plain: string, takes = '', long = ''): Tool =>
  (words) => {
    const o = options(words, plain, takes, long);
    return o && { names: o.rest };
  };
const says: Tool = (words) => ({ names: words.filter((w) => w.glob) });
const names: Tool = (words) => ({ names: words.filter((w) => !w.text.startsWith('-')) });

/** Kinds of files that are named after what is in them. Something like "*.local" could also be ".env.local". */
const KINDS = new Set(
  'astro bash c cc cfg cjs clj cpp cs css csv cts dart ex exs go gradle graphql h hpp htm html ini java js json json5 jsonc jsx kt less lock lua md mdx mjs mts php plist proto ps1 py pyi r rb rs rst sass scala scss sh sql svelte svg swift tex tf toml ts tsv tsx txt vue xml yaml yml zig zsh'.split(
    ' ',
  ),
);
/** Whether a pattern can only stand for files of such a kind, and not for hidden ones or for folders. */
const kindOnly = (pattern: string): boolean => KINDS.has(/^(?:.*\/)?[^/.][^/]*\.(\w+)$/.exec(pattern)?.[1] ?? '');
/** The patterns that a search is limited to, one for each kind in "*.{ts,tsx}". Null when one could stand for anything. */
function only(patterns: Word[]): Word[] | null {
  const all = patterns
    .map((p) => p.text)
    .filter((p) => !p.startsWith('!'))
    .flatMap((p) => {
      const [, before, ends] = /^([^{}]*\.)\{([\w,]+)\}$/.exec(p) ?? [];
      return ends ? ends.split(',').map((e) => before + e) : [p];
    });
  return all.every(kindOnly) ? all.map((text) => ({ text, glob: false })) : null;
}

const grep: Tool = (words) => {
  const o = options(
    words,
    'abcEFGHhIiLlnoPqrsvwxyZz#',
    'eABCm',
    'include= exclude= exclude-dir= regexp= context= after-context= before-context= max-count= color? colour? count extended-regexp files-with-matches files-without-match fixed-strings ignore-case invert-match line-number no-filename no-messages only-matching perl-regexp quiet recursive text with-filename word-regexp',
  );
  if (!o) return null;
  const files = o.values('e', 'regexp').length ? o.rest : o.rest.slice(1);
  if (files.length < o.rest.length && o.rest[0]!.glob) return null; // the shell could make several words of it
  if (!o.values('r', 'recursive').length) return { files };
  // Unlike rg, this also looks in hidden files such as .env. So it has to say which kind of files it is for.
  const include = o.values('include');
  const limits = include.length ? only(include) : null;
  return limits && { files: [...files, ...limits], wide: true };
};
const rg: Tool = (words) => {
  const o = options(
    words,
    'cFHhiIlNnoPpqSsUvwx0',
    'eABCmMgtTj',
    'glob= iglob= regexp= type= type-not= context= after-context= before-context= max-count= max-depth= max-columns= sort= color= case-sensitive count count-matches files files-with-matches files-without-match fixed-strings heading ignore-case invert-match json line-number line-regexp multiline multiline-dotall no-filename no-heading no-line-number only-matching pcre2 smart-case stats trim type-list vimgrep with-filename word-regexp',
  );
  const limits = o && only(o.values('g', 'glob', 'iglob'));
  if (!o || !limits) return null;
  const all = o.values('e', 'regexp', 'files', 'type-list').length > 0;
  if (!all && o.rest[0]?.glob) return null;
  return { files: [...(all ? o.rest : o.rest.slice(1)), ...limits], wide: true };
};

const FIND = new Set(
  '-H -L -P -E -x -not -o -a -or -and -print -print0 -prune -empty -depth -ls -mount -xdev -name -iname -path -ipath -wholename -iwholename -regex -iregex -regextype -type -xtype -maxdepth -mindepth -size -mtime -mmin -atime -amin -ctime -cmin -newer -perm -user -group -printf'.split(
    ' ',
  ),
);
const find: Tool = (words) =>
  words.every((w) => !loose(w) && (!w.text.startsWith('-') || FIND.has(w.text) || /^-\d+[a-zA-Z]?$/.test(w.text)))
    ? { names: words.filter((w) => !w.text.startsWith('-')) }
    : null;

/** What sed may do: print, leave out or count lines, stop, or replace text in what it prints. It can also write files and run programs. */
const LINES = /^(?:(?:\d+|\$)(?:,(?:\d+|\$|\+\d+))?!?[pdq=](?:; ?|$))+$/;
const FOUND =
  /^(?:\d+|\/(?:[^\\/]|\\[^/])+\/)(?:,(?:\d+|\$|\+\d+|\/(?:[^\\/]|\\[^/])+\/))?!?[pd]$|^s([/|,#])(?:(?!\1)[^\\]|\\(?!\1).)*\1(?:(?!\1)[^\\]|\\(?!\1).)*\1[gIp\d]*$/;
const sed: Tool = (words) => {
  const o = options(words, 'nErsu', '', 'quiet silent regexp-extended');
  const script = o?.rest[0];
  if (!script || script.glob || !(LINES.test(script.text) || FOUND.test(script.text))) return null;
  return { files: o!.rest.slice(1) };
};
/** jq only reads, but it can also show the variables of the shell, and those can hold passwords. */
const jq: Tool = (words) => {
  const o = options(words, 'cCejMnrsS', '', 'compact-output exit-status raw-output slurp sort-keys tab');
  const filter = o?.rest[0];
  if (!filter || filter.glob || /env|import|include|input_filename|__/i.test(filter.text)) return null;
  return { files: o!.rest.slice(1) };
};

/** The parts of Git that only look, each with its short options. No long one here changes something in any of them. */
const GIT: Record<string, [plain: string, takes: string, shows: boolean]> = {
  status: ['bsuvz', '', false],
  diff: ['abpqRstuwzWMC', 'GSU', true],
  log: ['abcgimpqrstuwzEFMC#', 'GSUn', true],
  show: ['abcimpqrstuwzMC#', 'GSUn', true],
  blame: ['bcefFlnpstwMC', 'L', true],
  'ls-files': ['cdikmostuvz', '', false],
  'rev-parse': ['', '', false],
  branch: ['arv', '', false],
};
const GIT_LONG =
  'abbrev-commit abbrev-ref? after? all author? before? branch cached check color? committer? compact-summary date? decorate? deleted diff-filter? exclude-standard exit-code first-parent follow format? function-context git-dir graph grep? ignore-all-space ignore-blank-lines ignore-space-change ignored? is-inside-work-tree list max-count? merge-base merges minimal modified name-only name-status no-color no-decorate no-ext-diff no-merges no-patch no-renames no-textconv numstat oneline others patch porcelain? pretty? quiet reverse short? shortstat show-current show-prefix show-toplevel since? staged stat? summary tags topo-order unified? until? untracked-files? verbose verify word-diff?';
const git: Tool = (words) => {
  const [part, ...rest] = words[0]?.text === '--no-pager' ? words.slice(1) : words;
  if (!part || part.glob || !Object.hasOwn(GIT, part.text)) return null;
  const [plain, takes, content] = GIT[part.text]!;
  const o = options(rest, plain, takes, GIT_LONG);
  if (!o || rest.some(loose) || (part.text === 'branch' && o.rest.length)) return null; // with a name, it makes a branch
  return content ? { files: o.rest, wide: true } : { names: o.rest };
};

/** For the ones that have an option to write a file or to run something: names from the shell could turn into that option. */
const strict =
  (tool: Tool): Tool =>
  (words) =>
    words.some(loose) ? null : tool(words);

const TOOLS: Record<string, Tool> = {
  basename: says,
  cat: shows('AbeEnstTuv', '', 'number number-nonblank show-all squeeze-blank'),
  cut: shows('sn', 'bcdf', 'delimiter= fields= characters= only-delimited'),
  diff: (words) => {
    const look = shows(
      'abBdiNpqstuwy#',
      'U',
      'brief unified? color? ignore-all-space ignore-blank-lines ignore-space-change side-by-side',
    )(words);
    return look?.files?.every((f) => kindOnly(f.text)) ? look : null; // of two folders, it shows the files in them
  },
  dirname: says,
  du: strict(lists('achkmsxHP', 'd', 'all apparent-size human-readable max-depth= summarize total')),
  echo: says,
  egrep: grep,
  fgrep: grep,
  find,
  git,
  grep,
  head: shows('qv#', 'cn', 'bytes= lines= quiet verbose'),
  jq,
  ls: names,
  nl: shows('p', 'bnsvw'),
  printf: (words) => (words[0]?.text.startsWith('-') ? null : says(words)),
  pwd: says,
  rg: strict(rg),
  sed: strict(sed),
  sort: strict(shows('bdfghiMnRruVs', 'kt', 'numeric-sort reverse unique version-sort')),
  stat: names,
  tail: shows('qv#', 'cn', 'bytes= lines= quiet verbose'), // not -f, which never ends
  tr: (words) => options(words, 'cCds') && {},
  tree: strict(lists('aACdDFghinpsu', 'ILP', 'dirsfirst gitignore noreport prune')),
  true: says,
  uniq: (words) => (options(words, 'cdiu', 'fsw')?.rest.length === 0 ? {} : null), // a second name would be written to
  wc: strict(lists('clmwL', '', 'bytes chars lines words')),
  which: names,
};

/** What a line reads in a project, or null when it may do anything else. "workdir" is the folder it starts in, if that is given. */
export function reads(line: string, project: string, workdir = project): Reading | null {
  if (!project.startsWith('/') || line.length > 5000 || /[:~]/.test(workdir.replace(project, ''))) return null;
  /** The path from the project, or null when it is outside. */
  const inside = (text: string, from: string): string | null => {
    const own = text === project || text.startsWith(project + '/');
    if ((text.startsWith('/') && !own) || text.split(/[/:]/).includes('..')) return null;
    return own ? posix.relative(project, text) || '.' : posix.join(from, text);
  };
  const start = inside(workdir, '.');
  const commands = split(line);
  if (start === null || !commands?.length) return null;
  const from = [start];
  const got: Reading = { files: [], wide: false };
  for (const [i, { words, then }] of commands.entries()) {
    const [name, ...rest] = words as [Word, ...Word[]];
    if (name.text === 'cd') {
      const [to] = rest;
      const next = to && !to.glob && /^[^-]/.test(to.text) ? inside(to.text, start) : null;
      if (i || then !== '&&' || rest.length !== 1 || next === null) return null;
      from.push(next);
      continue;
    }
    const look = !name.glob && Object.hasOwn(TOOLS, name.text) ? TOOLS[name.text]!(rest) : null;
    // Another folder can have Git settings of its own that came with the project, and those can start a program.
    if (!look || (name.text === 'git' && from.some((f) => f !== '.'))) return null;
    got.wide ||= !!look.wide;
    for (const w of [...(look.names ?? []), ...(look.files ?? [])])
      for (const f of from) {
        const path = inside(w.text, f);
        if (path === null) return null;
        if (!look.files?.includes(w)) continue;
        if (w.glob && !kindOnly(w.text)) return null;
        got.wide ||= w.glob;
        got.files.push(path);
        const part = name.text === 'git' ? w.text.lastIndexOf(':') + 1 : 0; // as in HEAD:src/index.ts
        if (part) got.files.push(posix.normalize(w.text.slice(part) || '.'));
      }
  }
  return got;
}

/**
 * Whether someone's own rules let an agent run these commands and read these files without asking. A rule about reading
 * is meant for the agent's own tool, but "cat" shows the same.
 */
export function free(rules: Rule[], { files, wide }: Reading, commands: string[]): boolean {
  const lets = (action: string, what: string): boolean =>
    rules.findLast((r) => fits(r.action, action) && fits(r.resource, what))?.effect === 'allow';
  const own = rules.filter((r) => fits(r.action, 'read'));
  const last = own.slice(
    Math.max(
      0,
      own.findLastIndex((r) => r.resource === '*'),
    ),
  );
  return (
    commands.length > 0 &&
    commands.every((c) => lets('shell', c)) &&
    lets('read', 'any') &&
    // What is not named can't be compared with a rule. The usual one, for .env, is taken care of above.
    (!wide || last.every((r) => r.effect === 'allow' || /^\*\.env(\.\*)?$/.test(r.resource))) &&
    files.every((f) => [f, f.toLowerCase(), ...(wide ? [f + '/any'] : [])].every((path) => lets('read', path)))
  );
}
