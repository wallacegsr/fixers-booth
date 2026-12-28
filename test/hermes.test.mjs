import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fakeHermes } from './fake-hermes.mjs';
import { startBridge, until } from './bridge.mjs';

let hermes; let booth; const me = (status) => until(() => booth.state.hermes.status === status && booth.state.hermes, 'Hermes to be ' + status); const say = (text, when = 'next') => booth.act({ type: 'say', id: 'hermes', text, when }); const last = async () => (await booth.lines('hermes')).at(-1).text;
before(async () => { hermes = await fakeHermes('stub-key'); booth = await startBridge({ HERMES_URL: hermes.url, HERMES_KEY: 'stub-key' }); await booth.login(); await booth.watch(); await until(() => booth.state.links.hermes === 'up', 'Hermes'); });
after(async () => { await booth?.stop(); hermes?.close(); });

test('a key Hermes does not accept is explained', async () => {
  assert.match(booth.output(), /Hermes is connected\./); const other = await startBridge({ HERMES_URL: hermes.url, HERMES_KEY: 'some-other-key' });
  try { const said = await until(() => /did not accept HERMES_KEY/.test(other.output()) && other.output(), 'the explanation'); assert.match(said, /\/opt\/data\/\.env/); assert.ok(!said.includes('some-other-key')); } finally { await other.stop(); }
});
test('picks up its earlier conversation', async () => { assert.deepEqual((await booth.lines('hermes')).map((l) => l.text), ['Earlier request', 'Earlier answer']); });
test('a request runs and finishes', async () => {
  await say('plan something'); await until(async () => (await last()) === 'All done.', 'the answer'); await until(() => booth.state.hermes.tokens === 15 && booth.state.hermes.status === 'idle', 'the token count');
  const sent = hermes.calls.find((c) => c.path === '/v1/runs').body; assert.deepEqual([sent.session_id, sent.input, sent.if_busy], ['booth-old', 'plan something', 'queue']);
});
test('approval uses the exact request Hermes is waiting on', async () => { await say('please approve'); const h = await me('needs'); assert.deepEqual(h.ask.detail, ['rm -rf build', 'Deletes a folder']); await booth.act({ type: 'approve', id: 'hermes', ask: h.ask.id }); await until(async () => (await last()) === 'Choice was once.', 'the answer'); await me('idle'); });
test('stop', async () => { await say('wait here'); await me('working'); await booth.act({ type: 'stop', id: 'hermes' }); await me('idle'); assert.equal(await last(), 'Stopped'); });
test('a failure is shown until it is seen', async () => { await say('break'); const h = await me('error'); assert.equal(h.now, 'The model is not set up'); await booth.act({ type: 'seen', id: 'hermes' }); await me('idle'); });
test('without OpenCode, starting a job there is refused', async () => { await assert.rejects(booth.act({ type: 'start', repo: 'x', text: 'y' }), /not set up/); });
