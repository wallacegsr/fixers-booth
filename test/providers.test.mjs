import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { after, before, describe, test } from 'node:test';
import { parse, put, supply } from '../server/providers.ts';
import { startBridge, until } from './bridge.mjs';
import { openCodeRig } from './rig.mjs';

test('changing one setting leaves the rest of the text alone', () => {
  const was = `{
  // my own notes, with a { and a "quote
  "model": "a/b", /* "providers": {} */
  "providers": {
    "ollama": { "settings": { "baseURL": "http://old/v1", "headers": ["}", "\\"]"] }, "name": "Mine" }, // keep
  },
}
`;
  const url = put(was, ['providers', 'ollama', 'settings', 'baseURL'], 'http://new:11434/v1');
  assert.equal(url, was.replace('http://old/v1', 'http://new:11434/v1'));
  const more = put(was, ['providers', 'ollama', 'models', 'qwen4:32b', 'limit', 'context'], 64000);
  assert.deepEqual(parse(more).providers.ollama.models, { 'qwen4:32b': { limit: { context: 64000 } } });
  assert.equal(parse(more).providers.ollama.name, 'Mine');
  for (const l of was.split('\n').filter((x) => !x.includes('"ollama"'))) assert.ok(more.includes(l), l);
  assert.deepEqual(parse(put(was, ['providers', 'ollama'], { a: [1, { b: null }] })).providers, {
    ollama: { a: [1, { b: null }] },
  });
});
test('taking a setting out', () => {
  const out = (was, ...path) => put(was, path, undefined);
  assert.equal(out('{\n  "a": 1, // one\n  "b": 2\n}', 'b'), '{\n  "a": 1 // one\n}');
  assert.equal(out('{\n  "a": 1,\n  "b": { "c": [2] },\n  "d": 3\n}', 'b'), '{\n  "a": 1,\n  "d": 3\n}');
  assert.equal(out('{"a":{"b":1}}', 'a', 'b'), '{"a":{}}');
  assert.equal(out('{"a":1,"b":2}', 'b'), '{"a":1}');
  assert.equal(out('{"a":1}', 'b', 'c'), '{"a":1}');
});
test('settings that are empty, on one line or in another shape', () => {
  for (const [was, now] of [
    ['{}', { a: { b: 1 } }],
    ['{ // only a note\n}', { a: { b: 1 } }],
    ['{"x":-1.5e3,"y":[true,null]}', { x: -1500, y: [true, null], a: { b: 1 } }],
    ['\ufeff{"a":{}}', { a: { b: 1 } }],
    ['{"a":{"b":{"c":[1]}},"z":"a"}', { a: { b: 1 }, z: 'a' }],
  ])
    assert.deepEqual(parse(put(was, ['a', 'b'], 1)), now, was);
  for (const was of ['', '[]', '{"a":[]}', '{"a":1}', '{"a":{"b":2}', '{"a":{"b":2}} and more', 'model: x'])
    assert.throws(() => put(was, ['a', 'b'], 1), undefined, was);
  assert.throws(() => put('{}', ['a', '__proto__', 'c'], 1));
});

test('which providers the settings of OpenCode allow, also with many stars in a rule', async () => {
  const id = 'made-up-' + 'a'.repeat(30);
  /** Adds a key where OpenCode has these rules, each as [what it covers, what it does]. */
  const add = (...rules) => {
    const policies = rules.map(([resource, effect]) => ({ action: 'provider.use', resource, effect }));
    const api = async (method, path) => {
      if (path.startsWith('/api/config')) return [{ info: { policies } }];
      if (path.startsWith('/api/model')) return { data: [{ id: 'one', providerID: id }] };
      return { data: [{ id, name: 'Made up', methods: [{ type: 'key' }], connections: [] }] };
    };
    return supply({ api, at: '' }, { from: 'key', provider: id, key: 'made-up' });
  };
  const no = /only allow certain providers/;
  const yes = /^OpenCode has 1 model from Made up/;
  assert.match(await add(), yes);
  await assert.rejects(add(['*', 'deny']), no);
  assert.match(await add(['*', 'deny'], ['made-?p-*', 'allow']), yes, 'the last one that fits counts');
  await assert.rejects(add(['*', 'deny'], ['made.up.*', 'allow']), no, 'a dot is only a dot');
  await assert.rejects(add(['*', 'deny'], ['made-up', 'allow']), no, 'a rule is about the whole ID');
  await assert.rejects(add(['*a'.repeat(11), 'deny']), no);
  const from = performance.now();
  await assert.rejects(add(['*', 'deny'], ['*a'.repeat(12) + '*b', 'allow']), no);
  const took = performance.now() - from;
  assert.ok(took < 500, `took ${took} ms`);
});

/** Answers the way Ollama does, or like any server that speaks the OpenAI language. */
async function modelServer(
  key,
  chat = () => '',
  list = { object: 'list', data: [{ id: 'local-one', object: 'model' }] },
) {
  const asked = [];
  const about = {
    format: 'gguf',
    family: 'qwen4',
    families: ['qwen4'],
    parameter_size: '32B',
    quantization_level: 'Q4',
  };
  const at = '2026-11-04T14:56:49.277302595-07:00';
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    asked.push(req.headers.authorization ?? '');
    const json = (o, status = 200) =>
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(o));
    if (key && req.headers.authorization !== `Bearer ${key}`) return json({ error: 'no' }, 401);
    if (req.url === '/v1/models') return json(list);
    if (req.url === '/api/tags')
      return json({
        models: ['qwen4:32b', 'gemma4:31b', '{env:HOME}', 'nomic-embed'].map((n, i) => ({
          name: n,
          model: n,
          modified_at: at,
          size: 20201253588,
          digest: String(i).repeat(64),
          details: { parent_model: '', ...about },
        })),
      });
    if (req.url === '/api/show')
      return json({
        modelfile: '',
        parameters: '',
        template: '',
        details: { parent_model: '', ...about },
        model_info: { 'general.architecture': 'qwen4', 'qwen4.context_length': 262144 },
        capabilities: JSON.parse(raw).model === 'nomic-embed' ? ['embedding'] : ['completion', 'tools'],
        modified_at: at,
      });
    if (req.url !== '/v1/chat/completions') return json({ error: 'not found' }, 404);
    const r = await fetch(chat(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw });
    res.writeHead(r.status, { 'content-type': r.headers.get('content-type') });
    return Readable.fromWeb(r.body).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { asked, address: `127.0.0.1:${server.address().port}`, stop: () => server.close() };
}

const missing = spawnSync('opencode', ['--version']).status !== 0 && 'OpenCode is not installed here';
describe('adding models to a real OpenCode', { skip: missing }, () => {
  let rig;
  let booth;
  let ollama;
  let other;
  let odd;
  let file;
  const data = mkdtempSync(join(tmpdir(), 'booth-providers-'));
  const models = async () => (await (await booth.get('/api/models')).json()).models;
  const from = async (id) => (await models()).filter((m) => m.provider === id).map((m) => m.id);
  const limits = async (id) =>
    Object.fromEntries(
      (await rig.api('GET', '/api/model')).data.filter((m) => m.providerID === id).map((m) => [m.id, m.limit.context]),
    );
  const add = async (a) => (await booth.act({ type: 'supply', reads: 64000, ...a })).text;
  const settings = () => readFileSync(file, 'utf8');
  before(async () => {
    const chat = () => parse(settings()).providers.fake.settings.baseURL + '/chat/completions';
    [rig, ollama, other, odd] = await Promise.all([
      openCodeRig(),
      modelServer('', chat),
      modelServer('sk-of-my-own', chat),
      modelServer('sk-of-my-own', chat, { models: [{ name: 'qwen4' }, { name: '{env:HOME}' }] }),
    ]);
    file = join(rig.work, '../config/opencode/opencode.json');
    booth = await startBridge({
      OPENCODE_URL: rig.url,
      OPENCODE_PASSWORD: rig.password,
      BOOTH_WORKSPACE: rig.work,
      BOOTH_DATA: data,
    });
    await booth.login();
    await booth.watch();
    await until(() => booth.state.links.opencode === 'up', 'OpenCode');
  });
  after(async () => {
    await booth?.stop();
    await rig?.stop();
    ollama?.stop();
    other?.stop();
    odd?.stop();
    rmSync(data, { recursive: true, force: true });
  });

  test('Ollama needs an address, and no more than it lets a model read', async () => {
    const was = parse(settings());
    assert.match(
      await add({ from: 'ollama', url: ollama.address }),
      /^OpenCode has 3 models from 127.* now: .*qwen4:32b/,
    );
    assert.deepEqual((await from('ollama')).sort(), ['gemma4:31b', 'qwen4:32b', '{env:HOME}']);
    const now = parse(settings());
    assert.equal(now.providers.ollama.settings.baseURL, `http://${ollama.address}/v1`);
    assert.ok(!settings().includes('{env:HOME}'), 'a name OpenCode would fill in stays out of its settings');
    delete now.providers.ollama;
    assert.deepEqual(now, was, 'the rest is as it was');
    const { 'qwen4:32b': a, 'gemma4:31b': b } = await limits('ollama');
    assert.deepEqual([a, b], [64000, 64000]);
    await add({ from: 'ollama', url: `http://${ollama.address}/v1/`, reads: 128000 });
    assert.equal((await limits('ollama'))['qwen4:32b'], 128000, 'more than before');
  });
  test('a model that was added can be used', async () => {
    await booth.act({ type: 'place', place: 'room', model: { provider: 'ollama', id: 'qwen4:32b', variant: '' } });
    await until(() => booth.state.places.room, 'the choice');
    await booth.act({ type: 'start', repo: 'demo-shop', text: 'say hello from home' });
    assert.equal((await booth.is('say hello from home', 'done')).model, 'qwen4:32b');
    assert.equal(rig.model.calls.find((c) => c.rest === 'hello from home').model, 'qwen4:32b');
    await booth.act({ type: 'place', place: 'room', model: null });
  });
  test('a wrong address changes nothing', async () => {
    const was = settings();
    await assert.rejects(
      add({ from: 'ollama', url: 'http://127.0.0.1:9' }),
      /found no models at 127\.0\.0\.1:9, so nothing/,
    );
    assert.equal(settings(), was);
    await until(async () => (await from('ollama')).length === 3, 'the models it had');
    for (const url of ['', 'ftp://x', 'http://me:pass@x', 'http://x/?a=1', 'http://'])
      await assert.rejects(add({ from: 'ollama', url }), /address/i, url);
    for (const reads of [0, 'many', 1.5]) await assert.rejects(add({ from: 'ollama', url: 'x', reads }), /tokens/);
  });
  test('another server, with a key that stays out of the settings', async () => {
    const id = other.address.replace(/\W/g, '-');
    await assert.rejects(add({ from: 'server', url: other.address, key: 'sk-wrong' }), /refused that key, so nothing/);
    await assert.rejects(add({ from: 'server', url: other.address }), /needs a key, so nothing/);
    await assert.rejects(
      add({ from: 'server', url: ollama.address + '/v2' }),
      /answered 404 when asked for its models, so nothing/,
    );
    assert.ok(!settings().includes(id));
    assert.match(
      await add({ from: 'server', url: other.address, key: 'sk-of-my-own' }),
      /1 model from 127.* local-one/,
    );
    assert.deepEqual(await from(id), ['local-one']);
    assert.equal((await limits(id))['local-one'], 64000);
    assert.ok(other.asked.includes('Bearer sk-of-my-own'));
    assert.ok(!settings().includes('sk-of-my-own'));
    await booth.act({ type: 'place', place: 'room', model: { provider: id, id: 'local-one', variant: '' } });
    await until(() => booth.state.places.room, 'the choice');
    await booth.act({ type: 'start', repo: 'demo-shop', text: 'say hello from there' });
    assert.equal((await booth.is('say hello from there', 'done')).model, 'local-one');
    await booth.act({ type: 'place', place: 'room', model: null });
    const { data: d } = await rig.api('GET', '/api/integration/' + id);
    assert.equal(d.connections.length, 1, 'the wrong key is gone');
    // Started again, that server may see pictures now.
    const one = ['providers', id, 'models', 'local-one'];
    writeFileSync(file, put(settings(), [...one, 'capabilities', 'input'], ['text']));
    await add({ from: 'server', url: other.address, key: 'sk-of-my-own' });
    assert.deepEqual(parse(settings()).providers[id].models, { 'local-one': { limit: { context: 64000 } } });
  });
  test('a server whose list OpenCode does not get by itself, as before 2.6', async () => {
    const id = odd.address.replace(/\W/g, '-');
    const again = async (reads, key) =>
      assert.match(
        await add({ from: 'server', url: odd.address, key, reads }),
        /1 model from 127.* qwen4\. .*add the server again/,
      );
    await again(64000, 'sk-of-my-own');
    assert.deepEqual(await from(id), ['qwen4']);
    assert.equal((await limits(id)).qwen4, 64000);
    await booth.act({ type: 'place', place: 'room', model: { provider: id, id: 'qwen4', variant: '' } });
    await until(() => booth.state.places.room, 'the choice');
    await booth.act({ type: 'start', repo: 'demo-shop', text: 'say hello from the old one' });
    assert.equal((await booth.is('say hello from the old one', 'done')).model, 'qwen4');
    await booth.act({ type: 'place', place: 'room', model: null });
    await again(32000, 'sk-of-my-own');
    assert.equal((await limits(id)).qwen4, 32000);
    assert.ok(!settings().includes('sk-of-my-own') && !settings().includes('{env:HOME}'));
    const was = settings();
    await assert.rejects(add({ from: 'server', url: odd.address }), /needs its key again, so nothing/);
    assert.equal(settings(), was);
  });
  test('a provider that the settings of OpenCode do not allow', async () => {
    const was = settings();
    const only = (...ids) =>
      put(
        was,
        ['policies'],
        [
          { action: 'provider.use', resource: '*', effect: 'deny' },
          ...ids.map((resource) => ({ action: 'provider.use', resource, effect: 'allow' })),
        ],
      );
    const has = (id, there) => until(async () => (await from(id)).length > 0 === there, id);
    writeFileSync(file, only('fake'));
    await has('ollama', false);
    const locked = settings();
    const id = other.address.replace(/\W/g, '-');
    await assert.rejects(
      add({ from: 'server', url: other.address, key: 'sk-of-my-own' }),
      (e) => e.message.includes('only allow certain providers') && e.message.includes(`"resource": "${id}"`),
    );
    await assert.rejects(add({ from: 'key', provider: 'openrouter', key: 'sk-or-x' }), /"resource": "openrouter"/);
    assert.equal(settings(), locked);
    writeFileSync(file, only('fake', '127-0-?-1-*'));
    await has(id, true);
    assert.match(await add({ from: 'server', url: other.address, key: 'sk-of-my-own' }), /local-one/);
    writeFileSync(file, was);
    await has('ollama', true);
  });
  test('a provider with a key', async () => {
    const { offers } = await (await booth.get('/api/offers')).json();
    const one = () => offers.find((o) => o.id === 'openrouter');
    assert.deepEqual(one(), { id: 'openrouter', name: 'OpenRouter', on: false });
    assert.ok(
      !offers.some((o) => ['claude-agent', 'github-copilot', 'azure'].includes(o.id)),
      'those need more than a key',
    );
    assert.match(
      await add({ from: 'key', provider: 'openrouter', key: ' sk-or-made-up ' }),
      /\d+ models from OpenRouter/,
    );
    assert.ok((await from('openrouter')).length > 5);
    assert.ok(!settings().includes('sk-or'));
    await assert.rejects(add({ from: 'key', provider: 'claude-agent', key: 'x' }), /Pick a provider/);
    for (const key of ['', 'two words', 'a\nb'])
      await assert.rejects(add({ from: 'key', provider: 'openai', key }), /not a key/);
    assert.ok(!booth.output().includes('sk-'), 'keys are not logged');
  });
  test('settings with comments keep them, and settings that cannot be changed say so', async () => {
    const notes = join(file, '../opencode.jsonc');
    renameSync(file, notes);
    writeFileSync(notes, settingsWithNotes(readFileSync(notes, 'utf8')));
    await until(async () => (await from('fake')).length, 'the models it had');
    await add({ from: 'ollama', url: ollama.address, reads: 32000 });
    assert.match(readFileSync(notes, 'utf8'), /\/\/ a note of mine/);
    assert.ok(!existsSync(file));
    assert.equal((await limits('ollama'))['qwen4:32b'], 32000);
    if (process.getuid?.() === 0) return; // nothing is read-only for root
    chmodSync(notes, 0o444);
    await assert.rejects(
      add({ from: 'ollama', url: ollama.address }),
      /can't change its settings file.*opencode\.jsonc/,
    );
    chmodSync(notes, 0o644);
  });
});
const settingsWithNotes = (text) => text.replace('{', '{\n  // a note of mine\n');
