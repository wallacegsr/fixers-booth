import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handOver } from '../server/places.ts';

globalThis.matchMedia = () => ({ matches: false });
const { split } = await import('../web/src/log.js');
const { folderOf, proposal } = await import('../web/src/proposals.js');
/** The jobs in an answer, as the page finds them. */
const jobs = (text) =>
  split(text)
    .filter((p) => p.lang?.toLowerCase() === 'job')
    .map((p) => proposal(p.code));
const short = (j) => j && [j.project, j.place, j.title, j.body];

test('the page understands the form that Hermes is asked for', () => {
  const none = { hermes: null, street: null, room: null, alley: null };
  const [j, ...more] = jobs(handOver(none, ['demo-shop']));
  assert.deepEqual(short(j), [
    'folder-name',
    'street',
    'A few words',
    'Everything OpenCode needs to know. It does not see this conversation.',
  ]);
  assert.equal(j.text, `${j.title}\n\n${j.body}`, 'the first line is the title of the card and of the job');
  assert.deepEqual(more, []);
});

test('a proposed job can have code in it', () => {
  const body = 'Run this:\n\n```sh\nnpm test\n```\n\nThen stop.';
  for (const fence of ['````', '```', '~~~~'])
    assert.deepEqual(
      jobs(
        `First:\n\n${fence}job\nproject: a\nkind: build\ntitle: One\n${body}\n${fence}\n\n${fence}job\ntitle: Two\n${fence}\nDone.`,
      ).map(short),
      [
        ['a', 'room', 'One', body],
        ['', '', 'Two', ''],
      ],
      fence,
    );
  assert.deepEqual(
    jobs('1. ```Job\n   project: a\n   title: In a list\n   Go.\n   ```').map(short),
    [['a', '', 'In a list', 'Go.']],
    'also under an item of a list',
  );
  assert.deepEqual(jobs('```job\ntitle: No end\nDo it.').map(short), [['', '', 'No end', 'Do it.']]);
});

test('a job that is not quite in the right form still works', () => {
  const same = ['demo', 'street', 'A title', 'Do it.'];
  for (const code of [
    'project: demo\nkind: plan\ntitle: A title\nDo it.',
    '**Project:** `demo`\n**Kind:** Plan\n**Title:** "A title"\n\nDo it.\n',
    '- Kind: planning\n- Project: demo\n\n# A title\n\nDo it.',
    'KIND : plan\nproject : demo\nA title\nDo it.',
  ])
    assert.deepEqual(short(proposal(code)), same, code);
  assert.deepEqual(short(proposal('title: T\ntitle: not this\nkind: other')), [
    '',
    '',
    'T',
    'title: not this\nkind: other',
  ]);
  assert.deepEqual(short(proposal('title: T\n\nFix it.\nproject: stays')), ['', '', 'T', 'Fix it.\nproject: stays']);
  for (const code of ['', '\n\n', 'project: demo\nkind: plan\n']) assert.equal(proposal(code), null, code);
  const began = Date.now();
  proposal(`${' *'.repeat(8000)}\n${'project'.repeat(2000)}\nproject${' '.repeat(16_000)}x`);
  assert.ok(Date.now() - began < 200, 'a strange answer does not hold up the page');
});

test('the same job is known again, and a changed one is another', () => {
  const mark = (code) => proposal(code).mark;
  const one = mark('project: a\nkind: plan\ntitle: T\nDo it.');
  assert.match(one, /^[a-z0-9]{1,16}$/);
  assert.equal(one, mark('kind: plan\nproject: a\n\ntitle: T\n\nDo it.\n'));
  for (const other of [
    'project: b\nkind: plan\ntitle: T\nDo it.',
    'project: a\nkind: build\ntitle: T\nDo it.',
    'project: a\nkind: plan\ntitle: T\nDo it!',
  ])
    assert.notEqual(one, mark(other));
});

test('the folder of a job is one of your projects, or the name of a new one', () => {
  const repos = ['DemoSite', 'demo-shop'];
  assert.equal(folderOf('demo-shop', repos), 'demo-shop');
  assert.equal(folderOf('demosite', repos), 'DemoSite');
  assert.equal(folderOf('/workspace/DemoSite/', repos), 'DemoSite');
  assert.equal(folderOf('weather-site', repos), 'weather-site');
  for (const odd of ['', '..', '/', 'a new one', '.git']) assert.equal(folderOf(odd, repos), '', odd);
});
