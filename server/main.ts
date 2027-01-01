import { readFileSync } from 'node:fs';
import { Alerts } from './alerts.ts';
import { Board } from './board.ts';
import { loadConfig, type Config } from './config.ts';
import { Demo, ideas } from './demo.ts';
import { Git, type GitAction, type GitDesk } from './git.ts';
import { HERMES, HermesLink } from './hermes.ts';
import { serve, type Asked } from './http.ts';
import { move } from './move.ts';
import { OpenCode } from './opencode.ts';
import { Pictures } from './pictures.ts';
import { Places } from './places.ts';
import { Preview, type AppAction } from './preview.ts';
import { Refused, Store, type Backend, type Models } from './store.ts';

let config: Config;
try {
  config = loadConfig();
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
const store = new Store(config.name, config.demo, config.gauge);
const demo = config.demo ? new Demo(store) : null;
const real = config.opencode.url ? new OpenCode(config, store) : null;
const opencode: Backend | null = demo ?? real;
const hermes: Backend | null = demo ?? (config.hermes.url ? new HermesLink(config, store) : null);
const pick = (id: string): Backend => {
  const b = id === HERMES ? hermes : opencode;
  if (!b) throw new Refused(id === HERMES ? 'Hermes is not set up.' : 'OpenCode is not set up.');
  return b;
};
const none = async (): Promise<never> => {
  throw new Refused('OpenCode is not set up, and the projects are in its container.');
};
const git: GitDesk =
  demo?.git ??
  (real
    ? new Git(
        store,
        (script, args, seconds) => real.shell(script, args, seconds),
        () => real.repos(),
      )
    : { refresh: none, act: none, look: none, patch: none });
const pictures = real && new Pictures(real.tasks.run);
const preview =
  real &&
  config.preview.url &&
  new Preview(
    {
      url: config.preview.url,
      port: config.preview.port,
      booth: config.url.origin,
      workspace: config.workspace,
      opencode: config.opencode.url,
    },
    real.tasks,
  );
store.state.preview = !!preview;
const places = new Places(store, { hermes, opencode }, config.data);
const board = new Board(store, { hermes, opencode }, config.data);
const alerts = new Alerts(store, config.alerts, config.url.href);
board.onMissed = () => alerts.missed();
/** Everything that starts work goes through the board, so it has a card there. */
const forGit = (a: Asked): a is GitAction => a.type.startsWith('git-');
const running = (): Preview => {
  if (!preview) throw new Refused('BOOTH_PREVIEW_URL is not set.');
  return preview;
};
const forApps = (a: Asked): a is AppAction => a.type.startsWith('app-');
async function act(a: Asked, alive: () => boolean): Promise<string | void> {
  if (forGit(a)) return git.act(a);
  if (forApps(a)) return running().act(a, alive);
  if (a.type === 'place') return places.act(a);
  if (a.type === 'move') {
    if (!config.hermes.settings) throw new Refused('HERMES_SETTINGS_URL is not set.');
    const said = await move({ url: config.hermes.settings, key: config.hermes.key }, a);
    // What was picked before belongs to the old server.
    await places.act({ type: 'place', place: HERMES, model: null });
    return said;
  }
  if (a.type === 'supply') {
    if (!opencode?.supply) throw new Refused('OpenCode is not set up.');
    return opencode.supply(a);
  }
  if (a.type === 'alert-test') return alerts.test();
  if ('card' in a || a.type === 'card-add' || a.type === 'cards-clear') return board.act(a);
  if (a.type === 'start')
    return board.act({
      type: 'card-add',
      text: a.text,
      repo: a.repo,
      to: 'opencode',
      place: a.place,
      files: a.files,
      from: a.from,
      along: a.along,
      typed: a.typed,
    });
  if (a.type === 'say' && a.id === HERMES && /^\s*\/(new|reset)\s*$/i.test(a.text)) a = { type: 'new', id: HERMES };
  const got = await pick(a.id).act(a);
  if (a.type === 'unsay') return got;
  if (got && a.type === 'say') board.attach(a.text, got, a.files?.length);
}

const server = serve(config, store, {
  version: JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version,
  act,
  git,
  apps: async (repo) => running().look(repo),
  pictures: async (id, path, near) => {
    if (demo) return demo.pictures(path);
    if (!pictures || !real) throw new Refused('OpenCode is not set up.');
    // Hermes passes on what its jobs said, so what it names is most likely there too.
    return pictures.list(id === HERMES ? config.workspace : real.folder(id), path, near);
  },
  picture: async (path) => {
    if (demo) return demo.picture(path);
    if (!pictures) throw new Refused('OpenCode is not set up.');
    return pictures.read(path);
  },
  files: async (at, query) => (await opencode?.files?.(at, query)) ?? [],
  commands: async (at) => (await opencode?.commands?.(at)) ?? [],
  spent: async (days) => (await opencode?.spent?.(days)) ?? [],
  plans: async () => (await opencode?.plans?.()) ?? '',
  watched: () => opencode?.watched?.(),
  models: async () => {
    const trouble: string[] = [];
    const ask = async (b: Backend | null, name: string): Promise<Models | null> => {
      try {
        return (await b?.models?.()) ?? null;
      } catch (e) {
        if (!(e instanceof Refused)) console.error('Models:', (e as Error).message);
        trouble.push(e instanceof Refused ? e.message : `${name} did not say which models it has.`);
        return null;
      }
    };
    const [own, hers] = await Promise.all([ask(opencode, 'OpenCode'), ask(hermes, 'Hermes')]);
    return {
      ...(own ?? { models: [], usual: {} }),
      hermes: hers,
      trouble: trouble.join(' '),
      movable: !!config.hermes.settings,
    };
  },
  offers: async () => (await opencode?.offers?.()) ?? [],
  history: (id) => pick(id).history(id),
  prompt: (card) => board.text(card),
  changes: async (id) => (await pick(id).changes?.(id)) ?? [],
  output: async (id, ref) => {
    const b = pick(id);
    if (!b.output) throw new Refused('There is no output to show.');
    const got = await b.output(id, ref);
    return typeof got === 'string' ? { text: got } : got;
  },
  patch: async (id, file) => {
    const b = pick(id);
    if (!b.patch) throw new Refused('There are no changes to show.');
    return b.patch(id, file);
  },
  archive: async (query, repo, after) => (await pick('').archive?.(query, repo, after)) ?? { jobs: [], next: '' },
  archived: async (id) => {
    const b = pick(id);
    if (!b.read) throw new Refused('There is no archive to show.');
    return b.read(id);
  },
  talks: async () => (await pick(HERMES).talks?.()) ?? [],
  talk: async (id) => {
    const b = pick(HERMES);
    if (!b.talk) throw new Refused('There is no history to show.');
    return b.talk(id);
  },
});
for (const b of new Set([opencode, hermes])) b?.start();
if (demo) for (const a of ideas()) await board.act(a);
server.listen(config.port, config.host, () => {
  console.log(`${config.name} is open at ${config.url.origin}${config.demo ? ' (demo, made-up data)' : ''}`);
  if (!config.demo && config.url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(config.url.hostname))
    console.warn(
      "BOOTH_URL is not https, so your password and your agents' output cross the network unencrypted. Put it behind HTTPS, for example with Tailscale Serve.",
    );
});
const door = preview?.serve();
door?.listen(config.preview.port, config.host, () =>
  console.log(`Running apps are shown at ${config.preview.url!.origin}`),
);
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, async () => {
    board.close();
    alerts.close();
    await Promise.race([preview?.close(), new Promise((r) => setTimeout(r, 2000))]);
    for (const b of new Set([opencode, hermes])) b?.stop();
    door?.closeAllConnections();
    door?.close();
    server.closeAllConnections();
    server.close(() => process.exit(0));
  });
