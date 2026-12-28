import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { after, before, test } from 'node:test';
import { startBridge } from './bridge.mjs';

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
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/server/main.ts', '/.env', '/app.js.map']) assert.equal((await booth.get(p)).status, 404);
});
test('signing in, bad input and signing out', async () => {
  const r = await booth.login(); assert.equal(r.status, 200); assert.match(booth.setCookie, /HttpOnly; SameSite=Strict/); assert.equal((await (await booth.get('/api/me')).json()).in, true);
  for (const a of [null, [], {}, { type: 'exec' }, { type: 'stop' }, { type: 'stop', id: '../x' }, { type: 'say', id: ID, text: '' }, { type: 'say', id: ID, text: 'x'.repeat(12_001) }, { type: 'approve', id: ID, ask: '../../x' }, { type: 'reply', id: ID, ask: 'a', answer: { a: { b: 1 } } }]) assert.equal((await booth.post('/api/act', a)).status, 400, JSON.stringify(a)?.slice(0, 60));
  assert.equal((await booth.post('/api/act', { type: 'say', id: ID, text: 'x'.repeat(70_000) })).status, 413); assert.equal((await booth.post('/api/act', { type: 'stop', id: ID })).status, 409);
  assert.equal((await booth.post('/api/logout', {})).status, 200); assert.equal((await booth.get('/api/stream')).status, 401, 'the old cookie stops working');
});
test('wrong passwords are slowed down', async () => { const got = []; for (let i = 0; i < 7; i++) got.push((await booth.post('/api/login', { password: 'guess ' + i })).status); assert.deepEqual(got, [401, 401, 401, 401, 401, 429, 429]); assert.ok(!booth.output().includes('server-secret-value') && !booth.output().includes('guess')); });
test('it will not start without a real password, and a demo cannot reach agents', async () => {
  assert.match(run({ OPENCODE_URL: 'http://x' }).stderr, /BOOTH_PASSWORD/); assert.match(run({ OPENCODE_URL: 'http://x', BOOTH_PASSWORD: 'short' }).stderr, /at least 12 characters, but only 5 arrived/); assert.match(run({ HERMES_URL: 'http://x', BOOTH_PASSWORD: 'long enough password' }).stderr, /HERMES_KEY/);
  const demo = await startBridge({ BOOTH_DEMO: 'true', OPENCODE_URL: 'http://127.0.0.1:9' }); try { await demo.watch(); assert.equal(demo.state.demo, true); await demo.act({ type: 'start', repo: 'demo-api', text: 'x' }); } finally { await demo.stop(); }
});
