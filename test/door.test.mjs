import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { after, before, test } from 'node:test';
import { PASSWORD, startBridge } from './bridge.mjs';
import { visitor } from '../server/http.ts';
import { printed } from '../server/store.ts';

let booth; before(async () => { booth = await startBridge({ OPENCODE_URL: 'http://127.0.0.1:9', OPENCODE_PASSWORD: 'server-secret-value' }); }); after(() => booth?.stop());
const ID = 'ses_abcdefghijkl'; const raw = (headers, path = '/api/me') => new Promise((r) => request({ host: '127.0.0.1', port: booth.port, path, headers }, (res) => { res.resume(); r(res.statusCode); }).end());
const run = (env) => spawnSync(process.execPath, ['server/main.ts'], { cwd: new URL('..', import.meta.url), env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 4000 });

test('nothing is available before signing in', async () => { for (const p of ['/api/stream', '/api/lines?id=hermes']) assert.equal((await booth.get(p)).status, 401); assert.equal((await booth.post('/api/act', { type: 'stop', id: ID })).status, 401); assert.equal((await (await booth.get('/api/me')).json()).in, false); });
test('requests from other sites are refused', async () => {
  for (const origin of ['https://evil.example', 'null', '']) assert.equal((await booth.post('/api/login', { password: 'x' }, { origin })).status, 403); assert.equal((await booth.post('/api/login', { password: 'x' }, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal(await raw({ host: 'evil.example' }), 421); assert.equal(await raw({ host: 'evil.example' }, '/'), 421); assert.equal((await booth.post('/api/login', '{}', { 'content-type': 'text/plain' })).status, 415);
});
test('the page has a strict policy and nothing else is served', async () => {
  const r = await booth.get('/'); const csp = r.headers.get('content-security-policy'); assert.match(csp, /default-src 'none'/); assert.ok(!/unsafe|https?:|\*/.test(csp)); assert.ok(!/<script(?![^>]*src=)|\sstyle=|\son\w+=/i.test(await r.text())); assert.equal(r.headers.get('access-control-allow-origin'), null);
  const icon = await booth.get('/icon.svg'); assert.equal(icon.status, 200); assert.equal(icon.headers.get('content-type'), 'image/svg+xml'); assert.ok(!/<script|\son\w+=|href=/i.test(await icon.text()));
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/server/main.ts', '/.env', '/app.js.map']) assert.equal((await booth.get(p)).status, 404);
});
test('signing in, bad input and signing out', async () => {
  const r = await booth.login(); assert.equal(r.status, 200); assert.match(booth.setCookie, /HttpOnly; SameSite=Strict/); assert.equal((await (await booth.get('/api/me')).json()).in, true);
  for (const a of [null, [], {}, { type: 'exec' }, { type: 'stop' }, { type: 'stop', id: '../x' }, { type: 'say', id: ID, text: '' }, { type: 'say', id: ID, text: 'x'.repeat(20_001) }, { type: 'approve', id: ID, ask: '../../x' }, { type: 'reply', id: ID, ask: 'a', answer: { a: { b: 1 } } }]) assert.equal((await booth.post('/api/act', a)).status, 400, JSON.stringify(a)?.slice(0, 60));
  assert.equal((await booth.post('/api/act', { type: 'say', id: ID, text: 'x'.repeat(110_000) })).status, 413); assert.equal((await booth.post('/api/act', { type: 'stop', id: ID })).status, 409);
  assert.equal((await booth.post('/api/logout', {})).status, 200); assert.equal((await booth.get('/api/stream')).status, 401, 'the old cookie stops working');
});
test('wrong passwords are slowed down', async () => { const got = []; for (let i = 0; i < 7; i++) got.push((await booth.post('/api/login', { password: 'guess ' + i })).status); assert.deepEqual(got, [401, 401, 401, 401, 401, 429, 429]); assert.ok(!booth.output().includes('server-secret-value') && !booth.output().includes('guess')); });
test('someone guessing passwords cannot keep others out', async () => {
  const b = await startBridge({ OPENCODE_URL: 'http://127.0.0.1:9', OPENCODE_PASSWORD: 'x' }); const login = async (password, from, cookie = '') => { const r = await b.post('/api/login', { password }, { 'x-forwarded-for': from, cookie }); return [r.status, r.headers.getSetCookie()]; };
  try {
    const [, cookies] = await login(PASSWORD, '203.0.113.1'); const mark = cookies.find((c) => /-known=/.test(c)); assert.match(mark, /HttpOnly; SameSite=Strict/); const mine = mark.split(';')[0];
    assert.equal((await b.get('/api/stream', { cookie: mine })).status, 401, 'the mark alone opens nothing');
    for (let i = 0; i < 5; i++) assert.equal((await login('no', `10.9.9.${i}, 203.0.113.9`))[0], 401); assert.equal((await login(PASSWORD, '203.0.113.9'))[0], 429, 'a made-up address in front does not help'); assert.equal((await login(PASSWORD, '203.0.113.2'))[0], 200, 'another address is not affected');
    for (let i = 0; i < 25; i++) assert.equal((await login('no', `198.51.100.${i}`))[0], 401); assert.equal((await login('no', '198.51.100.77'))[0], 429, 'all together have a limit too'); assert.equal((await login(PASSWORD, '198.51.100.78'))[0], 429);
    assert.equal((await login(PASSWORD, '203.0.113.9', mine))[0], 200, 'a browser that was here before always gets its turn');
    for (const forged of [mine.slice(0, -2) + 'xx', mine.replace(/=.{4}/, '=AAAA'), 'booth-known=', 'booth-known=a.b']) assert.equal((await login(PASSWORD, '203.0.113.9', forged))[0], 429);
    for (let i = 0; i < 5; i++) assert.equal((await login('no', '203.0.113.1', mine))[0], 401); assert.equal((await login(PASSWORD, '203.0.113.1', mine))[0], 429, 'that browser has a limit of its own');
  } finally { await b.stop(); }
});
test('where a visitor comes from', () => {
  for (const [peer, forwarded, is] of [['203.0.113.5', '1.2.3.4', '203.0.113.5'], ['172.18.0.1', '1.2.3.4', '1.2.3.4'], ['::ffff:192.168.1.2', '9.9.9.9, 1.2.3.4', '1.2.3.4'], ['127.0.0.1', '', '127.0.0.1'], ['10.0.0.1', 'evil\nline', '10.0.0.1'], ['172.32.0.1', '1.2.3.4', '172.32.0.1'],
    ['fd00::1', '2001:db8:0:1::5', '2001:db8:0:1::/64'], ['::1', '2001:0db8:0:0001:ffff::9', '2001:db8:0:1::/64'], ['2001:db8::1', '1.2.3.4', '2001:db8:0:0::/64'], ['', '', '?']]) assert.equal(visitor(peer, forwarded), is, `${peer} ${forwarded}`);
});
test('what a command printed is tidied, masked and kept short', () => {
  assert.equal(printed('\u001b[31mred\u001b[0m\n10%\r100%\r\n\u001b]0;title\u0007ok\n\n'), 'red\n100%\nok'); assert.equal(printed('TOKEN=abcdef123456 x'), 'TOKEN=[hidden] x');
  const long = printed('first\n' + 'row of text\n'.repeat(100_000) + 'last'); assert.ok(long.length < 17_000); assert.match(long, /^first\n[\s\S]*\[ the middle is left out: 1\d{3}k characters \][\s\S]*\nlast$/);
  const from = Date.now(); for (const bad of ['password'.repeat(50_000), 'password=' + ' '.repeat(400_000), '-----BEGIN PRIVATE KEY-----'.repeat(15_000), '\u001b]'.repeat(200_000), '\r'.repeat(400_000)]) printed(bad); assert.ok(Date.now() - from < 4000, `took ${Date.now() - from} ms`);
});
test('it will not start without a real password, and a demo cannot reach agents', async () => {
  assert.match(run({ OPENCODE_URL: 'http://x' }).stderr, /BOOTH_PASSWORD/); assert.match(run({ OPENCODE_URL: 'http://x', BOOTH_PASSWORD: 'short' }).stderr, /at least 12 characters, but only 5 arrived/); assert.match(run({ HERMES_URL: 'http://x', BOOTH_PASSWORD: 'long enough password' }).stderr, /HERMES_KEY/);
  for (const page of ['javascript:alert(1)', 'opencode.example']) assert.match(run({ OPENCODE_URL: 'http://x', BOOTH_PASSWORD: 'long enough password', OPENCODE_PAGE: page }).stderr, /OPENCODE_PAGE (must start with|is not a web address)/);
  const demo = await startBridge({ BOOTH_DEMO: 'true', OPENCODE_URL: 'http://127.0.0.1:9' }); try { await demo.watch(); assert.equal(demo.state.demo, true); await demo.act({ type: 'start', repo: 'demo-api', text: 'x' }); } finally { await demo.stop(); }
});
