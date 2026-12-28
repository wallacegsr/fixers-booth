// Talks to Hermes through its documented runs API. Fixer's Booth keeps one Hermes conversation
// of its own; chats from other apps belong to those apps and are not shown here.
import { randomUUID } from 'node:crypto';
import type { Config } from './config.ts';
import { sse } from './sse.ts';
import { Refused, clean, type Action, type Backend, type Store } from './store.ts';

interface Run { run_id: string; status: string; output?: string; error?: unknown; usage?: { total_tokens?: number }; pending_controls?: { prompt_id?: string; request_id?: string; execution_generation?: number }[]; delivery?: string }
// Hermes makes its own key on its first start and prefers it to the one in its environment.
const KEY = "Hermes did not accept HERMES_KEY. If API_SERVER_KEY has the same value in the Hermes service, Hermes is using an older key of its own: remove the API_SERVER_KEY line from /opt/data/.env in the Hermes container, then restart Hermes.";
const ENDED = new Set(['completed', 'failed', 'cancelled', 'interrupted']);
export const HERMES = 'hermes';

export class HermesLink implements Backend {
  #config: Config; #store: Store; #abort = new AbortController(); #timer: NodeJS.Timeout | null = null;
  #said = ''; #session = ''; #runs = new Set<string>(); #generation = new Map<string, number>(); #asking = ''; #stopped = new Set<string>();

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
      if (!this.#session) await this.#resume(); links.hermes = 'up'; this.#say('Hermes is connected.');
    } catch (e) { this.#say((e as { status?: number }).status === 401 ? KEY : `Hermes is not reachable: ${(e as Error).message}`); links.hermes = 'down'; }
    if (was !== links.hermes) this.#store.changed();
  }
  /** Picks up its last conversation, so a restart does not lose the thread. */
  async #resume(): Promise<void> {
    let found = ''; try { const r = await this.#api<any>('GET', '/api/sessions?limit=50'); const list: any[] = r.data ?? r.sessions ?? r.items ?? []; found = String(list.map((s) => s.id ?? s.session_id).find((id) => /^booth-[\w-]+$/.test(String(id))) ?? ''); } catch { /* start a new one */ }
    this.#session = found || `booth-${randomUUID()}`; if (!found) return;
    try {
      const r = await this.#api<any>('GET', `/api/sessions/${encodeURIComponent(found)}/messages?inline_images=false`); const list: any[] = r.data ?? r.messages ?? r.items ?? [];
      this.#store.setLines(HERMES, list.filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-40)
        .map((m) => ({ t: Number(m.timestamp) > 0 ? Number(m.timestamp) * (Number(m.timestamp) < 1e12 ? 1000 : 1) : 0, kind: m.role === 'user' ? 'you' as const : 'agent' as const, text: clean(m.content) })));
    } catch { /* the conversation still continues, just without its history on screen */ }
  }
  async history(): Promise<void> { /* loaded when the link comes up */ }

  #show(status: 'idle' | 'working' | 'needs' | 'error', now: string): void { const h = this.#store.state.hermes; h.status = status; h.now = clean(now, 400); if (status !== 'needs') h.ask = null; this.#store.changed(); }

  async #follow(id: string): Promise<void> {
    this.#runs.add(id); let end = '';
    try {
      for (let tries = 0; !end && tries < 6; tries++) {
        const r = await this.#fetch('GET', `/v1/runs/${encodeURIComponent(id)}/events`, undefined, { accept: 'text/event-stream' }, 0);
        if (r.ok) for await (const { event, data } of sse(r)) { let e: any; try { e = JSON.parse(data); } catch { continue; } end = this.#apply(id, String(e.event ?? event), e) || end; if (end) break; }
        if (!end) { const run = await this.#api<Run>('GET', `/v1/runs/${encodeURIComponent(id)}`); if (ENDED.has(run.status)) end = this.#apply(id, `run.${run.status}`, run); else await new Promise((ok) => setTimeout(ok, 1500)); }
      }
      if (!end) this.#show('error', 'Lost track of what Hermes is doing');
    } catch (e) { if (!this.#abort.signal.aborted) { console.error('Hermes run:', (e as Error).message); this.#show('error', 'Lost the connection to Hermes'); } } finally { this.#runs.delete(id); this.#stopped.delete(id); this.#generation.delete(id); }
  }
  #apply(id: string, type: string, e: any): string {
    const say = (kind: 'agent' | 'tool' | 'note' | 'error', text: unknown): void => this.#store.line(HERMES, kind, clean(text));
    switch (type) {
      case 'tool.started': { const text = clean(`Using ${String(e.tool ?? 'a tool').replaceAll('_', ' ')}${e.preview ? `: ${String(e.preview).split('\n')[0]}` : ''}`, 300); say('tool', text); this.#show('working', text); break; }
      case 'tool.completed': if (e.error) say('error', clean(e.preview, 400) || 'That did not work'); this.#show('working', 'Thinking'); break;
      case 'message.interim': say('agent', e.text); break;
      case 'subagent.start': say('note', 'Helper started'); break;
      case 'subagent.complete': say('note', `Helper finished${e.summary ? `: ${clean(e.summary, 300)}` : ''}`); break;
      case 'approval.request': void this.#approval(id, e); break;
      case 'approval.responded': case 'approval.resolved': this.#show('working', 'Thinking'); break;
      case 'run.completed': { const n = Number(e.usage?.total_tokens ?? 0); this.#store.state.hermes.tokens += Number.isFinite(n) ? n : 0; say('agent', e.output); this.#finish('idle', 'Ready for a request', id); return 'completed'; }
      case 'run.failed': case 'run.interrupted': { const text = clean(typeof e.error === 'string' ? e.error : e.error?.message, 400) || 'Hermes stopped with an error'; say('error', text); this.#finish('error', text, id); return 'failed'; }
      case 'run.cancelled': say('note', 'Stopped'); this.#finish('idle', 'Ready for a request', id); return 'cancelled';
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

  async send(text: string, when: 'now' | 'next'): Promise<void> {
    if (this.#store.state.links.hermes !== 'up') throw new Refused('Hermes is not connected right now.');
    const run = await this.#api<Run>('POST', '/v1/runs', { input: text, session_id: this.#session, if_busy: when === 'now' ? 'steer' : 'queue' }, { 'idempotency-key': randomUUID() });
    this.#store.line(HERMES, 'you', text); this.#show('working', 'Thinking'); void this.#follow(run.run_id);
  }
  async act(a: Action): Promise<void> {
    if (a.type === 'say') return this.send(a.text, a.when);
    if (this.#store.state.links.hermes !== 'up') throw new Refused('Hermes is not connected right now.');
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
