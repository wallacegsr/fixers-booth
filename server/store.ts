// What is being shown right now. Backends write to it and browsers get copies.
import type { Sent } from './attach.ts';
import type { Every } from './clock.ts';

export type Status = 'idle' | 'working' | 'needs' | 'paused' | 'error' | 'done';
export interface Field {
  key: string;
  label: string;
  hint: string;
  type: 'text' | 'number' | 'yesno' | 'one' | 'many';
  required: boolean;
  free: boolean;
  options: { value: string; label: string; hint: string }[];
}
export interface Ask {
  id: string;
  kind: 'permission' | 'question' | 'elsewhere';
  title: string;
  detail: string[];
  /** What changes in files, as patches. */
  changes: { file: string; patch: string }[];
  fields: Field[];
  /** Why this cannot be approved from here, for example because not all of it can be shown. Denying always works. */
  locked: string;
  /** Approving it also covers the same command in the rest of that review. */
  again?: boolean;
  /** When the agent stops waiting for an answer, if it said so. */
  until: number;
}
/** A message that an agent has not read yet. */
export interface Wait {
  id: string;
  text: string;
}
/** Where a job belongs: planning on the street, building in the room, reviewing in the alley. */
export type Place = 'street' | 'room' | 'alley';
export const PLACES: readonly Place[] = ['street', 'room', 'alley'];
/** What has a model of its own: Hermes, and the jobs in each place. */
type Slot = Place | 'hermes';
export const SLOTS: readonly Slot[] = ['hermes', ...PLACES];
/** The most jobs that are shown. The rest would only slow down the page. */
export const MOST_JOBS = 40;
export interface Job {
  id: string;
  code: string;
  look: number;
  title: string;
  repo: string;
  branch: string;
  status: Status;
  now: string;
  tokens: number;
  cached: number;
  started: number;
  updated: number;
  helpers: number;
  /** Commands it started in the background that still run, also when the job itself is over. */
  left: { id: string; text: string }[];
  waiting: Wait[];
  ask: Ask | null;
  /** How it last ended: succeeded, failed, interrupted, or empty while it runs. */
  end: string;
  /**
   * Why it can't go on as it is, when there is a way out: it got pictures that its model can't see, or OpenCode lost its
   * place in the conversation with Claude.
   */
  snag: '' | 'pictures' | 'place';
  /** When it last changed files, as far as this app has seen. */
  edited: number;
  place: Place;
  /** The plan or review it was started from, or empty. */
  from: string;
  /** When it last finished something, or 0. */
  ended: number;
  /** The model it last used, or will use. Empty when OpenCode has not said yet. */
  model: string;
  uses: Pick<Choice, 'provider' | 'id' | 'variant'> | null;
}
/** The model picked for a place, and one that can be picked. Prices are in dollars per million tokens, when known. */
export interface Choice {
  provider: string;
  id: string;
  variant: string;
  name: string;
}
interface Model {
  provider: string;
  maker: string;
  id: string;
  name: string;
  variants: string[];
  price: [number, number] | null;
}
/** "usual" is what is used when nothing was picked. */
export interface Models {
  models: Model[];
  usual: Partial<Record<Slot, string>>;
  /** The address of the model server that Hermes uses, to fill in when you add it to OpenCode. */
  server?: string;
}
/** A provider that OpenCode can use with a key. "on" says that it already has one. */
export interface Offer {
  id: string;
  name: string;
  on: boolean;
}
/** A folder in the workspace, and how it stands in Git. */
export interface Project {
  name: string;
  git: boolean;
  branch: string;
  remote: string;
  /** Stands for the address, branch and commit of a push as they were when this was read. */
  aim: string;
  /** Where a push goes. Usually the same address, but a project can name another one. */
  to: string;
  upstream: boolean;
  /** Where GitHub starts a pull request for this branch, once all of it was pushed there. */
  pull: string;
  ahead: number;
  behind: number;
  changed: number;
  last: string;
  at: number;
  trouble: string;
}
/** The latest thing Git did in a project, or is doing. */
interface GitWork {
  repo: string;
  text: string;
  status: 'running' | 'done' | 'failed';
  out: string;
  at: number;
}
/** How much of a subscription is used, as its provider last said. */
export interface Plan {
  id: string;
  name: string;
  meters: { label: string; percent: number; resets: number }[];
  at: number;
}
/** What each model used in OpenCode over some days. */
export interface Spent {
  provider: string;
  model: string;
  steps: number;
  tokens: number;
  cached: number;
  cost: number;
}
/** An earlier conversation with Hermes. "last" is when something was last said in it. */
export interface Talk {
  id: string;
  title: string;
  /** How its first request starts, to find it by. */
  first: string;
  last: number;
  current: boolean;
}
/** What was said in one. "size" is roughly how many tokens Hermes reads again with each request in it, or 0, and "more" is set when the start is left out. */
export interface TalkText {
  lines: Line[];
  size: number;
  more: boolean;
}
/** A job in the archive of OpenCode. "at" is when it got there, and "ended" when it last finished something, or 0. */
export interface Archived {
  id: string;
  title: string;
  repo: string;
  place: Place;
  at: number;
  ended: number;
}
export interface FileChange {
  file: string;
  status: string;
  added: number;
  removed: number;
}
export interface Hermes {
  status: Status;
  now: string;
  tokens: number;
  ask: Ask | null;
  waiting: Wait[];
  /** How many requests it has finished, which is something else than being idle again. */
  finished: number;
}
type LinkState = 'up' | 'down' | 'off';
export interface Line {
  t: number;
  kind: 'you' | 'agent' | 'tool' | 'note' | 'error';
  text: string;
  /** Set on steps whose output can be asked for. An error with one says why that step failed. */
  ref?: string;
  /** Set on an answer of OpenCode in which something that looked like a key or password was masked. */
  masked?: boolean;
}
export interface Snapshot {
  name: string;
  demo: boolean;
  /** Where each agent's own web page shows a job, if there is one. For OpenCode the ID of the job goes at the end. */
  pages: { opencode: string; hermes: string };
  gauge: number;
  canPause: boolean;
  /** Whether a running app can be shown. That has to be set up. */
  preview: boolean;
  links: { opencode: LinkState; hermes: LinkState };
  hermes: Hermes;
  jobs: Job[];
  repos: string[];
  projects: Project[];
  git: GitWork[];
  plans: Plan[];
  /** The model for Hermes and for new jobs in each place, or null to leave it to the agent. */
  places: Record<Slot, Choice | null>;
  /** Whether the plugin in OpenCode is new enough to pass on what ChatGPT and Copilot say about their limits. */
  canMeter: boolean;
  /** How Claude is connected in OpenCode, to say why it has no bar. Empty while that is not known. */
  claude: '' | 'ready' | 'signin' | 'key' | 'none';
  /** Which server gets alerts while nobody is at the page, and what went wrong with the last one. */
  alerts: { to: string; trouble: string } | null;
}

/** Tokens told by their shape. Each can only hold letters, digits and a few signs, so none can swallow a command. */
const TOKENS = [
  /\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bnpm_[A-Za-z0-9]{30,}/g,
  /\bglpat-[A-Za-z0-9_-]{20,}/g,
  /\bhf_[A-Za-z0-9]{30,}/g,
];
/** A signed web token. It is only looked for near the start of a word: trying again at every place in a long one takes minutes. */
const JWT = /(?<![\w-])([\w-]{0,40}?)eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}/g;
/**
 * A private key, up to its last line. Without that line, because the text was cut or only mentions a key, it goes as far as
 * what follows looks like one. Otherwise everything after such a mention would be gone.
 */
const PRIVATE =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----(?:(?:(?!-----BEGIN )[\s\S])*?-----END [A-Z ]*PRIVATE KEY-----|[A-Za-z0-9+/=\\]*(?:[ \t][A-Za-z0-9+/=\\]{16,})*(?:["'+,; \t]*(?:\r?\n[+-]?[ \t]*)?\r?\n(?:[^\n]*[A-Za-z0-9+/=]{40}[^\n]*|[+-]?[ \t]*(?:Proc-Type|DEK-Info):[^\n]*|[+-]?[ \t]*(?:\d+[:|\t ][ \t]?)?[A-Za-z0-9+/=]+[ \t]*(?=\r?\n|$)))*)/g;
/** What follows "password=", "token:" and the like. */
const NAMED =
  /(?<=(?:password|passwd|passphrase|[_-]pass|secret|token|(?:api|access|private|secret)[_-]?key|authorization)["']?\s{0,20}[=:]\s{0,20}["']?)(?:Bearer\s+|Basic\s+)?[^\s"',;]{6,}/gi;
/** A sign-in inside an address: https://me:password@example.com */
const LOGIN = /(:\/\/[^\s/:@]{1,100}:)[^\s/@]{3,200}(?=@)/g;
const HIDDEN = '[hidden]';
const tokens = (s: string): string => TOKENS.reduce((t, r) => t.replace(r, HIDDEN), s).replace(JWT, `$1${HIDDEN}`);
const mask = (s: string): string =>
  tokens(s).replace(PRIVATE, HIDDEN).replace(LOGIN, `$1${HIDDEN}`).replace(NAMED, HIDDEN);
/** Shortens text, drops control characters and masks anything that looks like a credential. */
export function clean(text: unknown, max = 2000): string {
  return tidy(text, max).text;
}
/** The same, and whether something was masked in what is left. The text can also say "[hidden]" by itself. */
export function tidy(text: unknown, max: number): { text: string; masked: boolean } {
  let s = typeof text === 'string' ? text : text == null ? '' : String(text);
  s = s.slice(0, max * 2).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  const safe = mask(s);
  const masked = safe !== s;
  s = safe.length > max ? safe.slice(0, max - 1) + '…' : safe;
  return { text: s, masked: masked && s.includes(HIDDEN) };
}
/**
 * Something you are asked to approve. What is shown has to be what will happen, so nothing is dropped: characters you could
 * not see, or would take for a space, are spelled out. Nothing is masked either, because anything can be named so that it
 * looks like a key. "Whole" is false when it did not fit.
 */
export function exact(text: unknown, max: number): { text: string; whole: boolean } {
  const all = typeof text === 'string' ? text : text == null ? '' : String(text);
  const s = all
    .slice(0, max * 2)
    .replace(
      /[^\P{C}\n\t]|[^\P{Z} ]|\p{Default_Ignorable_Code_Point}|\u2800/gu,
      (c) => `⟨U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}⟩`,
    );
  return { text: s.slice(0, max), whole: all.length <= max * 2 && s.length <= max };
}

const ANSI =
  /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[PX^_][^\u001b]*(?:\u001b\\)?|[@-Z\\-_])/g;
/** What a command printed, as it would look in a terminal: no colour codes, only the last state of progress bars, credentials masked, and a long middle left out. */
export function printed(text: string, head = 4000, tail = 12_000): string {
  const all = text.length > 200_000 ? `${text.slice(0, 50_000)}\n${text.slice(-150_000)}` : text;
  const s = clean(
    all
      .replace(ANSI, '')
      .split('\n')
      .map((l) => {
        let end = l.length;
        while (l[end - 1] === '\r') end--;
        const x = l.slice(0, end);
        return x.slice(x.lastIndexOf('\r') + 1);
      })
      .join('\n'),
    Infinity,
  ).trimEnd();
  if (s.length <= head + tail) return s;
  const from = s.lastIndexOf('\n', head);
  const to = s.indexOf('\n', s.length - tail);
  const a = s.slice(0, from > 0 ? from : head);
  const b = to >= 0 ? s.slice(to + 1) : s.slice(-tail);
  return `${a}\n\n[ the middle is left out: ${Math.max(1, Math.round((text.length - a.length - b.length) / 1000))}k characters ]\n\n${b}`;
}
/**
 * The changed lines of a patch, without the lines about file names. Keys are masked line by line, and each line keeps the sign it
 * starts with, so what is shown can still be counted.
 */
export const hunks = (patch: string): string => {
  const at = patch.search(/^@@ /m);
  if (at < 0) return '';
  const s = patch
    .slice(at, at + 2 * MOST_PATCH)
    .replace(PRIVATE, (m) => m.replace(/^([ +-]?).*/gm, (_, sign: string, i: number) => (i ? sign : '') + HIDDEN))
    .split('\n')
    .map((l) => (/^[ +\\-]/.test(l) ? l[0] + clean(l.slice(1), Infinity) : clean(l, Infinity)))
    .join('\n');
  return (s.length > MOST_PATCH ? s.slice(0, MOST_PATCH - 1) + '…' : s).trimEnd();
};
const MOST_PATCH = 60_000;

/** What is shown of messages that wait. */
export const waits = (all: Iterable<[string, string]>): Wait[] =>
  [...all].slice(0, 20).map(([id, text]) => ({ id, text: clean(text, 300) }));

type Listener = (event: 'state' | 'line' | 'lines' | 'cards', data: string) => void;
/** The most text shown of something to approve, and of what changes in files. */
export const MOST_ASKED = 20_000;
export const MOST_CHANGED = 100_000;
/** Answers and prompts can hold whole files, so they may be long. */
export const LONG = 16_000;
/** The longest prompt. A whole answer fits in it, so a plan can be handed on. */ export const PROMPT = 20_000;
const MOST_TEXT = 400_000;

export class Store {
  state: Snapshot;
  cards = '{"saved":true,"cards":[]}';
  /** How many pages are open, and when someone last touched one. */
  pages = 0;
  here = 0;
  #lines = new Map<string, Line[]>();
  #listeners = new Set<Listener>();
  #timer: NodeJS.Timeout | null = null;
  #last = new Map<string, string>();
  constructor(name: string, demo: boolean, gauge = 1_000_000) {
    this.state = {
      name,
      demo,
      pages: { opencode: '', hermes: '' },
      gauge,
      canPause: false,
      preview: false,
      links: { opencode: 'off', hermes: 'off' },
      hermes: { status: 'idle', now: '', tokens: 0, ask: null, waiting: [], finished: 0 },
      jobs: [],
      repos: [],
      projects: [],
      git: [],
      plans: [],
      places: { hermes: null, street: null, room: null, alley: null },
      canMeter: false,
      claude: '',
      alerts: null,
    };
  }
  /** Everything, for a page that has just opened. */
  all(): string {
    if (this.#timer) this.#last.clear(); // the update on its way may undo something in here, so it brings everything too
    return JSON.stringify({ ...this.state, ids: this.state.jobs.map((j) => j.id) });
  }
  /** Runs before an update goes out, for what only has to be worked out once for a whole burst. */
  before: () => void = () => {};
  /** Call after any edit. Bursts are sent as one update, with only the parts and the jobs that changed. "ids" says which jobs there are, in order. */
  changed(): void {
    this.#timer ??= setTimeout(() => {
      try {
        this.before(); // the timer is still set, so this does not start another one
      } catch (e) {
        console.error('An update could not be worked out:', (e as Error).message);
      }
      this.#timer = null;
      const { jobs, ...rest } = this.state;
      const now = new Map<string, string>();
      const fresh = (key: string, value: unknown): boolean => {
        const s = JSON.stringify(value);
        now.set(key, s);
        return s !== this.#last.get(key);
      };
      const some = jobs.filter((j) => fresh('job ' + j.id, j));
      const parts = Object.entries({ ...rest, ids: jobs.map((j) => j.id) }).filter(([k, v]) => fresh(k, v));
      this.#last = now;
      if (!some.length && !parts.length) return;
      const s = JSON.stringify({ ...Object.fromEntries(parts), jobs: some });
      for (const fn of this.#listeners) fn('state', s);
    }, 120);
  }
  setCards(json: string): void {
    this.cards = json;
    for (const fn of this.#listeners) fn('cards', json);
  }
  /** News about one request to Hermes, for the board. "next" is set when it goes on as another request. */
  onRun: (ref: string, status: CardStatus, next: string) => void = () => {};
  line(id: string, kind: Line['kind'], text: string, t = Date.now(), ref = ''): void {
    const { text: all, masked } = tidy(text, kind === 'agent' || kind === 'you' ? LONG : 2000);
    const body = all.trim();
    if (!body) return;
    const list = this.#lines.get(id) ?? [];
    const line: Line = {
      t,
      kind,
      text: body,
      ...(ref ? { ref } : {}),
      ...(masked && kind === 'agent' ? { masked } : {}),
    };
    list.push(line);
    while (list.length > 80 || (list.length > 1 && list.reduce((n, l) => n + l.text.length, 0) > MOST_TEXT))
      list.shift();
    this.#lines.set(id, list);
    const data = JSON.stringify({ id, line });
    for (const fn of this.#listeners) fn('line', data);
  }
  lines(id: string): Line[] {
    return this.#lines.get(id) ?? [];
  }
  /** Shows something else from now on and says why, on every open page. */
  restart(id: string, why: string, before: Line[] = []): void {
    this.swap(id, [...before, { t: Date.now(), kind: 'note', text: why }]);
  }
  /** The same without a reason. */
  swap(id: string, lines: Line[]): void {
    this.setLines(id, lines);
    const data = JSON.stringify({ id, lines: this.lines(id) });
    for (const fn of this.#listeners) fn('lines', data);
  }
  setLines(id: string, lines: Line[]): void {
    this.#lines.set(id, lines.filter((l) => l.text.trim()).slice(-80));
  }
  forget(id: string): void {
    this.#lines.delete(id);
  }
  subscribe(fn: Listener): () => void {
    this.#listeners.add(fn);
    return () => {
      this.#listeners.delete(fn);
    };
  }
}

/** Something the person asked for that cannot be done. The message is shown to them. */
export class Refused extends Error {}

export type Action =
  | { type: 'pause' | 'resume' | 'stop' | 'seen'; id: string }
  /** OpenCode only: stops one command that runs in the background. */
  | { type: 'stop-command'; id: string; command: string }
  /** OpenCode only: goes on with another model. */
  | { type: 'model'; id: string; model: Pick<Choice, 'provider' | 'id' | 'variant'> }
  /** OpenCode only: tells it that the model of this job can't see pictures, and goes on without them. */
  | { type: 'no-pictures'; id: string }
  /** OpenCode only: takes a job off the list, or puts it back. OpenCode keeps it in its own archive. */
  | { type: 'archive' | 'unarchive'; id: string }
  /** Hermes only: goes on in a new conversation. */
  | { type: 'new'; id: string }
  /** Hermes only: goes back to an earlier conversation. */
  | { type: 'continue'; id: string; talk: string }
  /** Hermes only: deletes an earlier conversation for good. */
  | { type: 'forget'; id: string; talk: string }
  | { type: 'approve'; id: string; ask: string }
  | { type: 'deny'; id: string; ask: string; why: string }
  | { type: 'reply'; id: string; ask: string; answer: Record<string, string | number | boolean | string[]> }
  | { type: 'say'; id: string; text: string; when: 'now' | 'next'; files?: Sent[]; typed?: boolean }
  /** Takes back a message that has not been read yet. */
  | { type: 'unsay'; id: string; message: string }
  | {
      type: 'start';
      repo: string;
      text: string;
      place: Place;
      files?: Sent[];
      from?: string;
      along?: boolean;
      /** A person wrote this. Only then can it be a command of OpenCode, because those can do things without asking. */
      typed?: boolean;
    };
/** Where files and commands are looked up: for a job, or for a project. */
export type Spot = { id: string } | { repo: string };
export interface Command {
  name: string;
  about: string;
}
export type PlaceAction = {
  type: 'place';
  place: Slot;
  model: Pick<Choice, 'provider' | 'id' | 'variant'> | null;
};

/** Adds models to OpenCode. "reads" is how much a server lets a model read at once, in tokens. */
export type SupplyAction =
  | { type: 'supply'; from: 'ollama' | 'server'; url: string; key: string; reads: number }
  | { type: 'supply'; from: 'key'; provider: string; key: string };

/** Points Hermes at another model server. Without a model, it takes the only one there. */
export type MoveAction = { type: 'move'; url: string; key: string; model: string; reads: number };

export type Agent = 'hermes' | 'opencode';
export type Lane = 'todo' | Agent | 'done';
export type CardStatus = '' | 'queued' | 'working' | 'needs' | 'paused' | 'error' | 'stopped' | 'done';
/** When a card starts by itself, and who gets it. "zone" says whose clock "every day" goes by. */
export interface Timing {
  to: Agent;
  at: number;
  every: Every;
  zone: string;
}
export type BoardAction =
  | {
      type: 'card-add';
      text: string;
      repo: string;
      to: Lane;
      place: Place | '';
      timing?: Timing | null;
      files?: Sent[];
      /** The plan or review this carries out, and whether what was said there goes along. */
      from?: string;
      along?: boolean;
      /** Tells a job that Hermes proposed from others, so it goes on the board once. */
      mark?: string;
      typed?: boolean;
    }
  /** Without a timing it stays as it was, and null takes it away. */
  | {
      type: 'card-edit';
      card: string;
      text: string;
      repo: string;
      place: Place | '';
      timing?: Timing | null;
      along?: boolean;
      typed?: boolean;
    }
  | {
      type: 'card-move';
      card: string;
      to: Lane;
      before: string;
      repo: string;
      place: Place | '';
      stop: boolean;
      again: boolean;
      files?: Sent[];
    }
  | { type: 'card-remove'; card: string }
  | { type: 'cards-clear' };

/** What one step printed, and the pictures in it, as addresses that hold the picture itself. */
export interface Output {
  text: string;
  pictures?: string[];
}
export interface Backend {
  start(): void;
  stop(): void;
  history(id: string): Promise<void>;
  /** Returns the ID of the work it started, or the text it took back. */
  act(action: Action): Promise<string | void>;
  /** What one step printed or changed. */
  output?(id: string, ref: string): Promise<string | Output>;
  /** The files a job changed, or with a name what changed in that file. */
  changes?(id: string): Promise<FileChange[]>;
  patch?(id: string, file: string): Promise<string>;
  /** Files and folders that fit what was typed, and the commands there are. */
  files?(at: Spot, query: string): Promise<string[]>;
  commands?(at: Spot): Promise<Command[]>;
  /** What each model used in the last days. */
  spent?(days: number): Promise<Spent[]>;
  plans?(): Promise<string>;
  watched?(): void;
  /** The models it can use. */
  models?(): Promise<Models>;
  /** Where more models can come from, and adding them. Returns what came of it, in words. */
  offers?(): Promise<Offer[]>;
  supply?(a: SupplyAction): Promise<string>;
  /** Stops the work with this ID. It may take a moment to end. */
  halt?(ref: string): Promise<void>;
  /** Picks up work that was started before a restart. */
  follow?(ref: string, text: string): void;
  /** Earlier conversations, newest first, and what was said in one. */
  talks?(): Promise<Talk[]>;
  talk?(id: string): Promise<TalkText>;
  /** Archived jobs by title and project, newest first. "next" gets the ones after these, and is empty when there are no more. */
  archive?(query: string, repo: string, after: string): Promise<{ jobs: Archived[]; next: string }>;
  /** What was said in a job, also when it is not listed. */
  read?(id: string): Promise<TalkText>;
  /** The prompt that work was started with. */
  prompt?(ref: string): Promise<string>;
}
