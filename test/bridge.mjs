// Starts the real bridge as its own process and talks to it the way the page does.
import { createServer as createHttp, request } from 'node:http';
import { spawn } from 'node:child_process';
import { connect, createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { merge } from '../web/src/dom.js';

export const until = async (check, what, ms = 20_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error('Timed out waiting for ' + (typeof what === 'function' ? what() : what));
    await new Promise((r) => setTimeout(r, 40));
  }
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const PASSWORD = 'a made-up test password';
/** One see-through pixel. */
export const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
export const PIC = { name: '', uri: PNG };
/** A file to send along. */
export const asFile = (name, body, type = 'text/plain') => ({
  name,
  uri: `data:${type};base64,${Buffer.from(body).toString('base64')}`,
});

/** A way to a server that can be cut: all of it, or only the requests for one path. */
export async function door(url) {
  const open = new Set();
  const server = createServer((a) => {
    const b = connect(Number(new URL(url).port), '127.0.0.1');
    const both = { a, path: '' };
    open.add(both);
    a.on('data', (d) => (both.path = /^[A-Z]+ (\S+) HTTP/.exec(d.toString('latin1'))?.[1] ?? both.path));
    a.pipe(b).pipe(a);
    for (const end of [a, b])
      end
        .on('error', () => {})
        .on('close', () => {
          a.destroy();
          b.destroy();
          open.delete(both);
        });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const cut = (path = '') => open.forEach((c) => c.path.endsWith(path) && c.a.destroy());
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    cut,
    close: () => {
      server.close();
      cut();
    },
  };
}
/** Stands in between and answers some requests itself. "rule" gives what to say: {status, body}, or nothing to pass it on. */
export async function between(url) {
  const way = { rule: () => null, seen: [] };
  const server = createHttp((q, r) => {
    way.seen.push(`${q.method} ${q.url.split('?')[0]}`);
    const own = way.rule(q);
    if (own) {
      q.resume();
      return r.writeHead(own.status, { 'content-type': 'application/json' }).end(own.body);
    }
    const to = request(url + q.url, { method: q.method, headers: q.headers }, (a) => {
      r.writeHead(a.statusCode, a.headers);
      r.flushHeaders();
      a.pipe(r);
    });
    to.on('error', () => r.destroy());
    r.on('close', () => to.destroy());
    q.pipe(to);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  way.url = `http://127.0.0.1:${server.address().port}`;
  way.close = () => {
    server.close();
    server.closeAllConnections();
  };
  return way;
}
export async function startBridge(env) {
  const port = await new Promise((r) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port: p } = s.address();
      s.close(() => r(p));
    });
  });
  const origin = `http://localhost:${port}`;
  let out = '';
  const p = spawn(process.execPath, [join(resolve(import.meta.dirname, '..'), 'server/main.ts')], {
    env: { PATH: process.env.PATH, BOOTH_PORT: String(port), BOOTH_PASSWORD: PASSWORD, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const s of [p.stdout, p.stderr])
    s.on('data', (d) => {
      out += d;
    });
  await until(async () => {
    if (p.exitCode !== null) throw new Error('The bridge stopped: ' + out);
    return fetch(origin + '/healthz').then(
      (r) => r.ok,
      () => false,
    );
  }, 'the bridge');
  const booth = {
    origin,
    port,
    output: () => out,
    state: null,
    board: null,
    shown: null,
    seen: [],
    cookie: '',
    key: '',
    live: '',
  };
  booth.post = (path, body, headers = {}) =>
    fetch(origin + path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie: booth.cookie,
        'x-booth-key': booth.key,
        ...headers,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  booth.get = (path, headers = {}) =>
    fetch(origin + path, { headers: { cookie: booth.cookie, 'x-booth-key': booth.key, ...headers } });
  booth.login = async () => {
    const r = await booth.post('/api/login', { password: PASSWORD });
    booth.setCookie = r.headers.get('set-cookie');
    booth.cookie = booth.setCookie.split(';')[0];
    if (r.ok) ({ key: booth.key, stream: booth.live } = await r.clone().json());
    return r;
  };
  booth.act = async (action) => {
    const r = await booth.post('/api/act', action);
    const data = await r.json();
    if (!r.ok) throw new Error(`${r.status} ${data.error}`);
    return data;
  };
  booth.lines = async (id) => (await (await booth.get('/api/lines?id=' + id)).json()).lines;
  booth.watch = async () => {
    const r = await booth.get('/api/stream?key=' + booth.live);
    const decoder = new TextDecoder();
    let buffer = '';
    (async () => {
      for await (const chunk of r.body) {
        buffer += decoder.decode(chunk, { stream: true });
        for (let i; (i = buffer.indexOf('\n\n')) >= 0;) {
          const f = buffer.slice(0, i);
          buffer = buffer.slice(i + 2);
          if (f.startsWith('event: lines')) booth.shown = JSON.parse(f.split('\ndata: ')[1]);
          if (f.startsWith('event: cards')) booth.board = JSON.parse(f.split('\ndata: ')[1]);
          if (f.startsWith('event: state')) {
            booth.state = merge(booth.state, JSON.parse(f.split('\ndata: ')[1]));
            booth.seen.push(booth.state);
          }
        }
      }
    })().catch(() => {});
    await until(() => booth.state && booth.board, 'the first state');
  };
  booth.card = (title) => booth.board?.cards.find((c) => c.title === title);
  booth.lane = (title, lane, status) =>
    until(
      () => {
        const c = booth.card(title);
        return c?.lane === lane && (status === undefined || c.status === status) && !c.busy && c;
      },
      () => `the card "${title}" in ${lane} ${status ?? ''} (now ${JSON.stringify(booth.card(title))})`,
    );
  booth.text = async (id) => (await (await booth.get('/api/card?id=' + id)).json()).text;
  booth.job = (title) => booth.state?.jobs.find((j) => j.title === title);
  booth.is = (title, status) =>
    until(
      () => {
        const j = booth.job(title);
        return j?.status === status && j;
      },
      () => `"${title}" to be ${status} (now ${booth.job(title)?.status})`,
    );
  booth.stop = async () => {
    p.kill();
    await new Promise((r) => (p.exitCode !== null || p.signalCode ? r() : p.once('exit', r)));
  };
  return booth;
}
