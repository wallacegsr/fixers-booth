// Jobs in the archive of OpenCode. This finds one by its title, shows what was said and puts it back in the list of agents.
import { el } from './dom.js';
import { createReader, fully } from './reader.js';
import { PLACES } from './places.js';

export function createArchive(box, { list, read, output, restore, onBoard }) {
  let state = null;
  let next = '';
  let turn = 0;
  let timer = 0;
  const repo = el('select', { 'aria-label': 'Project', onchange: () => void look() });
  const reader = createReader(box, {
    title: 'Archived jobs',
    back: 'All archived jobs',
    search: 'Search titles',
    tools: [repo],
    async list() {
      turn++;
      clearTimeout(timer);
      next = '';
      repo.replaceChildren(...['', ...state.repos].map((r) => el('option', { value: r }, r || 'All projects')));
      const r = await list({ q: '', repo: '', after: '' });
      next = r.next;
      return r.jobs;
    },
    read,
    output,
    onBoard,
    at: (j) => j.at,
    side: (j, say) => say(j.repo),
    about: (j, say) => [say(j.repo), PLACES[j.place].what, j.ended && `last active ${fully(j.ended)}`],
    all: (jobs) => !jobs.length && !reader.query() && !repo.value,
    none: () =>
      reader.query() || repo.value
        ? 'Nothing found. This looks at titles, not at what was said.'
        : 'Nothing here yet. Archive a job that is done with the button next to More.',
    onFind() {
      clearTimeout(timer);
      timer = setTimeout(() => void look(), 250);
    },
    more: () =>
      next && el('button', { type: 'button', class: 'mini more', onclick: () => void look(next) }, 'Show more'),
    foot: (j) => [
      el('p', { class: 'hint' }, 'Restore puts it back in the list of agents, where you can give it more to do.'),
      el(
        'button',
        {
          type: 'button',
          class: 'act main',
          disabled: state.links.opencode !== 'up',
          async onclick(e) {
            e.currentTarget.disabled = true;
            reader.warn('');
            try {
              await restore(j.id);
              box.close();
            } catch (err) {
              reader.warn(err.message);
              reader.drawTalk();
            }
          },
        },
        'Restore',
      ),
    ],
  });
  /** Searches again, or gets the next part of what was found. */
  async function look(after = '') {
    const mine = ++turn;
    try {
      const r = await list({ q: reader.query(), repo: repo.value, after });
      if (mine !== turn) return;
      next = r.next;
      reader.warn('');
      reader.set(after ? [...reader.items(), ...r.jobs] : r.jobs);
      if (after) box.querySelector(`[data-id="${CSS.escape(r.jobs[0]?.id ?? '')}"]`)?.focus();
    } catch (e) {
      if (mine === turn) reader.warn(e.message);
    }
  }
  let stood = '';
  return {
    show: reader.show,
    hide(on) {
      if (on) repo.value = '';
      reader.hide(on);
      if (box.open) void look();
    },
    update(now) {
      state = now;
      if (box.open && stood !== now.links.opencode) reader.drawTalk();
      if (box.open) reader.again();
      stood = now.links.opencode;
    },
  };
}
