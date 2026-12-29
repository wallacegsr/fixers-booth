// Talks to Hermes through its documented runs API. Fixer's Booth keeps one Hermes conversation
// of its own; chats from other apps belong to those apps and are not shown here.
import { randomUUID } from 'node:crypto';
import type { Config } from './config.ts';
import { sse } from './sse.ts';
import { LONG, Refused, clean, printed, type Action, type Backend, type CardStatus, type Line, type Store, type Talk, type TalkText } from './store.ts';

interface Run { run_id: string; status: string; output?: string; error?: unknown; usage?: { total_tokens?: number }; pending_controls?: { prompt_id?: string; request_id?: string; execution_generation?: number }[]; delivery?: string; admission_id?: string; execution_generation?: number }
// Hermes makes its own key on its first start and prefers it to the one in its environment.
const KEY = "Hermes did not accept HERMES_KEY. If API_SERVER_KEY has the same value in the Hermes service, Hermes is using an older key of its own: remove the API_SERVER_KEY line from /opt/data/.env in the Hermes container, then restart Hermes.";
const ENDED = new Set(['completed', 'failed', 'cancelled', 'interrupted']);
const LOCKED = /\bunknown_execution\b/;
/** Hermes only knows its slash commands in its own apps. Over the API they would reach the model as ordinary text. */
const COMMAND = /^\s*\/(?:[a-z][a-z_-]*\s*$|(?:compress|model|personality|title|resume)\s)/i;
export const HERMES = 'hermes';
export const NEW = 'New conversation. Hermes does not see what was said before. That is still in its own history.';
export const BACK = 'You are back in this conversation. Hermes sees what was said above.';
/** The conversations that this app started. Everything else in Hermes is none of its business. */
export const TALK = /^booth-[\w-]{1,80}$/;
/** When Hermes shrinks a long conversation, it goes on under another ID. The first one keeps working, so that is the one to use. */
const nameOf = (s: any): string => [s._lineage_root_id, s.id, s.session_id].map(String).find((id) => TALK.test(id)) ?? '';
const moment = (v: unknown): number => { const n = Number(v); return n > 0 ? (n < 1e12 ? n * 1000 : n) : 0; };
const words = (v: unknown): string => (typeof v === 'string' ? v : Array.isArray(v) ? v.map((p) => (typeof p === 'string' ? p : p?.text ?? '')).filter(Boolean).join('\n') : '');
const parse = (v: unknown): any => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };
/** Turns saved messages into what the activity window shows. A step can be opened when its output was saved. */
function linesOf(list: any[], talk: string): Line[] {
  const lines: Line[] = []; const printedIn = new Map<string, number>(); for (const m of list) if (m.role === 'tool' && m.tool_call_id && Number.isInteger(m.id)) printedIn.set(m.tool_call_id, m.id);
  for (const m of list) {
    if (m.display_kind === 'hidden' || (m.role !== 'user' && m.role !== 'assistant')) continue; const t = moment(m.timestamp); const text = clean(words(m.content), LONG).trim(); if (text) lines.push({ t, kind: m.role === 'user' ? 'you' : 'agent', text });
    const calls = parse(m.tool_calls); if (Array.isArray(calls)) for (const c of calls) {
      const given = parse(c?.function?.arguments) ?? {}; const about = [given.command, given.path, given.query, given.url, given.pattern, ...Object.values(given)].find((v) => typeof v === 'string' && v.trim()) as string | undefined; const row = printedIn.get(c?.id);
      lines.push({ t, kind: 'tool', text: clean(`Using ${String(c?.function?.name ?? 'a tool').replaceAll('_', ' ')}${about ? `: ${about.trim().split('\n')[0]}` : ''}`, 300), ...(row === undefined ? {} : { ref: `${talk}/${row}` }) });
    }
  }
  return lines;
}
/** Hermes wraps what a command printed in JSON. */
function unwrap(content: unknown): string {
  let v = content; if (typeof v === 'string') try { v = JSON.parse(v); } catch { return printed(content as string); } if (!v || typeof v !== 'object') return printed(String(content ?? ''));
  const o = v as Record<string, unknown>; if (typeof o.output !== 'string') return printed(JSON.stringify(v, null, 2));
  return printed([o.output.trimEnd(), o.error ? String(o.error) : '', o.exit_code ? `Exit code: ${String(o.exit_code)}` : ''].filter(Boolean).join('\n'));
}

export class HermesLink implements Backend {
  #config: Config; #store: Store; #abort = new AbortController(); #timer: NodeJS.Timeout | null = null;
  #said = ''; #session = ''; #runs = new Set<string>(); #generation = new Map<string, number>(); #asking = ''; #stopped = new Set<string>(); #earlier = new Map<string, string>();
  /** Steps that can be opened: the conversation they are in and, once they are done, how their output starts. */
  #steps = new Map<string, { session: string; start: string | null }>();

  constructor(config: Config, store: Store) { this.#config = config; this.#store = store; }
  start(): void { this.#store.state.links.hermes = 'down'; void this.#check(); this.#timer = setInterval(() => void this.#check(), 20_000); }
  stop(): void { this.#abort.abort(); if (this.#timer) clearInterval(this.#timer); }

  #fetch(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, timeout = 15_000): Promise<Response> {
    const signals = timeout ? [this.#abort.signal, AbortSignal.timeout(timeout)] : [this.#abort.signal];
    return fetch(this.#config.hermes.url + path, { method, headers: { authorization: `Bearer ${this.#config.hermes.key}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error', signal: AbortSignal.any(signals) });
  }
  async #api<T = any>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
    const r = await this.#fetch(method, path, body, headers); const text = await r.text();
    if (!r.ok) { const e = new Error(`Hermes answered ${r.status} to ${method} ${path.split('?')[0]}`) as Error & { status?: number }; e.status = r.status; throw e; }
    return (text ? JSON.parse(text) : null) as T;
  }

  /** Logs a change in the connection once, not on every try. */
  #say(text: string): void { if (text !== this.#said) { this.#said = text; console.log(text); } }
  async #check(): Promise<void> {
    const links = this.#store.state.links; const was = links.hermes;
    try {
      const { features = {} } = await this.#api<{ features?: Record<string, boolean> }>('GET', '/v1/capabilities');
      if (!features.run_submission || !features.run_events_sse) throw new Error('this Hermes version has no runs API');
      if (!this.#session) await this.#resume(); links.hermes = 'up'; this.#say('Hermes is connected.'); for (const [id, text] of this.#earlier) { this.#earlier.delete(id); void this.#pickUp(id, text); }
    } catch (e) { this.#say((e as { status?: number }).status === 401 ? KEY : `Hermes is not reachable: ${(e as Error).message}`); links.hermes = 'down'; }
    if (was !== links.hermes) this.#store.changed();
  }
  #open(session: string): void { this.#session = session; if (this.#config.hermes.page) { this.#store.state.pages.hermes = `${this.#config.hermes.page}/#/${encodeURIComponent(session)}`; this.#store.changed(); } }
  /** Picks up its last conversation, so a restart does not lose the thread. */
  async #resume(): Promise<void> {
    let found = ''; try { found = (await this.#list(1))[0]?.id ?? ''; } catch { /* start a new one */ }
    this.#open(found || `booth-${randomUUID()}`); if (!found) return;
    try { this.#store.setLines(HERMES, (await this.#read(found)).lines); } catch { /* the conversation still continues, just without its history on screen */ }
  }
  /** Its own conversations, the last used first. Chats from other apps are skipped, so it may have to look further back. */
  async #list(most: number): Promise<Talk[]> {
    const found = new Map<string, Talk>();
    for (let from = 0; from < 1000 && found.size < most; from += 200) {
      const r = await this.#api<any>('GET', `/api/sessions?limit=200&offset=${from}`); const list: any[] = r.data ?? r.sessions ?? r.items ?? [];
      for (const s of list) { const id = nameOf(s); if (id && !found.has(id)) found.set(id, { id, title: clean(String(s.title || s.preview || '').trim().split('\n')[0], 120), last: moment(s.last_active ?? s.started_at), current: id === this.#session }); } if (!r.has_more || !list.length) break;
    }
    return [...found.values()].sort((a, b) => b.last - a.last).slice(0, most);
  }
  /** What was said, also the part that Hermes has shrunk since. The size counts only what it still reads. */
  async #read(id: string): Promise<TalkText> {
    const path = `/api/sessions/${encodeURIComponent(id)}/messages?inline_images=false&tool_preview_chars=200&order=latest&limit=500`; const rows = (r: any): any[] => (r.data ?? r.messages ?? r.items ?? []).slice(-500);
    const [all, now] = await Promise.all([this.#api<any>('GET', path + '&include_compacted=true'), this.#api<any>('GET', path)]); const lines = linesOf(rows(all), id); let more = all.pagination?.has_more === true;
    for (let room = lines.reduce((n, l) => n + l.text.length, 0); room > 1_500_000; more = true) room -= lines.shift()!.text.length;
    const size = rows(now).reduce((n: number, m) => n + (Number(m.content_chars) || words(m.content).length) + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 0); return { lines, size: Math.round(size / 4), more };
  }
  #up(): void { if (this.#store.state.links.hermes !== 'up') throw new Refused('Hermes is not connected right now.'); }
  async talks(): Promise<Talk[]> { this.#up(); return this.#list(200); }
  async talk(id: string): Promise<TalkText> { this.#up(); try { return await this.#read(id); } catch (e) { if ((e as { status?: number }).status === 404) throw new Refused('Hermes no longer has that conversation.'); throw e; } }
  /** Goes back to an earlier conversation. Nothing is sent until the next request. */
  async #back(id: string): Promise<void> {
    const free = (): void => { if (this.#runs.size) throw new Refused('Hermes is still working. Stop it first, or wait until it is done.'); }; free(); if (id === this.#session) return;
    const { lines } = await this.talk(id); free(); this.#open(id); this.#store.restart(HERMES, BACK, lines); this.#show('idle', 'Ready for a request');
  }
  async history(): Promise<void> { /* loaded when the link comes up */ }

  #show(status: 'idle' | 'working' | 'needs' | 'error', now: string): void { const h = this.#store.state.hermes; h.status = status; h.now = clean(now, 400); if (status !== 'needs') h.ask = null; this.#store.changed(); this.#tell(); }
  /** Hermes works on one request at a time, so the oldest is the one it is on. */
  #tell(): void { let first = true; for (const id of this.#runs) { this.#store.onRun(id, this.#store.state.hermes.status === 'needs' && id === this.#asking ? 'needs' : first ? 'working' : 'queued', ''); first = false; } }
  #over(id: string, how: CardStatus): void { this.#runs.delete(id); this.#store.onRun(id, how, ''); }
  follow(ref: string, text: string): void { this.#earlier.set(ref, text); }
  /** A request from before a restart. What it said is already in the conversation, so only how it stands is read. */
  async #pickUp(id: string, text: string): Promise<void> {
    try {
      const run = await this.#api<Run>('GET', `/v1/runs/${encodeURIComponent(id)}`); if (run.status === 'unknown') return await this.#release(id, run);
      if (ENDED.has(run.status)) return this.#over(id, run.status === 'completed' ? 'done' : run.status === 'cancelled' ? 'stopped' : 'error'); await this.#follow(id, text);
    } catch { this.#over(id, 'stopped'); }
  }
  async halt(id: string): Promise<void> {
    if (!this.#runs.has(id)) return this.#over(id, 'stopped'); const path = `/v1/runs/${encodeURIComponent(id)}`;
    if ([...this.#runs][0] !== id && await this.#api('POST', path + '/cancel').then(() => true, () => false)) return this.#over(id, 'stopped'); // it was still waiting its turn
    this.#stopped.add(id); await this.#api('POST', path + '/stop').catch((e) => { this.#stopped.delete(id); if (e.status !== 409) throw e; });
  }

  /** Follows one request to its end, also when Hermes restarts in the middle of it. */
  async #follow(id: string, text: string, again = true): Promise<void> {
    this.#runs.add(id); const session = this.#session; let end = ''; let heard = Date.now();
    try {
      while (!end && !this.#abort.signal.aborted && Date.now() - heard < 180_000) {
        try {
          const r = await this.#fetch('GET', `/v1/runs/${encodeURIComponent(id)}/events`, undefined, { accept: 'text/event-stream' }, 0);
          if (r.ok) for await (const { event, data } of sse(r)) {
            heard = Date.now(); let e: any; try { e = JSON.parse(data); } catch { continue; } const type = String(e.event ?? event);
            end = type === 'run.failed' && LOCKED.test(String(e.error?.message ?? e.error)) ? 'locked' : this.#apply(id, type, e) || end; if (end) break;
          }
          if (!end) { const run = await this.#api<Run>('GET', `/v1/runs/${encodeURIComponent(id)}`); heard = Date.now(); if (run.status === 'unknown') { await this.#release(id, run); end = 'lost'; } else if (ENDED.has(run.status)) end = this.#apply(id, `run.${run.status}`, run); }
        } catch (e) { const status = (e as { status?: number }).status ?? 0; if (this.#abort.signal.aborted || (status && status < 500)) throw e; this.#show('working', 'Waiting for Hermes to come back'); }
        if (!end) await new Promise((ok) => setTimeout(ok, 1500));
      }
      if (end === 'locked') await this.#move(id, text, session, again); else if (!end && !this.#abort.signal.aborted) { this.#over(id, 'error'); this.#show('error', 'Lost track of what Hermes is doing'); }
    } catch (e) { if (!this.#abort.signal.aborted) { console.error('Hermes run:', (e as Error).message); this.#over(id, 'error'); this.#show('error', 'Lost the connection to Hermes'); } } finally { this.#runs.delete(id); this.#stopped.delete(id); this.#generation.delete(id); this.#tell(); }
  }
  /** After a restart Hermes cannot know how far a reply got, and locks the conversation until someone accepts that it is lost. This accepts it; nothing runs again. */
  async #release(id: string, run: Run): Promise<void> {
    await this.#api('POST', `/v1/runs/${encodeURIComponent(id)}/resolve-unknown`, { admission_id: run.admission_id, execution_generation: run.execution_generation }).catch((e) => console.error('Hermes run:', (e as Error).message));
    this.#store.line(HERMES, 'note', 'Hermes restarted in the middle of this, so its reply is lost. It may have done part of the work, so check before asking again.'); this.#over(id, 'stopped'); this.#finish('idle', 'Ready for a request', id);
  }
  /** The conversation is locked by a reply lost before this app started, so its run is not known here. Goes on in a new conversation. */
  async #move(id: string, text: string, session: string, again: boolean): Promise<void> {
    if (this.#session === session) { this.#open(`booth-${randomUUID()}`); this.#store.line(HERMES, 'note', 'Hermes restarted during an earlier reply and locked that conversation. This is a new one: Hermes does not see the messages above.'); }
    // Ask again only once Hermes confirms that the refused request will never run.
    const withdrawn = again && await this.#api('POST', `/v1/runs/${encodeURIComponent(id)}/cancel`).then(() => true, () => false);
    if (!withdrawn) { this.#store.line(HERMES, 'error', 'Hermes did not take that request. Please send it again.'); this.#over(id, 'error'); return this.#finish('error', 'Please send that again', id); }
    const run = await this.#api<Run>('POST', '/v1/runs', { input: text, session_id: this.#session, if_busy: 'queue' }, { 'idempotency-key': randomUUID() }); this.#store.onRun(id, 'queued', run.run_id); void this.#follow(run.run_id, text, false);
  }
  #apply(id: string, type: string, e: any): string {
    const say = (kind: 'agent' | 'tool' | 'note' | 'error', text: unknown, ref = ''): void => this.#store.line(HERMES, kind, clean(text), Date.now(), ref); const step = typeof e.tool_call_id === 'string' && e.tool_call_id.length <= 200 ? e.tool_call_id : '';
    // Hermes suggests commands that only work in its own apps.
    const full = (text: unknown): void => { if (/\bsession with \/new\b/.test(String(text))) say('note', 'Here, press New conversation or send /new. Then ask again: Hermes will not see what was said before.'); };
    switch (type) {
      case 'tool.started': { const text = clean(`Using ${String(e.tool ?? 'a tool').replaceAll('_', ' ')}${e.preview ? `: ${String(e.preview).split('\n')[0]}` : ''}`, 300); if (step) { this.#steps.delete(step); this.#steps.set(step, { session: this.#session, start: null }); if (this.#steps.size > 300) this.#steps.delete(this.#steps.keys().next().value!); } say('tool', text, step); this.#show('working', text); break; }
      case 'tool.completed': { const s = this.#steps.get(step); if (s) s.start = String(e.preview ?? '').slice(0, 1000); } if (e.error) say('error', clean(e.preview, 400) || 'That did not work'); this.#show('working', 'Thinking'); break;
      case 'message.interim': say('agent', e.text); break;
      case 'subagent.start': say('note', 'Helper started'); break;
      case 'subagent.complete': say('note', `Helper finished${e.summary ? `: ${clean(e.summary, 300)}` : ''}`); break;
      case 'approval.request': void this.#approval(id, e); break;
      case 'approval.responded': case 'approval.resolved': this.#show('working', 'Thinking'); break;
      case 'run.completed': { const n = Number(e.usage?.total_tokens ?? 0); this.#store.state.hermes.tokens += Number.isFinite(n) ? n : 0; say('agent', e.output); full(e.output); this.#over(id, 'done'); this.#finish('idle', 'Ready for a request', id); return 'completed'; }
      case 'run.failed': case 'run.interrupted': { const text = clean(typeof e.error === 'string' ? e.error : e.error?.message, 400) || 'Hermes stopped with an error'; say('error', text); full(text); this.#over(id, 'error'); this.#finish('error', text, id); return 'failed'; }
      case 'run.cancelled': say('note', 'Stopped'); this.#over(id, 'stopped'); this.#finish('idle', 'Ready for a request', id); return 'cancelled';
    }
    return '';
  }
  #finish(status: 'idle' | 'error', now: string, id: string): void { if ([...this.#runs].some((r) => r !== id)) this.#show('working', 'Thinking'); else this.#show(status, now); }
  /** Reads the exact approval to answer from the run itself, as Hermes asks clients to. */
  async #approval(id: string, e: any): Promise<void> {
    let ask = String(e.request_id ?? e.prompt_id ?? '');
    try { const run = await this.#api<Run>('GET', `/v1/runs/${encodeURIComponent(id)}`); const c = run.pending_controls?.[0]; if (c) { ask = String(c.prompt_id ?? c.request_id ?? ask); if (c.execution_generation !== undefined) this.#generation.set(id, c.execution_generation); } } catch { /* fall back to the event */ }
    const text = clean(e.command ?? e.preview ?? e.description ?? e.tool, 1200); this.#asking = id;
    this.#store.state.hermes.ask = { id: ask || id, kind: 'permission', title: 'Wants your approval', detail: [text, clean(e.command ? e.description : '', 400)].filter(Boolean), fields: [] };
    this.#store.line(HERMES, 'note', `Wants your approval: ${text}`); this.#show('needs', `Wants your approval: ${text}`);
  }

  /** Reads what a step printed from the conversation. Until Hermes has written it there, only the start of it is known. */
  async output(_: string, ref: string): Promise<string> {
    const [, talk, row] = ref.match(/^(booth-[\w-]{1,80})\/(\d{1,15})$/) ?? []; if (talk) { // a step from the history
      try { const r = await this.#api<any>('GET', `/api/sessions/${encodeURIComponent(talk)}/messages/${row}`); if (r.data?.role === 'tool') return unwrap(words(r.data.content) || r.data.content) || 'It printed nothing.'; } catch { /* said below */ } throw new Refused('Hermes no longer has what this printed.');
    }
    const s = this.#steps.get(ref); if (!s) throw new Refused('That step is no longer there.'); if (s.start === null && this.#runs.size) throw new Refused('Still running. Open this again when it is done.');
    try { const r = await this.#api<any>('GET', `/api/sessions/${encodeURIComponent(s.session)}/messages?inline_images=false&order=latest&limit=200`); const m = (r.data ?? r.messages ?? r.items ?? []).find((x: any) => x.role === 'tool' && x.tool_call_id === ref); if (m?.content) return unwrap(m.content) || 'It printed nothing.'; } catch { /* the start will do */ }
    if (s.start === null) return 'Hermes did not say what this printed.'; return s.start ? `${unwrap(s.start)}${s.start.length >= 500 ? '\n\n[ Hermes only passed on the start of this so far ]' : ''}` : 'It printed nothing.';
  }

  /** Returns the ID of the request, or nothing when it only adds to the one Hermes is on. */
  async send(text: string, when: 'now' | 'next'): Promise<string> {
    this.#up(); const joins = when === 'now' && this.#runs.size > 0; const run = await this.#api<Run>('POST', '/v1/runs', { input: text, session_id: this.#session, if_busy: when === 'now' ? 'steer' : 'queue' }, { 'idempotency-key': randomUUID() });
    this.#store.line(HERMES, 'you', text); this.#show('working', 'Thinking'); void this.#follow(run.run_id, text); return joins ? '' : run.run_id;
  }
  async act(a: Action): Promise<string | void> {
    if (a.type === 'say') { if (COMMAND.test(a.text)) throw new Refused('Hermes does not take its own commands from here. To start over, send /new or press New conversation.'); return this.send(a.text, a.when); }
    this.#up(); if (a.type === 'continue') return this.#back(a.talk);
    if (a.type === 'new') { if (this.#runs.size) throw new Refused('Hermes is still working. Stop it first, or wait until it is done.'); this.#open(`booth-${randomUUID()}`); this.#store.restart(HERMES, NEW); this.#show('idle', 'Ready for a request'); return; }
    if (a.type === 'seen') { if (this.#store.state.hermes.status === 'error') this.#show('idle', 'Ready for a request'); return; }
    if (a.type === 'stop') { for (const id of this.#runs) if (!this.#stopped.has(id)) { this.#stopped.add(id); await this.#api('POST', `/v1/runs/${encodeURIComponent(id)}/stop`).catch((e) => { this.#stopped.delete(id); if (e.status !== 409) throw e; }); } return; }
    if (a.type === 'approve' || a.type === 'deny') {
      if (this.#store.state.hermes.ask?.id !== a.ask) throw new Refused('That question has already been answered.'); const generation = this.#generation.get(this.#asking);
      await this.#api('POST', `/v1/runs/${encodeURIComponent(this.#asking)}/approval`, { request_id: a.ask, ...(generation === undefined ? {} : { execution_generation: generation }), choice: a.type === 'approve' ? 'once' : 'deny' });
      this.#store.line(HERMES, 'note', a.type === 'approve' ? 'Approved' : 'Denied'); this.#show('working', 'Thinking'); return;
    }
    throw new Refused('Hermes cannot do that.');
  }
}
