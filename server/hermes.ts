// Talks to Hermes through its documented runs API. Fixer's Booth keeps one Hermes conversation
// of its own; chats from other apps belong to those apps and are not shown here.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isPicture, opening, pictured, shown, within, without, type Sent } from './attach.ts';
import type { Config } from './config.ts';
import { keep } from './files.ts';
import { handOver } from './places.ts';
import { answer, sse } from './sse.ts';
import {
  LONG,
  MOST_ASKED,
  MOST_CHANGED,
  Refused,
  clean,
  exact,
  printed,
  waits,
  type Action,
  type Ask,
  type Backend,
  type Field,
  type CardStatus,
  type Line,
  type Models,
  type Store,
  type Talk,
  type TalkText,
} from './store.ts';

/** Something Hermes waits for: your approval, or an answer to a question. */
interface Control {
  kind?: string;
  prompt_id?: string;
  request_id?: string;
  execution_generation?: number;
  command?: string;
  description?: string;
  why?: string;
  runs_on?: string;
  file_diff?: { path?: string; diff?: string; partial?: boolean };
  jobs?: { name?: string; summary?: string }[];
  question?: string;
  choices?: string[] | null;
  multi_select?: boolean;
  deadline_at?: number;
  preview?: string;
  tool?: string;
}
interface Waiting {
  run: string;
  generation: number | undefined;
  known: boolean;
  ask: Ask;
}
interface Run {
  run_id: string;
  status: string;
  output?: string;
  error?: unknown;
  usage?: { total_tokens?: number };
  pending_controls?: Control[];
  approval?: Control;
  delivery?: string;
  admission_id?: string;
  execution_generation?: number;
}
/** A request, for as long as it runs. "joined" is set when it only adds to the one before it. */
interface Asked {
  text: string;
  files: Sent[];
  joined: boolean;
  /** The model that was picked for it, if any, and what Hermes should know about the ones for OpenCode. */
  extra: Extra;
}
interface Extra {
  model?: string;
  provider?: string;
  model_options?: { reasoning_effort: string };
  instructions?: string;
}
/** An address without anything secret in it, or nothing when it only means something to Hermes itself. */
const near = (v: unknown): string => {
  const u = URL.parse(String(v));
  return u && /^https?:$/.test(u.protocol) && !/^(localhost|127\..*|0\.0\.0\.0|\[::1?\])$/.test(u.hostname)
    ? u.origin + u.pathname.replace(/\/(v1\/?)?$/, '')
    : '';
};
/** How hard a model thinks. Hermes passes this on to those that know it. */
const EFFORTS = ['none', 'low', 'medium', 'high'];
/** Hermes only takes text and pictures here, so a file is part of the text. */
const input = ({ text: asked, files }: Asked): string | object[] => {
  const text = asked + within(files);
  const pictures = files.filter(isPicture);
  return pictures.length
    ? [
        {
          role: 'user',
          content: [{ type: 'text', text }, ...pictures.map((f) => ({ type: 'image_url', image_url: { url: f.uri } }))],
        },
      ]
    : text;
};
const MOST_BODY = 9_500_000;
/** Hermes writes under a message where it keeps the pictures. That is a path in its own container. */
const ATTACHED = /\n+\[Image attached at: [^\n]*\]/g;
const said = (all: string): string => {
  const { text, names } = without(all);
  const pictures = text.match(ATTACHED)?.length ?? 0;
  // Where a picture itself was, it writes one word.
  const rest = pictures ? text.replace(ATTACHED, '').replace(/(?:\n\[screenshot\])+$/, '') : text;
  return pictured(rest, pictures, names);
};
// Hermes makes its own key on its first start and prefers it to the one in its environment.
const KEY =
  'Hermes did not accept HERMES_KEY. If API_SERVER_KEY has the same value in the Hermes service, Hermes is using an older key of its own: remove the API_SERVER_KEY line from /opt/data/.env in the Hermes container, then restart Hermes.';
const ENDED = new Set(['completed', 'failed', 'cancelled', 'interrupted']);
const LOCKED = /\bunknown_execution\b/;
/** Hermes only knows its slash commands in its own apps. Over the API they would reach the model as ordinary text. */
const COMMAND = /^\s*\/(?:[a-z][a-z_-]*\s*$|(?:compress|model|personality|title|resume)\s)/i;
export const HERMES = 'hermes';
export const NEW = 'New conversation. Hermes does not see what was said before. That is still in its own history.';
export const BACK = 'You are back in this conversation. Hermes sees what was said above.';
const UNREAD = 'What was said before could not be loaded. Hermes still sees it. To start over, press New conversation.';
/** The conversations that this app started. Everything else in Hermes is none of its business. */
export const TALK = /^booth-[\w-]{1,80}$/;
/** When Hermes shrinks a long conversation, it goes on under another ID. The first one keeps working, so that is the one to use. */
const nameOf = (s: any): string =>
  [s._lineage_root_id, s.id, s.session_id].map(String).find((id) => TALK.test(id)) ?? '';
const moment = (v: unknown): number => {
  const n = Number(v);
  return n > 0 ? (n < 1e12 ? n * 1000 : n) : 0;
};
const words = (v: unknown): string =>
  typeof v === 'string'
    ? v
    : Array.isArray(v)
      ? v
          .map((p) => (typeof p === 'string' ? p : (p?.text ?? '')))
          .filter(Boolean)
          .join('\n')
      : '';
const parse = (v: unknown): any => {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};
/** Turns saved messages into what the activity window shows. A step can be opened when its output was saved. */
function linesOf(list: any[], talk: string): Line[] {
  const lines: Line[] = [];
  const printedIn = new Map<string, number>();
  for (const m of list)
    if (m.role === 'tool' && m.tool_call_id && Number.isInteger(m.id)) printedIn.set(m.tool_call_id, m.id);
  for (const m of list) {
    if (m.display_kind === 'hidden' || (m.role !== 'user' && m.role !== 'assistant')) continue;
    const t = moment(m.timestamp);
    const text = clean(m.role === 'user' ? said(words(m.content)) : words(m.content), LONG).trim();
    if (text) lines.push({ t, kind: m.role === 'user' ? 'you' : 'agent', text });
    const calls = parse(m.tool_calls);
    if (Array.isArray(calls))
      for (const c of calls) {
        const given = parse(c?.function?.arguments) ?? {};
        const about = [given.command, given.path, given.query, given.url, given.pattern, ...Object.values(given)].find(
          (v) => typeof v === 'string' && v.trim(),
        ) as string | undefined;
        const row = printedIn.get(c?.id);
        lines.push({
          t,
          kind: 'tool',
          text: clean(
            `Using ${String(c?.function?.name ?? 'a tool').replaceAll('_', ' ')}${about ? `: ${about.trim().split('\n')[0]}` : ''}`,
            300,
          ),
          ...(row === undefined ? {} : { ref: `${talk}/${row}` }),
        });
      }
  }
  return lines;
}
/** Hermes wraps what a command printed in JSON. */
function unwrap(content: unknown): string {
  let v = content;
  if (typeof v === 'string')
    try {
      v = JSON.parse(v);
    } catch {
      return printed(content as string);
    }
  if (!v || typeof v !== 'object') return printed(String(content ?? ''));
  const o = v as Record<string, unknown>;
  if (typeof o.output !== 'string') return printed(JSON.stringify(v, null, 2));
  return printed(
    [o.output.trimEnd(), o.error ? String(o.error) : '', o.exit_code ? `Exit code: ${String(o.exit_code)}` : '']
      .filter(Boolean)
      .join('\n'),
  );
}

export class HermesLink implements Backend {
  #config: Config;
  #store: Store;
  #abort = new AbortController();
  #timer: NodeJS.Timeout | null = null;
  #said = '';
  #session = '';
  #file: string;
  #runs = new Map<string, Asked>();
  /** Requests that were taken back before Hermes read them. */
  #unsaid = new Set<string>();
  #asks = new Map<string, Waiting>();
  /** The conversations that are being deleted. */
  #going = new Set<string>();
  #nameless = 0;
  #earlier = new Map<string, string>();
  /** Steps that can be opened: the conversation they are in and, once they are done, how their output starts. */
  #steps = new Map<string, { session: string; start: string | null }>();

  constructor(config: Config, store: Store) {
    this.#config = config;
    this.#store = store;
    this.#file = config.data ? join(config.data, 'hermes.json') : '';
  }
  start(): void {
    this.#store.state.links.hermes = 'down';
    void this.#check();
    this.#timer = setInterval(() => void this.#check(), 20_000);
  }
  stop(): void {
    this.#abort.abort();
    if (this.#timer) clearInterval(this.#timer);
  }

  #fetch(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
    timeout = 15_000,
  ): Promise<Response> {
    const signals = timeout ? [this.#abort.signal, AbortSignal.timeout(timeout)] : [this.#abort.signal];
    return fetch(this.#config.hermes.url + path, {
      method,
      headers: {
        authorization: `Bearer ${this.#config.hermes.key}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: 'error',
      signal: AbortSignal.any(signals),
    });
  }
  async #api<T = any>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
    const r = await this.#fetch(method, path, body, headers);
    return answer<T>(r, 'Hermes', `${method} ${path.split('?')[0]}`);
  }

  /** Logs a change in the connection once, not on every try. */
  #say(text: string): void {
    if (text !== this.#said) {
      this.#said = text;
      console.log(text);
    }
  }
  #checking = false;
  async #check(): Promise<void> {
    if (this.#checking) return;
    this.#checking = true;
    const links = this.#store.state.links;
    const was = links.hermes;
    try {
      const { features = {} } = await this.#api<{ features?: Record<string, boolean> }>('GET', '/v1/capabilities');
      if (!features.run_submission || !features.run_events_sse) throw new Error('this Hermes version has no runs API');
      if (!this.#session) await this.#resume();
      links.hermes = 'up';
      this.#say('Hermes is connected.');
      for (const id of new Set([...this.#asks.values()].map((w) => w.run))) void this.#look(id);
      const earlier = [...this.#earlier];
      this.#earlier.clear();
      void this.#pickUp(earlier);
    } catch (e) {
      this.#say((e as { status?: number }).status === 401 ? KEY : `Hermes is not reachable: ${(e as Error).message}`);
      links.hermes = 'down';
    } finally {
      this.#checking = false;
    }
    if (was !== links.hermes) this.#store.changed();
  }
  #open(session: string): void {
    this.#session = session;
    if (this.#config.hermes.page) {
      this.#store.state.pages.hermes = `${this.#config.hermes.page}/#/${encodeURIComponent(session)}`;
      this.#store.changed();
    }
  }
  /** Goes on in a conversation that was chosen, and keeps that. Hermes itself only knows one from its first request on. */
  #choose(session: string): void {
    this.#open(session);
    if (!this.#file) return;
    try {
      keep(this.#file, { talk: session });
    } catch (e) {
      console.error('The conversation with Hermes is not saved:', (e as Error).message);
    }
  }
  #chosen(): string {
    if (!this.#file) return '';
    try {
      const { talk } = JSON.parse(readFileSync(this.#file, 'utf8')) as { talk?: unknown };
      return typeof talk === 'string' && TALK.test(talk) ? talk : '';
    } catch {
      return ''; // nothing chosen yet
    }
  }
  #fresh(): void {
    this.#choose(`booth-${randomUUID()}`);
    this.#store.restart(HERMES, NEW);
  }
  /** After a restart: goes on where it was, or else in the conversation that was used last. */
  async #resume(): Promise<void> {
    const chosen = this.#chosen();
    let id = chosen;
    try {
      id ||= (await this.#list(1))[0]?.id ?? '';
    } catch {
      /* start a new one */
    }
    if (!id) return this.#open(`booth-${randomUUID()}`);
    try {
      const { lines } = await this.#read(id);
      this.#open(id);
      this.#store.swap(HERMES, lines);
    } catch (e) {
      // Nothing was asked in it yet, or it was deleted in Hermes, which does not take the same ID again.
      if (chosen && (e as { status?: number }).status === 404) return this.#fresh();
      this.#open(id);
      this.#store.line(HERMES, 'note', UNREAD);
    }
  }
  async *#pages(): AsyncGenerator<any[]> {
    for (let from = 0; from < 1000; from += 200) {
      const r = await this.#api<any>('GET', `/api/sessions?limit=200&offset=${from}`);
      const list: any[] = r.data ?? r.sessions ?? r.items ?? [];
      yield list;
      if (!r.has_more || !list.length) return;
    }
  }
  /** Its own conversations, the last used first. Chats from other apps are skipped, so it may have to look further back. */
  async #list(most: number): Promise<Talk[]> {
    const found = new Map<string, Talk>();
    for await (const list of this.#pages()) {
      for (const s of list) {
        const id = nameOf(s);
        if (!id || found.has(id)) continue;
        const first = opening(String(s.preview || ''));
        found.set(id, {
          id,
          title: clean(
            String(s.title || first)
              .trim()
              .split('\n')[0],
            120,
          ),
          first: clean(first, 120),
          last: moment(s.last_active ?? s.started_at),
          current: id === this.#session,
        });
      }
      if (found.size >= most) break;
    }
    return [...found.values()].sort((a, b) => b.last - a.last).slice(0, most);
  }
  /** What was said, also the part that Hermes has shrunk since. The size counts only what it still reads. */
  async #read(id: string): Promise<TalkText> {
    const path = `/api/sessions/${encodeURIComponent(id)}/messages?inline_images=false&tool_preview_chars=200&order=latest&limit=500`;
    const rows = (r: any): any[] => (r.data ?? r.messages ?? r.items ?? []).slice(-500);
    const [all, now] = await Promise.all([
      this.#api<any>('GET', path + '&include_compacted=true'),
      this.#api<any>('GET', path),
    ]);
    const lines = linesOf(rows(all), id);
    let more = all.pagination?.has_more === true;
    for (let room = lines.reduce((n, l) => n + l.text.length, 0); room > 1_500_000; more = true)
      room -= lines.shift()!.text.length;
    const size = rows(now).reduce(
      (n: number, m) =>
        n +
        (Number(m.content_chars) || words(m.content).length) +
        (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0),
      0,
    );
    return { lines, size: Math.round(size / 4), more };
  }
  #up(): void {
    if (this.#store.state.links.hermes !== 'up') throw new Refused('Hermes is not connected right now.');
  }
  async talks(): Promise<Talk[]> {
    this.#up();
    return this.#list(200);
  }
  async talk(id: string): Promise<TalkText> {
    this.#up();
    try {
      return await this.#read(id);
    } catch (e) {
      if ((e as { status?: number }).status === 404) throw new Refused('Hermes no longer has that conversation.');
      throw e;
    }
  }
  /** Goes back to an earlier conversation. Nothing is sent until the next request. */
  async #back(id: string): Promise<void> {
    const free = (): void => {
      if (this.#runs.size) throw new Refused('Hermes is still working. Stop it first, or wait until it is done.');
    };
    free();
    if (id === this.#session) return;
    const { lines } = await this.talk(id);
    free();
    if (this.#going.has(id)) throw new Refused('That conversation is being deleted.');
    this.#choose(id);
    this.#store.restart(HERMES, BACK, lines);
    this.#show('idle', 'Ready for a request');
  }
  /** Deletes an earlier conversation in Hermes, for good. */
  async #forget(id: string): Promise<void> {
    if (this.#runs.size) throw new Refused('Hermes is still working. Stop it first, or wait until it is done.');
    if (id === this.#session) throw new Refused('You are in this conversation now. Go to another one first.');
    const remove = (part: string): Promise<unknown> =>
      this.#api('DELETE', `/api/sessions/${encodeURIComponent(part)}`).catch((e) => {
        if (e.status === 409) throw new Refused('Hermes is still busy with that conversation.');
        if (e.status === 405) throw new Refused('This Hermes is too old to delete a conversation from here.');
        if (e.status !== 404) throw e;
      });
    // One that an older Hermes shrunk is in several parts. The last is listed for all of them, and then the one before it.
    const part = async (): Promise<string> => {
      for await (const list of this.#pages())
        for (const s of list) if (nameOf(s) === id) return String(s.id ?? s.session_id);
      return '';
    };
    this.#going.add(id);
    try {
      const done = new Set<string>();
      for (let p = await part(); p; p = await part()) {
        if (done.has(p)) throw new Refused('Hermes did not delete that conversation. Its log may say why.');
        done.add(p);
        await remove(p);
      }
      if (!done.has(id)) await remove(id);
    } finally {
      this.#going.delete(id);
    }
  }
  async history(): Promise<void> {
    /* loaded when the link comes up */
  }
  /** What Hermes is signed in to, and what a server of your own has, such as Ollama. */
  async models(): Promise<Models> {
    this.#up();
    const r = await this.#api<any>('GET', '/api/model/options?include_unconfigured=0').catch((e) => {
      if (e.status !== 404) throw e;
      throw new Refused('This Hermes is too old to say which models it has. Update it to pick one here.');
    });
    const models = (r.providers ?? [])
      .filter((p: any) => p.authenticated !== false)
      .flatMap((p: any) =>
        (p.models ?? []).map((id: unknown) => ({
          provider: String(p.slug),
          maker: clean(p.name || p.slug, 80),
          id: String(id),
          name: clean(id, 120),
          variants: p.capabilities?.[String(id)]?.reasoning ? EFFORTS : [],
          price: null,
        })),
      )
      .slice(0, 500);
    const own = (r.providers ?? []).find((p: any) => p.is_current && p.is_user_defined)?.api_url;
    return { models, usual: { hermes: clean(r.model, 120) }, server: near(own) };
  }

  /** Shows how it stands. As long as it waits for an answer, that comes first, whatever else goes on beside it. */
  #show(status: 'idle' | 'working' | 'error', now: string): void {
    const h = this.#store.state.hermes;
    const [first] = this.#asks.values();
    h.ask = first?.ask ?? null;
    h.status = first ? 'needs' : status;
    h.now = clean(first ? this.#words(first.ask) : now, 400);
    this.#store.changed();
    this.#tell();
  }
  /** Hermes works on one request at a time, so the oldest is the one it is on. */
  #tell(): void {
    let first = true;
    const waiting: [string, string][] = [];
    for (const [id, sent] of this.#runs) {
      this.#store.onRun(
        id,
        [...this.#asks.values()].some((w) => w.run === id) ? 'needs' : first ? 'working' : 'queued',
        '',
      );
      if (!first && !sent.joined) waiting.push([id, shown(sent.text, sent.files)]);
      first = false;
    }
    this.#store.state.hermes.waiting = waits(waiting);
    this.#store.changed();
  }
  #over(id: string, how: CardStatus): void {
    this.#runs.delete(id);
    for (const [k, w] of this.#asks) if (w.run === id) this.#asks.delete(k);
    this.#store.onRun(id, how, '');
  }
  follow(ref: string, text: string): void {
    this.#earlier.set(ref, text);
  }
  /**
   * Requests from before a restart, the oldest first. What they said is already in the conversation, so only how they stand
   * is read, one after another: the first one that still runs is the one Hermes is on.
   */
  async #pickUp(earlier: [string, string][]): Promise<void> {
    for (const [id, text] of earlier) {
      const lost = (): void => this.#over(id, 'stopped');
      try {
        const run = await this.#api<Run>('GET', `/v1/runs/${encodeURIComponent(id)}`);
        if (run.status === 'unknown') await this.#release(id, run);
        else if (ENDED.has(run.status))
          this.#over(id, run.status === 'completed' ? 'done' : run.status === 'cancelled' ? 'stopped' : 'error');
        else {
          this.#sync(id, run);
          this.#follow(id, { text, files: [], joined: false, extra: this.#extra() }).catch(lost);
          this.#tell();
        }
      } catch (e) {
        if (((e as { status?: number }).status ?? 500) < 500) lost();
        else this.#earlier.set(id, text); // the next look asks again
      }
    }
  }
  async halt(id: string): Promise<void> {
    if (!this.#runs.has(id)) return this.#over(id, 'stopped');
    const path = `/v1/runs/${encodeURIComponent(id)}`;
    if (this.#first() !== id && (await this.#withdraw(id).catch(() => false))) return; // it was still waiting its turn
    await this.#api('POST', path + '/stop').catch((e) => {
      if (e.status !== 409) throw e;
    });
  }

  #first(): string | undefined {
    return this.#runs.keys().next().value;
  }
  /** Takes back a request that Hermes has not started on. Says no when it has. */
  async #withdraw(id: string): Promise<boolean> {
    const text = this.#runs.get(id)?.text ?? '';
    this.#unsaid.add(id); // the news that it ended can be here before the answer
    try {
      await this.#api('POST', `/v1/runs/${encodeURIComponent(id)}/cancel`);
    } catch (e) {
      this.#unsaid.delete(id);
      if ((e as { status?: number }).status === 409) return false;
      throw e;
    }
    this.#store.line(HERMES, 'note', `Taken back before Hermes read it: ${clean(text.trim().split('\n')[0], 200)}`);
    this.#over(id, 'stopped');
    this.#tell();
    return true;
  }

  /** Follows one request to its end, also when Hermes restarts in the middle of it. */
  async #follow(id: string, sent: Asked, again = true): Promise<void> {
    this.#runs.set(id, sent);
    const session = this.#session;
    let end = '';
    let heard = Date.now();
    try {
      while (!end && !this.#abort.signal.aborted && Date.now() - heard < 180_000) {
        try {
          const r = await this.#fetch(
            'GET',
            `/v1/runs/${encodeURIComponent(id)}/events`,
            undefined,
            { accept: 'text/event-stream' },
            0,
          );
          if (r.ok)
            try {
              for await (const { event, data } of sse(r)) {
                heard = Date.now();
                let e: any;
                try {
                  e = JSON.parse(data);
                } catch {
                  continue;
                }
                const type = String(e.event ?? event);
                end =
                  type === 'run.failed' && LOCKED.test(String(e.error?.message ?? e.error))
                    ? 'locked'
                    : this.#apply(id, type, e) || end;
                if (end) break;
              }
            } finally {
              heard = Date.now();
            }
          if (!end) {
            const run = await this.#api<Run>('GET', `/v1/runs/${encodeURIComponent(id)}`);
            heard = Date.now();
            if (run.status === 'unknown') {
              await this.#release(id, run);
              end = 'lost';
            } else if (ENDED.has(run.status)) end = this.#apply(id, `run.${run.status}`, run);
            else this.#sync(id, run);
          }
        } catch (e) {
          const status = (e as { status?: number }).status ?? 0;
          if (this.#abort.signal.aborted || (status && status < 500)) throw e;
          this.#show('working', 'Waiting for Hermes to come back');
        }
        if (!end) await new Promise((ok) => setTimeout(ok, 1500));
      }
      if (end === 'locked') await this.#move(id, sent, session, again);
      else if (!end && !this.#abort.signal.aborted) {
        this.#over(id, 'error');
        this.#show('error', 'Lost track of what Hermes is doing');
      }
    } catch (e) {
      if (!this.#abort.signal.aborted) {
        console.error('Hermes run:', (e as Error).message);
        this.#over(id, 'error');
        this.#show('error', 'Lost the connection to Hermes');
      }
    } finally {
      this.#runs.delete(id);
      this.#unsaid.delete(id);
      this.#tell();
    }
  }
  /** After a restart Hermes cannot know how far a reply got, and locks the conversation until someone accepts that it is lost. This accepts it; nothing runs again. */
  async #release(id: string, run: Run): Promise<void> {
    await this.#api('POST', `/v1/runs/${encodeURIComponent(id)}/resolve-unknown`, {
      admission_id: run.admission_id,
      execution_generation: run.execution_generation,
    }).catch((e) => console.error('Hermes run:', (e as Error).message));
    this.#store.line(
      HERMES,
      'note',
      'Hermes restarted in the middle of this, so its reply is lost. It may have done part of the work, so check before asking again.',
    );
    this.#over(id, 'stopped');
    this.#finish('idle', 'Ready for a request', id);
  }
  /** The conversation is locked by a reply lost before this app started, so its run is not known here. Goes on in a new conversation. */
  async #move(id: string, sent: Asked, session: string, again: boolean): Promise<void> {
    if (this.#session === session) {
      this.#choose(`booth-${randomUUID()}`);
      this.#store.line(
        HERMES,
        'note',
        'Hermes restarted during an earlier reply and locked that conversation. This is a new one: Hermes does not see the messages above.',
      );
    }
    // Ask again only once Hermes confirms that the refused request will never run.
    const withdrawn =
      again &&
      (await this.#api('POST', `/v1/runs/${encodeURIComponent(id)}/cancel`).then(
        () => true,
        () => false,
      ));
    if (!withdrawn) {
      this.#store.line(HERMES, 'error', 'Hermes did not take that request. Please send it again.');
      this.#over(id, 'error');
      return this.#finish('error', 'Please send that again', id);
    }
    const run = await this.#submit(sent, 'queue');
    this.#store.onRun(id, 'queued', run.run_id);
    void this.#follow(run.run_id, sent, false);
  }
  #apply(id: string, type: string, e: any): string {
    const say = (kind: 'agent' | 'tool' | 'note' | 'error', text: unknown, ref = ''): void =>
      this.#store.line(HERMES, kind, clean(text, LONG), Date.now(), ref);
    const step = typeof e.tool_call_id === 'string' && e.tool_call_id.length <= 200 ? e.tool_call_id : '';
    // Hermes suggests commands that only work in its own apps.
    const full = (text: unknown): void => {
      if (/\bsession with \/new\b/.test(String(text)))
        say(
          'note',
          'Here, press New conversation or send /new. Then ask again: Hermes will not see what was said before.',
        );
    };
    switch (type) {
      case 'tool.started': {
        const text = clean(
          `Using ${String(e.tool ?? 'a tool').replaceAll('_', ' ')}${e.preview ? `: ${String(e.preview).split('\n')[0]}` : ''}`,
          300,
        );
        if (step) {
          this.#steps.delete(step);
          this.#steps.set(step, { session: this.#session, start: null });
          if (this.#steps.size > 300) this.#steps.delete(this.#steps.keys().next().value!);
        }
        say('tool', text, step);
        this.#show('working', text);
        break;
      }
      case 'tool.completed':
        {
          const s = this.#steps.get(step);
          if (s) s.start = String(e.preview ?? '').slice(0, 1000);
        }
        if (e.error) say('error', clean(e.preview, 400) || 'That did not work', this.#steps.has(step) ? step : '');
        this.#show('working', 'Thinking');
        break;
      case 'message.interim':
        say('agent', e.text);
        break;
      case 'subagent.start':
        say('note', 'Helper started');
        break;
      case 'subagent.complete':
        say('note', `Helper finished${e.summary ? `: ${clean(e.summary, 300)}` : ''}`);
        break;
      case 'approval.request':
      case 'clarify.request':
        void this.#asked(id, type.startsWith('clarify') ? { ...e, kind: 'clarify' } : e);
        break;
      case 'approval.responded':
      case 'approval.resolved':
      case 'approval.settled':
      case 'clarify.settled':
        this.#settled(id, String(e.prompt_id ?? e.request_id ?? ''));
        break;
      case 'run.completed': {
        const n = Number(e.usage?.total_tokens ?? 0);
        this.#store.state.hermes.tokens += Number.isFinite(n) ? n : 0;
        say('agent', e.output);
        full(e.output);
        this.#over(id, 'done');
        this.#store.state.hermes.finished++;
        this.#finish('idle', 'Ready for a request', id);
        return 'completed';
      }
      case 'run.failed':
      case 'run.interrupted': {
        const text =
          clean(typeof e.error === 'string' ? e.error : e.error?.message, 400) || 'Hermes stopped with an error';
        say('error', text);
        full(text);
        this.#over(id, 'error');
        this.#finish('error', text, id);
        return 'failed';
      }
      case 'run.cancelled':
        if (!this.#unsaid.has(id)) say('note', 'Stopped');
        this.#over(id, 'stopped');
        this.#finish('idle', 'Ready for a request', id);
        return 'cancelled';
    }
    return '';
  }
  #finish(status: 'idle' | 'error', now: string, id: string): void {
    if ([...this.#runs.keys()].some((r) => r !== id)) this.#show('working', 'Thinking');
    else this.#show(status, now);
  }
  // ------------------------------------------------------------ what it asks
  #words(a: Ask): string {
    return a.kind === 'question' ? `Asks: ${a.title}` : `${a.title}: ${a.detail[0] ?? ''}`;
  }
  /** Hermes names what it waits for. An older one leaves that to the run, which is only clear while there is just one. */
  async #asked(run: string, c: Control): Promise<void> {
    if (!c.prompt_id && !c.request_id)
      try {
        const { pending_controls: list = [] } = await this.#api<Run>('GET', `/v1/runs/${encodeURIComponent(run)}`);
        const fresh = list.filter((x) => !this.#asks.has(String(x.prompt_id ?? x.request_id)));
        if (fresh.length === 1) c = { ...c, ...fresh[0] };
      } catch {
        /* it can still be answered when it is the only one */
      }
    if (this.#runs.has(run)) this.#wait(run, c);
  }
  #wait(run: string, c: Control): void {
    const id = String(c.prompt_id ?? c.request_id ?? '');
    if (id && this.#asks.has(id)) return;
    const open = id ? null : [...this.#asks.values()].find((w) => w.run === run && !w.known);
    if (open) {
      // without an ID, an answer goes to whatever Hermes waits for by then
      const now = c.kind === 'clarify' ? this.#question('', c) : this.#approval('', c);
      const same = (['title', 'detail', 'changes'] as const).every(
        (k) => JSON.stringify(now[k]) === JSON.stringify(open.ask[k]),
      );
      if (!same && !open.ask.locked) {
        open.ask.locked =
          'Hermes has asked for something else since, and does not say which of the two an answer is for. Answer it in Hermes.';
        this.#show('working', 'Thinking');
      }
      return;
    }
    const key = id || `${run}.${++this.#nameless}`; // so an answer that comes late never counts for the next one
    const ask = c.kind === 'clarify' ? this.#question(key, c) : this.#approval(key, c);
    this.#asks.set(key, { run, generation: c.execution_generation, known: !!id, ask });
    this.#store.line(HERMES, 'note', this.#words(ask));
    this.#show('working', 'Thinking');
  }
  #approval(id: string, c: Control): Ask {
    let room = MOST_ASKED;
    let whole = true;
    const detail: string[] = [];
    const put = (label: string, v: unknown): void => {
      if (typeof v !== 'string' || !v.trim()) return;
      const e = exact(v, room);
      whole &&= e.whole;
      room -= e.text.length;
      detail.push(label + e.text);
    };
    put('', c.command || c.preview || c.description || c.tool);
    if (c.command) put('', c.description);
    put('Why it asks: ', c.why);
    put('Runs on: ', c.runs_on);
    for (const j of c.jobs ?? []) put('', `${j.name ?? 'Job'}: ${j.summary ?? ''}`);
    const changes: Ask['changes'] = [];
    if (typeof c.file_diff?.diff === 'string') {
      const { path, diff, partial } = c.file_diff;
      const e = exact(diff.slice(Math.max(0, diff.search(/^@@ /m))), MOST_CHANGED);
      whole &&= e.whole && !partial;
      changes.push({ file: exact(path, 1000).text, patch: e.text });
    }
    const locked = c.jobs?.length
      ? 'This has several parts to choose from. That only works in Hermes itself.'
      : whole
        ? ''
        : 'This is too long to show here in full. Read it in Hermes, and approve it there.';
    return {
      id,
      kind: 'permission',
      title: 'Wants your approval',
      detail,
      changes,
      fields: [],
      locked,
      until: moment(c.deadline_at),
    };
  }
  #question(id: string, c: Control): Ask {
    const choices = (Array.isArray(c.choices) ? c.choices : []).slice(0, 30).map(String);
    const title = clean(c.question, 600) || 'Has a question for you';
    const field: Field = {
      key: 'answer',
      label: title,
      hint: title,
      type: !choices.length ? 'text' : c.multi_select ? 'many' : 'one',
      required: true,
      free: choices.length > 0 && !c.multi_select,
      options: choices.map((v) => ({ value: v, label: clean(v, 300), hint: '' })),
    };
    return {
      id,
      kind: 'question',
      title,
      detail: [],
      changes: [],
      fields: [field],
      locked: '',
      until: moment(c.deadline_at),
    };
  }
  /** Answered here, somewhere else, or too late. */
  #settled(run: string, id: string): void {
    for (const [k, w] of this.#asks) if (w.run === run && (!id || k === id || !w.known)) this.#asks.delete(k);
    if (!id) void this.#look(run);
    this.#show('working', 'Thinking');
  }
  /** Compares with what the run says it waits for, in case news about that was missed. An older Hermes only tells the last approval. */
  #sync(run: string, r: Run): void {
    const list = r.pending_controls ?? (r.approval ? [r.approval] : r.status === 'running' ? [] : null);
    if (!Array.isArray(list)) return;
    const ids = new Set(list.map((c) => String(c.prompt_id ?? c.request_id)));
    for (const [k, w] of this.#asks) if (w.run === run && w.known && !ids.has(k)) this.#settled(run, k);
    for (const c of list) this.#wait(run, c);
  }
  async #look(run: string): Promise<void> {
    try {
      const r = await this.#api<Run>('GET', `/v1/runs/${encodeURIComponent(run)}`);
      if (this.#runs.has(run)) this.#sync(run, r);
    } catch {
      /* the next check tries again */
    }
  }
  /** Sends exactly these fields, because Hermes refuses an answer with anything else in it. */
  async #answer(id: string, what: 'approval' | 'clarify', answer: Record<string, string>): Promise<void> {
    const w = this.#asks.get(id);
    if (!w) throw new Refused('That question has already been answered.');
    await this.#api('POST', `/v1/runs/${encodeURIComponent(w.run)}/${what}`, {
      ...(w.known ? { request_id: id } : {}),
      ...(w.generation === undefined ? {} : { execution_generation: w.generation }),
      ...answer,
    }).catch((e) => {
      if (e.status !== 409) throw e;
      this.#asks.delete(id);
      this.#show('working', 'Thinking');
      void this.#look(w.run);
      throw new Refused('Hermes no longer waits for that. It may have been answered elsewhere, or too late.');
    });
    this.#asks.delete(id);
  }

  /** Reads what a step printed from the conversation. Until Hermes has written it there, only the start of it is known. */
  async output(_: string, ref: string): Promise<string> {
    const [, talk, row] = ref.match(/^(booth-[\w-]{1,80})\/(\d{1,15})$/) ?? [];
    if (talk) {
      // a step from the history
      try {
        const r = await this.#api<any>('GET', `/api/sessions/${encodeURIComponent(talk)}/messages/${row}`);
        if (r.data?.role === 'tool') return unwrap(words(r.data.content) || r.data.content) || 'It printed nothing.';
      } catch {
        /* said below */
      }
      throw new Refused('Hermes no longer has what this printed.');
    }
    const s = this.#steps.get(ref);
    if (!s) throw new Refused('That step is no longer there.');
    if (s.start === null && this.#runs.size) throw new Refused('Still running. Open this again when it is done.');
    try {
      const r = await this.#api<any>(
        'GET',
        `/api/sessions/${encodeURIComponent(s.session)}/messages?inline_images=false&order=latest&limit=200`,
      );
      const m = (r.data ?? r.messages ?? r.items ?? []).find((x: any) => x.role === 'tool' && x.tool_call_id === ref);
      if (m?.content) return unwrap(m.content) || 'It printed nothing.';
    } catch {
      /* the start will do */
    }
    if (s.start === null) return 'Hermes did not say what this printed.';
    return s.start
      ? `${unwrap(s.start)}${s.start.length >= 500 ? '\n\n[ Hermes only passed on the start of this so far ]' : ''}`
      : 'It printed nothing.';
  }

  /** Returns the ID of the request, or nothing when it only adds to the one Hermes is on. */
  async send(text: string, when: 'now' | 'next', files: Sent[] = []): Promise<string> {
    this.#up();
    const pdf = files.find((f) => f.uri.startsWith('data:application/pdf'));
    if (pdf)
      throw new Refused(`Hermes does not take PDFs from here. Give "${clean(pdf.name, 80)}" to OpenCode instead.`);
    if (files.reduce((n, f) => n + f.uri.length, 0) > MOST_BODY)
      throw new Refused('Those files are too large together for Hermes.');
    const busy = this.#runs.size > 0;
    // What is added to a running request has to say the same about models, or Hermes lets it wait its turn.
    const now = when === 'now' ? this.#runs.get(this.#first() ?? '') : undefined;
    const sent: Asked = { text, files, joined: false, extra: now?.extra ?? this.#extra() };
    const run = await this.#submit(sent, when === 'now' ? 'steer' : 'queue');
    // Hermes says where it ended up: a request with pictures waits its turn, also when it was meant for now.
    sent.joined = when === 'now' && busy && (run.delivery ?? 'steered') === 'steered';
    this.#store.line(HERMES, 'you', shown(text, files));
    void this.#follow(run.run_id, sent);
    this.#show('working', 'Thinking');
    return sent.joined ? '' : run.run_id;
  }
  #extra(): Extra {
    const { places, links, repos } = this.#store.state;
    const m = places.hermes;
    const instructions = links.opencode === 'off' ? '' : handOver(places, repos);
    return {
      ...(m && { model: m.id, provider: m.provider }),
      ...(m?.variant && { model_options: { reasoning_effort: m.variant } }),
      ...(instructions && { instructions }),
    };
  }
  #submit(sent: Asked, how: 'steer' | 'queue'): Promise<Run> {
    return this.#api<Run>(
      'POST',
      '/v1/runs',
      { input: input(sent), session_id: this.#session, if_busy: how, ...sent.extra },
      { 'idempotency-key': randomUUID() },
    );
  }
  async act(a: Action): Promise<string | void> {
    if (a.type === 'say') {
      if (COMMAND.test(a.text))
        throw new Refused(
          'Hermes does not take its own commands from here. To start over, send /new or press New conversation.',
        );
      return this.send(a.text, a.when, a.files);
    }
    this.#up();
    if (a.type === 'continue') return this.#back(a.talk);
    if (a.type === 'forget') return this.#forget(a.talk);
    if (a.type === 'new') {
      if (this.#runs.size) throw new Refused('Hermes is still working. Stop it first, or wait until it is done.');
      this.#fresh();
      this.#show('idle', 'Ready for a request');
      return;
    }
    if (a.type === 'seen') {
      if (this.#store.state.hermes.status === 'error') this.#show('idle', 'Ready for a request');
      return;
    }
    if (a.type === 'unsay') {
      const sent = this.#runs.get(a.message);
      if (!sent || sent.joined || this.#first() === a.message || !(await this.#withdraw(a.message)))
        throw new Refused('Hermes has already started on that message.');
      return shown(sent.text, sent.files);
    }
    if (a.type === 'stop') {
      let wrong: unknown;
      for (const id of this.#runs.keys())
        await this.#api('POST', `/v1/runs/${encodeURIComponent(id)}/stop`).catch((e) => {
          if (e.status !== 409) wrong ??= e; // the others still have to hear it
        });
      if (wrong) throw wrong;
      return;
    }
    if (a.type === 'approve' || a.type === 'deny' || a.type === 'reply') {
      const ask = this.#asks.get(a.ask)?.ask;
      if (!ask) throw new Refused('That question has already been answered.');
      if (ask.locked && a.type !== 'deny') throw new Refused(ask.locked);
      let said = '';
      if (ask.kind === 'question') {
        if (a.type === 'approve') throw new Refused('That needs an answer.');
        const given = a.type === 'reply' ? a.answer.answer : '';
        if (a.type === 'reply' && (given === undefined || given === ''))
          throw new Refused('Write or pick an answer first.');
        await this.#answer(a.ask, 'clarify', { answer: Array.isArray(given) ? JSON.stringify(given) : String(given) });
        said = a.type === 'deny' ? 'Skipped' : `Answered: ${Array.isArray(given) ? given.join(', ') : given}`; // an empty answer means: skip this
      } else {
        if (a.type === 'reply') throw new Refused('That needs a yes or no.');
        await this.#answer(a.ask, 'approval', { choice: a.type === 'approve' ? 'once' : 'deny' });
        said = a.type === 'approve' ? 'Approved' : 'Denied';
      }
      this.#store.line(HERMES, 'note', said);
      this.#show('working', 'Thinking');
      return;
    }
    throw new Refused('Hermes cannot do that.');
  }
}
