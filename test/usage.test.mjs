import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import plugin from '../opencode-plugin/index.js';
import { answered, claude, merge, opencode, seen, span } from '../server/usage.ts';
import { sleep, startBridge, until } from './bridge.mjs';
import { resets } from '../web/src/dom.js';

const soon = 1_893_456_000; // seconds
test('reads what each provider says about its plan', () => {
  assert.deepEqual(
    seen(
      'openai',
      {
        'x-codex-primary-used-percent': '42.5',
        'x-codex-primary-window-minutes': '300',
        'x-codex-primary-reset-at': String(soon),
        'x-codex-secondary-used-percent': '8',
        'x-codex-secondary-window-minutes': '10080',
      },
      5,
    ),
    {
      id: 'openai',
      name: 'ChatGPT',
      at: 5,
      meters: [
        { label: '5 hours', percent: 42.5, resets: soon * 1000 },
        { label: 'Week', percent: 8, resets: 0 },
      ],
    },
  );
  assert.deepEqual(
    seen(
      'github-copilot',
      {
        'x-quota-snapshot-premium_interactions': 'ent=300&ov=0.0&ovPerm=false&rem=71.5&rst=2030-01-01T00%3A00%3A00Z',
        'x-quota-snapshot-chat': 'ent=-1&rem=100',
      },
      5,
    ).meters,
    [{ label: 'Month', percent: 28.5, resets: soon * 1000 }],
  );
  assert.equal(seen('github-copilot', { 'x-quota-snapshot-chat': 'ent=-1&rem=100' }, 5), null, 'no limit, no meter');
  assert.deepEqual(
    claude(
      {
        rateLimit: {
          status: 'allowed',
          unifiedWindows: {
            five_hour: { utilization: 0.05, resetsAt: soon },
            seven_day: { utilization: 0.813, resetsAt: soon },
          },
        },
      },
      5,
    ).meters,
    [
      { label: '5 hours', percent: 5, resets: soon * 1000 },
      { label: 'Week', percent: 81.3, resets: soon * 1000 },
    ],
  );
  assert.deepEqual(
    opencode(
      {
        workspace: {},
        go: {
          rolling: { percent: 10, limited: false, resetsAt: soon * 1000 },
          weekly: { percent: 20, resetsAt: 0 },
          monthly: { percent: 30, resetsAt: 0 },
        },
        budgets: [{ limit: 20, spent: 5, resetsAt: 0 }],
      },
      5,
    ).meters.map((m) => [m.label, m.percent]),
    [
      ['5 hours', 10],
      ['Week', 20],
      ['Month', 30],
      ['Budget of $20', 25],
    ],
  );
  for (const nothing of [
    seen('openai', {}, 1),
    seen('openai', { 'x-codex-primary-used-percent': 'x' }, 1),
    seen('else', { a: '1' }, 1),
    seen('openai', null, 1),
    claude(undefined, 1),
    claude({ rateLimit: {} }, 1),
    opencode(null, 1),
    opencode({ budgets: [] }, 1),
  ])
    assert.equal(nothing, null);
  assert.deepEqual([60, 300, 1440, 10080, 43200, 4320, 15, NaN].map(span), [
    '1 hours',
    '5 hours',
    'Day',
    'Week',
    'Month',
    '3 days',
    '15 min',
    'Limit',
  ]);
});
test('the plugin passes on the limits and nothing else', async () => {
  const hooks = {};
  const rpcs = {};
  const sent = [];
  const stop = await plugin.setup({
    rpc: {
      register: async (r, on) => {
        rpcs[r.id] = on;
        return { events: { emit: async (name, e) => sent.push([r.id, name, e]) } };
      },
    },
    session: {
      hook: async (name, fn, scope) => {
        hooks[name + (scope?.providerID ? ':' + scope.providerID : '')] = fn;
      },
    },
    tool: { hook: async () => {} },
    permission: { hook: async () => {} },
  });
  const event = {
    response: new Response('body', {
      headers: {
        'x-codex-primary-used-percent': '12',
        'x-request-id': 'private',
        'set-cookie': 'secret=1',
        authorization: 'Bearer x',
      },
    }),
  };
  const { response } = event;
  hooks['http.response:openai'](event);
  assert.equal(event.response, response);
  assert.equal(response.bodyUsed, false);
  assert.deepEqual(
    (await rpcs['booth-usage'].get()).seen.map((s) => [s.provider, s.headers]),
    [['openai', { 'x-codex-primary-used-percent': '12' }]],
  );
  assert.equal(sent[0][0], 'booth-usage');
  hooks['experimental.ws.receive:openai']({
    frame: JSON.stringify({
      type: 'codex.rate_limits',
      plan_type: 'plus',
      rate_limits: { primary: { used_percent: 55, window_minutes: 300, reset_at: soon }, secondary: null },
    }),
  });
  const [now] = (await rpcs['booth-usage'].get()).seen;
  assert.deepEqual(seen(now.provider, now.headers, now.at).meters, [
    { label: '5 hours', percent: 55, resets: soon * 1000 },
  ]);
  for (const frame of ['"codex.rate_limits" not json', '{"type":"other"}', '{"type":"codex.rate_limits"}'])
    hooks['experimental.ws.receive:openai']({ frame });
  hooks['http.response:openai']({});
  assert.equal(sent.length, 2, 'odd messages are passed over');
  stop();
});

/** Only what the bridge reads when it connects: OpenCode's Claude Agent needs Claude Code and a real account. */
async function standIn({ sessions = [], messages = {}, connections = {}, env }) {
  const asked = [];
  const shells = new Map();
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    asked.push(`${req.method} ${pathname}`);
    const send = (v, code = 200) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v));
    const [, id] = pathname.match(/^\/api\/session\/(\w+)\/message$/) ?? [];
    const [, way] = pathname.match(/^\/api\/integration\/([\w-]+)$/) ?? [];
    if (pathname === '/api/event') {
      res
        .writeHead(200, { 'content-type': 'text/event-stream' })
        .write('data: {"type":"server.connected","data":{}}\n\n');
      return;
    }
    if (env && pathname === '/api/shell') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const s = { id: 'sh_' + shells.size, status: 'running', out: '' };
        shells.set(s.id, s);
        const p = spawn('sh', ['-c', JSON.parse(raw).command], { env });
        p.stdout.on('data', (d) => (s.out += d));
        p.on('close', (exit) => Object.assign(s, { status: 'exited', exit }));
        send({ data: s });
      });
      return;
    }
    const [, sh, printed] = pathname.match(/^\/api\/shell\/(\w+)(\/output)?$/) ?? [];
    if (sh) return send({ data: printed ? { output: shells.get(sh).out } : shells.get(sh) });
    if (id) return send({ data: messages[id] ?? [] });
    if (way) return connections[way] ? send({ data: { id: way, connections: connections[way] } }) : send({}, 404);
    if (pathname === '/api/session') return send({ data: sessions });
    if (pathname === '/api/session/active') return send({ data: {} });
    if (pathname === '/api/project') return send([]);
    if (pathname === '/api/fs/list') return send({ data: [] });
    send({}, 404);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    asked,
    url: `http://127.0.0.1:${server.address().port}`,
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
const session = (id, updated, providerID) => ({
  id,
  projectID: 'p',
  title: id,
  time: { created: 1, updated },
  location: { directory: '/workspace/a' },
  ...(providerID ? { model: { providerID, id: 'x' } } : {}),
});
const reply = (t, used) => ({
  type: 'assistant',
  time: { created: t, completed: t + 1 },
  ...(used === undefined
    ? {}
    : { native: { rateLimit: { unifiedWindows: { five_hour: { utilization: used, resetsAt: soon } } } } }),
});
test('remembers what Claude last said, from the replies OpenCode kept', async () => {
  const oc = await standIn({
    sessions: [
      session('old', 10, 'claude-agent'),
      session('other', 40, 'openai'),
      session('quiet', 30),
      session('new', 20, 'claude-agent'),
    ],
    messages: { old: [reply(5, 0.9)], quiet: [reply(29)], new: [reply(19), reply(18, 0.31), reply(17, 0.2)] },
    connections: { 'claude-agent': [{ type: 'credential' }], anthropic: [] },
  });
  const booth = await startBridge({ OPENCODE_URL: oc.url, OPENCODE_PASSWORD: 'x' });
  try {
    await booth.login();
    await booth.watch();
    await until(() => booth.state.plans.length, 'the meter');
    assert.deepEqual(booth.state.plans, [
      { id: 'claude', name: 'Claude', at: 19, meters: [{ label: '5 hours', percent: 31, resets: soon * 1000 }] },
    ]);
    assert.ok(!oc.asked.some((a) => a.includes('/other/') || a.includes('/old/')), 'no more than needed');
    assert.ok(!oc.asked.some((a) => /prompt|generate/.test(a)), 'no model is asked');
  } finally {
    await booth.stop();
    oc.stop();
  }
});
test('says how Claude is connected when it has no bar', async () => {
  for (const [connections, claude] of [
    [{ 'claude-agent': [{ type: 'credential' }], anthropic: [] }, 'ready'],
    [
      { 'claude-agent': [{ type: 'credential', status: { status: 'needs_auth', message: '' } }], anthropic: [] },
      'signin',
    ],
    [{ 'claude-agent': [], anthropic: [{ type: 'env', name: 'ANTHROPIC_API_KEY' }] }, 'key'],
    [{ 'claude-agent': [], anthropic: [] }, 'none'],
  ]) {
    const oc = await standIn({ connections });
    const booth = await startBridge({ OPENCODE_URL: oc.url, OPENCODE_PASSWORD: 'x' });
    try {
      await booth.login();
      await booth.watch();
      await until(() => booth.state.claude, 'an answer');
      assert.equal(booth.state.claude, claude);
      assert.deepEqual(booth.state.plans, []);
    } finally {
      await booth.stop();
      oc.stop();
    }
  }
});

const says = (response, subtype = 'success') =>
  JSON.stringify({ type: 'control_response', response: { subtype, request_id: 'booth', response } });
const windows = (more) => ({
  rate_limits_available: true,
  rate_limits: {
    five_hour: { utilization: 3, resets_at: '2030-01-01T00:00:00+00:00' },
    seven_day: { utilization: 49, resets_at: '2030-01-01T00:00:00+00:00' },
    seven_day_opus: null,
    model_scoped: [],
    ...more,
  },
});
test('reads what Claude Code answers, and says why when there is nothing', () => {
  assert.deepEqual(answered(0, `{"type":"system"}\nnot json\n${says(windows())}\n`, 7), {
    id: 'claude',
    name: 'Claude',
    at: 7,
    meters: [
      { label: '5 hours', percent: 3, resets: soon * 1000 },
      { label: 'Week', percent: 49, resets: soon * 1000 },
    ],
  });
  const all = windows({
    model_scoped: [{ display_name: 'Fable', utilization: 12, resets_at: null }],
    extra_usage: { is_enabled: true, utilization: 40 },
  });
  assert.deepEqual(
    answered(0, says(all), 7).meters.map((m) => [m.label, m.percent]),
    [
      ['5 hours', 3],
      ['Week', 49],
      ['Week, Fable', 12],
      ['Usage credits', 40],
    ],
  );
  for (const [code, out, why] of [
    [3, '', /not found/],
    [-1, '', /too long/],
    [1, 'error: unknown option', /did not answer/],
    [0, says(undefined, 'error'), /too old/],
    [0, says({ rate_limits_available: false, rate_limits: null }), /not signed in with a subscription/],
    [0, says({ rate_limits_available: true, rate_limits: null }), /could not get the numbers/],
    [0, says(windows({ model_scoped: undefined })), /could not get new numbers/],
    [0, says({ rate_limits_available: true, rate_limits: { model_scoped: [] } }), /did not say/],
  ])
    assert.match(answered(code, out, 7), why);
});
test('says the day and time a limit resets, on your own clock', () => {
  const zone = process.env.TZ;
  const clock = (h, m) => new Date(2026, 0, 1, h, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  try {
    process.env.TZ = 'America/Los_Angeles';
    const now = Date.parse('2026-12-29T17:30:00Z'); // Tuesday 9:30 there
    assert.equal(resets(Date.parse('2026-12-29T21:20:00Z'), now), `Today ${clock(13, 20)}`, '5 hours');
    assert.equal(
      resets(Date.parse('2026-12-30T07:59:00Z'), now),
      `Today ${clock(23, 59)}`,
      'the last minute of the day',
    );
    assert.equal(resets(Date.parse('2026-12-30T07:59:59.6Z'), now), `Wed ${clock(0, 0)}`, 'midnight is the next day');
    assert.equal(resets(Date.parse('2026-12-30T18:00:00Z'), now), `Wed ${clock(10, 0)}`, 'week');
    assert.equal(resets(Date.parse('2026-12-30T17:59:59.6Z'), now), `Wed ${clock(10, 0)}`, 'a moment too early');
    assert.equal(resets(Date.parse('2027-01-05T17:00:00Z'), now), `Jan 5, ${clock(9, 0)}`, 'the same day next week');
    assert.equal(resets(Date.parse('2027-02-01'), now), `Jan 31, ${clock(16, 0)}`, 'month');
    process.env.TZ = 'Europe/Amsterdam';
    assert.equal(resets(Date.parse('2026-12-29T22:30:00Z'), now), `Today ${clock(23, 30)}`, 'still the same day there');
    assert.equal(resets(Date.parse('2026-12-29T23:30:00Z'), now), `Wed ${clock(0, 30)}`, 'already the next day there');
    process.env.TZ = 'Asia/Tokyo';
    assert.equal(
      resets(Date.parse('2026-12-29T21:20:00Z'), now),
      `Today ${clock(6, 20)}`,
      'where it is Wednesday already',
    );
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});
test('a reply does not take away what only Claude Code tells', () => {
  const m = (label, percent, resets) => ({ label, percent, resets });
  const old = {
    id: 'claude',
    name: 'Claude',
    at: 5,
    meters: [m('Week', 49, 900), m('Week, Opus', 5, 900), m('Week, Old', 9, 50), m('Usage credits', 8, 0)],
  };
  assert.deepEqual(merge(old, { ...old, at: 100, meters: [m('5 hours', 4, 200), m('Week', 50, 900)] }), {
    ...old,
    at: 100,
    meters: [m('5 hours', 4, 200), m('Week', 50, 900), m('Week, Opus', 5, 900), m('Usage credits', 8, 0)],
  });
});
test('asks Claude Code itself for the numbers of now, without a prompt and not too often', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'booth-claude-'));
  const bin = join(dir, "it's claude");
  const log = join(dir, 'log');
  writeFileSync(
    bin,
    `#!/bin/sh\nread -r line\necho "$PWD|$*|$line" >> '${log}'\ncat <<'END'\n${says(windows({ seven_day_opus: { utilization: 5, resets_at: '2030-01-01T00:00:00Z' }, extra_usage: { is_enabled: true, utilization: 8 } }))}\nEND\n`,
    { mode: 0o755 },
  );
  const oc = await standIn({
    sessions: [session('old', 20, 'claude-agent')],
    messages: { old: [reply(19, 0.31)] },
    connections: { 'claude-agent': [{ type: 'credential' }], anthropic: [] },
    env: { PATH: process.env.PATH, HOME: dir, OPENCODE_CLAUDE_PATH: bin },
  });
  const booth = await startBridge({ OPENCODE_URL: oc.url, OPENCODE_PASSWORD: 'x' });
  const plans = async () => (await booth.get('/api/plans')).json();
  try {
    await booth.login();
    await sleep(1500);
    assert.ok(!existsSync(log), 'nobody is looking');
    await booth.watch();
    await until(() => booth.state.plans[0]?.at > 1000, 'the new numbers, only from opening the page', 5000);
    assert.deepEqual(await plans(), { trouble: '' });
    assert.deepEqual(
      booth.state.plans[0].meters.map((m) => [m.label, m.percent]),
      [
        ['5 hours', 3],
        ['Week', 49],
        ['Week, Opus', 5],
        ['Usage credits', 8],
      ],
    );
    await plans();
    await plans();
    const calls = readFileSync(log, 'utf8').trim().split('\n');
    assert.equal(calls.length, 1, 'at most once a minute');
    const [cwd, flags, line] = calls[0].split('|');
    assert.equal(cwd, '/');
    assert.match(flags, /--strict-mcp-config --no-session-persistence --setting-sources {2}--tools $/);
    assert.deepEqual(JSON.parse(line).request, { subtype: 'get_usage', skip_behaviors: true });
  } finally {
    await booth.stop();
    oc.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
