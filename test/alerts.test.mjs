import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { Alerts } from '../server/alerts.ts';
import { Store } from '../server/store.ts';
import { sleep, startBridge, until } from './bridge.mjs';

const PAGE = 'https://booth.example/';
let phone;
let got = [];
let answer = 200;
let hold = null;
let to;
const open = [];
before(async () => {
  phone = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    got.push({ path: req.url, token: req.headers.authorization, body: JSON.parse(raw) });
    await hold;
    res.writeHead(answer, answer === 302 ? { location: '/elsewhere' } : {}).end('{}');
  });
  await new Promise((r) => phone.listen(0, '127.0.0.1', r));
  to = `http://127.0.0.1:${phone.address().port}`;
});
beforeEach(() => {
  got = [];
  answer = 200;
  for (const a of open.splice(0)) a.close();
});
after(() => {
  for (const a of open) a.close();
  phone.closeAllConnections();
  phone.close();
});
const job = (code, status, ask = null) => ({
  id: 'ses_' + code,
  code,
  status,
  ask,
  title: 'A secret title',
  started: Date.now() + 1000,
});
const ask = (id, kind = 'permission') => ({ id, kind, title: 'Run a secret command', detail: ['rm -rf secret'] });
function booth(path = '/my-topic', seconds = 0, token = '') {
  const store = new Store("Fixer's Booth", false);
  const a = new Alerts(store, { url: to + path, token, seconds }, PAGE);
  open.push(a);
  const set = async (jobs, hermes) => {
    store.state.links.opencode = 'up';
    store.state.jobs = jobs;
    if (hermes) {
      store.state.links.hermes = 'up';
      store.state.hermes = { now: 'secret', tokens: 0, ask: null, finished: 0, ...hermes };
    }
    store.changed();
    await sleep(160);
  };
  return { store, set, alerts: a };
}

test('tells your phone once that a scheduled card did not start', async () => {
  const { set, alerts } = booth();
  await set([job('KITE', 'working')], { status: 'idle' });
  alerts.missed();
  alerts.missed();
  await set([job('KITE', 'working')], { status: 'working' });
  await until(() => got.length, 'the alert');
  assert.equal(got[0].body.message, 'The board has a scheduled card that did not start.');
  await sleep(300);
  assert.equal(got.length, 1);
});
test('tells your phone who needs you, and nothing about the work', async () => {
  const { set } = booth('/my-topic', 0, 'tk_1');
  await set([job('KITE', 'needs', ask('a')), job('MOTH', 'working')], { status: 'working' });
  await sleep(2300);
  assert.equal(got.length, 0, 'how it stood at the start is old news');
  await set([job('KITE', 'needs', ask('b')), job('MOTH', 'done')], { status: 'idle', finished: 1 });
  await until(() => got.length, 'the alert');
  const [{ path, token, body }] = got;
  assert.deepEqual([path, token], ['/', 'Bearer tk_1']);
  assert.deepEqual(body, {
    topic: 'my-topic',
    title: "Fixer's Booth",
    message: 'Hermes is done.\nKITE needs your approval.\nMOTH is done.',
    click: PAGE,
    tags: ['raising_hand'],
    priority: 4,
  });
  await sleep(2300);
  assert.equal(got.length, 1, 'once, and in one message');
});
test('Hermes is not done when it was stopped, and an alert that failed is not sent once it is old', async () => {
  const { set } = booth('/t');
  await set([job('KITE', 'working')], { status: 'working' });
  await set([job('KITE', 'working')], { status: 'idle' });
  await sleep(2400);
  assert.equal(got.length, 0, 'stopped is not done');
  answer = 500;
  let go;
  hold = new Promise((r) => (go = r));
  await set([job('KITE', 'needs', ask('a'))], { status: 'idle' });
  await until(() => got.length, 'the first try');
  await set([job('KITE', 'working')], { status: 'idle' }); // while the first try is still under way
  go();
  hold = null;
  await sleep(100);
  const real = Date.now;
  Date.now = () => real() + 61_000;
  try {
    answer = 200;
    await set([job('KITE', 'working'), job('MOTH', 'working')], { status: 'idle' });
    await sleep(500);
    assert.equal(got.length, 1, 'answered in the meantime');
  } finally {
    Date.now = real;
  }
});
test('a webhook gets something a program can read', async () => {
  const { set } = booth('/api/webhook/abc');
  await set([job('KITE', 'working')]);
  await set([job('KITE', 'needs', ask('q', 'question'))]);
  await until(() => got.length, 'the alert');
  assert.equal(got[0].path, '/api/webhook/abc');
  assert.deepEqual(got[0].body, {
    title: "Fixer's Booth",
    message: 'KITE has a question for you.',
    status: 'needs',
    url: PAGE,
    agents: [{ name: 'KITE', status: 'needs' }],
  });
  await booth('/' + 'gAAAAAB'.repeat(20)).alerts.test(); // as Home Assistant Link makes them
  assert.deepEqual([got[1].path.length, got[1].body.status, got[1].body.topic], [141, 'test', undefined]);
});
test('nothing is sent when it was answered in time, or seen on the page', async () => {
  const { store, set } = booth('/t', 3);
  await set([job('KITE', 'working'), job('MOTH', 'working')]);
  store.here = Date.now();
  await set([job('KITE', 'needs', ask('a')), job('MOTH', 'error')]);
  await sleep(1500);
  await set([job('KITE', 'working'), job('MOTH', 'error')]);
  await sleep(700);
  store.here = Date.now();
  await sleep(3500);
  assert.deepEqual(got, []);
  await set([job('KITE', 'done'), job('MOTH', 'error')]);
  await until(() => got.length, 'the alert after everyone has left');
  assert.equal(got[0].body.message, 'KITE is done.');
});
test('it waits until nobody has touched the page for a while', async () => {
  const { store, set } = booth('/t', 4);
  await set([job('KITE', 'working')]);
  store.here = Date.now();
  const from = Date.now();
  await set([job('KITE', 'needs', ask('a'))]);
  await until(() => got.length, 'the alert');
  assert.ok(Date.now() - from > 3800, 'not while you may still be there');
});
test('says what is wrong without giving the address away, and follows nobody elsewhere', async () => {
  const { store, alerts, set } = booth('/secret-topic', 0, 'tk_secret');
  for (const [status, why] of [
    [403, /refused the alert \(403\).*BOOTH_ALERT_TOKEN/],
    [404, /did not take the alert \(404\)/],
    [302, /did not take the alert/],
  ]) {
    answer = status;
    await assert.rejects(alerts.test(), why);
    assert.match(store.state.alerts.trouble, why);
    assert.ok(!store.state.alerts.trouble.includes('secret'));
  }
  assert.ok(
    got.every((g) => g.path === '/'),
    'the token goes nowhere else',
  );
  await set([job('KITE', 'working')]);
  await set([job('KITE', 'done')]);
  await sleep(2400);
  assert.match(store.state.alerts.trouble, /302/);
  answer = 200;
  await alerts.test();
  assert.equal(store.state.alerts.trouble, '');
  assert.equal(store.state.alerts.to, new URL(to).host);
  assert.ok(!JSON.stringify(store.state).includes('secret-topic'));
});
test('a whole evening of trouble does not fill your phone', async () => {
  const { store, set, alerts } = booth('/t');
  await set([job('KITE', 'working')]);
  const real = Date.now;
  let ahead = 0;
  Date.now = () => real() + ahead;
  try {
    for (let i = 0; i < 40; i++) {
      store.state.jobs = [job('KITE', 'needs', ask('n' + i))];
      store.changed();
      await sleep(130);
      ahead += 3000;
      store.state.links.hermes = i % 2 ? 'up' : 'down'; // any news makes it look again
      store.changed();
      await sleep(190);
    }
  } finally {
    Date.now = real;
    alerts.close();
  }
  assert.ok(got.length <= 30 && got.length > 5, String(got.length));
});

test('is off until an address is set, and can be tried from the page', async () => {
  const env = { OPENCODE_URL: 'http://127.0.0.1:9', OPENCODE_PASSWORD: 'x' };
  const off = await startBridge(env);
  try {
    await off.login();
    await off.watch();
    assert.equal(off.state.alerts, null);
    await assert.rejects(off.act({ type: 'alert-test' }), /409 No address for alerts/);
    assert.equal((await off.post('/api/here', {}, { cookie: '' })).status, 401);
    assert.equal((await off.post('/api/here', {})).status, 200);
  } finally {
    await off.stop();
  }
  const on = await startBridge({ ...env, BOOTH_ALERT_URL: to + '/topic/' });
  try {
    await on.login();
    await on.watch();
    assert.deepEqual(on.state.alerts, { to: new URL(to).host, trouble: '' });
    await on.act({ type: 'alert-test' });
    assert.deepEqual([got[0].body.topic, got[0].body.message], ['topic', 'Alerts from this address arrive.']);
  } finally {
    await on.stop();
  }
  await assert.rejects(startBridge({ ...env, BOOTH_ALERT_SECONDS: '60s' }), /BOOTH_ALERT_SECONDS must be a number/);
  for (const bad of ['secret-topic', 'ftp://x/secret', 'https://me:secret@ntfy.example/t', 'https://ntfy.example/'])
    await assert.rejects(startBridge({ ...env, BOOTH_ALERT_URL: bad }), (e) => {
      assert.match(e.message, /BOOTH_ALERT_URL/);
      return !e.message.includes('secret');
    });
});
