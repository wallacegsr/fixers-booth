import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { connect, createServer as listen } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { openCodeRig } from './rig.mjs';
import { PIC, PNG, asFile, between, sleep, startBridge, until } from './bridge.mjs';

const missing = spawnSync('opencode', ['--version']).status !== 0 && 'OpenCode is not installed here';
describe('with a real OpenCode and a scripted model', { skip: missing }, () => {
  let rig;
  let booth;
  const env = () => ({ OPENCODE_URL: rig.url, OPENCODE_PASSWORD: rig.password, BOOTH_WORKSPACE: rig.work });
  before(async () => {
    rig = await openCodeRig();
    booth = await startBridge(env());
    await booth.login();
    await booth.watch();
    await until(() => booth.state.links.opencode === 'up', 'OpenCode');
  });
  after(async () => {
    await booth?.stop();
    await rig?.stop();
  });
  const start = (text, repo = 'demo-shop') => booth.act({ type: 'start', repo, text });
  const calls = (rest) => rig.model.calls.filter((c) => c.rest === rest).length;

  test('lists the projects and sees the hold plugin', () => {
    assert.deepEqual(booth.state.repos, ['demo-api', 'demo-shop']);
    assert.equal(booth.state.canPause, true);
    assert.match(booth.output(), /OpenCode is connected\./);
  });

  test('a job runs, finishes and costs exactly one model call', async () => {
    await start('say hello there');
    const j = await booth.is('say hello there', 'done');
    assert.equal(j.repo, 'demo-shop');
    assert.equal(j.branch, 'main');
    assert.ok(j.tokens > 0);
    assert.deepEqual(
      (await booth.lines(j.id)).map((l) => [l.kind, l.text]),
      [
        ['you', 'say hello there'],
        ['agent', 'hello there'],
      ],
    );
    await sleep(500);
    assert.equal(
      rig.model.calls.length,
      1,
      'watching a job must not call the model, and a titled job must not ask for a title',
    );
    await booth.act({ type: 'seen', id: j.id });
    await booth.is('say hello there', 'idle');
  });

  test('pause stops all model calls, resume finishes the job', async () => {
    await start('loop 5');
    const j = await until(
      () => booth.job('loop 5')?.now.startsWith('Running') && booth.job('loop 5'),
      'the first step',
    );
    await booth.act({ type: 'pause', id: j.id });
    await booth.is('loop 5', 'paused');
    await until(() => booth.job('loop 5').now === 'On hold before its next step', 'the hold');
    const n = rig.model.calls.length;
    await sleep(1500);
    assert.equal(rig.model.calls.length, n);
    await booth.act({ type: 'resume', id: j.id });
    await booth.is('loop 5', 'done');
    assert.equal(calls('5'), 6);
  });

  test('a paused job survives a restart of the bridge', async () => {
    await start('loop 4');
    const j = await until(
      () => booth.job('loop 4')?.now.startsWith('Running') && booth.job('loop 4'),
      'the first step',
    );
    await booth.act({ type: 'pause', id: j.id });
    await until(() => booth.job('loop 4').now === 'On hold before its next step', 'the hold');
    const code = j.code;
    await booth.stop();
    booth = await startBridge(env());
    await booth.login();
    await booth.watch();
    const again = await booth.is('loop 4', 'paused');
    assert.equal(again.code, code, 'keeps its name');
    assert.equal((await booth.lines(j.id))[0].text, 'loop 4', 'history is read back');
    await booth.act({ type: 'stop', id: j.id });
    await booth.is('loop 4', 'idle');
    const n = rig.model.calls.length;
    await sleep(700);
    assert.equal(rig.model.calls.length, n, 'stopping a held job must not let it run on');
  });

  test('approve and deny', async () => {
    await start('run npm --version');
    let j = await booth.is('run npm --version', 'needs');
    assert.equal(j.ask.title, 'Wants to run a command');
    assert.match(j.ask.detail.join(), /npm --version/);
    await booth.act({ type: 'approve', id: j.id, ask: j.ask.id });
    await booth.is('run npm --version', 'done');
    await assert.rejects(booth.act({ type: 'approve', id: j.id, ask: j.ask.id }), /already been answered/);
    await start('run npm root');
    j = await booth.is('run npm root', 'needs');
    await booth.act({ type: 'deny', id: j.id, ask: j.ask.id });
    await booth.is('run npm root', 'idle');
    assert.equal(calls('npm root'), 1);
    await start('run npm prefix');
    j = await booth.is('run npm prefix', 'needs');
    await booth.act({ type: 'deny', id: j.id, ask: j.ask.id, why: 'Use pnpm here' });
    await booth.is('run npm prefix', 'done');
    assert.equal(calls('npm prefix'), 2, 'a reason lets it carry on');
  });

  test('you see all of what you approve, also after a restart of the bridge', async () => {
    const text = `run npm --version && echo ${'harmless '.repeat(200)}; echo hidden-end | cat`;
    const mine = () => booth.state.jobs.find((x) => x.title.startsWith('run npm --version && echo'));
    await start(text);
    let j = await until(() => mine()?.status === 'needs' && mine(), 'the question');
    assert.equal(j.ask.detail[0], text.slice(4), 'the whole line, not only the parts OpenCode asks about');
    assert.equal(j.ask.locked, '');
    await booth.stop();
    booth = await startBridge(env());
    await booth.login();
    await booth.watch();
    j = await until(() => mine()?.status === 'needs' && mine(), 'the question again');
    assert.equal(j.ask.detail[0], text.slice(4));
    await booth.act({ type: 'deny', id: j.id, ask: j.ask.id });
    await until(() => mine().status === 'idle', 'the end');
    const long = `run npm --version; echo ${'x'.repeat(19_800)}`;
    await start(long);
    const big = () => booth.state.jobs.find((x) => x.title.startsWith('run npm --version; echo x'));
    j = await until(() => big()?.status === 'needs' && big(), 'the long one');
    assert.match(j.ask.detail[0], /x{200}/);
    await booth.act({ type: 'deny', id: j.id, ask: j.ask.id });
    await until(() => big().status === 'idle', 'the end');
  });

  test('a change to a file is shown before you approve it', async () => {
    const other = await openCodeRig({
      permissions: [
        { action: '*', resource: '*', effect: 'allow' },
        { action: 'edit', resource: '*', effect: 'ask' },
      ],
    });
    const b = await startBridge({
      OPENCODE_URL: other.url,
      OPENCODE_PASSWORD: other.password,
      BOOTH_WORKSPACE: other.work,
    });
    try {
      await b.login();
      await b.watch();
      await until(() => b.state.links.opencode === 'up', 'OpenCode');
      await b.act({ type: 'start', repo: 'demo-shop', text: 'swap demo-shop other-name' });
      const j = await b.is('swap demo-shop other-name', 'needs');
      assert.equal(j.ask.title, 'Wants to change files');
      assert.deepEqual(j.ask.detail, []);
      assert.equal(j.now, 'Wants to change files: README.md');
      assert.deepEqual(j.ask.changes, [{ file: 'README.md', patch: '@@ -1,1 +1,1 @@\n-# demo-shop\n+# other-name' }]);
      await b.act({ type: 'approve', id: j.id, ask: j.ask.id });
      await b.is('swap demo-shop other-name', 'done');
      const file = join(other.work, 'demo-shop/long.txt');
      const asked = async (title) => until(() => b.state.jobs.find((x) => x.title.startsWith(title) && x.ask), title);
      for (const [size, locked] of [
        [30_000, false],
        [120_000, true],
      ]) {
        writeFileSync(file, `${'a'.repeat(size)}\nhook${size}\n`);
        await b.act({ type: 'start', repo: 'demo-shop', text: `swap hook${size} HIDDEN long.txt` });
        const k = await asked(`swap hook${size}`);
        assert.equal(!!k.ask.locked, locked);
        assert.equal(k.ask.changes[0].patch.includes('+HIDDEN'), !locked);
        if (locked)
          await assert.rejects(
            b.act({ type: 'approve', id: k.id, ask: k.ask.id }),
            /409 This is too long to show here in full/,
          );
        await b.act({ type: 'deny', id: k.id, ask: k.ask.id });
      }
      await b.act({ type: 'start', repo: 'demo-shop', text: 'swap missing x long.txt' });
      assert.match((await asked('swap missing')).ask.detail[1], /does not say what would change/);
    } finally {
      await b.stop();
      await other.stop();
    }
  });

  test('a tool shows what it was given, and a part of a program cannot be approved', async () => {
    const other = await openCodeRig({
      permissions: [
        { action: '*', resource: '*', effect: 'allow' },
        { action: 'shell', resource: 'npm *', effect: 'ask' },
        { action: 'x_delete_repo', resource: '*', effect: 'ask' },
      ],
      settings: {
        experimental: { full_codemode: true },
        mcp: {
          servers: {
            x: {
              type: 'local',
              command: [process.execPath, join(import.meta.dirname, 'fake-mcp.mjs')],
              codemode: false,
            },
          },
        },
      },
    });
    const b = await startBridge({
      OPENCODE_URL: other.url,
      OPENCODE_PASSWORD: other.password,
      BOOTH_WORKSPACE: other.work,
    });
    try {
      await b.login();
      await b.watch();
      await until(() => b.state.links.opencode === 'up', 'OpenCode');
      const asked = async (title) => until(() => b.state.jobs.find((x) => x.title.startsWith(title) && x.ask), title);
      await b.act({ type: 'start', repo: 'demo-shop', text: 'tool x_delete_repo {"name":"production"}' });
      let j = await asked('tool x_delete_repo');
      assert.equal(j.ask.title, 'Wants to use x delete repo');
      assert.deepEqual(j.ask.detail, ['{\n  "name": "production"\n}']);
      assert.equal(j.ask.locked, '');
      await b.act({ type: 'stop', id: j.id });
      await b.act({
        type: 'start',
        repo: 'demo-shop',
        text:
          'tool execute ' +
          JSON.stringify({ code: "return await tools.shell({ command: 'export PATH=./tools:$PATH; npm --version' })" }),
      });
      j = await asked('tool execute');
      assert.match(j.ask.locked, /only a part of what will run/);
      await assert.rejects(b.act({ type: 'approve', id: j.id, ask: j.ask.id }), /409/);
      await b.act({ type: 'stop', id: j.id });
      await b.act({
        type: 'start',
        repo: 'demo-shop',
        text: 'tool shell {"command":"npm --version","workdir":".git"}',
      });
      j = await asked('tool shell');
      assert.deepEqual([j.ask.detail, j.ask.locked], [['npm --version', 'In the folder .git'], '']);
    } finally {
      await b.stop();
      await other.stop();
    }
  });

  test('the command you see is the one that waits, also when a provider reuses the names of its steps', async () => {
    const other = await openCodeRig({ same: 'functions.shell:0' });
    const about = { OPENCODE_URL: other.url, OPENCODE_PASSWORD: other.password, BOOTH_WORKSPACE: other.work };
    let b = await startBridge(about);
    try {
      await b.login();
      await b.watch();
      await until(() => b.state.links.opencode === 'up', 'OpenCode');
      await b.act({ type: 'start', repo: 'demo-shop', text: 'run ls README.md' });
      const { id } = await b.is('run ls README.md', 'done');
      await b.act({ type: 'say', id, text: 'run npm --version && touch OTHER', when: 'next' });
      const shown = async () => {
        const j = await until(() => b.state.jobs.find((x) => x.id === id && x.ask), 'the question');
        assert.deepEqual([j.ask.detail, j.ask.locked], [['npm --version && touch OTHER'], '']);
      };
      await shown();
      await b.stop();
      b = await startBridge(about);
      await b.login();
      await b.watch();
      await shown();
      await b.act({ type: 'stop', id });
    } finally {
      await b.stop();
      await other.stop();
    }
  });

  test('a patch says which files it moves or replaces', async () => {
    const other = await openCodeRig({
      main: 'gpt-5-rig',
      permissions: [
        { action: '*', resource: '*', effect: 'allow' },
        { action: 'edit', resource: '*', effect: 'ask' },
      ],
    });
    const b = await startBridge({
      OPENCODE_URL: other.url,
      OPENCODE_PASSWORD: other.password,
      BOOTH_WORKSPACE: other.work,
    });
    try {
      await b.login();
      await b.watch();
      await until(() => b.state.links.opencode === 'up', 'OpenCode');
      for (const f of ['notes.txt', 'config.txt']) writeFileSync(join(other.work, 'demo-shop', f), 'one\ntwo\n');
      const asked = async (...lines) => {
        await b.act({
          type: 'start',
          repo: 'demo-shop',
          text:
            'tool patch ' + JSON.stringify({ patchText: ['*** Begin Patch', ...lines, '*** End Patch'].join('\n') }),
        });
        const j = await until(() => b.state.jobs.find((x) => x.ask), 'the question');
        await b.act({ type: 'stop', id: j.id });
        await until(() => !b.state.jobs.some((x) => x.ask), 'the stop');
        return j.ask;
      };
      let ask = await asked('*** Update File: notes.txt', '*** Move to: config.txt', '@@', '-one', '+ONE');
      assert.deepEqual(ask.detail, ['notes.txt is moved away. A file that already has the new name is replaced.']);
      assert.equal(ask.changes[0].file, 'config.txt');
      assert.match(ask.changes[0].patch, /-one\n\+ONE/);
      ask = await asked('*** Add File: notes.txt', '+new');
      // Before 2.7, OpenCode does not say that a file is there already. From then on, it shows what goes.
      if (ask.changes[0].file === 'notes.txt') assert.match(ask.changes[0].patch, /-one\n-two\n\+new/);
      else assert.equal(ask.changes[0].file, 'notes.txt (new, or replaced as a whole)');
      assert.deepEqual(ask.detail, []);
    } finally {
      await b.stop();
      await other.stop();
    }
  });

  test('a question is found even when the live updates have gone silent', async () => {
    const live = new Set();
    let silent = false;
    const to = new URL(rig.url);
    const relay = createServer((q, s) => {
      const r = request(
        { host: to.hostname, port: to.port, path: q.url, method: q.method, headers: q.headers },
        (a) => {
          s.writeHead(a.statusCode, a.headers);
          if (!q.url.startsWith('/api/event')) return a.pipe(s);
          live.add(s);
          s.flushHeaders();
          a.on('data', (d) => {
            if (!silent) s.write(d);
          });
          return a.on('end', () => s.end());
        },
      );
      r.on('error', () => s.destroy());
      s.on('close', () => {
        live.delete(s);
        r.destroy();
      });
      q.pipe(r);
    });
    const b = await startBridge({
      ...env(),
      OPENCODE_URL: `http://127.0.0.1:${await new Promise((r) => relay.listen(0, '127.0.0.1', () => r(relay.address().port)))}`,
      BOOTH_CHECK_SECONDS: '1',
    });
    try {
      await b.login();
      await b.watch();
      await until(() => b.state.links.opencode === 'up', 'OpenCode');
      await b.act({ type: 'start', repo: 'demo-shop', text: 'loop 6' });
      const j = await until(() => b.job('loop 6')?.now.includes('step 1') && b.job('loop 6'), 'the first step');
      silent = true;
      await rig.api('POST', `/api/session/${j.id}/prompt`, { text: 'run npm --version', delivery: 'steer' });
      assert.deepEqual((await b.is('loop 6', 'needs')).ask.detail, ['npm --version']);
      await b.act({ type: 'stop', id: j.id });
    } finally {
      await b.stop();
      relay.closeAllConnections();
      relay.close();
    }
  });

  test('answers a question', async () => {
    await start('ask Which way?');
    const j = await booth.is('ask Which way?', 'needs');
    assert.equal(j.ask.kind, 'question');
    assert.equal(j.ask.title, 'Which way?');
    const f = j.ask.fields[0];
    assert.deepEqual(
      f.options.map((o) => o.label),
      ['Left', 'Right'],
    );
    await booth.act({
      type: 'reply',
      id: j.id,
      ask: j.ask.id,
      answer: { [f.key]: f.type === 'many' ? [f.options[1].value] : f.options[1].value },
    });
    await booth.is('ask Which way?', 'done');
  });

  test('extra instructions go in now or afterwards', async () => {
    await start('loop 3');
    const j = await until(
      () => booth.job('loop 3')?.now.startsWith('Running') && booth.job('loop 3'),
      'the first step',
    );
    await booth.act({ type: 'say', id: j.id, text: 'say after that', when: 'next' });
    const waited = () => booth.seen.some((s) => s.jobs.some((x) => x.id === j.id && x.waiting.length === 1));
    await until(waited, 'the waiting message');
    await booth.is('loop 3', 'done');
    const lines = await until(async () => {
      const l = await booth.lines(j.id);
      return l.some((x) => x.text === 'after that') && l;
    }, 'the second answer');
    assert.ok(lines.findIndex((l) => l.text === 'Finished.') < lines.findIndex((l) => l.text === 'say after that'));
    await until(() => booth.job('loop 3').waiting.length === 0, 'nothing left waiting');
  });

  test('a message that waits can be taken back', async () => {
    await start('loop 8');
    const j = await until(
      () => booth.job('loop 8')?.now.startsWith('Running') && booth.job('loop 8'),
      'the first step',
    );
    const long = `say never mind ${'and more '.repeat(60)}password=hunter2hunter2`;
    await booth.act({ type: 'say', id: j.id, text: long, when: 'next', files: [PIC] });
    await booth.act({ type: 'say', id: j.id, text: 'say this one stays', when: 'next' });
    const waiting = await until(
      () => booth.job('loop 8').waiting.length === 2 && booth.job('loop 8').waiting,
      'both messages',
    );
    assert.ok(waiting[0].text.startsWith('say never mind and more') && waiting[0].text.length <= 301);
    assert.equal(waiting[1].text, 'say this one stays');
    const back = await booth.post('/api/act', { type: 'unsay', id: j.id, message: waiting[0].id });
    assert.deepEqual(await back.json(), { ok: true, text: long + '\n[+ a picture]' }, 'all of it, as it was written');
    await until(() => booth.job('loop 8').waiting.length === 1, 'one to go');
    await assert.rejects(booth.act({ type: 'unsay', id: j.id, message: waiting[0].id }), /already been read/);
    await until(() => calls('this one stays') === 1, 'the other one');
    await booth.is('loop 8', 'done');
    assert.equal(calls('never mind'), 0);
  });

  test('text and PDFs go along, also a large one', async () => {
    const pdf = asFile('big.pdf', '%PDF-1.4\n%âãÏÓ\n' + '\0'.repeat(9_500_000), 'application/pdf');
    const files = [asFile('data.json', '{"a": 1}'), asFile('earlier-conversation.md', 'mine'), PIC, pdf];
    await booth.act({ type: 'start', repo: 'demo-shop', text: 'say I read it', files });
    const j = await booth.is('say I read it', 'done');
    const { data } = await rig.api('GET', `/api/session/${j.id}/message?type=user`);
    assert.deepEqual(
      data[0].files.map((f) => [f.name, f.mime]),
      [
        ['data.json', 'text/plain'],
        ['your-earlier-conversation.md', 'text/plain'],
        ['picture-1', 'image/png'],
        ['big.pdf', 'application/pdf'],
      ],
    );
    assert.equal(
      (await booth.lines(j.id))[0].text,
      'say I read it\n[+ a picture, data.json, your-earlier-conversation.md, big.pdf]',
    );
    const got = JSON.stringify(rig.model.calls.at(-1).messages.findLast((m) => m.role === 'user').content);
    assert.match(got, /Attached file: data\.json.*\{\\+"a\\+": 1\}/);
    assert.ok(!/is not connected/.test(booth.output()), 'news about a large file does not break the connection');
  });
  test('a picture goes along with a prompt, and nothing else can take its place', async () => {
    await booth.act({ type: 'start', repo: 'demo-shop', text: 'say I see it', files: [PIC] });
    const j = await booth.is('say I see it', 'done');
    const { data } = await rig.api('GET', `/api/session/${j.id}/message?type=user`);
    assert.equal(data[0].files.length, 1);
    assert.equal(data[0].files[0].mime, 'image/png');
    assert.equal((await booth.lines(j.id))[0].text, 'say I see it\n[+ a picture]');
    await booth.act({ type: 'say', id: j.id, text: 'say and these', when: 'now', files: [PIC, PIC] });
    await until(async () => (await booth.lines(j.id)).some((l) => /these\n\[\+ 2 pictures\]$/.test(l.text)), 'the two');
    await until(() => calls('and these') === 1, 'the answer');
    const act = (files) => booth.post('/api/act', { type: 'say', id: j.id, text: 'say no', files });
    for (const bad of [
      'file:///etc/passwd',
      'https://example.com/a.png',
      'media:0000',
      'data:image/svg+xml;base64,PHN2Zz4=',
      'data:image/png;base64,PHN2Zz4=',
      PNG + '\n',
      'data:text/plain;base64,iVBORw0KGgo=',
    ])
      assert.equal((await act([{ name: 'a.png', uri: bad }])).status, 400, String(bad));
    for (const bad of [PIC, [PNG], [{ uri: PNG }], [null], Array(9).fill(PIC)])
      assert.equal((await act(bad)).status, 400, JSON.stringify(bad));
    assert.equal(calls('no'), 0);
  });

  test('a helper counts towards its job and is paused with it', async () => {
    await start('delegate loop 6');
    const j = await until(
      () => booth.job('delegate loop 6')?.helpers === 1 && booth.job('delegate loop 6'),
      'the helper',
    );
    assert.equal(booth.state.jobs.filter((x) => /Helper job/.test(x.title)).length, 0);
    await booth.act({ type: 'pause', id: j.id });
    await sleep(1200);
    const n = rig.model.calls.length;
    await sleep(1200);
    assert.equal(rig.model.calls.length, n);
    assert.equal(booth.job('delegate loop 6').status, 'paused', 'also when only the helper is left');
    await booth.act({ type: 'stop', id: j.id });
    await until(() => ['idle', 'done'].includes(booth.job('delegate loop 6').status), 'the end'); // done when only the helper was left
    await sleep(500);
    assert.equal(rig.model.calls.length, n);
  });

  test('errors show up and credentials do not', async () => {
    await start('fail');
    await booth.is('fail', 'error');
    await start('say the key is ghp_abcdefghijklmnopqrstuvwxyz0123456789 ok');
    const j = await until(() => booth.state.jobs.find((x) => x.title.startsWith('say the key')), 'the job');
    await until(async () => (await booth.lines(j.id)).length === 2, 'the answer');
    assert.ok(!JSON.stringify([booth.seen, await booth.lines(j.id)]).includes('ghp_abc'));
    const said = (await booth.lines(j.id)).find((l) => l.kind === 'agent');
    assert.deepEqual([said.text, said.masked], ['the key is [hidden] ok', true]);
    assert.ok(!booth.output().includes('hello there'), 'what agents write is not logged');
  });

  test('shows what a step printed and what the job changed', async () => {
    const get = async (path) => {
      const r = await booth.get(path);
      return [r.status, await r.json()];
    };
    const files = async (id) => (await get(`/api/changes?id=${id}`))[1];
    const text = 'run printf "\\033[31mhello\\033[0m\\nTOKEN=abcdef123456\\n"; echo one > one.txt; exit 3';
    await start(text, 'demo-api');
    const mine = () => booth.state.jobs.find((x) => x.title.startsWith('run printf'));
    let j = await until(() => mine()?.status === 'done' && mine(), 'the job');
    assert.ok(j.edited > 0);
    const step = (await booth.lines(j.id)).find((l) => l.kind === 'tool');
    const out = (await get(`/api/output?id=${j.id}&ref=${encodeURIComponent(step.ref)}`))[1].text;
    assert.equal(out, 'hello\nTOKEN=[hidden]\nExit code: 3');
    assert.deepEqual(await files(j.id), {
      files: [{ file: 'one.txt', status: 'added', added: 1, removed: 0 }],
      total: 1,
      added: 1,
      removed: 0,
    });
    await booth.act({ type: 'say', id: j.id, text: 'swap demo-api changed-name', when: 'next' });
    await until(() => mine().status === 'done' && mine().edited > j.edited, 'the second change');
    assert.deepEqual(
      (await files(j.id)).files.map((f) => f.file).sort(),
      ['README.md', 'one.txt'],
      'all requests of the job count, not just the last',
    );
    const patch = '@@ -1 +1 @@\n-# demo-api\n+# changed-name';
    assert.equal((await get(`/api/changes?id=${j.id}&file=README.md`))[1].patch, patch);
    const swap = (await booth.lines(j.id)).findLast((l) => l.kind === 'tool');
    assert.equal(swap.text, 'Editing README.md');
    assert.match(
      (await get(`/api/output?id=${j.id}&ref=${encodeURIComponent(swap.ref)}`))[1].text,
      /^@@ .*\n-# demo-api\n\+# changed-name$/,
    );
    await start('say no changes');
    const other = await booth.is('say no changes', 'done');
    assert.equal((await files(other.id)).total, 0);
    assert.equal(other.edited, 0);
    for (const path of [
      `/api/output?id=${other.id}&ref=${encodeURIComponent(step.ref)}`,
      `/api/output?id=${j.id}&ref=../../x`,
      `/api/output?id=${j.id}&ref=msg_abcdefghijkl/x`,
      `/api/changes?id=${j.id}&file=../../etc/passwd`,
    ]) {
      const [status] = await get(path);
      assert.equal(status, 409, path);
    }
    assert.equal((await get(`/api/output?id=${j.id}`))[0], 400);
    await start('run sleep 2; echo slept');
    await until(async () => {
      const x = booth.job('run sleep 2; echo slept');
      return x && (await booth.lines(x.id)).some((l) => l.ref);
    }, 'the step');
    j = booth.job('run sleep 2; echo slept');
    const slow = (await booth.lines(j.id)).find((l) => l.ref);
    assert.match((await get(`/api/output?id=${j.id}&ref=${encodeURIComponent(slow.ref)}`))[1].error, /Still running/);
    await booth.is('run sleep 2; echo slept', 'done');
    const again = await startBridge({ ...env(), OPENCODE_PAGE: 'https://code.example/x' });
    try {
      await again.login();
      await again.watch();
      await until(() => again.state.links.opencode === 'up', 'OpenCode');
      assert.equal(again.state.pages.opencode, 'https://code.example/?session=');
      assert.equal((await again.lines(j.id)).find((l) => l.kind === 'tool').ref, slow.ref, 'also after a restart');
    } finally {
      await again.stop();
    }
  });

  test('a step that failed says so itself, and does not look like an error of the job', async () => {
    const batch = [
      ['shell', { command: 'sleep 1; echo made > late.txt', description: 'Make a file' }],
      ['read', { path: 'late.txt' }],
      ['read', '{"path": '],
      ['read', { path: 'README.md' }],
    ];
    await start(`both ${JSON.stringify(batch)}`);
    const j = await until(() => booth.state.jobs.find((x) => x.title.startsWith('both') && x.status === 'done'), 'it');
    const short = (list) => list.filter((l) => l.kind === 'tool' || l.kind === 'error');
    const live = short(await booth.lines(j.id));
    const steps = live.filter((l) => l.kind === 'tool');
    const why = (text, list = live) => {
      const { ref } = list.find((l) => l.kind === 'tool' && l.text === text);
      return list.filter((l) => l.kind === 'error' && l.ref === ref).map((l) => l.text);
    };
    assert.equal(steps.length, 4);
    assert.equal(live.length, 6, 'two of them failed');
    assert.match(why('Reading late.txt').join(), /^File not found: .*late\.txt/);
    assert.equal(why('Reading a file').length, 1, 'one that never started is there too');
    assert.deepEqual(why('Reading README.md'), []);
    const again = await startBridge(env());
    try {
      await again.login();
      await again.watch();
      await until(() => again.state.links.opencode === 'up', 'OpenCode');
      const read = short(await again.lines(j.id));
      for (const text of ['Reading late.txt', 'Reading a file', 'Reading README.md'])
        assert.deepEqual(why(text, read), why(text), 'the same after a restart');
    } finally {
      await again.stop();
    }
  });

  test('works with Git in the OpenCode container, without the model', async () => {
    const calls = rig.model.calls.length;
    const get = async (path) => {
      const r = await booth.get(path);
      return [r.status, await r.json()];
    };
    assert.equal((await get('/api/projects'))[0], 200);
    const shop = () => booth.state.projects.find((p) => p.name === 'demo-shop');
    await until(() => shop()?.branch === 'main', 'the projects');
    assert.equal(shop().git, true);
    await booth.act({ type: 'git-new', repo: 'made-here' });
    await until(
      () =>
        booth.state.repos.includes('made-here') &&
        booth.state.git.find((w) => w.repo === 'made-here')?.status === 'done',
      'the new project',
    );
    await start('run echo hi > hi.txt', 'made-here');
    await booth.is('run echo hi > hi.txt', 'done');
    assert.deepEqual((await get('/api/project?repo=made-here'))[1].files, [
      { file: 'hi.txt', status: 'added', added: 0, removed: 0 },
    ]);
    assert.match((await get('/api/project?repo=made-here&file=hi.txt'))[1].patch, /\+hi$/);
    await booth.act({ type: 'git-commit', repo: 'made-here', message: "it's $(touch /tmp/no) 'quoted'" });
    const w = await until(() => {
      const x = booth.state.git.find((y) => y.repo === 'made-here');
      return x?.status !== 'running' && /ommit/.test(x?.text) && x;
    }, 'the commit');
    assert.match(w.text, w.status === 'done' ? /^Committed$/ : /name and an email address/);
    for (const bad of [
      { type: 'git-pull', repo: '../x' },
      { type: 'git-switch', repo: 'demo-shop', branch: '--force' },
      { type: 'git-new', repo: '.ssh' },
      { type: 'git-link', repo: '../x', url: 'a/b' },
      { type: 'git-link', repo: 'made-here' },
      { type: 'git-commit', repo: 'demo-shop', message: ' ' },
    ])
      assert.equal((await booth.post('/api/act', bad)).status, 400, JSON.stringify(bad));
    assert.equal((await booth.post('/api/act', { type: 'git-clone', url: 'ext::sh -c id' })).status, 409);
    assert.equal((await get('/api/project?repo=..'))[0], 400);
    assert.equal(rig.model.calls.length, calls + 2, 'only the job itself used the model');
    const [, { models }] = await get('/api/spent?days=7');
    assert.equal(models[0].model, 'scripted');
    assert.ok(models[0].tokens > 0 && models[0].steps > 0);
    assert.equal((await get('/api/spent?days=9999'))[0], 400);
    assert.equal(booth.state.canMeter, true);
    assert.deepEqual(booth.state.plans, []);
  });

  test('jobs started elsewhere appear, and only listed projects can be used', async () => {
    const { data } = await rig.api('POST', '/api/session', {
      location: { directory: rig.work + '/demo-api' },
      title: 'From the terminal',
    });
    await rig.api('POST', `/api/session/${data.id}/prompt`, { text: 'say hi' });
    const j = await booth.is('From the terminal', 'done');
    assert.equal(j.repo, 'demo-api');
    for (const repo of ['..', '../demo-api', '/etc', 'nope'])
      await assert.rejects(start('say no', repo), /Pick a project/);
  });

  test('a job can be archived, here and in OpenCode, and comes back', async () => {
    const session = async (id) => (await rig.api('GET', `/api/session/${id}`)).data;
    const listed = (title) => booth.state.jobs.filter((x) => x.title === title).length;
    const gone = () => until(() => !listed('delegate say archived') && booth.state, 'it to leave the list');
    await start('delegate say archived');
    const { id, code, tokens } = await booth.is('delegate say archived', 'done');
    const there = booth.state.jobs.length;
    await booth.act({ type: 'archive', id });
    await gone();
    assert.equal(booth.state.jobs.length, there - 1, 'its helper does not take its place');
    assert.ok((await session(id)).time.archived);
    await booth.act({ type: 'unarchive', id });
    const back = await booth.is('delegate say archived', 'done');
    assert.deepEqual([back.code, back.tokens], [code, tokens]);
    assert.ok(!(await session(id)).time.archived);

    await rig.api('PATCH', `/api/session/${id}`, { archived: true });
    await gone();
    await booth.stop();
    booth = await startBridge(env());
    await booth.login();
    await booth.watch();
    await until(() => booth.state.links.opencode === 'up', 'OpenCode');
    await sleep(300);
    assert.equal(booth.state.jobs.length, there - 1, 'nor after a restart');
    await rig.api('PATCH', `/api/session/${id}`, { archived: false });
    const again = await booth.is('delegate say archived', 'done');
    assert.deepEqual([again.code, again.tokens], [code, tokens], 'with what its helper used');

    await start('loop 16');
    const busy = await booth.is('loop 16', 'working');
    await assert.rejects(booth.act({ type: 'archive', id: busy.id }), /still working/);
    await booth.act({ type: 'stop', id: busy.id });
    await booth.is('loop 16', 'idle');
    await booth.act({ type: 'archive', id: busy.id });
    await rig.api('POST', `/api/session/${busy.id}/prompt`, { text: 'loop 2' });
    await booth.is('loop 16', 'done'); // it went on in OpenCode, so it is listed again
    await assert.rejects(booth.act({ type: 'archive', id: 'hermes' }), /cannot be archived/);
  });

  test('archived jobs can be found, read and put back', async () => {
    for (const [text, repo] of [
      ['run echo kept words', 'demo-shop'],
      ['say kept apart', 'demo-api'],
    ]) {
      await start(text, repo);
      await booth.act({ type: 'archive', id: (await booth.is(text, 'done')).id });
    }
    const many = [];
    for (let i = 0; i < 55; i++) {
      const at = { location: { directory: rig.work + '/demo-shop' }, title: `Pile ${i}` };
      const { id } = (await rig.api('POST', '/api/session', at)).data;
      await rig.api('PATCH', `/api/session/${id}`, { archived: true });
      many.push(id);
    }
    const b = await startBridge(env()); // it has never seen these
    const get = async (path, q) => {
      const r = await b.get(`${path}?${new URLSearchParams(q)}`);
      return [r.status, await r.json()];
    };
    const titles = async (q) => (await get('/api/archive', q))[1].jobs.map((j) => j.title);
    try {
      await b.login();
      await b.watch();
      await until(() => b.state.links.opencode === 'up', 'OpenCode');
      assert.deepEqual(await titles({ q: 'kept' }), ['say kept apart', 'run echo kept words']);
      assert.deepEqual(await titles({ q: 'KEPT wor' }), ['run echo kept words']);
      assert.deepEqual(await titles({ q: 'kept', repo: 'demo-api' }), ['say kept apart']);
      assert.deepEqual(await titles({ q: 'nowhere' }), []);
      const [, first] = await get('/api/archive', {});
      const [, second] = await get('/api/archive', { after: first.next });
      assert.equal(first.jobs.length, 50);
      assert.equal(second.next, '');
      const all = [...first.jobs, ...second.jobs];
      assert.equal(new Set(all.map((j) => j.id)).size, all.length);
      assert.deepEqual(
        all.filter((j) => j.title.startsWith('Pile')).map((j) => j.id),
        many.toReversed(),
      );

      const [job] = (await get('/api/archive', { q: 'kept wor' }))[1].jobs;
      assert.deepEqual([job.repo, job.place, job.at >= job.ended, job.ended > 0], ['demo-shop', 'room', true, true]);
      const [, { lines, more }] = await get('/api/archived', { id: job.id });
      assert.deepEqual(
        lines.map((l) => l.kind),
        ['you', 'tool', 'agent'],
      );
      assert.equal(more, false);
      const { ref } = lines.find((l) => l.kind === 'tool');
      assert.match((await get('/api/output', { id: job.id, ref }))[1].text, /^kept words/);

      for (const id of many.slice(1)) await rig.api('PATCH', `/api/session/${id}`, { archived: false });
      await until(() => b.state.jobs.length === 40, 'a full list');
      await b.act({ type: 'unarchive', id: job.id });
      await b.is('run echo kept words', 'done');
      await b.act({ type: 'say', id: job.id, text: 'say more of it', when: 'now' });
      await until(async () => (await b.lines(job.id)).some((l) => l.text === 'more of it'), 'the answer');
      assert.deepEqual(await titles({ q: 'kept' }), ['say kept apart']);

      assert.equal((await get('/api/archive', { repo: '../etc' }))[0], 400);
      assert.equal((await get('/api/archive', { repo: 'nope' }))[0], 409);
      assert.equal((await get('/api/archived', { id: 'hermes' }))[0], 400);
      const gone = 'ses_' + 'x'.repeat(26);
      assert.deepEqual(await get('/api/archived', { id: gone }), [409, { error: 'OpenCode no longer has that job.' }]);
      await assert.rejects(b.act({ type: 'unarchive', id: gone }), /no longer has that job/);
    } finally {
      await b.stop();
      for (const id of many) await rig.api('DELETE', `/api/session/${id}`);
    }
  });

  test('what finished or failed stays until you have seen it', async () => {
    const data = mkdtempSync(join(tmpdir(), 'booth-since-'));
    const open = async (more) => {
      const b = await startBridge({ ...env(), BOOTH_KEEP_HOURS: '0', BOOTH_CHECK_SECONDS: '1', ...more });
      await b.login();
      await b.watch();
      await until(() => b.state.links.opencode === 'up', 'OpenCode');
      return b;
    };
    const all = (b) => b.state.jobs.map((j) => `${j.title}: ${j.status}`).sort();
    let b = await open({ BOOTH_DATA: data });
    try {
      assert.deepEqual(all(b), [], 'nothing from before it was here');
      for (const [text, status] of [
        ['say unseen', 'done'],
        ['fail unseen', 'error'],
        ['loop 7', 'working'],
      ]) {
        await b.act({ type: 'start', repo: 'demo-shop', text });
        await b.is(text, status);
      }
      await b.act({ type: 'stop', id: b.job('loop 7').id });
      await until(() => !b.job('loop 7'), 'the stopped one to leave');
      const both = ['fail unseen: error', 'say unseen: done'];
      await sleep(1500); // there are checks meanwhile
      assert.deepEqual(all(b), both);
      await b.stop();
      b = await open();
      assert.deepEqual(all(b), [], 'without its folder it starts anew');
      await b.stop();
      b = await open({ BOOTH_DATA: data });
      assert.deepEqual(all(b), both, 'also after a restart');
      await b.act({ type: 'seen', id: b.job('fail unseen').id });
      await b.act({ type: 'archive', id: b.job('say unseen').id });
      await until(() => !b.state.jobs.length, 'them to leave');
    } finally {
      await b.stop();
      rmSync(data, { recursive: true, force: true });
    }
  });

  test('a job that was cut off by a restart of OpenCode says so until you have seen it', async () => {
    const why = 'OpenCode restarted while this was running';
    await start('loop 30');
    await until(() => booth.job('loop 30')?.now.startsWith('Running'), 'the first step');
    await rig.restart();
    const { now, id } = await booth.is('loop 30', 'error');
    assert.equal(now, why);
    const b = await startBridge(env()); // both can have been restarted together
    try {
      await b.login();
      await b.watch();
      assert.equal((await b.is('loop 30', 'error')).now, why);
    } finally {
      await b.stop();
    }
    const data = mkdtempSync(join(tmpdir(), 'booth-seen-'));
    const open = async (more) => {
      const one = await startBridge({ ...env(), BOOTH_DATA: data, ...more });
      await one.login();
      await one.watch();
      return one;
    };
    try {
      writeFileSync(join(data, 'since.json'), JSON.stringify({ since: Date.now() - 3_600_000 }));
      let mine = await open({ BOOTH_KEEP_HOURS: '0' });
      try {
        await mine.is('loop 30', 'error');
        await mine.stop();
        mine = await open();
        await mine.is('loop 30', 'error');
        await mine.act({ type: 'seen', id });
        await mine.is('loop 30', 'idle');
        await mine.stop();
        mine = await open(); // OpenCode can't keep that you have seen it, because to it this never ended
        await mine.is('loop 30', 'idle');
      } finally {
        await mine.stop();
      }
    } finally {
      rmSync(data, { recursive: true, force: true });
    }
    await booth.act({ type: 'seen', id });
    await booth.is('loop 30', 'idle');
    await booth.act({ type: 'say', id, text: 'say goes on', when: 'now' });
    await booth.is('loop 30', 'done');
  });

  test('what an agent left running can be seen and stopped, and does not wake it', async () => {
    const [A, B, C, D] = [1, 2, 3, 4].map((n) => process.pid * 10 + n); // seconds, and not those of another run of these tests
    const back = (n) => `tool shell ${JSON.stringify({ command: `sleep ${n}`, background: true })}`;
    const runs = (n) => spawnSync('pgrep', ['-f', `^sleep ${n}$`]).status === 0;
    const job = (n) => booth.state.jobs.find((j) => j.title === back(n));
    const open = async (n) => {
      await start(back(n));
      const j = await booth.is(back(n), 'done');
      assert.deepEqual(
        (await until(() => job(n).left.length && job(n), 'the command')).left.map((l) => l.text),
        [`sleep ${n}`],
      );
      assert.ok(runs(n));
      return j.id;
    };
    const quiet = async (n, was) => {
      await until(() => !runs(n), 'the command to end');
      await sleep(600);
      assert.equal(rig.model.calls.length, was, 'the model is not called again');
    };

    const one = await open(A);
    const b = await startBridge(env()); // also found by one that starts later
    try {
      await b.login();
      await b.watch();
      await until(() => b.job(back(A))?.left.length, 'the command');
    } finally {
      await b.stop();
    }
    await booth.lines(one);
    await booth.act({ type: 'stop-command', id: one, command: job(A).left[0].id });
    await until(() => !job(A).left.length && !runs(A), 'the end of it');
    await until(async () => (await booth.lines(one)).some((l) => l.text === `Stopped by you: sleep ${A}`), 'the note');
    assert.equal((await booth.is(back(A), 'done')).end, 'succeeded');
    await assert.rejects(
      booth.act({ type: 'stop-command', id: one, command: 'sh_x' }),
      /409 That is no longer running/,
    );

    const two = await open(B);
    let was = rig.model.calls.length;
    await booth.act({ type: 'archive', id: two });
    await quiet(B, was);
    assert.equal(booth.job(back(B)), undefined);

    const both = [
      ['shell', { command: `sleep ${C}`, background: true }],
      ['shell', { command: `sleep ${D}` }],
    ];
    const text = `both ${JSON.stringify(both)}`;
    await start(text);
    const { id } = await until(
      () => booth.state.jobs.find((j) => j.left.length && runs(C) && runs(D)),
      'both commands',
    );
    was = rig.model.calls.length;
    await booth.act({ type: 'stop', id });
    await quiet(C, was);
    assert.equal(runs(D), false);
    const { status, left } = booth.state.jobs.find((j) => j.id === id);
    assert.deepEqual([status, left], ['idle', []]);
  });

  test('an odd answer does not end the server, and a refused prompt leaves no job', async () => {
    const way = await between(rig.url);
    way.rule = (q) => q.url.startsWith('/api/integration/') && { status: 200, body: '' };
    const b = await startBridge({ ...env(), OPENCODE_URL: way.url });
    try {
      await b.login();
      await b.watch();
      await until(() => b.state.links.opencode === 'up', 'OpenCode');
      await until(() => way.seen.includes('GET /api/integration/anthropic'), 'the question');
      way.rule = (q) => q.url.endsWith('/prompt') && { status: 500, body: '{"message":"no"}' };
      await assert.rejects(b.act({ type: 'start', repo: 'demo-shop', text: 'say never said' }), /502/);
      assert.deepEqual((await rig.api('GET', '/api/session?limit=5&search=never')).data, []);
      way.rule = () => null;
      await b.act({ type: 'start', repo: 'demo-shop', text: 'say said once' });
      const { id } = await b.is('say said once', 'done');
      await b.stop();
      const again = await startBridge(env());
      try {
        await again.login();
        await again.watch();
        await again.is('say said once', 'done');
        const all = await Promise.all([1, 2, 3].map(() => again.lines(id)));
        assert.deepEqual(
          all.map((l) => l.length),
          [2, 2, 2],
          'each of those who ask at once gets everything',
        );
      } finally {
        await again.stop();
      }
    } finally {
      await b.stop();
      way.close();
    }
  });

  test('catches up after a dropped connection, even a silent one', async () => {
    const pairs = new Set();
    let mode = 'open';
    const port = Number(new URL(rig.url).port);
    const proxy = listen((a) => {
      if (mode === 'cut') return a.destroy();
      const b = connect(port, '127.0.0.1');
      const pair = [a, b];
      pairs.add(pair);
      for (const [x, y] of [
        [a, b],
        [b, a],
      ]) {
        x.on('data', (d) => {
          if (mode !== 'silent') y.write(d);
        });
        x.on('error', () => {});
        x.on('close', () => {
          y.destroy();
          pairs.delete(pair);
        });
      }
    });
    await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
    const other = await startBridge({
      ...env(),
      OPENCODE_URL: `http://127.0.0.1:${proxy.address().port}`,
      BOOTH_CHECK_SECONDS: '1',
    });
    const quietly = async (title) => {
      const { data } = await rig.api('POST', '/api/session', {
        location: { directory: rig.work + '/demo-api' },
        title,
      });
      await rig.api('POST', `/api/session/${data.id}/prompt`, { text: 'say missed' });
    };
    try {
      await other.login();
      await other.watch();
      await until(() => other.state.links.opencode === 'up', 'the first connection');
      mode = 'cut';
      for (const p of pairs) p[0].destroy();
      await until(() => other.state.links.opencode === 'down', 'the drop');
      await assert.rejects(other.act({ type: 'start', repo: 'demo-api', text: 'say x' }), /not connected/);
      await quietly('While cut');
      mode = 'open';
      await other.is('While cut', 'done');
      await until(() => other.state.links.opencode === 'up', 'the second connection');
      mode = 'silent';
      await quietly('While silent');
      await until(() => other.state.links.opencode === 'down', 'noticing the silence', 40_000);
      mode = 'open';
      for (const p of pairs) p[0].destroy();
      await other.is('While silent', 'done');
    } finally {
      await other.stop();
      proxy.close();
      for (const p of pairs) p[0].destroy();
    }
  });
});

test('shows how much of a plan is used, from the replies themselves', { skip: missing }, async () => {
  const rig = await openCodeRig({
    provider: 'openai',
    headers: {
      'x-codex-primary-used-percent': '37',
      'x-codex-primary-window-minutes': '300',
      'x-codex-primary-reset-at': '1893456000',
    },
  });
  const booth = await startBridge({
    OPENCODE_URL: rig.url,
    OPENCODE_PASSWORD: rig.password,
    BOOTH_WORKSPACE: rig.work,
  });
  try {
    await booth.login();
    await booth.watch();
    await until(() => booth.state.canMeter, 'the plugin');
    assert.deepEqual(booth.state.plans, []);
    await booth.act({ type: 'start', repo: 'demo-shop', text: 'say hi' });
    await until(() => booth.state.plans.length, 'the meter');
    assert.deepEqual(
      [booth.state.plans[0].name, booth.state.plans[0].meters],
      ['ChatGPT', [{ label: '5 hours', percent: 37, resets: 1893456000000 }]],
    );
    await booth.is('say hi', 'done');
    assert.equal(rig.model.calls.length, 1);
    const again = await startBridge({
      OPENCODE_URL: rig.url,
      OPENCODE_PASSWORD: rig.password,
      BOOTH_WORKSPACE: rig.work,
    });
    try {
      await again.login();
      await again.watch();
      await until(() => again.state.plans.length, 'the meter after a restart');
    } finally {
      await again.stop();
    }
  } finally {
    await booth.stop();
    await rig.stop();
  }
});
