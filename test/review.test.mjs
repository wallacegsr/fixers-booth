import assert from 'node:assert/strict';
import { test } from 'node:test';
import { message, numbered } from '../web/src/review.js';

test('knows which line of the file each changed line is', () => {
  const rows = numbered(
    '@@ -10,4 +10,5 @@ function total() {\n a\n-b\n+B\n+C\n c\n@@ -40 +41,2 @@\n-x\n+y\n+--- z\n\\ No newline at end of file',
  );
  assert.deepEqual(
    rows.map((r) => (r.side ? `${r.side} ${r.line}` : '')),
    ['', 'new 10', 'old 11', 'new 11', 'new 12', 'new 13', '', 'old 40', 'new 41', 'new 42', ''],
  );
  assert.deepEqual(
    numbered('Not a text file, or an empty one.').map((r) => r.side),
    [undefined],
  );
  assert.deepEqual(
    numbered('@@ -1,3 +1,3 @@\n a\n\n-b\n+c').map((r) => r.line),
    [undefined, 1, 2, 3, 3],
    'an empty line counts, also without its space',
  );
  assert.deepEqual(
    numbered('@@ -0,0 +1,1 @@\n+first').map((r) => r.line),
    [undefined, 1],
  );
});
test('all comments go along in one message, with the lines they are about', () => {
  const at = (file, line, side, text, note) => ({ file, line, side, text, note });
  assert.equal(
    message([at('a.js', 3, 'new', '+let x;', 'Use const.')]),
    'A comment on your changes:\n\na.js, line 3:\n> +let x;\nUse const.',
  );
  const text = message([
    at('b.js', 9, 'new', ' kept', 'Why?'),
    at('a.js', 20, 'new', '+' + 'x'.repeat(500), 'Too long.'),
    at('a.js', 4, 'old', '-check();', 'Put this back.\nIt was needed.'),
  ]);
  assert.match(
    text,
    /^3 comments on your changes:\n\na\.js, line 4 before your change, which you removed:\n> -check\(\);\nPut this back\.\nIt was needed\.\n\na\.js, line 20:/,
  );
  assert.match(text, /\n\nb\.js, line 9:\n> {2}kept\nWhy\?$/);
  assert.ok(text.length < 520);
});
