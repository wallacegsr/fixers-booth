// Watches one OpenCode server and passes on instructions. It reads status and forwards what
// the person asks for; it never talks to a model itself.
import { readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import type { Config } from './config.ts';
import { keep } from './files.ts';
import { MOST_OUT } from './git.ts';
import { isPicture, pictured, type Sent } from './attach.ts';
import { picture } from './pictures.ts';
import type { Task, Tasks } from './preview.ts';
import { answer, sse } from './sse.ts';
import { EARLIER, before, enough, handover, isEarlier, isImage, turns, type Carried, type Turn } from './handover.ts';
import { fits, readOnly, type Rule } from './places.ts';
import { free, HUNT, hunt, reads, runs, type Reading, type Tree } from './reads.ts';
import {
  LONG,
  MOST_ASKED,
  MOST_CHANGED,
  PLACES,
  Refused,
  clean,
  exact,
  hunks,
  printed,
  tidy,
  waits,
  type Action,
  MOST_JOBS,
  type Archived,
  type Ask,
  type Backend,
  type Command,
  type Field,
  type FileChange,
  type Job,
  type Line,
  type Models,
  type Output,
  type Offer,
  type Place,
  type Plan,
  type Spent,
  type Spot,
  type TalkText,
  type Store,
  type SupplyAction,
} from './store.ts';
import * as providers from './providers.ts';
import * as usage from './usage.ts';

interface Tokens {
  input: number;
  output: number;
  reasoning: number;
  cache: { read: number; write: number };
}
interface Ref {
  providerID: string;
  id: string;
  variant?: string;
}
interface Worker {
  id: string;
  mode: string;
  hidden: boolean;
  model?: Ref;
  permissions?: Rule[];
}
interface Info {
  id: string;
  parentID?: string;
  projectID: string;
  title?: string;
  tokens: Tokens;
  outcome?: 'succeeded' | 'failed' | 'interrupted';
  agent?: string;
  model?: Ref;
  metadata?: any;
  time: { created: number; updated: number; busy?: number; idle?: number; viewed?: number; archived?: number };
  location: { directory: string };
}
/** Something OpenCode wants to know before an agent goes on. */
interface Asking {
  id: string;
  action: string;
  resources: string[];
  message?: string;
  metadata?: { input?: unknown; files?: Partial<Diff>[] };
  source?: { messageID?: string; id?: string };
}
/** A command that is being given to a job. */
interface Giving {
  name: string;
  /** It takes its time, because it has things of its own to run first. */
  slow: boolean;
  /** You stopped it meanwhile. That can't be cut off from here, so what comes of it is stopped as soon as it starts. */
  drop: boolean;
  /** When all of that is over. */
  over: Promise<void>;
}
interface Session {
  id: string;
  parent: string;
  dir: string;
  project: string;
  title: string;
  tokens: Tokens;
  created: number;
  updated: number;
  idle: number;
  viewed: number;
  outcome: string;
  running: boolean;
  now: string;
  error: string;
  branch: string;
  asks: Map<string, Ask>;
  /** Questions that are being answered here. */
  judging: Set<string>;
  /** The commands in "asks" whose approval counts for the whole review, by question. */
  same: Map<string, string>;
  /** The ones you approved so, in the review and its helpers. Only kept for the review itself. */
  agreed: Set<string>;
  waiting: Map<string, string>;
  /** A command as it was typed, until OpenCode has a message for it. */
  typed: { text: string } | null;
  giving: Giving | null;
  /** Why a command did not work, when that only showed later. OpenCode keeps nothing of that. */
  broke: { text: string; t: number; seen: boolean } | null;
  /** The ones that were given, by message. OpenCode makes a longer text of them and only keeps that. Those without a message are "alone". */
  given: Map<string, { t: number; text: string; alone?: boolean }>;
  tools: Map<string, string>;
  /** What the shell was given in each step that has not ended yet. By message and step: some providers number their steps anew in every message. */
  commands: Map<string, { command: string; workdir?: string }>;
  /** It is in the archive of OpenCode. Kept here for a while, in case it comes back. */
  archived: boolean;
  /** When it had last changed at the previous check. */
  checked: number;
  edited: number;
  agent: string;
  model: Ref | null;
  place: Place | '';
  from: string;
}
interface Diff {
  file: string;
  patch: string;
  additions: number;
  deletions: number;
  status: string;
  more?: boolean;
}
/** Something an agent started in the background. It goes on after the job itself is over. */
interface Left {
  id: string;
  kind: string;
  sessionID: string;
  status: string;
  title?: string;
  command?: string;
}
interface Event {
  type: string;
  created: number;
  location?: { directory: string };
  data: Record<string, any>;
}

const TYPES = [
  'session.created',
  'session.renamed',
  'session.moved',
  'session.archived',
  'session.unarchived',
  'session.deleted',
  'session.viewed',
  'session.agent.selected',
  'session.model.selected',
  'session.usage.updated',
  'session.inbox.enqueued',
  'session.inbox.delivered',
  'session.inbox.cancelled',
  'session.execution.started',
  'session.execution.succeeded',
  'session.execution.failed',
  'session.execution.interrupted',
  'session.step.started',
  'session.step.ended',
  'session.text.ended',
  'session.tool.input.started',
  'session.tool.called',
  'session.tool.success',
  'session.tool.failed',
  'session.retry.scheduled',
  'session.compaction.started',
  'permission.asked',
  'permission.replied',
  'form.created',
  'form.replied',
  'form.cancelled',
  'experimental.job.updated',
  'vcs.branch.updated',
  'rpc.booth-hold.changed',
  'rpc.booth-usage.changed',
];
const NAMES = [
  'KITE',
  'MOTH',
  'RAVEN',
  'EMBER',
  'LYNX',
  'ONYX',
  'PIXEL',
  'ROOK',
  'SABLE',
  'TALON',
  'VESPER',
  'WRAITH',
  'CINDER',
  'DRIFT',
  'ECHO',
  'FLINT',
  'GHOST',
  'HALO',
  'INDIGO',
  'JINX',
  'KOI',
  'LUMEN',
  'MIRAGE',
  'NOVA',
];
const LOOKS = 6;
const hash = (s: string): number => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
};
const none = (): Tokens => ({ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } });
/** The place a job was started for goes along with it, so it is still known after a restart. */
const placeIn = (metadata: any): Place | '' => {
  const p = metadata?.booth?.place;
  return PLACES.includes(p) ? p : '';
};
/** What a person sent, as it is shown. */
const said = (m: { text?: string; files?: { name?: string; mime?: string; description?: string }[] }): string => {
  const files = m.files ?? [];
  const earlier = files.find((f) => f.name === EARLIER);
  const [pictures, others] = [true, false].map((is) =>
    files.filter((f) => !isEarlier(f.name) && String(f.mime).startsWith('image/') === is),
  ) as [typeof files, typeof files];
  const names = others.map((f) => before(f.name ?? 'a file'));
  const text = pictured(String(m.text ?? ''), pictures.length, names, !!earlier);
  return earlier?.description ? `${text}\n[${earlier.description}]` : text;
};
/** The same for a message of a job. A command shows the way you typed it, not the longer text OpenCode made of it. */
const asked = (s: Session, id: string, m: Parameters<typeof said>[0]): string => {
  const given = s.given.get(id);
  return said(given ? { ...m, text: given.text } : m);
};
/** Only what you sent along ends up here, never an address OpenCode would have to open. */
const attached = (files: Sent[] = []): { files?: object[] } => {
  let n = 0;
  const all = files.map((f) => ({
    uri: f.uri,
    name: isPicture(f) ? `picture-${++n}` : isEarlier(f.name) ? `your-${f.name}` : f.name,
  }));
  return all.length ? { files: all } : {};
};
const HOLD = 'booth-hold';

/** One line about a tool call, in plain words. */
function describe(tool: string, input: Record<string, any>, dir = ''): string {
  const file = (v: unknown): string => {
    const p = String(v ?? '');
    const r = dir && p.startsWith('/') ? relative(dir, p) : p;
    return r && !r.startsWith('..') ? r : p;
  };
  const path = input.filePath ?? input.file_path ?? input.path;
  switch (tool) {
    case 'shell':
    case 'bash':
      return `Running: ${String(input.command ?? '').split('\n')[0]}`;
    case 'edit':
    case 'write':
    case 'patch':
    case 'apply_patch':
      return path ? `Editing ${file(path)}` : 'Editing files';
    case 'read':
      return path ? `Reading ${file(path)}` : 'Reading a file';
    case 'grep':
    case 'glob':
    case 'list':
      return `Searching the code${input.pattern ? ` for ${input.pattern}` : ''}`;
    case 'webfetch': {
      try {
        return `Reading ${new URL(String(input.url)).host}`;
      } catch {
        return 'Reading a web page';
      }
    }
    case 'websearch':
      return `Searching the web${input.query ? ` for ${input.query}` : ''}`;
    case 'subagent':
    case 'task':
      return `Asking a helper: ${input.description ?? input.agent ?? 'side job'}`;
    case 'question':
      return 'Asking you a question';
    default:
      return `Using ${tool.replaceAll('_', ' ')}`;
  }
}
const VERB: Record<string, string> = {
  shell: 'Wants to run a command',
  edit: 'Wants to change files',
  read: 'Wants to read a file',
  webfetch: 'Wants to open a web page',
  websearch: 'Wants to search the web',
  external_directory: 'Wants to use a folder outside the project',
  subagent: 'Wants to start a helper',
};

const SILENT = 'It failed without saying why.';
const GONE = 'OpenCode no longer has that job.';
/** How many archived jobs are listed at a time. */
const PAGE = 50;
const CUT = 'OpenCode restarted while this was running';
/** How servers say that a model can't see pictures, each in its own words. Not that one picture is too large or broken. */
const BLIND =
  /without image input|cannot (?:read|see|process) images\b|(?:image inputs?|images|vision) (?:is|are) not (?:supported|enabled)|not support (?:images|vision|image inputs?)\b|support image input|required for image input|not a (?:multimodal|vision) model|at most 0 image|unknown variant \W?image_url|image_url is only supported/i;
/**
 * OpenCode asks Claude Code to go on after a message that it keeps under another number, and does so again at each try. See
 * https://github.com/anomalyco/opencode/issues/77217
 */
const LOST = /No message found with message\.uuid/;
const FAILED = 'It stopped with an error';

/** How often Claude Code is asked how much is used, while a page is open. */
const ASK_EVERY = 300_000;

export class OpenCode implements Backend {
  #config: Config;
  #store: Store;
  #sessions = new Map<string, Session>();
  #projects = new Map<string, string>();
  #names = new Map<string, string>();
  /** What runs in the background, by its own ID. */
  #left = new Map<string, Left>();
  /** The plugin makes sure that what was "always" allowed in OpenCode does not count for plans and reviews. */
  #guards = false;
  #held = new Set<string>();
  #gated = new Set<string>();
  #said = '';
  #supplying = false;
  #abort = new AbortController();
  #loaded = new Map<string, Promise<void>>();
  /** Folders whose commands OpenCode has all read by now. */
  #listed = new Set<string>();
  #backlog: Event[] | null = null;
  #poll: NodeJS.Timeout | null = null;
  #auth: string;
  #line = new AbortController();
  #diff: { id: string; at: number; files: Diff[] } | null = null;
  #limits = 0;
  #polled = 0;
  #asking: Promise<string> | null = null;
  #whynot = '';
  #checking = false;
  #missed = 0;
  /** What ended after this stays until you have seen it. Otherwise everything from before this app was here would turn up. */
  #since: number;
  /** Something happened since the jobs were last worked out. */
  #stale = false;
  /** Cut-off jobs that you have seen, and when. OpenCode cannot keep that, because to it they never ended. */
  #noted = new Map<string, number>();
  #file = '';

  constructor(config: Config, store: Store) {
    this.#config = config;
    this.#store = store;
    this.#auth = 'Basic ' + Buffer.from(`${config.opencode.user}:${config.opencode.password}`).toString('base64');
    this.#since = Date.now() - config.keepHours * 3_600_000;
    if (!config.data) return;
    const file = (this.#file = join(config.data, 'since.json'));
    try {
      const { since, seen } = JSON.parse(readFileSync(file, 'utf8')) as { since: unknown; seen?: [string, number][] };
      if (Array.isArray(seen)) this.#noted = new Map(seen);
      if (typeof since === 'number') this.#since = since;
    } catch {
      try {
        keep(file, { since: this.#since });
      } catch (e) {
        console.error('Since when jobs are listed is not saved:', (e as Error).message);
      }
    }
  }
  start(): void {
    this.#store.before = () => {
      if (this.#stale) this.#publish();
    };
    this.#store.state.links.opencode = 'down';
    if (this.#config.opencode.page) this.#store.state.pages.opencode = `${this.#config.opencode.page}/?session=`;
    void this.#listen();
    this.#poll = setInterval(() => void this.#verify(), this.#config.checkSeconds * 1000);
  }
  stop(): void {
    this.#abort.abort();
    if (this.#poll) clearInterval(this.#poll);
  }

  /** A text goes along as it is, for writing a file. Anything else goes as JSON. */
  async #api<T = any>(method: string, path: string, body?: unknown, timeout = 15_000): Promise<T> {
    const raw = typeof body === 'string';
    const response = await fetch(this.#config.opencode.url + path, {
      method,
      headers: {
        authorization: this.#auth,
        ...(body === undefined ? {} : { 'content-type': raw ? 'application/octet-stream' : 'application/json' }),
      },
      ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
      redirect: 'error',
      signal: AbortSignal.any([this.#abort.signal, AbortSignal.timeout(timeout)]),
    });
    return answer<T>(response, 'OpenCode', `${method} ${path.split('?')[0]}`);
  }
  /** Logs a change in the connection once, not on every try. */
  #say(text: string): void {
    if (text !== this.#said) {
      this.#said = text;
      console.log(text);
    }
  }
  #at(dir: string): string {
    return 'location[directory]=' + encodeURIComponent(dir);
  }
  /** Calls the hold plugin. OpenCode loads plugins in the background when a folder is first used, so "unavailable" (400) can mean "not yet". */
  async #rpc(
    method: string,
    sessionIDs: string[] | null,
    dir: string,
    tries = 8,
  ): Promise<{ output: { held: string[]; waiting: string[]; guards?: boolean } }> {
    for (;;) {
      try {
        return await this.#api('POST', `/api/rpc/${HOLD}/${method}?${this.#at(dir)}`, {
          input: sessionIDs ? { sessionIDs } : {},
        });
      } catch (e) {
        if ((e as { status?: number }).status !== 400 || --tries <= 0) throw e;
        await new Promise((r) => setTimeout(r, 300));
      }
    }
  }

  // ------------------------------------------------------------ connection
  async #listen(): Promise<void> {
    for (let wait = 1000; !this.#abort.signal.aborted; wait = Math.min(wait * 2, 30_000)) {
      this.#line = new AbortController();
      try {
        const query = TYPES.map((t) => 'types=' + t).join('&');
        const response = await fetch(`${this.#config.opencode.url}/api/event?${query}`, {
          headers: { authorization: this.#auth },
          redirect: 'error',
          signal: AbortSignal.any([this.#abort.signal, this.#line.signal]),
        });
        if (response.status === 401)
          throw new Error('it refused the password. OPENCODE_PASSWORD must be the same here and in OpenCode.');
        if (!response.ok) throw new Error(`OpenCode answered ${response.status} to the event stream`);
        this.#backlog = [];
        const synced = this.#sync().then(() => {
          wait = 1000;
        });
        synced.catch((e: Error) => {
          console.error('Could not read the OpenCode sessions:', e.message);
          this.#line.abort();
        });
        for await (const { data } of sse(response)) {
          const event = JSON.parse(data) as Event;
          if (this.#backlog) this.#backlog.push(event);
          else this.#apply(event);
        }
        throw new Error('the event stream ended');
      } catch (e) {
        if (this.#abort.signal.aborted) return;
        this.#say(`OpenCode is not connected: ${(e as Error).message}`);
        this.#store.state.links.opencode = 'down';
        this.#store.changed();
        await new Promise((r) => setTimeout(r, wait));
      }
    }
  }

  /** Reads everything once. Events that arrive meanwhile wait, then are applied in order. */
  async #sync(): Promise<void> {
    const [page, main, active, projects, left] = await Promise.all([
      this.#api<{ data: Info[] }>('GET', '/api/session?limit=200&archived=false'),
      this.#api<{ data: Info[] }>('GET', '/api/session?limit=200&archived=false&parentID=null'), // so that helpers don't push out jobs
      this.#api<{ data: Record<string, unknown> }>('GET', '/api/session/active'),
      this.#api<{ id: string; canonical: string }[]>('GET', '/api/project'),
      this.#api<{ data: Left[] }>('GET', '/api/experimental/job?status=running').catch(() => ({ data: [] })),
    ]);
    this.#left.clear();
    for (const l of left.data) this.#leave(l);
    for (const p of projects) this.#projects.set(p.id, basename(p.canonical));
    const known = this.#sessions;
    this.#sessions = new Map();
    this.#loaded.clear();
    this.#listed.clear();
    const add = (i: Info): Session => {
      const s = this.#add(i);
      const old = known.get(i.id);
      if (!old) return s;
      const { branch, now, edited, typed, giving, broke, given, agreed, tools, commands } = old;
      const updated = Math.max(s.updated, old.updated); // OpenCode doesn't count that you have seen it
      return Object.assign(s, { branch, now, edited, typed, giving, broke, given, agreed, tools, commands, updated });
    };
    for (const i of new Map([...main.data, ...page.data].map((x) => [x.id, x])).values()) {
      const s = add(i);
      s.running = i.id in active.data;
      const was = known.get(i.id);
      if (s.running) s.broke = null;
      // It started and never ended, so OpenCode was closed meanwhile. It doesn't say so itself.
      else if (!s.broke && (i.time.busy ?? 0) > s.idle && (was?.running || this.#late(s) || s.updated > this.#since))
        s.broke = { text: CUT, t: s.updated, seen: (this.#noted.get(s.id) ?? 0) >= (i.time.busy ?? 0) };
      if (i.outcome === 'failed') s.error = was?.error || FAILED;
    }
    await Promise.all(
      Object.keys(active.data).map(async (id) => {
        const s = this.#sessions.get(id) ?? add((await this.#api<{ data: Info }>('GET', `/api/session/${id}`)).data);
        s.running = true;
        const list = (what: string): Promise<any[]> =>
          this.#api<{ data: any[] }>('GET', `/api/session/${id}/${what}`).then((r) => r.data);
        const [asks, forms, inbox] = await Promise.all([list('permission'), list('form'), list('inbox')]);
        for (const i of inbox) if (i.type === 'user') s.waiting.set(i.id, asked(s, i.id, i.payload));
        if (asks.length)
          for (const m of await list('message?type=assistant&limit=3&order=desc'))
            for (const c of m.content ?? [])
              if (c.type === 'tool') this.#command(s, `${m.id}/${c.id}`, c.name, c.state?.input);
        await Promise.all(asks.map((a) => this.#judge(s, a)));
        for (const f of forms) this.#form(s, f);
      }),
    );
    for (const id of known.keys()) if (!this.#sessions.has(id)) this.#forget(id);
    await this.#checkHold();
    await this.repos();
    void this.#plans();
    void this.#recall();
    this.#store.state.links.opencode = 'up';
    this.#say('OpenCode is connected.');
    const late = this.#backlog ?? [];
    this.#backlog = null;
    for (const e of late) this.#apply(e);
    for (const s of this.#sessions.values()) if (s.running && !s.parent) void this.#branch(s);
    this.#publish();
  }
  async #checkHold(tries?: number): Promise<void> {
    try {
      const { output } = await this.#rpc('list', null, this.#config.workspace, tries);
      this.#held = new Set(output.held);
      this.#gated = new Set(output.waiting);
      this.#store.state.canPause = true;
      this.#guards = output.guards === true;
    } catch {
      this.#store.state.canPause = false;
      this.#guards = false;
      this.#held.clear();
      this.#gated.clear();
    }
  }
  /** Reads what is known about subscriptions: from the plugin, from OpenCode for its own plan, and now and then from Claude Code. */
  async #plans(): Promise<void> {
    const at = this.#at(this.#config.workspace);
    try {
      const { output } = await this.#api<{ output: { seen: any[] } }>('POST', `/api/rpc/booth-usage/get?${at}`, {
        input: {},
      });
      this.#store.state.canMeter = true;
      for (const s of output.seen) this.#plan(usage.seen(s.provider, s.headers, s.at));
    } catch {
      this.#store.state.canMeter = false;
    }
    if (!this.#store.state.plans.some((p) => p.id === 'claude')) await this.#claude(at);
    this.watched();
    if (Date.now() - this.#limits < 300_000) return;
    this.#limits = Date.now();
    try {
      const { data } = await this.#api<{ data: any }>('GET', `/api/experimental/usage/limits?${at}`, undefined, 20_000);
      const plan = usage.opencode(data, Date.now());
      if (plan) this.#plan(plan);
      else this.#store.state.plans = this.#store.state.plans.filter((p) => p.id !== 'opencode');
    } catch {
      /* not signed in there, or an older OpenCode */
    }
  }
  /** While someone has the page open, the numbers are kept fresh. Opening it counts right away, without waiting for the next check. */
  watched(): void {
    const { state, pages } = this.#store;
    if (pages && state.links.opencode === 'up' && Date.now() - this.#polled > ASK_EVERY) void this.#ask();
  }
  /** Asks Claude Code for the numbers of now. Answers with why that did not work, if so. */
  #ask(): Promise<string> {
    const { state } = this.#store;
    if (state.claude !== 'ready' && !state.plans.some((p) => p.id === 'claude')) return Promise.resolve('');
    return (this.#asking ??= (async () => {
      this.#polled = Date.now();
      try {
        const { code, out } = await this.shell(usage.ASK_CLAUDE, [usage.QUESTION], 20);
        const got = usage.answered(code, out, Date.now());
        if (typeof got === 'string') return (this.#whynot = got);
        this.#plan(got);
        return (this.#whynot = '');
      } catch {
        return (this.#whynot = 'OpenCode did not answer.');
      } finally {
        this.#asking = null;
      }
    })());
  }
  /** For someone who opens Usage: at most once a minute, because Anthropic limits how often it can be asked. */
  async plans(): Promise<string> {
    if (this.#store.state.links.opencode !== 'up') return '';
    if (!this.#asking && Date.now() - this.#polled < 60_000) return this.#whynot;
    return this.#ask();
  }
  /** Looks how Claude is connected. Only Claude Agent says how much of a plan is used; an API key has no plan. */
  async #claude(at: string): Promise<void> {
    const ways = (id: string): Promise<any[] | null> =>
      this.#api<{ data: any }>('GET', `/api/integration/${id}?${at}`)
        .then((r) => r.data.connections ?? [])
        .catch(() => null);
    const [agent, key] = await Promise.all([ways('claude-agent'), ways('anthropic')]);
    this.#store.state.claude = !agent
      ? ''
      : agent.some((c) => c.status?.status !== 'needs_auth')
        ? 'ready'
        : agent.length
          ? 'signin'
          : key?.length
            ? 'key'
            : 'none';
    this.#store.changed();
  }
  /** What Claude last said about its plan, from the replies OpenCode kept, so the bar is there after a restart too. */
  async #recall(): Promise<void> {
    const recent = [...this.#sessions.values()]
      .filter((s) => !s.model || s.model.providerID === 'claude-agent')
      .sort((a, b) => b.updated - a.updated)
      .slice(0, 8);
    try {
      for (const s of recent) {
        const { data } = await this.#api<{ data: any[] }>(
          'GET',
          `/api/session/${s.id}/message?type=assistant&limit=20&order=desc`,
        );
        for (const m of data) {
          const plan = usage.claude(m.native, m.time.completed ?? m.time.created);
          if (plan) {
            this.#plan(plan, true);
            return;
          }
        }
      }
    } catch {
      /* the next reply brings it */
    }
  }
  /** "Part" is for a reply of Claude, which only tells about two windows. What is known about others counts until they start over. */
  #plan(p: Plan | null, part = false): void {
    if (!p) return;
    const { state } = this.#store;
    const old = state.plans.find((x) => x.id === p.id);
    if (old && old.at >= p.at) return;
    const now = old && part ? usage.merge(old, p) : p;
    state.plans = [...state.plans.filter((x) => x.id !== p.id), now].sort((a, b) => a.name.localeCompare(b.name));
    this.#store.changed();
  }
  /** Tokens and cost per model, as OpenCode counted them itself. */
  async spent(days: number): Promise<Spent[]> {
    this.#up();
    const [{ data }, names] = await Promise.all([
      this.#api<{ data: any }>(
        'GET',
        `/api/experimental/session/stats?from=${Date.now() - days * 86_400_000}&tools=none`,
        undefined,
        30_000,
      ),
      this.#api<{ data: { id: string; name: string }[] }>(
        'GET',
        `/api/provider?${this.#at(this.#config.workspace)}`,
      ).then(
        (r) => new Map(r.data.map((p) => [p.id, p.name])),
        () => new Map<string, string>(),
      ),
    ]);
    return (data.models ?? [])
      .map((m: any) => ({
        provider: clean(names.get(m.model.providerID) ?? m.model.providerID, 80),
        model: clean(
          m.model.id + (m.model.variant && m.model.variant !== 'default' ? ` (${m.model.variant})` : ''),
          120,
        ),
        steps: m.steps,
        tokens: m.tokens.input + m.tokens.output + m.tokens.reasoning + m.tokens.cache.write,
        cached: m.tokens.cache.read,
        cost: m.cost,
      }))
      .slice(0, 60);
  }
  /** Who can work in a folder. OpenCode reads its settings in the background when a folder is first used, so an empty list can mean "not yet". */
  async #workers(dir: string): Promise<Worker[]> {
    for (let i = 0; ; i++) {
      const { data } = await this.#api<{ data: Worker[] }>('GET', `/api/agent?${this.#at(dir)}`);
      if (data.length || i > 9) return data;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  async models(): Promise<Models> {
    this.#up();
    const at = this.#at(this.#config.workspace);
    const workers = await this.#workers(this.#config.workspace);
    const [{ data }, usual, makers] = await Promise.all([
      this.#api<{ data: any[] }>('GET', `/api/model?${at}`),
      this.#api<{ data: any }>('GET', `/api/model/default?${at}`),
      this.#api<{ data: { id: string; name: string }[] }>('GET', `/api/provider?${at}`).then(
        (r) => new Map(r.data.map((p) => [p.id, p.name])),
        () => new Map<string, string>(),
      ),
    ]);
    const models = data
      .filter((m) => m.enabled && m.status !== 'deprecated' && (m.type ?? 'chat') === 'chat' && m.capabilities?.tools)
      .slice(0, 500)
      .map((m) => {
        const c = m.cost?.[0];
        return {
          provider: String(m.providerID),
          maker: clean(makers.get(m.providerID) ?? m.providerID, 80),
          id: String(m.id),
          name: clean(m.name || m.id, 120),
          variants: (m.variants ?? []).map((v: any) => String(v.id)).slice(0, 20),
          price: c && (c.input || c.output) ? ([c.input, c.output] as [number, number]) : null,
        };
      });
    const nameOf = (ref?: Ref): string =>
      ref
        ? (models.find((m) => m.provider === ref.providerID && m.id === ref.id)?.name ?? clean(ref.id, 120))
        : clean(usual.data?.name ?? '', 120);
    const own = nameOf(workers.find((w) => w.id === 'build')?.model);
    return { models, usual: { street: nameOf(workers.find((w) => w.id === 'plan')?.model), room: own, alley: own } };
  }
  #reach(): Parameters<typeof providers.supply>[0] {
    this.#up();
    return {
      api: (method, path, body) => this.#api(method, path, body),
      shell: (script, args, seconds) => this.shell(script, args, seconds),
      at: this.#at(this.#config.workspace),
    };
  }
  async offers(): Promise<Offer[]> {
    return providers.offers(this.#reach());
  }
  async supply(a: SupplyAction): Promise<string> {
    return this.#settle((reach) => providers.supply(reach, a));
  }
  /** Changes the settings of OpenCode, one at a time. */
  async #settle<T>(how: (reach: Parameters<typeof providers.supply>[0]) => Promise<T>): Promise<T> {
    const reach = this.#reach();
    if (this.#supplying) throw new Refused("OpenCode's models are being changed already. Wait a moment.");
    this.#supplying = true;
    return how(reach).finally(() => {
      this.#supplying = false;
    });
  }
  /** Runs a script in the workspace folder, without a model. The arguments go along separately, so nothing in them is read as a command. */
  async shell(
    script: string,
    args: string[],
    seconds: number,
    most = MOST_OUT,
  ): Promise<{ code: number; out: string }> {
    const at = this.#at(this.#config.workspace);
    let data = await this.#launch(script, args, seconds);
    const path = `/api/shell/${data.id}`;
    try {
      for (let wait = 40; data.status === 'running'; wait = Math.min(1000, wait * 1.3)) {
        await new Promise((r) => setTimeout(r, wait));
        data = (await this.#api<{ data: any }>('GET', `${path}?${at}`)).data;
      }
      const { output } = (
        await this.#api<{ data: { output: string } }>('GET', `${path}/output?limit=${most}&${at}`, undefined, 30_000)
      ).data;
      return { code: data.status === 'exited' ? (data.exit ?? 0) : -1, out: output };
    } finally {
      void this.#api('DELETE', `${path}?${at}`).catch(() => {});
    }
  }
  async #launch(script: string, args: string[], seconds: number, metadata = {}): Promise<any> {
    const quote = (s: string): string => {
      if (s.includes('\0')) throw new Refused('That is not allowed here.');
      return `'${s.replaceAll("'", "'\\''")}'`;
    };
    const { data } = await this.#api<{ data: any }>('POST', `/api/shell?${this.#at(this.#config.workspace)}`, {
      command: `exec sh -c ${quote(script)} booth ${args.map(quote).join(' ')}`,
      cwd: this.#config.workspace,
      timeout: seconds * 1000,
      metadata,
    });
    return data;
  }
  /** Commands that go on by themselves, such as the dev server of a project. */
  readonly tasks: Tasks = {
    run: (script, args, seconds, most) => this.shell(script, args, seconds, most),
    start: async (script, args, seconds, mark) => (await this.#launch(script, args, seconds, mark)).id,
    list: async () => {
      const { data } = await this.#api<{ data: any[] }>('GET', `/api/shell?${this.#at(this.#config.workspace)}`);
      return data.map((d): Task => ({ id: d.id, running: d.status === 'running', mark: d.metadata ?? {} }));
    },
    look: async (id) => {
      const at = this.#at(this.#config.workspace);
      try {
        const { data } = await this.#api<{ data: any }>('GET', `/api/shell/${id}?${at}`);
        const read = async (cursor: number): Promise<{ output: string; size: number }> =>
          (await this.#api<{ data: any }>('GET', `/api/shell/${id}/output?cursor=${cursor}&limit=8000&${at}`)).data;
        const start = await read(0);
        const out = start.size > 8000 ? await read(start.size - 8000) : start;
        return { running: data.status === 'running', out: out.output };
      } catch (e) {
        if ((e as { status?: number }).status === 404) return null;
        throw e;
      }
    },
    end: async (id) => {
      await this.#api('DELETE', `/api/shell/${id}?${this.#at(this.#config.workspace)}`);
    },
  };
  /** The folder of a job, to find what it names. */
  folder(id: string): string {
    const s = this.#sessions.get(id);
    if (!s) throw new Refused('That job is no longer there.');
    return s.dir;
  }
  /** Looks which projects there are now. */
  async repos(): Promise<void> {
    try {
      const { data } = await this.#api<{ data: { path: string; type: string }[] }>(
        'GET',
        `/api/fs/list?${this.#at(this.#config.workspace)}`,
      );
      this.#store.state.repos = data
        .filter((e) => e.type === 'directory')
        .map((e) => e.path.replace(/\/+$/, ''))
        .filter((n) => /^[\w][\w.-]*$/.test(n))
        .sort()
        .slice(0, 100);
    } catch {
      this.#store.state.repos = [];
    }
  }
  /** Catches a missed event: compares who we think is busy with who really is. */
  async #verify(): Promise<void> {
    if (this.#store.state.links.opencode !== 'up' || this.#backlog || this.#checking) return;
    this.#checking = true;
    try {
      const { data } = await this.#api<{ data: Record<string, unknown> }>('GET', '/api/session/active');
      const wrong =
        [...this.#sessions.values()].some((s) => s.running !== s.id in data) ||
        Object.keys(data).some((id) => !this.#sessions.has(id)) ||
        (await this.#unheard());
      this.#missed = wrong ? this.#missed + 1 : 0;
      if (this.#missed > 1) {
        this.#missed = 0;
        throw new Error('events no longer arrive');
      }
      if (wrong) {
        this.#backlog = [];
        await this.#sync().finally(() => {
          this.#backlog = null;
        });
      } else {
        await this.#checkHold(3);
        await this.repos();
        void this.#plans();
        this.#tidy();
        this.#publish();
      }
    } catch (e) {
      console.error('OpenCode check failed:', (e as Error).message);
      this.#line.abort(); /* the event stream may be dead without having said so */
    } finally {
      this.#checking = false;
    }
  }

  /** Whether someone waits for an answer that we do not know of, or no longer waits. Only asked for jobs that have been quiet since the last check. */
  async #unheard(): Promise<boolean> {
    const quiet = [...this.#sessions.values()].filter((s) => {
      const same = s.checked === s.updated;
      s.checked = s.updated;
      return s.running && same;
    });
    const wrong = await Promise.all(
      quiet.map(async (s) => {
        const [asks, forms] = await Promise.all(
          ['permission', 'form'].map((what) =>
            this.#api<{ data: { id: string }[] }>('GET', `/api/session/${s.id}/${what}`),
          ),
        );
        const now = [...asks!.data, ...forms!.data];
        return now.length !== s.asks.size || now.some((x) => !s.asks.has(x.id));
      }),
    );
    return wrong.includes(true);
  }

  // ------------------------------------------------------------ events
  #add(i: Info): Session {
    const s = this.#made(i);
    this.#sessions.set(i.id, s);
    return s;
  }
  #made(i: Info): Session {
    return {
      id: i.id,
      parent: i.parentID ?? '',
      dir: i.location.directory,
      project: i.projectID,
      title: i.title ?? '',
      tokens: i.tokens ?? none(),
      created: i.time.created,
      updated: i.time.updated,
      idle: i.time.idle ?? 0,
      viewed: i.time.viewed ?? 0,
      outcome: i.outcome ?? '',
      running: false,
      now: '',
      error: '',
      branch: '',
      asks: new Map(),
      judging: new Set(),
      same: new Map(),
      agreed: new Set(),
      waiting: new Map(),
      typed: null,
      giving: null,
      broke: null,
      given: new Map(),
      tools: new Map(),
      commands: new Map(),
      archived: false,
      checked: 0,
      edited: 0,
      agent: i.agent ?? '',
      model: i.model ?? null,
      place: placeIn(i.metadata),
      from: typeof i.metadata?.booth?.from === 'string' ? i.metadata.booth.from.slice(0, 80) : '',
    };
  }
  /** Only what the shell itself was given counts. With another tool, an agent could write anything here while something else runs. */
  #command(s: Session, id: string, tool: string | undefined, input: any): void {
    const { command, workdir = '' } = input ?? {};
    if ((tool === 'shell' || tool === 'bash') && typeof command === 'string' && typeof workdir === 'string')
      s.commands.set(id, input);
  }
  /** What the shell was given, when that is all there is to a request to run something. */
  #input(s: Session, a: Asking): { command: string; workdir?: string; background?: unknown } | null {
    const input = s.commands.get(`${a.source?.messageID}/${a.source?.id}`);
    const usual = ['command', 'workdir', 'timeout', 'background', 'description'];
    return a.action === 'shell' &&
      input &&
      Object.keys(input).every((k) => usual.includes(k)) &&
      a.resources.every((r) => input.command.includes(r))
      ? input
      : null;
  }
  /**
   * What a command reads, when that is all it can do and the job asks only because Fixer's Booth told it to. Then nobody has
   * to be asked, unless the settings of OpenCode say so.
   */
  #reading(s: Session, a: Asking): Reading | null {
    const input = this.#input(s, a);
    const place = this.#root(s.id)?.place;
    return input && (place === 'street' || place === 'alley') ? reads(input.command, s.dir, input.workdir) : null;
  }
  /** What has to be the same for an approval to count again in the same review. Every command starts in a new shell, so this is all of it. */
  #same(s: Session, a: Asking): string {
    const input = this.#input(s, a);
    return input && this.#root(s.id)?.place === 'alley'
      ? JSON.stringify([s.dir, input.workdir ?? '', input.command, input.background ?? false])
      : '';
  }
  /** Whether there are files such as .env in the folders a command shows everything from. Also when that is not certain. */
  async #secrets(dir: string, { trees }: Reading): Promise<boolean> {
    const look = async (t: Tree): Promise<boolean> => {
      const { code, out } = await this.shell(HUNT, [dir, t.bare ? 'git' : '', ...hunt(t)], 10, 1000);
      return code !== 0 || out.trim() !== '';
    };
    return (await Promise.all(trees.map(look))).includes(true);
  }
  /** Shows you what a job asks. A command that can only read, or that you approved before in this review, is approved instead. */
  async #judge(s: Session, a: Asking): Promise<void> {
    const reading = this.#reading(s, a);
    let same = this.#same(s, a);
    if (!reading && !same) return this.#permission(s, a);
    s.judging.add(a.id);
    const over = (): boolean => !s.judging.has(a.id); // it was stopped, or answered elsewhere
    try {
      const rules = (await this.#workers(s.dir)).find((w) => w.id === s.agent)?.permissions ?? [];
      if (!runs(rules, a.resources)) same = '';
      const fine =
        (same !== '' && this.#root(s.id)?.agreed.has(same)) ||
        (reading &&
          free(rules, reading, a.resources) &&
          !(reading.trees.length && (await this.#secrets(s.dir, reading))));
      if (fine && !over()) {
        await this.#api('POST', `/api/session/${s.id}/permission/${a.id}/reply`, { decision: 'once' });
        s.judging.delete(a.id);
      }
    } catch {
      same = '';
    }
    if (over() || this.#sessions.get(s.id) !== s) return;
    s.judging.delete(a.id);
    this.#permission(s, a, same);
  }
  #permission(s: Session, a: Asking, same = ''): void {
    // OpenCode asks about each command in a line on its own. What will run is the whole line, so that is what you see.
    const input = s.commands.get(`${a.source?.messageID}/${a.source?.id}`);
    const line = input && [input.command, ...(input.workdir ? [`In the folder ${input.workdir}`] : [])];
    const shell = a.action === 'shell';
    const known = Object.hasOwn(VERB, a.action);
    const more = a.metadata?.input ?? (known ? null : a.metadata);
    const files = Array.isArray(a.metadata?.files) ? a.metadata.files : [];
    const parts =
      shell && line
        ? [...line]
        : [
            ...a.resources
              .filter((r) => (r !== '*' || !more) && !files.some((f) => f.file === r))
              .map((r) => (files.length ? `${r} is moved away. A file that already has the new name is replaced.` : r)),
            ...(line ?? []),
          ];
    if (more && typeof more === 'object' && Object.keys(more).length) parts.push(JSON.stringify(more, null, 2));
    if (a.message) parts.push(a.message);
    let room = MOST_ASKED;
    let whole = true;
    const fit = (text: unknown): string => {
      const e = exact(text, room);
      whole &&= e.whole;
      room -= e.text.length;
      return e.text;
    };
    const detail = parts.map(fit).filter(Boolean);
    room += MOST_CHANGED;
    const changes = files.map((f) => {
      const patch = String(f.patch ?? '');
      const at = patch.search(/^@@ /m);
      if (f.more || (at < 0 && (f.additions || f.deletions))) whole = false;
      return {
        file:
          fit(f.file) +
          (f.status === 'deleted' ? ' (deleted)' : f.status === 'added' ? ' (new, or replaced as a whole)' : ''),
        patch: at < 0 ? '' : fit(patch.slice(at).trimEnd()),
      };
    });
    if (a.action === 'edit' && !files.length) detail.push('OpenCode does not say what would change.');
    const locked = !whole
      ? 'This is too long to show here in full. Read it in OpenCode, and approve it there.'
      : shell && !line
        ? 'This is only a part of what will run, and OpenCode does not say the rest here. Read it in OpenCode, and approve it there.'
        : '';
    s.asks.set(a.id, {
      id: a.id,
      kind: 'permission',
      title: known ? VERB[a.action]! : `Wants to use ${clean(a.action, 60).replaceAll('_', ' ')}`,
      detail,
      changes,
      fields: [],
      locked,
      again: same !== '',
      until: 0,
    });
    if (same) s.same.set(a.id, same);
  }
  #form(s: Session, f: { id: string; title: string; fields: any[] }): void {
    const fields: Field[] = [];
    let plain = (f.fields?.length ?? 0) <= 30;
    const fits = (v: unknown): boolean => String(v).length <= 500; // what goes back has to be exactly this, so it cannot be shortened
    if (plain)
      for (const x of f.fields ?? []) {
        if (x.hidden) continue;
        const kind =
          x.type === 'string'
            ? x.options?.length
              ? 'one'
              : 'text'
            : x.type === 'multiselect'
              ? 'many'
              : x.type === 'boolean'
                ? 'yesno'
                : x.type === 'number' || x.type === 'integer'
                  ? 'number'
                  : null;
        if (
          !kind ||
          x.when?.length ||
          !fits(x.key) ||
          (x.options?.length ?? 0) > 30 ||
          !(x.options ?? []).every((o: any) => fits(o.value))
        ) {
          plain = false;
          break;
        }
        fields.push({
          key: String(x.key),
          label: clean(x.title ?? x.key, 300),
          hint: clean(x.description, 600),
          type: kind,
          required: !!x.required,
          free: kind === 'one' ? !!x.custom : false,
          options: (x.options ?? []).map((o: any) => ({
            value: String(o.value),
            label: clean(o.label ?? o.value, 200),
            hint: clean(o.description, 300),
          })),
        });
      }
    s.asks.set(f.id, {
      id: f.id,
      kind: plain ? 'question' : 'elsewhere',
      title:
        (plain && fields.length === 1 && (fields[0]!.hint || fields[0]!.label)) ||
        (fields.length > 1
          ? `Has ${fields.length} questions for you`
          : clean(f.title, 300) || 'Has a question for you'),
      detail: plain ? [] : ['This question can only be answered in OpenCode.'],
      changes: [],
      fields: plain ? fields : [],
      locked: '',
      until: 0,
    });
  }

  #apply({ type, data, created, location }: Event): void {
    if (type === 'server.connected') return;
    if (type === 'session.created') {
      if (!this.#sessions.has(data.sessionID))
        this.#add({
          id: data.sessionID,
          parentID: data.parentID,
          projectID: data.projectID,
          title: data.title,
          tokens: none(),
          time: { created, updated: created },
          location: data.location,
          agent: data.agent,
          model: data.model,
          metadata: data.metadata,
        });
      const root = this.#root(data.sessionID);
      if (data.parentID && root && this.#held.has(root.id))
        void this.#hold([data.sessionID], data.location.directory).catch(() => {}); // started just as the job was paused
      if (data.parentID && root)
        this.#store.line(root.id, 'note', `Helper started: ${data.title ?? 'side job'}`, created);
      if (!this.#projects.has(data.projectID)) void this.#project();
      this.#publish();
      return;
    }
    if (type === 'vcs.branch.updated') {
      for (const s of this.#sessions.values()) if (s.dir === location?.directory && s.running) void this.#branch(s);
      return;
    }
    if (type === 'experimental.job.updated') {
      this.#leave(data.info);
      this.#stale = true;
      this.#store.changed();
      return;
    }
    if (type === 'rpc.booth-usage.changed') {
      this.#plan(usage.seen(data.provider, data.headers, data.at));
      return;
    }
    if (type === `rpc.${HOLD}.changed`) {
      if (data.state === 'held') this.#gated.add(data.sessionID);
      else {
        this.#gated.delete(data.sessionID);
        this.#held.delete(data.sessionID);
      }
      this.#publish();
      return;
    }
    const id: string = data.sessionID ?? data.form?.sessionID;
    const s = this.#sessions.get(id);
    if (!s) {
      if (id && (type === 'session.execution.started' || type === 'session.unarchived')) void this.#adopt(id);
      return;
    }
    const root = this.#root(id) ?? s;
    const own = root === s;
    const say = (kind: Line['kind'], text: string, ref?: string): void => {
      if (own) this.#store.line(id, kind, text, created, ref);
    };
    s.updated = Math.max(s.updated, created);
    switch (type) {
      case 'session.renamed':
        s.title = data.title;
        break;
      case 'session.moved':
        s.dir = data.location.directory;
        s.project = data.projectID;
        void this.#branch(s);
        break;
      case 'session.archived':
        s.archived = true;
        break;
      case 'session.deleted':
        this.#forget(id);
        break;
      case 'session.unarchived':
        s.archived = false;
        break;
      case 'session.viewed':
        s.viewed = data.idle;
        break;
      case 'session.usage.updated':
        s.tokens = data.tokens;
        break;
      case 'session.inbox.enqueued':
        if (data.item.type !== 'user') break;
        if (s.typed) s.given.set(data.inboxID, { t: Date.now(), text: s.typed.text });
        s.typed = null;
        s.waiting.set(data.inboxID, asked(s, data.inboxID, data.item.payload));
        break;
      case 'session.inbox.delivered': {
        const text = s.waiting.get(data.inboxID);
        s.waiting.delete(data.inboxID);
        if (text) say('you', text);
        break;
      }
      case 'session.inbox.cancelled':
        s.waiting.delete(data.inboxID);
        break;
      case 'session.execution.started':
        s.running = true;
        s.error = '';
        s.outcome = '';
        s.broke = null;
        s.now = 'Thinking';
        root.archived = false; // it goes on
        if (own) void this.#branch(s);
        break;
      case 'session.agent.selected':
        s.agent = data.agent;
        break;
      case 'session.model.selected':
        s.model = data.model;
        break;
      case 'session.step.started':
        s.now = 'Thinking';
        s.agent = data.agent;
        s.model = data.model;
        break;
      case 'session.step.ended':
        if (data.files?.length) root.edited = created;
        this.#plan(usage.claude(data.native, created), true);
        break;
      case 'session.tool.input.started':
        s.tools.set(data.id, data.name);
        break;
      case 'session.tool.called': {
        this.#command(s, `${data.assistantMessageID}/${data.id}`, s.tools.get(data.id), data.input);
        const text = clean(describe(s.tools.get(data.id) ?? 'a tool', data.input ?? {}, s.dir), 300);
        s.now = text;
        say('tool', text, `${data.assistantMessageID}/${data.id}`);
        break;
      }
      case 'session.tool.success':
        s.tools.delete(data.id);
        s.commands.delete(`${data.assistantMessageID}/${data.id}`);
        break;
      case 'session.tool.failed': {
        const ref = `${data.assistantMessageID}/${data.id}`;
        // One whose input made no sense fails before it starts.
        if (own && !this.#store.lines(id).some((l) => l.ref === ref))
          say('tool', clean(describe(s.tools.get(data.id) ?? 'a tool', {}), 300), ref);
        s.tools.delete(data.id);
        s.commands.delete(ref);
        say('error', clean(data.error?.message, 400) || SILENT, ref);
        break;
      }
      case 'session.text.ended':
        say('agent', data.text);
        break;
      case 'session.retry.scheduled':
        s.now = `The model did not answer. Trying again (attempt ${data.attempt})`;
        say('note', `${s.now}: ${clean(data.error?.message, 200)}`);
        break;
      case 'session.compaction.started':
        s.now = 'Summarising the conversation to make room';
        say('note', s.now);
        break;
      case 'permission.asked': {
        const a = data as Asking;
        void this.#judge(s, a)
          .then(() => {
            if (!s.asks.has(a.id)) return;
            say('note', this.#asked(s, a.id));
            this.#stale = true;
            this.#store.changed();
          })
          .catch((e: Error) => console.error('A question could not be shown:', e.message));
        break;
      }
      case 'permission.replied':
        s.judging.delete(data.requestID);
        if (s.asks.delete(data.requestID))
          say(
            'note',
            data.reply === 'reject'
              ? 'Denied'
              : root.agreed.has(s.same.get(data.requestID) ?? '')
                ? 'Approved for this review'
                : 'Approved',
          );
        s.same.delete(data.requestID);
        break;
      case 'form.created':
        this.#form(s, data.form);
        say('note', `Asked you: ${s.asks.get(data.form.id)?.title}`);
        break;
      case 'form.replied':
      case 'form.cancelled':
        s.asks.delete(data.id);
        break;
      case 'session.execution.succeeded':
        this.#ended(s, 'succeeded', created);
        if (!own) this.#store.line(root.id, 'note', `Helper finished: ${s.title || 'side job'}`, created);
        break;
      case 'session.execution.failed':
        this.#ended(s, 'failed', created);
        s.error = clean(data.error?.message, 400) || FAILED;
        say('error', s.error);
        break;
      case 'session.execution.interrupted':
        this.#ended(s, 'interrupted', created);
        if (data.reason === 'shutdown') {
          s.outcome = 'failed';
          s.error = CUT;
          say('error', s.error);
        } else say('note', 'Stopped');
        break;
    }
    this.#stale = true;
    this.#store.changed();
  }
  #asked(s: Session, id: string): string {
    const a = s.asks.get(id);
    return a ? `${a.title}: ${[...a.detail, ...a.changes.map((c) => c.file)].join(', ')}` : '';
  }
  #ended(s: Session, outcome: string, at: number): void {
    s.running = false;
    s.outcome = outcome;
    if (s.broke?.text === CUT) s.broke = null; // it ended just as everything was being read
    s.idle = at;
    s.now = '';
    s.asks.clear();
    s.judging.clear();
    s.same.clear();
    s.tools.clear();
    s.commands.clear();
    if (this.#held.has(s.id)) {
      this.#held.delete(s.id);
      this.#gated.delete(s.id);
      void this.#rpc('release', [s.id], s.dir).catch(() => {});
    } // nothing left to hold
  }
  async #adopt(id: string): Promise<void> {
    try {
      const { data } = await this.#api<{ data: Info }>('GET', `/api/session/${id}`);
      const s = this.#sessions.get(id) ?? this.#add(data);
      s.running = id in (await this.#api<{ data: Record<string, unknown> }>('GET', '/api/session/active')).data;
      if (!data.parentID) {
        const helpers = `/api/session?limit=200&archived=false&parentID=${id}`;
        for (const i of (await this.#api<{ data: Info[] }>('GET', helpers)).data)
          if (!this.#sessions.has(i.id)) this.#add(i);
      }
      this.#publish();
    } catch {
      /* the next check picks it up */
    }
  }
  async #project(): Promise<void> {
    try {
      for (const p of await this.#api<{ id: string; canonical: string }[]>('GET', '/api/project'))
        this.#projects.set(p.id, basename(p.canonical));
      this.#publish();
    } catch {
      /* shown as the folder name until then */
    }
  }
  async #branch(s: Session): Promise<void> {
    try {
      const { data } = await this.#api<{ data: { branch: { current?: string } } }>(
        'GET',
        `/api/vcs?${this.#at(s.dir)}`,
      );
      s.branch = clean(data.branch.current, 80);
      this.#publish();
    } catch {
      /* not a git folder */
    }
  }

  // ------------------------------------------------------------ what people see
  #root(id: string): Session | undefined {
    let s = this.#sessions.get(id);
    for (let i = 0; s?.parent && i < 12; i++) {
      const up = this.#sessions.get(s.parent);
      if (!up) break;
      s = up;
    }
    return s;
  }
  #families(): Map<string, Session[]> {
    const all = new Map<string, Session[]>();
    for (const s of this.#sessions.values()) {
      const { id } = this.#root(s.id)!;
      const f = all.get(id);
      if (f) f.push(s);
      else all.set(id, [s]);
    }
    return all;
  }
  /** Whether it finished or failed, and you have not marked that as seen. */
  #unseen({ broke, outcome, viewed, idle }: Session): boolean {
    return broke ? !broke.seen : (outcome === 'failed' || outcome === 'succeeded') && !(viewed >= idle && idle > 0);
  }
  #late = (s: Session): boolean => s.updated > Date.now() - this.#config.keepHours * 3_600_000;
  #recent(root: Session, family: Session[]): boolean {
    return (
      family.some((s) => s.running || this.#late(s)) ||
      (!root.archived && this.#leftBy(family).length > 0) ||
      (!root.archived && this.#unseen(root) && Math.max(root.idle, root.broke?.t ?? 0) > this.#since)
    );
  }
  /** Whether a job is in the list. The helpers of one that was archived or deleted are no jobs of their own. */
  #shown(root: Session, family: Session[]): boolean {
    return family.some((s) => s.running) || (!root.archived && !root.parent && this.#recent(root, family));
  }
  /** Forgets jobs that are no longer shown. They come back when they start again. */
  #tidy(): void {
    for (const [root, f] of this.#families())
      if (!this.#recent(this.#sessions.get(root)!, f)) for (const { id } of f) this.#forget(id);
  }
  #forget(id: string): void {
    this.#sessions.delete(id);
    this.#names.delete(id);
    this.#loaded.delete(id);
    this.#store.forget(id);
  }
  #up(): void {
    if (this.#store.state.links.opencode !== 'up') throw new Refused('OpenCode is not connected right now.');
  }
  /** Keeps what runs in the background. A helper is a session of its own, so it is not one of these. */
  #leave(l: Left): void {
    if (l.kind !== 'subagent' && l.status === 'running') this.#left.set(l.id, l);
    else this.#left.delete(l.id);
  }
  #leftBy(family: Session[]): Left[] {
    return [...this.#left.values()].filter((l) => family.some((s) => s.id === l.sessionID));
  }
  #repo(s: Session): string {
    return clean(this.#projects.get(s.project) ?? basename(s.dir), 80);
  }
  #where(s: Session): Place {
    return s.place || (s.agent === 'plan' ? 'street' : 'room');
  }
  #family(id: string): Session[] {
    return [...this.#sessions.values()].filter((s) => this.#root(s.id)?.id === id);
  }
  /** A codename that stays the same: picked from the ID, and on a clash the older job keeps it. */
  #name(id: string, used: Set<string>): string {
    const has = this.#names.get(id);
    if (has) return has;
    const from = hash(id) % NAMES.length;
    let name = '';
    for (let i = 0; i < NAMES.length && !name; i++) {
      const n = NAMES[(from + i) % NAMES.length]!;
      if (!used.has(n)) name = n;
    }
    name ||= `${NAMES[from]}-${id.slice(-2).toUpperCase()}`;
    this.#names.set(id, name);
    used.add(name);
    return name;
  }
  #publish(): void {
    this.#stale = false;
    const jobs: Job[] = [];
    const families = this.#families();
    const roots = [...families.keys()]
      .map((id) => this.#sessions.get(id)!)
      .filter((s) => this.#shown(s, families.get(s.id)!));
    const used = new Set(roots.map((s) => this.#names.get(s.id) ?? ''));
    for (const s of roots.sort((a, b) => a.created - b.created)) {
      const family = families.get(s.id)!;
      const dropped = !!s.giving?.drop;
      const busy = dropped ? [] : family.filter((x) => x.running);
      const readying = !dropped && s.giving?.slow ? s.giving.name : '';
      const end = busy.length || readying ? '' : dropped ? 'interrupted' : s.broke ? 'failed' : s.outcome;
      const asker = family.find((x) => x.asks.size);
      const ask = asker ? [...asker.asks.values()][0]! : null;
      const held = busy.some((x) => this.#held.has(x.id)); // its own part can be over while a helper is on hold
      const fresh = this.#unseen(s);
      const status = ask
        ? 'needs'
        : held
          ? 'paused'
          : busy.length || readying
            ? 'working'
            : end === 'failed' && fresh
              ? 'error'
              : end === 'succeeded' && fresh
                ? 'done'
                : 'idle';
      const left = this.#leftBy(family).map((l) => ({
        id: l.id,
        text: clean(l.command ?? l.title ?? `something (${l.kind})`, 300),
      }));
      const about = ask?.detail[0] ?? ask?.changes[0]?.file;
      const now = ask
        ? `${ask.title}${about ? `: ${about}` : ''}`
        : held
          ? busy.every((x) => this.#gated.has(x.id))
            ? 'On hold before its next step'
            : 'Finishing its current step, then holding'
          : busy.length
            ? s.running
              ? s.now || 'Working'
              : `Waiting for a helper: ${busy[0]!.title || 'side job'}`
            : readying
              ? `Getting /${readying} ready`
              : end === 'failed'
                ? (s.broke?.text ?? s.error)
                : end === 'succeeded'
                  ? 'Finished'
                  : end === 'interrupted'
                    ? 'Stopped'
                    : 'Not started';
      const t = family.reduce(
        (a, x) => ({
          n: a.n + x.tokens.input + x.tokens.output + x.tokens.reasoning + x.tokens.cache.write,
          c: a.c + x.tokens.cache.read,
        }),
        { n: 0, c: 0 },
      );
      const effort = s.model?.variant && s.model.variant !== 'default' ? s.model.variant : '';
      jobs.push({
        id: s.id,
        code: this.#name(s.id, used),
        look: hash(s.id + 'look') % LOOKS,
        title: clean(s.title, 160) || 'Untitled job',
        repo: this.#repo(s),
        branch: s.branch,
        status,
        now: clean(now, 400),
        left,
        tokens: t.n,
        cached: t.c,
        started: s.created,
        updated: s.updated,
        helpers: busy.filter((x) => x !== s).length,
        waiting: waits(s.waiting),
        ask,
        end,
        snag:
          end !== 'failed' || s.broke
            ? ''
            : LOST.test(s.error)
              ? 'place'
              : BLIND.test(s.error) && s.model
                ? 'pictures'
                : '',
        edited: s.edited,
        place: this.#where(s),
        from: s.from,
        ended: s.idle,
        model: s.model ? clean(s.model.id + (effort && ` (${effort})`), 120) : '',
        uses: s.model ? { provider: s.model.providerID, id: s.model.id, variant: effort } : null,
      });
    }
    // Who is at work or needs you goes first, and then whoever did something last.
    const rank = (j: Job): number => (j.status === 'done' || j.status === 'idle' ? 1 : 0);
    const kept = new Set([...jobs].sort((a, b) => rank(a) - rank(b) || b.updated - a.updated).slice(0, MOST_JOBS));
    this.#store.state.jobs = jobs.filter((j) => kept.has(j));
    this.#store.changed();
  }

  async history(id: string): Promise<void> {
    const s = this.#sessions.get(id);
    if (!s) return;
    let got = this.#loaded.get(id);
    if (!got) this.#loaded.set(id, (got = this.#readIn(id, s)));
    return got;
  }
  async #readIn(id: string, s: Session): Promise<void> {
    try {
      const { data } = await this.#latest(id);
      if (!s.running) {
        // A job that was stopped can still have messages that wait for its next start.
        const inbox = await this.#api<{ data: any[] }>('GET', `/api/session/${id}/inbox`);
        s.waiting = new Map(inbox.data.filter((i) => i.type === 'user').map((i) => [i.id, asked(s, i.id, i.payload)]));
        // After a restart of this app, OpenCode only says that it failed.
        if (s.error === FAILED) s.error = clean(data.findLast((m) => m.error)?.error.message, 400) || FAILED;
        this.#publish();
      }
      this.#store.setLines(id, this.#told(s, data));
    } catch (e) {
      this.#loaded.delete(id);
      throw e;
    }
  }
  /** The last messages of a job, oldest first. "more" is set when there are earlier ones. */
  async #latest(id: string, n = 40): Promise<{ data: any[]; more: boolean }> {
    try {
      const { data } = await this.#api<{ data: any[] }>(
        'GET',
        `/api/session/${id}/message?limit=${n}&order=desc`,
        undefined,
        30_000,
      );
      return { data: data.reverse(), more: data.length === n };
    } catch (e) {
      // Files that were sent along come with the messages, so many at once can be too much.
      if (e instanceof Refused && n > 1) return this.#latest(id, Math.floor(n / 6) || 1);
      throw e;
    }
  }
  /** What was said and done in these messages, as the activity shows it. */
  #told(s: Session, data: any[]): Line[] {
    const steps: Line[] = [];
    for (const m of data) {
      const t = m.time.created;
      if (m.type === 'user') steps.push({ t, kind: 'you', text: clean(asked(s, m.id, m), LONG) });
      else if (m.type === 'assistant')
        for (const c of m.content ?? []) {
          if (c.type === 'text') {
            const { text, masked } = tidy(c.text, LONG);
            steps.push({ t, kind: 'agent', text, ...(masked ? { masked } : {}) });
          } else if (c.type === 'tool') {
            const ref = `${m.id}/${c.id}`;
            steps.push({
              t,
              kind: 'tool',
              text: clean(describe(c.name, typeof c.state.input === 'object' ? c.state.input : {}, s.dir), 300),
              ref,
            });
            if (c.state.status === 'error')
              steps.push({ t, kind: 'error', text: clean(c.state.error?.message, 400) || SILENT, ref });
          }
        }
      // OpenCode keeps it with the answer that failed, and again with the end of the job.
      const fault = clean(m.error?.message, 400);
      const last = steps.at(-1);
      if (fault && !(last?.kind === 'error' && last.text === fault)) steps.push({ t, kind: 'error', text: fault });
    }
    // What OpenCode knows nothing of.
    const more: Line[] = [...s.given.values()]
      .filter((g) => g.alone)
      .map(({ t, text }) => ({ t, kind: 'you', text: clean(text, LONG) }));
    if (s.broke) more.push({ t: s.broke.t, kind: 'error', text: s.broke.text });
    for (const line of more) {
      const next = steps.findIndex((l) => l.t > line.t);
      steps.splice(next < 0 ? steps.length : next, 0, line);
    }
    return steps;
  }
  async archive(query: string, repo: string, after: string): Promise<{ jobs: Archived[]; next: string }> {
    this.#up();
    const what: Record<string, string> = after
      ? { cursor: after }
      : {
          archived: 'true',
          parentID: 'null',
          order: 'desc',
          ...(query && { search: query }),
          ...(repo && { directory: this.#spot({ repo }) }),
        };
    const { data, cursor } = await this.#api<{ data: Info[]; cursor?: { next?: string | null } }>(
      'GET',
      `/api/session?limit=${PAGE}&${new URLSearchParams(what)}`,
    );
    const jobs = data.map((i) => {
      const s = this.#made(i);
      return {
        id: s.id,
        title: clean(s.title, 160),
        repo: this.#repo(s),
        place: this.#where(s),
        at: s.updated,
        ended: s.idle,
      };
    });
    return { jobs, next: (data.length === PAGE && cursor?.next) || '' };
  }
  async read(id: string): Promise<TalkText> {
    const { data: info } = await this.#api<{ data: Info }>('GET', `/api/session/${id}`).catch((e) => {
      throw e.status === 404 ? new Refused(GONE) : e;
    });
    const { data, more } = await this.#latest(id);
    return { lines: this.#told(this.#sessions.get(id) ?? this.#made(info), data), size: 0, more };
  }

  /** Asks OpenCode for the output of one step. Nothing of it is kept here. */
  async output(id: string, ref: string): Promise<string | Output> {
    const at = ref.indexOf('/');
    const message = ref.slice(0, at);
    if (!/^msg_[A-Za-z0-9]{8,64}$/.test(message)) throw new Refused('That step is no longer there.');
    const { data } = await this.#api<{ data: any }>('GET', `/api/session/${id}/message/${message}`).catch((e) => {
      if (e.status === 404 || e.status === 400) throw new Refused('That step is no longer there.');
      throw e;
    });
    const state = data.content?.find((c: any) => c.type === 'tool' && c.id === ref.slice(at + 1))?.state;
    if (!state) throw new Refused('That step is no longer there.');
    if (state.status === 'error') return printed(String(state.error?.message ?? '')) || SILENT;
    if (state.status !== 'completed') throw new Refused('Still running. Open this again when it is done.');
    const edits = (state.metadata?.files ?? [])
      .map((f: any) => (typeof f?.patch === 'string' ? hunks(f.patch) : ''))
      .filter(Boolean);
    if (edits.length) return edits.join('\n\n');
    const pictures: string[] = [];
    const parts = (state.content ?? []).map((c: any) => {
      if (c.type === 'text') return String(c.text).replace(/\n$/, '');
      const src =
        pictures.length < 8 && /^data:image\/[\w.+-]+;base64,/.test(c.uri) ? picture(c.uri.split(',')[1]) : '';
      if (src) pictures.push(src);
      return src ? '' : `[${clean(c.mime ?? c.type, 60)}]`;
    });
    const text = printed(parts.filter(Boolean).join('\n'));
    return pictures.length ? { text, pictures } : text || 'It printed nothing.';
  }
  /** Everything a job changed, from its first request to its last. */
  async #changed(id: string, again: boolean): Promise<Diff[]> {
    const s = this.#sessions.get(id);
    if (!s) throw new Refused('That job is no longer there.');
    if (!again && this.#diff?.id === id && Date.now() - this.#diff.at < 60_000) return this.#diff.files;
    const ask = async (order: string): Promise<string> =>
      (
        await this.#api<{ data: { id: string }[] }>(
          'GET',
          `/api/session/${id}/message?type=user&limit=1&order=${order}`,
        )
      ).data[0]?.id ?? '';
    const [from, to] = await Promise.all([ask('asc'), ask('desc')]);
    if (!from) return [];
    const get = async (query: string): Promise<Diff[]> =>
      (await this.#api<{ data: Diff[] }>('GET', `/api/session/${id}/diff${query}`, undefined, 30_000)).data;
    const files = await get(`?from=${from}&to=${to}`).catch((e) => {
      if (e.status !== 400) throw e;
      return get('');
    }); // a job that moved to another folder only has the changes of its last request
    const diff = { id, at: Date.now(), files };
    this.#diff = diff;
    setTimeout(() => {
      if (this.#diff === diff) this.#diff = null;
    }, 60_000).unref();
    return files; // only so that opening several files does not ask for all of them each time
  }
  async changes(id: string): Promise<FileChange[]> {
    return (await this.#changed(id, true)).map((f) => ({
      file: clean(f.file, 400),
      status: f.status,
      added: f.additions,
      removed: f.deletions,
    }));
  }
  async patch(id: string, file: string): Promise<string> {
    const f = (await this.#changed(id, false)).find((x) => clean(x.file, 400) === file);
    if (!f) throw new Refused('That file is no longer changed.');
    return (
      hunks(f.patch) ||
      (f.more
        ? 'This change is too large to show here.'
        : f.additions + f.deletions
          ? 'Nothing to show for this file.'
          : 'Not a text file, or an empty one.')
    );
  }

  // ------------------------------------------------------------ actions
  async halt(ref: string): Promise<void> {
    await this.act({ type: 'stop', id: ref });
  }
  async prompt(ref: string): Promise<string> {
    const { data } = await this.#api<{ data: any[] }>(
      'GET',
      `/api/session/${encodeURIComponent(ref)}/message?type=user&limit=1&order=asc`,
    );
    return String(data.find((m) => m.type === 'user')?.text ?? '');
  }
  async act(a: Action): Promise<string | void> {
    this.#up();
    if (a.type === 'start') return this.#begin(a);
    if (a.type === 'unarchive') {
      await this.#api('PATCH', `/api/session/${encodeURIComponent(a.id)}`, { archived: false }).catch((e) => {
        throw e.status === 404 ? new Refused(GONE) : e;
      });
      const old = this.#sessions.get(a.id);
      if (!old) return this.#adopt(a.id);
      old.archived = false;
      return this.#publish();
    }
    const s = this.#sessions.get(a.id);
    if (!s || s.parent) throw new Refused('That job is no longer there.');
    const family = this.#family(s.id);
    const busy = family.filter((x) => x.running);
    const ids = family.map((x) => x.id);
    const path = `/api/session/${s.id}`;
    const asker = 'ask' in a ? family.find((x) => x.asks.has(a.ask)) : undefined;
    if ('ask' in a && !asker) throw new Refused('That question has already been answered.');
    switch (a.type) {
      case 'pause':
        if (!busy.length)
          throw new Refused(
            s.giving?.slow ? 'It is still getting ready, so it cannot pause yet.' : 'That job is not running.',
          );
        if (!this.#store.state.canPause) throw new Refused('Pausing needs the hold plugin in OpenCode.');
        await this.#hold(ids, s.dir);
        this.#store.line(s.id, 'note', 'Paused by you');
        break;
      case 'resume':
        await this.#release(ids, s.dir);
        this.#store.line(s.id, 'note', 'Resumed by you');
        break;
      case 'stop':
        if (s.giving?.slow) s.giving.drop = true;
        await this.#halt(s, busy, ids);
        break;
      case 'stop-command': {
        const left = this.#leftBy(family).find((l) => l.id === a.command);
        if (!left) throw new Refused('That is no longer running.');
        await this.#cancel(left);
        this.#store.line(s.id, 'note', `Stopped by you: ${clean(left.command ?? left.title, 300)}`);
        break;
      }
      case 'model': {
        const m = (await this.models()).models.find((x) => x.provider === a.model.provider && x.id === a.model.id);
        if (!m) throw new Refused('OpenCode does not have that model any more. Pick another one.');
        const variant = m.variants.includes(a.model.variant) ? a.model.variant : '';
        const model: Ref = { providerID: m.provider, id: m.id, ...(variant ? { variant } : {}) };
        await this.#api('POST', `${path}/model`, { model });
        s.model = model;
        this.#store.line(s.id, 'note', `You changed the model to ${m.name}${variant && ` (${variant})`}`);
        break;
      }
      case 'no-pictures': {
        const { model } = s;
        if (busy.length || s.giving || !model) throw new Refused('It is working again already.');
        await this.#settle((reach) => providers.textOnly(reach, model.providerID, model.id, this.#at(s.dir)));
        await this.#give(s, 'Go on without the pictures.', null, { delivery: 'steer' });
        break;
      }
      case 'archive':
        if (busy.length || s.giving) throw new Refused('It is still working. Stop it first.');
        if (this.#leftBy(family).length) await this.#halt(s, busy, ids); // or it would go on where nobody sees it
        await this.#api('PATCH', path, { archived: true });
        s.archived = true;
        break;
      case 'seen':
        if (s.broke) {
          s.broke.seen = true;
          this.#noted.set(s.id, Math.max(Date.now(), s.updated));
          if (this.#file) keep(this.#file, { since: this.#since, seen: [...this.#noted].slice(-200) });
        }
        if (s.idle) {
          await this.#api('POST', `${path}/view`, { idle: s.idle });
          s.viewed = s.idle;
        }
        break;
      case 'approve': {
        if (asker!.asks.get(a.ask)!.locked) throw new Refused(asker!.asks.get(a.ask)!.locked);
        const same = asker!.same.get(a.ask);
        const fresh = same !== undefined && !s.agreed.has(same);
        if (fresh) s.agreed.add(same);
        try {
          await this.#api('POST', `/api/session/${asker!.id}/permission/${a.ask}/reply`, { decision: 'once' });
        } catch (e) {
          if (fresh) s.agreed.delete(same);
          throw e;
        }
        break;
      }
      case 'deny': {
        const ask = asker!.asks.get(a.ask)!;
        if (ask.kind !== 'permission') await this.#api('DELETE', `/api/session/${asker!.id}/form/${a.ask}`);
        else
          await this.#api('POST', `/api/session/${asker!.id}/permission/${a.ask}/reply`, {
            decision: 'reject',
            ...(a.why ? { message: a.why } : {}),
          });
        break;
      }
      case 'reply': {
        const ask = asker!.asks.get(a.ask)!;
        if (ask.kind !== 'question') throw new Refused('That needs a yes or no.');
        const keys = new Set(ask.fields.map((f) => f.key));
        await this.#api('POST', `/api/session/${asker!.id}/form/${a.ask}/reply`, {
          answer: Object.fromEntries(Object.entries(a.answer).filter(([k]) => keys.has(k))),
        });
        break;
      }
      case 'say':
        await this.#give(s, a.text, a.typed ? await this.#meant(s.dir, a.text) : null, {
          delivery: a.when === 'next' ? 'queue' : 'steer',
          ...attached(a.files),
        });
        break;
      case 'unsay': {
        const text = s.waiting.get(a.message);
        if (text === undefined) throw new Refused('That message has already been read.');
        await this.#api('DELETE', `${path}/inbox/${a.message}`);
        return text;
      }
    }
    this.#publish();
  }
  /** Stops first and lets go of any hold last, so a held job cannot run on for a moment. */
  async #halt(s: Session, busy: Session[], ids: string[]): Promise<void> {
    const interrupt = (list: Session[]): Promise<unknown> =>
      Promise.all(list.map((x) => this.#api('POST', `/api/session/${x.id}/interrupt`)));
    const left = this.#leftBy(this.#family(s.id));
    if (left.length || busy.some((x) => x !== s)) {
      // Stopping a helper wakes the job that asked for it, and so does a command in the background when it ends. Then it would
      // call the model again. Hold it, and keep stopping until nothing starts.
      if (this.#store.state.canPause) await this.#hold(ids, s.dir);
      await Promise.all(left.map((l) => this.#cancel(l)));
      for (let quiet = 0, round = 0; quiet < 3 && round < 40; round++) {
        const live = this.#family(s.id).filter((x) => x.running);
        quiet = live.length ? 0 : quiet + 1;
        await interrupt(live);
        await new Promise((r) => setTimeout(r, 120));
      }
    } else await interrupt(busy);
    if (this.#store.state.canPause)
      await this.#release(
        this.#family(s.id).map((x) => x.id),
        s.dir,
      );
  }
  /** Ends something in the background. Quietly, because word of it would set the job going again. */
  async #cancel(l: Left): Promise<void> {
    await this.#api('POST', `/api/experimental/job/${encodeURIComponent(l.id)}/cancel?quiet=true`);
    this.#left.delete(l.id);
  }
  async #hold(ids: string[], dir: string): Promise<void> {
    for (const id of (await this.#rpc('hold', ids, dir)).output.held) this.#held.add(id);
  }
  async #release(ids: string[], dir: string): Promise<void> {
    await this.#rpc('release', ids, dir);
    for (const id of ids) {
      this.#held.delete(id);
      this.#gated.delete(id);
    }
  }
  /**
   * Who plans or reviews, with rules that keep them from changing files. A plan is for the "plan" agent when there is one. A
   * review is for the usual one, which comes first in the list, because "plan" is told to write plans.
   */
  async #reader(dir: string, place: Place): Promise<{ agent?: string; permissions: Rule[] }> {
    const all = (await this.#workers(dir)).filter((w) => w.mode !== 'subagent' && !w.hidden);
    const who = (place === 'street' && all.find((w) => w.id === 'plan')) || all[0];
    return { ...(who ? { agent: who.id } : {}), permissions: readOnly(who?.permissions ?? []) };
  }
  /** Whether the model of a place can't see pictures, as far as OpenCode knows. */
  async #blind(dir: string, place: Place): Promise<boolean> {
    const at = this.#at(dir);
    const pick = this.#store.state.places[place];
    const usual = async (): Promise<Ref | undefined> =>
      (await this.#workers(dir)).find((w) => w.id === (place === 'street' ? 'plan' : 'build'))?.model ??
      (await this.#api<{ data: any }>('GET', `/api/model/default?${at}`)).data;
    const ref = pick ? { providerID: pick.provider, id: pick.id } : await usual();
    const { data } = await this.#api<{ data: any[] }>('GET', `/api/model?${at}`);
    const m = data.find((x) => x.providerID === ref?.providerID && x.id === ref?.id);
    return !!m && !providers.sees(m);
  }
  /** What was said in a job, to go along with the one that carries on in this folder and place. */
  async #earlier(id: string, request: string, dir: string, place: Place): Promise<Carried[]> {
    const gone = new Refused(
      'The conversation this came from is no longer in OpenCode. Untick "Send the conversation along" to start without it.',
    );
    const path = `/api/session/${id}`;
    const { data } = await this.#api<{ data: Info }>('GET', path).catch((e) => {
      throw e.status === 404 ? gone : e;
    });
    if (data.parentID || !this.#ours(data.location.directory)) throw gone;
    const all: Turn[] = [];
    const get = (query: string): Promise<{ data: any[]; cursor?: { next?: string } }> =>
      this.#api('GET', `${path}/message?${query}`, undefined, 30_000);
    // From the end, a few at a time: pictures and what steps printed come with it.
    let next: string | undefined = 'order=desc';
    const read = new Set<string>();
    for (let i = 0; next && i < 200 && !enough(all); i++) {
      const page: Awaited<ReturnType<typeof get>> = await get(`limit=10&${next}`).catch((e) => {
        if (e instanceof Refused) return get(`limit=1&${next}`); // too large together
        throw e;
      });
      for (const m of page.data) {
        read.add(m.id);
        all.unshift(...turns(m));
      }
      next = page.data.length && page.cursor?.next ? `cursor=${encodeURIComponent(page.cursor.next)}` : undefined;
    }
    const first = next ? (await get('type=user&limit=1&order=asc')).data.filter((m) => !read.has(m.id)) : [];
    const built = (placeIn(data.metadata) || (data.agent === 'plan' ? 'street' : 'room')) === 'room';
    const whole = [...first.flatMap(turns), ...all];
    // Without an answer they go along, and OpenCode decides.
    const blind = whole.some((t) => t.files.some(isImage)) && (await this.#blind(dir, place).catch(() => false));
    return handover(whole, request, first.length > 0, built, blind);
  }
  #ours(dir: string): boolean {
    return `${dir}/`.startsWith(`${this.#config.workspace}/`);
  }
  #spot(at: Spot): string {
    if ('id' in at) {
      const dir = this.folder(at.id);
      if (!this.#ours(dir)) throw new Refused('This job is not in one of your projects, so nothing is listed here.');
      return dir;
    }
    if (!this.#store.state.repos.includes(at.repo)) throw new Refused('Pick a project from the list.');
    return `${this.#config.workspace}/${at.repo}`;
  }
  /** Files and folders that fit what was typed, or what is in a folder. A folder ends with a slash. */
  async files(at: Spot, typed: string): Promise<string[]> {
    const query = typed.replace(/^\.?\/+/, '');
    if (query.split('/').includes('..')) return [];
    const inside = !query || query.endsWith('/');
    const { data } = await this.#api<{ data: { path: string; type: string }[] }>(
      'GET',
      `/api/fs/${inside ? `list?path=${encodeURIComponent(query || '.')}` : `find?limit=50&query=${encodeURIComponent(query)}`}&${this.#at(this.#spot(at))}`,
    ).catch((e) => {
      if (e.status === 404) return { data: [] }; // no such folder
      throw e;
    });
    const all = data
      .map((f) => (f.type === 'directory' ? f.path.replace(/\/*$/, '/') : f.path))
      .filter((p) => p !== '.git/' && !/[\u0000-\u001f]/.test(p) && !p.startsWith('../'));
    const last = (p: string): string => p.slice(p.slice(0, -1).lastIndexOf('/') + 1);
    const order = (p: string): number => Number(last(p).startsWith('.')) * 2 + Number(!p.endsWith('/'));
    if (inside) return all.sort((a, b) => order(a) - order(b) || a.localeCompare(b)).slice(0, 100);
    // OpenCode also finds what only looks a bit like it. That is left out, or it would be in the way of an ordinary word.
    const want = query.toLowerCase();
    const exact = all.filter((p) => p.toLowerCase().includes(want));
    const loose = (p: string): boolean => {
      let n = 0;
      for (const c of p.toLowerCase()) if (c === want[n]) n++;
      return n === want.length;
    };
    return (exact.length ? exact : all.filter(loose)).slice(0, 12);
  }
  /**
   * The commands of OpenCode, of the project and of MCP servers. There are always some, so none means that it is not ready yet.
   * In a folder that is new to it, its own come first and those of the project a moment later.
   */
  async commands(at: Spot): Promise<Command[]> {
    return this.#commands(this.#spot(at));
  }
  async #commands(dir: string): Promise<Command[]> {
    for (let i = 0, last = 0; ; i++) {
      const { data } = await this.#api<{ data: { name: string; description?: string }[] }>(
        'GET',
        `/api/command?${this.#at(dir)}`,
      );
      if (data.length && data.length === last) this.#listed.add(dir);
      last = data.length;
      if (this.#listed.has(dir) || i > 12)
        return data
          .filter((c) => /^\S{1,200}$/.test(c.name))
          .map((c) => ({ name: c.name, about: clean(c.description ?? '', 200) }))
          .sort((a, b) => a.name.localeCompare(b.name));
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  /** Reads "/name and the rest" as a command, if there is one of that name. Any other text, such as a path, stays as it is. */
  async #meant(dir: string, asked: string): Promise<{ name: string; text: string } | null> {
    const [, name = '', text = ''] = /^\s*\/(\S+)\s*([\s\S]*)$/.exec(asked) ?? [];
    if (!name) return null;
    const there = async (): Promise<boolean> => (await this.#commands(dir)).some((c) => c.name === name);
    const meant = /^[a-z][\w:-]*$/i.test(name);
    let found = await there();
    for (let i = 0; meant && !found && i < 4; i++) {
      await new Promise((r) => setTimeout(r, 300)); // it can still be on its way
      found = await there();
    }
    if (!found) {
      if (meant)
        throw new Refused(
          `OpenCode has no command /${name} in this project. To send this as ordinary text, write something in front of it.`,
        );
      return null;
    }
    // OpenCode puts the text in the command first, and then starts every line between these signs without asking.
    if (/!["']*`/.test(text))
      throw new Refused(
        'What is between !` and ` would run right away, without asking you. Take it out of the text first.',
      );
    return { name, text };
  }
  /**
   * Gives a job its prompt, or a command that OpenCode turns into one. A command can have things of its own to run first, and
   * nobody has to wait for those: the job says so meanwhile, and what goes wrong later shows there too.
   */
  async #give(s: Session, text: string, command: { name: string; text: string } | null, more: object): Promise<void> {
    const ready = (what: Promise<unknown>): Promise<boolean> =>
      Promise.race([what.then(() => true), new Promise<boolean>((r) => setTimeout(r, 2500, false))]);
    /** The same job can be another object by now, when the connection was lost in between. */
    const now = (): Session => this.#sessions.get(s.id) ?? s;
    for (let before = now().giving; before; before = now().giving)
      if (!(await ready(before.over)))
        throw new Refused('The command before this one is still getting ready. Try again in a moment.');
    await this.#guarded(now());
    now().broke = null;
    if (!command) {
      await this.#api('POST', `/api/session/${s.id}/prompt`, { text, ...more }, 60_000);
      return;
    }
    const typed = (now().typed = { text });
    const mine: Giving = { name: command.name, slow: false, drop: false, over: Promise.resolve() };
    now().giving = mine;
    const given = this.#api('POST', `/api/session/${s.id}/command`, { ...command, ...more }, 900_000).catch((e) => {
      throw e.why ? new Refused(`/${command.name} did not work: ${clean(e.why, 300)}`) : e;
    });
    mine.over = given
      .then(
        async () => {
          // Its message comes with the events, a moment later. Some commands have none.
          for (let i = 0; i < 20 && now().typed === typed && !mine.drop; i++)
            await new Promise((r) => setTimeout(r, 50));
          if (mine.drop) await this.#drop(now);
          if (now().typed === typed) this.#unsaid(now());
        },
        (e) => {
          if (!mine.slow) {
            if (now().typed === typed) now().typed = null;
            return;
          }
          // By now, what was typed is no longer in the form.
          if (now().typed === typed) this.#unsaid(now());
          if (mine.drop) return;
          const why = e instanceof Refused ? e.message : 'The connection to OpenCode was lost before this could start.';
          now().broke = { text: why, t: Date.now(), seen: false };
          this.#store.line(s.id, 'error', why);
        },
      )
      .catch(() => {})
      .then(() => {
        now().giving = null;
        if (mine.slow) this.#publish();
      });
    if (await ready(given)) return;
    mine.slow = true;
    this.#publish();
  }
  /**
   * "Allow always" in an app of OpenCode itself is kept for the whole project, and would also count for a plan or a review. The
   * plugin sees to it that it doesn't. Without that, a job with such limits is not given anything to do.
   */
  async #guarded(s: Session): Promise<void> {
    if (!s.place || s.place === 'room') return;
    // OpenCode loads plugins per folder, so this asks the one in the folder of the job.
    if (this.#guards && (await this.#rpc('list', null, s.dir).catch(() => null))?.output.guards) return;
    const { data } = await this.#api<{ data: { action: string; resource: string }[] }>(
      'GET',
      `/api/permission/saved?projectID=${encodeURIComponent(s.project)}`,
    );
    const free = data.filter((r) => fits(r.action, 'shell')).map((r) => `"${clean(r.resource, 60)}"`);
    if (free.length)
      throw new Refused(
        `In OpenCode, ${free.slice(0, 3).join(', ')}${free.length > 3 ? ` and ${free.length - 3} more` : ''} is always allowed in this project, and that would count here too. Copy the newer plugin of Fixer's Booth to OpenCode, then try again.`,
      );
  }
  /** Stops what a command started after all. That can be a helper, which only shows a little later. */
  async #drop(now: () => Session): Promise<void> {
    await this.#api('POST', `/api/session/${now().id}/interrupt`);
    await new Promise((r) => setTimeout(r, 500));
    const family = (): Session[] => this.#family(now().id);
    const busy = (): Session[] => family().filter((x) => x.running);
    await this.#halt(
      now(),
      busy(),
      family().map((x) => x.id),
    );
    for (let i = 0; i < 40 && busy().length; i++) await new Promise((r) => setTimeout(r, 50));
  }
  /** Some commands start a helper or set a goal, and no message comes of it. Then this shows what was typed. */
  #unsaid(s: Session): void {
    if (!s.typed) return;
    const { text } = s.typed;
    s.given.set(`alone ${s.given.size}`, { t: Date.now(), text, alone: true });
    this.#store.line(s.id, 'you', text);
    s.typed = null;
  }
  async #begin({
    repo,
    text,
    place,
    files: sent,
    from = '',
    along,
    typed,
  }: Action & { type: 'start' }): Promise<string> {
    const directory = this.#spot({ repo });
    const command = typed ? await this.#meant(directory, text) : null;
    const pick = this.#store.state.places[place];
    const earlier = from && along ? await this.#earlier(from, text, directory, place) : [];
    // Giving it a title saves the model call OpenCode would otherwise make to think of one.
    const title = clean(text.split('\n').find((l) => l.trim()) ?? 'New job', 70);
    const { data } = await this.#api<{ data: Info }>('POST', '/api/session', {
      location: { directory },
      title,
      metadata: { booth: { place, ...(from ? { from } : {}) } },
      ...(pick
        ? { model: { providerID: pick.provider, id: pick.id, ...(pick.variant ? { variant: pick.variant } : {}) } }
        : {}),
      ...(place === 'room' ? {} : await this.#reader(directory, place)),
    });
    if (!this.#sessions.has(data.id)) this.#add(data);
    const files = [...(attached(sent).files ?? []), ...earlier];
    try {
      await this.#give(this.#sessions.get(data.id)!, text, command, files.length ? { files } : {});
    } catch (e) {
      // Nothing was started, so there is no job either. Without an answer, it may have started after all.
      if (command || e instanceof Refused || (e as { status?: number }).status)
        await this.#api('DELETE', `/api/session/${data.id}`).catch(() => {});
      throw e;
    }
    return data.id;
  }
}
