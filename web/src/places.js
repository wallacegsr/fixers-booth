// What each place is for, and the window where you pick its model.
import { el } from './dom.js';
import { createMove, createSupply } from './supply.js';

export const PLACES = {
  street: {
    name: 'The Steep End',
    kind: 'the café',
    sign: '茶',
    icon: 'plan.svg',
    what: 'Plan',
    hint: "Plans, research and questions. Can't edit files, and asks before a command that does more than read.",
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
    hint: "Looks over code and changes. Can't edit files, and asks before a command that does more than read.",
  },
};
/** The kind of work a job is, as a drawing and a word. */
export const kindOf = (place) =>
  el(
    'small',
    { class: 'kind', title: `${PLACES[place].what}, at ${PLACES[place].name}` },
    el('img', { src: PLACES[place].icon, alt: '' }),
    el('span', {}, PLACES[place].what),
  );
/** What was handed on starts with "Build:" or "Review:" in OpenCode, where nothing else tells the jobs apart. Here the kind stands next to it. */
export const titleOf = (j) => {
  const word = { room: 'Build', alley: 'Review' }[j.place];
  return word ? j.title.replace(new RegExp(`^(?:${word}: +)+(?=\\S)`), '') : j.title;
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

const effortName = (v) => (v === 'none' ? 'No thinking' : `${v[0].toUpperCase()}${v.slice(1)} effort`);

/** Picks the model for Hermes and for each place. "box" is a part of the settings. */
export function createModels(box, { load, set, offers }) {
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
  const supply = createSupply({ send: set, offers, onDone: () => void fetchAll() });
  const move = createMove({ send: set, onDone: () => void fetchAll() });
  const other = el(
    'button',
    {
      type: 'button',
      class: 'act open',
      'aria-expanded': 'false',
      onclick: () => {
        move.toggle(!!got?.movable);
        other.setAttribute('aria-expanded', String(!move.form.hidden));
      },
    },
    "Change Hermes' model server",
  );
  const more = el(
    'button',
    {
      type: 'button',
      class: 'act open',
      onclick: () => {
        supply.toggle(got?.hermes?.server);
        more.setAttribute('aria-expanded', String(!supply.form.hidden));
      },
    },
    'Add models to OpenCode',
  );
  box.append(
    el('h3', {}, 'Models', el('small', {}, 'for what you start from now on')),
    problem,
    rows,
    lost,
    other,
    move.form,
    more,
    supply.form,
  );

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
    if (!box.closest('dialog').open || !state) return;
    lost.hidden = kept;
    other.hidden = state.links.hermes === 'off';
    more.hidden = state.links.opencode === 'off';
    const both = state.links.hermes !== 'off' && state.links.opencode !== 'off';
    const key = JSON.stringify([state.places, state.links, !!got]);
    if (key === shown && !again) return;
    shown = key;
    const focus = rows.contains(document.activeElement) && document.activeElement.id;
    rows.replaceChildren(
      ...[
        state.links.hermes !== 'off' && ['hermes', { name: 'Hermes', icon: 'hermes.svg', what: 'Hermes' }],
        ...(state.links.opencode === 'off' ? [] : Object.entries(PLACES)),
      ]
        .filter(Boolean)
        .map(([id, p]) => {
          const now = state.places[id];
          const has = id === 'hermes' ? got?.hermes : got?.models.length ? got : null;
          const models = has?.models ?? [];
          const m = now && models.find((x) => same(x, now));
          const makers = [...new Set(models.map((x) => x.maker))];
          const usual = has?.usual[id];
          const variants = m?.variants ?? [];
          const option = (x) => el('option', { value: String(models.indexOf(x)), selected: x === m }, x.name);
          const model = el(
            'select',
            {
              id: `model-${id}`,
              disabled: !has,
              'aria-label': `Model for ${p.what}`,
              onchange: (e) => {
                const x = models[e.target.value];
                void choose(id, x ? { provider: x.provider, id: x.id, variant: '' } : null);
              },
            },
            el(
              'option',
              { value: '', selected: !now },
              usual ? `Usual: ${usual}` : `${id === 'hermes' ? 'Hermes' : 'OpenCode'}'s usual model`,
            ),
            now &&
              !m &&
              el(
                'option',
                { value: 'gone', selected: true, disabled: true },
                has ? `${now.name} (not there any more)` : now.name,
              ),
            makers.map((k) => el('optgroup', { label: k }, models.filter((x) => x.maker === k).map(option))),
          );
          const effort =
            variants.length > 0 &&
            el(
              'select',
              {
                id: `effort-${id}`,
                'aria-label': `Effort for ${p.what}`,
                onchange: (e) => void choose(id, { provider: now.provider, id: now.id, variant: e.target.value }),
              },
              el('option', { value: '', selected: !now.variant }, 'Usual effort'),
              variants.map((v) => el('option', { value: v, selected: v === now.variant }, effortName(v))),
            );
          return el(
            'div',
            { 'data-id': id },
            el('h4', { title: p.name }, el('img', { src: p.icon, alt: '', width: 24, height: 24 }), p.what),
            el(
              'div',
              {},
              el('div', { class: 'row' }, model, effort),
              m?.price &&
                el('p', { class: 'hint' }, `${money(m.price[0])} in and ${money(m.price[1])} out per million tokens`),
              id === 'hermes' &&
                both &&
                el(
                  'p',
                  { class: 'hint' },
                  'Hermes is asked to use the models below for the jobs it hands to OpenCode.',
                ),
            ),
          );
        }),
    );
    if (focus) rows.querySelector('#' + focus)?.focus();
  }
  async function fetchAll() {
    warn('');
    draw(true);
    try {
      got = await load();
      warn(got.trouble);
    } catch (e) {
      got = null;
      warn(e.message);
    }
    draw(true);
  }
  return {
    show: fetchAll,
    update(next, saved) {
      state = next;
      kept = saved;
      draw();
    },
  };
}
