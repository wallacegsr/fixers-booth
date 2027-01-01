// Git for the projects in the workspace. Commands run in the OpenCode container, through its API, because that is where the
// projects are. No model is involved. The scripts below are fixed: what someone types only reaches Git as a separate argument.
import { createHash } from 'node:crypto';
import { Refused, clean, hunks, printed, type FileChange, type Project, type Store } from './store.ts';

export type GitAction =
  | { type: 'git-clone'; url: string; repo: string }
  | { type: 'git-new'; repo: string }
  /** Ties a folder that is already there to a repository, and gets the files. */
  | { type: 'git-link'; url: string; repo: string; anyway: boolean }
  | { type: 'git-check' }
  | { type: 'git-pull'; repo: string; anyway: boolean }
  /** "aim" is what the page got with the project, so a push only happens if everything is still as it was shown. */
  | { type: 'git-push'; repo: string; aim: string }
  | { type: 'git-switch'; repo: string; branch: string; create: boolean; anyway: boolean }
  /** "files" is null for everything. */
  | { type: 'git-commit'; repo: string; message: string; files: string[] | null; anyway: boolean };
/** The most that is read of what a script printed. */ export const MOST_OUT = 4_000_000;
/** Files that often hold passwords or keys, so they should not end up in Git by accident. */
export const RISKY =
  /(?:^|\/)(?:\.env(?!\.(?:example|sample|template)$)(?:\..+)?|[^/]+\.(?:pem|key|p12|pfx|keystore)|id_(?:rsa|ed25519|ecdsa)|credentials(?:\.json)?|\.npmrc|\.netrc|\.git-credentials)$/i;
interface Look {
  branches: string[];
  files: FileChange[];
}
/** What the page can do with projects. The demo has its own. */
export interface GitDesk {
  refresh(): Promise<void>;
  act(a: GitAction): Promise<void>;
  look(repo: string): Promise<Look>;
  patch(repo: string, file: string): Promise<string>;
}
/** Runs a script in the workspace folder. */
export type Run = (
  script: string,
  args: string[],
  seconds: number,
  most?: number,
) => Promise<{ code: number; out: string }>;

/** Names a folder may have. The first character keeps out "..", hidden folders and anything that looks like an option. */
export const FOLDER = /^\w[\w.-]{0,99}$/;
/** Branch names, a little stricter than Git itself. */
export const BRANCH = /^(?!.*(?:\.\.|\/\/|@\{|\.lock$|[/.]$))[A-Za-z0-9_][\w./+#@-]{0,199}$/;

/** Turns what someone typed into an address Git can clone, and a folder name for it. "owner/name" means GitHub. */
export function source(typed: string): { url: string; name: string } {
  const v = typed.trim();
  let url = '';
  if (/^\w[\w.-]*\/\w[\w.-]*$/.test(v)) url = `https://github.com/${v.replace(/\.git$/, '')}.git`;
  else if (/^[\w][\w.-]*@[\w][\w.-]*:[\w~][\w./~+-]*$/.test(v)) url = v;
  else {
    let u: URL;
    try {
      u = new URL(/^(?:github|gitlab|codeberg|bitbucket)\.\w+\//.test(v) ? 'https://' + v : v);
    } catch {
      throw new Refused('That is not an address Git can use. Try https://github.com/owner/name or owner/name.');
    }
    if (!['https:', 'http:', 'ssh:'].includes(u.protocol) || !u.hostname || u.hostname.startsWith('-'))
      throw new Refused('Only https and ssh addresses work here.');
    if (u.password || (u.username && u.protocol !== 'ssh:'))
      throw new Refused(
        'Leave the name, password or token out of the address. Git would save it as plain text in the project.',
      );
    u.hash = '';
    u.search = '';
    if (u.pathname.length < 2) throw new Refused('That address has no repository in it.');
    url = u.href.replace(/\/+$/, '');
  }
  if (url.length > 500) throw new Refused('That address is too long.');
  return { url, name: (url.split(/[/:]/).at(-1) ?? '').replace(/\.git$/, '') };
}

// Git must never wait for someone to type something, and only use the network in the ways it is asked to.
const SETUP =
  'export GIT_TERMINAL_PROMPT=0 GIT_ALLOW_PROTOCOL=https:http:ssh GIT_EDITOR=true GIT_MERGE_AUTOEDIT=no GIT_PAGER=cat LC_ALL=C GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh} -o BatchMode=yes"\n';
/** Overrules a setting of the project for the commands that follow. */
const OFF =
  'off() { n=${GIT_CONFIG_COUNT:-0}; export "GIT_CONFIG_KEY_$n=$1" "GIT_CONFIG_VALUE_$n=$2" GIT_CONFIG_COUNT=$((n + 1)); }\noff core.fsmonitor false\n';
const IN = `${SETUP}${OFF}cd -- "$1" || exit 1\n`;
/**
 * Only for looking: turns off the filters in a project's own Git settings, and anything over the network. An agent that may edit
 * files but has to ask before it runs a command could otherwise put a command there, and opening Projects would run it. The same
 * goes for "core.fsmonitor", for hooks, and for a sign-in helper when Git tries to download something that is missing.
 */
const CALM = [
  'export GIT_OPTIONAL_LOCKS=0 GIT_NO_LAZY_FETCH=1 GIT_ALLOW_PROTOCOL=none; off core.hooksPath /dev/null; off hook.post-index-change.enabled false; tab=$(printf "\\t")',
  'calm() { set -f; IFS="', // the line break is the separator
  '"; for l in $(git config --show-scope --name-only --get-regexp "^(filter\\..*\\.(clean|smudge|process|required)|hook\\..*\\.(event|command))$" 2>/dev/null); do case $l in *"$tab"hook.*) l=${l#*"$tab"}; off "${l%.*}.enabled" false;; local*|worktree*) off "${l#*"$tab"}" "";; esac; done; unset IFS; set +f; }',
  '',
].join('\n');
const BASE = 'base=HEAD; git rev-parse -q --verify HEAD >/dev/null || base=$(git hash-object -t tree /dev/null)\n';
/** Between the parts of an answer. No name in Git can hold these characters in this order, so no file can pass for the end of a part. */
const NEXT = '\0\0\u001e\0';
const MARK = "printf '\\0\\0\\036\\0'";
const STATUS = `${SETUP}${OFF}${CALM}plain() { tr -d '\\036\\037'; }
for d do printf '\\036%s' "$d"; [ -e "$d/.git" ] || continue; printf '\\037'; (cd -- "$d" || exit; calm
git status --porcelain=v2 --branch --ignore-submodules=dirty 2>&1 | plain; printf '\\037'; git log -1 --no-show-signature --format='%ct %s' 2>/dev/null | plain; printf '\\037'; git remote get-url origin 2>/dev/null | plain; printf '\\037'; git remote get-url --push --all origin 2>/dev/null | plain; printf '\\037'; m=refs/remotes/origin/HEAD; git symbolic-ref -q "$m" | plain; git rev-list --count --max-count=1 "$m..HEAD" 2>/dev/null); done; true`;
const LOOK = `${IN}${CALM}calm\n${BASE}git diff --no-ext-diff --no-textconv --no-renames --ignore-submodules=dirty --numstat -z "$base" -- || exit 1
${MARK}; git diff --no-ext-diff --no-textconv --no-renames --ignore-submodules=dirty --name-status -z "$base" --; ${MARK}; git ls-files --others --exclude-standard -z; ${MARK}
git for-each-ref --sort=-committerdate --count=300 --format='%(refname)' refs/heads refs/remotes`;
const PATCH = `${IN}${CALM}calm\n${BASE}if [ "$3" = new ]; then git diff --no-ext-diff --no-textconv --no-index -- /dev/null "./$2"; else git --literal-pathspecs diff --no-ext-diff --no-textconv --no-renames --ignore-submodules=dirty "$base" -- "$2"; fi; true`;
/**
 * Sends one commit to one branch at the addresses that were shown, and to nothing else. On the server the branch gets the name it
 * has here, also when it was made from another one there: that name is what you saw.
 */
const PUSH = `${IN}b=$(git symbolic-ref -q HEAD) || { echo 'No branch is checked out'; exit 1; }; b=\${b#refs/heads/}
to=$(git remote get-url --push --all origin 2>/dev/null) || { echo 'No configured push destination'; exit 1; }
[ "$to" = "$2" ] && [ "$b" = "$3" ] && [ "$(git rev-parse -q --verify HEAD)" = "$4" ] || { echo 'The project has changed'; exit 1; }
r=$(git config "branch.$b.remote"); [ "\${r:-origin}" = origin ] || { echo 'This branch follows another remote'; exit 1; }
git push --no-recurse-submodules --no-follow-tags origin "$4:refs/heads/$b" && git config "branch.$b.remote" origin && git config "branch.$b.merge" "refs/heads/$b"`;
/**
 * Ties a folder to a repository. Files that are there stay as they are: when the repository has one with the same name, or the
 * project has a history of its own, nothing changes. The address is set last, so a try that was cut off can be done again. An
 * empty folder of another user, such as the one Hermes runs as, is made anew, because Git would not work in it.
 */
const LINK = `${SETUP}${OFF}[ -O "$1" ] || { rmdir -- "$1" 2>/dev/null && mkdir -- "$1"; }
cd -- "$1" || exit 1
to=$(git ls-remote --symref -- "$2" HEAD) || exit 1
to=$(printf '%s\\n' "$to" | sed -n 's|^ref: refs/heads/||p' | cut -f 1)
has() { git rev-parse -q --verify "$1" >/dev/null; }
undo() { if [ "$new" ]; then rm -rf .git; else git for-each-ref --format='delete %(refname)' refs/remotes/origin | git update-ref --stdin; fi; exit 1; }
new=; [ -e .git ] || { new=1; git init -q -b main || undo; }
! has HEAD || ! git remote get-url origin >/dev/null 2>&1 || { echo 'Already linked'; exit 1; }
git fetch --no-tags -- "$2" '+refs/heads/*:refs/remotes/origin/*' || undo
if has HEAD; then [ -z "$to" ] || git merge-base HEAD "refs/remotes/origin/$to" >/dev/null || { echo 'Nothing in common'; undo; }
elif [ "$to" ]; then git checkout -q --no-overwrite-ignore --no-track -b "$to" "refs/remotes/origin/$to" || undo; fi
git config --replace-all remote.origin.url "$2" && git config --replace-all remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*' || exit 1
git config --unset-all remote.origin.pushurl; b=$(git symbolic-ref -q --short HEAD)
! has "refs/remotes/origin/$b" || git branch -q --set-upstream-to "origin/$b"`;
const DO = {
  'git-clone': `${SETUP}git clone -- "$2" "$1"`,
  'git-new': `${SETUP}[ ! -e "$1" ] || [ -z "$(ls -A -- "$1")" ] || { echo "already exists and is not an empty directory"; exit 1; }; mkdir -p -- "$1" && cd -- "$1" && git init -q -b main`,
  'git-link': LINK,
  'git-check': `${IN}git remote get-url origin >/dev/null 2>&1 || exit 0; git fetch --prune origin`,
  'git-pull': `${IN}git pull --ff-only`,
  'git-push': PUSH,
  'git-switch': `${IN}git switch "$2"`,
  'git-branch': `${IN}git switch -c "$2"`,
  'git-commit': `${IN}git add -A && git commit -q -m "$2" && git log -1 --format='%h %s'`,
  // Only the files that were picked, as they are now. Everything else stays as it was, also what was already added for a commit.
  // A folder that was swapped for a link would bring in files from somewhere else, so that is refused. Files that are new to Git
  // have to be added first, and are taken out again when the commit fails.
  'git-pick': `${IN}m=$2; shift 2; new=
for f do d=$f; while case $d in */*) ;; *) false;; esac; do d=\${d%/*}; [ ! -L "$d" ] || { echo 'A folder has become a link'; exit 1; }; done; done
undo() { for f do case $new in +*) git --literal-pathspecs rm -q --cached -f -- "$f" >/dev/null 2>&1;; esac; new=\${new#?}; done; exit 1; }
for f do if { [ ! -e "$f" ] && [ ! -L "$f" ]; } || git --literal-pathspecs ls-files --error-unmatch -- "$f" >/dev/null 2>&1; then new=$new-; else git --literal-pathspecs add -- "$f" || undo "$@"; new=$new+; fi; done
git --literal-pathspecs commit -q -m "$m" --only -- "$@" || undo "$@"
git log -1 --format='%h %s'`,
};
const WORDS = {
  'git-clone': ['Cloning', 'Cloned', 'Could not clone this'],
  'git-new': ['Making the folder', 'Ready', 'Could not make the folder'],
  'git-link': ['Linking', 'Linked', 'Could not link this'],
  'git-check': ['Checking for updates', 'Checked', 'Could not check for updates'],
  'git-pull': ['Getting updates', 'Got the updates', 'Could not get the updates'],
  'git-push': ['Pushing', 'Pushed', 'Could not push'],
  'git-switch': ['Switching branch', 'Switched', 'Could not switch'],
  'git-commit': ['Committing', 'Committed', 'Could not commit'],
} as const;
/** What to do about the usual problems. */
const HINTS: [RegExp, string][] = [
  [
    /dubious ownership/,
    'This folder belongs to another user in the container, for example the one Hermes runs as, so Git leaves it alone. Give it to the user OpenCode runs as.',
  ],
  [
    /could not read (?:Username|Password)|Authentication failed|terminal prompts disabled|Permission denied \(publickey|Repository not found|repository '[^'\n]{0,600}' not found/i,
    'Either that repository does not exist, or it is private and the OpenCode container is not signed in to it. The install guide on GitHub shows how to sign in.',
  ],
  [
    /The requested URL returned error: 403|Permission to [^\n]{0,300}? denied|Write access to repository not granted/i,
    'The OpenCode container is signed in, but may not do this in that repository.',
  ],
  [
    /Host key verification failed/,
    'The container does not know that server yet. Use the https address, or connect to it once with ssh in the container.',
  ],
  [
    /Could not resolve host|unable to access|Connection (?:refused|timed out)|Network is unreachable/i,
    'The container cannot reach that server.',
  ],
  [
    /already exists and is not an empty directory/,
    'There is already something in that folder. Pick another name, or open that project below and link it there.',
  ],
  [/^Already linked/m, 'This project is already linked to a repository.'],
  [
    /^Nothing in common/m,
    'This project has commits of its own that have nothing to do with that repository. Clone it into a new folder instead, with Add project.',
  ],
  [
    /tell me who you are|empty ident|unable to auto-detect email/i,
    'Git needs a name and an email address for commits. Set them once in the OpenCode container. The install guide on GitHub shows how.',
  ],
  [
    /fast-forward, aborting|divergent|diverging/i,
    'There are new commits both here and on the server. Ask an agent to merge them.',
  ],
  [
    /untracked working tree files would be overwritten/,
    'Files here have the same names as files in the repository, and would be overwritten. Rename or move yours first.',
  ],
  [
    /would be overwritten|Please commit your changes/i,
    'Changes that are not committed are in the way. Commit them first.',
  ],
  [/fetch first|non-fast-forward|\[rejected\]/i, 'The server has newer commits. Get the updates first.'],
  [/no tracking information|no such ref was fetched/i, 'This branch is not on the server yet.'],
  [
    /does not appear to be a git repository|No configured push destination/i,
    'This project has no server to push to yet.',
  ],
  [/^The project has changed/m, 'The project was changed just now. Check where the push goes, then try again.'],
  [
    /^This branch follows another remote/m,
    'This branch belongs to another server than the one shown here. Push it in a terminal.',
  ],
  [/^No branch is checked out/m, 'No branch is checked out, so there is nothing to push.'],
  [/nothing (?:added )?to commit|no changes added to commit/, 'There is nothing to commit.'],
  [
    /cannot do a partial commit during a (?:merge|cherry-pick|rebase)/,
    'A merge is not finished here, so everything has to go into one commit. Pick all files, or ask an agent to finish the merge.',
  ],
  [
    /^A folder has become a link/m,
    'A folder in here was swapped for a link, so picking files is not safe. Look at it in a terminal.',
  ],
  [/pathspec [^\n]{0,1200} did not match any file\(s\) known/, 'One of the files is gone. Look at the list again.'],
  [/invalid reference|did not match any file/, 'That branch does not exist.'],
  [/a branch named [^\n]{0,300}? already exists/, 'There is already a branch with that name.'],
  [
    /Permission denied|could not create (?:work tree|leading)|cannot mkdir|Read-only file system/i,
    'The user OpenCode runs as may not write there.',
  ],
  [/git: (?:command )?not found/, 'Git is not installed in the OpenCode container.'],
];
/** Git says what went wrong at the end, and a server can send any amount of text before that. */
export const hint = (out: string): string => {
  const end = out.slice(-20_000);
  return HINTS.find(([r]) => r.test(end))?.[1] ?? '';
};

/** The address of a repository for people: without a name or token that may be in it. */
const place = (url: string): string =>
  clean(
    url
      .trim()
      .replace(/^[a-z+]+:\/\//i, '')
      .replace(/^[^/@]*@/, '')
      .replace(/^([^/:]+):(?!\d+\/)/, '$1/')
      .replace(/\.git\/?$/, ''),
    200,
  );
/** Where GitHub starts a pull request for a branch. It is the address GitHub itself answers a push with. */
const pull = (to: string, branch: string): string => {
  const [, repo] =
    to.match(/^(?:(?:https?|ssh):\/\/)?(?:[^/@\s]+@)?github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i) ?? [];
  return repo ? `https://github.com/${repo}/pull/new/${branch.split('/').map(encodeURIComponent).join('/')}` : '';
};
/** Exactly where a push goes: the addresses, the branch and the commit. */
interface Goal {
  aim: string;
  to: string;
  branch: string;
  commit: string;
}
export function readStatus(out: string, goals = new Map<string, Goal>()): Project[] {
  return out
    .split('\u001e')
    .slice(1)
    .map((block) => {
      const [name = '', status, last = '', remote = '', push = '', main = ''] = block.split('\u001f');
      const goal: Goal = { aim: '', to: push.trimEnd(), branch: '', commit: '' };
      goals.set(name, goal);
      const p: Project = {
        name,
        git: status !== undefined,
        branch: '',
        remote: place(remote),
        aim: '',
        to: push.trim().split('\n').map(place).join(' and '),
        upstream: false,
        pull: '',
        ahead: 0,
        behind: 0,
        changed: 0,
        last: '',
        at: 0,
        trouble: '',
      };
      if (status === undefined) return p;
      if (/^fatal: /m.test(status)) p.trouble = hint(status) || clean(status, 300);
      let follows = '';
      let there = false; // or the branch was deleted on the server
      for (const l of status.split('\n')) {
        const [, key, value = ''] = l.match(/^# branch\.(\w+) (.*)$/) ?? [];
        if (key === 'oid') goal.commit = value;
        else if (key === 'head') {
          goal.branch = value;
          p.branch = clean(value === '(detached)' ? 'no branch' : value, 200);
        } else if (key === 'upstream') {
          p.upstream = true;
          follows = value;
        } else if (key === 'ab') {
          const [, a, b] = value.match(/^\+(\d+) -(\d+)$/) ?? [];
          there = follows === `origin/${goal.branch}`;
          p.ahead = Number(a ?? 0);
          p.behind = Number(b ?? 0);
        } else if (/^[12u?] /.test(l)) p.changed++;
      }
      // Only when all of the branch is there under its own name, and it has something that the main one doesn't. A project that was
      // not cloned may not know which one that is.
      const [first = '', own = ''] = main.trim().split('\n');
      const usual = first ? `refs/remotes/origin/${goal.branch}` === first : /^(?:main|master)$/.test(goal.branch);
      if (there && !p.ahead && !usual && own !== '0') p.pull = pull(goal.to, goal.branch);
      const [, at, text = ''] = last.match(/^(\d+) (.*)/) ?? [];
      p.at = Number(at ?? 0) * 1000;
      p.last = clean(text, 200);
      p.aim = goal.aim = createHash('sha256')
        .update(JSON.stringify([goal.to, goal.branch, goal.commit]))
        .digest('hex')
        .slice(0, 32);
      return p;
    });
}
function readLook(out: string): Look {
  const [counts = '', kinds = '', fresh = '', refs = ''] = out.split(NEXT);
  const kind = new Map<string, string>();
  const k = kinds.split('\0');
  for (let i = 0; i + 1 < k.length; i += 2) kind.set(k[i + 1]!, k[i]!);
  const files = counts
    .split('\0')
    .filter(Boolean)
    .map((l) => {
      const [a = '', d = '', ...name] = l.split('\t');
      const file = name.join('\t');
      return {
        file,
        status: { A: 'added', D: 'deleted' }[kind.get(file) ?? ''] ?? 'modified',
        added: Number(a) || 0,
        removed: Number(d) || 0,
      };
    });
  for (const file of fresh.split('\0').filter(Boolean)) files.push({ file, status: 'added', added: 0, removed: 0 });
  const all = refs
    .split('\n')
    .map((r) => r.trim().replace(/^refs\/(?:heads|remotes\/[^/]+)\//, ''))
    .filter((r) => r !== 'HEAD' && BRANCH.test(r));
  return { branches: [...new Set(all)], files };
}

export class Git implements GitDesk {
  #store: Store;
  #run: Run;
  #names: () => Promise<void>;
  #busy = new Set<string>();
  #going: Promise<void> | null = null;
  #goals = new Map<string, Goal>();
  constructor(store: Store, run: Run, names: () => Promise<void>) {
    this.#store = store;
    this.#run = run;
    this.#names = names;
  }
  #ready(): void {
    if (this.#store.state.links.opencode !== 'up')
      throw new Refused('OpenCode is not connected right now, and the projects are in its container.');
  }
  #known(repo: string): void {
    this.#ready();
    if (!this.#store.state.repos.includes(repo)) throw new Refused('That project is no longer there.');
  }

  /** Reads how all projects stand. Asked again while it is busy, it answers both at once. */
  refresh(): Promise<void> {
    this.#ready();
    return (this.#going ??= this.#read().finally(() => {
      this.#going = null;
    }));
  }
  async #read(): Promise<void> {
    await this.#names();
    const { repos } = this.#store.state;
    const { out } = repos.length ? await this.#run(STATUS, repos, 60) : { out: '' };
    this.#goals.clear();
    this.#store.state.projects = readStatus(out, this.#goals);
    this.#store.state.git = this.#store.state.git.filter((w) => w.status === 'running' || Date.now() - w.at < 600_000);
    this.#store.changed();
  }
  async look(repo: string): Promise<Look> {
    this.#known(repo);
    const { code, out } = await this.#run(LOOK, [repo], 30);
    if (code) throw new Refused(hint(out) || 'Git could not read this project.');
    if (out.length >= MOST_OUT) throw new Refused('There are too many changes to show here.');
    return readLook(out);
  }
  async patch(repo: string, file: string): Promise<string> {
    const f = (await this.look(repo)).files.find((x) => x.file === file);
    if (!f) throw new Refused('That file is no longer changed.'); // so only files that Git itself lists can be read
    const { out } = await this.#run(
      PATCH,
      [repo, file, f.status === 'added' ? await this.#tracked(repo, file) : ''],
      30,
    );
    return hunks(out) || 'Not a text file, or an empty one.';
  }
  async #tracked(repo: string, file: string): Promise<string> {
    return (
      await this.#run(
        `${IN}${CALM}git --literal-pathspecs ls-files --error-unmatch -- "$2" >/dev/null 2>&1`,
        [repo, file],
        15,
      )
    ).code
      ? 'new'
      : '';
  }

  async act(a: GitAction): Promise<void> {
    this.#ready();
    if (a.type === 'git-check') {
      const list = this.#store.state.projects.filter((p) => p.git && p.remote && !p.trouble && !this.#busy.has(p.name));
      void (async () => {
        for (let i = 0; i < list.length; i += 4)
          await Promise.all(list.slice(i, i + 4).map((p) => this.#start('git-check', p.name, [p.name], 60)));
        await this.refresh().catch(() => {});
      })();
      return;
    }
    if (a.type === 'git-clone') {
      const { url, name } = source(a.url);
      const repo = a.repo || name;
      if (!FOLDER.test(repo))
        throw new Refused('Give the folder a name with only letters, digits, dots, dashes and underscores.');
      this.#free(repo);
      void this.#start('git-clone', repo, [repo, url], 1800, true);
      return;
    }
    if (a.type === 'git-new') {
      this.#free(a.repo);
      void this.#start('git-new', a.repo, [a.repo], 30, true);
      return;
    }
    this.#known(a.repo);
    this.#free(a.repo);
    const live = this.#store.state.jobs.filter(
      (j) => j.repo === a.repo && ['working', 'needs', 'paused'].includes(j.status),
    );
    if (live.length && a.type !== 'git-push' && !a.anyway)
      throw new Refused(
        `${live.map((j) => j.code).join(', ')} ${live.length > 1 ? 'are' : 'is'} still at work in this project.`,
      );
    if (a.type === 'git-link') {
      void this.#start(a.type, a.repo, [a.repo, source(a.url).url], 1800, true);
      return;
    }
    if (a.type === 'git-push') {
      const g = this.#goals.get(a.repo);
      if (!g || g.aim !== a.aim)
        throw new Refused(
          'This project has changed since you looked at it. Check where the push goes, then try again.',
        );
      if (g.commit === '(initial)') throw new Refused('There is nothing to push yet. Commit something first.');
      void this.#start(a.type, a.repo, [a.repo, g.to, g.branch, g.commit], 300, true);
      return;
    }
    if (a.type === 'git-commit' && a.files) {
      const files = [...new Set(a.files)];
      if (Buffer.byteLength(files.join('')) > 60_000)
        throw new Refused('These are too many files to pick one by one. Commit all of them, or use a terminal.');
      const now = new Set((await this.look(a.repo)).files.map((f) => f.file)); // so only files that Git itself lists get in
      const gone = files.find((f) => !now.has(f));
      if (gone) throw new Refused(`${clean(gone, 200)} has no changes any more. Look at the list again.`);
      // A file in the place of a folder, or the other way around. Git would mix the two up when it gets only one of them.
      const swapped = files.find((f) => [...now].some((x) => x.startsWith(f + '/') || f.startsWith(x + '/')));
      if (swapped)
        throw new Refused(
          `${clean(swapped, 200)} is part of a folder that was swapped for a file or a link, so it cannot be committed by itself. Look at it well, then commit all files.`,
        );
      this.#free(a.repo);
      void this.#start('git-pick', a.repo, [a.repo, a.message, ...files], 120, true);
      return;
    }
    void (a.type === 'git-commit'
      ? this.#start(a.type, a.repo, [a.repo, a.message], 120, true)
      : a.type === 'git-switch'
        ? this.#start(a.create ? 'git-branch' : a.type, a.repo, [a.repo, a.branch], 60, true)
        : this.#start(a.type, a.repo, [a.repo], 300, true));
  }
  #free(repo: string): void {
    if (this.#busy.has(repo)) throw new Refused('Git is still busy in this project.');
  }
  /** Does one thing and keeps the page up to date on how it goes. It can take minutes, so nobody waits for it. */
  async #start(what: keyof typeof DO, repo: string, args: string[], seconds: number, look = false): Promise<void> {
    const words = WORDS[what === 'git-branch' ? 'git-switch' : what === 'git-pick' ? 'git-commit' : what];
    const { state } = this.#store;
    this.#busy.add(repo);
    const work = {
      repo,
      text: words[0] as string,
      status: 'running' as 'running' | 'done' | 'failed',
      out: '',
      at: Date.now(),
    };
    state.git = [...state.git.filter((w) => w.repo !== repo), work];
    this.#store.changed();
    try {
      const { code, out } = await this.#run(DO[what], args, seconds);
      const said = printed(out, 1500, 2500);
      const ok = code === 0;
      Object.assign(work, {
        status: ok ? 'done' : 'failed',
        text: ok ? words[1] : code === -1 ? `${words[2]}: it took too long.` : `${words[2]}. ${hint(out)}`.trim(),
        out: ok && what === 'git-check' ? '' : said,
        at: Date.now(),
      });
    } catch (e) {
      console.error('Git:', (e as Error).message);
      Object.assign(work, { status: 'failed', text: `${words[2]}. OpenCode did not answer.`, at: Date.now() });
    }
    if (what === 'git-check' && work.status === 'done') state.git = state.git.filter((w) => w !== work);
    this.#busy.delete(repo);
    this.#store.changed();
    if (look) await this.#again();
  }
  /** Reads anew, also when an older reading is still under way. */
  async #again(): Promise<void> {
    await this.#going?.catch(() => {});
    await this.refresh().catch(() => {});
  }
}
