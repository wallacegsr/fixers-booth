// Earlier conversations with Hermes. Hermes keeps them; this shows them, and goes on in one or deletes it when asked to.
import { el } from './dom.js';
import { createReader, fully, when } from './reader.js';

export function createHistory(box, { list, read, output, run, sure, count, onBoard, onDone, offer }) {
  let state = null;
  const button = (text, kind, onclick, disabled) =>
    el('button', { type: 'button', class: 'act ' + kind, disabled: !!disabled, onclick }, text);
  const done = () => {
    box.close();
    onDone();
  };
  const reader = createReader(box, {
    title: 'History',
    back: 'All conversations',
    search: 'Search titles and first words',
    list,
    read,
    output,
    onBoard,
    offer,
    at: (t) => t.last,
    side: (t) => (t.current ? 'Now' : when(t.last)),
    about: (t) => [t.last && fully(t.last)],
    all: (talks) => !talks.length,
    /** The ones with all the words in them, in any order. */
    match(talks, text) {
      const wanted = text.toLowerCase().split(/\s+/);
      return talks.filter((t) => wanted.every((w) => `${t.title} ${t.first}`.toLowerCase().includes(w)));
    },
    none: (talks) =>
      talks.length
        ? 'Nothing found. This looks at titles and first words, not at everything that was said.'
        : 'No conversations yet. They appear here after your first request to Hermes.',
    foot(t, got) {
      const busy = ['working', 'needs'].includes(state.hermes.status);
      const size = Math.round(got.size / 100) * 100;
      const off = busy || state.links.hermes !== 'up';
      const hint = t.current
        ? 'You are in this conversation now.'
        : busy
          ? 'Hermes is working. You can go on with this one when it is done.'
          : size > 40_000
            ? `This is a long one. Hermes reads about ${count(size)} tokens again with every request in it, and may say it is too long.`
            : `Hermes reads this again with every request in it: about ${size < 1000 ? 'a thousand' : count(size)} tokens.`;
      return [
        el('p', { class: 'hint' }, hint),
        ...(t.current
          ? [button('Go to it', '', done)]
          : [
              button('Delete', 'stop', (e) => void remove(t, e.currentTarget), off),
              button(
                'Continue',
                'main',
                async (e) => {
                  e.currentTarget.disabled = true;
                  reader.warn('');
                  try {
                    await run({ type: 'continue', id: 'hermes', talk: t.id });
                    done();
                  } catch (err) {
                    reader.warn(err.message);
                    reader.drawTalk();
                  }
                },
                off,
              ),
            ]),
      ];
    },
  });
  async function remove(t, button) {
    const yes = await sure(
      `Delete "${reader.name(t)}"?`,
      "This can't be undone. Hermes deletes the conversation, but its log and its memory can still have parts of it. OpenCode jobs it started, your cards and backups are not deleted.",
      'Delete',
    );
    if (!yes) return;
    reader.warn('');
    button.disabled = true;
    try {
      await run({ type: 'forget', id: 'hermes', talk: t.id });
    } catch (e) {
      reader.drawTalk();
      return reader.warn(e.message);
    }
    await reader.drop(t.id);
  }
  let stood = '';
  return {
    show: reader.show,
    hide: reader.hide,
    update(next) {
      state = next;
      const now = next.hermes.status + next.links.hermes;
      if (box.open && now !== stood) reader.drawTalk();
      if (box.open) reader.again();
      stood = now;
    },
  };
}
