import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Store } from '../server/store.ts';
import { merge } from '../web/src/dom.js';
import { sleep, startBridge, until } from './bridge.mjs';

const settle = () => sleep(150);
const plain = (v) => JSON.parse(JSON.stringify(v));
/** A page: everything when it opens, and what changed after that. */
function page(store) {
  const p = { state: merge(null, JSON.parse(store.all())), got: [] };
  store.subscribe((event, data) => {
    if (event !== 'state') return;
    p.got.push(JSON.parse(data));
    p.state = merge(p.state, p.got.at(-1));
  });
  return p;
}
const same = (p, store) => {
  const { ids, ...now } = JSON.parse(store.all());
  assert.deepEqual(
    ids,
    now.jobs.map((j) => j.id),
  );
  assert.deepEqual(plain({ ...p.state, ids: undefined }), now);
};

test('an update has only what changed', async () => {
  const store = new Store('Test', false);
  store.state.jobs = ['a', 'b', 'c'].map((id) => ({ id, now: '', tokens: 0 }));
  store.changed();
  await settle();
  const p = page(store);
  store.state.jobs[1] = { ...store.state.jobs[1], tokens: 5 };
  store.changed();
  store.changed();
  await settle();
  assert.deepEqual(p.got, [{ jobs: [{ id: 'b', now: '', tokens: 5 }] }], 'one job, once');
  store.changed();
  await settle();
  assert.equal(p.got.length, 1, 'nothing new, nothing sent');
  store.state.links.hermes = 'up';
  store.state.jobs = store.state.jobs.filter((j) => j.id !== 'a').reverse();
  store.changed();
  await settle();
  assert.deepEqual(p.got[1], { links: { opencode: 'off', hermes: 'up' }, ids: ['c', 'b'], jobs: [] });
  same(p, store);
});

test('a page that opens in the middle of a change misses nothing', async () => {
  const store = new Store('Test', false);
  store.state.jobs = [{ id: 'a', now: 'one' }, { id: 'b' }];
  store.changed();
  await settle();
  store.state.links.opencode = 'down';
  const [a] = store.state.jobs.splice(0, 1);
  store.changed();
  const p = page(store);
  assert.equal(p.state.links.opencode, 'down');
  store.state.links.opencode = 'off'; // and back before anyone was told
  store.state.jobs.unshift(a);
  store.changed();
  await settle();
  same(p, store);
});

test('pages keep up with any order of changes', async () => {
  let seed = 7;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const store = new Store('Test', false);
  const pages = [page(store)];
  for (let i = 0; i < 25; i++) {
    for (let k = pick(5); k >= 0; k--) {
      const { jobs } = store.state;
      const at = pick(jobs.length || 1);
      if (pick(3) === 0 || !jobs.length) jobs.splice(at, 0, { id: 'j' + pick(12) + '-' + i + k, now: '' });
      else if (pick(4) === 0) jobs.splice(at, 1);
      else if (pick(5) === 0) store.state.jobs = [...jobs].reverse();
      else jobs[at].now = 'step ' + pick(4);
      if (pick(3) === 0) store.state.repos = ['x', 'y', 'z'].slice(pick(3));
      store.changed();
      if (pick(6) === 0) pages.push(page(store));
    }
    await settle();
    for (const p of pages) same(p, store);
  }
});

test('a page from before the update still gets everything each time', async (t) => {
  const booth = await startBridge({ BOOTH_DEMO: 'true' });
  t.after(() => booth.stop());
  await booth.watch();
  const r = await booth.get('/api/stream');
  const got = [];
  void (async () => {
    let text = '';
    for await (const chunk of r.body) {
      text += Buffer.from(chunk).toString();
      got.length = 0;
      for (const [, data] of text.matchAll(/event: state\ndata: (.*)\n\n/g)) got.push(JSON.parse(data));
    }
  })().catch(() => {});
  await until(() => got.length, 'the first state');
  await booth.act({ type: 'pause', id: booth.state.jobs.find((j) => j.status === 'working').id });
  await until(() => got.length > 1, 'an update');
  assert.deepEqual(Object.keys(got[1]), Object.keys(got[0]));
  assert.equal(got[1].jobs.length, got[0].jobs.length);
});
