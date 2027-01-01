import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, mock, test } from 'node:test';
import { Board } from '../server/board.ts';
import { Store } from '../server/store.ts';
import { fakeHermes } from './fake-hermes.mjs';
import { PIC, sleep, startBridge, until } from './bridge.mjs';
import { openCodeRig } from './rig.mjs';

const folder = () => mkdtempSync(join(tmpdir(), 'booth-data-'));
const add = (booth, text, to = 'todo', repo = '') => booth.act({ type: 'card-add', text, repo, to });
const move = (booth, card, to, more = {}) => booth.act({ type: 'card-move', card: card.id, to, ...more });
const open = async (env) => {
  const booth = await startBridge(env);
  await booth.login();
  await booth.watch();
  return booth;
};

describe('the board with Hermes', () => {
  let hermes;
  let booth;
  const data = folder();
  const env = () => ({ HERMES_URL: hermes.url, HERMES_KEY: 'stub-key', BOOTH_DATA: data });
  const asked = (text) => hermes.calls.filter((c) => c.path === '/v1/runs' && c.body.input === text).length;
  before(async () => {
    hermes = await fakeHermes('stub-key');
    booth = await open(env());
    await until(() => booth.state.links.hermes === 'up', 'Hermes');
  });
  after(async () => {
    await booth?.stop();
    hermes?.close();
    rmSync(data, { recursive: true, force: true });
  });

  test('a waiting card sends nothing until it is given to an agent, then once', async () => {
    await add(booth, 'plan the week\nwith details');
    const c = await booth.lane('plan the week', 'todo', '');
    await sleep(200);
    assert.equal(asked('plan the week\nwith details'), 0);
    assert.equal(await booth.text(c.id), 'plan the week\nwith details');
    await move(booth, c, 'hermes');
    await booth.lane('plan the week', 'done', 'done');
    assert.equal(asked('plan the week\nwith details'), 1);
  });
  test('an earlier prompt can be used again', async () => {
    const before = booth.card('plan the week');
    await move(booth, before, 'hermes');
    await until(() => asked('plan the week\nwith details') === 2, 'the second time');
    await until(() => booth.card('plan the week').ref !== before.ref, 'the news about it'); // until then, it still says that the first time is done
    await booth.lane('plan the week', 'done', 'done');
    assert.equal(booth.board.cards.filter((c) => c.title === 'plan the week').length, 1);
  });
  test('a request typed in the chat gets a card, extra instructions do not', async () => {
    await booth.act({ type: 'say', id: 'hermes', text: 'wait for me', when: 'now' });
    const c = await booth.lane('wait for me', 'hermes', 'working');
    await booth.act({ type: 'say', id: 'hermes', text: 'also this', when: 'now' });
    await sleep(200);
    assert.equal(booth.card('also this'), undefined);
    await assert.rejects(move(booth, c, 'todo'), /still running/);
    await assert.rejects(booth.act({ type: 'card-remove', card: c.id }), /Stop it first/);
    await assert.rejects(booth.act({ type: 'card-edit', card: c.id, text: 'x', repo: '' }), /already being worked on/);
    await move(booth, c, 'todo', { stop: true });
    await booth.lane('wait for me', 'todo', '');
    await until(() => booth.state.hermes.status === 'idle', 'Hermes to be idle');
  });
  test('cards keep their order, can be changed and deleted', async () => {
    await add(booth, 'one');
    await add(booth, 'two');
    const names = () => booth.board.cards.filter((c) => c.lane === 'todo').map((c) => c.title);
    await until(
      () => names().join() === 'two,one,wait for me',
      () => 'the order, now ' + names(),
    );
    await move(booth, booth.card('two'), 'todo', { before: booth.card('wait for me').id });
    await until(
      () => names().join() === 'one,two,wait for me',
      () => 'the new order, now ' + names(),
    );
    await move(booth, booth.card('one'), 'done');
    await booth.lane('one', 'done', 'done');
    await booth.act({ type: 'card-edit', card: booth.card('two').id, text: 'two again', repo: '' });
    await booth.lane('two again', 'todo');
    await booth.act({ type: 'card-remove', card: booth.card('two again').id });
    await booth.act({ type: 'cards-clear' });
    await until(() => booth.board.cards.map((c) => c.title).join() === 'wait for me', 'an empty Done list');
  });
  test('the board and a request in progress survive a restart', async () => {
    await add(booth, 'kept with a key ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    await add(booth, 'wait through it', 'hermes');
    const on = await booth.lane('wait through it', 'hermes', 'working');
    await add(booth, 'stay queued behind it', 'hermes');
    await booth.lane('stay queued behind it', 'hermes', 'queued');
    assert.ok(!JSON.stringify(booth.board).includes('ghp_abc'));
    await booth.stop();
    assert.equal(statSync(join(data, 'board.json')).mode & 0o777, 0o600);
    hermes.mood.late = on.ref; // the other one would be heard of first
    booth = await open(env());
    await sleep(600);
    await booth.lane('wait through it', 'hermes', 'working');
    await booth.lane('stay queued behind it', 'hermes', 'queued');
    const [next, ...more] = await until(
      () => booth.state.hermes.waiting.length && booth.state.hermes.waiting,
      'the one that waits',
    );
    assert.deepEqual([next.text, more], ['stay queued behind it', []], 'and not the one Hermes is on');
    await booth.act({ type: 'unsay', id: 'hermes', message: next.id });
    await booth.lane('stay queued behind it', 'hermes', 'stopped');
    assert.ok(booth.board.saved);
    assert.equal(asked('wait through it'), 1, 'a restart must not send it again');
    assert.match(
      await booth.text(booth.board.cards.find((c) => c.title.startsWith('kept')).id),
      /ghp_abc/,
      'the prompt itself is unchanged',
    );
    await until(() => booth.state.hermes.status === 'working', 'Hermes to be followed again');
    await booth.act({ type: 'stop', id: 'hermes' });
    await booth.lane('wait through it', 'hermes', 'stopped');
  });
  test('a job that Hermes proposed goes on the board once, also after a restart', async () => {
    const put = (text, mark) =>
      booth.act({ type: 'card-add', text, repo: 'new-site', to: 'todo', place: 'room', mark });
    const all = () => booth.board.cards.filter((c) => c.mark).map((c) => [c.title, c.repo, c.place, c.mark]);
    const one = ['Proposed one', 'new-site', 'room', 'm1'];
    await Promise.all([put('Proposed one\n\nDo it.', 'm1'), put('Proposed one\n\nDo it.', 'm1')]);
    await booth.lane('Proposed one', 'todo', '');
    await booth.stop();
    booth = await open(env());
    assert.deepEqual(all(), [one]);
    await put('Proposed one\n\nDo it.', 'm1');
    await put('Proposed two', 'm2');
    await booth.lane('Proposed two', 'todo', '');
    assert.deepEqual(all(), [['Proposed two', 'new-site', 'room', 'm2'], one]);
    for (const c of booth.board.cards.filter((x) => x.mark)) await booth.act({ type: 'card-remove', card: c.id });
    await until(() => !all().length, 'the cards to go');
    await put('Proposed one', 'm1');
    await booth.act({ type: 'card-remove', card: (await booth.lane('Proposed one', 'todo', '')).id });
    for (const mark of ['A', 'a b', 'x'.repeat(17), 5])
      assert.equal(
        (await booth.post('/api/act', { type: 'card-add', text: 'x', repo: '', to: 'todo', mark })).status,
        400,
      );
    await until(() => booth.state.links.hermes === 'up', 'Hermes');
  });
  test('a card starts at its time, once, and not before', async () => {
    const at = Date.now() + 1500;
    const timing = { to: 'hermes', at, every: '', zone: 'Europe/Amsterdam' };
    await booth.act({ type: 'card-add', text: 'start later', repo: '', to: 'todo', timing });
    const c = await booth.lane('start later', 'todo', '');
    assert.deepEqual(c.timing, { to: 'hermes', at, every: '' });
    await sleep(700);
    assert.equal(asked('start later'), 0);
    const done = await booth.lane('start later', 'done', 'done');
    assert.ok(Date.now() >= at);
    assert.equal(done.timing, null);
    await sleep(300);
    assert.equal(asked('start later'), 1);
  });
  test('a card that repeats stays, and each time gets a card of its own', async () => {
    const at = Date.now() + 700;
    const timing = { to: 'hermes', at, every: 'day', zone: 'UTC' };
    await booth.act({ type: 'card-add', text: 'every day', repo: '', to: 'todo', timing });
    const all = (lane) => booth.board.cards.filter((x) => x.title === 'every day' && x.lane === lane);
    await until(() => all('done').length === 1, 'the first time');
    assert.equal(asked('every day'), 1);
    const [c] = all('todo');
    // It goes by the minute on the clock, so the next one is a day later without the seconds.
    assert.equal(c.timing.at, Math.floor(at / 60_000) * 60_000 + 86_400_000);
    await move(booth, c, 'hermes');
    // Twice in a row does not make two: the one from before is still on its way.
    const twice = await booth.post('/api/act', { type: 'card-move', card: c.id, to: 'hermes' });
    if (twice.status !== 200) assert.match((await twice.json()).error, /still running/);
    await until(() => all('done').length === asked('every day') && asked('every day') >= 2, 'one more, by hand');
    assert.equal(all('todo')[0].timing.at, c.timing.at, 'which leaves the schedule alone');
    await booth.act({ type: 'card-edit', card: c.id, text: 'every day', repo: '', timing: null });
    await until(() => all('todo')[0].timing === null, 'the end of the schedule');
    await booth.act({
      type: 'card-edit',
      card: all('done')[0].id,
      text: 'every day',
      repo: '',
      timing: { ...timing, at: at + 60_000 },
    });
    await until(() => all('todo').length === 2, 'a finished card that is used again');
  });
  test('a time that passed while this was off counts for an hour, and a restart never starts a card twice', async () => {
    await booth.act({ type: 'cards-clear' });
    await add(booth, 'wait and see', 'hermes');
    const running = await booth.lane('wait and see', 'hermes', 'working');
    await booth.stop();
    const file = join(data, 'board.json');
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    const card = (n, title, timing) => ({
      ...{
        id: 'c_' + String(n).padStart(16, '0'),
        text: title,
        title,
        repo: '',
        place: '',
        lane: 'todo',
        by: '',
        ref: '',
      },
      ...{
        status: '',
        made: 1,
        moved: 1,
        note: '',
        timing: { to: 'hermes', zone: 'UTC', time: 0, last: '', ...timing },
      },
    });
    const HOUR = 3_600_000;
    const now = Date.now();
    saved.cards = [
      ...saved.cards.filter((c) => c.id === running.id),
      card(1, 'a bit late', { at: now - 600_000, every: '' }),
      card(2, 'much too late', { at: now - 3 * HOUR, every: '' }),
      card(3, 'late every day', { at: now - 30 * HOUR, every: 'day' }),
      card(4, 'still busy', { at: now - 60_000, every: 'week', last: running.id }),
      card(5, 'broken', { at: 'soon', every: 'day', zone: 'Nowhere/Else' }),
    ];
    writeFileSync(file, JSON.stringify(saved));
    booth = await open(env());
    await booth.lane('a bit late', 'done', 'done');
    await booth.stop();
    booth = await open(env());
    await booth.lane('a bit late', 'done', 'done');
    assert.equal(asked('a bit late'), 1);
    const [late, daily, busy] = ['much too late', 'late every day', 'still busy'].map((t) => booth.card(t));
    assert.match(late.note, /missed, because Fixer's Booth was not running/);
    assert.equal(late.timing, null);
    assert.match(daily.note, /missed/);
    assert.ok(daily.timing.at > now && daily.timing.at <= now + 24 * HOUR);
    assert.match(busy.note, /skipped, because the last one was still running/);
    assert.ok(busy.timing.at > now + 5 * 24 * HOUR);
    assert.equal(booth.card('broken').timing, null);
    for (const t of ['much too late', 'late every day', 'still busy']) assert.equal(asked(t), 0, t);
    await until(() => booth.state.hermes.status === 'working', 'Hermes to be followed again');
    await booth.act({ type: 'stop', id: 'hermes' });
    await until(() => booth.state.hermes.status === 'idle', 'Hermes to stop');
  });
  test('a schedule that cannot work is refused right away', async () => {
    const plan = (timing, more = {}) =>
      booth.post('/api/act', {
        ...{ type: 'card-add', text: 'plan', repo: '', to: 'todo', ...more },
        timing: { to: 'hermes', at: Date.now() + 60_000, every: 'day', zone: 'UTC', ...timing },
      });
    const said = async (r) => [r.status, (await r.json()).error];
    assert.deepEqual(await said(await plan({ at: Date.now() - 1000 })), [400, 'That time has already passed.']);
    assert.equal((await plan({ at: Date.now() + 400 * 86_400_000 })).status, 400);
    for (const bad of [{ every: 'minute' }, { zone: 'Nowhere/Else' }, { zone: 5 }, { at: 'soon' }, { to: 'done' }])
      assert.equal((await plan(bad)).status, 400, JSON.stringify(bad));
    assert.match((await said(await plan({ to: 'opencode' })))[1], /OpenCode is not set up/);
    assert.match((await said(await plan({}, { files: [PIC] })))[1], /cannot wait/);
    assert.match(
      (
        await said(await booth.post('/api/act', { type: 'card-add', text: 'x', repo: '', to: 'todo', files: [PIC] }))
      )[1],
      /cannot wait/,
    );
    assert.equal(booth.card('plan'), undefined);
  });
  test('an unreadable board is set aside, and a folder that cannot be written is reported', async () => {
    await booth.stop();
    writeFileSync(join(data, 'board.json'), '{ broken');
    booth = await open(env());
    assert.deepEqual(booth.board.cards, []);
    assert.ok(readdirSync(data).some((f) => f.startsWith('board.unreadable')));
    assert.match(booth.output(), /set aside/);
    assert.ok(JSON.parse(readFileSync(join(data, 'board.json'), 'utf8')).cards);
    const other = await open({ ...env(), BOOTH_DATA: '/nowhere/at/all' });
    try {
      assert.equal(other.board.saved, false);
      await add(other, 'still works');
      await other.lane('still works', 'todo');
    } finally {
      await other.stop();
    }
  });
  test('only known cards and lists are accepted', async () => {
    for (const bad of [
      { type: 'card-move', card: '../x', to: 'todo' },
      { type: 'card-move', card: 'c_0000000000000000', to: 'elsewhere' },
      { type: 'card-add', text: ' ', to: 'todo' },
    ])
      assert.equal((await booth.post('/api/act', bad)).status, 400);
    await assert.rejects(move(booth, { id: 'c_0000000000000000' }, 'todo'), /no longer there/);
    assert.equal((await booth.get('/api/card?id=c_0000000000000000', { cookie: '' })).status, 401);
    await assert.rejects(add(booth, 'x', 'opencode'), /not set up/);
    assert.equal(booth.board.cards.length, 0);
  });
});

describe('the board on its own', () => {
  const MINUTE = 60_000;
  const START = Date.parse('2026-06-01T08:00:00Z');
  let store;
  let board;
  let sent;
  let missed;
  const cards = () => JSON.parse(store.cards).cards;
  const agent = {
    act: async (a) => {
      sent.push(a.text);
      store.state.jobs.unshift(job('ses_' + sent.length, 'working'));
      return 'ses_' + sent.length;
    },
  };
  const job = (id, status, end = '') => ({
    id,
    status,
    end,
    title: id,
    repo: 'demo',
    place: 'room',
    updated: Date.now(),
    started: Date.now(),
  });
  /** Lets the clock run, and what waits for it. */
  const pass = async (ms) => {
    for (let left = ms; left > 0; left -= 5000) {
      mock.timers.tick(Math.min(left, 5000));
      for (let i = 0; i < 8; i++) await null;
    }
  };
  const start = (folder = '') => {
    sent = [];
    missed = 0;
    store = new Store('Booth', false);
    store.state.links.opencode = 'up';
    store.state.repos = ['demo'];
    board = new Board(store, { opencode: agent, hermes: null }, folder);
    board.onMissed = () => missed++;
  };
  const daily = (every = 'day') =>
    board.act({
      ...{ type: 'card-add', text: 'look', repo: 'demo', to: 'todo', place: '' },
      timing: { to: 'opencode', at: Date.now() + 10 * MINUTE, every, zone: 'UTC' },
    });
  const news = async () => {
    store.changed();
    await pass(1000);
  };
  before(() => mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: START }));
  after(() => mock.timers.reset());

  test('work that was cut off does not hold up a schedule', async () => {
    start();
    await daily();
    await pass(11 * MINUTE);
    assert.equal(sent.length, 1);
    // OpenCode restarts in the middle of it: the job is there, no longer runs, and never ended.
    store.state.jobs = [job('ses_1', 'idle')];
    await news();
    assert.equal(cards().find((c) => c.ref === 'ses_1').status, 'stopped');
    await pass(24 * 60 * MINUTE);
    assert.equal(sent.length, 2);
    board.close();
  });
  test('a day is skipped while the last one still goes on, and a card cannot be started next to it', async () => {
    start();
    await daily();
    await pass(11 * MINUTE);
    const c = cards().find((x) => x.timing);
    await assert.rejects(board.act({ type: 'card-move', card: c.id, to: 'opencode', before: '' }), /still running/);
    await pass(24 * 60 * MINUTE);
    assert.equal(sent.length, 1);
    assert.match(cards().find((x) => x.timing).note, /skipped/);
    store.state.jobs = [job('ses_1', 'done', 'succeeded')];
    await news();
    await pass(24 * 60 * MINUTE);
    assert.equal(sent.length, 2);
    board.close();
  });
  test('an agent that is away for a while is waited for, up to an hour', async () => {
    start();
    await daily('');
    store.state.links.opencode = 'down';
    await pass(40 * MINUTE);
    assert.equal(sent.length, 0);
    store.state.links.opencode = 'up';
    await pass(MINUTE);
    assert.equal(sent.length, 1);
    assert.equal(missed, 0);
    board.close();
    start();
    store.state.links.opencode = 'down';
    await board.act({
      ...{ type: 'card-add', text: 'late', repo: 'demo', to: 'todo', place: '' },
      timing: { to: 'opencode', at: Date.now() + MINUTE, every: '', zone: 'UTC' },
    });
    await pass(63 * MINUTE);
    store.state.links.opencode = 'up';
    await pass(MINUTE);
    assert.equal(sent.length, 0);
    assert.equal(missed, 1);
    assert.match(cards()[0].note, /missed. OpenCode is not connected/);
    board.close();
  });
  test('nothing starts by itself when that cannot be written down', async () => {
    const dir = folder();
    start(dir);
    await board.act({
      ...{ type: 'card-add', text: 'full disk', repo: 'demo', to: 'todo', place: '' },
      timing: { to: 'opencode', at: Date.now() + MINUTE, every: '', zone: 'UTC' },
    });
    await pass(5000);
    mkdirSync(join(dir, 'board.json.new')); // now it cannot be written any more
    await pass(2 * MINUTE);
    assert.equal(sent.length, 0);
    assert.equal(missed, 1);
    assert.match(cards()[0].note, /could not be saved/);
    board.close();
    rmSync(dir, { recursive: true });
  });
  test('work that failed makes room in the end', async () => {
    start();
    for (let i = 0; i < 90; i++) {
      await board.act({ type: 'card-add', text: 'try ' + i, repo: 'demo', to: 'opencode', place: '' });
      store.state.jobs = [job('ses_' + sent.length, 'error', 'failed')];
      await news();
    }
    assert.equal(cards().length, 80);
    assert.equal(cards()[0].title, 'try 89');
    board.close();
  });
});

test('in the demo, a request to Hermes leaves the waiting cards alone', async () => {
  const booth = await startBridge({ BOOTH_DEMO: 'true' });
  try {
    await booth.watch();
    await until(() => booth.board?.cards.length === 12, 'the cards');
    const waiting = () => booth.board.cards.filter((c) => c.lane === 'todo').length;
    assert.equal(waiting(), 4);
    await booth.act({ type: 'say', id: 'hermes', text: 'hello', when: 'next' });
    await booth.lane('hello', 'hermes', 'working');
    await sleep(300);
    assert.equal(waiting(), 4);
    assert.equal(booth.board.cards.length, 13);
  } finally {
    await booth.stop();
  }
});

const missing = spawnSync('opencode', ['--version']).status !== 0 && 'OpenCode is not installed here';
describe('the board with a real OpenCode', { skip: missing }, () => {
  let rig;
  let hermes;
  let booth;
  const data = folder();
  const calls = (rest) => rig.model.calls.filter((c) => c.rest === rest).length;
  before(async () => {
    rig = await openCodeRig();
    hermes = await fakeHermes('stub-key');
    booth = await open({
      OPENCODE_URL: rig.url,
      OPENCODE_PASSWORD: rig.password,
      BOOTH_WORKSPACE: rig.work,
      HERMES_URL: hermes.url,
      HERMES_KEY: 'stub-key',
      BOOTH_DATA: data,
    });
    await until(() => booth.state.links.opencode === 'up' && booth.state.links.hermes === 'up', 'both');
  });
  after(async () => {
    await booth?.stop();
    hermes?.close();
    await rig?.stop();
    rmSync(data, { recursive: true, force: true });
  });

  test('a card runs in its project, and a job started any other way gets one card', async () => {
    await add(booth, 'say from a card');
    await assert.rejects(move(booth, await booth.lane('say from a card', 'todo'), 'opencode'), /Pick a project/);
    await booth.lane('say from a card', 'todo', '');
    await move(booth, booth.card('say from a card'), 'opencode', { repo: 'demo-api' });
    const c = await booth.lane('say from a card', 'done', 'done');
    assert.equal(booth.job('say from a card').repo, 'demo-api');
    assert.equal(c.ref, booth.job('say from a card').id);
    assert.equal(calls('from a card'), 1);
    await booth.act({ type: 'start', repo: 'demo-shop', text: 'say from the form' });
    await booth.lane('say from the form', 'done', 'done');
    const { data: s } = await rig.api('POST', '/api/session', {
      location: { directory: rig.work + '/demo-shop' },
      title: 'From the terminal',
    });
    await rig.api('POST', `/api/session/${s.id}/prompt`, { text: 'say typed there' });
    const t = await booth.lane('From the terminal', 'done', 'done');
    assert.equal(await booth.text(t.id), 'say typed there');
    assert.equal(booth.board.cards.length, 3);
  });
  test('a running job is handed over: stopped first, then started once elsewhere', async () => {
    await add(booth, 'loop 40', 'opencode', 'demo-shop');
    const c = await booth.lane('loop 40', 'opencode', 'working');
    await assert.rejects(move(booth, c, 'hermes'), /still running/);
    await move(booth, c, 'hermes', { stop: true });
    await booth.lane('loop 40', 'done', 'done');
    assert.equal(booth.job('loop 40').status, 'idle');
    const n = calls('40');
    await sleep(900);
    assert.equal(calls('40'), n, 'it must not go on in OpenCode');
    assert.deepEqual(
      hermes.calls.filter((x) => x.path === '/v1/runs').map((x) => x.body.input),
      ['loop 40\n\nProject: demo-shop'],
    );
    assert.equal(booth.board.cards.filter((x) => x.title === 'loop 40').length, 1);
  });
  test('a failed card stays with its agent, runs again on request and can be put aside', async () => {
    await add(booth, 'fail', 'opencode', 'demo-shop');
    let c = await booth.lane('fail', 'opencode', 'error');
    await move(booth, c, 'opencode', { again: true });
    await until(() => booth.state.jobs.filter((j) => j.title === 'fail').length === 2, 'a second try');
    c = await booth.lane('fail', 'opencode', 'error');
    await move(booth, c, 'done');
    await booth.lane('fail', 'done', 'error');
    await until(() => booth.state.jobs.find((j) => j.id === c.ref).status === 'idle', 'the alarm to go off');
    await booth.act({ type: 'card-remove', card: c.id });
    await until(() => !booth.card('fail'), 'the card to go');
    await sleep(400);
    assert.equal(booth.card('fail'), undefined, 'a deleted card stays away');
    assert.equal(booth.board.cards.length, 4);
  });
});
