// Alerts for when nobody is at the page: a short message to ntfy, Home Assistant or anything else that takes a webhook.
// Off unless an address is set. It says who needs you and nothing about the work itself.
import { Refused, type Job, type Snapshot, type Store } from './store.ts';

export interface AlertConfig {
  /** A topic on an ntfy server, or a webhook. Whoever knows it can use it, so it is never shown or logged. */
  url: string;
  token: string;
  /** How long nobody may have touched the page. */
  seconds: number;
}
type What = 'needs' | 'error' | 'done';
/** Stands for the board among the agents. */
const BOARD = 'board';
interface Waiting {
  /** How it stood. An alert that could not be sent is only tried again while that is still so. */
  is: string;
  name: string;
  what: What;
  text: string;
  at: number;
  /** After sending failed. */
  next: number;
  tries: number;
}

/** A moment to let things settle, and to put news that comes together in one message. */
const SETTLE = 2000;
const RETRY = 60_000;
/** Something that keeps failing and starting over should not fill your phone. */
const MOST_AN_HOUR = 30;
const HOUR = 3_600_000;
/** What a topic on an ntfy server looks like. Any other address is a webhook. */
const TOPIC = /^\/[-\w]{1,64}$/;

export class Alerts {
  #store: Store;
  #config: AlertConfig;
  #page: string;
  #started = Date.now();
  #known = new Map<string, string>();
  #waiting = new Map<string, Waiting>();
  #met = new Set<string>();
  #finished = 0;
  #sent: number[] = [];
  #timer: NodeJS.Timeout | null = null;
  #busy = false;
  #off: () => void = () => {};
  constructor(store: Store, config: AlertConfig, page: string) {
    this.#store = store;
    this.#config = config;
    this.#page = page;
    if (!config.url) return;
    store.state.alerts = { to: new URL(config.url).host, trouble: '' };
    this.#off = store.subscribe((event) => {
      if (event === 'state') this.#look(store.state);
    });
  }
  close(): void {
    this.#off();
    if (this.#timer) clearTimeout(this.#timer);
  }

  /** Compares with what was known before. How things stood when an agent was first reached is old news. */
  #look(s: Snapshot): void {
    const now = Date.now();
    const seen = new Set([BOARD]);
    for (const link of ['hermes', 'opencode'] as const) {
      if (s.links[link] !== 'up') {
        for (const id of this.#known.keys()) if ((id === 'hermes') === (link === 'hermes')) seen.add(id);
        continue;
      }
      const met = this.#met.has(link);
      this.#met.add(link);
      const all: Pick<Job, 'id' | 'code' | 'status' | 'ask' | 'started'>[] =
        link === 'hermes' ? [{ id: 'hermes', code: 'Hermes', started: 0, ...s.hermes }] : s.jobs;
      for (const a of all) {
        seen.add(a.id);
        const idle = a.id === 'hermes' && a.status === 'idle'; // which is also how it is after you stop it
        const is = a.status === 'needs' ? `needs ${a.ask?.id}` : idle ? `idle ${s.hermes.finished}` : a.status;
        const was = this.#known.get(a.id);
        if (was === is) continue;
        this.#known.set(a.id, is);
        this.#waiting.delete(a.id);
        const done = a.status === 'done' || (idle && s.hermes.finished > this.#finished);
        if (idle) this.#finished = s.hermes.finished;
        if (!met) continue;
        const what = a.status === 'needs' || a.status === 'error' ? a.status : done ? 'done' : null;
        if (!what || (was === undefined && what !== 'needs' && a.started < this.#started)) continue;
        const text = {
          needs: a.ask?.kind === 'permission' ? 'needs your approval' : 'has a question for you',
          error: 'stopped with an error',
          done: 'is done',
        }[what];
        this.#waiting.set(a.id, { is, name: a.code, what, text, at: now, next: 0, tries: 0 });
      }
    }
    for (const id of this.#known.keys())
      if (!seen.has(id)) {
        this.#known.delete(id);
        this.#waiting.delete(id);
      }
    this.#plan();
  }
  /** A card did not start at its time. That is said once, however many there were. */
  missed(): void {
    if (!this.#config.url) return;
    const text = 'has a scheduled card that did not start';
    this.#known.set(BOARD, text);
    this.#waiting.set(BOARD, {
      is: text,
      name: 'The board',
      what: 'error',
      text,
      at: Date.now(),
      next: 0,
      tries: 0,
    });
    this.#plan();
  }
  /** Whoever was at the page after it happened has seen it there. */
  #due(w: Waiting): number {
    return Math.max(w.at + SETTLE, w.next, this.#store.here ? this.#store.here + this.#config.seconds * 1000 : 0);
  }
  #plan(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    if (!this.#waiting.size || this.#busy) return;
    const next = Math.min(...[...this.#waiting.values()].map((w) => this.#due(w)));
    this.#timer = setTimeout(() => void this.#go(), Math.max(50, next - Date.now()));
  }
  async #go(): Promise<void> {
    const now = Date.now();
    for (const [id, w] of this.#waiting) if (this.#store.here > w.at) this.#waiting.delete(id);
    const all = [...this.#waiting].filter(([, w]) => this.#due(w) <= now);
    for (const [id] of all) this.#waiting.delete(id);
    this.#sent = this.#sent.filter((t) => now - t < HOUR);
    if (all.length && this.#sent.length < MOST_AN_HOUR) {
      this.#busy = true;
      this.#sent.push(now);
      try {
        await this.#send(
          all.map(([, w]) => w),
          this.#sent.length === MOST_AN_HOUR ? 'This was the last alert for a while: there were too many.' : '',
        );
        this.#say('');
      } catch (e) {
        this.#say((e as Error).message);
        for (const [id, w] of all)
          if (w.tries < 2 && !this.#waiting.has(id) && this.#known.get(id) === w.is)
            this.#waiting.set(id, { ...w, tries: w.tries + 1, next: Date.now() + RETRY });
      } finally {
        this.#busy = false;
      }
    }
    this.#plan();
  }
  #say(trouble: string): void {
    const { alerts } = this.#store.state;
    if (!alerts || alerts.trouble === trouble) return;
    if (trouble) console.error('Could not send an alert:', trouble);
    alerts.trouble = trouble;
    this.#store.changed();
  }
  /** Sends one right away, to see whether it arrives. */
  async test(): Promise<void> {
    if (!this.#config.url) throw new Refused('No address for alerts is set.');
    try {
      await this.#send([], 'Alerts from this address arrive.');
      this.#say('');
    } catch (e) {
      this.#say((e as Error).message);
      throw new Refused((e as Error).message);
    }
  }
  async #send(all: Waiting[], more: string): Promise<void> {
    const { url, token } = this.#config;
    const to = new URL(url);
    const title = this.#store.state.name;
    const message = [...all.map((w) => `${w.name} ${w.text}.`), more].filter(Boolean).join('\n');
    const top = (['needs', 'error', 'done'] as const).find((k) => all.some((w) => w.what === k)) ?? 'test';
    let body: object = {
      title,
      message,
      status: top,
      url: this.#page,
      agents: all.map((w) => ({ name: w.name, status: w.what })),
    };
    if (TOPIC.test(to.pathname)) {
      const topic = to.pathname.slice(1);
      const tags = { needs: 'raising_hand', error: 'rotating_light', done: 'white_check_mark', test: 'bell' }[top];
      body = { topic, title, message, click: this.#page, tags: [tags], priority: top === 'needs' ? 4 : 3 };
      to.pathname = '/'; // ntfy takes a message with a title at the address of the server
    }
    let r: Response;
    try {
      r = await fetch(to, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new Error(`${to.host} cannot be reached from the container.`);
    }
    void r.body?.cancel().catch(() => {});
    if (r.status === 401 || r.status === 403)
      throw new Error(`${to.host} refused the alert (${r.status}). It may want a token in BOOTH_ALERT_TOKEN.`);
    if (!r.ok) throw new Error(`${to.host} did not take the alert (${r.status || 'it sends you elsewhere'}).`);
  }
}
