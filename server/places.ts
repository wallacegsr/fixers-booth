// The three places, each for one stage of the work: planning on the street, building in the bar and
// reviewing in the alley. Each can have a model of its own, and so can Hermes. Those choices are kept in one file.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { keep } from './files.ts';
import { Refused, SLOTS, type Backend, type Choice, type PlaceAction, type Snapshot, type Store } from './store.ts';

export interface Rule {
  action: string;
  resource: string;
  effect: 'allow' | 'deny' | 'ask';
}

/** Whether a pattern covers a whole text. "*" stands for any text and "?" for one character. */
function covers(pattern: string, text: string): boolean {
  let p = 0;
  let t = 0;
  let star = -1;
  let from = 0;
  while (t < text.length) {
    if (pattern[p] === '*') {
      star = p++;
      from = t;
    } else if (p < pattern.length && (pattern[p] === '?' || pattern[p] === text[t])) {
      p++;
      t++;
    } else if (star >= 0) {
      p = star + 1;
      t = ++from;
    } // the last star takes one more character
    else return false;
  }
  while (pattern[p] === '*') p++;
  return p === pattern.length;
}
/** Whether a rule covers something, the way OpenCode compares them: "ls *" also covers a bare "ls". */
export function fits(pattern: string, text: string): boolean {
  const [a, b] = [pattern, text].map((s) => s.replaceAll('\\', '/')) as [string, string];
  return covers(a, b) || (a.endsWith(' *') && covers(a.slice(0, -2), b));
}

/**
 * What a job that plans or reviews may do, on top of what OpenCode says for its agent. Choosing the "plan" agent is not
 * enough: a general "allow" in someone's settings also lets that one edit files. Editing is taken away here, and every
 * command asks. No command is free, not even "ls": OpenCode does not ask about "export" in front of it, and that can make
 * "ls" start any program. Fixer's Booth sees the whole line, and answers for you when it can only read: see reads.ts.
 * Nothing gets looser than it was.
 */
export function readOnly(own: Rule[]): Rule[] {
  const shell = own.filter((r) => fits(r.action, 'shell'));
  const from = Math.max(
    0,
    shell.findLastIndex((r) => r.resource === '*'),
  ); // the last rule that fits counts, so nothing before a general one matters
  const rules = shell
    .slice(from)
    .map((r): Rule => ({ action: 'shell', resource: r.resource, effect: r.effect === 'deny' ? 'deny' : 'ask' }));
  return [
    { action: 'shell', resource: '*', effect: 'ask' },
    ...rules,
    { action: 'edit', resource: '*', effect: 'deny' },
    // Other jobs have rules of their own, so starting or telling one would be a way around these.
    { action: 'opencode_api', resource: '*', effect: 'deny' },
    { action: 'opencode_session_prompt', resource: '*', effect: 'deny' },
    // A command starts where this last went, and OpenCode doesn't say where that is.
    { action: 'cd', resource: '*', effect: 'deny' },
  ];
}

/**
 * Asks Hermes to propose jobs for OpenCode in its answer instead of starting them. What "opencode run" starts can't ask
 * you anything: questions are dropped and approvals refused. The page turns each block into a card, see proposals.js.
 * Hermes also hears which models to name, for when you do tell it to start one.
 */
export function handOver(places: Snapshot['places'], repos: string[]): string {
  const line = (work: string, c: Choice | null, more = ''): string =>
    c ? `\n- ${work}: ${c.provider}/${c.id}${c.variant && '#' + c.variant}${more}` : '';
  const lines =
    line('Plans, research and questions', places.street, ', with the agent "plan"') +
    line('Building, fixing and testing', places.room) +
    line('Reviews', places.alley);
  return (
    `When the user wants work on a software project planned, split up or done by OpenCode, propose the jobs in your answer and do not start them, for example with "opencode run": the user does that.

Asking for a plan, build or review in OpenCode, or to "start" or "make" one, means: propose it. Do not do that work yourself. When the user wants all three for the same work, propose only the plan. Only start one yourself when the user says that you should run it without them.

Write each job as a block like this, in the order they should be done. One is enough for small work. Use four backticks, because a job can have code in it:

\`\`\`\`job
project: folder-name
kind: plan
title: A few words
Everything OpenCode needs to know. It does not see this conversation.
\`\`\`\`

kind is "plan" when choices are still open (OpenCode then asks the user), "build" when it is clear what to make, or "review" to check existing work. The user turns a finished plan into a build and a build into a review with one click, so never propose those as separate jobs for the same work.` +
    (repos.length ? `\nProjects: ${repos.slice(0, 40).join(', ')}. Give a new project a new folder name.` : '') +
    (lines &&
      `\n\nIf you do start a job yourself, choose its model by the kind of work, unless you are asked for another one. With "opencode run" that is --model, and --agent for the agent.${lines}`)
  );
}

const text = (v: unknown, max: number): string => (typeof v === 'string' && v.length <= max ? v : '');

export class Places {
  #store: Store;
  #agents: { hermes: Backend | null; opencode: Backend | null };
  #file: string;
  constructor(store: Store, agents: { hermes: Backend | null; opencode: Backend | null }, folder: string) {
    this.#store = store;
    this.#agents = agents;
    this.#file = folder ? join(folder, 'places.json') : '';
    if (!this.#file) return;
    try {
      const { models } = JSON.parse(readFileSync(this.#file, 'utf8')) as { models: Record<string, any> };
      for (const p of SLOTS) {
        const m = models[p];
        const c: Choice = {
          provider: text(m?.provider, 200),
          id: text(m?.id, 300),
          variant: text(m?.variant, 100),
          name: text(m?.name, 200),
        };
        if (c.provider && c.id) store.state.places[p] = c;
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        console.error('The models of the places could not be read:', (e as Error).message);
    }
  }
  /** Sets the model for Hermes, or for new jobs in one place. Without one, the agent decides. */
  async act(a: PlaceAction): Promise<void> {
    let choice: Choice | null = null;
    if (a.model) {
      const [agent, name] =
        a.place === 'hermes' ? [this.#agents.hermes, 'Hermes'] : [this.#agents.opencode, 'OpenCode'];
      const m = (await agent?.models?.())?.models.find((x) => x.provider === a.model!.provider && x.id === a.model!.id);
      if (!m) throw new Refused(`${name} does not have that model any more. Pick another one.`);
      choice = {
        provider: m.provider,
        id: m.id,
        variant: m.variants.includes(a.model.variant) ? a.model.variant : '',
        name: m.name,
      };
    }
    this.#store.state.places = { ...this.#store.state.places, [a.place]: choice };
    this.#store.changed();
    if (!this.#file) return;
    try {
      keep(this.#file, { models: this.#store.state.places });
    } catch (e) {
      console.error('The models of the places are not saved:', (e as Error).message);
    }
  }
}
