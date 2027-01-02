// Pictures an agent made, and apps that run in a project. The scripts run for real here, as they would in the OpenCode container:
// on Linux with /proc, on a Mac with lsof.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { Pictures, picture } from '../server/pictures.ts';
import { FIND, Preview, found } from '../server/preview.ts';
import { PNG, startBridge, until, sleep } from './bridge.mjs';
import { openCodeRig } from './rig.mjs';

/** Runs commands here, the way OpenCode does in its container. */
function tasks() {
  const all = new Map();
  let n = 0;
  const go = (script, args, mark = {}) => {
    const p = spawn('sh', ['-c', script, 'booth', ...args], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const t = { id: 'sh_' + ++n, p, out: '', running: true, mark, args };
    for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (t.out += d));
    t.done = new Promise((r) => p.on('close', (code) => ((t.running = false), r(code))));
    all.set(t.id, t);
    return t;
  };
  const kill = (t) => {
    try {
      process.kill(-t.p.pid);
    } catch {
      /* it has ended */
    }
  };
  return {
    all,
    run: async (script, args) => {
      const t = go(script, args);
      const code = await t.done;
      all.delete(t.id);
      return { code, out: t.out };
    },
    start: async (script, args, _, mark) => go(script, args, mark).id,
    list: async () => [...all.values()].filter((t) => t.running),
    look: async (id) => all.get(id) ?? null,
    end: async (id) => {
      const t = all.get(id);
      if (t) kill(t);
      all.delete(id);
    },
    stop: () => [...all.values()].forEach(kill),
  };
}
const refused = (what) => (e) => e.constructor.name === 'Refused' && what.test(e.message);

test('only a picture counts as one, whatever it is called', () => {
  const b = (s) => Buffer.from(s, 'latin1').toString('base64');
  assert.equal(picture(PNG.split(',')[1]), PNG);
  assert.match(picture(b('\xff\xd8\xff\xe0rest')), /^data:image\/jpeg;/);
  assert.match(picture(b('GIF89a...')), /^data:image\/gif;/);
  assert.match(picture(b('RIFF\x01\x01\x01\x01WEBPVP8 ')), /^data:image\/webp;/);
  assert.match(picture(b('<?xml version="1.0"?>\n<!-- made by hand -->\n<svg viewBox="0 0 1 1"/>')), /svg\+xml/);
  for (const no of ['', 'root:x:0:0', '<html><svg>', 'SECRET=1', 'RIFF1234WAVE', '%PDF-1.7'])
    assert.equal(picture(b(no)), '', no);
  assert.equal(picture('not base64!'), '');
});

describe('pictures', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'booth-pictures-')));
  const pictures = new Pictures(tasks().run);
  const bytes = Buffer.from(PNG.split(',')[1], 'base64');
  const put = (path, data = bytes) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), data);
  };
  before(() => {
    for (const n of ['10-last.png', '2-dark.PNG', "1 it's $(touch x) light.png"]) put('shots/' + n);
    put('shots/notes.txt', 'text');
    put('shots/.env', 'SECRET=1');
    put('shots/deeper/other.png');
    put('job/docs/a.png');
    put('job/fake.png', 'SECRET=1');
    put('job/big.png', Buffer.concat([bytes, Buffer.alloc(10_000_001)]));
    put('job/-rf.png');
    symlinkSync('/etc/passwd', join(root, 'job/docs/link.png'));
  });
  after(() => rmSync(root, { recursive: true, force: true }));
  const job = join(root, 'job');
  const shots = join(root, 'shots');
  const names = ["1 it's $(touch x) light.png", '2-dark.PNG', '10-last.png'];

  test('a folder shows its pictures in order, and nothing else', async () => {
    assert.deepEqual(await pictures.list(job, shots + '/', []), { folder: shots, name: '', names, more: false });
    assert.deepEqual(await pictures.list(job, shots + '/2-dark.PNG', []), {
      ...{ folder: shots, name: '2-dark.PNG' },
      ...{ names, more: false },
    });
    for (const n of names) assert.equal(await pictures.read(join(shots, n)), PNG, n);
  });
  test('a name is looked up in the project first, then in the folders that were named with it', async () => {
    assert.equal((await pictures.list(job, 'docs/a.png', [])).folder, join(job, 'docs'));
    assert.equal((await pictures.list(job, '10-last.png', ['/nowhere', shots + '/'])).folder, shots);
    assert.equal((await pictures.list(job, '-rf.png', [])).name, '-rf.png');
    await assert.rejects(pictures.list(job, '~/no-such-picture.png', []), refused(/no longer there/));
    assert.deepEqual((await pictures.list(job, 'docs', [])).names, ['a.png'], 'a link is not listed');
    await assert.rejects(pictures.list(job, '10-last.png', []), refused(/no longer there/));
    await assert.rejects(pictures.list(job, shots + '/none.png', [shots]), refused(/no longer there/));
    await assert.rejects(pictures.list(job, shots + '/notes.txt', []), refused(/not a picture/));
    await assert.rejects(pictures.list(root, root, []), refused(/no pictures/));
  });
  test('what is not a picture never comes out', async () => {
    for (const p of [join(job, 'fake.png'), join(shots, '.env'), join(job, 'docs/link.png'), '/etc/passwd'])
      await assert.rejects(pictures.read(p), refused(/not a picture/), p);
    await assert.rejects(pictures.read(join(job, 'big.png')), refused(/too large/));
    await assert.rejects(pictures.read(join(job, 'gone.png')), refused(/no longer there/));
    for (const p of ['a.png', '/tmp/../etc/x.png', '/dev/zero'])
      await assert.rejects(pictures.read(p), refused(/./), p);
  });
});

test('reads what listens in a project from what Linux says about it', () => {
  const json = JSON.stringify({
    scripts: {
      build: 'vite build',
      preview: 'vite preview',
      'dev:docs': 'astro dev',
      dev: 'vite',
      test: 'x',
      start: 5,
    },
  });
  const tcp = [
    '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode',
    '   0: 0100007F:144F 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 555 1 0 100 0 0 10 0',
    '   1: 00000000:1000 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 777 1 0 100 0 0 10 0',
    '   2: 0100007F:144F 0100007F:9999 01 00000000:00000000 00:00000000 00000000  1000        0 556 1 0 100 0 0 10 0',
    '  sl  local_address                         remote_address                        st tx_queue rx_queue',
    '   0: 00000000000000000000000000000000:1F90 00000000000000000000000000000000:0000 0A 0:0 00:00 0 1000 0 888 1 0',
    '',
  ].join('\n');
  const who =
    '555 556 |node /workspace/shop/node_modules/.bin/vite --port 5199\n888 |python3 -m http.server 8080 \n12 |sleep 5\n';
  const got = found(['/workspace/shop', json, 'pnpm-lock.yaml\n', who, tcp].join('\0'));
  assert.deepEqual(got.apps, [
    { port: 5199, name: 'vite' },
    { port: 8080, name: 'http.server' },
  ]);
  assert.deepEqual(
    got.scripts.map((s) => s.command),
    ['pnpm run dev', 'pnpm run dev:docs', 'pnpm run preview'],
  );
  assert.deepEqual(found('/x\0{ broken\0\0\0').scripts, []);
});

test('finds only what was started in the project, with /proc as Linux has it', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'booth-proc-')));
  const proc = join(root, 'proc');
  try {
    for (const d of ['shop/packages/web', 'shop-two']) mkdirSync(join(root, d), { recursive: true });
    writeFileSync(join(root, 'shop/package.json'), '{"scripts":{"dev":"vite"}}');
    mkdirSync(join(proc, 'net'), { recursive: true });
    const run = (pid, cwd, socket, cmdline) => {
      mkdirSync(join(proc, String(pid), 'fd'), { recursive: true });
      symlinkSync(join(root, cwd), join(proc, String(pid), 'cwd'));
      symlinkSync('/dev/null', join(proc, String(pid), 'fd/0'));
      if (socket) symlinkSync(`socket:[${socket}]`, join(proc, String(pid), 'fd/19'));
      writeFileSync(join(proc, String(pid), 'cmdline'), cmdline.replaceAll(' ', '\0') + '\0');
    };
    run(10, 'shop', '', 'npm run dev');
    run(11, 'shop', 501, 'node /x/node_modules/.bin/vite --host');
    run(12, 'shop/packages/web', 502, 'python3 -m http.server 8080');
    run(13, 'shop-two', 503, 'node other.js');
    run(14, '.', 504, 'opencode serve');
    mkdirSync(join(proc, '15')); // someone else's, or just gone
    const line = (port, inode, state = '0A') =>
      `   0: 00000000:${port.toString(16).toUpperCase().padStart(4, '0')} 00000000:0000 ${state} 0:0 00:0 0 1000 0 ${inode} 1\n`;
    const head = '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n';
    writeFileSync(join(proc, 'net/tcp'), head + line(5173, 501) + line(4000, 503) + line(4096, 504));
    writeFileSync(join(proc, 'net/tcp6'), head + line(8080, 502) + line(9999, 501, '01'));
    const { code, out } = await tasks().run(FIND, [join(root, 'shop'), proc]);
    assert.equal(code, 0);
    const got = found(out);
    assert.deepEqual(got.apps, [
      { port: 5173, name: 'vite' },
      { port: 8080, name: 'http.server' },
    ]);
    assert.deepEqual(got.scripts, [{ name: 'dev', command: 'npm run dev', does: 'vite' }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const APP = `const http = require('http'), c = require('crypto');
const s = http.createServer((q, r) => {
  if (q.url === '/away') return r.writeHead(302, { location: 'http://localhost:' + s.address().port + '/dev/' }).end();
  if (q.url.startsWith('/to?')) return r.writeHead(302, { location: decodeURIComponent(q.url.slice(4)) }).end();
  if (q.url === '/out') return r.writeHead(302, { location: 'https://example.com/x' }).end();
  const raw = { '/zero': 'HTTP/1.1 000 x', '/switch': 'HTTP/1.1 101 x\\r\\nupgrade: x\\r\\nconnection: Upgrade', '/junk': 'junk' }[q.url];
  if (raw) return q.socket.write(raw + '\\r\\n\\r\\n');
  if (q.url === '/news') return r.writeHead(200, { 'content-type': 'text/event-stream' }).flushHeaders();
  if (q.url === '/early') {
    // Hanging up in the same moment can take the answer along, whoever asks.
    q.socket.write('HTTP/1.1 413 x\\r\\nconnection: close\\r\\ncontent-length: 9\\r\\n\\r\\ntoo large');
    return setTimeout(() => q.socket.destroy(), 200);
  }
  let body = '';
  q.on('data', (d) => (body += d)).on('end', () => {
    r.setHeader('set-cookie', ['mine=1; Domain=example.com; Path=/', 'booth=stolen; Path=/']);
    r.setHeader('x-frame-options', 'DENY');
    r.setHeader('content-security-policy', "frame-ancestors 'none'; default-src 'self'");
    r.end(JSON.stringify({ url: q.url, method: q.method, headers: q.headers, body }));
  });
});
s.on('upgrade', (q, k) => {
  if (q.url === '/refuse') {
    const say = (t) => k.write('HTTP/1.1 200 OK\\r\\ncontent-length: ' + t.length + '\\r\\n\\r\\n' + t);
    k.on('data', () => say('leaked')).on('error', () => {});
    return say('no');
  }
  k.write('HTTP/1.1 101 Switching Protocols\\r\\nupgrade: websocket\\r\\nconnection: Upgrade\\r\\n\\r\\nhello ' + q.headers.origin + ' ' + q.headers.host + ' ');
  k.on('data', (d) => k.write('echo ' + d));
  k.on('error', () => {});
});
s.listen(Number(process.env.PORT) || 0, '127.0.0.1', () => console.log('ready'));
`;
describe('a running app', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'booth-app-')));
  const box = tasks();
  let preview;
  let door;
  let at;
  let signedIn = true;
  const alive = () => signedIn;
  before(async () => {
    for (const n of ['shop', 'other']) mkdirSync(join(root, n));
    writeFileSync(join(root, 'shop/app.cjs'), APP);
    writeFileSync(
      join(root, 'shop/package.json'),
      JSON.stringify({ scripts: { dev: 'node app.cjs', start: 'node broken.cjs', build: 'touch built' } }),
    );
    writeFileSync(join(root, 'other/package.json'), '{}');
    const spare = createServer().listen(0, '127.0.0.1');
    await new Promise((r) => spare.once('listening', r));
    const { port } = spare.address();
    await new Promise((r) => spare.close(r));
    at = `http://localhost:${port}`;
    preview = new Preview(
      { url: new URL(at), port, booth: 'http://localhost:1', workspace: root, opencode: 'http://127.0.0.1:4096' },
      box,
    );
    door = preview.serve().listen(port, '127.0.0.1');
  });
  after(async () => {
    await preview.close();
    door.closeAllConnections();
    door.close();
    box.stop();
    rmSync(root, { recursive: true, force: true });
  });
  const ask = (path, headers = {}, method = 'GET', body) =>
    new Promise((done, fail) => {
      const q = request(at + path, { method, headers, agent: false }, (r) => {
        let text = '';
        r.on('data', (d) => (text += d)).on('end', () => done({ status: r.statusCode, headers: r.headers, text }));
      });
      q.on('error', fail);
      q.end(body);
    });
  const enter = async (path = '/') => {
    const { apps } = await preview.look('shop');
    const link = await preview.act({ type: 'app-open', repo: 'shop', port: apps[0].port, path }, alive);
    assert.ok(link.startsWith(at + '/__booth?ticket='));
    const r = await ask(link.slice(at.length));
    return { r, link, cookie: r.headers['set-cookie']?.[0].split(';')[0], port: apps[0].port };
  };

  test('starts what the project offers, finds it, and stops it', async () => {
    let now = await preview.look('shop');
    assert.deepEqual(now, {
      apps: [],
      scripts: [
        { name: 'dev', command: 'npm run dev', does: 'node app.cjs' },
        { name: 'start', command: 'npm run start', does: 'node broken.cjs' },
      ],
      mine: null,
    });
    await assert.rejects(
      preview.act({ type: 'app-start', repo: 'shop', script: 'build' }, alive),
      refused(/no longer/),
    );
    await assert.rejects(preview.act({ type: 'app-start', repo: '../shop', script: 'dev' }, alive), refused(/Pick/));
    await assert.rejects(preview.look('gone'), refused(/no longer there/));

    await preview.act({ type: 'app-start', repo: 'shop', script: 'start' }, alive);
    now = await until(async () => {
      const n = await preview.look('shop');
      return n.mine && !n.mine.running && n;
    }, 'the end of what is broken');
    assert.match(now.mine.out, /Cannot find module/);

    await preview.act({ type: 'app-start', repo: 'shop', script: 'dev' }, alive);
    now = await until(async () => {
      const n = await preview.look('shop');
      return n.apps.length && n;
    }, 'the app');
    assert.equal(now.mine.name, 'npm run dev');
    assert.equal(now.apps.length, 1);
    await assert.rejects(preview.act({ type: 'app-start', repo: 'shop', script: 'dev' }, alive), refused(/already/));
    assert.deepEqual((await preview.look('other')).apps, [], 'another project does not have it');

    // After a restart it is known again.
    const again = new Preview(
      { url: new URL(at), port: 1, booth: '', workspace: root, opencode: 'http://127.0.0.1:4096' },
      box,
    );
    assert.equal((await again.look('shop')).mine.name, 'npm run dev');
  });

  test('opens only with a ticket, which works once', async () => {
    assert.equal((await ask('/')).status, 401);
    const { r, link, cookie } = await enter('/dev/?theme=storybook&icons#top');
    assert.equal(r.status, 303);
    assert.equal(r.headers.location, '/dev/?theme=storybook&icons#top');
    assert.match(r.headers['set-cookie'][0], /^booth-preview=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax$/);
    assert.equal((await ask(link.slice(at.length))).status, 401, 'a second time');
    assert.equal((await ask('/', { cookie: 'booth-preview=made-up' })).status, 401);
    assert.equal((await ask('/', { cookie, host: 'evil.example' })).status, 421);
    assert.equal((await ask('/', { cookie })).status, 200);
    signedIn = false;
    assert.equal((await ask('/', { cookie })).status, 401, 'after signing out');
    signedIn = true;
    assert.equal((await ask('/', { cookie })).status, 401, 'and it stays closed');
    for (const path of ['https://evil.example/', '//evil.example/x', '/.//evil.example/x'])
      await assert.rejects(enter(path), refused(/after the server/), path);
    const { apps } = await preview.look('shop');
    for (const port of [4096, 22, apps[0].port + 1])
      await assert.rejects(preview.act({ type: 'app-open', repo: 'shop', port, path: '/' }, alive), refused(/listens/));
  });

  test("the app does not see Fixer's Booth, and cannot take its cookies over", async () => {
    const { cookie, port } = await enter();
    const r = await ask(
      '/save?x=1',
      {
        cookie: `booth=secret; ${cookie}; __Host-booth=secret; booth-known=secret; mine=1`,
        origin: at,
        referer: at + '/dev/',
        'x-forwarded-for': '10.0.0.9',
        'x-booth-key': 'secret',
        'content-type': 'text/plain',
      },
      'POST',
      'some words',
    );
    const got = JSON.parse(r.text);
    assert.deepEqual([got.method, got.url, got.body], ['POST', '/save?x=1', 'some words']);
    assert.ok(!/secret|10\.0\.0\.9/.test(r.text));
    assert.equal(got.headers.cookie, 'mine=1');
    assert.equal(got.headers.host, `localhost:${port}`);
    assert.equal(got.headers.origin, `http://localhost:${port}`);
    assert.equal(got.headers.referer, `http://localhost:${port}/dev/`);
    assert.deepEqual(r.headers['set-cookie'], ['mine=1; Path=/']);
    assert.equal(r.headers['x-frame-options'], undefined);
    assert.equal(r.headers['content-security-policy'], "default-src 'self', frame-ancestors http://localhost:1");
    assert.equal((await ask('/away', { cookie })).headers.location, '/dev/');
    assert.equal((await ask('/out', { cookie })).headers.location, 'https://example.com/x');
    const to = async (url) => (await ask('/to?' + encodeURIComponent(url), { cookie })).headers.location;
    for (const host of ['localhost', '127.0.0.1', '[::1]', '0.0.0.0']) {
      assert.equal(await to(`http://${host}:${port}`), '/', host);
      assert.equal(await to(`https://${host}:${port}/a?b#c`), '/a?b#c', host);
    }
    for (const other of [
      `http://localhost:${port - 1}/x`,
      `http://localhost:${port}0/x`,
      `http://localhost:${port}.example/x`,
      `http://localhost:${port}@example.com/x`,
      `http://example.com:${port}/x`,
      `/x?to=http://localhost:${port}/y`,
    ])
      assert.equal(await to(other), other, 'that is not this app');
    assert.equal((await ask('/sw.js', { cookie, 'service-worker': 'script' })).status, 403);
  });

  test('a line that stays open works, but not from another site', async () => {
    const { cookie, port } = await enter();
    const open = (headers) =>
      new Promise((done) => {
        const s = connect(Number(new URL(at).port), '127.0.0.1');
        let text = '';
        s.on('data', (d) => {
          text += d;
          if (text.includes('hello') && !text.includes('echo')) s.write('ping');
          if (text.includes('echo ping')) s.destroy();
        });
        s.on('close', () => done(text));
        const all = {
          host: new URL(at).host,
          connection: 'Upgrade',
          upgrade: 'websocket',
          cookie,
          origin: at,
          ...headers,
        };
        s.write(
          `GET /live HTTP/1.1\r\n${Object.entries(all)
            .map(([k, v]) => `${k}: ${v}\r\n`)
            .join('')}\r\n`,
        );
      });
    const text = await open({});
    assert.match(text, /^HTTP\/1\.1 101 /);
    assert.match(text, new RegExp(`hello http://localhost:${port} localhost:${port} echo ping`));
    assert.match(await open({ origin: 'https://evil.example' }), /^HTTP\/1\.1 401 /);
    assert.match(await open({ cookie: '' }), /^HTTP\/1\.1 401 /);
  });

  test('nothing an app answers can end more than that one answer', async () => {
    const { cookie } = await enter();
    for (const path of ['/zero', '/switch', '/junk']) assert.equal((await ask(path, { cookie })).status, 502, path);
    const news = await new Promise((done, fail) => {
      const q = request(at + '/news', { headers: { cookie }, agent: false }, done)
        .on('error', fail)
        .end();
      setTimeout(() => q.destroy(new Error('no headers')), 3000).unref();
    });
    assert.equal(news.headers['content-type'], 'text/event-stream');
    news.destroy();
    const early = await ask('/early', { cookie }, 'POST', 'x'.repeat(300_000));
    assert.deepEqual([early.status, early.text], [413, 'too large']);
    await sleep(300); // until the app has hung up
    const removed = await ask('/x', { cookie, 'transfer-encoding': 'chunked' }, 'DELETE', 'which one');
    assert.equal(JSON.parse(removed.text).body, 'which one');
    assert.equal(removed.headers['cache-control'], 'no-store');
  });

  test('a line that the app does not agree to leads nowhere', async () => {
    const { cookie } = await enter();
    const text = await new Promise((done) => {
      const s = connect(Number(new URL(at).port), '127.0.0.1');
      let all = '';
      s.on('data', (d) => {
        all += d;
        s.write(`GET /next HTTP/1.1\r\nhost: ${new URL(at).host}\r\n\r\n`);
      });
      s.on('error', () => {}).on('close', () => done(all));
      s.write(
        `GET /refuse HTTP/1.1\r\nhost: ${new URL(at).host}\r\nconnection: Upgrade\r\nupgrade: websocket\r\norigin: ${at}\r\ncookie: ${cookie}\r\n\r\n`,
      );
    });
    assert.match(text, /^HTTP\/1\.1 502 /);
    assert.ok(!text.includes('leaked') && !text.includes('200 OK'), text);
  });

  test('an app gets only the cookies it has set, and cannot shut you out with one', async () => {
    const { cookie } = await enter();
    await ask('/', { cookie });
    const sent = async (all) => JSON.parse((await ask('/', { cookie: all })).text).headers.cookie;
    assert.equal(await sent(`sso=secret; mine=1; mine=other; ${cookie}`), 'mine=1');
    assert.equal(await sent(`booth-preview=junk; ${cookie}`), undefined);
    const { link } = await enter();
    assert.equal((await ask(link.slice(at.length), { cookie })).status, 401);
    const again = await enter();
    assert.equal((await ask('/', { cookie })).status, 200, 'another browser keeps its own');
    const { apps } = await preview.look('shop');
    const next = await preview.act({ type: 'app-open', repo: 'shop', port: apps[0].port, path: '/' }, alive);
    assert.equal((await ask(next.slice(at.length), { cookie: again.cookie })).status, 303);
    assert.equal((await ask('/', { cookie: again.cookie })).status, 401, 'the same browser has one');
  });

  test('whoever leaves early leaves nothing behind', async () => {
    const { cookie } = await enter();
    const relay = [...box.all.values()].find((t) => t.running && t.mark.booth.relay);
    const open = () =>
      Number(
        spawnSync('sh', [
          '-c',
          'lsof -nP -a -p "$1" -iTCP -sTCP:ESTABLISHED 2>/dev/null | wc -l',
          'x',
          String(relay.p.pid),
        ]).stdout,
      );
    for (let i = 0; i < 40; i++)
      await new Promise((done) => {
        const s = connect(Number(new URL(at).port), '127.0.0.1', () => {
          const live = i % 2 ? `connection: Upgrade\r\nupgrade: websocket\r\norigin: ${at}\r\n` : '';
          s.write(`GET /news HTTP/1.1\r\nhost: ${new URL(at).host}\r\n${live}cookie: ${cookie}\r\n\r\n`, () => {
            s.resetAndDestroy();
            done();
          });
        });
        s.on('error', () => {});
      });
    await until(
      () => open() <= 1,
      () => `the lines to end (${open()} left)`,
      5000,
    );
  });

  test('reaches an app on any address of the container', async (t) => {
    const own = Object.values(networkInterfaces())
      .flat()
      .find((x) => !x.internal && x.family === 'IPv4')?.address;
    const six = networkInterfaces()[process.platform === 'linux' ? 'lo' : 'lo0']?.some((x) => x.address === '::1');
    const code = (host) =>
      `const s=require('http').createServer((q,r)=>r.end('here')).listen(0,'${host}',()=>console.log(s.address().address))`;
    // "localhost" is what Vite uses. In a container without IPv6 to the outside that is ::1, which the name does not lead back to.
    for (const host of ['localhost', '0.0.0.0', ...(six ? ['::1'] : []), ...(own ? [own] : [])]) {
      const app = spawn('node', ['-e', code(host)], { cwd: join(root, 'other') });
      try {
        const where = await new Promise((r) => app.stdout.once('data', (d) => r(String(d).trim())));
        if (host === 'localhost') t.diagnostic(`localhost is ${where} here`);
        const [{ port }] = (await preview.look('other')).apps;
        const link = await preview.act({ type: 'app-open', repo: 'other', port, path: '/' }, alive);
        const cookie = (await ask(link.slice(at.length))).headers['set-cookie'][0].split(';')[0];
        assert.equal((await ask('/', { cookie })).text, 'here', host);
      } finally {
        app.kill();
        await new Promise((r) => app.once('close', r));
      }
    }
  });

  test('the way in needs its key, and is made anew when it is gone', async () => {
    const { cookie } = await enter();
    const relay = [...box.all.values()].find((t) => t.mark.booth.relay);
    const port = Number(relay.out.match(/port (\d+)/)[1]);
    const say = (line) =>
      new Promise((done) => {
        const s = connect(port, '127.0.0.1', () => s.write(line));
        let text = '';
        s.on('data', (d) => (text += d)).on('error', () => {});
        s.on('close', () => done(text));
      });
    assert.equal(await say(`${createHash('sha256').update('x').digest('hex')} 4096\n`), '');
    assert.equal(await say('x'.repeat(300)), '');
    assert.equal(await say(`${relay.args[1]} 1\n`), '', 'nothing listens there');
    process.kill(-relay.p.pid);
    await relay.done;
    assert.equal((await ask('/', { cookie })).status, 200);
    const relays = () => [...box.all.values()].filter((t) => t.running && t.mark.booth.relay);
    assert.equal(relays().length, 1);

    // Something else can take the port that it had.
    const [second] = relays();
    const taken = Number(second.out.match(/port (\d+)/)[1]);
    process.kill(-second.p.pid);
    await second.done;
    const other = createServer().listen(taken, '127.0.0.1');
    await new Promise((r) => other.once('listening', r));
    assert.equal((await ask('/', { cookie })).status, 200);
    other.close();
  });

  test('stops, and then says so', async () => {
    const { cookie } = await enter();
    await preview.act({ type: 'app-stop', repo: 'shop' }, alive);
    await until(async () => !(await preview.look('shop')).apps.length, 'the end of the app');
    const r = await ask('/', { cookie });
    assert.equal(r.status, 502);
    assert.match(r.text, /does not answer/);
    assert.match(r.headers['content-security-policy'], /frame-ancestors http:\/\/localhost:1$/);
    assert.equal((await preview.look('shop')).mine, null);
  });
});

const freePort = () =>
  new Promise((r) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => r(port));
    });
  });
const missing = spawnSync('opencode', ['--version']).status !== 0 && 'OpenCode is not installed here';
describe('previews with a real OpenCode', { skip: missing }, () => {
  let rig;
  let booth;
  let at;
  let shots;
  before(async () => {
    rig = await openCodeRig();
    shots = join(rig.work, '../shots');
    mkdirSync(shots);
    for (const n of ['1.png', '2.png']) writeFileSync(join(shots, n), Buffer.from(PNG.split(',')[1], 'base64'));
    writeFileSync(join(shots, 'secret.png'), 'TOKEN=1');
    writeFileSync(join(rig.work, 'demo-shop/app.cjs'), APP);
    writeFileSync(join(rig.work, 'demo-shop/package.json'), '{"scripts":{"dev":"node app.cjs"}}');
    const port = await freePort();
    at = `http://localhost:${port}`;
    booth = await startBridge({
      ...{ OPENCODE_URL: rig.url, OPENCODE_PASSWORD: rig.password, BOOTH_WORKSPACE: rig.work },
      ...{ BOOTH_PREVIEW_URL: at, BOOTH_PREVIEW_PORT: String(port) },
    });
    await booth.login();
    await booth.watch();
    await until(() => booth.state.links.opencode === 'up', 'OpenCode');
  });
  after(async () => {
    await booth?.stop();
    await rig?.stop();
  });
  const get = async (path, q) => {
    const r = await booth.get(`${path}?${new URLSearchParams(q)}`);
    return [r.status, await r.json()];
  };

  test('shows a picture an agent looked at, and those in a folder it named', async () => {
    const text = `tool read ${JSON.stringify({ path: join(shots, '1.png') })}`;
    await booth.act({ type: 'start', repo: 'demo-shop', text });
    const j = await until(() => booth.state.jobs.find((x) => x.status === 'done'), 'the job');
    const step = (await booth.lines(j.id)).find((l) => l.kind === 'tool');
    const [, out] = await get('/api/output', { id: j.id, ref: step.ref });
    assert.equal(out.pictures?.length, 1, JSON.stringify(out));
    assert.match(out.pictures[0], /^data:image\/png;base64,/);

    const [status, all] = await get('/api/pictures', { id: j.id, path: '2.png', near: shots + '/' });
    assert.equal(status, 200, JSON.stringify(all));
    assert.deepEqual(all, {
      folder: realpathSync(shots),
      name: '2.png',
      names: ['1.png', '2.png', 'secret.png'],
      more: false,
    });
    assert.deepEqual(await get('/api/picture', { path: join(all.folder, '2.png') }), [200, { src: PNG }]);
    const [no, said] = await get('/api/picture', { path: join(all.folder, 'secret.png') });
    assert.equal(no, 409);
    assert.ok(!JSON.stringify(said).includes('TOKEN'));
    assert.equal((await get('/api/pictures', { id: 'ses_none', path: '2.png' }))[0], 400);
    assert.equal((await fetch(`${booth.origin}/api/picture?path=/x.png`)).status, 401);
  });

  test('starts an app, shows it, and ends with the sign-in', async () => {
    assert.equal(booth.state.preview, true);
    await booth.act({ type: 'app-start', repo: 'demo-shop', script: 'dev' });
    const app = await until(async () => (await get('/api/apps', { repo: 'demo-shop' }))[1].apps[0], 'the app');
    const open = () => booth.act({ type: 'app-open', repo: 'demo-shop', port: app.port, path: '/dev/?x' });
    const enter = async () => (await fetch((await open()).text, { redirect: 'manual' })).headers;
    const headers = await enter();
    assert.equal(headers.get('location'), '/dev/?x');
    const cookie = headers.get('set-cookie').split(';')[0];
    const page = await fetch(at + '/dev/?x', { headers: { cookie } });
    assert.equal((await page.json()).url, '/dev/?x');
    assert.equal((await fetch(at + '/dev/?x')).status, 401);
    // What signs you in to Fixer's Booth opens nothing here, and the other way round.
    assert.equal((await fetch(at + '/', { headers: { cookie: booth.cookie } })).status, 401);
    assert.equal((await fetch(at + '/api/me')).status, 401);
    assert.equal((await fetch(booth.origin + '/api/projects', { headers: { cookie } })).status, 401);
    await booth.post('/api/logout', {});
    assert.equal((await fetch(at + '/dev/?x', { headers: { cookie } })).status, 401);
    await booth.login();
    await booth.act({ type: 'app-stop', repo: 'demo-shop' });
    await until(async () => !(await get('/api/apps', { repo: 'demo-shop' }))[1].apps.length, 'the end of it');
  });

  test('leaves nothing behind when it stops', async () => {
    await booth.act({ type: 'app-start', repo: 'demo-shop', script: 'dev' });
    const app = await until(async () => (await get('/api/apps', { repo: 'demo-shop' }))[1].apps[0], 'the app');
    await booth.act({ type: 'app-open', repo: 'demo-shop', port: app.port });
    await booth.stop();
    const { data } = await rig.api('GET', `/api/shell?location[directory]=${encodeURIComponent(rig.work)}`);
    const marks = data.filter((d) => d.status === 'running').map((d) => d.metadata?.booth);
    assert.deepEqual(marks, [{ app: 'demo-shop', script: 'npm run dev' }], 'the app goes on, the way in does not');
  });
});

test('an app never gets the address of the page itself', async () => {
  const start = (env) =>
    startBridge({ OPENCODE_URL: 'http://127.0.0.1:9', ...env }).then(
      async (b) => {
        const csp = (await b.get('/')).headers.get('content-security-policy');
        await b.stop();
        return csp;
      },
      (e) => e.message,
    );
  assert.match(
    await start({ BOOTH_PREVIEW_URL: 'http://localhost:8700', BOOTH_URL: 'http://localhost:8700' }),
    /another address/,
  );
  assert.match(
    await start({ BOOTH_PREVIEW_URL: 'http://b.example', BOOTH_URL: 'https://a.example' }),
    /https:\/\/ too/,
  );
  const free = 20_000 + Math.floor(Math.random() * 20_000);
  const env = { BOOTH_PREVIEW_URL: `http://localhost:${free}`, BOOTH_PREVIEW_PORT: String(free) };
  assert.match(await start(env), new RegExp(`; frame-src http://localhost:${free}$`));
  assert.ok(!(await start({})).includes('frame-src'));
});
