// The projects in the workspace and how they stand in Git: clone, get updates, switch branch, commit and push.
// Git runs in the OpenCode container. No agent and no model is involved.
import { createChanges } from './changes.js';
import { LIVE, ago, copyButton, el, put, readable } from './dom.js';

const TRUST = 'Only use repositories you trust: OpenCode also uses settings and plugins that come with a project.';
const many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`;

export function createProjects(root, { send, sure, refresh, look, patch, onJob, onPreview, warn }) {
  let state = null;
  let hidden = false;
  let open = '';
  let tick = 0;
  let timer = 0;
  let trouble = '';
  let adding = false;
  const rows = new Map();
  const drafts = new Map();
  const address = el('input', {
    type: 'text',
    maxLength: 500,
    placeholder: 'owner/name or https://…',
    'aria-label': 'Address of the repository',
    autocomplete: 'off',
    spellcheck: false,
  });
  const folder = el('input', {
    type: 'text',
    maxLength: 100,
    placeholder: 'Folder (optional)',
    'aria-label': 'Name of the folder',
    autocomplete: 'off',
    spellcheck: false,
  });
  function added() {
    address.value = folder.value = '';
    adding = false;
    render();
  }
  const clone = el(
    'form',
    {
      id: 'clone',
      onsubmit: (e) => {
        e.preventDefault();
        const url = address.value.trim();
        if (!url) return address.focus();
        void send({ type: 'git-clone', url, repo: folder.value.trim() }, added);
      },
    },
    address,
    folder,
    el('button', { class: 'act main' }, 'Clone'),
    el(
      'button',
      {
        type: 'button',
        class: 'act',
        onclick: () => {
          const repo = folder.value.trim() || address.value.trim();
          if (!repo) {
            folder.placeholder = 'Name it here first';
            return folder.focus();
          }
          void send({ type: 'git-new', repo }, added);
        },
      },
      'New empty project',
    ),
  );
  const check = el(
    'button',
    { type: 'button', class: 'mini', onclick: () => void send({ type: 'git-check' }) },
    'Check all for updates',
  );
  const add = el(
    'button',
    {
      type: 'button',
      class: 'mini',
      onclick: () => {
        adding = !adding;
        render();
        if (adding) address.focus();
      },
    },
    'Add project',
  );
  const note = el('p', { class: 'hint' });
  const list = el('div', { id: 'projects-list' });
  root.append(el('div', { class: 'over' }, note, check, add), clone, list);

  const jobs = (p) => state.jobs.filter((j) => j.repo === p.name && LIVE.has(j.status));
  /** Asks first when an agent is at work in the project. */
  async function change(p, action) {
    const busy = jobs(p);
    if (
      busy.length &&
      !(await sure(
        `${busy.map((j) => j.code).join(', ')} ${busy.length > 1 ? 'are' : 'is'} at work here`,
        'Changing the project now can confuse the agent, or mix its unfinished work into yours.',
        'Do it anyway',
      ))
    )
      return undefined;
    return send({ ...action, repo: p.name, anyway: busy.length > 0 });
  }
  async function push(p) {
    const what = p.upstream && p.ahead ? many(p.ahead, 'commit') : `branch ${p.branch}`;
    if (
      await sure(
        `Push ${what}?`,
        `This goes to ${p.to || p.remote}, branch ${p.branch}.${p.to && p.to !== p.remote ? ` That is not where its updates come from, which is ${p.remote}.` : ''} Everyone who can see that repository can see it then.`,
        'Push',
      )
    )
      void send({ type: 'git-push', repo: p.name, aim: p.aim });
  }
  async function commit(r, box) {
    const { p, files } = r;
    const message = box.value.trim();
    if (!message) return box.focus();
    let risky;
    try {
      ({ risky } = await look(p.name));
      if (files) risky = risky.filter((f) => files.includes(f));
    } catch (e) {
      return warn(`Nothing was committed, because the changes could not be checked for passwords. ${e.message}`);
    } // as they are now, not when they were last shown
    if (
      risky.length &&
      !(await sure(
        'Is there a password in there?',
        `${risky.slice(0, 4).join(', ')} ${risky.length > 1 ? 'look like files' : 'looks like a file'} that can hold passwords or keys. After a push, others can read what was committed.`,
        'Commit anyway',
      ))
    )
      return undefined;
    if (await change(p, { type: 'git-commit', message, ...(files ? { files } : {}) })) {
      drafts.delete(p.name);
      box.value = '';
    }
    return undefined;
  }

  function row(name) {
    const r = { p: null, shown: '' };
    r.name = el('b');
    r.branch = el('span', { class: 'branch' });
    r.how = el('span', { class: 'how' });
    r.last = el('small');
    r.went = el('div', { class: 'went' });
    r.inside = el('div', { class: 'inside', hidden: true });
    r.head = el(
      'button',
      {
        type: 'button',
        class: 'sum',
        'aria-expanded': 'false',
        onclick: () => {
          open = open === name ? '' : name;
          render();
          // Low on a small screen, it would open out of sight.
          const { bottom } = r.inside.getBoundingClientRect();
          if (open && bottom > root.getBoundingClientRect().bottom) r.node.scrollIntoView({ block: 'start' });
        },
      },
      r.name,
      r.branch,
      r.how,
      r.last,
    );
    r.node = el('article', { class: 'project' }, r.head, r.went, r.inside);
    return r;
  }
  /** The part you see after opening a project. Made once, so what you are typing stays. */
  function build(r) {
    const { p } = r;
    const box = el('textarea', {
      rows: 1,
      maxLength: 4000,
      placeholder: 'What did you change?',
      'aria-label': 'Commit message',
      value: drafts.get(p.name) ?? '',
      oninput: () => drafts.set(p.name, box.value),
    });
    const fresh = el('input', {
      type: 'text',
      maxLength: 200,
      placeholder: 'New branch',
      'aria-label': 'Name of the new branch',
      autocomplete: 'off',
      spellcheck: false,
    });
    const link = el('input', {
      type: 'text',
      maxLength: 500,
      placeholder: 'owner/name or https://…',
      'aria-label': 'Address of the repository',
      autocomplete: 'off',
      spellcheck: false,
      value: p.remote ?? '',
    });
    r.link = el(
      'form',
      {
        class: 'branches',
        onsubmit: (e) => {
          e.preventDefault();
          const url = link.value.trim();
          if (!url) return link.focus();
          void change(r.p, { type: 'git-link', url });
          return undefined;
        },
      },
      link,
      el('button', { class: 'act main' }, 'Link to repository'),
    );
    r.where = el('p', { class: 'hint' });
    r.acts = el('div', { class: 'row' });
    r.pick = el('select', {
      'aria-label': 'Branch',
      onchange: async () => {
        const branch = r.pick.value;
        if (!(await change(r.p, { type: 'git-switch', branch, create: false }))) r.pick.value = r.p.branch;
      },
    });
    r.branches = el(
      'form',
      {
        class: 'branches',
        onsubmit: async (e) => {
          e.preventDefault();
          const branch = fresh.value.trim();
          if (!branch) return fresh.focus();
          if (await change(r.p, { type: 'git-switch', branch, create: true })) fresh.value = '';
          return undefined;
        },
      },
      el('label', {}, el('span', {}, 'Branch'), r.pick),
      fresh,
      el('button', { class: 'act' }, 'Create'),
    );
    const changed = el('div', { class: 'changes', hidden: true });
    readable(changed);
    r.files = null;
    r.changes = createChanges(changed, {
      patch,
      picked(names, total) {
        r.files = names;
        r.go.textContent = !names ? 'Commit all' : names.length ? `Commit ${names.length} of ${total}` : 'Pick files';
        ready(r);
      },
      list: async (id) => {
        const got = await look(id);
        if (open === id) branches(r, got.branches);
        return got;
      },
    });
    r.commit = el(
      'form',
      {
        class: 'commit',
        onsubmit: (e) => {
          e.preventDefault();
          void commit(r, box);
        },
      },
      box,
      (r.go = el('button', { class: 'act main' }, 'Commit all')),
    );
    r.inside.replaceChildren(r.where, r.link, r.acts, r.branches, changed, r.commit);
  }
  const running = (r) => state.git.find((w) => w.repo === r.p.name)?.status === 'running';
  const ready = (r) => {
    r.go.disabled = running(r) || r.files?.length === 0;
  };
  function branches(r, all) {
    r.all = all;
    const names = [...new Set([r.p.branch, ...all])].filter(Boolean);
    r.pick.replaceChildren(...names.map((b) => el('option', { value: b, selected: b === r.p.branch }, b)));
  }
  function fill(r) {
    const { p } = r;
    const work = state.git.find((w) => w.repo === p.name);
    const busy = work?.status === 'running';
    const live = jobs(p);
    put(r.name, p.name);
    put(r.branch, p.branch);
    r.branch.hidden = !p.branch;
    put(r.last, [p.last, p.at && ago(p.at)].filter(Boolean).join(' · '));
    const how = [
      live.length && `${live.map((j) => j.code).join(', ')} at work`,
      p.changed && many(p.changed, 'changed file'),
      p.ahead && `${p.ahead} to push`,
      p.behind && many(p.behind, 'update'),
    ].filter(Boolean);
    put(
      r.how,
      p.trouble ? 'Needs attention' : !p.git ? 'Not in Git' : how.join(' · ') || (p.last ? 'Up to date' : 'Empty'),
    );
    r.node.dataset.how = p.trouble ? 'trouble' : live.length ? 'live' : how.length ? 'todo' : '';
    const said = JSON.stringify(work ?? '');
    if (r.said !== said) {
      r.said = said;
      r.went.hidden = !work;
      if (work) {
        r.went.dataset.status = work.status;
        r.went.replaceChildren(
          el('p', {}, work.text + (busy ? '…' : '')),
          work.status === 'failed' && work.out
            ? el(
                'details',
                {},
                el('summary', {}, 'What Git said'),
                el(
                  'div',
                  { class: 'block' },
                  el('div', { class: 'tools' }, copyButton('Copy', work.out)),
                  el('pre', {}, work.out),
                ),
              )
            : '',
        );
      }
    }
    const on = open === p.name && !p.gone;
    r.head.setAttribute('aria-expanded', String(on));
    if (r.inside.hidden === on) {
      r.inside.hidden = !on;
      if (on) {
        build(r);
        r.shown = '';
      }
    }
    if (!on) return;
    // Also when it has an address, but nothing was ever downloaded.
    r.link.hidden = !!p.trouble || !!(p.remote && p.at);
    r.where.textContent =
      p.trouble ||
      [
        !p.git
          ? 'This folder is not in Git. Link it to a repository to get the files here.'
          : p.remote && p.to && p.to !== p.remote
            ? `Updates come from ${p.remote}, but a push goes to ${p.to}.`
            : !p.remote
              ? 'Only here. Link it to a repository to get files from there, or to push to it.'
              : p.at
                ? p.remote
                : `${p.remote}. There is nothing here from it yet.`,
        !r.link.hidden && TRUST,
      ]
        .filter(Boolean)
        .join(' ');
    r.branches.hidden = !p.git || !!p.trouble || !p.last;
    r.commit.hidden = !p.changed || !!p.trouble;
    for (const b of r.inside.querySelectorAll('form button, select')) b.disabled = busy;
    ready(r);
    const key = JSON.stringify([
      p.git,
      p.remote,
      p.to,
      p.upstream,
      p.pull,
      p.ahead,
      p.behind,
      p.branch,
      p.last,
      p.trouble,
      busy,
    ]);
    if (key !== r.shown) {
      r.shown = key;
      const button = (text, kind, onclick) =>
        el('button', { type: 'button', class: 'act ' + kind, disabled: busy, onclick }, text);
      const net = p.git && p.remote && !p.trouble;
      if (r.all && r.pick.value !== p.branch) branches(r, r.all);
      r.acts.replaceChildren(
        button('New job here', '', () => onJob(p.name)),
        button('Preview', '', () => onPreview(p.name)),
        ...(net && p.upstream
          ? [
              button(p.behind ? `Get ${many(p.behind, 'update')}` : 'Get updates', p.behind ? 'main' : '', () =>
                change(r.p, { type: 'git-pull' }),
              ),
            ]
          : []),
        ...(net && p.last && (p.ahead || !p.upstream)
          ? [button(p.upstream ? `Push ${many(p.ahead, 'commit')}` : 'Push this branch', 'main', () => push(r.p))]
          : []),
        p.pull
          ? el(
              'a',
              {
                class: 'act',
                href: p.pull,
                target: '_blank',
                rel: 'noopener noreferrer',
                title: `On GitHub, for the branch ${p.branch}`,
              },
              'Open a pull request',
            )
          : '',
      );
    }
    if (p.git && !p.trouble) r.changes.show(p.name, `${tick}/${p.changed}/${p.branch}/${p.at}`);
  }
  function render() {
    if (!state || root.hidden) return;
    const down = state.links.opencode !== 'up';
    const none = !state.projects.length && !state.git.length;
    list.hidden = hidden;
    check.hidden = add.hidden = hidden || none;
    clone.hidden = hidden || !(adding || (none && tick));
    put(add, adding ? 'Cancel' : 'Add project');
    const words = hidden
      ? 'Hidden. Press "Show details" to see your projects.'
      : down
        ? 'OpenCode is not connected, and the projects are in its container.'
        : trouble ||
          [none && (tick ? 'No projects yet. Clone one, or make an empty one.' : 'Reading…'), !clone.hidden && TRUST]
            .filter(Boolean)
            .join(' ');
    put(note, words);
    if (hidden) {
      for (const r of rows.values()) r.node.remove();
      rows.clear();
      return;
    }
    const known = new Set(state.projects.map((p) => p.name));
    const all = [
      ...state.git.filter((w) => !known.has(w.repo)).map((w) => ({ name: w.repo, gone: true })),
      ...state.projects,
    ];
    const names = new Set(all.map((p) => p.name));
    for (const [name, r] of rows)
      if (!names.has(name)) {
        r.node.remove();
        rows.delete(name);
      }
    let at = list.firstChild;
    for (const p of all) {
      let r = rows.get(p.name);
      if (!r) {
        r = row(p.name);
        rows.set(p.name, r);
      }
      r.p = p;
      fill(r);
      if (p.gone) r.how.textContent = '';
      r.head.disabled = !!p.gone;
      if (r.node === at) at = at.nextSibling;
      else list.insertBefore(r.node, at);
    }
  }
  /** Reads how things stand, now and every half minute for as long as this is open. */
  async function read() {
    clearTimeout(timer);
    if (root.hidden) return;
    if (state?.links.opencode === 'up' && !document.hidden && !hidden) {
      try {
        await refresh();
        trouble = '';
      } catch (e) {
        trouble = e.message;
      }
      tick++;
      render();
    }
    clearTimeout(timer);
    timer = setTimeout(read, 30_000);
  }
  let stood = '';
  let soon = false;
  return {
    update(next) {
      const first = !state;
      const now = JSON.stringify(next.jobs.map((j) => [j.id, j.status, j.edited]));
      const news = now !== stood;
      stood = now;
      state = next;
      render();
      if (first) return void read();
      // An agent changed files or stopped working: look again in a moment, once for a whole burst of news.
      if (news && !soon && !root.hidden) {
        soon = true;
        setTimeout(() => {
          soon = false;
          void read();
        }, 1000);
      }
    },
    open(on) {
      root.hidden = !on;
      if (on) {
        render();
        void read();
      } else clearTimeout(timer);
    },
    hide(on) {
      hidden = on;
      if (on) open = '';
      render();
      if (!on && !root.hidden) void read();
    },
  };
}
