// What each place is for, and the window where you pick its model.
import { LIVE, el } from './dom.js';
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
/** Who is building in a project right now, other than one. Two at once can change the same files. */
export const building = (jobs, repo, but) =>
  jobs.filter((j) => repo && j.repo === repo && j.place === 'room' && LIVE.has(j.status) && j.id !== but);
export const alsoThere = (them) => `${them.map((j) => j.code).join(', ')} ${them.length > 1 ? 'are' : 'is'} building`;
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

/** A list of models by who makes them, and one of how hard the picked one can think. "first" is what stands for no pick. */
function pickers({ id, what, models, now, gone, first, off, choose }) {
  const m = now && models.find((x) => same(x, now));
  const variants = m?.variants ?? [];
  const option = (x) => el('option', { value: String(models.indexOf(x)), selected: x === m }, x.name);
  return [
    el(
      'select',
      {
        id: `model-${id}`,
        disabled: off,
        'aria-label': `Model for ${what}`,
        onchange: (e) => {
          const x = models[e.target.value];
          choose(x ? { provider: x.provider, id: x.id, variant: '' } : null);
        },
      },
      first && el('option', { value: '', selected: !now }, first),
      now && !m && el('option', { value: 'gone', selected: true, disabled: true }, gone),
      [...new Set(models.map((x) => x.maker))].map((k) =>
        el('optgroup', { label: k }, models.filter((x) => x.maker === k).map(option)),
      ),
    ),
    variants.length > 0 &&
      el(
        'select',
        {
          id: `effort-${id}`,
          disabled: off,
          'aria-label': `Effort for ${what}`,
          onchange: (e) => choose({ provider: now.provider, id: now.id, variant: e.target.value }),
        },
        el('option', { value: '', selected: !now.variant }, 'Usual effort'),
        variants.map((v) => el('option', { value: v, selected: v === now.variant }, effortName(v))),
      ),
  ];
}
const priceOf = (m) => `${money(m.price[0])} in and ${money(m.price[1])} out per million tokens`;

/** Gives a job that is already there another model. "run" sends it and says whether that went well. */
export function createSwap(root, { load, run, onClose }) {
  let job = null;
  let models = null;
  let pick = null;
  let trouble = '';
  let shown = '';
  function draw() {
    const was = job.uses;
    const live = LIVE.has(job.status);
    const key = JSON.stringify([job.id, was, live, pick, !!models, trouble]);
    if (key === shown) return;
    shown = key;
    const m = pick && models?.find((x) => same(x, pick));
    const other = !!m && !(was && same(m, was));
    const focus = root.contains(document.activeElement) && document.activeElement.id;
    const act = (id, text, kind, onclick, off) =>
      el('button', { type: 'button', id, class: 'act ' + kind, disabled: off, onclick }, text);
    root.replaceChildren(
      el(
        'div',
        { class: 'row lists' },
        pickers({
          id: 'job',
          what: 'this job',
          models: models ?? [],
          now: pick,
          gone: job.model,
          first: !was && 'Pick a model',
          off: !models,
          choose(x) {
            pick = x;
            draw();
          },
        }),
      ),
      el(
        'p',
        { class: 'hint' + (trouble ? ' warn' : '') },
        trouble ||
          (!models
            ? 'Reading the models…'
            : [
                `Counts from ${live ? 'its next step' : 'your next request'} on.`,
                other &&
                  `The new model first reads the whole conversation at full price${was?.provider === m.provider ? '' : `, and ${m.maker} gets all of it`}.`,
                other && m.price && `It costs ${priceOf(m)}.`,
              ]
                .filter(Boolean)
                .join(' ')),
      ),
      el(
        'div',
        { class: 'row' },
        act(
          'swap-do',
          'Change model',
          'main',
          async () => {
            if (await run({ type: 'model', id: job.id, model: pick })) close();
          },
          !m || !(other || pick.variant !== was.variant),
        ),
        act('swap-no', 'Cancel', '', () => close()),
      ),
    );
    if (focus) (root.querySelector(`#${focus}:enabled`) ?? root.querySelector('select')).focus();
  }
  function shut() {
    job = null;
    shown = '';
    root.hidden = true;
    root.replaceChildren();
  }
  const close = () => {
    shut();
    onClose();
  };
  return {
    for: () => job?.id,
    close: () => job && close(),
    async open(a) {
      job = a;
      pick = a.uses;
      models = null;
      trouble = '';
      root.hidden = false;
      draw();
      root.querySelector('#swap-no').focus();
      const got = await load().catch((e) => ({ models: [], trouble: e.message }));
      if (job?.id !== a.id) return;
      models = got.models;
      if (!models.length) trouble = got.trouble || 'OpenCode has no models yet.'; // or it is only about Hermes
      draw();
      if (document.activeElement?.id === 'swap-no') root.querySelector('select').focus();
    },
    update(a) {
      if (!job) return;
      if (a.id !== job.id) return shut();
      job = a;
      draw();
    },
  };
}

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
          const usual = has?.usual[id];
          return el(
            'div',
            { 'data-id': id },
            el('h4', { title: p.name }, el('img', { src: p.icon, alt: '', width: 24, height: 24 }), p.what),
            el(
              'div',
              {},
              el(
                'div',
                { class: 'row lists' },
                pickers({
                  id,
                  what: p.what,
                  models,
                  now,
                  gone: has ? `${now?.name} (not there any more)` : now?.name,
                  first: usual ? `Usual: ${usual}` : `${id === 'hermes' ? 'Hermes' : 'OpenCode'}'s usual model`,
                  off: !has,
                  choose: (x) => void choose(id, x),
                }),
              ),
              m?.price && el('p', { class: 'hint' }, priceOf(m)),
              id === 'hermes' &&
                both &&
                el('p', { class: 'hint' }, 'The jobs that Hermes proposes for OpenCode get the models below.'),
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
