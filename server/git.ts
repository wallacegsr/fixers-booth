// Git for the projects in the workspace. Commands run in the OpenCode container, through its API, because that is where the
// projects are. No model is involved. The scripts below are fixed: what someone types only reaches Git as a separate argument.
import { Refused, clean, hunks, printed, type FileChange, type Project, type Store } from './store.ts';

export type GitAction =
  | { type: 'git-clone'; url: string; repo: string }
  | { type: 'git-new'; repo: string }
  | { type: 'git-check' }
  | { type: 'git-pull' | 'git-push'; repo: string; anyway: boolean }
  | { type: 'git-switch'; repo: string; branch: string; create: boolean; anyway: boolean }
  | { type: 'git-commit'; repo: string; message: string; anyway: boolean };
export interface Look { branches: string[]; files: FileChange[] }
/** What the page can do with projects. The demo has its own. */
export interface GitDesk { refresh(): Promise<void>; act(a: GitAction): Promise<void>; look(repo: string): Promise<Look>; patch(repo: string, file: string): Promise<string> }
/** Runs a script in the workspace folder. */
export type Run = (script: string, args: string[], seconds: number) => Promise<{ code: number; out: string }>;

/** Names a folder may have. The first character keeps out "..", hidden folders and anything that looks like an option. */
export const FOLDER = /^\w[\w.-]{0,99}$/;
/** Branch names, a little stricter than Git itself. */
export const BRANCH = /^(?!.*(?:\.\.|\/\/|@\{|\.lock$|[/.]$))[A-Za-z0-9_][\w./+#@-]{0,199}$/;

/** Turns what someone typed into an address Git can clone, and a folder name for it. "owner/name" means GitHub. */
export function source(typed: string): { url: string; name: string } {
  const v = typed.trim(); let url = '';
  if (/^\w[\w.-]*\/\w[\w.-]*$/.test(v)) url = `https://github.com/${v.replace(/\.git$/, '')}.git`;
  else if (/^[\w][\w.-]*@[\w][\w.-]*:[\w~][\w./~+-]*$/.test(v)) url = v;
  else {
    let u: URL; try { u = new URL(/^(?:github|gitlab|codeberg|bitbucket)\.\w+\//.test(v) ? 'https://' + v : v); } catch { throw new Refused('That is not an address Git can use. Try https://github.com/owner/name or owner/name.'); }
    if (!['https:', 'http:', 'ssh:'].includes(u.protocol) || !u.hostname || u.hostname.startsWith('-')) throw new Refused('Only https and ssh addresses work here.');
    if (u.password || (u.username && u.protocol !== 'ssh:')) throw new Refused('Leave the name, password or token out of the address. Git would save it as plain text in the project.');
    u.hash = ''; u.search = ''; if (u.pathname.length < 2) throw new Refused('That address has no repository in it.'); url = u.href.replace(/\/+$/, '');
  }
  if (url.length > 500) throw new Refused('That address is too long.'); return { url, name: (url.split(/[/:]/).at(-1) ?? '').replace(/\.git$/, '') };
}

// Git must never wait for someone to type something, and only use the network in the ways it is asked to.
const SETUP = 'export GIT_TERMINAL_PROMPT=0 GIT_ALLOW_PROTOCOL=https:http:ssh GIT_EDITOR=true GIT_MERGE_AUTOEDIT=no GIT_PAGER=cat LC_ALL=C GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh} -o BatchMode=yes"\n';
const IN = SETUP + 'cd -- "$1" || exit 1\n';
const BASE = 'base=HEAD; git rev-parse -q --verify HEAD >/dev/null || base=$(git hash-object -t tree /dev/null)\n';
const STATUS = `${SETUP}export GIT_OPTIONAL_LOCKS=0
for d do printf '\\036%s' "$d"; [ -e "$d/.git" ] || continue; printf '\\037'
git -C "$d" status --porcelain=v2 --branch 2>&1; printf '\\037'; git -C "$d" log -1 --format='%ct %s' 2>/dev/null; printf '\\037'; git -C "$d" remote get-url origin 2>/dev/null; done; true`;
const LOOK = `${IN}export GIT_OPTIONAL_LOCKS=0\n${BASE}git diff --no-ext-diff --no-textconv --no-renames --numstat -z "$base" -- || exit 1
printf '\\036'; git diff --no-ext-diff --no-renames --name-status -z "$base" --; printf '\\036'; git ls-files --others --exclude-standard -z; printf '\\036'
git for-each-ref --sort=-committerdate --count=300 --format='%(refname)' refs/heads refs/remotes`;
const PATCH = `${IN}export GIT_OPTIONAL_LOCKS=0\n${BASE}if [ "$3" = new ]; then git diff --no-ext-diff --no-textconv --no-index -- /dev/null "./$2"; else git --literal-pathspecs diff --no-ext-diff --no-textconv --no-renames "$base" -- "$2"; fi; true`;
const DO = {
  'git-clone': `${SETUP}git clone -- "$2" "$1"`,
  'git-new': `${SETUP}[ ! -e "$1" ] || [ -z "$(ls -A -- "$1")" ] || { echo "already exists and is not an empty directory"; exit 1; }; mkdir -p -- "$1" && cd -- "$1" && git init -q -b main`,
  'git-check': `${IN}git remote get-url origin >/dev/null 2>&1 || exit 0; git fetch --prune origin`,
  'git-pull': `${IN}git pull --ff-only`,
  'git-push': `${IN}if git rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then git push; elif git remote get-url origin >/dev/null 2>&1; then git push -u origin HEAD; else echo 'No configured push destination'; exit 1; fi`,
  'git-switch': `${IN}git switch "$2"`,
  'git-branch': `${IN}git switch -c "$2"`,
  'git-commit': `${IN}git add -A && git commit -q -m "$2" && git log -1 --format='%h %s'`,
};
const WORDS = {
  'git-clone': ['Cloning', 'Cloned', 'Could not clone this'], 'git-new': ['Making the folder', 'Ready', 'Could not make the folder'], 'git-check': ['Checking for updates', 'Checked', 'Could not check for updates'], 'git-pull': ['Getting updates', 'Got the updates', 'Could not get the updates'],
  'git-push': ['Pushing', 'Pushed', 'Could not push'], 'git-switch': ['Switching branch', 'Switched', 'Could not switch'], 'git-commit': ['Committing', 'Committed', 'Could not commit'],
} as const;
/** What to do about the usual problems. */
const HINTS: [RegExp, string][] = [
  [/dubious ownership/, 'This folder belongs to another user in the container, for example the one Hermes runs as, so Git leaves it alone. Give it to the user OpenCode runs as.'],
  [/could not read (?:Username|Password)|Authentication failed|terminal prompts disabled|Permission denied \(publickey|Repository not found|repository '.*' not found/i, 'Either that repository does not exist, or it is private and the OpenCode container is not signed in to it. The install guide on GitHub shows how to sign in.'],
  [/The requested URL returned error: 403|Permission to .* denied|Write access to repository not granted/i, 'The OpenCode container is signed in, but may not do this in that repository.'],
  [/Host key verification failed/, 'The container does not know that server yet. Use the https address, or connect to it once with ssh in the container.'],
  [/Could not resolve host|unable to access|Connection (?:refused|timed out)|Network is unreachable/i, 'The container cannot reach that server.'],
  [/already exists and is not an empty directory/, 'There is already something in that folder. Pick another name.'],
  [/tell me who you are|empty ident|unable to auto-detect email/i, 'Git needs a name and an email address for commits. Set them once in the OpenCode container. The install guide on GitHub shows how.'],
  [/fast-forward, aborting|divergent|diverging/i, 'There are new commits both here and on the server. Ask an agent to merge them.'],
  [/would be overwritten|Please commit your changes/i, 'Changes that are not committed are in the way. Commit them first.'],
  [/fetch first|non-fast-forward|\[rejected\]/i, 'The server has newer commits. Get the updates first.'],
  [/no tracking information|no such ref was fetched/i, 'This branch is not on the server yet.'], [/does not appear to be a git repository|No configured push destination/i, 'This project has no server to push to yet.'],
  [/nothing to commit/, 'There is nothing to commit.'], [/invalid reference|did not match any file/, 'That branch does not exist.'], [/a branch named .* already exists/, 'There is already a branch with that name.'],
  [/Permission denied|could not create (?:work tree|leading)|cannot mkdir|Read-only file system/i, 'The user OpenCode runs as may not write there.'], [/git: (?:command )?not found/, 'Git is not installed in the OpenCode container.'],
];
export const hint = (out: string): string => HINTS.find(([r]) => r.test(out))?.[1] ?? '';

/** The address of a repository for people: without a name or token that may be in it. */
const place = (url: string): string => clean(url.trim().replace(/^[a-z+]+:\/\//i, '').replace(/^[^/@]*@/, '').replace(/^([^/:]+):(?!\d+\/)/, '$1/').replace(/\.git\/?$/, ''), 200);
export function readStatus(out: string): Project[] {
  return out.split('\u001e').slice(1).map((block) => {
    const [name = '', status, last = '', remote = ''] = block.split('\u001f'); const p: Project = { name, git: status !== undefined, branch: '', remote: place(remote), upstream: false, ahead: 0, behind: 0, changed: 0, last: '', at: 0, trouble: '' }; if (status === undefined) return p;
    if (/^fatal: /m.test(status)) p.trouble = hint(status) || clean(status, 300);
    for (const l of status.split('\n')) {
      const [, key, value = ''] = l.match(/^# branch\.(\w+) (.*)$/) ?? []; if (key === 'head') p.branch = clean(value === '(detached)' ? 'no branch' : value, 200); else if (key === 'upstream') p.upstream = true;
      else if (key === 'ab') { const [, a, b] = value.match(/^\+(\d+) -(\d+)$/) ?? []; p.ahead = Number(a ?? 0); p.behind = Number(b ?? 0); } else if (/^[12u?] /.test(l)) p.changed++;
    }
    const [, at, text = ''] = last.match(/^(\d+) (.*)/) ?? []; p.at = Number(at ?? 0) * 1000; p.last = clean(text, 200); return p;
  });
}
export function readLook(out: string): Look {
  const [counts = '', kinds = '', fresh = '', refs = ''] = out.split('\u001e'); const kind = new Map<string, string>(); const k = kinds.split('\0'); for (let i = 0; i + 1 < k.length; i += 2) kind.set(k[i + 1]!, k[i]!);
  const files = counts.split('\0').filter(Boolean).map((l) => { const [a = '', d = '', ...name] = l.split('\t'); const file = name.join('\t'); return { file, status: { A: 'added', D: 'deleted' }[kind.get(file) ?? ''] ?? 'modified', added: Number(a) || 0, removed: Number(d) || 0 }; });
  for (const file of fresh.split('\0').filter(Boolean)) files.push({ file, status: 'added', added: 0, removed: 0 });
  const all = refs.split('\n').map((r) => r.trim().replace(/^refs\/(?:heads|remotes\/[^/]+)\//, '')).filter((r) => r !== 'HEAD' && BRANCH.test(r)); return { branches: [...new Set(all)], files };
}

export class Git implements GitDesk {
  #store: Store; #run: Run; #names: () => Promise<void>; #busy = new Set<string>(); #going: Promise<void> | null = null;
  constructor(store: Store, run: Run, names: () => Promise<void>) { this.#store = store; this.#run = run; this.#names = names; }
  #ready(): void { if (this.#store.state.links.opencode !== 'up') throw new Refused('OpenCode is not connected right now, and the projects are in its container.'); }
  #known(repo: string): void { this.#ready(); if (!this.#store.state.repos.includes(repo)) throw new Refused('That project is no longer there.'); }

  /** Reads how all projects stand. Asked again while it is busy, it answers both at once. */
  refresh(): Promise<void> { this.#ready(); return (this.#going ??= this.#read().finally(() => { this.#going = null; })); }
  async #read(): Promise<void> {
    await this.#names(); const { repos } = this.#store.state; const { out } = repos.length ? await this.#run(STATUS, repos, 60) : { out: '' };
    this.#store.state.projects = readStatus(out); this.#store.state.git = this.#store.state.git.filter((w) => w.status === 'running' || Date.now() - w.at < 600_000); this.#store.changed();
  }
  async look(repo: string): Promise<Look> { this.#known(repo); const { code, out } = await this.#run(LOOK, [repo], 30); if (code) throw new Refused(hint(out) || 'Git could not read this project.'); return readLook(out); }
  async patch(repo: string, file: string): Promise<string> {
    const f = (await this.look(repo)).files.find((x) => x.file === file); if (!f) throw new Refused('That file is no longer changed.'); // so only files that Git itself lists can be read
    const { out } = await this.#run(PATCH, [repo, file, f.status === 'added' ? await this.#tracked(repo, file) : ''], 30); return hunks(out) || 'Not a text file, or an empty one.';
  }
  async #tracked(repo: string, file: string): Promise<string> { return (await this.#run(`${IN}git --literal-pathspecs ls-files --error-unmatch -- "$2" >/dev/null 2>&1`, [repo, file], 15)).code ? 'new' : ''; }

  async act(a: GitAction): Promise<void> {
    this.#ready();
    if (a.type === 'git-check') { const list = this.#store.state.projects.filter((p) => p.git && p.remote && !p.trouble && !this.#busy.has(p.name)); void (async () => { for (let i = 0; i < list.length; i += 4) await Promise.all(list.slice(i, i + 4).map((p) => this.#start('git-check', p.name, [p.name], 60))); await this.refresh().catch(() => {}); })(); return; }
    if (a.type === 'git-clone') { const { url, name } = source(a.url); const repo = a.repo || name; if (!FOLDER.test(repo)) throw new Refused('Give the folder a name with only letters, digits, dots, dashes and underscores.'); this.#free(repo); void this.#start('git-clone', repo, [repo, url], 1800, true); return; }
    if (a.type === 'git-new') { this.#free(a.repo); void this.#start('git-new', a.repo, [a.repo], 30, true); return; }
    this.#known(a.repo); this.#free(a.repo);
    const live = this.#store.state.jobs.filter((j) => j.repo === a.repo && ['working', 'needs', 'paused'].includes(j.status)); if (live.length && !a.anyway && a.type !== 'git-push') throw new Refused(`${live.map((j) => j.code).join(', ')} ${live.length > 1 ? 'are' : 'is'} still at work in this project.`);
    void (a.type === 'git-commit' ? this.#start(a.type, a.repo, [a.repo, a.message], 120, true) : a.type === 'git-switch' ? this.#start(a.create ? 'git-branch' : a.type, a.repo, [a.repo, a.branch], 60, true) : this.#start(a.type, a.repo, [a.repo], 300, true));
  }
  #free(repo: string): void { if (this.#busy.has(repo)) throw new Refused('Git is still busy in this project.'); }
  /** Does one thing and keeps the page up to date on how it goes. It can take minutes, so nobody waits for it. */
  async #start(what: keyof typeof DO, repo: string, args: string[], seconds: number, look = false): Promise<void> {
    const words = WORDS[what === 'git-branch' ? 'git-switch' : what]; const { state } = this.#store; this.#busy.add(repo); const work = { repo, text: words[0] as string, status: 'running' as 'running' | 'done' | 'failed', out: '', at: Date.now() };
    state.git = [...state.git.filter((w) => w.repo !== repo), work]; this.#store.changed();
    try {
      const { code, out } = await this.#run(DO[what], args, seconds); const said = printed(out, 1500, 2500); const ok = code === 0;
      Object.assign(work, { status: ok ? 'done' : 'failed', text: ok ? words[1] : code === -1 ? `${words[2]}: it took too long.` : `${words[2]}. ${hint(out)}`.trim(), out: ok && what === 'git-check' ? '' : said, at: Date.now() });
    } catch (e) { console.error('Git:', (e as Error).message); Object.assign(work, { status: 'failed', text: `${words[2]}. OpenCode did not answer.`, at: Date.now() }); }
    if (what === 'git-check' && work.status === 'done') state.git = state.git.filter((w) => w !== work);
    this.#busy.delete(repo); this.#store.changed(); if (look) await this.#again();
  }
  /** Reads anew, also when an older reading is still under way. */
  async #again(): Promise<void> { await this.#going?.catch(() => {}); await this.refresh().catch(() => {}); }
}
