// Jobs that can't go on as they are: a model that can't see its pictures, and a conversation with Claude that OpenCode lost.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { PIC, startBridge, until } from './bridge.mjs';
import { openCodeRig } from './rig.mjs';

const missing = spawnSync('opencode', ['--version']).status !== 0 && 'OpenCode is not installed here';
describe('jobs that got stuck, with a real OpenCode', { skip: missing }, () => {
  let rig;
  let booth;
  const data = mkdtempSync(join(tmpdir(), 'booth-snags-'));
  const open = async () => {
    const b = await startBridge({
      OPENCODE_URL: rig.url,
      OPENCODE_PASSWORD: rig.password,
      BOOTH_WORKSPACE: rig.work,
      BOOTH_DATA: data,
    });
    await b.login();
    await b.watch();
    await until(() => b.state.links.opencode === 'up', 'OpenCode');
    return b;
  };
  before(async () => {
    rig = await openCodeRig();
    rig.model.blind.add('quick');
    booth = await open();
    for (const place of ['alley', 'street'])
      await booth.act({ type: 'place', place, model: { provider: 'fake', id: 'quick', variant: '' } });
  });
  after(async () => {
    await booth?.stop();
    await rig?.stop();
    rmSync(data, { recursive: true, force: true });
  });
  const start = (text, place, more = {}) => booth.act({ type: 'start', repo: 'demo-shop', text, place, ...more });
  const call = (rest) => rig.model.calls.findLast((c) => c.rest === rest && c.tools.length);
  const shown = (c) => JSON.stringify(c.messages).split('"image_url":').length - 1;
  const settings = () => JSON.parse(readFileSync(rig.settings, 'utf8')).providers.fake.models;

  test('a review that got pictures its model cannot see goes on without them, and the next one leaves them out', async () => {
    await start('say built', 'room', { files: [PIC] });
    const { id, snag } = await booth.is('say built', 'done');
    assert.equal(snag, '');
    assert.equal(shown(call('built')), 1);

    await start('say reviewed', 'alley', { from: id, along: true });
    const stuck = await booth.is('say reviewed', 'error');
    assert.match(stuck.now, /cannot read images/);
    assert.equal(stuck.snag, 'pictures');
    assert.equal(settings().quick.capabilities, undefined);
    const errors = (await booth.lines(stuck.id)).filter((l) => l.kind === 'error');
    assert.equal(errors.length, 1, JSON.stringify(errors));

    await booth.act({ type: 'no-pictures', id: stuck.id });
    await booth.is('say reviewed', 'done');
    assert.equal(booth.job('say reviewed').snag, '');
    assert.equal(shown(call('reviewed')), 0);
    assert.match(JSON.stringify(call('reviewed').messages), /earlier-conversation/);
    assert.deepEqual(settings().quick.capabilities, { input: ['text'] });
    assert.equal(settings().quick.variants.length, 2, 'the rest of it stays');
    assert.equal(settings().scripted.capabilities, undefined);

    await start('say second', 'alley', { from: id, along: true });
    const second = await booth.is('say second', 'done');
    const [you] = (await booth.lines(second.id)).filter((l) => l.kind === 'you');
    assert.match(you.text, /1 picture left out, because this model can't see pictures/);
    assert.match(JSON.stringify(call('second').messages), /left out because you can't see pictures/);
    await start('say third', 'room', { from: id, along: true });
    await booth.is('say third', 'done');
    assert.equal(shown(call('third')), 1, 'a model that can see them still gets them');
  });

  test('a job that already works does not change the settings, and neither does a project that decides for itself', async () => {
    writeFileSync(rig.settings, readFileSync(rig.settings, 'utf8').replace(/"capabilities":\s*\{[^}]*\},?/, ''));
    writeFileSync(
      join(rig.work, 'demo-api', 'opencode.json'),
      JSON.stringify({ providers: { fake: { models: { quick: { capabilities: { input: ['text', 'image'] } } } } } }),
    );
    const was = readFileSync(rig.settings, 'utf8');
    assert.equal(JSON.parse(was).providers.fake.models.quick.capabilities, undefined);
    await booth.act({ type: 'start', repo: 'demo-api', text: 'say own rules', place: 'alley', files: [PIC] });
    const { id } = await booth.is('say own rules', 'error');
    await assert.rejects(booth.act({ type: 'no-pictures', id }), /409 OpenCode did not take that up/);
    assert.equal(readFileSync(rig.settings, 'utf8'), was);
    assert.equal(booth.job('say own rules').snag, 'pictures');
    await start('slow 20', 'room');
    const busy = await booth.is('slow 20', 'working');
    await assert.rejects(booth.act({ type: 'no-pictures', id: busy.id }), /409 It is working again already/);
    await booth.act({ type: 'stop', id: busy.id });
    await assert.rejects(booth.act({ type: 'no-pictures', id: 'hermes' }), /400/);
  });

  test('a conversation that OpenCode lost goes on in a new job, and other errors stay what they are', async () => {
    const lost = 'fail with Claude Code returned an error result: No message found with message.uuid of: 737f59a2-0d21';
    await start(lost, 'room', { files: [PIC] });
    const title = lost.slice(0, 69);
    const find = () => booth.state.jobs.find((j) => j.title.startsWith(title));
    await until(() => find()?.status === 'error', 'the error');
    assert.equal(find().snag, 'place');
    await start('fail with image exceeds 5 MB maximum', 'room', { files: [PIC] });
    assert.equal((await booth.is('fail with image exceeds 5 MB maximum', 'error')).snag, '');

    await booth.stop(); // OpenCode only says that it failed, and the messages say why
    booth = await open();
    await until(() => find()?.status === 'error', 'the job again');
    await booth.lines(find().id);
    await until(() => find().snag === 'place', 'the reason');
    assert.match(find().now, /No message found/);

    await start('say taken over', 'room', { from: find().id, along: true });
    await booth.is('say taken over', 'done');
    assert.equal(shown(call('taken over')), 1);
    assert.match(JSON.stringify(call('taken over').messages), /earlier-conversation/);
  });
});
