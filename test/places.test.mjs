import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fits, thinking } from '../server/places.ts';
import { startBridge, until } from './bridge.mjs';
import { openCodeRig } from './rig.mjs';

const all = { action: '*', resource: '*', effect: 'allow' }; const shell = (resource, effect) => ({ action: 'shell', resource, effect });
/** What the rules say about a command: the last one that fits counts, as in OpenCode. */
const asks = (own, command) => thinking(own).findLast((r) => r.action === 'shell' && fits(r.resource, command))?.effect;

test('thinking: looking is free, anything else asks', () => {
  for (const c of ['ls', 'git log --oneline -5', 'git log --oneline -20', 'git diff', 'git status --short', 'grep -rn "a b" src', 'cat README.md']) assert.equal(asks([all], c), 'allow', c);
  for (const c of ['npm test', 'rm -r x', 'git push', 'git checkout x', 'ls > x', 'cat <<X', 'cat $(touch x)', 'cat `touch x`', 'git diff --output=x', 'find . -delete', 'find . -exec rm {} +', 'rg --pre sh x', 'X=1 git diff', 'find README.md -e\\xec touch x \\;', 'find x "-ex""ec" touch x \\;', 'git diff --no-index --o\\utput=x /dev/null README.md', 'git log --oneline --out"put"=x', 'echo $OPENCODE_PASSWORD', 'cat /proc/self/environ', 'jq -n env', 'ls <(touch x)']) assert.equal(asks([all], c), 'ask', c);
  assert.deepEqual(thinking([all]).at(-1), { action: 'edit', resource: '*', effect: 'deny' });
});
test('thinking: never looser than your own rules', () => {
  const strict = [all, shell('rm *', 'deny'), shell('git *', 'allow'), shell('cat docs*', 'allow')]; for (const c of ['rm x', 'rm -rf x > y', 'rm $HOME/x', 'rm `ls`']) assert.equal(asks(strict, c), 'deny', c); assert.equal(asks(strict, 'git status > x'), 'ask'); assert.equal(asks(strict, 'cat docs/a > x'), 'ask');
  assert.equal(asks([], 'ls'), 'ask', 'nothing known, so everything asks'); assert.equal(asks([{ ...all, effect: 'ask' }], 'ls'), 'ask'); assert.equal(asks([all, shell('*', 'deny')], 'ls'), 'deny'); assert.equal(asks([all, shell('cat *', 'deny')], 'cat x'), 'deny'); assert.equal(asks([all, shell('git *', 'ask')], 'git log'), 'ask');
  const picky = [{ ...all, effect: 'ask' }, shell('git *', 'allow'), shell('ls', 'allow'), shell('npm *', 'allow')]; assert.equal(asks(picky, 'git log -1'), 'allow'); assert.equal(asks(picky, 'git push'), 'ask'); assert.equal(asks(picky, 'ls'), 'allow'); assert.equal(asks(picky, 'ls -la'), 'ask', 'only the bare command was allowed'); assert.equal(asks(picky, 'npm test'), 'ask'); assert.equal(asks(picky, 'cat x'), 'ask');
  assert.equal(asks([shell('*', 'deny'), all], 'ls'), 'allow', 'a later general rule replaces the earlier ones');
});

const missing = spawnSync('opencode', ['--version']).status !== 0 && 'OpenCode is not installed here';
describe('places with a real OpenCode that allows everything', { skip: missing }, () => {
  let rig; let booth; const data = mkdtempSync(join(tmpdir(), 'booth-places-')); const env = () => ({ OPENCODE_URL: rig.url, OPENCODE_PASSWORD: rig.password, BOOTH_WORKSPACE: rig.work, BOOTH_DATA: data }); const open = async () => { const b = await startBridge(env()); await b.login(); await b.watch(); await until(() => b.state.links.opencode === 'up', 'OpenCode'); return b; };
  const start = (text, place) => booth.act({ type: 'start', repo: 'demo-shop', text, ...(place ? { place } : {}) }); const file = (name) => join(rig.work, 'demo-shop', name); const call = (rest) => rig.model.calls.find((c) => c.rest === rest); const set = (place, model) => booth.act({ type: 'place', place, model });
  before(async () => { rig = await openCodeRig({ permissions: [all] }); booth = await open(); }); after(async () => { await booth?.stop(); await rig?.stop(); rmSync(data, { recursive: true, force: true }); });

  test('someone who thinks cannot change files, and neither can a helper', async () => {
    const was = readFileSync(file('README.md'), 'utf8'); await start('swap demo-shop changed', 'street'); const j = await booth.is('swap demo-shop changed', 'done'); assert.equal(j.place, 'street'); assert.equal(readFileSync(file('README.md'), 'utf8'), was); const { tools } = call('demo-shop changed'); assert.ok(tools.includes('read')); assert.ok(!tools.includes('edit') && !tools.includes('write'));
    await start('run git log --oneline -1', 'street'); await booth.is('run git log --oneline -1', 'done'); await start('run echo x > one.txt', 'street'); let k = await booth.is('run echo x > one.txt', 'needs'); assert.deepEqual(k.ask.detail, ['echo x > one.txt']); await booth.act({ type: 'deny', id: k.id, ask: k.ask.id }); await booth.is('run echo x > one.txt', 'idle');
    await start('run cat <<X | sh⏎touch two.txt⏎X', 'street'); k = await until(() => booth.state.jobs.find((x) => x.title.startsWith('run cat <<X') && x.status === 'needs'), 'the question'); await booth.act({ type: 'stop', id: k.id }); await start('delegate run touch three.txt', 'street'); k = await booth.is('delegate run touch three.txt', 'needs'); await booth.act({ type: 'stop', id: k.id }); await until(() => ['idle', 'done'].includes(booth.job('delegate run touch three.txt').status), 'the end'); // done when it had already finished and only its helper was left
    assert.deepEqual(readdirSync(rig.work + '/demo-shop').sort(), ['.git', 'README.md']);
  });
  test('the other places can, and a job from elsewhere is placed by its agent', async () => {
    await start('run touch built.txt'); assert.equal((await booth.is('run touch built.txt', 'done')).place, 'room', 'building is the usual'); assert.ok(existsSync(file('built.txt'))); await start('run touch quick.txt', 'alley'); assert.equal((await booth.is('run touch quick.txt', 'done')).place, 'alley'); assert.ok(existsSync(file('quick.txt')));
    for (const [title, agent, place] of [['Planned elsewhere', 'plan', 'street'], ['Built elsewhere', 'build', 'room']]) { const { data: s } = await rig.api('POST', '/api/session', { location: { directory: rig.work + '/demo-shop' }, title, agent }); await rig.api('POST', `/api/session/${s.id}/prompt`, { text: 'say hi' }); assert.equal((await booth.is(title, 'done')).place, place); }
  });
  test('each place can have its own model, also after a restart', async () => {
    const { models, usual } = await (await booth.get('/api/models')).json(); const m = models.find((x) => x.id === 'quick'); assert.deepEqual([m.provider, m.maker, m.name, m.variants], ['fake', 'Fake', 'Quick', ['low', 'high']]); assert.deepEqual(usual, { street: 'Scripted', room: 'Scripted', alley: 'Scripted' });
    await set('alley', { provider: 'fake', id: 'quick', variant: 'low' }); await until(() => booth.state.places.alley, 'the choice'); assert.deepEqual(booth.state.places, { street: null, room: null, alley: { provider: 'fake', id: 'quick', variant: 'low', name: 'Quick' } }); await start('say something quick', 'alley'); assert.equal((await booth.is('say something quick', 'done')).model, 'quick (low)'); assert.equal(call('something quick').model, 'quick');
    await start('say something big'); assert.equal((await booth.is('say something big', 'done')).model, 'scripted'); assert.equal(call('something big').model, 'scripted'); assert.equal(statSync(join(data, 'places.json')).mode & 0o777, 0o600);
    await booth.stop(); booth = await open(); assert.equal(booth.state.places.alley.id, 'quick'); assert.equal((await booth.is('say something quick', 'done')).place, 'alley'); assert.equal(booth.job('swap demo-shop changed').place, 'street'); await set('alley', null); await until(() => !booth.state.places.alley, 'the usual model again');
  });
  test('a card remembers its place', async () => {
    await booth.act({ type: 'card-add', text: 'say from a card', repo: 'demo-api', to: 'todo', place: '' }); let c = await booth.lane('say from a card', 'todo', ''); assert.equal(c.place, ''); await booth.act({ type: 'card-move', card: c.id, to: 'opencode', place: 'street' }); c = await booth.lane('say from a card', 'done', 'done'); assert.equal(c.place, 'street'); assert.equal(booth.job('say from a card').place, 'street'); assert.equal(booth.card('Planned elsewhere').place, 'street');
  });
  test('only known places and models are accepted', async () => {
    for (const bad of [{ type: 'place', place: 'roof', model: null }, { type: 'place', place: 'alley', model: { provider: 'fake' } }, { type: 'start', repo: 'demo-shop', text: 'x', place: 'roof' }]) assert.equal((await booth.post('/api/act', bad)).status, 400, JSON.stringify(bad)); await assert.rejects(set('alley', { provider: 'fake', id: 'gone', variant: '' }), /does not have that model/); assert.equal((await booth.get('/api/models', { cookie: '' })).status, 401);
    await booth.stop(); writeFileSync(join(data, 'places.json'), '{ broken'); booth = await open(); assert.deepEqual(booth.state.places, { street: null, room: null, alley: null }); assert.match(booth.output(), /could not be read/);
  });
});
