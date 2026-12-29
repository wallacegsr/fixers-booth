import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fakeHermes } from './fake-hermes.mjs';
import { sleep, startBridge, until } from './bridge.mjs';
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
    await booth.lane('wait through it', 'hermes', 'working');
    assert.ok(!JSON.stringify(booth.board).includes('ghp_abc'));
    await booth.stop();
    assert.equal(statSync(join(data, 'board.json')).mode & 0o777, 0o600);
    booth = await open(env());
    await booth.lane('wait through it', 'hermes', 'working');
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

test('in the demo, a request to Hermes leaves the waiting cards alone', async () => {
  const booth = await startBridge({ BOOTH_DEMO: 'true' });
  try {
    await booth.watch();
    await until(() => booth.board?.cards.length === 11, 'the cards');
    const waiting = () => booth.board.cards.filter((c) => c.lane === 'todo').length;
    assert.equal(waiting(), 3);
    await booth.act({ type: 'say', id: 'hermes', text: 'hello', when: 'next' });
    await booth.lane('hello', 'hermes', 'working');
    await sleep(300);
    assert.equal(waiting(), 3);
    assert.equal(booth.board.cards.length, 12);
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
