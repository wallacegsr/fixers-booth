// Made-up agents for looking around and for screenshots. Connects to nothing.
import { source, type GitAction, type GitDesk } from './git.ts';
import { shown } from './attach.ts';
import { BACK, NEW } from './hermes.ts';
import type { Shots } from './pictures.ts';
import {
  Refused,
  type Action,
  type Archived,
  type Ask,
  type Backend,
  type BoardAction,
  type Command,
  type FileChange,
  type Job,
  type Models,
  type Offer,
  type Place,
  type Project,
  type Spent,
  type Spot,
  type Status,
  type Line,
  type Store,
  type Talk,
  type TalkText,
} from './store.ts';

const ANY = [
  'Reading README.md',
  'Searching the code for main',
  'Editing src/index.ts',
  'Running: npm test',
  'Running: git diff --stat',
];
const STEPS: Record<string, string[]> = {
  KITE: [
    'Reading src/cart/total.ts',
    'Searching the code for roundPrice',
    'Editing src/cart/total.ts',
    'Running: npm test -- cart',
  ],
  MOTH: [
    'Reading src/server.ts',
    'Asking a helper: check how other routes handle limits',
    'Editing src/limits.ts',
    'Running: npm test -- limits',
    'Editing src/server.ts',
  ],
  RAVEN: ['Reading docs/install.md', 'Running: npm run docs', 'Searching the code for BASE_URL'],
  EMBER: [
    'Running: git diff main --stat',
    'Reading test/cart.test.ts',
    'Searching the code for describe(',
    'Running: npm test',
    'Reading package.json',
  ],
  LYNX: ['Running: git diff main --stat', 'Searching the code for icons/', 'Reading src/icons/index.ts'],
  FLINT: ['Editing src/settings.ts', 'Running: npm test'],
  HALO: ['Reading src/checkout/index.ts', 'Searching the code for coupon', 'Running: git log --oneline -5'],
  NOVA: [
    'Reading src/icons/build.ts',
    'Searching the code for cache',
    'Running: git log --oneline -5',
    'Reading package.json',
  ],
};
const ASK: Ask = {
  id: 'demo-ask',
  kind: 'permission',
  title: 'Wants to run a command',
  detail: ['npm install decimal.js'],
  changes: [],
  fields: [],
  locked: '',
  until: 0,
};
const START: [string, string, string, string, Status, Place][] = [
  ['KITE', 'Fix the cart total rounding', 'demo-shop', 'fix-cart-total', 'needs', 'room'],
  ['MOTH', 'Add a rate limit to the API', 'demo-api', 'rate-limit', 'working', 'room'],
  ['RAVEN', 'Check the install guide', 'demo-docs', 'main', 'paused', 'alley'],
  ['EMBER', 'Review the move to the new test runner', 'demo-shop', 'new-runner', 'working', 'alley'],
  ['LYNX', 'Review the icon clean-up', 'demo-app', 'tidy-icons', 'done', 'alley'],
  ['HALO', 'Plan a faster checkout', 'demo-shop', 'main', 'done', 'street'],
  ['NOVA', 'Compare ways to keep built icons', 'demo-app', 'main', 'working', 'street'],
  ['FLINT', 'Rename the settings file', 'demo-app', 'main', 'idle', 'room'],
];
/** What is in the archive: how many hours ago, and what the job said at the end. */
const PAST: [string, string, string, Place, number, string][] = [
  [
    'DRIFT',
    'Show prices with two decimals',
    'demo-shop',
    'room',
    5,
    'Prices go through one function now, in `src/cart/format.ts`. All 41 tests pass.',
  ],
  [
    'QUARTZ',
    'Find out why the login is slow',
    'demo-api',
    'street',
    29,
    'Each login looks up the same user three times. One query would do, which makes it about **four times faster**.',
  ],
  [
    'COBALT',
    'Review the new search box',
    'demo-app',
    'alley',
    52,
    'Ready to merge. One small thing: the box has no label for screen readers.',
  ],
  [
    'BYTE',
    'Move the docs to one folder',
    'demo-docs',
    'room',
    190,
    'Everything is under `docs/` now, and the 12 links that pointed elsewhere are fixed.',
  ],
  [
    'LOTUS',
    'Plan gift cards for the shop',
    'demo-shop',
    'street',
    800,
    'It takes three steps: a table for the cards, a field at the checkout, and a page that shows what is left on one.',
  ],
];
const PLAN =
  'The checkout asks for the same address twice and waits for three requests in a row. **Two changes fix most of it.**\n\n| Step | Now | After |\n|---|---:|---:|\n| Address | 2 forms | 1 form |\n| Shipping and coupons | 1.9 s | 0.7 s |\n\n### What to do\n\n1. In `src/checkout/index.ts`, ask for shipping costs and coupons at the same time instead of one after the other.\n2. In `src/checkout/address.ts`, use the shipping address for the bill unless someone changes it.\n3. Add a test for a cart with a coupon and one without.\n\nNothing else needs to change. The payment step stays as it is.';
const REVIEW =
  'Nearly ready. **One thing has to change first.**\n\n1. `src/icons/index.ts` still exports `OldCart`, but its file is gone. The build fails as soon as a page uses it.\n2. `src/icons/build.ts` draws every icon again on each run. It did so before, so that can wait.\n\nThe other 14 icons that were removed are not used anywhere.';
const MODELS: Models['models'] = [
  ['openai', 'OpenAI', 'gpt-6.1-sol', 'GPT-6.1 Sol', null],
  ['openai', 'OpenAI', 'gpt-6.1-luna', 'GPT-6.1 Luna', null],
  ['claude-agent', 'Claude Agent', 'opus', 'Opus', null],
  ['claude-agent', 'Claude Agent', 'sonnet', 'Sonnet', null],
  ['openrouter', 'OpenRouter', 'qwen/qwen-4-coder', 'Qwen 4 Coder', [0.3, 1.2]],
].map(
  ([provider, maker, id, name, price], i) =>
    ({
      provider,
      maker,
      id,
      name,
      price,
      variants: i < 4 ? ['low', 'medium', 'high'] : [],
    }) as Models['models'][number],
);

/** What a made-up step printed. */
function pretend(step: string): string {
  const [, command = ''] = step.match(/^(?:Running|Using terminal): (.*)$/) ?? [];
  if (/^npm (run )?(test|build|docs)/.test(command))
    return `> ${command}\n\n✔ starts with an empty cart (1.2 ms)\n✔ adds up three products (0.8 ms)\n✔ rounds half a cent up (0.6 ms)\n✔ keeps the total when a product is removed (0.7 ms)\n\ntests 48\npass 48\nfail 0\nduration 812 ms`;
  if (command.startsWith('git log'))
    return '4be1c02 Round cart totals once, at the end\n91d07aa Limit each key to 60 requests a minute\nc3f5e18 Say which Node version is needed\n07a94d6 Drop icons nobody uses\n5e2b7f3 Move the cart tests to the new runner';
  if (command) return 'src/index.ts | 4 ++--\n1 file changed, 2 insertions(+), 2 deletions(-)';
  if (step.startsWith('Editing')) return PATCH;
  if (step.startsWith('Searching')) return 'src/index.ts:12\nsrc/index.ts:48\ntest/index.test.ts:9';
  return '1: // Made-up file for the demo\n2: export const total = (rows) => rows.reduce((sum, row) => sum + row.price * row.count, 0);';
}
const PATCH =
  '@@ -12,7 +12,9 @@ export function total(rows) {\n   let sum = 0;\n   for (const row of rows) {\n-    sum += Math.round(row.price * row.count * 100) / 100;\n+    sum += row.price * row.count;\n   }\n-  return sum;\n+  // Round once, at the end, so small errors do not add up.\n+  return Math.round(sum * 100) / 100;\n }';

/** Pictures an agent would have made. They are drawn when someone looks at them. */
const SHOTS = '/tmp/demo-screenshots';
const DRAWN: Record<string, [string, string, string]> = {
  '1-usage-light.svg': ['#f4f1fb', '#1a1335', '#5b6cff'],
  '2-usage-dark.svg': ['#120b26', '#ece8ff', '#22f0e0'],
};

const PROJECT: Project = {
  name: '',
  git: true,
  branch: 'main',
  remote: '',
  aim: '',
  to: '',
  upstream: true,
  pull: '',
  ahead: 0,
  behind: 0,
  changed: 0,
  last: '',
  at: 0,
  trouble: '',
};
const pull = (name: string, branch: string): string =>
  branch === 'main' ? '' : `https://github.com/example/${name}/pull/new/${branch}`;
/** Jobs that Hermes proposes, in the form that places.ts asks for. */
const JOBS = `The shop needs the API first, so start with the plan. The page at the till can wait until that is built.

\`\`\`\`job
project: demo-api
kind: plan
title: Gift cards in the API
Work out how the API stores gift cards and takes money off them. Two orders at the same time must not spend the same euro twice.

Ask me how long a card stays valid.
\`\`\`\`

\`\`\`\`job
project: demo-shop
kind: build
title: Pay with a gift card at the till
Add a field for the code of a gift card to the till, below the total. Show what is left on the card, and let people pay the rest another way. Use the gift card calls of demo-api.

Check it with:

\`\`\`sh
npm test
\`\`\`
\`\`\`\``;
/** Cards that wait on the demo board. The last one starts by itself. */
export function ideas(): BoardAction[] {
  const at = new Date();
  at.setHours(31, 0, 0, 0); // tomorrow at 7
  const { timeZone } = new Intl.DateTimeFormat().resolvedOptions();
  return (
    [
      ['Write release notes for the last two weeks', 'demo-docs', 'room'],
      [
        'Find out why the login page loads slowly.\nMeasure first, then suggest the smallest fix.',
        'demo-app',
        'street',
      ],
      ['Add a dark theme to the settings page', '', ''],
      ['Check for outdated packages and list what changed in them', 'demo-shop', 'room'],
    ] as const
  ).map(([text, repo, place], i) => ({
    type: 'card-add',
    text,
    repo,
    to: 'todo',
    place,
    timing: i === 3 ? { to: 'opencode', at: at.getTime(), every: 'weekday', zone: timeZone } : null,
  }));
}

/** Earlier conversations: what it was about, hours ago, how many tokens it is now, and what was said. */
const TALKS: [string, number, number, [Line['kind'], string][]][] = [
  ['Rate limit and cart rounding', 0, 3_100, []],
  [
    'Why the nightly build is slow',
    3,
    21_400,
    [
      ['you', 'The nightly build takes 40 minutes. Find out where the time goes. Do not change anything yet.'],
      ['tool', 'Using terminal: git log --oneline -5'],
      ['tool', 'Using terminal: npm run build'],
      [
        'agent',
        "Most of it is one step: the icons are drawn again on every run, 26 of the 40 minutes. The rest is normal.\n\nThis would keep them until an icon changes:\n\n```yaml\n- uses: actions/cache\n  with:\n    path: .cache/icons\n    key: icons-${{ hashFiles('src/icons/**') }}\n```\n\nShall I give that to OpenCode?",
      ],
      ['you', 'Yes, in demo-app please.'],
      ['agent', 'OpenCode has it. I will check the build time tomorrow morning.'],
    ],
  ],
  [
    'Plan the 2.0 release',
    27,
    48_200,
    [
      ['you', 'Make a plan for the 2.0 release. What is left to do?'],
      ['tool', 'Using terminal: git log --oneline -5'],
      [
        'agent',
        'Three things are left:\n\n1. The install guide still describes version 1.\n2. The API has no rate limit.\n3. Two tests fail now and then.\n\nI would start with the tests, so the other two can be checked.',
      ],
    ],
  ],
  [
    'Compare three date libraries',
    75,
    12_700,
    [
      ['you', 'Which date library should we use? We only need time zones and formatting.'],
      [
        'agent',
        'None of them. The browser and Node both do time zones and formatting themselves now, with Intl and Temporal. That is one dependency less to keep up to date.',
      ],
    ],
  ],
  [
    'Clean up old branches in demo-shop',
    260,
    6_900,
    [
      ['you', 'Which branches in demo-shop can go?'],
      ['tool', 'Using terminal: git branch --merged'],
      ['agent', 'Eleven are merged and older than two months. I have listed them and deleted nothing.'],
    ],
  ],
];

const FILES = [
  'CHANGELOG.md',
  'README.md',
  'package.json',
  'src/cart/coupon.ts',
  'src/cart/total.ts',
  'src/server.ts',
  'src/settings.ts',
  'test/cart.test.ts',
];
export class Demo implements Backend {
  #store: Store;
  #timer: NodeJS.Timeout | null = null;
  #n = 1;
  #run = '';
  #talk = 0;
  #gone = new Set<number>();
  #archive: Job[] = [];
  #left = new Map<number, Line[]>();
  constructor(store: Store) {
    this.#store = store;
  }
  start(): void {
    const s = this.#store.state;
    s.links = { opencode: 'up', hermes: 'up' };
    s.canPause = true;
    s.repos = ['demo-api', 'demo-app', 'demo-docs', 'demo-shop'];
    s.hermes = { status: 'idle', now: 'Ready for a request', tokens: 18_400, ask: null, waiting: [], finished: 0 };
    const now = Date.now();
    const hours = (n: number): number => now + n * 3_600_000;
    s.canMeter = true;
    s.claude = 'ready';
    s.plans = [
      {
        id: 'openai',
        name: 'ChatGPT',
        at: now - 240_000,
        meters: [
          { label: '5 hours', percent: 62, resets: hours(1.7) },
          { label: 'Week', percent: 38, resets: hours(75) },
        ],
      },
      {
        id: 'claude',
        name: 'Claude',
        at: now - 900_000,
        meters: [
          { label: '5 hours', percent: 17, resets: hours(3.2) },
          { label: 'Week', percent: 81, resets: hours(41) },
        ],
      },
    ];
    s.projects = (
      [
        ['demo-api', 'rate-limit', 1, 0, 1, 'Limit each key to 60 requests a minute', 2],
        ['demo-app', 'tidy-icons', 0, 0, 0, 'Drop icons nobody uses', 5],
        ['demo-docs', 'main', 0, 3, 0, 'Say which Node version is needed', 49],
        ['demo-shop', 'fix-cart-total', 2, 0, 3, 'Move the cart tests to the new runner', 1],
      ] as const
    ).map(([name, branch, ahead, behind, changed, last, ago]) => ({
      ...PROJECT,
      name,
      branch,
      remote: `github.com/example/${name}`,
      pull: ahead ? '' : pull(name, branch),
      ahead,
      behind,
      changed,
      last,
      at: hours(-ago),
    }));
    s.places = {
      hermes: { provider: 'openrouter', id: 'qwen/qwen-4-coder', variant: '', name: 'Qwen 4 Coder' },
      street: { provider: 'claude-agent', id: 'opus', variant: 'high', name: 'Opus' },
      room: null,
      alley: { provider: 'openai', id: 'gpt-6.1-luna', variant: 'low', name: 'GPT-6.1 Luna' },
    };
    START.forEach(([code, title, repo, branch, status, place], i) => {
      const j = this.#job(code, title, repo, branch, i, place);
      s.jobs.push(j);
      this.#set(j, status);
      this.#store.line(j.id, 'you', title);
      this.#tool(j.id, this.#step(j, 0));
      if (code === 'HALO') this.#store.line(j.id, 'agent', PLAN);
      if (code === 'LYNX') this.#store.line(j.id, 'agent', REVIEW);
      if (code === 'FLINT')
        this.#store.line(j.id, 'agent', 'The settings are in `src/settings.ts` now. Nothing else needed to change.');
      if (code === 'MOTH')
        this.#store.line(j.id, 'agent', `The limit holds at 60 requests a minute. Screenshots are in \`${SHOTS}/\`.`);
    });
    PAST.forEach(([code, title, repo, place, ago, text], i) => {
      const t = hours(-ago);
      const j = this.#job(code, title, repo, 'main', START.length + i, place);
      this.#archive.push({ ...j, end: 'succeeded', started: t - 900_000, updated: t, ended: t });
      const step = this.#step(j, 0);
      this.#store.setLines(j.id, [
        { t, kind: 'you', text: title },
        { t, kind: 'tool', text: step, ref: step },
        { t, kind: 'agent', text },
      ]);
    });
    this.#store.line('hermes', 'you', 'Add a rate limit to the demo API and fix the cart rounding bug.');
    this.#store.line(
      'hermes',
      'agent',
      'I split that into two jobs. MOTH has the rate limit and KITE has the rounding bug.',
    );
    this.#store.line('hermes', 'you', 'Next, people should be able to pay with a gift card. Split that up.');
    this.#store.line('hermes', 'agent', JOBS);
    this.#timer = setInterval(() => this.#tick(), 1800);
    this.#store.changed();
  }
  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
  }
  async history(): Promise<void> {
    /* already there */
  }
  #tool(id: string, text: string): void {
    this.#store.line(id, 'tool', text, Date.now(), text);
  }
  async files(_: Spot, query: string): Promise<string[]> {
    const q = query.toLowerCase();
    if (q && !q.endsWith('/')) return FILES.filter((f) => f.toLowerCase().includes(q));
    const inside = FILES.filter((f) => f.startsWith(q)).map((f) => f.slice(q.length).replace(/\/.*/, '/'));
    return [...new Set(inside)].map((f) => q + f).sort((a, b) => Number(b.endsWith('/')) - Number(a.endsWith('/')));
  }
  async commands(): Promise<Command[]> {
    return [
      { name: 'changelog', about: 'Add what changed to CHANGELOG.md' },
      { name: 'init', about: 'guided AGENTS.md setup' },
      { name: 'review', about: 'review changes [commit|branch|pr], defaults to uncommitted' },
    ];
  }
  async output(_: string, ref: string): Promise<string> {
    return pretend(ref);
  }
  async changes(id: string): Promise<FileChange[]> {
    const j = this.#store.state.jobs.find((x) => x.id === id);
    return [...new Set((STEPS[j?.code ?? ''] ?? []).filter((s) => s.startsWith('Editing')))].map((s) => ({
      file: s.slice(8),
      status: 'modified',
      added: 3,
      removed: 2,
    }));
  }
  async patch(): Promise<string> {
    return PATCH;
  }
  async archive(query: string, repo: string): Promise<{ jobs: Archived[]; next: string }> {
    const jobs = this.#archive
      .filter((j) => j.title.toLowerCase().includes(query.toLowerCase()) && (!repo || j.repo === repo))
      .sort((a, b) => b.updated - a.updated)
      .map(({ id, title, repo: name, place, updated, ended }) => ({
        id,
        title,
        repo: name,
        place,
        at: updated,
        ended,
      }));
    return { jobs, next: '' };
  }
  async read(id: string): Promise<TalkText> {
    return { lines: this.#store.lines(id), size: 0, more: false };
  }
  async talks(): Promise<Talk[]> {
    return TALKS.map(([title, ago, , lines], i) => ({
      id: `booth-demo${i}`,
      title,
      first: (lines[0]?.[1] ?? '').slice(0, 60),
      last: Date.now() - ago * 3_600_000 - 240_000,
      current: i === this.#talk,
    })).filter((_, i) => !this.#gone.has(i));
  }
  async talk(id: string): Promise<TalkText> {
    const i = Number(id.slice(10));
    const t = TALKS[i];
    if (!t || this.#gone.has(i)) throw new Refused('Hermes no longer has that conversation.');
    return {
      lines:
        i === this.#talk
          ? this.#store.lines('hermes')
          : (this.#left.get(i) ??
            t[3].map(([kind, text]) => ({ t: 0, kind, text, ...(kind === 'tool' ? { ref: text } : {}) }))),
      size: t[2],
      more: false,
    };
  }
  async models(): Promise<Models> {
    const [{ name }] = MODELS as [Models['models'][number]];
    return { models: MODELS, usual: { hermes: name, street: name, room: name, alley: name } };
  }
  async offers(): Promise<Offer[]> {
    return [
      { id: 'anthropic', name: 'Anthropic', on: false },
      { id: 'openrouter', name: 'OpenRouter', on: true },
    ];
  }
  async supply(): Promise<string> {
    throw new Refused('This is a demo, so there is no OpenCode to add models to.');
  }
  async plans(): Promise<string> {
    for (const p of this.#store.state.plans) if (p.id === 'claude') p.at = Date.now();
    this.#store.changed();
    return '';
  }
  async spent(days: number): Promise<Spent[]> {
    return (
      [
        ['OpenAI', 'gpt-6.1-sol', 96, 1_840_000, 9_200_000, 0],
        ['Claude Agent', 'sonnet', 41, 760_000, 3_900_000, 0],
        ['OpenRouter', 'qwen/qwen-4-coder', 22, 310_000, 120_000, 0.42],
      ] as const
    ).map(([provider, model, steps, tokens, cached, cost]) => ({
      provider,
      model,
      steps: steps * days,
      tokens: tokens * days,
      cached: cached * days,
      cost: cost * days,
    }));
  }
  async pictures(path: string): Promise<Shots> {
    const names = Object.keys(DRAWN);
    const name = names.find((n) => path.endsWith(n)) ?? '';
    if (!name && !path.startsWith(SHOTS)) throw new Refused('The demo only has made-up pictures.');
    return { folder: SHOTS, name, names, more: false };
  }
  async picture(path: string): Promise<string> {
    const [paper, ink, bar] = DRAWN[path.slice(SHOTS.length + 1)] ?? ['#223', '#eef', '#889'];
    const rows = [62, 88, 40, 74, 20].map(
      (w, i) =>
        `<rect x="60" y="${150 + i * 62}" width="${w * 6}" height="30" fill="${i === 4 ? '#ff5a70' : bar}"/><rect x="60" y="${132 + i * 62}" width="90" height="8" fill="${ink}" opacity=".5"/>`,
    );
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="500" viewBox="0 0 720 500"><rect width="720" height="500" fill="${paper}"/><text x="60" y="80" font-family="sans-serif" font-size="34" font-weight="700" fill="${ink}">Requests per key</text>${rows.join('')}</svg>`;
    return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  }
  /** Made-up projects. Everything seems to work and nothing is done. */
  git: GitDesk = {
    refresh: async () => {
      /* already there */
    },
    look: async (repo) => ({
      branches: ['main', 'fix-cart-total', 'rate-limit', 'new-runner'],
      files:
        repo === 'demo-shop'
          ? [
              { file: 'src/cart/total.ts', status: 'modified', added: 3, removed: 2 },
              { file: 'test/cart.test.ts', status: 'modified', added: 3, removed: 2 },
              { file: '.env', status: 'added', added: 0, removed: 0 },
            ]
          : repo === 'demo-api'
            ? [{ file: 'src/limits.ts', status: 'added', added: 3, removed: 2 }]
            : [],
    }),
    patch: async () => PATCH,
    act: async (a: GitAction) => {
      const s = this.#store.state;
      if (a.type === 'git-check') return;
      const repo = a.type === 'git-clone' ? a.repo || source(a.url).name : a.repo;
      const old = s.projects.find((p) => p.name === repo);
      const w = { repo, text: 'Busy', status: 'running' as 'running' | 'done', out: '', at: Date.now() };
      s.git = [...s.git.filter((x) => x.repo !== repo), w];
      this.#store.changed();
      setTimeout(() => {
        Object.assign(w, { status: 'done', text: 'This is the demo, so nothing was done.' });
        if (!old) {
          s.projects = [
            ...s.projects,
            {
              ...PROJECT,
              name: repo,
              remote: a.type === 'git-clone' ? 'example.com/' + repo : '',
              at: Date.now(),
              last: a.type === 'git-clone' ? 'First version' : '',
            },
          ].sort((x, y) => x.name.localeCompare(y.name));
          s.repos = s.projects.map((p) => p.name);
        } else if (a.type === 'git-commit')
          Object.assign(old, {
            changed: a.files ? Math.max(0, old.changed - a.files.length) : 0,
            ahead: old.ahead + 1,
            last: a.message.split('\n')[0],
            at: Date.now(),
          });
        else if (a.type === 'git-link')
          Object.assign(old, {
            git: true,
            remote: 'example.com/' + source(a.url).name,
            last: old.last || 'First version',
            at: Date.now(),
          });
        else if (a.type === 'git-push')
          Object.assign(old, { ahead: 0, upstream: true, pull: pull(old.name, old.branch) });
        else if (a.type === 'git-pull') old.behind = 0;
        else if (a.type === 'git-switch') Object.assign(old, { branch: a.branch, pull: '' });
        this.#store.changed();
      }, 1500);
    },
  };
  #job(code: string, title: string, repo: string, branch: string, i: number, place: Place): Job {
    const m = this.#store.state.places[place];
    return {
      id: `ses_demo${String(i).padStart(12, '0')}`,
      code,
      look: i % 6,
      title,
      repo,
      branch,
      status: 'idle',
      now: '',
      tokens: 9000 + i * 7100,
      cached: 40_000,
      started: Date.now() - i * 420_000,
      updated: Date.now(),
      helpers: i === 1 ? 1 : 0,
      left: code === 'LYNX' ? [{ id: 'demo-left', text: 'npm run dev' }] : [],
      waiting: i === 1 ? [{ id: 'demo-wait', text: 'Leave the health check out of the limit.' }] : [],
      ask: null,
      end: '',
      snag: '',
      edited: 0,
      place,
      from: '',
      ended: 0,
      model: m ? m.id + (m.variant && ` (${m.variant})`) : 'gpt-6.1-sol',
      uses: m ?? { provider: 'openai', id: 'gpt-6.1-sol', variant: '' },
    };
  }
  #step(j: Job, n: number): string {
    const list = STEPS[j.code] ?? ANY.filter((s) => j.place === 'room' || !s.startsWith('Editing'));
    return list[n % list.length]!;
  }
  #set(j: Job, status: Status): void {
    j.status = status;
    j.updated = Date.now();
    j.end = { done: 'succeeded', error: 'failed', idle: 'interrupted' }[status as string] ?? '';
    if (j.end) j.ended = Date.now();
    j.ask = status === 'needs' ? ASK : null;
    if (status === 'idle') j.left = [];
    if (status !== 'working') j.helpers = 0;
    j.now = {
      needs: `${j.ask?.title}${j.ask?.detail[0] ? `: ${j.ask.detail[0]}` : ''}`,
      working: this.#step(j, this.#n),
      paused: 'On hold before its next step',
      done: 'Finished',
      error: 'Tests failed: 2 of 48',
      idle: 'Stopped',
    }[status];
  }
  #tick(): void {
    this.#n++;
    const s = this.#store.state;
    const busy = s.jobs.filter((j) => j.status === 'working');
    const j = busy[this.#n % Math.max(1, busy.length)];
    if (!j) return;
    j.now = this.#step(j, this.#n >> 1);
    j.tokens += 180 + ((this.#n * 37) % 400);
    j.updated = Date.now();
    this.#tool(j.id, j.now);
    if (j.now.startsWith('Editing')) j.edited = Date.now();
    this.#store.changed();
  }
  async prompt(ref: string): Promise<string> {
    return this.#store.state.jobs.find((j) => j.id === ref)?.title ?? '';
  }
  async halt(ref: string): Promise<void> {
    await this.act({ type: 'stop', id: ref.startsWith('ses_') ? ref : 'hermes' });
  }
  #hermes(run: string, status: 'done' | 'stopped', text: string): void {
    if (!run || this.#run !== run) return;
    this.#run = '';
    const h = this.#store.state.hermes;
    h.status = 'idle';
    h.now = 'Ready for a request';
    if (status === 'done') h.finished++;
    this.#store.line('hermes', status === 'done' ? 'agent' : 'note', text);
    this.#store.onRun(run, status, '');
    this.#store.changed();
  }
  async act(a: Action): Promise<string | void> {
    const s = this.#store.state;
    if (a.type === 'start') {
      const names = ['ONYX', 'PIXEL', 'ROOK', 'SABLE', 'TALON', 'VESPER', 'WRAITH', 'CINDER'];
      const i = s.jobs.length + this.#archive.length;
      const n = i - PAST.length;
      const j = this.#job(
        names[n % 8]! + (n > 12 ? `-${n}` : ''),
        a.text.split('\n')[0]!.slice(0, 70),
        a.repo,
        'main',
        i,
        a.place,
      );
      j.tokens = 0;
      j.started = Date.now();
      j.from = a.from ?? '';
      s.jobs.push(j);
      this.#store.line(j.id, 'you', shown(a.text, a.files, !!a.from && a.along));
      this.#set(j, 'working');
      this.#store.changed();
      return j.id;
    }
    if (a.id === 'hermes') {
      if (a.type === 'stop') {
        this.#hermes(this.#run, 'stopped', 'Stopped');
        return;
      }
      if (a.type === 'new') {
        if (this.#run) throw new Refused('Hermes is still working. Stop it first, or wait until it is done.');
        this.#left.set(this.#talk, [...this.#store.lines('hermes')]);
        this.#talk = -1;
        this.#store.restart('hermes', NEW);
        return;
      }
      if (a.type === 'continue') {
        if (this.#run) throw new Refused('Hermes is still working. Stop it first, or wait until it is done.');
        const { lines } = await this.talk(a.talk);
        this.#left.set(this.#talk, [...this.#store.lines('hermes')]);
        this.#talk = Number(a.talk.slice(10));
        this.#store.restart('hermes', BACK, lines);
        return;
      }
      if (a.type === 'forget') {
        const i = Number(a.talk.slice(10));
        if (i === this.#talk) throw new Refused('You are in this conversation now. Go to another one first.');
        this.#gone.add(i);
        return;
      }
      if (a.type !== 'say') return;
      this.#store.line('hermes', 'you', shown(a.text, a.files));
      if (this.#run && a.when === 'now') {
        this.#store.changed();
        return;
      }
      this.#hermes(this.#run, 'done', 'This is the demo, so nothing was sent.');
      const run = `run_demo${++this.#n}`;
      this.#run = run;
      Object.assign(s.hermes, { status: 'working', now: 'Thinking' });
      this.#tool('hermes', 'Using terminal: git log --oneline -5');
      this.#store.onRun(run, 'working', '');
      setTimeout(() => this.#hermes(run, 'done', 'This is the demo, so nothing was sent.'), 8000);
      this.#store.changed();
      return run;
    }
    if (a.type === 'unarchive') {
      s.jobs.push(...this.#archive.filter((x) => x.id === a.id));
      this.#archive = this.#archive.filter((x) => x.id !== a.id);
      return this.#store.changed();
    }
    const j = s.jobs.find((x) => x.id === a.id);
    if (!j || a.type === 'new' || a.type === 'continue' || a.type === 'forget')
      throw new Refused('That job is no longer there.');
    if (a.type === 'say') {
      const text = shown(a.text, a.files);
      if (j.status === 'needs' || (a.when === 'next' && j.status === 'working'))
        j.waiting = [...j.waiting, { id: `demo-${++this.#n}`, text }];
      else this.#store.line(j.id, 'you', text);
      if (!['working', 'paused', 'needs'].includes(j.status)) this.#set(j, 'working');
    } else if (a.type === 'unsay') {
      const back = j.waiting.find((w) => w.id === a.message);
      j.waiting = j.waiting.filter((w) => w !== back);
      this.#store.changed();
      return back?.text;
    } else if (a.type === 'archive') {
      s.jobs = s.jobs.filter((x) => x !== j);
      this.#archive.push({ ...j, left: [], updated: Date.now() });
    } else if (a.type === 'model') {
      const name = MODELS.find((m) => m.provider === a.model.provider && m.id === a.model.id)?.name ?? a.model.id;
      const effort = a.model.variant && ` (${a.model.variant})`;
      Object.assign(j, { uses: a.model, model: a.model.id + effort });
      this.#store.line(j.id, 'note', `You changed the model to ${name}${effort}`);
    } else if (a.type === 'stop-command') {
      this.#store.line(j.id, 'note', `Stopped by you: ${j.left.find((l) => l.id === a.command)?.text}`);
      j.left = j.left.filter((l) => l.id !== a.command);
    } else if (a.type === 'seen') {
      if (j.status === 'done' || j.status === 'error') j.status = 'idle';
    } else {
      this.#store.line(
        j.id,
        'note',
        {
          pause: 'Paused by you',
          resume: 'Resumed by you',
          stop: 'Stopped',
          approve: 'Approved',
          deny: 'Denied',
          reply: 'Answered',
          'no-pictures': 'Goes on without the pictures',
        }[a.type],
      );
      this.#set(
        j,
        a.type === 'pause' ? 'paused' : a.type === 'stop' ? 'idle' : a.type === 'deny' && !a.why ? 'idle' : 'working',
      );
    }
    this.#store.changed();
  }
}
