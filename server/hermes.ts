// Talks to Hermes through its documented runs API. Fixer's Booth keeps one Hermes conversation
// of its own; chats from other apps belong to those apps and are not shown here.
import { randomUUID } from 'node:crypto';
import type { Config } from './config.ts';
import { sse } from './sse.ts';
import { LONG, Refused, clean, printed, type Action, type Backend, type CardStatus, type Store } from './store.ts';

interface Run { run_id: string; status: string; output?: string; error?: unknown; usage?: { total_tokens?: number }; pending_controls?: { prompt_id?: string; request_id?: string; execution_generation?: number }[]; delivery?: string; admission_id?: string; execution_generation?: number }
// Hermes makes its own key on its first start and prefers it to the one in its environment.
const KEY = "Hermes did not accept HERMES_KEY. If API_SERVER_KEY has the same value in the Hermes service, Hermes is using an older key of its own: remove the API_SERVER_KEY line from /opt/data/.env in the Hermes container, then restart Hermes.";
const ENDED = new Set(['completed', 'failed', 'cancelled', 'interrupted']);
const LOCKED = /\bunknown_execution\b/;
/** Hermes only knows its slash commands in its own apps. Over the API they would reach the model as ordinary text. */
const COMMAND = /^\s*\/(?:[a-z][a-z_-]*\s*$|(?:compress|model|personality|title|resume)\s)/i;
export const HERMES = 'hermes';
export const NEW = 'New conversation. Hermes does not see what was said before. That is still in its own history.';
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
    let found = ''; try { const r = await this.#api<any>('GET', '/api/sessions?limit=50'); const list: any[] = r.data ?? r.sessions ?? r.items ?? []; found = String(list.map((s) => s.id ?? s.session_id).find((id) => /^booth-[\w-]+$/.test(String(id))) ?? ''); } catch { /* start a new one */ }
    this.#open(found || `booth-${randomUUID()}`); if (!found) return;
    try {
      const r = await this.#api<any>('GET', `/api/sessions/${encodeURIComponent(found)}/messages?inline_images=false`); const list: any[] = r.data ?? r.messages ?? r.items ?? [];
      this.#store.setLines(HERMES, list.filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-40)
        .map((m) => ({ t: Number(m.timestamp) > 0 ? Number(m.timestamp) * (Number(m.timestamp) < 1e12 ? 1000 : 1) : 0, kind: m.role === 'user' ? 'you' as const : 'agent' as const, text: clean(m.content, LONG) })));
    } catch { /* the conversation still continues, just without its history on screen */ }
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
    const s = this.#steps.get(ref); if (!s) throw new Refused('That step is no longer there.'); if (s.start === null && this.#runs.size) throw new Refused('Still running. Open this again when it is done.');
    try { const r = await this.#api<any>('GET', `/api/sessions/${encodeURIComponent(s.session)}/messages?inline_images=false&order=latest&limit=200`); const m = (r.data ?? r.messages ?? r.items ?? []).find((x: any) => x.role === 'tool' && x.tool_call_id === ref); if (m?.content) return unwrap(m.content) || 'It printed nothing.'; } catch { /* the start will do */ }
    if (s.start === null) return 'Hermes did not say what this printed.'; return s.start ? `${unwrap(s.start)}${s.start.length >= 500 ? '\n\n[ Hermes only passed on the start of this so far ]' : ''}` : 'It printed nothing.';
  }

  /** Returns the ID of the request, or nothing when it only adds to the one Hermes is on. */
  async send(text: string, when: 'now' | 'next'): Promise<string> {
    if (this.#store.state.links.hermes !== 'up') throw new Refused('Hermes is not connected right now.');
    const joins = when === 'now' && this.#runs.size > 0; const run = await this.#api<Run>('POST', '/v1/runs', { input: text, session_id: this.#session, if_busy: when === 'now' ? 'steer' : 'queue' }, { 'idempotency-key': randomUUID() });
    this.#store.line(HERMES, 'you', text); this.#show('working', 'Thinking'); void this.#follow(run.run_id, text); return joins ? '' : run.run_id;
  }
  async act(a: Action): Promise<string | void> {
    if (a.type === 'say') { if (COMMAND.test(a.text)) throw new Refused('Hermes does not take its own commands from here. To start over, send /new or press New conversation.'); return this.send(a.text, a.when); }
    if (this.#store.state.links.hermes !== 'up') throw new Refused('Hermes is not connected right now.');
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
