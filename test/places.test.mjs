import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fits, handOver, readOnly } from '../server/places.ts';
import { PIC, asFile, door, sleep, startBridge, until } from './bridge.mjs';
import { openCodeRig } from './rig.mjs';
import { named } from '../web/src/changes.js';
import { titleOf } from '../web/src/places.js';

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

test('Hermes is asked to propose jobs, and hears which models were picked', () => {
  const none = { hermes: null, street: null, room: null, alley: null };
  const one = (provider, id, variant = '') => ({ provider, id, variant, name: id });
  const plain = handOver({ ...none, hermes: one('custom', 'qwen4:32b') }, []);
  assert.match(plain, /propose the jobs in your answer and do not start them/);
  assert.match(plain, /to "start" or "make" one, means: propose it\. Do not do that work yourself\./);
  assert.match(plain, /all three for the same work, propose only the plan\./);
  assert.equal(plain.match(/Only start one yourself/g).length, 1, 'one rule for when it may');
  assert.match(plain, /Only start one yourself when the user says that you should run it without them\./);
  assert.ok(!/qwen4|--model|Projects:/.test(plain));
  assert.match(handOver(none, ['a', 'b']), /Projects: a, b\. /);
  assert.ok(handOver(none, Array(100).fill('x'.repeat(20))).length < 2000, 'many projects are not all named');
  const said = handOver({ ...none, street: one('claude-agent', 'opus', 'high'), room: one('ollama', 'qwen4:32b') }, []);
  assert.match(said, /Plans.*: claude-agent\/opus#high, with the agent "plan"\n/);
  assert.match(said, /Building.*: ollama\/qwen4:32b$/);
  assert.ok(!said.includes('Reviews'));
});

const missing = spawnSync('opencode', ['--version']).status !== 0 && 'OpenCode is not installed here';
describe('places with a real OpenCode that allows everything', { skip: missing }, () => {
  let rig;
  let way;
  let booth;
  const data = mkdtempSync(join(tmpdir(), 'booth-places-'));
  const env = () => ({
    OPENCODE_URL: way.url,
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
    rig = await openCodeRig({ permissions: [all, shell('node -p *', 'ask')] });
    way = await door(rig.url);
    booth = await open();
  });
  after(async () => {
    await booth?.stop();
    way?.close();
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
    await start('run node -e 1', 'alley');
    k = await booth.is('run node -e 1', 'needs');
    await booth.act({ type: 'approve', id: k.id, ask: k.ask.id });
    await booth.is('run node -e 1', 'done');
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
  test('a build knows what was said in the plan, and the plan leads to the build', async () => {
    const say = async (id, text) => {
      const n = (await booth.lines(id)).filter((l) => l.kind === 'agent').length;
      await booth.act({ type: 'say', id, text, when: 'now' });
      await until(async () => (await booth.lines(id)).filter((l) => l.kind === 'agent').length > n, 'the answer');
    };
    await booth.act({
      type: 'start',
      repo: 'demo-shop',
      place: 'street',
      text: 'say ten rooms like in the picture',
      files: [PIC, asFile('notes.md', 'No bar')],
    });
    const plan = await booth.is('say ten rooms like in the picture', 'done');
    assert.equal(plan.from, '');
    await booth.act({ type: 'say', id: plan.id, text: 'ask Which side', when: 'now' });
    const { ask } = await booth.is('say ten rooms like in the picture', 'needs');
    await booth.act({ type: 'reply', id: plan.id, ask: ask.id, answer: { [ask.fields[0].key]: 'Right' } });
    await booth.is('say ten rooms like in the picture', 'done');
    await say(plan.id, 'run cat README.md');
    await say(plan.id, 'say Go with my table');
    const text = 'say it is built\n\nCarry out this plan:\n\nGo with my table';
    await booth.act({ type: 'start', repo: 'demo-shop', place: 'room', text, from: plan.id, along: true });
    const build = await booth.is('say it is built', 'done');
    assert.equal(build.from, plan.id);
    assert.ok(build.started >= booth.job('say ten rooms like in the picture').ended);
    assert.equal(booth.card('say it is built').along, true);
    assert.equal(
      (await booth.lines(build.id))[0].text,
      text + '\n[+ the conversation before it, a picture, notes.md]',
      'the page says what went along',
    );
    const sent = rig.model.calls.findLast((c) => c.rest === 'it is built').messages.findLast((m) => m.role === 'user');
    const got = sent.content.map((p) => p.text ?? p.type).join('\n');
    assert.match(
      got,
      /User:\nsay ten rooms like in the picture\n\[attached as earlier-picture-1\]\n\[attached as earlier-2-notes\.md\]/,
    );
    assert.match(got, /Assistant:\nWhich side\n+\[\w+\] User:\nRight/);
    assert.match(got, /image_url/);
    assert.match(got, /Attached file: earlier-2-notes\.md\s+No bar/);
    assert.ok(!got.includes('# demo-shop'), 'not what a command printed');
    assert.equal(got.split('\nGo with my table').length, 2, 'the answer only once');

    await booth.act({ type: 'start', repo: 'demo-shop', text: 'say only this', from: plan.id });
    const alone = await booth.is('say only this', 'done');
    assert.equal(alone.from, plan.id);
    assert.equal((await booth.lines(alone.id))[0].text, 'say only this');
    await booth.act({
      type: 'card-add',
      text: 'say much later',
      repo: 'demo-shop',
      to: 'todo',
      place: '',
      from: plan.id,
      along: true,
    });
    const card = await booth.lane('say much later', 'todo', '');
    assert.equal(card.from, plan.id);
    await booth.act({ type: 'card-move', card: card.id, to: 'opencode', place: 'room' });
    const late = await booth.is('say much later', 'done');
    assert.match((await booth.lines(late.id))[0].text, /the conversation before it, a picture/);

    await booth.act({ type: 'say', id: build.id, text: 'swap demo-shop ten-rooms', when: 'now' });
    await until(
      () => booth.job('say it is built').edited && booth.job('say it is built').status === 'done',
      'the work',
    );
    const look = 'say it is fine\n\nWhat the builder said:\n\nFinished.';
    await booth.act({ type: 'start', repo: 'demo-shop', place: 'alley', text: look, from: build.id, along: true });
    const review = await booth.is('say it is fine', 'done');
    assert.deepEqual([review.from, review.place], [build.id, 'alley']);
    assert.equal(
      (await booth.lines(review.id))[0].text,
      look + '\n[+ the conversation before it, a picture, notes.md]',
      'the plan is not taken for a picture',
    );
    const seen = rig.model.calls.findLast((c) => c.rest === 'it is fine').messages.findLast((m) => m.role === 'user');
    const all = seen.content.map((p) => p.text ?? p.type).join('\n');
    assert.match(all, /The assistant that said this made the changes/);
    assert.match(all, /User:\nsay it is built\n\nCarry out this plan:\n\nGo with my table/);
    assert.match(all, /\[attached as earlier-conversation-1\.md\]/);
    assert.match(all, /User:\nsay ten rooms like in the picture/, 'what the plan was about');
    assert.match(all, /image_url/);

    const gone = {
      type: 'start',
      repo: 'demo-shop',
      text: 'say nothing at all',
      from: 'ses_00000000000000000000000000',
    };
    await assert.rejects(booth.act({ ...gone, along: true }), /no longer in OpenCode/);
    assert.equal(call('nothing at all'), undefined);
    for (const from of ['hermes', '../x', 5])
      assert.equal((await booth.post('/api/act', { ...gone, from })).status, 400, String(from));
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
    // One that Hermes proposed has it from the start, so moving it is enough.
    await booth.act({
      ...{ type: 'card-add', text: 'say what Hermes proposed', repo: 'demo-api', to: 'todo' },
      ...{ place: 'street', mark: 'abc123' },
    });
    c = await booth.lane('say what Hermes proposed', 'todo', '');
    assert.deepEqual([c.place, c.mark], ['street', 'abc123']);
    await booth.act({ type: 'card-move', card: c.id, to: 'opencode' });
    c = await booth.lane('say what Hermes proposed', 'done', 'done');
    assert.equal(c.mark, 'abc123', 'so it is not proposed again');
    await until(() => booth.job('say what Hermes proposed')?.place === 'street', 'the place of that job');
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
  test('what you approve in a review counts again there, and nowhere else', async () => {
    const begin = async (text, place) => {
      await start(text, place);
      await booth.lines((await booth.is(text, 'done')).id); // like someone who has it open
      return text;
    };
    /** Has a job do more, approves what it asks, and says how long that counts. */
    const asked = async (title, text) => {
      const was = booth.seen.length;
      const { id, ended } = booth.job(title);
      const over = () => booth.job(title).status === 'done' && booth.job(title).ended > ended;
      await booth.act({ type: 'say', id, text, when: 'now' });
      const ask = await until(() => booth.job(title).ask || over(), text);
      if (ask === true) {
        assert.ok(!booth.seen.slice(was).some((x) => x.jobs?.some((j) => j.title === title && j.ask)));
        return 'no';
      }
      await booth.act({ type: 'approve', id, ask: ask.id });
      await until(over, 'the end of ' + text);
      return ask.again ? 'for the review' : 'once';
    };
    const test = 'run node -e 11';
    const inGit = 'tool shell ' + JSON.stringify({ command: 'node -e 11', workdir: '.git' });
    const mine = await begin('say my review', 'alley');
    assert.equal(await asked(mine, test), 'for the review');
    assert.ok((await booth.lines(booth.job(mine).id)).some((l) => l.text === 'Approved for this review'));
    assert.equal(await asked(mine, test), 'no');
    assert.equal(await asked(mine, 'delegate ' + test), 'no', 'a helper of it');
    way.cut();
    await until(() => booth.state.links.opencode !== 'up', 'the break');
    await until(() => booth.state.links.opencode === 'up', 'OpenCode again');
    assert.equal(await asked(mine, test), 'no', 'after the connection was gone for a moment');
    assert.equal(await asked(mine, 'run node  -e 11'), 'for the review', 'anything else in the line');
    assert.equal(await asked(mine, inGit), 'for the review', 'another folder');
    assert.equal(await asked(mine, inGit), 'no');
    for (let i = 0; i < 2; i++)
      assert.equal(await asked(mine, 'run node -p 11'), 'once', 'your own settings ask about this one');
    assert.equal(await asked(await begin('say other review', 'alley'), test), 'for the review', 'another review');
    const plan = await begin('say some plan', 'street');
    for (let i = 0; i < 2; i++) assert.equal(await asked(plan, test), 'once', 'a plan');
    await booth.stop(); // what was approved is not kept
    booth = await open();
    assert.equal(await asked(mine, test), 'for the review');
  });
  test('a job goes on with another model, and only that job', async () => {
    const before = booth.state.places.room;
    await start('loop 9');
    const { id, model } = await booth.is('loop 9', 'working');
    await booth.lines(id);
    await until(() => booth.job('loop 9').now.includes('step 2'), 'the second step');
    const uses = { provider: 'fake', id: 'quick', variant: 'high' };
    await booth.act({ type: 'model', id, model: uses });
    await until(() => booth.job('loop 9').model === 'quick (high)', 'the new model');
    await booth.is('loop 9', 'done', 30_000);
    const used = rig.model.calls.filter((c) => c.rest === '9' && c.tools.length);
    assert.notEqual(used[0].model, 'quick');
    assert.equal(used.at(-1).model, 'quick');
    assert.equal(used.length, 10, 'nothing was asked twice');
    assert.ok(used.at(-1).messages.some((m) => m.role === 'tool' && /step 1/.test(JSON.stringify(m))));
    assert.deepEqual(booth.job('loop 9').uses, uses);
    assert.ok((await booth.lines(id)).some((l) => l.text === 'You changed the model to Quick (high)'));
    await booth.act({ type: 'say', id, text: 'say still quick', when: 'now' });
    await until(() => call('still quick'), 'the next request');
    assert.equal(call('still quick').model, 'quick');
    assert.deepEqual(booth.state.places.room, before);
    await start('say one more');
    assert.equal((await booth.is('say one more', 'done')).model, model);
    for (const [who, what, why] of [
      [id, { ...uses, id: 'gone' }, /409 OpenCode does not have that model any more/],
      [id, { provider: 'fake' }, /400/],
      [id, null, /400/],
      ['hermes', uses, /400 The model of Hermes is under Settings/],
    ])
      await assert.rejects(booth.act({ type: 'model', id: who, model: what }), why);
    await booth.is('loop 9', 'done');
    assert.deepEqual(booth.job('loop 9').uses, uses);
  });

  test('what you always allow in OpenCode does not count for plans and reviews', async () => {
    await start('run mkdir kept-1');
    const { id } = await booth.is('run mkdir kept-1', 'done');
    const { projectID } = (await rig.api('GET', `/api/session/${id}`)).data;
    const saved = async () => (await rig.api('GET', `/api/permission/saved?projectID=${projectID}`)).data;
    await start('run mkdir kept-2', 'alley');
    const asked = await booth.is('run mkdir kept-2', 'needs');
    await rig.api('POST', `/api/session/${asked.id}/permission/${asked.ask.id}/reply`, { decision: 'always' });
    await booth.is('run mkdir kept-2', 'done');
    const [free] = await saved();
    try {
      assert.deepEqual([free.action, free.resource], ['shell', 'mkdir *']);
      for (const [text, place] of [
        ['run mkdir kept-3', 'alley'],
        ['run mkdir kept-4', 'street'],
        ['delegate run mkdir kept-5', 'alley'],
      ]) {
        await start(text, place);
        const j = await booth.is(text, 'needs');
        assert.deepEqual(j.ask.detail, [text.slice(text.indexOf('mkdir'))]);
        await booth.act({ type: 'stop', id: j.id });
        await until(() => ['idle', 'done'].includes(booth.job(text).status), 'the end');
      }
      await start('run ls kept-1', 'alley');
      await booth.is('run ls kept-1', 'done'); // what only reads still goes by itself
      await start('run mkdir kept-6');
      await booth.is('run mkdir kept-6', 'done');
      assert.deepEqual(
        readdirSync(rig.work + '/demo-shop').filter((n) => n.startsWith('kept')),
        ['kept-1', 'kept-2', 'kept-6'],
      );
    } finally {
      for (const { id: one } of await saved()) await rig.api('DELETE', `/api/permission/saved/${one}`);
      for (const n of [1, 2, 6]) rmSync(file(`kept-${n}`), { recursive: true, force: true });
    }
  });

  test('a review searches and loops unasked, unless there are secrets in that folder', async () => {
    const lines = [
      'for f in src/a.ts src/b.ts; do cat "$f"; done',
      'grep -rn theme . --exclude-dir=node_modules',
      'cat conf/*; git diff $(git merge-base main HEAD)',
      'rg --hidden theme src || grep -rn theme src',
    ];
    const needs = (text) => booth.seen.some((s) => s.jobs?.some((j) => j.title === text && j.status === 'needs'));
    for (const [name, text] of [
      ['src/a.ts', 'theme\n'],
      ['src/b.ts', 'theme\n'],
      ['conf/app.json', '{}\n'],
      ['conf/.env.example', 'KEY=\n'],
      ['node_modules/x/.env', 'KEY=1\n'],
    ]) {
      mkdirSync(dirname(file(name)), { recursive: true });
      writeFileSync(file(name), text);
    }
    symlinkSync('conf', file('link'));
    try {
      for (const line of lines)
        for (const text of ['run ' + line, 'delegate run ' + line]) {
          await start(text, 'alley');
          await booth.is(text, 'done');
          assert.ok(!needs(text), text);
        }
      const asks = async (line, place = 'alley') => {
        await start('run ' + line, place);
        const j = await booth.is('run ' + line, 'needs');
        assert.deepEqual(j.ask.detail, [line]);
        await booth.act({ type: 'stop', id: j.id });
      };
      await asks('grep -rn theme .');
      await asks('npm test');
      await asks('for f in a b; do touch $f; done');
      writeFileSync(file('conf/.env'), 'KEY=secret\n');
      for (const line of ['grep -rn theme . --exclude-dir=node_modules ', 'grep -r KEY conf', 'grep -r KEY link'])
        await asks(line.trim() + ' --');
      const text = 'run cat link/* --';
      await start(text, 'street');
      await booth.is(text, 'done');
      assert.ok(!needs(text), 'a pattern leaves out names with a dot in front');
      writeFileSync(file('conf/prod.env'), 'KEY=secret\n');
      await asks('cat link/*', 'street');
      await start('run grep -rn theme src', 'alley');
      await booth.is('run grep -rn theme src', 'done');
      assert.ok(!needs('run grep -rn theme src'), 'elsewhere it is still fine');
    } finally {
      for (const name of ['src', 'conf', 'link', 'node_modules']) rmSync(file(name), { recursive: true, force: true });
    }
  });
});

test(
  'without the plugin, nothing is planned or reviewed where OpenCode always allows a command',
  { skip: missing },
  async () => {
    const rig = await openCodeRig({ settings: { plugins: [] } });
    const b = await startBridge({ OPENCODE_URL: rig.url, OPENCODE_PASSWORD: rig.password, BOOTH_WORKSPACE: rig.work });
    const start = (text, place, repo = 'demo-shop') => b.act({ type: 'start', repo, text, place });
    try {
      await b.login();
      await b.watch();
      await until(() => b.state.links.opencode === 'up', 'OpenCode');
      assert.equal(b.state.canPause, false);
      await start('run mkdir one', 'alley');
      const { id, ask } = await b.is('run mkdir one', 'needs');
      await rig.api('POST', `/api/session/${id}/permission/${ask.id}/reply`, { decision: 'always' });
      await b.is('run mkdir one', 'done');
      for (const place of ['alley', 'street'])
        await assert.rejects(
          start('run mkdir two', place),
          /409 In OpenCode, "mkdir \*" is always allowed in this project/,
        );
      await assert.rejects(b.act({ type: 'say', id, text: 'run mkdir two', when: 'now' }), /Copy the newer plugin/);
      assert.equal(b.job('run mkdir two'), undefined, 'no empty job stays behind');
      await start('say build it', 'room');
      await b.is('say build it', 'done');
      await start('say look at it', 'alley', 'demo-api');
      await b.is('say look at it', 'done');
    } finally {
      await b.stop();
      await rig.stop();
    }
  },
);

test('the kind of work is not said twice', () => {
  const of = (title, place = 'room') => titleOf({ title, place });
  assert.equal(of('Build: A new theme'), 'A new theme');
  assert.equal(of('Build: Build: A new theme'), 'A new theme');
  assert.equal(of('Fix: A new theme'), 'Fix: A new theme', 'that says something else');
  for (const t of ['Build:', 'Build: ', 'Build a theme', 'Rebuild: x']) assert.equal(of(t), t);
  assert.equal(of('Build: A new theme', 'street'), 'Build: A new theme');
  assert.equal(of('Review: A new theme', 'alley'), 'A new theme');
  assert.equal(of('Review:  Review: A new theme', 'alley'), 'A new theme');
  assert.equal(of('Build: A new theme', 'alley'), 'Build: A new theme');
  assert.equal(of('Review: A new theme'), 'Review: A new theme');
});

test('a review is told which files to look at, as far as they fit', () => {
  const file = (name, status = 'modified') => ({ file: name, status });
  assert.equal(
    named({ files: [file('a.ts'), file('b.ts', 'added'), file('c\nd.ts', 'deleted')], total: 3 }),
    '- a.ts\n- b.ts (new)\n- c d.ts (deleted)',
  );
  const many = named({ files: Array.from({ length: 300 }, (_, i) => file(`src/part-${i}.ts`)), total: 450 });
  assert.ok(many.length < 2100);
  const rows = many.split('\n');
  assert.equal(rows.at(-1), `- and ${450 - rows.length + 1} more`);
});
