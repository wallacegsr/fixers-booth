// What you can add while you write: files of the project after "@" and commands of OpenCode after "/".
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fitting, typing } from '../web/src/suggest.js';
import { asFile, sleep, startBridge, until } from './bridge.mjs';
import { openCodeRig } from './rig.mjs';

test('sees what is being typed in front of the cursor', () => {
  assert.deepEqual(typing('/'), { kind: 'command', word: '', from: 0 });
  assert.deepEqual(typing('/rev'), { kind: 'command', word: 'rev', from: 0 });
  assert.deepEqual(typing('@'), { kind: 'file', word: '', from: 0 });
  assert.deepEqual(typing('Fix (@src/ca'), { kind: 'file', word: 'src/ca', from: 5 });
  assert.deepEqual(typing('/review @src'), { kind: 'file', word: 'src', from: 8 });
  for (const t of ['', 'a /rev', '/review ', 'me@example.com', 'x @a b', '\n/rev']) assert.ok(!typing(t), t);
});
test('commands that start that way come first', () => {
  const all = ['add-review', 'init', 'review', 'Revert'].map((name) => ({ name }));
  assert.deepEqual(
    fitting(all, 'rev').map((c) => c.name),
    ['review', 'Revert', 'add-review'],
  );
  assert.equal(fitting(all, '').length, 4);
  assert.equal(fitting(all, 'dev/ttyUSB0').length, 0);
});

const missing = spawnSync('opencode', ['--version']).status !== 0 && 'OpenCode is not installed here';
describe('files and commands of a real OpenCode', { skip: missing }, () => {
  let rig;
  let booth;
  let shop;
  let data;
  const open = async () => {
    booth = await startBridge({
      OPENCODE_URL: rig.url,
      OPENCODE_PASSWORD: rig.password,
      BOOTH_WORKSPACE: rig.work,
      BOOTH_DATA: data,
    });
    await booth.login();
    await booth.watch();
    await until(() => booth.state?.links.opencode === 'up' && booth.state.repos.length, 'OpenCode');
  };
  const get = async (path, q) => {
    const r = await booth.get(`/api/${path}?${new URLSearchParams(q)}`);
    return { status: r.status, ...(await r.json()) };
  };
  const files = async (q, at = { repo: 'demo-shop' }) => (await get('files', { ...at, q })).files;
  const start = (text, more) =>
    booth.act({ type: 'start', repo: 'demo-shop', place: 'street', text, typed: true, ...more });
  const said = async (id) => (await booth.lines(id)).filter((l) => l.kind === 'you').map((l) => l.text);
  before(async () => {
    rig = await openCodeRig();
    data = mkdtempSync(join(tmpdir(), 'booth-data-'));
    shop = join(rig.work, 'demo-shop');
    const command = (head, body) => `---\n${head}\n---\n${body}`;
    for (const [name, text] of Object.entries({
      '.gitignore': 'dist\n',
      'dist/cart.js': '',
      'src/cart/total.ts': '',
      'src/two words.ts': '',
      '.opencode/commands/fix.md': command('description: Fix one file', 'say fixing $ARGUMENTS'),
      '.opencode/commands/deep/er.md': 'say deep',
      '.opencode/commands/paint.md': command('agent: build', 'swap demo changed'),
      '.opencode/commands/helper.md': command('agent: general\nsubtask: true', 'swap demo changed'),
      '.opencode/commands/lost.md': command('agent: nobody', 'say lost'),
    })) {
      mkdirSync(dirname(join(shop, name)), { recursive: true });
      writeFileSync(join(shop, name), text);
    }
    await open();
  });
  after(async () => {
    await booth?.stop();
    await rig?.stop();
    rmSync(data, { recursive: true, force: true });
  });

  test('finds files the way you type them, and lists folders', async () => {
    assert.deepEqual((await files('cart')).sort(), ['src/cart/', 'src/cart/total.ts']);
    assert.deepEqual(await files('CART/to'), ['src/cart/total.ts']);
    assert.deepEqual(await files('crttot'), ['src/cart/total.ts'], 'with letters left out');
    assert.deepEqual(await files('Injectable'), [], 'an ordinary word with an @ finds nothing');
    const top = await files('');
    assert.ok(top.indexOf('src/') < top.indexOf('README.md'), 'folders first');
    assert.ok(top.indexOf('README.md') < top.indexOf('.gitignore') && !top.includes('.git/'), String(top));
    assert.deepEqual(await files('src/'), ['src/cart/', 'src/two words.ts']);
    assert.deepEqual(await files('./src/cart/'), ['src/cart/total.ts']);
    for (const q of ['../', '../demo-api/', 'src/../../', '/etc/', 'nowhere/']) assert.deepEqual(await files(q), [], q);
  });
  test('only looks in your projects, for whoever is signed in', async () => {
    for (const at of [{ repo: 'nope' }, { repo: '..' }, { repo: '' }, {}, { id: 'ses_nope' }, { id: '../x' }])
      for (const path of ['files', 'commands'])
        assert.ok([400, 409].includes((await get(path, { ...at, q: '' })).status), JSON.stringify(at));
    assert.equal((await fetch(booth.origin + '/api/files?repo=demo-shop&q=')).status, 401);
  });
  test('a command runs with what was typed behind it', async () => {
    const { commands } = await get('commands', { repo: 'demo-shop' });
    assert.deepEqual(
      commands.find((c) => c.name === 'fix'),
      { name: 'fix', about: 'Fix one file' },
    );
    assert.ok(commands.some((c) => c.name === 'review') && commands.some((c) => c.name === 'deep/er'));
    await start('/fix src/cart/total.ts', { files: [asFile('notes.md', 'Careful')] });
    const j = await booth.is('/fix src/cart/total.ts', 'done');
    assert.equal(rig.model.calls.at(-1).rest, 'fixing src/cart/total.ts');
    assert.match(JSON.stringify(rig.model.calls.at(-1).messages), /Careful/);
    assert.deepEqual(await said(j.id), ['/fix src/cart/total.ts\n[+ notes.md]'], 'as it was typed');
    assert.deepEqual(await files('total', { id: j.id }), ['src/cart/total.ts'], 'for a job that is there');
    await booth.act({ type: 'say', id: j.id, text: '/deep/er', when: 'now', typed: true });
    await until(async () => (await said(j.id)).includes('/deep/er'), 'the second one');
  });
  test('a command that waits shows as it was typed, and comes back that way', async () => {
    await start('loop 9', { place: 'room' });
    const j = await booth.is('loop 9', 'working');
    await booth.act({ type: 'say', id: j.id, text: '/fix later', when: 'next', typed: true });
    await booth.act({ type: 'say', id: j.id, text: 'say after that', when: 'next', typed: true });
    const two = await until(() => {
      const w = booth.state.jobs.find((x) => x.id === j.id).waiting;
      return w.length === 2 && w;
    }, 'both');
    assert.deepEqual(
      two.map((w) => w.text),
      ['/fix later', 'say after that'],
    );
    assert.equal((await booth.act({ type: 'unsay', id: j.id, message: two[0].id })).text, '/fix later');
    await booth.act({ type: 'stop', id: j.id });
  });
  test('planning stays planning, whatever a command says', async () => {
    await start('/paint');
    await booth.is('/paint', 'done');
    await start('/helper');
    const j = await booth.is('/helper', 'done');
    assert.equal(readFileSync(join(shop, 'README.md'), 'utf8'), '# demo-shop\n');
    await sleep(1200);
    assert.deepEqual(await said(j.id), ['/helper'], 'also without a message of its own');
  });
  test('nothing in the text runs by itself', async () => {
    for (const text of ['/fix it !`touch ran`', '/fix !"`touch ran`"', '/fix a\n!`touch ran`'])
      await assert.rejects(start(text), /without asking you/);
    assert.ok(!booth.state.jobs.some((j) => /touch/.test(j.title)), 'and no job is left behind');
    await start('say this is fine! `touch ran`');
    await booth.is('say this is fine! `touch ran`', 'done');
    assert.ok(!existsSync(join(shop, 'ran')));
  });
  test('only what a person wrote can be a command', async () => {
    const add = { type: 'card-add', repo: 'demo-shop', to: 'todo', place: 'room' };
    await booth.act({ ...add, text: '/fix say from an agent', mark: 'abc' });
    const c = await booth.lane('/fix say from an agent', 'todo');
    const move = { type: 'card-move', card: c.id, to: 'opencode' };
    await booth.act(move);
    const j = await booth.is('/fix say from an agent', 'done');
    assert.deepEqual(await said(j.id), ['/fix say from an agent']);
    const change = { type: 'card-edit', card: c.id, repo: 'demo-shop', place: 'room', typed: true };
    await booth.act({ ...change, text: '/fix  say from an agent\n' });
    const n = rig.model.calls.length;
    await booth.act({ ...move, again: true });
    await until(() => rig.model.calls.length > n, 'it once more');
    await sleep(500);
    assert.ok(!rig.model.calls.some((x) => x.rest.startsWith('fixing say')), 'other spaces do not make it yours');
    // Once you change it, it is yours.
    await booth.act({ ...change, text: '/fix mine' });
    await booth.act({ ...move, again: true });
    await booth.is('/fix mine', 'done');
    assert.equal(rig.model.calls.at(-1).rest, 'fixing mine');
  });
  test('a command that waits on the board is still one after a restart', async () => {
    await booth.act({
      ...{ type: 'card-add', repo: 'demo-shop', to: 'todo', place: 'street' },
      ...{ text: '/fix tomorrow', typed: true },
    });
    const c = await booth.lane('/fix tomorrow', 'todo');
    await sleep(500);
    await booth.stop();
    await open();
    await booth.act({ type: 'card-move', card: c.id, to: 'opencode' });
    await booth.is('/fix tomorrow', 'done');
    assert.equal(rig.model.calls.at(-1).rest, 'fixing tomorrow');
  });
  test('says what is wrong, and leaves paths alone', async () => {
    await assert.rejects(start('/fixx'), /no command \/fixx in this project/);
    await assert.rejects(start('/lost'), /\/lost did not work: \S/);
    await start('/dev/ttyUSB0 is gone\nsay which one');
    const j = await booth.is('/dev/ttyUSB0 is gone', 'done');
    assert.deepEqual(await said(j.id), ['/dev/ttyUSB0 is gone\nsay which one']);
  });
  test('stop also ends a goal', async () => {
    await start('/goal loop 9', { place: 'room' });
    await booth.is('/goal loop 9', 'working');
    await sleep(800);
    const j = booth.job('/goal loop 9');
    await booth.act({ type: 'stop', id: j.id });
    await until(() => booth.state.jobs.find((x) => x.id === j.id).status !== 'working', 'it to stop');
    const n = rig.model.calls.length;
    await sleep(2500);
    assert.equal(rig.model.calls.length, n);
  });
});
