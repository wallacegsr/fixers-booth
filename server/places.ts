// The three places, each for one stage of the work: thinking on the street, building in the bar and
// quick orders in the alley. Each can have a model of its own. Those choices are kept in one file.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLACES, Refused, type Backend, type Choice, type Place, type PlaceAction, type Store } from './store.ts';

export interface Rule { action: string; resource: string; effect: 'allow' | 'deny' | 'ask' }

/** Commands that only look, whatever comes after them. Someone who is thinking may run these, if OpenCode allows them anyway. */
const LOOK = ['cd', 'pwd', 'ls', 'cat', 'head', 'tail', 'wc', 'nl', 'cut', 'stat', 'du', 'echo', 'realpath', 'basename', 'dirname', 'which', 'grep', 'git status', 'git ls-files', 'git rev-parse', 'git describe'];
/**
 * Commands that can also write a file or start a program, with the right option. A shell offers too many ways to spell that
 * option to catch them all, so only these exact forms are free. That is also why "find" and "rg" ask: the agent has search
 * tools of its own. A "?" is any one character.
 */
const FORMS = ['git log', 'git log -?', 'git log -??', 'git log --oneline', 'git log --oneline -?', 'git log --oneline -??', 'git diff', 'git diff --stat', 'git diff --staged', 'git diff --cached', 'git diff HEAD', 'git show', 'git show HEAD', 'git show --stat', 'git branch --show-current'];
/** What makes any command do more than look: writing to a file, starting another command, or reading passwords from the environment. */
const TRICKS = ['*>*', '*<<*', '*<(*', '*$*', '*`*', '*/proc/*', '*environ*'];

/** Whether a pattern covers a whole text. "*" stands for any text and "?" for one character. */
function covers(pattern: string, text: string): boolean {
  let p = 0; let t = 0; let star = -1; let from = 0;
  while (t < text.length) {
    if (pattern[p] === '*') { star = p++; from = t; }
    else if (p < pattern.length && (pattern[p] === '?' || pattern[p] === text[t])) { p++; t++; }
    else if (star >= 0) { p = star + 1; t = ++from; } // the last star takes one more character
    else return false;
  }
  while (pattern[p] === '*') p++; return p === pattern.length;
}
/** Whether a rule covers something, the way OpenCode compares them: "ls *" also covers a bare "ls". */
export function fits(pattern: string, text: string): boolean {
  const [a, b] = [pattern, text].map((s) => s.replaceAll('\\', '/')) as [string, string]; return covers(a, b) || (a.endsWith(' *') && covers(a.slice(0, -2), b));
}

/**
 * What a job that is only meant to think may do, on top of what OpenCode says for its agent. Choosing the "plan" agent is
 * not enough: a general "allow" in someone's settings also lets that one edit files. Editing is taken away here, and a
 * command that does more than look has to ask. Nothing gets looser than it was, so refusals and questions stay.
 */
export function thinking(own: Rule[]): Rule[] {
  const out: Rule[] = []; const put = (resource: string, effect: Rule['effect']): void => { out.push({ action: 'shell', resource, effect }); }; put('*', 'ask');
  const shell = own.filter((r) => fits(r.action, 'shell')); const from = Math.max(0, shell.findLastIndex((r) => r.resource === '*')); // the last rule that fits counts, so nothing before a general one matters
  for (const r of shell.slice(from)) {
    if (r.effect !== 'allow') { put(r.resource, r.effect); continue; } const general = r.resource === '*'; if (!general) put(r.resource, 'ask');
    // The tricks only go with what is allowed here. On their own they would turn an earlier refusal into a question.
    const allow = (resource: string): void => { put(resource, 'allow'); if (!general && resource.endsWith('*')) for (const t of TRICKS) put(resource.slice(0, -1) + t, 'ask'); };
    for (const c of LOOK) if (fits(r.resource, `${c} x`)) allow(`${c} *`); else if (r.resource === c || r.resource.startsWith(`${c} `)) allow(r.resource);
    for (const f of FORMS) if (fits(r.resource, f)) put(f, 'allow');
    if (general) for (const t of TRICKS) put(t, 'ask');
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
