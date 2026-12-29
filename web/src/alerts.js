// Alerts for when an agent needs you or is done. The ones in this browser come from this open page, while you are looking at
// something else. The ones for your phone come from the server, and are only set up and tested here.
import { el } from './dom.js';

const WORDS = { needs: 'needs you', done: 'is done', error: 'stopped with an error' };
const MARKS = {
  needs: ['#ffe11a', '...##......##......##......##..............##...'],
  done: ['#5ef08a', '.......#......##.#...##..##.##....###......#....'],
  error: ['#ff5a70', '.##..##...####.....##......##.....####...##..##.'],
};

/** A small pixel picture in the colour of the status. */
function icon(what) {
  const [colour, dots] = MARKS[what];
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#0a0616';
  x.fillRect(0, 0, 64, 64);
  x.fillStyle = colour;
  x.fillRect(0, 0, 4, 64);
  [...dots].forEach((d, i) => {
    if (d === '#') x.fillRect((i % 8) * 8, 8 + Math.floor(i / 8) * 8, 8, 8);
  });
  return c.toDataURL();
}

export function createAlerts(button, box, { on, onSave, onOpen, test }) {
  const can = () => 'Notification' in window && isSecureContext;
  const opened = Date.now();
  const last = new Map();
  const shown = new Map();
  let hidden = false;
  let first = true;
  let finished = 0;
  let far = null;
  let active = on && can() && Notification.permission === 'granted';
  const away = () => document.visibilityState !== 'visible' || !document.hasFocus();
  const drop = (id) => {
    shown.get(id)?.close();
    shown.delete(id);
  };
  function pop(id, title, body, tag, what) {
    const n = new Notification(title, {
      body,
      tag: 'booth-' + tag,
      icon: icon(what),
      requireInteraction: what === 'needs',
    });
    drop(id);
    shown.set(id, n);
    n.addEventListener('click', () => {
      window.focus();
      if (id) onOpen(id);
      n.close();
    });
  }

  // ---- what you can set
  const line = () => el('p', { class: 'hint', role: 'status' });
  const near = { note: line(), go: el('button', { type: 'button', class: 'act', onclick: () => void turn() }) };
  const there = {
    note: line(),
    said: line(),
    go: el('button', { type: 'button', class: 'act', onclick: () => void attempt() }, 'Send a test'),
  };
  box.append(
    el(
      'header',
      {},
      el('h2', {}, 'Alerts'),
      el('button', { type: 'button', class: 'act', onclick: () => box.close() }, 'Close'),
    ),
    el('p', { class: 'hint' }, 'For when an agent needs you, finishes, or stops with an error.'),
    el('section', {}, el('h3', {}, 'In this browser'), near.note, near.go),
    el('section', {}, el('h3', {}, 'On your phone'), there.note, there.go, there.said),
  );
  box.addEventListener('click', (e) => {
    if (e.target === box) box.close();
  });
  const look = (why) => {
    button.setAttribute('aria-pressed', String(active || !!far));
    near.go.textContent = active ? 'Turn off' : 'Turn on';
    near.go.setAttribute('aria-pressed', String(active));
    near.note.textContent =
      why ??
      (active
        ? 'On, for as long as this page is open. They come while you are looking at something else.'
        : 'Off. They come while this page is open and you are looking at something else.');
    near.note.classList.toggle('warn', !!why);
    there.go.hidden = !far;
    there.note.textContent = far
      ? `On. They go to ${far.to} when nobody has touched this page for a while, and only say who needs you.`
      : 'Not set up. They can go to ntfy or Home Assistant, also when this page is closed. The install guide on GitHub shows how.';
    if (far?.trouble) say(far.trouble, true);
    else if (there.said.classList.contains('warn')) say('');
  };
  const say = (text, bad) => {
    there.said.textContent = text;
    there.said.classList.toggle('warn', !!bad);
  };
  async function attempt() {
    there.go.disabled = true;
    say('Sending…');
    try {
      await test();
      say('Sent. It should be there in a moment.');
    } catch (e) {
      say(e.message, true);
    }
    there.go.disabled = false;
  }
  async function turn() {
    if (active) {
      active = false;
      onSave(false);
      return look();
    }
    if (!can())
      return look(
        isSecureContext ? 'This browser has no alerts.' : 'Browsers only allow alerts on pages opened over HTTPS.',
      );
    if (Notification.permission === 'default') await Notification.requestPermission();
    if (Notification.permission !== 'granted')
      return look(
        "Your browser blocks alerts from this page. Allow notifications for it in the browser's site settings, then try again.",
      );
    try {
      pop(
        '',
        'Alerts are on',
        'They come while this page is open and you are looking at something else.',
        'on',
        'done',
      );
    } catch {
      return look('This browser cannot show alerts from an open page. A browser on a computer can.');
    }
    active = true;
    onSave(true);
    return look();
  }
  button.addEventListener('click', () => {
    look();
    say('');
    if (far?.trouble) say(far.trouble, true);
    box.showModal();
  });
  look();
  addEventListener('focus', () => {
    for (const id of [...shown.keys()]) drop(id);
  });

  return {
    hide(on) {
      hidden = on;
    },
    /** Compares with what was known before. Work that ended before this page was opened is old news. */
    watch(state) {
      if (JSON.stringify(far) !== JSON.stringify(state.alerts)) {
        far = state.alerts;
        look();
      }
      const all = [
        ...(state.links.hermes === 'up'
          ? [{ id: 'hermes', code: 'Hermes', title: '', started: 0, ...state.hermes }]
          : []),
        ...state.jobs,
      ];
      for (const a of all) {
        const now = a.status === 'needs' ? 'needs ' + a.ask?.id : a.status;
        const was = last.get(a.id);
        if (was === now) continue;
        last.set(a.id, now);
        drop(a.id);
        // Hermes is also idle after you stop it, which is not the same as done.
        const done = a.id === 'hermes' && now === 'idle' && a.finished > finished;
        if (a.id === 'hermes' && now === 'idle') finished = a.finished;
        if (first) continue;
        const what = done ? 'done' : WORDS[a.status] ? a.status : '';
        if (!what || !active || !away() || (was === undefined && what !== 'needs' && a.started < opened)) continue;
        try {
          pop(
            a.id,
            `${a.code} ${WORDS[what]}`,
            hidden ? '' : [a.title, what === 'needs' && a.ask?.title].filter(Boolean).join('\n'),
            `${a.id}-${now}`,
            what,
          );
        } catch {
          /* the page still shows it */
        }
      }
      first = false;
    },
  };
}
