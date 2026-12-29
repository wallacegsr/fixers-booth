// The three places, each for one stage of the work: thinking on the street, building in the bar and
// quick orders in the alley. Each can have a model of its own. Those choices are kept in one file.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLACES, Refused, type Backend, type Choice, type Place, type PlaceAction, type Store } from './store.ts';

export interface Rule { action: string; resource: string; effect: 'allow' | 'deny' | 'ask' }

/** Commands that only look. Someone who is thinking may run these, if OpenCode allows them anyway. */
const LOOK = ['cd', 'pwd', 'ls', 'cat', 'head', 'tail', 'wc', 'nl', 'cut', 'stat', 'du', 'echo', 'realpath', 'basename', 'dirname', 'which', 'grep', 'rg', 'jq', 'find',
  'git status', 'git log', 'git diff', 'git show', 'git blame', 'git ls-files', 'git rev-parse', 'git shortlog', 'git describe', 'git branch --show-current'];
/** Ways in which those can still write a file or start something else. */
const TRICKS = ['*>*', '*<<*', '*$(*', '*`*', '*--ou*', '*-delete*', '*-exec*', '*-ok*', '*-fprint*', '*-fls*', '*--pre*', '*--hostname*'];

/** Whether a rule covers something, the way OpenCode compares them: "ls *" also covers a bare "ls". */
const fits = (pattern: string, text: string): boolean => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.').replace(/ \.\*$/, '( .*)?')}$`, 's').test(text);

/**
 * What a job that is only meant to think may do, on top of what OpenCode says for its agent. Choosing the "plan" agent is
 * not enough: a general "allow" in someone's settings also lets that one edit files. Editing is taken away here, and a
 * command that does more than look has to ask. Nothing gets looser than it was, so refusals and questions stay.
 */
export function thinking(own: Rule[]): Rule[] {
  const out: Rule[] = []; const put = (resource: string, effect: Rule['effect']): void => { out.push({ action: 'shell', resource, effect }); }; put('*', 'ask');
  const shell = own.filter((r) => fits(r.action, 'shell')); const from = Math.max(0, shell.findLastIndex((r) => r.resource === '*')); // the last rule that fits counts, so nothing before a general one matters
  for (const r of shell.slice(from)) {
    if (r.effect !== 'allow') { put(r.resource, r.effect); continue; } if (r.resource !== '*') put(r.resource, 'ask');
    for (const c of LOOK) if (fits(r.resource, `${c} x`)) put(`${c} *`, 'allow'); else if (r.resource === c || r.resource.startsWith(`${c} `)) put(r.resource, 'allow');
    for (const t of TRICKS) put(t, 'ask');
  }
  return [...out, { action: 'edit', resource: '*', effect: 'deny' }];
}

const text = (v: unknown, max: number): string => (typeof v === 'string' && v.length <= max ? v : '');

export class Places {
  #store: Store; #agent: Backend | null; #file: string;
  constructor(store: Store, agent: Backend | null, folder: string) {
    this.#store = store; this.#agent = agent; this.#file = folder ? join(folder, 'places.json') : ''; if (!this.#file) return;
    try { const { models } = JSON.parse(readFileSync(this.#file, 'utf8')) as { models: Record<string, any> }; for (const p of PLACES) { const m = models[p]; const c: Choice = { provider: text(m?.provider, 200), id: text(m?.id, 300), variant: text(m?.variant, 100), name: text(m?.name, 200) }; if (c.provider && c.id) store.state.places[p] = c; } }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error('The models of the places could not be read:', (e as Error).message); }
  }
  /** Sets the model for new jobs in one place. Without one, OpenCode decides. */
  async act(a: PlaceAction): Promise<void> {
    let choice: Choice | null = null;
    if (a.model) { const m = (await this.#agent?.models?.())?.models.find((x) => x.provider === a.model!.provider && x.id === a.model!.id); if (!m) throw new Refused('OpenCode does not have that model any more. Pick another one.'); choice = { provider: m.provider, id: m.id, variant: m.variants.includes(a.model.variant) ? a.model.variant : '', name: m.name }; }
    this.#store.state.places = { ...this.#store.state.places, [a.place satisfies Place]: choice }; this.#store.changed(); if (!this.#file) return;
    try { writeFileSync(this.#file + '.new', JSON.stringify({ version: 1, models: this.#store.state.places }), { mode: 0o600 }); renameSync(this.#file + '.new', this.#file); } catch (e) { console.error('The models of the places are not saved:', (e as Error).message); }
  }
}
