// The board: prompts as cards in four lists. Drag one to an agent to give it that prompt.
import { EVERY, LIVE, STATUS, ago, el, sendOnEnter, soon } from './dom.js';
import { PLACES, alsoThere, building } from './places.js';

const LANES = [
  ['todo', 'To do', '待機', 'Prompts you put here wait until you give them to someone.'],
  ['hermes', 'Hermes', '仲介', 'Drop a card here and Hermes starts on it.'],
  ['opencode', 'OpenCode', '作業', 'Drop a card here and OpenCode starts on it.'],
  ['done', 'Done', '完了', 'Nothing finished yet.'],
];

export function createBoard(root, { send, onOpen, onEdit, sure }) {
  let cards = [];
  let state = null;
  let hidden = false;
  let drag = null;
  let press = null;
  let late = false;
  let dropped = -999;
  let shown = '';
  const say = (t) => (hidden ? 'Hidden' : t);
  const list = {};
  const count = {};
  const lanes = {};
  const job = (c) => state.jobs.find((j) => j.id === c.ref);
  const nameOf = (c) =>
    c.timing ? c.timing.to.toUpperCase() : c.by === 'hermes' ? 'HERMES' : c.by ? (job(c)?.code ?? 'OPENCODE') : '';
  const quick = el('textarea', {
    id: 'quick',
    rows: 1,
    maxLength: 20_000,
    placeholder: 'Add a prompt',
    'aria-label': 'Add a prompt to the board',
  });
  const addQuick = () => {
    const text = quick.value.trim();
    if (text)
      void send({ type: 'card-add', text, repo: '', to: 'todo', typed: true }, () => {
        quick.value = '';
      });
  };
  sendOnEnter(quick, addQuick);
  const clear = el(
    'button',
    {
      type: 'button',
      class: 'mini',
      onclick: async () => {
        if (await sure('Clear the Done list?', 'The cards are deleted. The work itself is not touched.', 'Clear'))
          void send({ type: 'cards-clear' });
      },
    },
    'Clear',
  );
  const off = el(
    'p',
    { id: 'unsaved', hidden: true },
    "The board is lost when Fixer's Booth restarts. To keep it, add a volume at /data.",
  );
  const row = el(
    'div',
    { id: 'lanes' },
    LANES.map(
      ([id, name, jp]) =>
        (lanes[id] = el(
          'section',
          { class: 'lane', 'data-lane': id, 'data-jp': jp, 'aria-label': name },
          el(
            'header',
            {},
            el('h2', {}, name),
            el('span', { class: 'jp', 'aria-hidden': 'true' }, jp),
            (count[id] = el('b', {})),
            id === 'done' && clear,
          ),
          id === 'todo' && quick,
          (list[id] = el('ul', {})),
        )),
    ),
  );
  root.append(off, row);

  function doing(c) {
    if (c.status === 'queued') return c.ref ? 'Waiting its turn' : 'Starting';
    if (!LIVE.has(c.status)) return c.note;
    return c.by === 'hermes' ? state.hermes.now : job(c)?.now;
  }
  const made = new Map();
  /** The card that is on the page already, or a new one when anything on it has changed. */
  function card(c) {
    const who = nameOf(c);
    const now = doing(c);
    const time = c.timing
      ? [`Starts ${soon(c.timing.at)}`, EVERY[c.timing.every]].filter(Boolean).join(', ')
      : ago(c.moved);
    const key = JSON.stringify([c, who, now, time, hidden]);
    const old = made.get(c.id);
    if (old?.key === key) return old.node;
    const node = draw(c, who, now, time);
    old?.node.replaceWith(node);
    made.set(c.id, { key, node });
    return node;
  }
  function draw(c, who, now, time) {
    const live = LIVE.has(c.status);
    return el(
      'li',
      {
        class: 'card',
        'data-id': c.id,
        'data-status': c.timing ? 'planned' : c.status || 'idle',
        'aria-busy': String(c.busy),
      },
      el(
        'button',
        {
          type: 'button',
          class: 'open',
          onclick: () => {
            if (performance.now() - dropped > 150) onOpen(c);
          },
        },
        el(
          'span',
          { class: 'by' },
          who && el('b', {}, who),
          (c.timing || c.status) && el('i', {}, c.timing ? 'Scheduled' : STATUS[c.status]),
        ),
        el('strong', {}, say(c.title)),
        c.timing && el('span', { class: 'time' }, time),
        now && el('span', { class: 'doing', title: live ? '' : now }, live ? say(now) : now),
        el(
          'small',
          {},
          [(c.timing?.to ?? c.by) !== 'hermes' && PLACES[c.place]?.what, c.repo && say(c.repo), !c.timing && time]
            .filter(Boolean)
            .join(' · '),
        ),
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'more',
          'aria-label': 'Card options',
          title: 'Card options',
          onclick: () => onEdit(c),
        },
        '⋯',
      ),
    );
  }
  function render() {
    if (!state || root.hidden) return;
    if (drag) {
      late = true;
      return;
    }
    const key = JSON.stringify([
      cards,
      state.links,
      hidden,
      state.hermes.now,
      state.jobs.map((j) => [j.id, j.code, j.now]),
      Math.floor(Date.now() / 60_000),
    ]);
    if (key === shown) return;
    shown = key;
    const at = document.activeElement?.closest?.('.card')?.dataset.id;
    const which = document.activeElement?.className;
    for (const [id, , , hint] of LANES) {
      const mine = cards.filter((c) => c.lane === id);
      const link = state.links[id];
      lanes[id].hidden = link === 'off' && !mine.length;
      lanes[id].toggleAttribute('data-off', !!link && link !== 'up');
      count[id].textContent = mine.length || '';
      const want = mine.length
        ? mine.map(card)
        : [el('li', { class: 'none' }, link === 'down' ? 'Not connected.' : hint)];
      const has = list[id].children;
      want.forEach((li, i) => {
        if (has[i] !== li) list[id].insertBefore(li, has[i] ?? null);
      });
      while (has.length > want.length) list[id].lastChild.remove();
    }
    const left = new Set(cards.map((c) => c.id));
    for (const id of made.keys()) if (!left.has(id)) made.delete(id);
    clear.hidden = !cards.some((c) => c.lane === 'done');
    if (at) root.querySelector(`[data-id="${at}"] .${which || 'open'}`)?.focus({ preventScroll: true });
  }

  /** Every move ends up here, by hand or from the card's own page. */
  async function move(c, to, before = '', more = {}) {
    const agent = to === 'hermes' || to === 'opencode';
    if (to === c.lane && !more.again) return send({ type: 'card-move', card: c.id, to, before });
    if (to === 'opencode' && !state.repos.includes(more.repo || c.repo)) return onEdit(c, 'opencode');
    if (
      to === 'done' &&
      c.timing &&
      !(await sure('End this schedule?', 'The card moves to Done and no longer starts by itself.', 'End it'))
    )
      return undefined;
    // The card's own page says this already.
    const others =
      to === 'opencode' && !('place' in more) && (c.place || 'room') === 'room'
        ? building(state.jobs, c.repo, c.ref)
        : [];
    const twice = others.length
      ? ` ${alsoThere(others)} in this project, and two builds can change the same files.`
      : '';
    if (LIVE.has(c.status)) {
      const kept =
        c.by === 'hermes'
          ? 'Jobs that Hermes already started in OpenCode keep running.'
          : 'Changes it already made stay in the project.';
      if (
        !(await sure(
          `Stop ${nameOf(c)} first?`,
          (agent
            ? `${to === 'hermes' ? 'Hermes' : 'OpenCode'} gets the same prompt and starts from the beginning. `
            : '') +
            kept +
            twice,
          agent ? 'Stop and hand over' : 'Stop and move',
        ))
      )
        return undefined;
      more.stop = true;
    } else if (twice && !(await sure('Start a second build here?', twice.trim(), 'Start anyway'))) return undefined;
    return send({ type: 'card-move', card: c.id, to, before, ...more });
  }

  // ---- dragging: at once with a mouse, after a short press on a touch screen, so the lists can still be scrolled
  function lift(e) {
    const { li, c, x, y } = press;
    press = null;
    const b = li.getBoundingClientRect();
    const ghost = li.cloneNode(true);
    ghost.classList.add('ghost');
    ghost.style.width = b.width + 'px';
    ghost.inert = true;
    document.body.append(ghost);
    li.classList.add('held');
    drag = {
      li,
      c,
      ghost,
      dx: x - b.left,
      dy: y - b.top,
      x: e.clientX,
      y: e.clientY,
      slot: el('li', { class: 'slot' }),
      lane: null,
      before: 'end',
    };
    root.dataset.drag = '';
    try {
      root.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is already gone */
    }
    getSelection()?.removeAllRanges();
    follow();
    requestAnimationFrame(scroll);
  }
  function follow() {
    const { ghost, dx, dy, x, y, slot, li } = drag;
    ghost.style.transform = `translate(${x - dx}px, ${y - dy}px) rotate(1.5deg)`;
    const over = document.elementFromPoint(x, y)?.closest?.('.lane');
    const ok = over && !over.hasAttribute('data-off') ? over : null;
    if (drag.lane !== ok) {
      drag.lane?.removeAttribute('data-over');
      ok?.setAttribute('data-over', '');
      drag.lane = ok;
    }
    if (!ok) {
      slot.remove();
      return;
    }
    const ul = list[ok.dataset.lane];
    const next = [...ul.querySelectorAll('.card')].find(
      (k) => k !== li && y < k.getBoundingClientRect().top + k.offsetHeight / 2,
    );
    drag.before = next?.dataset.id ?? 'end';
    if (slot.parentNode !== ul || slot.nextSibling !== (next ?? null)) ul.insertBefore(slot, next ?? null);
  }
  function scroll() {
    if (!drag) return;
    const near = (v, a, z) => (v < a + 50 ? v - a - 50 : v > z - 50 ? v - z + 50 : 0) / 5;
    const r = row.getBoundingClientRect();
    const side = near(drag.x, r.left, r.right);
    if (side) row.scrollLeft += side;
    if (drag.lane) {
      const ul = list[drag.lane.dataset.lane];
      const b = ul.getBoundingClientRect();
      const v = near(drag.y, b.top, b.bottom);
      if (v) ul.scrollTop += v;
    }
    if (side) follow();
    requestAnimationFrame(scroll);
  }
  function drop(keep) {
    if (press) {
      clearTimeout(press.timer);
      press = null;
    }
    if (!drag) return;
    const { li, c, ghost, slot, lane, before } = drag;
    ghost.remove();
    slot.remove();
    li.classList.remove('held');
    lane?.removeAttribute('data-over');
    delete root.dataset.drag;
    drag = null;
    dropped = performance.now();
    if (keep && lane) {
      const to = lane.dataset.lane;
      const mine = cards.filter((k) => k.lane === to);
      const at = mine.findIndex((k) => k.id === c.id);
      if (at < 0 || before !== (mine[at + 1]?.id ?? 'end')) void move(c, to, before);
    }
    if (late) {
      late = false;
      shown = '';
      render();
    }
  }
  root.addEventListener('pointerdown', (e) => {
    const li = e.target.closest('.card');
    if (!li || e.button || !e.isPrimary || e.target.closest('.more')) return;
    const c = cards.find((k) => k.id === li.dataset.id);
    if (!c || c.busy) return;
    press = { li, c, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch', timer: 0 };
    if (press.touch)
      press.timer = setTimeout(() => {
        if (press) {
          lift(e);
        }
      }, 320);
  });
  root.addEventListener('pointermove', (e) => {
    if (drag) {
      drag.x = e.clientX;
      drag.y = e.clientY;
      follow();
    } else if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) {
      if (press.touch) {
        clearTimeout(press.timer);
        press = null;
      } else lift(e);
    }
  });
  root.addEventListener('pointerup', () => drop(true));
  root.addEventListener('pointercancel', () => drop(false));
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag) {
      e.preventDefault();
      drop(false);
    }
  });
  root.addEventListener(
    'touchmove',
    (e) => {
      if (drag) e.preventDefault();
    },
    { passive: false },
  );
  root.addEventListener('contextmenu', (e) => {
    if (drag || press?.touch) e.preventDefault();
  });
  root.addEventListener('dragstart', (e) => e.preventDefault());
  setInterval(render, 30_000);

  return {
    update(next) {
      state = next;
      cards = state.cards;
      off.hidden = state.saved;
      render();
    },
    open(on) {
      root.hidden = !on;
      if (on) {
        shown = '';
        render();
      } else drop(false);
    },
    hide(on) {
      hidden = on;
      render();
    },
    move,
  };
}
