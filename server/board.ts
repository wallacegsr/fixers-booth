// The board: prompts as cards, sorted by who has them. Moving a card to an agent sends its prompt
// there; nothing else on the board reaches a model. Cards are kept in one file.
import { randomBytes } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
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
  made: number;
  moved: number;
  note: string;
}
const LANES = new Set<string>(['todo', 'hermes', 'opencode', 'done']);
const LIVE = new Set<CardStatus>(['queued', 'working', 'needs', 'paused']);
const NAME = { hermes: 'Hermes', opencode: 'OpenCode' };
const MOST = 300;
const MOST_DONE = 80;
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
    for (const c of this.#cards) if (c.by === 'hermes' && LIVE.has(c.status)) agents.hermes?.follow?.(c.ref, c.text);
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
            made: Number(c.made) || 0,
            moved: Number(c.moved) || 0,
            note: s(c.note),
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
      writeFileSync(
        this.#file + '.new',
        JSON.stringify({ version: 1, cards: this.#cards, gone: [...this.#gone].slice(-500) }),
        { mode: 0o600 },
      );
      renameSync(this.#file + '.new', this.#file);
      this.#saved = true;
    } catch (e) {
      if (this.#saved) console.error('The board is not saved:', (e as Error).message);
      this.#saved = false;
    }
  }
  /** Writes what is still waiting, before the app closes. */
  close(): void {
    if (this.#timer) this.#write();
  }
  #show(): void {
    const done = this.#cards.filter((c) => c.lane === 'done');
    const drop = new Set(done.slice(MOST_DONE));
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
      const status = statusOf(j);
      if (!status) continue;
      const c = this.#cards.find((x) => x.ref === j.id);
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
          made: j.started,
          moved: j.updated,
          note: '',
        },
        lane,
      );
    }
    if (jobs.length < 40)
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
  #add(text: string, repo: string, place: Place | '' = ''): Card {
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
      made: Date.now(),
      moved: Date.now(),
      note: '',
    };
    this.#place(c, 'todo');
    return c;
  }
  /** A request made in the chat with Hermes gets a card as well, so it can be used again. */
  attach(text: string, ref: string): void {
    if (this.#cards.length >= MOST) return;
    const c = this.#add(text, '');
    c.by = 'hermes';
    c.ref = ref;
    c.status = 'queued';
    this.#place(c, 'hermes');
    this.#set(c, this.#heard.get(ref) ?? 'queued');
    this.#heard.delete(ref);
    this.#show();
  }

  async #launch(c: Card, to: Agent, before = ''): Promise<void> {
    const agent = this.#ready(to, c.repo);
    this.#leave(c);
    if (to === 'opencode') c.place ||= 'room';
    this.#free(c);
    c.by = to;
    c.status = 'queued';
    this.#place(c, to, before);
    this.#starting++;
    this.#show();
    try {
      const ref = await agent.act(
        to === 'opencode'
          ? { type: 'start', repo: c.repo, text: c.text, place: c.place || 'room' }
          : {
              type: 'say',
              id: 'hermes',
              when: 'next',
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
  /** Stops the work behind a card and waits until it has really ended, so it never runs in two places. */
  async #halt(c: Card): Promise<void> {
    await this.#agents[c.by as Agent]?.halt?.(c.ref);
    for (let i = 0; i < 400 && LIVE.has(c.status); i++) await new Promise((r) => setTimeout(r, 50));
    if (LIVE.has(c.status)) throw new Refused('It did not stop in time. Try again in a moment.');
  }

  async act(a: BoardAction): Promise<void> {
    switch (a.type) {
      case 'card-add': {
        if (a.to === 'hermes' || a.to === 'opencode') {
          this.#ready(a.to, a.repo);
          await this.#launch(this.#add(a.text, a.repo, a.place), a.to);
        } else {
          this.#add(a.text, a.repo, a.place);
        }
        break;
      }
      case 'card-edit': {
        const c = this.#get(a.card);
        if (LIVE.has(c.status)) throw new Refused('That prompt is already being worked on.');
        if (a.text !== c.text) {
          c.text = a.text;
          c.title = titleOf(a.text);
        }
        c.repo = a.repo;
        c.place = a.place || c.place;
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
          } else if (c.by === 'opencode' && c.ref)
            await this.#agents.opencode?.act({ type: 'seen', id: c.ref }).catch(() => {}); // dealt with, so it no longer asks for attention
          if (agent) await this.#launch(c, agent, a.before);
          else if (a.to === 'todo') {
            this.#leave(c);
            await this.text(c.id).catch(() => '');
            this.#free(c);
            this.#place(c, 'todo', a.before);
          } else {
            c.status ||= 'done';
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
