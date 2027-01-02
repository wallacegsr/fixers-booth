import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.matchMedia = () => ({ matches: false });
const { LONG, join, lacks, put, split } = await import('../web/src/log.js');

test('an answer is split into text and code', () => {
  assert.deepEqual(split('Do this:\n\n```sh\nnpm test\n```\n\nThen that.'), [
    { text: 'Do this:' },
    { code: 'npm test', lang: 'sh' },
    { text: 'Then that.' },
  ]);
  assert.deepEqual(split('Only text'), [{ text: 'Only text' }]);
  assert.deepEqual(split(''), []);
  assert.deepEqual(
    split('````md\n```js\nx\n```\n````'),
    [{ code: '```js\nx\n```', lang: 'md' }],
    'a longer fence holds shorter ones',
  );
  assert.deepEqual(split('~~~\n<b>x</b>\n```\n~~~'), [{ code: '<b>x</b>\n```', lang: '' }]);
  assert.deepEqual(
    split('```js\nstill writing'),
    [{ code: 'still writing', lang: 'js' }],
    'an answer that is cut off keeps its code',
  );
  const inside = 'def f():\n    """\n    ```\n    f()\n    ```\n    """';
  assert.deepEqual(split('```python\n' + inside + '\n```'), [{ code: inside, lang: 'python' }]);
  assert.deepEqual(split('```npm install``` installs it'), [{ text: '```npm install``` installs it' }]);
  assert.deepEqual(split('```js title="a.ts"\nx\n``` not yet\n```\nafter'), [
    { code: 'x\n``` not yet', lang: 'js title="a.ts"' },
    { text: 'after' },
  ]);
  assert.deepEqual(split('1. ```sh\n   npm test\n   ```\n2. Done'), [
    { text: '1.' },
    { code: 'npm test', lang: 'sh' },
    { text: '2. Done' },
  ]);
});

test('why a step failed stays with that step', () => {
  const step = (ref) => ({ kind: 'tool', ref, text: ref });
  const why = (ref) => ({ kind: 'error', ref, text: `no ${ref}` });
  const said = (list) => list.reduce(put, []).map((l) => l.text);
  assert.deepEqual(said([step('a'), step('b'), step('c'), why('c'), why('a')]), ['a', 'no a', 'b', 'c', 'no c']);
  assert.deepEqual(said([step('a'), why('a'), step('a')]), ['a', 'no a', 'a'], 'a name that is used again');
  assert.deepEqual(said([step('a'), step('a'), why('a')]), ['a', 'a', 'no a']);
  assert.deepEqual(said([step('a'), why('a'), why('a')]), ['a', 'no a'], 'once is enough');
  assert.deepEqual(said([why('a'), step('b')]), ['b'], 'its step is no longer there');
  assert.deepEqual(said([step('a'), { kind: 'error', text: 'stopped' }]), ['a', 'stopped'], 'this is about the job');
});

test('before an answer is handed on, the page says what is missing in it', () => {
  const long = 'x'.repeat(LONG - 1) + '…';
  assert.equal(lacks({ text: 'All of it.' }), '');
  assert.equal(lacks({ text: 'It shows [hidden] then.' }), '', 'those are its own words');
  assert.equal(lacks(null), '');
  assert.match(lacks({ text: 'TOKEN=[hidden]', masked: true }), /^Where it says \[hidden\]/);
  assert.match(lacks({ text: long }), /^This is too long to show whole\.[^[]*$/);
  assert.match(lacks({ text: long, masked: true }), /^This is too long .* Where it says \[hidden\]/);
});

test('lines that arrive while the log is being read are neither lost nor doubled', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((text) => ({ kind: 'agent', text }));
  assert.deepEqual(join([a, b], []), [a, b]);
  assert.deepEqual(join([a, b], [c]), [a, b, c]);
  assert.deepEqual(join([a, b, c], [b, c]), [a, b, c]);
  assert.deepEqual(join([a, c], [b, c]), [a, c, b]);
  assert.deepEqual(join([a, b], [a]), [a, b, a], 'the same words as before are a new line');
  assert.deepEqual(join([], [a, a]), [a, a]);
});
