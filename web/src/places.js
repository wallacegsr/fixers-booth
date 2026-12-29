// What each place is for, and the window where you pick its model.
import { el } from './dom.js';

export const PLACES = {
  street: {
    name: 'The Steep End',
    kind: 'the café',
    sign: '茶',
    icon: 'plan.svg',
    what: 'Plan',
    hint: "Plans, research and questions. Can't edit files.",
  },
  room: {
    name: 'Chrome & Tonic',
    kind: 'the bar',
    sign: '酒',
    icon: 'build.svg',
    what: 'Build',
    hint: 'Features, fixes, tests and docs.',
  },
  alley: {
    name: 'Neon & Nori',
    kind: 'the restaurant',
    sign: '麺',
    icon: 'review.svg',
    what: 'Review',
    hint: "Looks over code and changes. Can't edit files.",
  },
};
export const modelName = (c) =>
  c ? c.name + (c.variant ? ` (${c.variant})` : '') : 'the model OpenCode usually takes';
/**
 * Says what a place is for, under its tab, while you point at it or reach it with the keyboard. It waits a moment first,
 * so it stays away when you only pass by. "news" gives what goes on there now, as [status, text], or nothing.
 */
export function createTip(tip, tabs, news) {
  let timer = 0;
  let open = null;
  let closed = -999;
  function draw() {
    const id = open.dataset.place;
    const p = PLACES[id];
    const [status, text] = news(id) ?? [];
    tip.dataset.id = id;
    tip.replaceChildren(
      el('b', {}, p.what),
      el('small', {}, p.name),
      el('span', {}, p.hint),
      text ? el('i', { 'data-status': status }, text) : '',
    );
    tip.hidden = false;
    const tab = open.getBoundingClientRect();
    const room = tip.parentElement.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(tab.left - room.left, room.width - tip.offsetWidth - 8)) + 'px';
    tip.style.top = tab.bottom - room.top + 6 + 'px';
  }
  const hide = () => {
    clearTimeout(timer);
    if (open) closed = performance.now();
    open = null;
    tip.hidden = true;
  };
  const show = (tab, wait) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      open = tab;
      draw();
    }, wait);
  };
  for (const tab of tabs) {
    tab.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'touch') show(tab, open || performance.now() - closed < 300 ? 0 : 350);
    });
    tab.addEventListener('pointerleave', hide);
    tab.addEventListener('click', hide);
    tab.addEventListener('focus', () => {
      if (tab.matches(':focus-visible')) show(tab, 0);
    });
    tab.addEventListener('blur', hide);
  }
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });
  return {
    update: () => {
      if (open) draw();
    },
  };
}
const same = (m, c) => m.provider === c.provider && m.id === c.id;
const money = (n) => '$' + (Number.isInteger(n) ? n : n.toFixed(2));

export function createPlaces(box, { load, set, together, onTogether }) {
  let state = null;
  let kept = true;
  let got = null;
  const rows = el('div', { class: 'rows' });
  const problem = el('p', { class: 'hint warn', role: 'alert', hidden: true });
  const warn = (t) => {
    problem.textContent = t;
    problem.hidden = !t;
  };
  const lost = el(
    'p',
    { class: 'hint', hidden: true },
    "These choices are lost when Fixer's Booth restarts. To keep them, add a volume at /data.",
  );
  const pick = (value, label) =>
    el(
      'label',
      { class: 'pick' },
      el('input', {
        type: 'radio',
        name: 'together',
        value,
        checked: (value === 'yes') === together(),
        onchange: () => onTogether(value === 'yes'),
      }),
      el('span', {}, label),
    );
  box.append(
    el(
      'header',
      {},
      el('h2', {}, 'Places'),
      el('button', { type: 'button', class: 'act', onclick: () => box.close() }, 'Close'),
    ),
    el(
      'p',
      { class: 'hint' },
      'Each place is for one kind of work. The model you pick is for jobs you start there from now on; jobs that already exist keep theirs.',
    ),
    problem,
    rows,
    lost,
    el(
      'fieldset',
      { class: 'shows' },
      el('legend', {}, 'Who you see in a place'),
      pick('no', 'Only its own jobs'),
      pick('yes', 'All jobs, in every place'),
    ),
  );
  box.addEventListener('click', (e) => {
    if (e.target === box) box.close();
  });

  async function choose(place, model) {
    warn('');
    try {
      await set({ type: 'place', place, model });
    } catch (e) {
      warn(e.message);
    }
    draw(true);
  }
  let shown = '';
  function draw(again) {
    if (!box.open || !state) return;
    lost.hidden = kept;
    const key = JSON.stringify([state.places, !!got]);
    if (key === shown && !again) return;
    shown = key;
    const focus = rows.contains(document.activeElement) && document.activeElement.id;
    rows.replaceChildren(
      ...Object.entries(PLACES).map(([id, p]) => {
        const now = state.places[id];
        const models = got?.models ?? [];
        const m = now && models.find((x) => same(x, now));
        const makers = [...new Set(models.map((x) => x.maker))];
        const usual = got?.usual[id];
        const variants = m?.variants ?? [];
        const option = (x) => el('option', { value: String(models.indexOf(x)), selected: x === m }, x.name);
        const model = el(
          'select',
          {
            id: `model-${id}`,
            disabled: !got,
            'aria-label': `Model for ${p.name}`,
            onchange: (e) => {
              const x = models[e.target.value];
              void choose(id, x ? { provider: x.provider, id: x.id, variant: '' } : null);
            },
          },
          el('option', { value: '', selected: !now }, usual ? `Usual: ${usual}` : "OpenCode's usual model"),
          now &&
            !m &&
            el(
              'option',
              { value: 'gone', selected: true, disabled: true },
              got ? `${now.name} (not there any more)` : now.name,
            ),
          makers.map((k) => el('optgroup', { label: k }, models.filter((x) => x.maker === k).map(option))),
        );
        const effort =
          variants.length > 0 &&
          el(
            'select',
            {
              id: `effort-${id}`,
              'aria-label': `Effort in ${p.name}`,
              onchange: (e) => void choose(id, { provider: now.provider, id: now.id, variant: e.target.value }),
            },
            el('option', { value: '', selected: !now.variant }, 'Usual effort'),
            variants.map((v) => el('option', { value: v, selected: v === now.variant }, `Effort: ${v}`)),
          );
        return el(
          'section',
          { 'data-id': id },
          el('span', { class: 'sign' }, el('img', { src: p.icon, alt: '' })),
          el(
            'div',
            {},
            el('h3', {}, p.name, el('small', {}, p.what)),
            el('p', { class: 'hint' }, id === 'room' ? p.hint : `${p.hint} Every command asks you first.`),
            el('div', { class: 'row' }, model, effort),
            m?.price &&
              el('p', { class: 'hint' }, `${money(m.price[0])} in and ${money(m.price[1])} out per million tokens`),
          ),
        );
      }),
    );
    if (focus) rows.querySelector('#' + focus)?.focus();
  }
  return {
    async show() {
      box.showModal();
      warn('');
      draw(true);
      try {
        got = await load();
      } catch (e) {
        got = null;
        warn(e.message);
      }
      draw(true);
    },
    update(next, saved) {
      state = next;
      kept = saved;
      draw();
    },
  };
}
