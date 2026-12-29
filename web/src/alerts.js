// Browser alerts for when an agent needs you or is done, while you are looking at something else.
// They come from this open page. Nothing goes through a push service.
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

export function createAlerts(button, { on, onSave, onOpen, tell, warn }) {
  const can = () => 'Notification' in window && isSecureContext;
  const opened = Date.now();
  const last = new Map();
  const shown = new Map();
  let hidden = false;
  let first = true;
  let active = on && can() && Notification.permission === 'granted';
  const look = () => button.setAttribute('aria-pressed', String(active));
  look();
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
  button.addEventListener('click', async () => {
    if (active) {
      active = false;
      onSave(false);
      look();
      tell('Alerts are off.');
      return;
    }
    if (!can()) {
      warn(isSecureContext ? 'This browser has no alerts.' : 'Browsers only allow alerts on pages opened over HTTPS.');
      return;
    }
    if (Notification.permission === 'default') await Notification.requestPermission();
    if (Notification.permission !== 'granted') {
      warn(
        "Your browser blocks alerts from this page. Allow notifications for it in the browser's site settings, then try again.",
      );
      return;
    }
    try {
      pop(
        '',
        'Alerts are on',
        'They come while this page is open and you are looking at something else.',
        'on',
        'done',
      );
    } catch {
      warn('This browser cannot show alerts from an open page. A browser on a computer can.');
      return;
    }
    active = true;
    onSave(true);
    look();
    tell('Alerts are on, for as long as this page is open.');
  });
  addEventListener('focus', () => {
    for (const id of [...shown.keys()]) drop(id);
  });

  return {
    hide(on) {
      hidden = on;
    },
    /** Compares with what was known before. Work that ended before this page was opened is old news. */
    watch(state) {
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
        if (first) continue;
        const what =
          a.id === 'hermes' && now === 'idle' && was && was !== 'error' ? 'done' : WORDS[a.status] ? a.status : '';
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
