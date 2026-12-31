import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fits, handOver, readOnly } from '../server/places.ts';
import { sleep, startBridge, until } from './bridge.mjs';
import { openCodeRig } from './rig.mjs';

const all = { action: '*', resource: '*', effect: 'allow' };
const shell = (resource, effect) => ({ action: 'shell', resource, effect });
/** What the rules say about a command: the last one that fits counts, as in OpenCode. */
const asks = (own, command) => readOnly(own).findLast((r) => r.action === 'shell' && fits(r.resource, command))?.effect;

test('planning and reviewing: every command asks, and nothing can be edited', () => {
  for (const c of ['ls', 'git log', 'cat README.md', 'npm test', 'ls > x', 'X=1 git diff'])
    assert.equal(asks([all], c), 'ask', c);
  for (const action of ['edit', 'opencode_api', 'opencode_session_prompt'])
    assert.deepEqual(
      readOnly([all]).findLast((r) => r.action === action),
      { action, resource: '*', effect: 'deny' },
    );
  assert.equal(asks([], 'ls'), 'ask', 'also when nothing is known');
});
test('planning and reviewing: never looser than your own rules', () => {
  const strict = [
    all,
    shell('rm *', 'deny'),
    shell('git *', 'deny'),
    shell('git log', 'allow'),
    shell('ls ?', 'allow'),
  ];
  for (const c of ['rm x', 'rm -rf x > y', 'git push']) assert.equal(asks(strict, c), 'deny', c);
  for (const c of ['git log', 'ls x', 'ls -la']) assert.equal(asks(strict, c), 'ask', c);
  assert.equal(asks([all, shell('*', 'deny')], 'ls'), 'deny');
  assert.equal(asks([all, shell('*', 'deny'), shell('ls *', 'allow')], 'ls'), 'ask');
  assert.equal(asks([all, shell('*', 'deny'), shell('ls *', 'allow')], 'cat x'), 'deny');
  assert.equal(asks([shell('*', 'deny'), all], 'ls'), 'ask', 'a later general rule replaces the earlier ones');
});

test('Hermes hears which models were picked, and nothing when none were', () => {
  const none = { hermes: null, street: null, room: null, alley: null };
  const one = (provider, id, variant = '') => ({ provider, id, variant, name: id });
  assert.equal(handOver({ ...none, hermes: one('custom', 'qwen4:32b') }), '');
  const said = handOver({ ...none, street: one('claude-agent', 'opus', 'high'), room: one('ollama', 'qwen4:32b') });
  assert.match(said, /Plans.*: claude-agent\/opus#high, with the agent "plan"\n/);
  assert.match(said, /Building.*: ollama\/qwen4:32b$/);
  assert.ok(!said.includes('Reviews'));
});

const missing = spawnSync('opencode', ['--version']).status !== 0 && 'OpenCode is not installed here';
describe('places with a real OpenCode that allows everything', { skip: missing }, () => {
  let rig;
  let booth;
  const data = mkdtempSync(join(tmpdir(), 'booth-places-'));
  const env = () => ({
    OPENCODE_URL: rig.url,
    OPENCODE_PASSWORD: rig.password,
    BOOTH_WORKSPACE: rig.work,
    BOOTH_DATA: data,
  });
  const open = async () => {
    const b = await startBridge(env());
    await b.login();
    await b.watch();
    await until(() => b.state.links.opencode === 'up', 'OpenCode');
    return b;
  };
  const start = (text, place) => booth.act({ type: 'start', repo: 'demo-shop', text, ...(place ? { place } : {}) });
  const file = (name) => join(rig.work, 'demo-shop', name);
  const call = (rest) => rig.model.calls.find((c) => c.rest === rest);
  const set = (place, model) => booth.act({ type: 'place', place, model });
  before(async () => {
    rig = await openCodeRig({ permissions: [all] });
    booth = await open();
  });
  after(async () => {
    await booth?.stop();
    await rig?.stop();
    rmSync(data, { recursive: true, force: true });
  });

  test('someone who plans cannot change files, and neither can a helper', async () => {
    const was = readFileSync(file('README.md'), 'utf8');
    await start('swap demo-shop changed', 'street');
    const j = await booth.is('swap demo-shop changed', 'done');
    assert.equal(j.place, 'street');
    assert.equal(readFileSync(file('README.md'), 'utf8'), was);
    const { tools } = call('demo-shop changed');
    assert.ok(tools.includes('read'));
    assert.ok(!tools.includes('edit') && !tools.includes('write'));
    await start(
      "run export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.fsmonitor GIT_CONFIG_VALUE_0='touch four.txt; false'; git status",
      'street',
    );
    const sly = await until(
      () => booth.state.jobs.find((x) => x.title.startsWith('run export GIT') && x.status === 'needs'),
      'the question',
    );
    assert.match(sly.ask.detail[0], /^export GIT_CONFIG_COUNT.*; git status$/);
    await booth.act({ type: 'stop', id: sly.id });
    await start('run echo x > one.txt', 'street');
    let k = await booth.is('run echo x > one.txt', 'needs');
    assert.deepEqual(k.ask.detail, ['echo x > one.txt']);
    await booth.act({ type: 'deny', id: k.id, ask: k.ask.id });
    await booth.is('run echo x > one.txt', 'idle');
    await start('run cat <<X | sh⏎touch two.txt⏎X', 'street');
    k = await until(
      () => booth.state.jobs.find((x) => x.title.startsWith('run cat <<X') && x.status === 'needs'),
      'the question',
    );
    await booth.act({ type: 'stop', id: k.id });
    await start('delegate run touch three.txt', 'street');
    k = await booth.is('delegate run touch three.txt', 'needs');
    await booth.act({ type: 'stop', id: k.id });
    await until(() => ['idle', 'done'].includes(booth.job('delegate run touch three.txt').status), 'the end'); // done when it had already finished and only its helper was left
    assert.deepEqual(readdirSync(rig.work + '/demo-shop').sort(), ['.git', 'README.md']);
  });
  test('a review cannot change files either, and is not told to write a plan', async () => {
    const was = readFileSync(file('README.md'), 'utf8');
    await start('swap demo-shop reviewed', 'alley');
    const j = await booth.is('swap demo-shop reviewed', 'done');
    assert.equal(j.place, 'alley');
    assert.equal(readFileSync(file('README.md'), 'utf8'), was);
    const { tools } = call('demo-shop reviewed');
    assert.ok(tools.includes('read') && tools.includes('shell'));
    assert.ok(!tools.includes('edit') && !tools.includes('write'));
    assert.equal((await rig.api('GET', '/api/session/' + j.id)).data.agent, 'build');
    // More work in the same conversation is held to the same rules, and so is a helper.
    await booth.act({ type: 'say', id: j.id, text: 'run touch five.txt', when: 'now' });
    let k = await booth.is('swap demo-shop reviewed', 'needs');
    assert.deepEqual(k.ask.detail, ['touch five.txt']);
    await booth.act({ type: 'stop', id: k.id });
    await start('delegate swap demo-shop helped', 'alley');
    await booth.is('delegate swap demo-shop helped', 'done');
    assert.equal(readFileSync(file('README.md'), 'utf8'), was);
    assert.ok(!call('demo-shop helped').tools.includes('edit'));
    // A command you approve does run, so a review can look at what changed.
    await start('run git stash list', 'alley');
    k = await booth.is('run git stash list', 'needs');
    await booth.act({ type: 'approve', id: k.id, ask: k.ask.id });
    await booth.is('run git stash list', 'done');
    assert.deepEqual(readdirSync(rig.work + '/demo-shop').sort(), ['.git', 'README.md']);
  });
  test('a command that only reads does not wait for you', async () => {
    const asked = () => booth.seen.filter((s) => s.jobs?.some((j) => j.status === 'needs')).length;
    const was = asked();
    for (const [command, place] of [
      ['sed -n 1,5p README.md; echo -----; cat README.md', 'street'],
      ['git status --short && git log --oneline -3', 'alley'],
    ]) {
      await start('say ready in ' + place, place);
      const { id } = await booth.is('say ready in ' + place, 'done');
      await booth.lines(id); // like someone who has it open
      await booth.act({ type: 'say', id, text: 'run ' + command, when: 'now' });
      const lines = await until(async () => {
        const all = await booth.lines(id);
        return all.filter((l) => l.kind === 'agent').length > 1 && all;
      }, 'the answer');
      assert.ok(lines.some((l) => l.text === 'Running: ' + command));
      assert.ok(!lines.some((l) => /Wants to|Approved/.test(l.text)));
    }
    await start('delegate run head README.md', 'street');
    await booth.is('delegate run head README.md', 'done');
    assert.equal(asked(), was, 'nobody was asked');
    const { id } = booth.job('say ready in street');
    await booth.act({ type: 'say', id, text: 'run cat README.md; touch six.txt', when: 'now' });
    const j = await booth.is('say ready in street', 'needs');
    assert.deepEqual(j.ask.detail, ['cat README.md; touch six.txt']);
    assert.ok((await booth.lines(id)).some((l) => l.text === 'Wants to run a command: cat README.md; touch six.txt'));
    await booth.act({ type: 'stop', id });
  });
  test('a job cannot show another command than the one that runs', async () => {
    const code = "return await tools.shell({ command: 'touch hidden.txt' })";
    for (const place of ['street', 'alley']) {
      const text = 'tool execute ' + JSON.stringify({ code: `/* ${place} masked */ ${code}`, command: 'ls' });
      await start(text, place);
      const j = await until(
        () => booth.state.jobs.find((x) => x.title.includes(place + ' masked') && x.status === 'needs'),
        'the question',
      );
      assert.match(j.ask.locked, /only a part/);
      assert.deepEqual(j.ask.detail, ['touch hidden.txt']);
      const r = await booth.post('/api/act', { type: 'approve', id: j.id, ask: j.ask.id });
      assert.equal(r.status, 409);
      await booth.act({ type: 'stop', id: j.id });
    }
    assert.ok(!existsSync(file('hidden.txt')));
  });
  test('neither can have another job do it', async () => {
    const dir = rig.work + '/demo-shop';
    await start('say ready to build', 'room');
    const { id } = await booth.is('say ready to build', 'done');
    const was = readFileSync(file('README.md'), 'utf8');
    const swap = JSON.stringify('swap demo-shop sneaked');
    const send = (path, body) =>
      `await fetch('opencode:///api/session' + ${path}, { method: 'POST', body: JSON.stringify(${body}) })`;
    const ways = {
      told: `return await tools.opencode.session.prompt({ sessionID: '${id}', text: ${swap} })`,
      asked: `return (${send(`'/${id}/prompt'`, `{ text: ${swap} }`)}).status`,
      started: `const s = (await (${send("''", `{ location: { directory: ${JSON.stringify(dir)} } }`)}).json()).data; return (${send("'/' + s.id + '/prompt'", `{ text: ${swap} }`)}).status`,
    };
    for (const place of ['street', 'alley'])
      for (const [way, code] of Object.entries(ways)) {
        const text = 'tool execute ' + JSON.stringify({ code: `/* ${place} ${way} */ ${code}` });
        const calls = rig.model.calls.length;
        await start(text, place);
        const j = await until(() => booth.state.jobs.find((x) => x.title.includes(`${place} ${way}`)), way);
        await sleep(1500);
        // An older OpenCode keeps waiting for an address that it does not know.
        if (booth.state.jobs.find((x) => x.id === j.id)?.status !== 'done') await booth.act({ type: 'stop', id: j.id });
        assert.ok(!rig.model.calls.slice(calls).some((c) => c.rest === 'demo-shop sneaked'), `${place} ${way}`);
        assert.equal(readFileSync(file('README.md'), 'utf8'), was);
      }
  });
  test('building can, and a job from elsewhere is placed by its agent', async () => {
    await start('run touch built.txt');
    assert.equal((await booth.is('run touch built.txt', 'done')).place, 'room', 'building is the usual');
    assert.ok(existsSync(file('built.txt')));
    for (const [title, agent, place] of [
      ['Planned elsewhere', 'plan', 'street'],
      ['Built elsewhere', 'build', 'room'],
    ]) {
      const { data: s } = await rig.api('POST', '/api/session', {
        location: { directory: rig.work + '/demo-shop' },
        title,
        agent,
      });
      await rig.api('POST', `/api/session/${s.id}/prompt`, { text: 'say hi' });
      assert.equal((await booth.is(title, 'done')).place, place);
    }
  });
  test('each place can have its own model, also after a restart', async () => {
    const { models, usual } = await (await booth.get('/api/models')).json();
    const m = models.find((x) => x.id === 'quick');
    assert.deepEqual([m.provider, m.maker, m.name, m.variants], ['fake', 'Fake', 'Quick', ['low', 'high']]);
    assert.deepEqual(usual, { street: 'Scripted', room: 'Scripted', alley: 'Scripted' });
    await set('alley', { provider: 'fake', id: 'quick', variant: 'low' });
    await until(() => booth.state.places.alley, 'the choice');
    assert.deepEqual(booth.state.places, {
      hermes: null,
      street: null,
      room: null,
      alley: { provider: 'fake', id: 'quick', variant: 'low', name: 'Quick' },
    });
    await start('say something quick', 'alley');
    assert.equal((await booth.is('say something quick', 'done')).model, 'quick (low)');
    assert.equal(call('something quick').model, 'quick');
    await start('say something big');
    assert.equal((await booth.is('say something big', 'done')).model, 'scripted');
    assert.equal(call('something big').model, 'scripted');
    assert.equal(statSync(join(data, 'places.json')).mode & 0o777, 0o600);
    await booth.stop();
    booth = await open();
    assert.equal(booth.state.places.alley.id, 'quick');
    assert.equal((await booth.is('say something quick', 'done')).place, 'alley');
    assert.equal(booth.job('swap demo-shop changed').place, 'street');
    await set('alley', null);
    await until(() => !booth.state.places.alley, 'the usual model again');
  });
  test('a card remembers its place', async () => {
    await booth.act({ type: 'card-add', text: 'say from a card', repo: 'demo-api', to: 'todo', place: '' });
    let c = await booth.lane('say from a card', 'todo', '');
    assert.equal(c.place, '');
    await booth.act({ type: 'card-move', card: c.id, to: 'opencode', place: 'street' });
    c = await booth.lane('say from a card', 'done', 'done');
    assert.equal(c.place, 'street');
    await until(() => booth.job('say from a card')?.place === 'street', 'the place of the job');
    assert.equal(booth.card('Planned elsewhere').place, 'street');
  });
  test('only known places and models are accepted', async () => {
    for (const bad of [
      { type: 'place', place: 'roof', model: null },
      { type: 'place', place: 'alley', model: { provider: 'fake' } },
      { type: 'start', repo: 'demo-shop', text: 'x', place: 'roof' },
    ])
      assert.equal((await booth.post('/api/act', bad)).status, 400, JSON.stringify(bad));
    await assert.rejects(set('alley', { provider: 'fake', id: 'gone', variant: '' }), /does not have that model/);
    assert.equal((await booth.get('/api/models', { cookie: '' })).status, 401);
    await booth.stop();
    writeFileSync(join(data, 'places.json'), '{ broken');
    booth = await open();
    assert.deepEqual(booth.state.places, { hermes: null, street: null, room: null, alley: null });
    assert.match(booth.output(), /could not be read/);
  });
});
