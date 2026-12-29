import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import plugin from '../opencode-plugin/index.js';
import { claude, opencode, seen, span } from '../server/usage.ts';
import { startBridge, until } from './bridge.mjs';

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
async function standIn({ sessions = [], messages = {}, connections = {} }) {
  const asked = [];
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
