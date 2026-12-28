// What is being shown right now. Backends write to it and browsers get copies.
export type Status = 'idle' | 'working' | 'needs' | 'paused' | 'error' | 'done';
export interface Field { key: string; label: string; hint: string; type: 'text' | 'number' | 'yesno' | 'one' | 'many'; required: boolean; free: boolean; options: { value: string; label: string; hint: string }[] }
export interface Ask { id: string; kind: 'permission' | 'question' | 'elsewhere'; title: string; detail: string[]; fields: Field[] }
export interface Job {
  id: string; code: string; look: number; title: string; repo: string; branch: string; status: Status; now: string;
  tokens: number; cached: number; started: number; updated: number; helpers: number; queued: number; ask: Ask | null; seen: boolean;
  /** How it last ended: succeeded, failed, interrupted, or empty while it runs. */
  end: string;
}
export interface Hermes { status: Status; now: string; tokens: number; ask: Ask | null }
export type LinkState = 'up' | 'down' | 'off';
export interface Line { t: number; kind: 'you' | 'agent' | 'tool' | 'note' | 'error'; text: string }
export interface Snapshot { name: string; demo: boolean; gauge: number; canPause: boolean; links: { opencode: LinkState; hermes: LinkState }; hermes: Hermes; jobs: Job[]; repos: string[] }

const SECRETS = [
  /\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{16,}/g, /\bgh[pousr]_[A-Za-z0-9]{20,}/g, /\bgithub_pat_[A-Za-z0-9_]{20,}/g, /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g, /\bAIza[0-9A-Za-z_-]{30,}/g, /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /(?<=(?:password|passwd|secret|token|api[_-]?key|authorization)["']?\s{0,20}[=:]\s{0,20}["']?)(?:Bearer\s+|Basic\s+)?[^\s"',;]{6,}/gi,
];
/** Shortens text, drops control characters and masks anything that looks like a credential. */
export function clean(text: unknown, max = 2000): string {
  let s = typeof text === 'string' ? text : text == null ? '' : String(text);
  s = s.slice(0, max * 2).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  for (const r of SECRETS) s = s.replace(r, '[hidden]');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

type Listener = (event: 'state' | 'line' | 'cards', data: string) => void;
/** Answers and prompts can hold whole files, so they may be long. */
export const LONG = 16_000; const MOST_TEXT = 400_000;

export class Store {
  state: Snapshot; cards = '{"saved":true,"cards":[]}'; #lines = new Map<string, Line[]>(); #listeners = new Set<Listener>(); #timer: NodeJS.Timeout | null = null; #last = '';
  constructor(name: string, demo: boolean, gauge = 1_000_000) {
    this.state = { name, demo, gauge, canPause: false, links: { opencode: 'off', hermes: 'off' }, hermes: { status: 'idle', now: '', tokens: 0, ask: null }, jobs: [], repos: [] };
  }
  /** Call after any edit. Bursts are sent as one update, and identical states are not sent. */
  changed(): void {
    this.#timer ??= setTimeout(() => {
      this.#timer = null; const s = JSON.stringify(this.state); if (s === this.#last) return;
      this.#last = s; for (const fn of this.#listeners) fn('state', s);
    }, 120);
  }
  setCards(json: string): void { this.cards = json; for (const fn of this.#listeners) fn('cards', json); }
  /** News about one request to Hermes, for the board. "next" is set when it goes on as another request. */
  onRun: (ref: string, status: CardStatus, next: string) => void = () => {};
  line(id: string, kind: Line['kind'], text: string, t = Date.now()): void {
    const body = clean(text, kind === 'agent' || kind === 'you' ? LONG : 2000).trim(); if (!body) return;
    const list = this.#lines.get(id) ?? []; const line = { t, kind, text: body }; list.push(line); while (list.length > 80 || (list.length > 1 && list.reduce((n, l) => n + l.text.length, 0) > MOST_TEXT)) list.shift();
    this.#lines.set(id, list); const data = JSON.stringify({ id, line }); for (const fn of this.#listeners) fn('line', data);
  }
  lines(id: string): Line[] { return this.#lines.get(id) ?? []; }
  setLines(id: string, lines: Line[]): void { this.#lines.set(id, lines.filter((l) => l.text.trim()).slice(-80)); }
  forget(id: string): void { this.#lines.delete(id); }
  subscribe(fn: Listener): () => void { this.#listeners.add(fn); return () => { this.#listeners.delete(fn); }; }
}

/** Something the person asked for that cannot be done. The message is shown to them. */
export class Refused extends Error {}

export type Action =
  | { type: 'pause' | 'resume' | 'stop' | 'seen'; id: string }
  | { type: 'approve'; id: string; ask: string }
  | { type: 'deny'; id: string; ask: string; why: string }
  | { type: 'reply'; id: string; ask: string; answer: Record<string, string | number | boolean | string[]> }
  | { type: 'say'; id: string; text: string; when: 'now' | 'next' }
  | { type: 'start'; repo: string; text: string };

export type Agent = 'hermes' | 'opencode';
export type Lane = 'todo' | Agent | 'done';
export type CardStatus = '' | 'queued' | 'working' | 'needs' | 'paused' | 'error' | 'stopped' | 'done';
export type BoardAction =
  | { type: 'card-add'; text: string; repo: string; to: Lane }
  | { type: 'card-edit'; card: string; text: string; repo: string }
  | { type: 'card-move'; card: string; to: Lane; before: string; repo: string; stop: boolean; again: boolean }
  | { type: 'card-remove'; card: string }
  | { type: 'cards-clear' };

export interface Backend {
  start(): void; stop(): void; history(id: string): Promise<void>;
  /** Returns the ID of the work it started, if any. */
  act(action: Action): Promise<string | void>;
  /** Stops the work with this ID. It may take a moment to end. */
  halt?(ref: string): Promise<void>;
  /** Picks up work that was started before a restart. */
  follow?(ref: string, text: string): void;
  /** The prompt that work was started with. */
  prompt?(ref: string): Promise<string>;
}
