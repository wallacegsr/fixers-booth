import assert from 'node:assert/strict';
import { test } from 'node:test';
import { free, reads } from '../server/reads.ts';

const HOME = '/workspace/shop';
const look = (line, workdir) => reads(line, HOME, workdir);
/** What OpenCode allows when nothing was set. */
const USUAL = [
  { action: '*', resource: '*', effect: 'allow' },
  { action: 'read', resource: '*.env', effect: 'ask' },
  { action: 'read', resource: '*.env.*', effect: 'ask' },
  { action: 'read', resource: '*.env.example', effect: 'allow' },
];
const asks = (line, rules = USUAL, workdir) => {
  const r = look(line, workdir);
  return !r || !free(rules, r, [line]);
};
const all = (lines, asked) => {
  for (const line of lines) assert.equal(asks(line), asked, line);
};

test('commands that only read need nobody', () => {
  all(
    [
      'sed -n 1,130p src/editor/customize.ts; echo -----; sed -n 900,1140p src/editor/customize.ts',
      'cat ROADMAP.md; sed -n 1,80p CHANGELOG.md; cat package.json vite.config.ts src/sizes.ts',
      'ls -la',
      'ls -la src | head -20 && pwd',
      `cat ${HOME}/src/index.ts`,
      `cd ${HOME} && git status --short && git diff --stat HEAD~1`,
      'cd src && ls *.ts',
      'grep -rn "theme\\|look" src --include=*.ts --include=*.css | sort | uniq -c | sort -rn | head -5',
      "grep -rn --include='*.ts' /api/session .",
      "grep -nE '^export (const|function)' src/look.ts src/themes/*.ts",
      'grep -A 3 -n theme README.md 2>/dev/null || true',
      "rg -n \"foo|bar\" src -g '*.{ts,tsx}' -g '!*.test.ts'",
      'rg --files src | wc -l',
      "find . -type f \\( -name '*.ts' -o -name '*.css' \\) ! -path './node_modules/*' | head -50",
      'find src -maxdepth 2 -mtime -7',
      "sed -n '/^## Themes/,/^## /p' docs/look.md",
      "ls src | sed 's/\\.ts$//' | tr a-z A-Z",
      'git log --oneline -20 -- src',
      'git --no-pager show HEAD:src/index.ts | head -40',
      'git branch --show-current; git rev-parse --abbrev-ref HEAD',
      "jq '.scripts' package.json",
      'cat a.txt \\\n  b.txt\n\nwc -l a.txt >/dev/null 2>&1',
      'cat .env.example',
      'diff -u a.txt b.txt',
      'du -sh src; stat src; which node; tail -n +5 a.txt',
    ],
    false,
  );
});

test('everything else is for you to decide', () => {
  all(
    [
      '',
      ' ; ls',
      'rm -rf src',
      'npm test',
      'node -v',
      '/bin/cat a.txt',
      'constructor',
      'cat a.txt | sh',
      'xargs rm < a.txt',
      'env',
      // files that are written
      'echo x > a.txt',
      'echo x >> a.txt',
      'echo x >a.txt 2>/dev/null',
      'cat a.txt 2>&1 >b.txt',
      'cat a.txt >/dev/null/../x',
      'cat a.txt | tee b.txt',
      'sort -o b.txt a.txt',
      'sort -ro b.txt a.txt',
      'sort a.txt -ob.txt',
      'sort --output=b.txt a.txt',
      'sort --outp b.txt a.txt',
      'uniq a.txt b.txt',
      'git diff --output=a.txt',
      'git log --outpu=a.txt',
      'git branch new',
      'git branch -D main',
      'git status -o a.txt',
      'find . -name a.txt -delete',
      'find . -fprint a.txt',
      "sed -i 's/a/b/' a.txt",
      "sed -n 1p a.txt -i ''",
      "sed -n 'w b.txt' a.txt",
      "sed -n '1,5w b.txt' a.txt",
      "sed -n '/a/w b.txt' a.txt",
      "sed 's/a/b/w c.txt' a.txt",
      "sed '/a\\/p;/w x/p' a.txt",
      "sed -n '1p;w b.txt' a.txt",
      'tree -o a.txt',
      'tree -L 1 -R',
      // programs that are started
      'find . -exec rm {} +',
      'find . -ok rm {} ;',
      "sed 's/a/b/e' a.txt",
      "sed '1e rm a.txt' a.txt",
      "sed -n '1,5e' a.txt",
      'rg --pre ./run.sh x',
      'rg --pre=./run.sh x',
      'rg --hostname-bin=./run.sh x',
      'rg -z x',
      'sort --compress-program=./run.sh a.txt',
      'git grep -O./run.sh x',
      'git -c core.fsmonitor=./run.sh status',
      'git -C sub status',
      'git --exec-path=. status',
      'cd sub && git status',
      'git diff --ext-diff --output=x',
      // more than one way to read the line
      'echo $(rm a.txt)',
      'echo `rm a.txt`',
      'echo "$(rm a.txt)"',
      'echo "`rm a.txt`"',
      'echo $HOME',
      'echo "$OPENCODE_PASSWORD"',
      'cat <(rm a.txt)',
      'cat <<X | sh\nrm a.txt\nX',
      'export PATH=.; ls',
      'PATH=. ls',
      'ls & rm a.txt',
      'ls |& sh',
      'ls &> a.txt',
      'ls; { rm a.txt; }',
      '(rm a.txt)',
      'cat a.{txt,md}',
      "echo hi # '\nrm a.txt #'",
      "echo 'a\\' '; rm a.txt; '",
      'echo "a" "b',
      "echo 'a",
      'echo a\\',
      'ls\rrm a.txt',
      'ls\u00a0-la',
      'ls\0rm',
      'cat =ls',
      '! ls',
      'l? a.txt',
      'ls; >/dev/null',
      '2>/dev/null',
      // names from the shell that could turn into options
      'sed -n 1p *',
      'sort *.txt',
      'find * -name x',
      'git diff *',
      'rg x *',
      'cat -*',
      'grep src/* a.txt',
      // outside the project
      'cat /etc/passwd',
      'cat ../other/a.txt',
      'cat src/../../a.txt',
      'cat ~/.ssh/id_rsa',
      'cat ~root/a.txt',
      'ls /',
      'echo /home/*',
      `cat ${HOME}-other/a.txt`,
      `cat ${HOME}/../other/a.txt`,
      'cd .. && ls',
      'cd && ls',
      'cd - && ls',
      'cd src; cat a.txt',
      'ls && cd src && ls',
      'grep -f /etc/passwd a.txt',
      'grep -e x /etc/passwd',
      'grep -ex /etc/passwd',
      'git diff --no-index /etc/passwd a.txt',
      'git show HEAD:../a.txt',
      'find /etc -name x',
      // secrets
      'cat .env',
      'cat src/.ENV',
      'cat .env.local',
      'cat .en*',
      'cat .e?v',
      'cat conf/*',
      'cat conf/*.local',
      'cat conf/prod.env',
      'grep KEY .env',
      'grep -r KEY .',
      'grep -r KEY',
      `grep -r KEY ${HOME}`,
      'grep -rn KEY src',
      'diff src lib',
      "grep -r KEY . --include='.env*'",
      "grep -r KEY . --include='*.env'",
      "grep -r KEY . --include='*.local'",
      'rg --hidden KEY',
      'rg -uu KEY',
      "rg KEY -g '.env'",
      "rg KEY -g '*.{ts,env}'",
      'git show HEAD:.env',
      'cd conf && cat .env',
      "jq -n 'env'",
      "jq -n '$ENV.OPENCODE_PASSWORD'",
      'wc --files0-from=.env',
      'tail -f a.txt',
    ],
    true,
  );
});

test('it starts in the folder that was given', () => {
  for (const dir of [HOME, HOME + '/src', 'src']) assert.ok(!asks('cat a.txt', USUAL, dir), dir);
  assert.ok(!asks('git status', USUAL, HOME));
  for (const dir of ['/etc', '..', '~', '~/x', 'gpu:/work', HOME + '-other', HOME + '/../x'])
    assert.ok(asks('cat a.txt', USUAL, dir), dir);
  assert.ok(asks('git status', USUAL, HOME + '/src'));
  assert.equal(reads('ls', 'C:\\shop'), null);
  assert.deepEqual(look('cd src && cat a.txt', HOME).files, ['a.txt', 'src/a.txt']);
  assert.deepEqual(look('cat a.txt', 'src').files, ['src/a.txt']);
});

test("someone's own rules come first", () => {
  const with_ = (...more) => [...USUAL, ...more];
  const ask = { action: 'shell', resource: '*', effect: 'ask' };
  assert.ok(asks('ls', with_(ask)));
  assert.ok(asks('ls', []));
  assert.ok(asks('git log', with_({ ...ask, resource: 'git *' })));
  assert.ok(!asks('ls', with_({ ...ask, resource: 'git *' })));
  assert.ok(asks('ls', with_({ action: 'read', resource: '*', effect: 'ask' })));
  const secret = with_({ action: 'read', resource: 'secrets/*', effect: 'deny' });
  assert.ok(!asks('cat src/a.txt', secret));
  for (const line of [
    'cat secrets/a.txt',
    'cat ./secrets//a.txt',
    `cat ${HOME}/secrets/a.txt`,
    'cd secrets && cat a.txt',
    'cat sec*/a.txt',
    'grep -r x secrets',
    'grep -r x src --include=*.ts',
    'rg x',
    'git diff',
  ])
    assert.ok(asks(line, secret), line);
  assert.ok(!free(USUAL, look('ls'), []), 'nothing was asked');
  assert.ok(!free(with_({ ...ask, resource: 'rm *' }), look('ls'), ['ls', 'rm x']));
});
