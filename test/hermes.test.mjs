import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fakeHermes } from './fake-hermes.mjs';
import { PIC, PNG, asFile, between, sleep, startBridge, until } from './bridge.mjs';

const LONG_TEXT = 'One file, and a key: sk-abcdefghijklmnopqrstuvwx';
let hermes;
let booth;
const me = (status) =>
  until(() => booth.state.hermes.status === status && booth.state.hermes, 'Hermes to be ' + status);
const say = (text, when = 'next') => booth.act({ type: 'say', id: 'hermes', text, when });
const last = async () => (await booth.lines('hermes')).at(-1).text;
before(async () => {
  hermes = await fakeHermes('stub-key');
  booth = await startBridge({ HERMES_URL: hermes.url, HERMES_KEY: 'stub-key', HERMES_SETTINGS_URL: hermes.url });
  await booth.login();
  await booth.watch();
  await until(() => booth.state.links.hermes === 'up', 'Hermes');
});
after(async () => {
  await booth?.stop();
  hermes?.close();
});

test('a key Hermes does not accept is explained', async () => {
  assert.match(booth.output(), /Hermes is connected\./);
  const other = await startBridge({ HERMES_URL: hermes.url, HERMES_KEY: 'some-other-key' });
  try {
    const said = await until(
      () => /did not accept HERMES_KEY/.test(other.output()) && other.output(),
      'the explanation',
    );
    assert.match(said, /\/opt\/data\/\.env/);
    assert.ok(!said.includes('some-other-key'));
  } finally {
    await other.stop();
  }
});
test('picks up its earlier conversation', async () => {
  assert.deepEqual(
    (await booth.lines('hermes')).map((l) => l.text),
    ['Earlier request\n[+ 2 pictures]', 'Earlier answer'],
  );
});
test('a request runs and finishes', async () => {
  await say('plan something');
  await until(async () => (await last()) === 'All done.', 'the answer');
  await until(() => booth.state.hermes.tokens === 15 && booth.state.hermes.status === 'idle', 'the token count');
  const sent = hermes.calls.find((c) => c.path === '/v1/runs').body;
  assert.deepEqual([sent.session_id, sent.input, sent.if_busy], ['booth-old', 'plan something', 'queue']);
});
test('what a step printed can be read, in full once Hermes has saved it', async () => {
  const output = async (ref) => {
    const r = await booth.get(`/api/output?id=hermes&ref=${encodeURIComponent(ref)}`);
    return [r.status, await r.json()];
  };
  const step = async () => (await booth.lines('hermes')).findLast((l) => l.kind === 'tool').ref;
  const [ok, { text }] = await output(await step());
  assert.equal(ok, 200);
  assert.match(text, /^line\nline\n/);
  assert.match(text, /the end\nExit code: 2$/);
  assert.ok(!text.includes('exit_code'));
  await say('unsaved');
  await until(
    async () => (await booth.lines('hermes')).filter((l) => l.text === 'All done.').length === 2,
    'the answer',
  );
  assert.match((await output(await step()))[1].text, /only passed on the start/);
  await say('wait for it');
  await until(async () => (await step()) === 'call_run_3', 'the step');
  assert.deepEqual((await output('call_run_3'))[0], 409);
  await booth.act({ type: 'stop', id: 'hermes' });
  await until(async () => /did not say/.test((await output('call_run_3'))[1].text), 'the end of a stopped step');
  assert.equal((await output('call_other'))[0], 409);
});
test('links to its own conversation on the Hermes page', async () => {
  const other = await startBridge({
    HERMES_URL: hermes.url,
    HERMES_KEY: 'stub-key',
    HERMES_PAGE: 'https://hermes.example/',
  });
  try {
    await other.login();
    await other.watch();
    await until(() => other.state.pages.hermes === 'https://hermes.example/#/booth-old', 'the link');
    assert.equal(booth.state.pages.hermes, '');
  } finally {
    await other.stop();
  }
});
test('approval uses the exact request Hermes is waiting on', async () => {
  await say('please approve');
  const h = await me('needs');
  assert.deepEqual(h.ask.detail, ['rm -rf build', 'Deletes a folder']);
  await booth.act({ type: 'approve', id: 'hermes', ask: h.ask.id });
  await until(async () => (await last()) === 'Choice was once.', 'the answer');
  await me('idle');
});
test('stop', async () => {
  await say('wait here');
  await me('working');
  const { finished } = booth.state.hermes;
  assert.ok(finished > 0, 'earlier requests count as finished');
  await booth.act({ type: 'stop', id: 'hermes' });
  await me('idle');
  assert.equal(await last(), 'Stopped');
  assert.equal(booth.state.hermes.finished, finished, 'being stopped is not being done');
});
test('a stop that did not help can be given again, and one failed look does not count as stopped', async () => {
  const other = await fakeHermes('stub-key');
  const way = await between(other.url);
  const data = mkdtempSync(join(tmpdir(), 'booth-data-'));
  const open = async () => {
    const b = await startBridge({ HERMES_URL: way.url, HERMES_KEY: 'stub-key', BOOTH_DATA: data });
    await b.login();
    await b.watch();
    await until(() => b.state.links.hermes === 'up', 'Hermes');
    return b;
  };
  let b = await open();
  try {
    await b.act({ type: 'say', id: 'hermes', text: 'wait here', when: 'next' });
    await until(() => b.state.hermes.status === 'working', 'the work');
    way.rule = (q) => q.url.endsWith('/stop') && { status: 200, body: '{}' }; // it says yes, and goes on
    const stops = () => way.seen.filter((s) => s.endsWith('/stop')).length;
    await b.act({ type: 'stop', id: 'hermes' });
    await b.act({ type: 'stop', id: 'hermes' });
    assert.equal(stops(), 2);
    assert.equal(b.state.hermes.status, 'working');
    await b.stop();
    let once = true;
    way.rule = (q) => {
      if (q.method !== 'GET' || !/\/v1\/runs\/[^/]+$/.test(q.url) || !once) return null;
      once = false;
      return { status: 500, body: '{}' };
    };
    b = await open();
    await until(() => !once, 'the failed look');
    await sleep(300);
    assert.notEqual(b.card('wait here').status, 'stopped');
    await until(() => b.state.hermes.status === 'working', 'the next look', 30_000);
  } finally {
    await b.stop();
    way.close();
    other.close();
    rmSync(data, { recursive: true, force: true });
  }
});
test('a request that waits its turn is shown and can be taken back', async () => {
  await say('wait for the others');
  await me('working');
  await say('stay queued please');
  await say('stay queued as well', 'now');
  const { waiting } = await until(() => booth.state.hermes.waiting.length === 2 && booth.state.hermes, 'both to wait');
  assert.deepEqual(
    waiting.map((w) => w.text),
    ['stay queued please', 'stay queued as well'],
  );
  await say('this joins in', 'now');
  await sleep(200);
  assert.equal(booth.state.hermes.waiting.length, 2, 'what Hermes takes along at once does not wait');
  const back = await booth.post('/api/act', { type: 'unsay', id: 'hermes', message: waiting[0].id });
  assert.deepEqual(await back.json(), { ok: true, text: 'stay queued please' });
  await until(() => booth.state.hermes.waiting.length === 1, 'one to go');
  assert.equal(await last(), 'Taken back before Hermes read it: stay queued please');
  assert.equal(booth.state.hermes.status, 'working');
  await assert.rejects(booth.act({ type: 'unsay', id: 'hermes', message: waiting[0].id }), /already started/);
  const first = hermes.calls.findLast((c) => /\/v1\/runs\/\w+\/events/.test(c.path)).path.split('/')[3];
  await assert.rejects(booth.act({ type: 'unsay', id: 'hermes', message: first }), /already started/);
  await booth.act({ type: 'unsay', id: 'hermes', message: waiting[1].id });
  await booth.act({ type: 'stop', id: 'hermes' });
  await me('idle');
  assert.deepEqual(booth.state.hermes.waiting, []);
});
test('pictures go along the way Hermes takes them', async () => {
  await booth.act({ type: 'say', id: 'hermes', text: 'look at this', when: 'next', files: [PIC] });
  const sent = await until(
    () => hermes.calls.findLast((c) => c.path === '/v1/runs' && Array.isArray(c.body.input))?.body.input,
    'the request',
  );
  assert.deepEqual(sent, [
    {
      role: 'user',
      content: [
        { type: 'text', text: 'look at this' },
        { type: 'image_url', image_url: { url: PNG } },
      ],
    },
  ]);
  assert.ok((await booth.lines('hermes')).some((l) => l.text === 'look at this\n[+ a picture]'));
  await me('idle');
});
test('a file goes along as part of the text, and is only named here', async () => {
  const send = (text, files) => booth.act({ type: 'say', id: 'hermes', text, when: 'next', files });
  const notes = asFile('notes.md', '# Notes\nsecret plans');
  await send('read this', [notes, PIC]);
  const asked = await until(
    () =>
      hermes.calls.findLast((c) => c.path === '/v1/runs' && c.body.input[0]?.content?.[0].text.startsWith('read this')),
    'the request',
  );
  const [text, image] = asked.body.input[0].content;
  assert.match(
    text.text,
    /^read this\n\n\[Attached file (\w{8}): notes\.md\]\n# Notes\nsecret plans\n\[End of file \1\]$/,
  );
  assert.equal(image.image_url.url, PNG);
  const line = (await booth.lines('hermes')).findLast((l) => l.kind === 'you');
  assert.equal(line.text, 'read this\n[+ a picture, notes.md]');
  await me('idle');
  const before = hermes.calls.length;
  await assert.rejects(
    send('and this', [asFile('a.pdf', '%PDF-1.4', 'application/pdf')]),
    /does not take PDFs.*OpenCode/,
  );
  await assert.rejects(
    send('and this', Array(8).fill({ name: '', uri: PNG.replace(/=+$/, 'A'.repeat(1_300_000)) })),
    /too large/,
  );
  assert.equal(hermes.calls.slice(before).filter((c) => c.path === '/v1/runs').length, 0);
});
test('a failure is shown until it is seen', async () => {
  await say('break');
  const h = await me('error');
  assert.equal(h.now, 'The model is not set up');
  await booth.act({ type: 'seen', id: 'hermes' });
  await me('idle');
});
test('a step that failed is not an error of the whole request', async () => {
  await say('broken step');
  await until(async () => (await last()) === 'All done.', 'the answer');
  const lines = await booth.lines('hermes');
  const bad = lines.findLast((l) => l.kind === 'error');
  assert.equal(bad.ref, lines.findLast((l) => l.kind === 'tool').ref);
  assert.equal(booth.state.hermes.status, 'idle');
});
test('a restart in the middle of a reply does not lock the conversation', async () => {
  await say('wait again');
  await me('working');
  await new Promise((r) => setTimeout(r, 150));
  hermes.restart();
  await until(async () => /its reply is lost/.test(await last()), 'the explanation');
  await me('idle');
  await say('carry on');
  await until(async () => (await last()) === 'All done.', 'the answer');
  assert.equal(hermes.calls.findLast((c) => c.path === '/v1/runs').body.session_id, 'booth-old');
});
test('a conversation that was already locked is left for a new one, and the request runs once', async () => {
  hermes.lock('booth-old');
  await say('after the lock');
  await until(async () => (await last()) === 'All done.', 'the answer');
  await me('idle');
  const sent = hermes.calls.filter((c) => c.path === '/v1/runs' && c.body.input === 'after the lock');
  assert.equal(sent.length, 2);
  assert.equal(sent[0].body.session_id, 'booth-old');
  assert.match(sent[1].body.session_id, /^booth-[0-9a-f-]{36}$/);
  assert.ok(hermes.calls.some((c) => /\/cancel$/.test(c.path)));
  const lines = (await booth.lines('hermes')).map((l) => l.text);
  assert.ok(lines.some((l) => /locked that conversation/.test(l)));
  assert.ok(!lines.some((l) => /unknown_execution/.test(l)));
});
test('without OpenCode, starting a job there is refused', async () => {
  await assert.rejects(booth.act({ type: 'start', repo: 'x', text: 'y' }), /not set up/);
});
test('a new conversation, with the button or /new, and other commands stay out of the model', async () => {
  const runs = () => hermes.calls.filter((c) => c.method === 'POST' && c.path === '/v1/runs').map((c) => c.body);
  const lines = () => booth.lines('hermes');
  const status = async (action) => (await booth.post('/api/act', action)).status;
  await say('overflow');
  await me('error');
  assert.match((await lines()).at(-1).text, /press New conversation or send \/new/);
  const before = runs().at(-1).session_id;
  const count = runs().length;
  for (const text of ['/compress', ' /compress focus on code', '/model gemma', '/help'])
    assert.equal(await status({ type: 'say', id: 'hermes', text, when: 'next' }), 409, text);
  assert.equal(runs().length, count, 'no command reached the model');
  await say('/new');
  await me('idle');
  assert.equal(runs().length, count);
  assert.deepEqual(
    (await lines()).map((l) => l.kind),
    ['note'],
  );
  assert.match((await lines())[0].text, /^New conversation/);
  await say('/workspace is the folder, list it');
  await until(async () => (await lines()).some((l) => l.text === 'All done.'), 'the answer');
  const after = runs().at(-1).session_id;
  assert.notEqual(after, before);
  assert.match(after, /^booth-/);
  await say('wait here');
  await me('working');
  assert.equal(await status({ type: 'new', id: 'hermes' }), 409, 'not in the middle of a reply');
  await booth.act({ type: 'stop', id: 'hermes' });
  await me('idle');
  await booth.act({ type: 'new', id: 'hermes' });
  await say('once more');
  await until(() => runs().at(-1).input === 'once more', 'the request');
  assert.notEqual(runs().at(-1).session_id, after);
  await me('idle');
});
test('a restart goes on in the conversation that was chosen, also when nothing was asked in it yet', async () => {
  const other = await fakeHermes('stub-key');
  const folder = mkdtempSync(join(tmpdir(), 'booth-data-'));
  const runs = () => other.calls.filter((c) => c.method === 'POST' && c.path === '/v1/runs').map((c) => c.body);
  let mine;
  const again = async () => {
    await mine?.stop();
    mine = await startBridge({ HERMES_URL: other.url, HERMES_KEY: 'stub-key', BOOTH_DATA: folder });
    await mine.login();
    await mine.watch();
    await until(() => mine.state.links.hermes === 'up', 'Hermes');
    return (await mine.lines('hermes')).map((l) => l.text);
  };
  const ask = async (text) => {
    const done = mine.state.hermes.finished;
    await mine.act({ type: 'say', id: 'hermes', text, when: 'next' });
    await until(() => mine.state.hermes.finished > done, 'the answer');
    return runs().at(-1).session_id;
  };
  try {
    assert.equal((await again())[1], 'Earlier answer', 'nothing chosen: the last used');
    await mine.act({ type: 'new', id: 'hermes' });
    const empty = await again();
    assert.equal(empty.length, 1);
    assert.match(empty[0], /^New conversation/);
    const talk = await ask('first');
    assert.notEqual(talk, 'booth-old', 'the old conversation is left alone');
    assert.deepEqual(await again(), ['first', 'All done.']);
    assert.equal(await ask('second'), talk);
    assert.equal(statSync(join(folder, 'hermes.json')).mode & 0o777, 0o600);
    await mine.act({ type: 'continue', id: 'hermes', talk: 'booth-long' });
    assert.equal((await again())[0], 'What is in the folder?', 'not the last used');
    assert.equal(await ask('third'), 'booth-long');
    for (const bad of ['{"talk":"cli-1"}', '{"talk":7}', 'null', 'half a fi']) {
      writeFileSync(join(folder, 'hermes.json'), bad);
      assert.equal((await again())[1], 'Earlier answer', bad);
    }
  } finally {
    await mine?.stop();
    other.close();
    rmSync(folder, { recursive: true });
  }
});
test('a page that is already open gets the conversation once Hermes is back, or hears that it cannot be shown', async () => {
  const other = await fakeHermes('stub-key');
  let back;
  other.mood.slow = new Promise((ok) => (back = ok));
  const env = { HERMES_URL: other.url, HERMES_KEY: 'stub-key' };
  let mine = await startBridge(env);
  try {
    await mine.login();
    await mine.watch();
    assert.deepEqual(await mine.lines('hermes'), []);
    back();
    await until(() => mine.shown, 'the conversation');
    assert.deepEqual([mine.shown.id, mine.shown.lines.at(-1).text], ['hermes', 'Earlier answer']);
    await mine.stop();
    other.mood.broken = true;
    mine = await startBridge(env);
    await mine.login();
    await mine.watch();
    await until(() => mine.state.links.hermes === 'up', 'Hermes');
    assert.match((await mine.lines('hermes'))[0].text, /could not be loaded. Hermes still sees it/);
  } finally {
    await mine.stop();
    other.close();
  }
});
test('shows earlier conversations of its own and goes on in one', async () => {
  const get = async (path) => {
    const r = await booth.get(path);
    return [r.status, await r.json()];
  };
  const [, { talks }] = await get('/api/talks');
  assert.deepEqual(
    talks.map((t) => [t.id, t.title, t.last]),
    [
      ['booth-old', 'Earlier request', 1790000005000],
      ['booth-long', 'A long one', 1780000000000],
      ['booth-gone', 'Deleted since', 1770000000000],
    ],
  );
  assert.equal(talks[0].first, 'Earlier request', 'to find it by');
  assert.ok(!JSON.stringify(talks).includes('Private'));
  const [ok, talk] = await get('/api/talk?id=booth-long');
  assert.equal(ok, 200);
  assert.deepEqual(
    talk.lines.map((l) => [l.kind, l.text, l.ref]),
    [
      ['you', 'What is in the folder?', undefined],
      ['tool', 'Using terminal: ls -la', 'booth-long/3'],
      ['tool', 'Using web search', undefined],
      ['agent', 'One file, and a key: [hidden]', undefined],
    ],
  );
  assert.equal(talk.more, true);
  assert.equal(
    talk.size,
    Math.round((40_000 + 'internal note'.length + LONG_TEXT.length) / 4),
    'only what Hermes still reads',
  );
  const output = (ref) => get('/api/output?id=hermes&ref=' + encodeURIComponent(ref));
  assert.deepEqual(await output('booth-long/3'), [200, { text: 'a.txt' }]);
  for (const ref of ['booth-long/5', 'booth-long/99', 'cli-1/3', '../x/3'])
    assert.equal((await output(ref))[0], 409, ref);
  for (const id of ['cli-1', '20260901_shrunk', '../booth-long', 'booth-a/b', '']) {
    assert.equal((await get('/api/talk?id=' + encodeURIComponent(id)))[0], 400, id);
    assert.equal((await booth.post('/api/act', { type: 'continue', id: 'hermes', talk: id })).status, 400, id);
  }
  assert.deepEqual(await get('/api/talk?id=booth-gone'), [409, { error: 'Hermes no longer has that conversation.' }]);
  const sent = () =>
    hermes.calls.filter((c) => c.method === 'POST' && c.path === '/v1/runs').map((c) => c.body.session_id);
  const count = sent().length;
  const was = sent().at(-1);
  assert.equal((await booth.post('/api/act', { type: 'continue', id: 'hermes', talk: 'booth-gone' })).status, 409);
  await say('still here');
  await until(() => sent().length > count, 'the request');
  assert.equal(sent().at(-1), was, 'a failed try changes nothing');
  await me('idle');
  await say('wait here');
  await me('working');
  assert.equal(
    (await booth.post('/api/act', { type: 'continue', id: 'hermes', talk: 'booth-long' })).status,
    409,
    'not in the middle of a reply',
  );
  assert.equal((await get('/api/talk?id=booth-long'))[0], 200, 'reading is fine');
  await booth.act({ type: 'stop', id: 'hermes' });
  await me('idle');
  const before = sent().length;
  await booth.act({ type: 'continue', id: 'hermes', talk: 'booth-long' });
  assert.equal(sent().length, before, 'nothing is sent yet');
  const lines = await booth.lines('hermes');
  assert.equal(lines[0].text, 'What is in the folder?');
  assert.match(lines.at(-1).text, /You are back/);
  assert.equal((await get('/api/talks'))[1].talks.find((t) => t.current).id, 'booth-long');
  await say('go on');
  await until(async () => (await last()) === 'All done.', 'the answer');
  assert.equal(sent().at(-1), 'booth-long');
});

// ---- what it asks, in the way the current Hermes does
const reply = async (body) => {
  const r = await booth.post('/api/act', { id: 'hermes', ...body });
  return [r.status, (await r.json()).error ?? ''];
};
const answers = (what) => hermes.calls.filter((c) => c.path.endsWith('/' + what)).at(-1).body;
test('two approvals at once: each answer goes to the command that was shown', async () => {
  await say('two at once');
  let h = await me('needs');
  assert.deepEqual([h.ask.id, h.ask.detail], ['appr_a', ['ls -la']]);
  await until(async () => (await booth.lines('hermes')).some((l) => l.ref === 'call_beside'), 'the step beside it');
  assert.equal(booth.state.hermes.status, 'needs', 'work that goes on beside it does not hide the question');
  assert.equal((await reply({ type: 'approve', ask: 'appr_a' }))[0], 200);
  assert.deepEqual(answers('approval'), { request_id: 'appr_a', execution_generation: 7, choice: 'once' });
  h = await until(() => booth.state.hermes.ask?.id === 'appr_b' && booth.state.hermes, 'the second one');
  assert.deepEqual([h.status, h.ask.detail], ['needs', ['rm -rf /srv']]);
  await reply({ type: 'deny', ask: 'appr_b' });
  await until(async () => (await last()) === 'Heard appr_a=once and appr_b=deny.', 'the end');
  await me('idle');
});
test('only what can be read in full can be approved', async () => {
  for (const [text, id, why] of [
    ['too long', 'appr_long', /too long to show here in full/],
    ['cut change', 'appr_cut', /too long to show here in full/],
    ['pick jobs', 'appr_jobs', /only works in Hermes itself/],
  ]) {
    await say(text);
    const h = await me('needs');
    assert.match(h.ask.locked, why);
    const [status, error] = await reply({ type: 'approve', ask: id });
    assert.equal(status, 409);
    assert.match(error, why);
    await reply({ type: 'deny', ask: id });
    await until(async () => (await last()) === `Heard ${id}=deny.`, 'the end');
    await me('idle');
  }
});
test('a late approval does not count for the next request, even when Hermes gives those no name', async () => {
  await say('nameless');
  const first = (await me('needs')).ask;
  assert.deepEqual([first.detail, first.changes], [['ls -la'], [{ file: 'a.txt', patch: '@@ -1 +1 @@\n-a\n+b' }]]);
  assert.equal((await reply({ type: 'approve', ask: first.id }))[0], 200);
  const next = await until(
    () => booth.state.hermes.ask?.detail[0] === 'rm -rf /srv' && booth.state.hermes.ask,
    'the next one',
  );
  assert.notEqual(next.id, first.id);
  assert.equal((await reply({ type: 'approve', ask: first.id }))[0], 409);
  await reply({ type: 'deny', ask: next.id });
  // The note that it was denied may come after this.
  await until(async () => (await booth.lines('hermes')).some((l) => l.text === 'Heard once and deny.'), 'the end');
  await me('idle');
});
test('without names, nothing can be approved once Hermes has asked for something else', async () => {
  await say('silent swap');
  const { ask } = await me('needs');
  assert.equal(ask.locked, '');
  hermes.ask('ls -la');
  await sleep(400);
  assert.equal(booth.state.hermes.ask.locked, '', 'the same request again changes nothing');
  hermes.ask('rm -rf /srv');
  await until(() => booth.state.hermes.ask?.locked, 'the lock');
  const [status, error] = await reply({ type: 'approve', ask: ask.id });
  assert.equal(status, 409);
  assert.match(error, /asked for something else since/);
  assert.equal((await reply({ type: 'deny', ask: ask.id }))[0], 200);
  await me('idle');
});
test('questions can be answered or skipped', async () => {
  await say('a question');
  let h = await me('needs');
  assert.deepEqual(
    [h.ask.kind, h.ask.title, h.ask.fields[0].type, h.ask.fields[0].options.map((o) => o.value)],
    ['question', 'Which colour?', 'one', ['Red', 'Blue']],
  );
  assert.ok(h.ask.until > Date.now() && h.ask.until < Date.now() + 95_000);
  assert.equal((await reply({ type: 'approve', ask: 'clar_1' }))[0], 409);
  assert.equal((await reply({ type: 'reply', ask: 'clar_1', answer: {} }))[0], 409);
  await reply({ type: 'reply', ask: 'clar_1', answer: { answer: 'Blue' } });
  assert.deepEqual(answers('clarify'), { request_id: 'clar_1', execution_generation: 7, answer: 'Blue' });
  await until(async () => (await last()) === 'Heard clar_1=Blue.', 'the end');
  await me('idle');
  await say('a question with several');
  h = await me('needs');
  assert.equal(h.ask.fields[0].type, 'many');
  await reply({ type: 'reply', ask: 'clar_1', answer: { answer: ['Red', 'Blue'] } });
  assert.equal(answers('clarify').answer, '["Red","Blue"]');
  await until(async () => /Heard clar_1=\[/.test(await last()), 'the end');
  await me('idle');
  await say('an open question');
  h = await me('needs');
  assert.equal(h.ask.fields[0].type, 'text');
  await reply({ type: 'deny', ask: 'clar_1' });
  assert.equal(answers('clarify').answer, '');
  await until(async () => (await last()) === 'Heard clar_1=.', 'the end');
  await me('idle');
});
test('a question that was answered elsewhere or ran out goes away', async () => {
  await say('a question');
  await me('needs');
  hermes.expire('clar_1');
  await me('working');
  await booth.act({ type: 'stop', id: 'hermes' });
  await me('idle');
  await say('a question');
  await me('needs');
  hermes.expire('clar_1', true);
  const [status, error] = await reply({ type: 'reply', ask: 'clar_1', answer: { answer: 'Red' } });
  assert.equal(status, 409);
  assert.match(error, /no longer waits/);
  await me('working');
  await booth.act({ type: 'stop', id: 'hermes' });
  await me('idle');
});
test('signing out while a page is not reading does not stop the server', async () => {
  const b = await startBridge({ HERMES_URL: hermes.url, HERMES_KEY: 'stub-key' });
  let stalled;
  try {
    await b.login();
    await b.watch();
    await until(() => b.state.links.hermes === 'up', 'Hermes');
    const mine = { cookie: b.cookie, 'x-booth-key': b.key };
    const res = await new Promise((done) => {
      stalled = request(
        {
          host: '127.0.0.1',
          port: b.port,
          path: '/api/stream?key=' + b.live,
          headers: { host: `localhost:${b.port}`, cookie: b.cookie },
        },
        done,
      );
      stalled.on('error', () => {});
      stalled.end();
    });
    res.on('error', () => {});
    res.pause();
    await b.login();
    for (let i = 0; i < 250; i++)
      await b.act({ type: 'say', id: 'hermes', text: `${i} `.repeat(3500), when: 'next' }).catch(() => {});
    assert.equal((await b.post('/api/logout', {}, mine)).status, 200);
    await b.act({ type: 'say', id: 'hermes', text: 'after that', when: 'next' }).catch(() => {});
    assert.equal(
      await fetch(b.origin + '/healthz').then(
        (r) => r.ok,
        () => false,
      ),
      true,
      b.output().slice(-300),
    );
  } finally {
    stalled?.destroy();
    await b.stop();
  }
});
test('its model can be picked, and goes along with every request', async () => {
  const asked = () => hermes.calls.filter((c) => c.path === '/v1/runs').at(-1).body;
  const set = (model) => booth.act({ type: 'place', place: 'hermes', model });
  assert.ok(!('model' in asked()) && !('instructions' in asked()), 'nothing extra as long as nothing was picked');
  const got = await (await booth.get('/api/models')).json();
  assert.deepEqual(
    got.hermes.models.map((m) => [m.provider, m.maker, m.id, m.variants.length > 0]),
    [
      ['custom', 'Custom endpoint', 'gemma4:31b', false],
      ['custom', 'Custom endpoint', 'qwen4:32b', true],
    ],
  );
  assert.deepEqual([got.models, got.trouble, got.hermes.usual], [[], '', { hermes: 'gemma4:31b' }]);
  assert.equal(got.hermes.server, 'http://ollama:11434', 'without the password in it');
  await assert.rejects(set({ provider: 'openrouter', id: 'x/y' }), /Hermes does not have that model/);
  await set({ provider: 'custom', id: 'qwen4:32b', variant: 'none' });
  await until(() => booth.state.places.hermes?.name === 'qwen4:32b', 'the choice');
  await say('wait with qwen');
  await me('working');
  const { model, provider, model_options: options } = asked();
  assert.deepEqual([model, provider, options], ['qwen4:32b', 'custom', { reasoning_effort: 'none' }]);
  await set(null);
  await say('and this', 'now');
  assert.deepEqual([asked().if_busy, asked().model], ['steer', 'qwen4:32b'], 'or it would wait for its turn');
  await say('later');
  assert.deepEqual([asked().if_busy, asked().model], ['queue', undefined]);
  await booth.act({ type: 'stop', id: 'hermes' });
  await me('idle');
  hermes.mood.old = true;
  const { hermes: none, trouble } = await (await booth.get('/api/models')).json();
  hermes.mood.old = false;
  assert.equal(none, null);
  assert.match(trouble, /too old/);
});
test('a long answer is there as a whole, and says so when it is not', async () => {
  await say('answer ' + 'word '.repeat(3000) + 'end');
  await until(async () => (await last()).endsWith('word end'), 'the whole answer');
  await say('answer ' + 'word '.repeat(3300) + 'end');
  await until(async () => (await last()).endsWith('…'), 'the start of the answer');
  assert.equal((await last()).length, 16_000);
  await me('idle');
});
test('with OpenCode next to it, Hermes is asked to propose jobs', async () => {
  const both = {
    HERMES_URL: hermes.url,
    HERMES_KEY: 'stub-key',
    OPENCODE_URL: 'http://127.0.0.1:9',
    OPENCODE_PASSWORD: 'x',
  };
  const other = await startBridge(both);
  try {
    await other.login();
    await other.watch();
    await until(() => other.state.links.hermes === 'up', 'Hermes');
    await other.act({ type: 'say', id: 'hermes', text: 'split this up', when: 'next' });
    const { input, instructions } = hermes.calls.findLast((c) => c.path === '/v1/runs').body;
    assert.equal(input, 'split this up', 'what you wrote stays as it is');
    assert.match(instructions, /propose the jobs in your answer/);
  } finally {
    await other.stop();
  }
});
test('Hermes can be pointed at another model server, once that works', async () => {
  const saved = () => hermes.calls.filter((c) => ['/api/model/set', '/api/config'].includes(c.path));
  const move = async (a) =>
    (await booth.act({ type: 'move', url: '10.0.0.5:8085', key: 'right-key', reads: 64000, ...a })).text;
  await booth.act({ type: 'place', place: 'hermes', model: { provider: 'custom', id: 'gemma4:31b' } });
  await until(() => booth.state.places.hermes, 'the choice');
  await assert.rejects(move({ key: 'wrong-key' }), /Nothing was changed.*rejected the API key/);
  await assert.rejects(move({ url: 'http://gone:1/v1' }), /can't reach gone:1/);
  await assert.rejects(move({ url: 'http://many:1/v1' }), /more than one.*a, b/);
  await assert.rejects(move({ url: 'http://many:1/v1', model: 'c' }), /c is not there.*a, b/);
  await assert.rejects(move({ reads: 32000 }), /at least 64000/);
  await assert.rejects(move({ url: 'file:///etc/passwd' }), /address/);
  assert.deepEqual(saved(), [], 'nothing was saved');
  assert.ok(booth.state.places.hermes);
  assert.equal(await move({}), 'Hermes uses qwen4 from 10.0.0.5:8085 now.');
  const [set, context] = saved();
  assert.deepEqual(
    [set.body.scope, set.body.provider, set.body.model, set.body.base_url, set.body.api_key],
    ['main', 'custom', 'qwen4', 'http://10.0.0.5:8085/v1', 'right-key'],
  );
  assert.deepEqual([context.method, context.body], ['PUT', { config: { model_context_length: 64000 } }]);
  await until(() => !booth.state.places.hermes, 'the old choice to go');
  assert.match(await move({ url: 'http://many:1/v1', model: 'b' }), /uses b from many:1/);
  assert.ok(!/(right|wrong)-key/.test(booth.output()), 'keys are not logged');
});
test('without its settings service, Hermes stays where it is', async () => {
  const other = await startBridge({ HERMES_URL: hermes.url, HERMES_KEY: 'stub-key' });
  try {
    await other.login();
    assert.equal((await (await other.get('/api/models')).json()).movable, false);
    await assert.rejects(other.act({ type: 'move', url: 'x:1', key: 'k', reads: 64000 }), /HERMES_SETTINGS_URL/);
  } finally {
    await other.stop();
  }
});
test('an earlier conversation can be deleted, with all its parts', async () => {
  const forget = async (talk) => {
    const r = await booth.post('/api/act', { type: 'forget', id: 'hermes', talk });
    return [r.status, (await r.json()).error];
  };
  const listed = async () => (await (await booth.get('/api/talks')).json()).talks.map((t) => t.id);
  const gone = () => hermes.calls.filter((c) => c.method === 'DELETE').map((c) => c.path.split('/').at(-1));
  await booth.act({ type: 'continue', id: 'hermes', talk: 'booth-old' });
  const all = await listed();
  assert.ok(all.includes('booth-long') && all.includes('booth-old'));
  for (const id of ['cli-1', '20260901_shrunk', '../booth-long', '']) assert.equal((await forget(id))[0], 400, id);
  assert.match((await forget('booth-old'))[1], /You are in this conversation now/);
  await say('wait here');
  await me('working');
  assert.match((await forget('booth-long'))[1], /still working/);
  await booth.act({ type: 'stop', id: 'hermes' });
  await me('idle');
  assert.deepEqual(gone(), []);
  for (const [status, why] of [
    [409, /still busy with that/],
    [405, /too old to delete/],
    [200, /did not delete/],
  ]) {
    hermes.mood.keeps = status;
    const [code, error] = await forget('booth-long');
    assert.equal(code, 409);
    assert.match(error, why);
  }
  hermes.mood.keeps = 0;
  const before = gone().length;
  assert.deepEqual(await forget('booth-long'), [200, undefined]);
  assert.deepEqual(gone().slice(before), ['20260901_shrunk', 'booth-long']);
  assert.deepEqual(
    await listed(),
    all.filter((id) => id !== 'booth-long'),
    'the others stay',
  );
  assert.equal((await forget('booth-long'))[0], 200, 'it is gone already');
  await say('still here');
  await until(async () => (await last()) === 'All done.', 'the answer');
});
