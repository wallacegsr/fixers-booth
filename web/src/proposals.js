// Jobs that Hermes proposes for OpenCode: blocks called "job" in its answers. Nothing starts here. You put them on the
// board, and start them from there.
import { el } from './dom.js';
import { kindOf } from './places.js';

const KINDS = { plan: 'street', build: 'room', review: 'alley' };
const HEAD = /^[\s>*-]*(project|kind|title)[\s*]*:(.*)$/i;
const bare = (s) => s.replace(/^[\s*`"'#]+|[\s*`"']+$/g, '');

/** A short name for a text, always the same for the same one. */
function mark(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = Math.imul(h, 33) ^ text.charCodeAt(i);
  return (h >>> 0).toString(36);
}
/** Reads one. Gives nothing if it doesn't say what to do. Small models don't always keep to the form, so most of it can be missing. */
export function proposal(code) {
  const rows = code.split('\n');
  const head = {};
  let at = 0;
  for (; at < rows.length; at++) {
    const m = rows[at].match(HEAD);
    const name = m?.[1].toLowerCase();
    if (rows[at].trim() && (!m || name in head)) break;
    if (m) head[name] = bare(m[2]);
  }
  if (!head.title) head.title = bare(rows[at++] ?? '');
  const title = head.title;
  const body = rows.slice(at).join('\n').trim();
  if (!title) return null;
  const place = KINDS[head.kind?.match(/plan|build|review/i)?.[0].toLowerCase()] ?? '';
  const text = body ? `${title}\n\n${body}` : title;
  return {
    title,
    body,
    text,
    place,
    project: head.project ?? '',
    mark: mark(JSON.stringify([head.project, place, text])),
  };
}
/** The folder that is meant. One that isn't there yet keeps its name, for when you make it. */
export function folderOf(project, repos) {
  const name = project.split('/').findLast(Boolean)?.trim() ?? '';
  const same = (r) => r.toLowerCase() === name.toLowerCase();
  return repos.find((r) => r === name) ?? repos.find(same) ?? (/^\w[\w.-]{0,99}$/.test(name) ? name : '');
}

/** Draws what belongs to a proposal. "get" gives how things stand, "put" puts jobs on the board and "open" opens a card. */
export function createOffer({ get, put, open }) {
  const cardOf = (j) => get().cards.find((c) => c.mark === j.mark);
  /** A row that is drawn again only when what it shows has changed. */
  const row = (what, draw) => {
    const node = el('div', { class: 'offer' });
    let was = '';
    node.again = () => {
      const now = JSON.stringify(what());
      if (now === was) return;
      was = now;
      const had = node.contains(document.activeElement);
      node.replaceChildren(...draw().filter(Boolean));
      if (had) node.querySelector('button')?.focus({ preventScroll: true });
    };
    node.again();
    return node;
  };
  const button = (text, go, main) =>
    el('button', { type: 'button', class: main ? 'act main' : 'act', onclick: go }, text);
  const give = async (e, jobs) => {
    const b = e.currentTarget;
    b.disabled = true;
    await put(jobs.map((j) => ({ ...j, repo: folderOf(j.project, get().repos) })));
    b.disabled = false;
  };
  const every = (n) => (n === 2 ? 'both' : `all ${n}`);
  return {
    one(j) {
      const repo = () => folderOf(j.project, get().repos);
      return row(
        () => [cardOf(j)?.id, repo(), get().repos.includes(repo())],
        () => {
          const c = cardOf(j);
          const r = repo();
          return [
            j.place && kindOf(j.place),
            el('span', {}, !r ? 'No project yet' : get().repos.includes(r) ? r : `${r} (not a project yet)`),
            c
              ? button('Open the card', () => open(get().cards.find((x) => x.id === c.id) ?? c))
              : button('Put on the board', (e) => void give(e, [j]), true),
          ];
        },
      );
    },
    all(jobs) {
      const left = () => jobs.filter((j) => !cardOf(j));
      return row(
        () => left().length,
        () => {
          const n = left().length;
          return [
            el(
              'span',
              {},
              n === jobs.length
                ? `${n} jobs`
                : `${n ? `${jobs.length - n} of ${jobs.length}` : every(jobs.length).replace(/^./, (c) => c.toUpperCase())} on the board`,
            ),
            n > 1 &&
              button(
                `Put ${n === jobs.length ? every(n) : `the other ${n}`} on the board`,
                (e) => void give(e, left()),
                true,
              ),
          ];
        },
      );
    },
  };
}
