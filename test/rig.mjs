// Starts a private OpenCode with its own home, settings and database, backed by the fake model.
// It cannot see the real sessions, settings or sign-ins on this machine.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fakeModel } from './fake-model.mjs';

const freePort = () =>
  new Promise((r) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => r(port));
    });
  });

export async function openCodeRig({
  permissions,
  provider = 'fake',
  headers,
  settings = {},
  main = 'scripted',
  same,
} = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'booth-rig-')));
  const dir = (...p) => {
    const d = join(root, ...p);
    mkdirSync(d, { recursive: true });
    return d;
  };
  const model = fakeModel({ headers, same });
  const modelPort = await model.listen();
  const port = await freePort();
  const password = 'rig-' + Math.random().toString(36).slice(2);
  const env = {
    PATH: process.env.PATH,
    HOME: dir('home'),
    XDG_CONFIG_HOME: dir('config'),
    XDG_DATA_HOME: dir('data'),
    XDG_STATE_HOME: dir('state'),
    XDG_CACHE_HOME: dir('cache'),
    TMPDIR: dir('tmp'),
    OPENCODE_PASSWORD: password,
    GIT_CONFIG_GLOBAL: '/dev/null',
  };
  const work = dir('workspace');
  for (const name of ['demo-shop', 'demo-api']) {
    const d = dir('workspace', name);
    writeFileSync(join(d, 'README.md'), `# ${name}\n`);
    const git = (...a) =>
      execFileSync('git', ['-c', 'user.name=Rig', '-c', 'user.email=rig@example.invalid', ...a], {
        cwd: d,
        env,
        stdio: 'ignore',
      });
    git('init', '-b', 'main');
    git('add', '.');
    git('commit', '-m', 'Start');
  }
  writeFileSync(
    join(dir('config', 'opencode'), 'opencode.json'),
    JSON.stringify({
      $schema: 'https://opencode.ai/config.json',
      model: `${provider}/${main}`,
      providers: {
        [provider]: {
          name: 'Fake',
          package: '@opencode/ai/providers/openai-compatible',
          settings: { baseURL: `http://127.0.0.1:${modelPort}/v1`, apiKey: 'none', transport: 'http' },
          models: {
            [main]: { name: 'Scripted' },
            quick: {
              name: 'Quick',
              variants: [
                { id: 'low', settings: { reasoningEffort: 'low' } },
                { id: 'high', settings: { reasoningEffort: 'high' } },
              ],
            },
          },
        },
      },
      permissions: permissions ?? [
        { action: '*', resource: '*', effect: 'allow' },
        { action: 'shell', resource: 'npm *', effect: 'ask' },
      ],
      plugins: [resolve(import.meta.dirname, '../opencode-plugin')],
      ...settings,
    }),
  );
  let p;
  let out = '';
  const open = () => {
    p = spawn('opencode', ['serve', '--hostname', '127.0.0.1', '--port', String(port), '--print-logs'], {
      cwd: work,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const s of [p.stdout, p.stderr])
      s.on('data', (d) => {
        out += d;
      });
  };
  const close = async () => {
    if (p.exitCode !== null || p.signalCode !== null) return;
    p.kill();
    await new Promise((r) => p.once('exit', r));
  };
  const url = `http://127.0.0.1:${port}`;
  const auth = 'Basic ' + Buffer.from('opencode:' + password).toString('base64');
  const api = async (method, path, body) => {
    const r = await fetch(url + path, {
      method,
      headers: { authorization: auth, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    });
    const t = await r.text();
    if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${t.slice(0, 400)}`);
    return t ? JSON.parse(t) : null;
  };
  const ready = async () => {
    for (let i = 0; ; i++) {
      try {
        return await api('GET', '/api/info');
      } catch (e) {
        if (i > 100 || p.exitCode !== null) throw new Error('OpenCode did not start:\n' + out.slice(-2000));
        await new Promise((r) => setTimeout(r, 100));
      }
    }
  };
  open();
  await ready();
  return {
    url,
    password,
    work,
    settings: join(root, 'config', 'opencode', 'opencode.json'),
    api,
    model,
    restart: async () => {
      await close();
      open();
      await ready();
    },
    stop: async () => {
      await close();
      model.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}
