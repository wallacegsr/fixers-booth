// How much of each subscription is used, small in the scene and in full after a click.
import { ago, el } from './dom.js';

const level = (n) => (n >= 90 ? 'high' : n >= 70 ? 'mid' : 'low');
const left = (t) => {
  const m = Math.max(1, Math.round((t - Date.now()) / 60_000));
  return m < 60
    ? `${m} min`
    : m < 2880
      ? `${Math.floor(m / 60)} h${m < 600 && m % 60 ? ` ${m % 60} min` : ''}`
      : `${Math.round(m / 1440)} days`;
};
/** A window that ended since the last reply starts over at nothing. */
const now = (m) => {
  const over = m.resets > 0 && m.resets < Date.now();
  return { ...m, over, percent: over ? 0 : m.percent };
};
const bar = (m) => {
  const fill = el('i');
  fill.style.width = m.percent + '%';
  return el('span', { class: 'bar', 'data-level': level(m.percent), 'aria-hidden': 'true' }, fill);
};

/** Why Claude has no bar. */
const CLAUDE = {
  ready: 'Claude is connected. Its bar appears as soon as Claude Code says how much of your plan is used.',
  signin: 'Claude has to be signed in again. Connect Claude Agent once more in OpenCode.',
  key: 'Claude is connected with an API key, which has no subscription to measure. To use your plan, connect Claude Agent in OpenCode. The install guide on GitHub shows how.',
  none: 'Claude is not connected in this OpenCode. To use your plan, connect Claude Agent there. The install guide on GitHub shows how.',
};

export function createUsage(hud, box, { spent, plans: ask, count }) {
  let state = null;
  let days = 7;
  let turn = 0;
  let asking = false;
  let trouble = '';
  const plans = el('div', { class: 'plans' });
  const table = el('div', { class: 'spent' });
  const range = el(
    'div',
    { class: 'range', role: 'group', 'aria-label': 'Period' },
    ...[
      [1, 'Last 24 hours'],
      [7, '7 days'],
      [30, '30 days'],
    ].map(([n, name]) =>
      el(
        'button',
        {
          type: 'button',
          'data-days': n,
          'aria-pressed': String(n === days),
          onclick: () => {
            days = n;
            for (const b of range.children) b.setAttribute('aria-pressed', String(Number(b.dataset.days) === n));
            void load();
          },
        },
        name,
      ),
    ),
  );
  box.append(
    el(
      'header',
      {},
      el('h2', {}, 'Usage'),
      el('button', { type: 'button', class: 'act', onclick: () => box.close() }, 'Close'),
    ),
    plans,
    el('header', {}, el('h3', {}, 'Counted by OpenCode'), range),
    table,
  );
  box.addEventListener('click', (e) => {
    if (e.target === box) box.close();
  });

  async function load() {
    const mine = ++turn;
    if (!table.childElementCount) table.replaceChildren(el('p', { class: 'hint' }, 'Reading…'));
    let models;
    try {
      models = await spent(days);
    } catch (e) {
      if (mine === turn) table.replaceChildren(el('p', { class: 'hint' }, e.message));
      return;
    }
    if (mine !== turn) return;
    if (!models.length) {
      table.replaceChildren(el('p', { class: 'hint' }, 'Nothing in this period.'));
      return;
    }
    const money = (n) => (n ? '$' + (n < 0.01 ? '<0.01' : n.toFixed(2)) : '–').replace('$<', '<$');
    const sum = (k) => models.reduce((n, m) => n + m[k], 0);
    const line = (tag, ...cells) =>
      el(
        'tr',
        {},
        cells.map((c, i) =>
          el(i ? tag : 'th', tag === 'td' && !i ? { scope: 'row' } : tag === 'th' ? { scope: 'col' } : {}, c),
        ),
      );
    const by = [...models].sort((a, b) => b.cost - a.cost || b.tokens - a.tokens);
    table.replaceChildren(
      el(
        'table',
        {},
        el('thead', {}, line('th', 'Model', 'Requests', 'Tokens', 'Reused', 'Cost')),
        el(
          'tbody',
          {},
          by.map((m) =>
            line(
              'td',
              [el('b', {}, m.model), el('small', {}, m.provider)],
              count(m.steps),
              count(m.tokens),
              count(m.cached),
              money(m.cost),
            ),
          ),
        ),
        models.length > 1 &&
          el(
            'tfoot',
            {},
            line('td', 'Together', count(sum('steps')), count(sum('tokens')), count(sum('cached')), money(sum('cost'))),
          ),
      ),
      el(
        'p',
        { class: 'hint' },
        'Models that a subscription covers have no cost of their own. What Hermes uses with its own model is not in here.',
      ),
    );
  }
  function draw() {
    if (!box.open) return;
    const up = state.links.opencode === 'up';
    plans.replaceChildren(
      ...state.plans.map((p) =>
        el(
          'section',
          {},
          el('h3', {}, p.name, el('small', {}, p.id === 'claude' && asking ? 'checking…' : `as of ${ago(p.at)}`)),
          ...p.meters
            .map(now)
            .map((m) =>
              el(
                'div',
                { class: 'meter' },
                el('span', {}, m.label),
                bar(m),
                el('b', {}, `${Math.round(m.percent)}%`),
                el('small', {}, m.over ? 'Started over since' : m.resets ? `Starts over in ${left(m.resets)}` : ''),
              ),
            ),
          p.id === 'claude' && trouble && !asking && el('p', { class: 'hint warn' }, trouble),
        ),
      ),
      ...(state.plans.length
        ? []
        : [
            el(
              'p',
              { class: 'hint' },
              'No subscription has said anything yet. ChatGPT, GitHub Copilot, Claude and OpenCode Go do so with their next reply in OpenCode. An API key has no subscription to measure; see its cost below.',
            ),
          ]),
      ...(up && CLAUDE[state.claude] && !state.plans.some((p) => p.id === 'claude')
        ? [
            el('p', { class: 'hint' }, CLAUDE[state.claude]),
            trouble && el('p', { class: 'hint warn' }, trouble),
          ].filter(Boolean)
        : []),
      ...(up && !state.canMeter
        ? [
            el(
              'p',
              { class: 'hint warn' },
              'For ChatGPT and GitHub Copilot, the plugin in OpenCode needs an update. The install guide on GitHub shows how.',
            ),
          ]
        : []),
    );
  }
  /** Claude Code is asked again when you look. The others only say it with their replies. */
  async function check() {
    asking = true;
    draw();
    try {
      trouble = await ask();
    } catch (e) {
      trouble = e.message;
    }
    asking = false;
    draw();
  }
  const show = () => {
    box.showModal();
    void check();
    void load();
  };
  hud.addEventListener('click', show);
  setInterval(() => {
    if (state) {
      draw();
      small();
    }
  }, 30_000);
  let shown = '';
  function small() {
    const all = state.plans.map((p) => ({ ...p, meters: p.meters.map(now) }));
    const key = JSON.stringify(all.map((p) => [p.name, p.meters.map((m) => [m.label, Math.round(m.percent)])]));
    if (key === shown) return;
    shown = key;
    hud.hidden = !all.length;
    const top = Math.max(...all.flatMap((p) => p.meters.map((m) => m.percent)));
    hud.replaceChildren(
      ...all.map((p) =>
        el(
          'span',
          { class: 'plan', 'data-top': p.meters.some((m) => m.percent === top) ? '' : null },
          el('b', {}, p.name),
          ...p.meters
            .slice(0, 3)
            .map((m) =>
              el(
                'span',
                { class: 'meter', 'data-top': m.percent === top ? '' : null },
                el('small', {}, m.label),
                bar(m),
                el('em', {}, `${Math.round(m.percent)}%`),
              ),
            ),
        ),
      ),
    );
  }
  return {
    update(next) {
      state = next;
      small();
      draw();
    },
    show,
  };
}
