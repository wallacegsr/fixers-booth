/** Builds an element. Text always goes in as text, so nothing an agent writes can become markup. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
/** How everything stands after an update, which has only the parts and the jobs that changed. */
export function merge(was, { ids, jobs, ...rest }) {
  const known = new Map([...(was?.jobs ?? []), ...jobs].map((j) => [j.id, j]));
  return { ...was, ...rest, jobs: (ids ?? was.jobs.map((j) => j.id)).map((id) => known.get(id)) };
}
/** Writes a text only when it is another one: the same words again would still make the browser lay out the page. */
export const put = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};
export const STATUS = {
  idle: 'Idle',
  working: 'Working',
  needs: 'Needs you',
  paused: 'Paused',
  error: 'Error',
  done: 'Finished',
  queued: 'Queued',
  stopped: 'Stopped',
};
export const LIVE = new Set(['queued', 'working', 'needs', 'paused']);
export const ago = (t) => {
  const m = Math.floor((Date.now() - t) / 60_000);
  return m < 1
    ? 'just now'
    : m < 60
      ? `${m} min ago`
      : m < 1440
        ? `${Math.floor(m / 60)} h ago`
        : `${Math.floor(m / 1440)} d ago`;
};

const midnight = (t) => new Date(t).setHours(0, 0, 0, 0);
/** A time to come, the way you would say it. */
export function soon(t) {
  const time = new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const days = Math.round((midnight(t) - midnight(Date.now())) / 86_400_000);
  const day =
    days < 7
      ? (['today', 'tomorrow'][days] ?? new Date(t).toLocaleDateString('en', { weekday: 'long' }))
      : new Date(t).toLocaleDateString('en', { day: 'numeric', month: 'short' });
  return `${day} ${time}`;
}
/**
 * When a limit resets, on the clock where you are: "Today 8:50 PM", "Wed 10:00 AM", or with a date when that is a week or more
 * away. Providers can be a fraction of a second off, which would make 10:00 read as 9:59, so it is rounded to the minute.
 */
export function resets(at, now = Date.now()) {
  const t = Math.round(at / 60_000) * 60_000;
  const time = new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const days = Math.round((midnight(t) - midnight(now)) / 86_400_000);
  if (!days) return `Today ${time}`;
  const near = days < 7;
  const day = new Date(t).toLocaleDateString('en', near ? { weekday: 'short' } : { month: 'short', day: 'numeric' });
  return near ? `${day} ${time}` : `${day}, ${time}`;
}
export const EVERY = { '': '', day: 'every day', weekday: 'every weekday', week: 'every week' };

/** Copies text. The second way is for pages without HTTPS, where browsers offer no clipboard. */
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* try the old way */
  }
  const back = document.activeElement;
  const box = el('textarea', { value: text, class: 'away', readOnly: true });
  document.body.append(box);
  box.select();
  const ok = document.execCommand('copy');
  box.remove();
  back?.focus?.({ preventScroll: true });
  return ok;
}
export const copyButton = (label, text) =>
  el(
    'button',
    {
      type: 'button',
      class: 'mini',
      onclick: async (e) => {
        const b = e.currentTarget;
        const ok = await copy(typeof text === 'function' ? text() : text);
        b.textContent = ok ? 'Copied' : 'Could not copy';
        setTimeout(() => {
          b.textContent = label;
        }, 1300);
      },
    },
    label,
  );

/** Changed lines in colour. The plus and minus signs stay, so the colour is not the only sign. */
export const diff = (text) =>
  text
    .split('\n')
    .map((l) =>
      el(
        'span',
        { class: l.startsWith('+') ? 'plus' : l.startsWith('-') ? 'minus' : l.startsWith('@@') ? 'at' : '' },
        l + '\n',
      ),
    );

/** Dragging selects text, also from, to and through headings that fold. Only a real click folds. */
export function readable(box) {
  let from = null;
  const done = () => {
    box.removeAttribute('data-drag');
    removeEventListener('pointerup', done);
    removeEventListener('pointercancel', done);
  };
  box.addEventListener('pointerdown', (e) => {
    addEventListener('pointerup', done);
    addEventListener('pointercancel', done);
    from = e.button || e.target.closest('button') ? null : [e.clientX, e.clientY];
    box.toggleAttribute('data-drag', !!from && e.pointerType === 'mouse');
  });
  box.addEventListener(
    'click',
    (e) => {
      if (
        from &&
        e.detail &&
        e.target.closest('summary') &&
        Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 4 &&
        !getSelection().isCollapsed
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
      from = null;
    },
    true,
  );
}

/** Gives a dialog its title and a Close button. A click next to it closes it too. */
export function dialog(box, title) {
  box.prepend(
    el(
      'header',
      {},
      el('h2', {}, title),
      el('button', { type: 'button', class: 'act', onclick: () => box.close() }, 'Close'),
    ),
  );
  box.addEventListener('click', (e) => {
    if (e.target === box) box.close();
  });
}

let touch; // asked when it is first needed, so tests without a browser can use this file
export const byTouch = () => (touch ??= matchMedia('(pointer: coarse)')).matches;
/** Enter sends, Ctrl+Enter (or Shift, or Cmd on a Mac) starts a new line. On a touch screen Enter stays a new line. */
export function sendOnEnter(box, send = () => box.form.requestSubmit()) {
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return; // still choosing Japanese or Chinese characters
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      if (!document.execCommand('insertText', false, '\n'))
        box.setRangeText('\n', box.selectionStart, box.selectionEnd, 'end');
    } else if (!e.shiftKey && !e.altKey && !byTouch()) {
      e.preventDefault();
      send();
    }
  });
}
