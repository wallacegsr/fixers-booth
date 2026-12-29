import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.matchMedia = () => ({ matches: false }); const { split } = await import('../web/src/log.js');

test('an answer is split into text and code', () => {
  assert.deepEqual(split('Do this:\n\n```sh\nnpm test\n```\n\nThen that.'), [{ text: 'Do this:' }, { code: 'npm test', lang: 'sh' }, { text: 'Then that.' }]);
  assert.deepEqual(split('Only text'), [{ text: 'Only text' }]); assert.deepEqual(split(''), []);
  assert.deepEqual(split('````md\n```js\nx\n```\n````'), [{ code: '```js\nx\n```', lang: 'md' }], 'a longer fence holds shorter ones');
  assert.deepEqual(split('~~~\n<b>x</b>\n```\n~~~'), [{ code: '<b>x</b>\n```', lang: '' }]); assert.deepEqual(split('```js\nstill writing'), [{ code: 'still writing', lang: 'js' }], 'an answer that is cut off keeps its code');
});
