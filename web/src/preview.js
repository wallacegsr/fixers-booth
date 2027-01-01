// Shows what an agent made, next to the agent itself: the pictures it named, and the app it works on. A running app has an
// address of its own, so it can't touch this page.
import { copyButton, el, put } from './dom.js';

const GUIDE = 'https://github.com/wallacegsr/fixers-booth/blob/main/docs/previews.md#show-the-running-app';
const KEPT = 12;
const mini = (text, onclick, props) => el('button', { type: 'button', class: 'mini', onclick, ...props }, text);
const field = (props) => el('input', { type: 'text', autocomplete: 'off', spellcheck: false, ...props });

export function createPreview(root, { list, read, look, act, onOpen, onBack }) {
  let state = null;
  let hidden = false;
  let what = null; // { names, at, folder }, { name, src } or { repo, port, page }
  let turn = 0; // an answer that comes late must not end up in something newer
  let timer = 0;
  let known = new Map(); // pictures that were read, or are being read

  const title = el('h2');
  const place = el('small');
  const note = el('p', { class: 'hint', role: 'status' });
  const body = el('div', { class: 'body' });
  const tools = el('span', { class: 'does' });
  root.append(
    el(
      'header',
      {},
      mini('Back', () => onBack()),
      el('div', {}, title, place),
      tools,
    ),
    note,
    body,
  );
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return onBack();
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (by && what?.names && !e.target.closest('input, select')) {
      e.preventDefault();
      step(by);
    }
    return undefined;
  });
  const say = (text) => put(note, text);
  /** Starts with something else. */
  function begin(next, name, where) {
    what = next;
    turn++;
    clearTimeout(timer);
    put(title, name);
    put(place, where);
    say('');
    tools.replaceChildren();
    body.replaceChildren();
    onOpen();
  }

  // ---- pictures
  const image = el('img', {
    onclick: () => {
      image.classList.toggle('full');
    },
    title: 'Click for its real size, and again to fit',
  });
  const pathOf = (i) => `${what.folder === '/' ? '' : what.folder}/${what.names[i]}`;
  function get(path) {
    if (!known.has(path)) {
      const got = read(path);
      got.catch(() => known.delete(path));
      known.set(path, got);
      if (known.size > KEPT) known.delete(known.keys().next().value);
    }
    return known.get(path);
  }
  function step(by) {
    what.at = (what.at + by + what.names.length) % what.names.length;
    void picture();
  }
  async function picture() {
    const mine = ++turn;
    const { names, at } = what;
    put(title, names[at]);
    for (const [i, b] of [...body.querySelectorAll('.names button')].entries()) {
      b.setAttribute('aria-pressed', String(i === at));
      if (i === at) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    const slow = setTimeout(() => mine === turn && say('Reading…'), 300);
    try {
      const src = await get(pathOf(at));
      if (mine !== turn) return;
      image.alt = names[at];
      image.src = src;
      image.hidden = false;
      say(what.more ? `The folder has more pictures than fit here. These are ${names.length} of them.` : '');
      if (names.length > 1) get(pathOf((at + 1) % names.length)).catch(() => {}); // most likely the next one you want
    } catch (e) {
      if (mine !== turn) return;
      image.hidden = true;
      say(e.message);
    } finally {
      clearTimeout(slow);
    }
  }
  const frameFor = (img) => {
    img.classList.remove('full');
    return el('div', { class: 'shown', tabIndex: 0 }, img);
  };
  /** Opens a picture or a folder that a job named. "near" has the folders it named along with it. */
  async function pictures(id, path, near) {
    known = new Map(); // it can be made anew under the same name
    begin({ names: [], at: 0 }, path, '');
    const mine = turn;
    say('Looking…');
    let got;
    try {
      got = await list(id, path, near);
    } catch (e) {
      if (mine === turn) say(e.message);
      return;
    }
    if (mine !== turn) return;
    const { folder, name, names, more } = got;
    what = { folder, names, more, at: Math.max(0, names.indexOf(name)) };
    put(place, folder);
    const several = names.length > 1;
    tools.replaceChildren(
      ...(several ? [mini('Previous', () => step(-1)), mini('Next', () => step(1))] : []),
      copyButton('Copy path', () => pathOf(what.at)),
      mini('Reload', () => void pictures(id, pathOf(what.at), [])),
    );
    image.hidden = true;
    const shown = frameFor(image);
    body.replaceChildren(
      ...(several
        ? [
            el(
              'div',
              { class: 'names', role: 'group', 'aria-label': 'Pictures in this folder' },
              ...names.map((n, i) => mini(n, () => step(i - what.at))),
            ),
          ]
        : []),
      shown,
    );
    shown.focus({ preventScroll: true });
    void picture();
  }
  /** Opens a picture that is here already, from what a step gave back. */
  function still(name, src) {
    begin({ name, src }, name, '');
    image.alt = name;
    image.src = src;
    image.hidden = false;
    const shown = frameFor(image);
    body.replaceChildren(shown);
    shown.focus({ preventScroll: true });
  }

  // ---- a running app
  const page = field({ maxLength: 2000, placeholder: '/', 'aria-label': 'Page of the app' });
  const ports = el('select', {
    'aria-label': 'What is shown',
    onchange: () => {
      what.port = Number(ports.value);
      void go();
    },
  });
  const where = el(
    'form',
    {
      class: 'where',
      onsubmit: (e) => {
        e.preventDefault();
        void go();
      },
    },
    ports,
    page,
    el('button', { class: 'mini' }, 'Go'),
  );
  const stopper = () =>
    mini('Stop', () => void run({ type: 'app-stop' }), { title: 'Stops what was started from here' });
  const stop = stopper();
  const phone = mini(
    'Phone size',
    () => {
      const on = body.classList.toggle('phone');
      phone.setAttribute('aria-pressed', String(on));
    },
    { class: 'mini wide-only', 'aria-pressed': 'false' },
  );
  const starts = el('div', { class: 'starts' });
  const out = el('pre');
  const view = el('div', { class: 'app' });
  /** An address that works once, for a minute. */
  const link = async () => {
    const path = page.value.trim().replace(/^https?:\/\/[^/]+/, '') || '/';
    return (await act({ type: 'app-open', repo: what.repo, port: what.port, path: path.replace(/^(?!\/)/, '/') })).text;
  };
  async function go() {
    const mine = ++turn;
    what.shown = what.port;
    try {
      const src = await link();
      if (mine !== turn) return;
      say(what.said ?? '');
      // A new one each time, so going back in the browser still leads away from here.
      view.replaceChildren(
        el('iframe', {
          src,
          title: `${what.repo}, port ${what.port}`,
          sandbox: 'allow-scripts allow-same-origin allow-forms allow-popups allow-downloads allow-pointer-lock',
          referrerPolicy: 'no-referrer',
        }),
      );
    } catch (e) {
      if (mine !== turn) return;
      what.shown = 0;
      view.replaceChildren();
      say(e.message);
      clearTimeout(timer);
      timer = setTimeout(check, 10_000);
      return;
    }
    void check();
  }
  async function tab() {
    const w = open('about:blank', '_blank'); // now, because browsers only allow this right after a click
    if (!w) return say('Your browser held back the new tab.');
    w.opener = null;
    try {
      w.location.replace(await link());
    } catch (e) {
      w.close();
      say(e.message);
    }
    return undefined;
  }
  /** Starts or stops the app. */
  async function run(action) {
    const { repo } = what;
    for (const b of [stop, ...starts.querySelectorAll('button')]) b.disabled = true;
    let trouble = '';
    try {
      await act({ ...action, repo });
      if (what?.repo === repo) what.waits = action.type === 'app-start' ? Date.now() + 180_000 : 0;
    } catch (e) {
      trouble = e.message;
    }
    stop.disabled = false;
    if (what?.repo === repo) await check(trouble);
  }
  /** Looks what runs, now and again for as long as this is open. */
  async function check(trouble = '') {
    clearTimeout(timer);
    if (root.hidden || hidden || !what?.repo || !state?.preview) return;
    const mine = turn;
    let now = null;
    if (!document.hidden) {
      try {
        now = await look(what.repo);
      } catch (e) {
        trouble ||= e.message;
      }
      if (mine !== turn || root.hidden) return;
      if (trouble) say(trouble);
      if (now) running(now, trouble);
    }
    clearTimeout(timer);
    timer = setTimeout(check, !what.shown && Date.now() < what.waits ? 1200 : 10_000);
  }
  function running({ apps, scripts, mine }, trouble) {
    const on = apps.find((a) => a.port === what.port) ?? apps[0];
    stop.hidden = !mine?.running;
    where.hidden = tools.hidden = !on;
    const several = JSON.stringify(apps);
    if (ports.dataset.has !== several) {
      ports.dataset.has = several;
      ports.replaceChildren(...apps.map((a) => el('option', { value: a.port }, `${a.name} :${a.port}`)));
    }
    if (on) {
      starts.hidden = out.hidden = true;
      what.said =
        what.port && what.port !== on.port ? `Nothing runs on port ${what.port}. This is port ${on.port}.` : '';
      what.port = on.port;
      ports.value = String(on.port);
      if (what.shown !== on.port) void go();
      return;
    }
    if (what.shown) view.replaceChildren();
    what.shown = 0;
    const busy = mine?.running;
    if (!trouble)
      say(
        busy
          ? Date.now() < what.waits
            ? `Starting with ${mine.name}…`
            : `${mine.name} is running, but nothing in ${what.repo} answers to a browser yet.`
          : mine
            ? `${mine.name} ended by itself. This is the last it said:`
            : scripts.length
              ? `Nothing runs in ${what.repo} now. Start it here, which uses no tokens:`
              : `Nothing runs in ${what.repo} now, and its package.json has no script to start it with. Ask an agent to start it.`,
      );
    out.hidden = !mine?.out;
    put(out, mine?.out ?? '');
    out.scrollTop = out.scrollHeight;
    starts.hidden = false;
    starts.replaceChildren(
      ...(busy
        ? [stopper()]
        : scripts.map((s, i) =>
            el(
              'div',
              {},
              el(
                'button',
                {
                  type: 'button',
                  class: 'act' + (i ? '' : ' main'),
                  onclick: () => void run({ type: 'app-start', script: s.name }),
                },
                s.command,
              ),
              el('code', {}, s.does),
            ),
          )),
    );
  }
  function app(repo, port = 0, to = '') {
    begin({ repo, port, shown: 0, waits: 0 }, repo, '');
    page.value = to;
    if (!state?.preview) {
      note.replaceChildren(
        'A running app can be shown here once it has an address of its own, so it can never touch this page. ',
        el('a', { href: GUIDE, target: '_blank', rel: 'noopener noreferrer' }, 'How to set that up'),
      );
      return;
    }
    view.replaceChildren();
    starts.replaceChildren();
    out.hidden = where.hidden = tools.hidden = true;
    tools.replaceChildren(
      mini('Reload', () => void go()),
      phone,
      mini('New tab', () => void tab()),
      stop,
    );
    body.replaceChildren(where, starts, out, view);
    say('Looking what runs…');
    void check();
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void check();
  });

  const clear = () => {
    turn++;
    clearTimeout(timer);
    what = null;
    known = new Map();
    image.removeAttribute('src');
    tools.replaceChildren();
    body.replaceChildren();
    view.replaceChildren();
  };
  return {
    pictures,
    still,
    app,
    open(on) {
      root.hidden = !on;
      if (!on && what) clear();
    },
    update(next) {
      state = next;
    },
    hide(on) {
      hidden = on;
      if (!on || !what) return;
      clear();
      put(title, 'Hidden');
      put(place, '');
      say('Press "Show details", then open it again.');
    },
  };
}
