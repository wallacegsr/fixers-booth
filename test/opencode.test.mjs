import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { connect, createServer } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { openCodeRig } from './rig.mjs';
import { sleep, startBridge, until } from './bridge.mjs';

const missing = spawnSync('opencode', ['--version']).status !== 0 && 'OpenCode is not installed here';
describe('with a real OpenCode and a scripted model', { skip: missing }, () => {
let rig; let booth; const env = () => ({ OPENCODE_URL: rig.url, OPENCODE_PASSWORD: rig.password, BOOTH_WORKSPACE: rig.work });
before(async () => { rig = await openCodeRig(); booth = await startBridge(env()); await booth.login(); await booth.watch(); await until(() => booth.state.links.opencode === 'up', 'OpenCode'); });
after(async () => { await booth?.stop(); await rig?.stop(); });
const start = (text, repo = 'demo-shop') => booth.act({ type: 'start', repo, text }); const calls = (rest) => rig.model.calls.filter((c) => c.rest === rest).length;

test('lists the projects and sees the hold plugin', () => { assert.deepEqual(booth.state.repos, ['demo-api', 'demo-shop']); assert.equal(booth.state.canPause, true); assert.match(booth.output(), /OpenCode is connected\./); });

test('a job runs, finishes and costs exactly one model call', async () => {
  await start('say hello there'); const j = await booth.is('say hello there', 'done'); assert.equal(j.repo, 'demo-shop'); assert.equal(j.branch, 'main'); assert.ok(j.tokens > 0);
  assert.deepEqual((await booth.lines(j.id)).map((l) => [l.kind, l.text]), [['you', 'say hello there'], ['agent', 'hello there']]);
  await sleep(500); assert.equal(rig.model.calls.length, 1, 'watching a job must not call the model, and a titled job must not ask for a title');
  await booth.act({ type: 'seen', id: j.id }); await booth.is('say hello there', 'idle');
});

test('pause stops all model calls, resume finishes the job', async () => {
  await start('loop 5'); const j = await until(() => booth.job('loop 5')?.now.startsWith('Running') && booth.job('loop 5'), 'the first step'); await booth.act({ type: 'pause', id: j.id }); await booth.is('loop 5', 'paused');
  await until(() => booth.job('loop 5').now === 'On hold before its next step', 'the hold'); const n = rig.model.calls.length; await sleep(1500); assert.equal(rig.model.calls.length, n);
  await booth.act({ type: 'resume', id: j.id }); await booth.is('loop 5', 'done'); assert.equal(calls('5'), 6);
});

test('a paused job survives a restart of the bridge', async () => {
  await start('loop 4'); const j = await until(() => booth.job('loop 4')?.now.startsWith('Running') && booth.job('loop 4'), 'the first step'); await booth.act({ type: 'pause', id: j.id }); await until(() => booth.job('loop 4').now === 'On hold before its next step', 'the hold');
  const code = j.code; await booth.stop(); booth = await startBridge(env()); await booth.login(); await booth.watch(); const again = await booth.is('loop 4', 'paused'); assert.equal(again.code, code, 'keeps its name');
  assert.equal((await booth.lines(j.id))[0].text, 'loop 4', 'history is read back'); await booth.act({ type: 'stop', id: j.id }); await booth.is('loop 4', 'idle'); const n = rig.model.calls.length; await sleep(700); assert.equal(rig.model.calls.length, n, 'stopping a held job must not let it run on');
});

test('approve and deny', async () => {
  await start('run npm --version'); let j = await booth.is('run npm --version', 'needs'); assert.equal(j.ask.title, 'Wants to run a command'); assert.match(j.ask.detail.join(), /npm --version/);
  await booth.act({ type: 'approve', id: j.id, ask: j.ask.id }); await booth.is('run npm --version', 'done'); await assert.rejects(booth.act({ type: 'approve', id: j.id, ask: j.ask.id }), /already been answered/);
  await start('run npm root'); j = await booth.is('run npm root', 'needs'); await booth.act({ type: 'deny', id: j.id, ask: j.ask.id }); await booth.is('run npm root', 'idle'); assert.equal(calls('npm root'), 1);
  await start('run npm prefix'); j = await booth.is('run npm prefix', 'needs'); await booth.act({ type: 'deny', id: j.id, ask: j.ask.id, why: 'Use pnpm here' }); await booth.is('run npm prefix', 'done'); assert.equal(calls('npm prefix'), 2, 'a reason lets it carry on');
});

test('answers a question', async () => {
  await start('ask Which way?'); const j = await booth.is('ask Which way?', 'needs'); assert.equal(j.ask.kind, 'question'); assert.equal(j.ask.title, 'Which way?'); const f = j.ask.fields[0]; assert.deepEqual(f.options.map((o) => o.label), ['Left', 'Right']);
  await booth.act({ type: 'reply', id: j.id, ask: j.ask.id, answer: { [f.key]: f.type === 'many' ? [f.options[1].value] : f.options[1].value } }); await booth.is('ask Which way?', 'done');
});

test('extra instructions go in now or afterwards', async () => {
  await start('loop 3'); const j = await until(() => booth.job('loop 3')?.now.startsWith('Running') && booth.job('loop 3'), 'the first step'); await booth.act({ type: 'say', id: j.id, text: 'say after that', when: 'next' }); await until(() => booth.job('loop 3').queued === 1, 'the waiting message');
  await booth.is('loop 3', 'done'); const lines = await until(async () => { const l = await booth.lines(j.id); return l.some((x) => x.text === 'after that') && l; }, 'the second answer'); assert.ok(lines.findIndex((l) => l.text === 'Finished.') < lines.findIndex((l) => l.text === 'say after that')); assert.equal(booth.job('loop 3').queued, 0);
});

test('a helper counts towards its job and is paused with it', async () => {
  await start('delegate loop 6'); const j = await until(() => booth.job('delegate loop 6')?.helpers === 1 && booth.job('delegate loop 6'), 'the helper'); assert.equal(booth.state.jobs.filter((x) => /Helper job/.test(x.title)).length, 0);
  await booth.act({ type: 'pause', id: j.id }); await sleep(1200); const n = rig.model.calls.length; await sleep(1200); assert.equal(rig.model.calls.length, n); await booth.act({ type: 'stop', id: j.id }); await booth.is('delegate loop 6', 'idle'); await sleep(500); assert.equal(rig.model.calls.length, n);
});

test('errors show up and credentials do not', async () => {
  await start('fail'); await booth.is('fail', 'error'); await start('say the key is ghp_abcdefghijklmnopqrstuvwxyz0123456789 ok'); const j = await until(() => booth.state.jobs.find((x) => x.title.startsWith('say the key')), 'the job'); await until(async () => (await booth.lines(j.id)).length === 2, 'the answer');
  assert.ok(!JSON.stringify([booth.seen, await booth.lines(j.id)]).includes('ghp_abc')); assert.ok(!booth.output().includes('hello there'), 'what agents write is not logged');
});

test('jobs started elsewhere appear, and only listed projects can be used', async () => {
  const { data } = await rig.api('POST', '/api/session', { location: { directory: rig.work + '/demo-api' }, title: 'From the terminal' }); await rig.api('POST', `/api/session/${data.id}/prompt`, { text: 'say hi' }); const j = await booth.is('From the terminal', 'done'); assert.equal(j.repo, 'demo-api');
  for (const repo of ['..', '../demo-api', '/etc', 'nope']) await assert.rejects(start('say no', repo), /Pick a project/);
});

test('catches up after a dropped connection, even a silent one', async () => {
  const pairs = new Set(); let mode = 'open'; const port = Number(new URL(rig.url).port);
  const proxy = createServer((a) => { if (mode === 'cut') return a.destroy(); const b = connect(port, '127.0.0.1'); const pair = [a, b]; pairs.add(pair); for (const [x, y] of [[a, b], [b, a]]) { x.on('data', (d) => { if (mode !== 'silent') y.write(d); }); x.on('error', () => {}); x.on('close', () => { y.destroy(); pairs.delete(pair); }); } });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r)); const other = await startBridge({ ...env(), OPENCODE_URL: `http://127.0.0.1:${proxy.address().port}`, BOOTH_CHECK_SECONDS: '1' }); const quietly = async (title) => { const { data } = await rig.api('POST', '/api/session', { location: { directory: rig.work + '/demo-api' }, title }); await rig.api('POST', `/api/session/${data.id}/prompt`, { text: 'say missed' }); };
  try {
    await other.login(); await other.watch(); await until(() => other.state.links.opencode === 'up', 'the first connection');
    mode = 'cut'; for (const p of pairs) p[0].destroy(); await until(() => other.state.links.opencode === 'down', 'the drop'); await assert.rejects(other.act({ type: 'start', repo: 'demo-api', text: 'say x' }), /not connected/); await quietly('While cut'); mode = 'open'; await other.is('While cut', 'done');
    await until(() => other.state.links.opencode === 'up', 'the second connection'); mode = 'silent'; await quietly('While silent'); await until(() => other.state.links.opencode === 'down', 'noticing the silence', 40_000); mode = 'open'; for (const p of pairs) p[0].destroy(); await other.is('While silent', 'done');
  } finally { await other.stop(); proxy.close(); for (const p of pairs) p[0].destroy(); }
});
});
