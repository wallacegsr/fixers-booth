import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.matchMedia = () => ({ matches: false });
const { join, split } = await import('../web/src/log.js');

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

test('lines that arrive while the log is being read are neither lost nor doubled', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((text) => ({ kind: 'agent', text }));
  assert.deepEqual(join([a, b], []), [a, b]);
  assert.deepEqual(join([a, b], [c]), [a, b, c]);
  assert.deepEqual(join([a, b, c], [b, c]), [a, b, c]);
  assert.deepEqual(join([a, c], [b, c]), [a, c, b]);
  assert.deepEqual(join([a, b], [a]), [a, b, a], 'the same words as before are a new line');
  assert.deepEqual(join([], [a, a]), [a, a]);
});
