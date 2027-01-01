// The board: prompts as cards, sorted by who has them. A card sends its prompt to an agent when you move it there, or at the
// time you set on it; nothing else on the board reaches a model. Cards are kept in one file.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import type { Sent } from './attach.ts';
import { EVERY, knownZone, minutes, nextTime, type Every } from './clock.ts';
import { keep } from './files.ts';
import {
  MOST_JOBS,
  PLACES,
  PROMPT,
  Refused,
  clean,
  type Agent,
  type Backend,
  type BoardAction,
  type CardStatus,
  type Job,
  type Lane,
  type Place,
  type Store,
  type Timing,
} from './store.ts';

/** "place" is where OpenCode does it, or empty when nobody chose. */
interface Card {
  id: string;
  text: string;
  title: string;
  repo: string;
  place: Place | '';
  lane: Lane;
  by: Agent | '';
  ref: string;
  status: CardStatus;
  moved: number;
  note: string;
  /** When it starts by itself: also the time of day, which stays the same, and the card of the last time. */
  timing: (Timing & { time: number; last: string }) | null;
  /** How many files went along the last time. They are not kept. */
  files: number;
  /** The plan or review it carries out, and whether what was said there goes along. */
  from: string;
  along: boolean;
  /** Which job that Hermes proposed this is. */
  mark: string;
  /** Whether a person wrote the text, so a command in it counts. */
  typed: boolean;
}
/** How late a card may still start, for example because the agent had to come back first. After that it is skipped. */
const LATE = 3_600_000;
const RETRY = 5000;
/** Timers of a card as they were saved. */
function saved(v: any): Card['timing'] {
  if (!v || !(v.to === 'hermes' || v.to === 'opencode') || !(Number(v.at) > 0) || !knownZone(String(v.zone)))
    return null;
  const every: Every = EVERY.includes(v.every) ? v.every : '';
  const time = Number.isInteger(v.time) && v.time >= 0 && v.time < 1440 ? v.time : minutes(Number(v.at), v.zone);
  return { to: v.to, at: Number(v.at), every, zone: v.zone, time, last: typeof v.last === 'string' ? v.last : '' };
}
const words = (text: string): string => text.replace(/\s+/g, ' ').trim();
const LANES = new Set<string>(['todo', 'hermes', 'opencode', 'done']);
const LIVE = new Set<CardStatus>(['queued', 'working', 'needs', 'paused']);
const NAME = { hermes: 'Hermes', opencode: 'OpenCode' };
const WAITING = 'Files cannot wait on the board. Start it now, or leave them out.';
const MOST = 300;
const MOST_DONE = 80;
const LANES_ENDED: Lane[] = ['hermes', 'opencode', 'done'];
const titleOf = (text: string): string =>
  clean(
    text
      .split('\n')
      .find((l) => l.trim())
      ?.trim() ?? '',
    160,
  );
const statusOf = (j: Job): CardStatus =>
  j.status !== 'idle'
    ? j.status
    : j.end === 'succeeded'
      ? 'done'
      : j.end === 'failed'
        ? 'error'
        : j.end
          ? 'stopped'
          : '';

export class Board {
  #store: Store;
  #agents: Record<Agent, Backend | null>;
  #file: string;
  #saved: boolean;
  #timer: NodeJS.Timeout | null = null;
  #shown = '';
  #cards: Card[] = [];
  #busy = new Set<string>();
  #starting = 0;
  /** Jobs whose card moved on or was deleted, and when. They only get a card again if they start running again. */
  #gone = new Map<string, number>();
  /** When a card is due, and since when this has been running. */
  #alarm: NodeJS.Timeout | null = null;
  #ringing = false;
  #since = Date.now();
  /** Called when a card could not start at its time. */
  onMissed: () => void = () => {};
  /** The latest news about requests that have no card yet. */
  #heard = new Map<string, CardStatus>();

  constructor(store: Store, agents: Record<Agent, Backend | null>, folder: string) {
    this.#store = store;
    this.#agents = agents;
    this.#file = folder ? join(folder, 'board.json') : '';
    this.#saved = store.state.demo;
    if (this.#file) this.#read();
    store.onRun = (ref, status, next) => this.#run(ref, status, next);
    store.subscribe((event) => {
      if (event === 'state') this.#jobs();
    });
    // The oldest first, because that is the one Hermes is on.
    for (const c of this.#cards.toSorted((a, b) => a.moved - b.moved))
      if (c.by === 'hermes' && LIVE.has(c.status)) agents.hermes?.follow?.(c.ref, c.text);
    this.#show();
  }

  // ------------------------------------------------------------ keeping
  #read(): void {
    let raw = '';
    try {
      raw = readFileSync(this.#file, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.error('The board is not saved:', (e as Error).message);
        this.#file = '';
        return;
      }
    }
    if (raw)
      try {
        const data = JSON.parse(raw) as { cards: Card[]; gone: [string, number][] };
        const s = (v: unknown): string => (typeof v === 'string' ? v : '');
        this.#cards = data.cards
          .filter((c) => /^c_[a-f0-9]{16}$/.test(c.id) && LANES.has(c.lane))
          .map((c) => ({
            id: c.id,
            text: s(c.text),
            title: s(c.title),
            repo: s(c.repo),
            place: PLACES.includes(c.place as Place) ? c.place : '',
            lane: c.lane,
            by: c.by === 'hermes' || c.by === 'opencode' ? c.by : '',
            ref: s(c.ref),
            status: s(c.status) as CardStatus,
            moved: Number(c.moved) || 0,
            note: s(c.note),
            timing: c.lane === 'todo' ? saved(c.timing) : null,
            files: Number(c.files) || 0,
            from: s(c.from),
            along: c.along === true,
            mark: s(c.mark),
            typed: c.typed === true,
          }));
        this.#gone = new Map(data.gone ?? []);
        for (const c of this.#cards)
          if (LIVE.has(c.status) && !c.ref) {
            this.#free(c, "Fixer's Booth restarted before this could start.");
            c.lane = 'todo';
          }
      } catch {
        const aside = this.#file.replace(/json$/, `unreadable-${Date.now()}.json`);
        console.error('The board could not be read. It was set aside as', aside);
        try {
          renameSync(this.#file, aside);
        } catch {
          /* the check below says so */
        }
      }
    this.#saved = true;
    this.#write();
  }
  #write(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    if (!this.#file) return;
    try {
      keep(this.#file, { cards: this.#cards, gone: [...this.#gone].slice(-500) });
      this.#saved = true;
    } catch (e) {
      if (this.#saved) console.error('The board is not saved:', (e as Error).message);
      this.#saved = false;
    }
  }
  /** Writes what is still waiting, before the app closes. */
  close(): void {
    if (this.#alarm) clearTimeout(this.#alarm);
    if (this.#timer) this.#write();
  }
  #show(): void {
    this.#arm();
    // The oldest of what has ended, also what failed or was stopped, makes room.
    const over = this.#cards.filter((c) => c.lane !== 'todo' && !LIVE.has(c.status) && !this.#busy.has(c.id));
    const drop = new Set(LANES_ENDED.flatMap((lane) => over.filter((c) => c.lane === lane).slice(MOST_DONE)));
    if (drop.size) {
      for (const c of drop) this.#leave(c);
      this.#cards = this.#cards.filter((c) => !drop.has(c));
    }
    const json = JSON.stringify({
      saved: this.#saved,
      cards: this.#cards.map((c) => ({
        id: c.id,
        title: c.title,
        repo: clean(c.repo, 80),
        place: c.place,
        lane: c.lane,
        by: c.by,
        ref: c.ref,
        status: c.status,
        moved: c.moved,
        note: clean(c.note, 200),
        timing: c.timing && { to: c.timing.to, at: c.timing.at, every: c.timing.every },
        files: c.files,
        from: c.from,
        along: c.along,
        mark: c.mark,
        busy: this.#busy.has(c.id),
      })),
    });
    if (json === this.#shown) return;
    this.#shown = json;
    this.#store.setCards(json);
    this.#timer ??= setTimeout(() => {
      const was = this.#saved;
      this.#write();
      if (was !== this.#saved) this.#show();
    }, 300);
  }

  // ------------------------------------------------------------ following the agents
  /** Puts a card before another one, at the top, or with "end" at the bottom. */
  #place(c: Card, lane: Lane, before = ''): void {
    this.#cards = this.#cards.filter((x) => x !== c);
    const at = before ? this.#cards.findIndex((x) => x.id === before) : 0;
    this.#cards.splice(at < 0 ? this.#cards.length : at, 0, c);
    if (c.lane !== lane) c.moved = Date.now();
    c.lane = lane;
  }
  /** Nobody has this card any more. */
  #free(c: Card, note = ''): void {
    c.by = '';
    c.ref = '';
    c.status = '';
    c.note = note;
  }
  #leave(c: Card): void {
    if (c.ref) {
      this.#gone.delete(c.ref);
      this.#gone.set(c.ref, Date.now());
    }
  }
  #set(c: Card, status: CardStatus): void {
    if (c.status === status) return;
    c.status = status;
    c.note = '';
    if (LIVE.has(status)) {
      if (c.by && c.lane !== c.by) this.#place(c, c.by);
    } else if (status === 'done' && c.lane !== 'done') this.#place(c, 'done');
  }
  #run(ref: string, status: CardStatus, next: string): void {
    if (!ref) return;
    const c = this.#cards.find((x) => x.ref === ref);
    if (!c) {
      this.#heard.set(next || ref, status);
      if (this.#heard.size > 200) this.#heard.delete(this.#heard.keys().next().value!);
      return;
    }
    if (next) c.ref = next;
    this.#set(c, status);
    this.#show();
  }
  #jobs(): void {
    const { jobs, links, repos } = this.#store.state;
    if (links.opencode !== 'up') return;
    for (const j of jobs) {
      const c = this.#cards.find((x) => x.ref === j.id);
      // A job that no longer runs and never ended was cut off, for example because OpenCode restarted.
      const status = statusOf(j) || (c && LIVE.has(c.status) && Date.now() - c.moved > 10_000 ? 'stopped' : '');
      if (!status) continue;
      if (c) {
        this.#set(c, status);
        continue;
      }
      const left = this.#gone.get(j.id);
      if (this.#starting || this.#cards.length >= MOST || (left && !(LIVE.has(status) && j.updated > left + 5000)))
        continue;
      this.#gone.delete(j.id);
      const lane = status === 'done' ? 'done' : 'opencode';
      this.#place(
        {
          id: 'c_' + randomBytes(8).toString('hex'),
          text: '',
          title: j.title,
          repo: repos.includes(j.repo) ? j.repo : '',
          place: j.place,
          lane,
          by: 'opencode',
          ref: j.id,
          status,
          moved: j.updated,
          note: '',
          timing: null,
          files: 0,
          from: j.from,
          along: !!j.from,
          mark: '',
          typed: false,
        },
        lane,
      );
    }
    if (jobs.length < MOST_JOBS)
      for (const c of [...this.#cards])
        if (
          c.by === 'opencode' &&
          LIVE.has(c.status) &&
          c.ref &&
          Date.now() - c.moved > 10_000 &&
          !jobs.some((j) => j.id === c.ref)
        )
          this.#set(c, 'stopped');
    this.#show();
  }

  // ------------------------------------------------------------ what the person does
  #get(id: string): Card {
    const c = this.#cards.find((x) => x.id === id);
    if (!c) throw new Refused('That card is no longer there.');
    if (this.#busy.has(id)) throw new Refused('That card is still being moved.');
    return c;
  }
  #ready(to: Agent, repo: string): Backend {
    const a = this.#agents[to];
    if (!a) throw new Refused(`${NAME[to]} is not set up.`);
    if (this.#store.state.links[to] !== 'up') throw new Refused(`${NAME[to]} is not connected right now.`);
    if (to === 'opencode' && !this.#store.state.repos.includes(repo))
      throw new Refused('Pick a project from the list.');
    return a;
  }
  /** The whole prompt. A job started elsewhere has it in OpenCode. */
  async text(id: string): Promise<string> {
    const c = this.#cards.find((x) => x.id === id);
    if (!c) throw new Refused('That card is no longer there.');
    if (!c.text && c.by === 'opencode' && c.ref)
      c.text = ((await this.#agents.opencode?.prompt?.(c.ref)) ?? '').slice(0, PROMPT);
    return c.text;
  }
  #add(text: string, repo: string, place: Place | '' = '', from = '', along = false, typed = false): Card {
    if (this.#cards.length >= MOST) throw new Refused('The board is full. Clear some finished cards first.');
    const c: Card = {
      id: 'c_' + randomBytes(8).toString('hex'),
      text,
      title: titleOf(text),
      repo,
      place,
      lane: 'todo',
      by: '',
      ref: '',
      status: '',
      moved: Date.now(),
      note: '',
      timing: null,
      files: 0,
      from,
      along,
      mark: '',
      typed,
    };
    this.#place(c, 'todo');
    return c;
  }
  /** A request made in the chat with Hermes gets a card as well, so it can be used again. */
  attach(text: string, ref: string, files = 0): void {
    if (this.#cards.length >= MOST) return;
    const c = this.#add(text, '');
    c.files = files;
    c.by = 'hermes';
    c.ref = ref;
    c.status = 'queued';
    this.#place(c, 'hermes');
    this.#set(c, this.#heard.get(ref) ?? 'queued');
    this.#heard.delete(ref);
    this.#show();
  }

  async #launch(c: Card, to: Agent, before = '', files: Sent[] = []): Promise<void> {
    const agent = this.#ready(to, c.repo);
    this.#leave(c);
    if (to === 'opencode') c.place ||= 'room';
    this.#free(c);
    c.by = to;
    c.status = 'queued';
    c.timing = null;
    c.files = files.length;
    this.#place(c, to, before);
    this.#starting++;
    this.#show();
    try {
      const ref = await agent.act(
        to === 'opencode'
          ? {
              type: 'start',
              repo: c.repo,
              text: c.text,
              place: c.place || 'room',
              files,
              from: c.from,
              along: c.along,
              typed: c.typed,
            }
          : {
              type: 'say',
              id: 'hermes',
              when: 'next',
              files,
              text: c.repo && !c.text.includes(c.repo) ? `${c.text}\n\nProject: ${c.repo}` : c.text,
            },
      );
      c.ref = ref || '';
      if (to === 'hermes') {
        this.#set(c, this.#heard.get(c.ref) ?? c.status);
        this.#heard.delete(c.ref);
      }
    } catch (e) {
      this.#free(c, 'It could not be started.');
      this.#place(c, 'todo');
      throw e;
    } finally {
      this.#starting--;
      this.#jobs();
      this.#show();
    }
  }
  // ------------------------------------------------------------ starting by itself
  /** Wakes up when the next card is due, and every minute anyway, because a clock can be changed. */
  #arm(): void {
    if (this.#alarm) clearTimeout(this.#alarm);
    this.#alarm = null;
    const next = Math.min(...this.#cards.map((c) => c.timing?.at ?? Infinity));
    if (next === Infinity || this.#ringing) return;
    const left = next - Date.now();
    this.#alarm = setTimeout(() => void this.#due(), left > 0 ? Math.min(left, 60_000) : RETRY);
  }
  async #due(): Promise<void> {
    this.#ringing = true;
    try {
      this.#jobs(); // so what has ended does not count as running
      for (const c of this.#cards.filter((x) => x.timing && x.timing.at <= Date.now())) await this.#ring(c);
    } finally {
      this.#ringing = false;
      this.#show();
    }
  }
  async #ring(c: Card): Promise<void> {
    const t = c.timing;
    const now = Date.now();
    if (!t || t.at > now || !this.#cards.includes(c) || this.#busy.has(c.id)) return; // changed while another one was started
    const late = now - t.at > LATE;
    const again = this.#running(c);
    let why = again ? 'skipped, because the last one was still running.' : '';
    if (!why)
      try {
        this.#ready(t.to, c.repo);
        if (late) why = 'missed, because it was more than an hour late.';
      } catch (e) {
        if (!late) return; // tried again in a moment
        why = `missed. ${(e as Error).message}`;
      }
    if (late && !again && this.#since > t.at) why = "missed, because Fixer's Booth was not running.";
    const day = new Intl.DateTimeFormat('en-GB', {
      timeZone: t.zone,
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(t.at);
    const next = nextTime(t.at, t.every, t.time, t.zone, now);
    c.timing = next ? { ...t, at: next } : null;
    this.#write(); // before it starts, so a restart in the middle cannot start it twice
    if (!why && !this.#saved && this.#file && existsSync(this.#file))
      why = 'not started, because the board could not be saved.';
    c.note = why && `${day}: ${why}`;
    if (!why)
      try {
        await (next ? this.#copy(c, t.to) : this.#launch(c, t.to));
        return;
      } catch (e) {
        c.note = `${day}: could not be started. ${e instanceof Refused ? e.message : ''}`.trim();
      }
    if (!again) this.onMissed();
  }
  /** Whether the last time of a card that repeats still goes on. */
  #running(c: Card): boolean {
    return this.#cards.some((x) => x.id === c.timing?.last && LIVE.has(x.status));
  }
  /** Starts a card that repeats: it stays where it is, and each time gets a card of its own. */
  async #copy(c: Card, to: Agent, before = '', files: Sent[] = []): Promise<void> {
    if (this.#running(c)) throw new Refused('The last one is still running.');
    const run = this.#add(c.text, c.repo, c.place, c.from, c.along, c.typed);
    if (c.timing) c.timing.last = run.id;
    try {
      await this.#launch(run, to, before, files);
    } catch (e) {
      this.#cards = this.#cards.filter((x) => x !== run);
      throw e;
    }
  }
  /** Checks what can be known beforehand. */
  #timed(t: Timing, repo: string): Card['timing'] {
    if (!this.#agents[t.to]) throw new Refused(`${NAME[t.to]} is not set up.`);
    const { repos, links } = this.#store.state;
    if (t.to === 'opencode' && (!repo || (links.opencode === 'up' && !repos.includes(repo))))
      throw new Refused('Pick a project from the list.');
    return { ...t, time: minutes(t.at, t.zone), last: '' };
  }

  /** Stops the work behind a card and waits until it has really ended, so it never runs in two places. */
  async #halt(c: Card): Promise<void> {
    await this.#agents[c.by as Agent]?.halt?.(c.ref);
    for (let i = 0; i < 400 && LIVE.has(c.status); i++) await new Promise((r) => setTimeout(r, 50));
    if (LIVE.has(c.status)) throw new Refused('It did not stop in time. Try again in a moment.');
  }

  /** Dealt with, so it no longer asks for attention. */
  async #seen(c: Card): Promise<void> {
    if (c.by === 'opencode' && c.ref) await this.#agents.opencode?.act({ type: 'seen', id: c.ref }).catch(() => {});
  }

  /** Returns the ID of the job when one was started. */
  async act(a: BoardAction): Promise<string | void> {
    switch (a.type) {
      case 'card-add': {
        const make = (): Card => this.#add(a.text, a.repo, a.place, a.from, a.along, a.typed);
        if ((a.to === 'hermes' || a.to === 'opencode') && !a.timing) {
          this.#ready(a.to, a.repo);
          const c = make();
          try {
            await this.#launch(c, a.to, '', a.files);
            if (a.to === 'opencode') return c.ref;
          } catch (e) {
            // What was written is still in the form, so the next try makes a card of its own.
            this.#cards = this.#cards.filter((x) => x !== c);
            this.#show();
            throw e;
          }
        } else {
          if (a.files?.length) throw new Refused(WAITING);
          if (a.mark && this.#cards.some((c) => c.mark === a.mark)) break; // pressed twice, or in two windows
          const timing = a.timing ? this.#timed(a.timing, a.repo) : null;
          Object.assign(make(), { timing, mark: a.mark ?? '' });
        }
        break;
      }
      case 'card-edit': {
        const c = this.#get(a.card);
        if (LIVE.has(c.status)) throw new Refused('That prompt is already being worked on.');
        const timing = a.timing && this.#timed(a.timing, a.repo);
        if (a.text !== c.text) {
          // Other spaces alone don't make a text of an agent yours.
          if (words(a.text) !== words(c.text)) c.typed = a.typed === true;
          c.text = a.text;
          c.title = titleOf(a.text);
        }
        c.repo = a.repo;
        c.place = a.place || c.place;
        c.along = a.along ?? c.along;
        if (timing) {
          if (c.lane !== 'todo') {
            void this.#seen(c);
            this.#leave(c);
            this.#free(c);
            this.#place(c, 'todo');
          }
          c.timing = { ...timing, last: c.timing?.last ?? '' };
          c.note = '';
        } else if (timing === null) c.timing = null;
        break;
      }
      case 'card-remove': {
        const c = this.#get(a.card);
        if (LIVE.has(c.status)) throw new Refused('Stop it first, then delete the card.');
        this.#leave(c);
        this.#cards = this.#cards.filter((x) => x !== c);
        break;
      }
      case 'cards-clear':
        for (const c of this.#cards) if (c.lane === 'done' && !this.#busy.has(c.id)) this.#leave(c);
        this.#cards = this.#cards.filter((c) => c.lane !== 'done' || this.#busy.has(c.id));
        break;
      case 'card-move': {
        const c = this.#get(a.card);
        if (a.to === c.lane && !a.again) {
          this.#place(c, c.lane, a.before);
          break;
        }
        const live = LIVE.has(c.status);
        if (live && !a.stop) throw new Refused('It is still running. Stop it first.');
        if (a.files?.length && a.to !== 'hermes' && a.to !== 'opencode') throw new Refused(WAITING);
        this.#busy.add(c.id);
        this.#show();
        try {
          const agent = a.to === 'hermes' || a.to === 'opencode' ? a.to : null;
          if (agent) {
            this.#ready(agent, a.repo || c.repo);
            if (!(await this.text(c.id))) throw new Refused('The prompt of that job could not be read.');
            if (a.repo) c.repo = a.repo;
            if (a.place) c.place = a.place;
          }
          if (live) {
            await this.#halt(c);
            if ((c.status as CardStatus) === 'done') throw new Refused('It finished just before it could be stopped.');
          } else await this.#seen(c);
          if (agent && c.timing?.every) await this.#copy(c, agent, a.before, a.files);
          else if (agent) await this.#launch(c, agent, a.before, a.files);
          else if (a.to === 'todo') {
            this.#leave(c);
            await this.text(c.id).catch(() => '');
            this.#free(c);
            this.#place(c, 'todo', a.before);
          } else {
            c.status ||= 'done';
            c.timing = null;
            this.#place(c, 'done', a.before);
          }
        } finally {
          this.#busy.delete(c.id);
          this.#show();
        }
      }
    }
    this.#show();
  }
}
