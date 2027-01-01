import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.matchMedia = () => ({ matches: false });
const { address, blocks, folders, goal, inline, unsigned } = await import('../web/src/format.js');

const kinds = (text) => blocks(text).map((b) => b.is);
/** The words with their marks, short enough to compare. */
const marks = (parts) =>
  parts
    .map((p) =>
      typeof p === 'string'
        ? p
        : p.is === 'code'
          ? `{code ${p.text}}`
          : `{${p.is} ${marks(p.parts)}${p.to ? ` > ${p.to}` : ''}}`,
    )
    .join('');
const line = (text) => marks(inline(text));

test('headings, text, rules and quotes', () => {
  assert.deepEqual(blocks('# Plan #\nFirst line\nsecond line\n\n## C#\n---\n> said\n> before'), [
    { is: 'head', level: 1, text: 'Plan' },
    { is: 'text', text: 'First line\nsecond line' },
    { is: 'head', level: 2, text: 'C#' },
    { is: 'rule' },
    { is: 'quote', blocks: [{ is: 'text', text: 'said\nbefore' }] },
  ]);
  assert.deepEqual(blocks('Title\n===\n\nOther\n-----'), [
    { is: 'head', level: 1, text: 'Title' },
    { is: 'head', level: 2, text: 'Other' },
  ]);
  assert.deepEqual(kinds('#hashtag and #42'), ['text']);
  assert.deepEqual(blocks('    a  b\n      c'), [{ is: 'drawing', text: 'a  b\n  c' }]);
});
test('lists, also inside each other and with more under an item', () => {
  const [list] = blocks('1. one\n   more\n\n   - in\n     - deeper\n2. two\n\n3) three');
  assert.equal(list.numbered, true);
  assert.deepEqual(
    list.items.map((i) => i.n),
    [1, 2, 3],
  );
  assert.deepEqual(
    list.items[0].blocks.map((b) => b.is),
    ['text', 'list'],
  );
  assert.equal(list.items[0].blocks[0].text, 'one\nmore');
  assert.equal(list.items[0].blocks[1].items[0].blocks[1].items[0].blocks[0].text, 'deeper');
  assert.equal(blocks('4. goes on after code')[0].items[0].n, 4);
  assert.deepEqual(
    blocks('- [x] done\n- [ ] open')[0].items.map((i) => i.done),
    [true, false],
  );
  assert.deepEqual(kinds('It was in\n1986. A good year'), ['text'], 'a year is not a list');
  assert.deepEqual(kinds('Two things:\n- a\n- b\nand so on'), ['text', 'list', 'text']);
  assert.deepEqual(kinds('- a\n1. b'), ['list', 'list']);
  assert.deepEqual(kinds('* * *'), ['rule']);
});
test('tables', () => {
  const [t] = blocks('| Name | Size |\n|:-----|-----:|\n| `a|b` | 1 \\| 2 |\n| only one |\nAfter');
  assert.deepEqual(t, {
    is: 'table',
    head: ['Name', 'Size'],
    align: ['', 'right'],
    rows: [['`a|b`', '1 | 2'], ['only one']],
  });
  assert.deepEqual(blocks('a | b\n-|-\n1 | 2 || 3')[0].rows, [['1', '2 |  | 3']], 'what does not fit is not lost');
  assert.deepEqual(kinds('a | b\nno table'), ['text']);
  assert.deepEqual(kinds('Run a | b\n---'), ['head'], 'one dash cell does not fit two columns');
});
test('bold, italic, code and struck out', () => {
  assert.equal(line('**Note:** use `a*b*c`, *not* ~~this~~'), '{strong Note:} use {code a*b*c}, {em not} {del this}');
  assert.equal(line('***both***'), '{strong {em both}}');
  assert.equal(line('**a `**` b**'), '{strong a {code **} b}');
  assert.equal(line('`` a`b ``'), '{code a`b}');
  for (const plain of [
    'snake_case_name and __init__.py',
    'src/*.ts and test/*.ts',
    '2 * 3 * 4',
    'a ** b',
    'just ~5 or ~6',
    '`never closed',
    '**never closed',
    'C:\\temp',
    '5*3',
  ])
    assert.equal(line(plain), plain);
  assert.equal(line('\\*not\\* \\`code\\`'), '*not* `code`');
});
test('links', () => {
  assert.equal(
    line('See [the *docs*](https://a.example/x_(y) "T").'),
    'See {link the {em docs} > https://a.example/x_(y)}.',
  );
  assert.equal(line('(at https://a.example/b_c_d).'), '(at {link https://a.example/b_c_d > https://a.example/b_c_d}).');
  assert.equal(line('<https://a.example>'), '{link https://a.example > https://a.example}');
  assert.equal(line('![a cat](http://a.example/cat.png)'), '{link a cat > http://a.example/cat.png}');
  for (const plain of [
    'list[0](x) [] [a] (b)',
    'handlers[0](first, second, third)',
    '[1](see the appendix)',
    '[a]()',
    '[a](b "c)',
    '![x](a b)',
  ])
    assert.equal(line(plain), plain, 'not a link, so all of it stays');
  assert.equal(line('[a](src/a.ts) see[a](http://b.example)'), '{link a > src/a.ts} see{link a > http://b.example}');
  assert.equal(line('http://a.example/x(1)).'), '{link http://a.example/x(1) > http://a.example/x(1)}).');
  assert.equal(line('one<br>two'), 'one\ntwo');
  assert.equal(line('<b onclick=x>no</b>'), '<b onclick=x>no</b>');
});
test('only web and mail addresses can be opened', () => {
  assert.equal(address('https://a.example/').host, 'a.example');
  assert.equal(address('mailto:me@a.example').protocol, 'mailto:');
  for (const bad of [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,x',
    'file:///etc/passwd',
    'src/a.ts',
    '',
  ])
    assert.equal(address(bad), null, bad);
});
test('a line on its own loses its signs', () => {
  assert.equal(unsigned('## **Big** [plan](https://a.example)'), 'Big plan');
  assert.equal(unsigned('- item'), 'item');
});
test('nothing in an answer takes long to read', () => {
  const n = 16_000;
  for (const s of [
    '*',
    '**a',
    '_a ',
    '`',
    '` `` ',
    '[',
    '![',
    '[a](',
    '~~',
    '> ',
    '- ',
    '  - a\n',
    '|',
    '|-',
    '# ',
    '\\',
    'http://',
    '(',
    '<',
    '***a*',
    ' ',
    '#',
    '1. ',
    '` a b`',
    'http://a' + ')'.repeat(2000) + ' ',
    '[](',
    '[a](b ',
  ]) {
    const text = s.repeat(Math.ceil(n / s.length));
    const from = performance.now();
    for (const all of [text, '` ' + text + '`', `# a${text}#b`, `|a|\n|-|\n|${text}|`, `- ${text}`])
      JSON.stringify(blocks(all), (k, v) => (typeof v === 'string' && k === 'text' ? inline(v) : v));
    inline(text);
    const took = performance.now() - from;
    assert.ok(took < 5000, `${JSON.stringify(s)} took ${Math.round(took)} ms`);
  }
});

test('finds pictures, folders and pages of an app that an answer names', () => {
  const all = { app: true, shots: true };
  const path = (t, how = all) => goal(t, how)?.path ?? '';
  for (const t of ['a1.png', '/tmp/opencode/shots/a1.png', 'docs/My Shot.JPG', '~/x.webp', '../x/y.svg', '/tmp/shots/'])
    assert.equal(path(t), t, t);
  assert.equal(path('file:///tmp/a.png'), '/tmp/a.png');
  assert.equal(path('/tmp/shots/*.png'), '/tmp/shots/');
  assert.equal(path('/tmp/shots/a-*/b.png'), '/tmp/shots/');
  assert.equal(path('/tmp/screenshots', { shots: false }), '/tmp/screenshots');
  assert.equal(path('/src/', { shots: false }), '', 'nothing says there are pictures in it');
  for (const t of [
    'npm run dev',
    'a.ts',
    'src/a.ts',
    '/tmp/x',
    '*.png',
    'https://x.example/a.png',
    '//x.example/a.png',
  ])
    assert.equal(goal(t, all), null, t);
  for (const t of [
    'data:image/png',
    '${name}.png',
    'a\nb.png',
    '<b>.png',
    'and/or',
    '/',
    '',
    'x'.repeat(2000) + '.png',
  ])
    assert.equal(goal(t, all), null, t.slice(0, 40));

  assert.deepEqual(goal('http://localhost:5199/dev/?a=1#top', all), { port: 5199, page: '/dev/?a=1#top' });
  assert.deepEqual(goal('localhost:3000', all), { port: 3000, page: '/' });
  assert.deepEqual(goal('http://[::1]:80?x', all), { port: 80, page: '/?x' });
  assert.deepEqual(goal('/dev/?card_theme=storybook&icons', all), {
    port: 0,
    page: '/dev/?card_theme=storybook&icons',
  });
  for (const t of ['http://localhost:5199/', '/dev/?x']) assert.equal(goal(t, { app: false, shots: true }), null, t);
  for (const t of [
    'http://localhost.evil.example:80/',
    'http://localhost:5199@evil.example/',
    'https://example.com:443/',
  ])
    assert.equal(goal(t, all), null, t);

  assert.deepEqual(
    folders(
      'See `src/app.ts` and https://x.example/a/b.\n**Screenshots** are in `/tmp/oc/shots/`, and/or `docs/a.png`.',
    ),
    ['/tmp/oc/shots/', 'src/', 'and/', 'docs/'],
  );
  const start = Date.now();
  folders('a/'.repeat(50_000) + '!');
  folders('a'.repeat(100_000));
  assert.ok(Date.now() - start < 500);
});
