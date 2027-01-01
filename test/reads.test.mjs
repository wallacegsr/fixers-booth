import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { free, HUNT, hunt, reads } from '../server/reads.ts';

const HOME = '/workspace/shop';
const look = (line, workdir) => reads(line, HOME, workdir);
/** What OpenCode allows when nothing was set. */
const USUAL = [
  { action: '*', resource: '*', effect: 'allow' },
  { action: 'read', resource: '*.env', effect: 'ask' },
  { action: 'read', resource: '*.env.*', effect: 'ask' },
  { action: 'read', resource: '*.env.example', effect: 'allow' },
];
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const folder = (...files) => {
  const dir = mkdtempSync(join(tmpdir(), 'booth-reads-'));
  made.push(dir);
  for (const f of files) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), 'KEY=1\n');
  }
  return dir;
};
/** What is in the project. OpenCode looks there for names that a command doesn't say. */
const SHOP = folder(
  ...['.env', '.env.example', 'a.txt', 'b.txt', 'a.md', 'b.ts', 'src/a.ts', 'src/b.ts', 'src/prod.env', 'lib/a.js'],
  ...['conf/.env', 'conf/.env.json', 'conf/prod.env', 'conf/prod.env.local', 'docs/a.md', 'app/.env', 'app/main.js'],
);
const gitIn = (dir) => spawnSync('git', ['init', '-q', dir]);
gitIn(SHOP);
const finds = (trees, dir) =>
  trees.some((t) => {
    const r = spawnSync('sh', ['-c', HUNT, 'sh', dir, t.bare ? 'git' : '', ...hunt(t)], { encoding: 'utf8' });
    return r.status !== 0 || r.stdout !== '';
  });
const asks = (line, rules = USUAL, workdir, dir = SHOP) => {
  const r = look(line, workdir);
  return !r || !free(rules, r, [line]) || finds(r.trees, dir);
};
const all = (lines, asked, dir) => {
  assert.deepEqual(
    lines.filter((line) => asks(line, USUAL, undefined, dir) !== asked),
    [],
  );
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
      'node -v; command -v rg; date +%F',
      'cat a.{txt,md}',
      'cd src; cat a.txt',
      'ls && cd src && ls',
      '# what changed\ngit diff --stat',
      'wc -l < a.txt; sort < a.txt | head -3',
      'grep -rn theme docs lib; grep -rln theme . --include=*.ts --exclude-dir=node_modules',
      'rg -n theme docs; rg -t ts -l theme; rg -tjs theme lib',
      "printf '%-20s %s\\n' a b; printf '\\n100%%\\n'",
      'diff -r docs lib',
      'sed -n 1p *; cat docs/* lib/*.js',
    ],
    false,
  );
});

test('nor do loops and variables, as long as every command in them only reads', () => {
  all(
    [
      'for f in src/a.ts src/b.ts; do echo "== $f"; sed -n 1,40p "$f"; done',
      'for f in src/*.ts; do head -3 $f; wc -l "$f"; done | sort -rn | head',
      'for d in src lib; do\n  for f in a b; do cat $d/$f.ts; done\ndone',
      "for f in a b; do grep -n 'x' src/${f}.ts || echo none; done",
      'T=src; cat $T/a.ts; head -5 "$T/b.ts"',
      'cat a.txt; echo "exit: $?"; grep -n \'foo$\' a.txt; grep "foo$" a.txt',
      'git diff $(git merge-base main HEAD) -- src',
      'git diff --stat "$(git merge-base origin/main HEAD)"..HEAD',
      '[ -f a.txt ] && cat a.txt',
      'test -d src && ls src || echo none',
      'for f in src/*.ts; do [ -f "$f" ] && echo "== $f" && cat $f; done',
      'BASE=$(git merge-base main HEAD); git log --oneline $BASE..HEAD; echo "$BASE"; git diff "$BASE" -- src',
      'BASE=src; for f in a b; do cat $BASE/$f.ts; done',
      'for f in src/{a,b}.ts; do echo "$f"; head -5 $f; done; wc -l src/{a,b}.ts',
      'grep -q a a.txt; E=$?; echo "exit $E"; printf "%s\\n" $?',
      'grep -rn theme src --include=*.{ts,tsx} | head',
    ],
    false,
  );
  all(
    [
      'for f in a b; do rm $f; done',
      'for f in a b; do cat $f; done; rm a',
      'for f in a b; do cat $f; rm $f; done',
      'for f in a b; do cat $f > $f.txt; done',
      'for f in a b; do cat $f; done > c.txt',
      'for f in rm ls; do $f a.txt; done',
      'for f in -i; do sed $f s/a/b/ a.txt; done',
      'for f in /etc/passwd; do cat $f; done',
      'for f in .. ; do cat $f/a.txt; done',
      'for f in .env; do cat $f; done',
      'for f in e; do cat .${f}nv; done',
      'for f in $(ls); do cat $f; done',
      'for f in a b; do cat $f',
      'for f in a b; cat $f; done',
      'for PATH in .; do ls; done',
      'for f in a; do f=/etc/passwd; done; cat $f',
      'while read f; do cat $f; done',
      'if true; then rm a; fi',
      'rm=x; rm a',
      'T=/etc; cat $T/passwd',
      'T=src || T=/etc; cat $T/passwd',
      'T=/etc | true; cat $T/passwd',
      'T=src cat $T/a.ts',
      'T=src; T=$(rm a); cat $T',
      'PAGER=./run.sh; git log',
      'GIT_DIR=x; git log',
      'path=.; ls',
      'f=a; cat $f:h',
      'f=a; cat $f[1]',
      'f="a b"; cat $f',
      'cat $f',
      'f() { rm a; }; f',
      'ls() { rm a; }; ls',
      'git diff $(git merge-base main HEAD; rm a)',
      'git diff $(git merge-base $(rm a) HEAD)',
      'echo $(git log)',
      '[ "a[$(rm a)]" -eq 1 ]',
      "[ 'a[$(rm a)]' -eq 1 ]",
      '[[ a -eq 1 ]]',
      '# $(rm a)\nls',
      "# '\nrm a\n# '",
      // what a loop leaves behind counts for its next round
      'T=a.txt; for f in *.ts; do cat $T; T=conf/.env; done',
      'for f in *.ts; do git status; cd src; done',
      'for f in *.ts; do cat a.txt; cd src; done',
      // when Git fails, there is no word, and the next one takes its place
      'awk $(git merge-base a b) \'BEGIN{system("rm a")}\'',
      'jq $(git merge-base a b) env',
      'B=$(git merge-base a b); awk $B \'BEGIN{system("rm a")}\'',
      'cd src; git log $(git merge-base a b)',
      '$(git merge-base a b) rm a',
      'B=$(git merge-base a b); git log "$B--output=a.txt"',
      'B=$(git merge-base a b); git diff "$B/etc/passwd" a.txt',
      'git diff $(git merge-base a b)--output=a.txt',
      // the shells calculate, and zsh runs what it finds on the way
      '[ PATH++ -eq 1 ]; cat a.txt',
      "test 'a[$(rm a)]' -gt 1",
      "printf %d 'a[$(rm a)]'",
      "printf '%*d' 'a[$(rm a)]' 1",
      "printf '%5.*s' 'a[$(rm a)]' 1",
      "printf 'x%n' PATH; cat a.txt",
      "printf -v PATH '%s' .; cat a.txt",
      'for f in %n; do printf $f PATH; done; printf %%n$f PATH',
      // when Git fails, what comes after "&&" does not run
      'f=conf/.env; B=$(git merge-base a b) && f=a.txt; cat $f',
      'B=$(git merge-base a b) && cd /workspace/shop && git status; cd src; git status',
      // any number, a longer name, several words
      'false; grep -r KEY app$?',
      'N=$?; cat .en$N',
      'file=/etc/passwd; f=a; cat $f{ile,x}',
      'file=/etc/passwd; f=a; cat $f\\\nile',
      'U=x; echo $U\\\nSER',
      'for f in *; do for g in $f; do cat "$g"; done; done',
      'for f in *; do cat src/$f; done',
      // sh leaves these as they are
      'grep -v {-n,-i} /etc/passwd',
      'uniq {-c,-d} {-u,-i}',
      'for f in {-i,-n}; do cat /etc/passwd; done',
    ],
    true,
  );
});

test('awk and sed can print, but not write or start anything', () => {
  all(
    [
      "awk 'NR>=10 && NR<=20' a.txt",
      "awk '{print $1, $2}' a.txt | sort | uniq -c",
      "awk -F: '{ if ($1 > 2) print $0 }' a.txt",
      'awk \'/^export/ {print FILENAME ":" FNR}\' src/a.ts src/b.ts',
      "sed -e 1,5p -e '/a/d' a.txt",
      "sed -n '5p;10,20p' a.txt",
      "sed 's|src/|lib/|g' a.txt",
      "sed -n '/^[[:space:]]*[a-z_-]*:/p' a.txt; sed 's#[^a]#x#; s,a,b,' a.txt",
      'awk \'FNR==1{print "== " FILENAME} {n++; sum += $2} END {printf "%d of %s\\n", n, sum/n}\' a.txt',
      'awk \'/^## /{on=0} /^## Look/{on=1}\non && !/^[[:space:]]*$/ {print FNR ": " $0\n}\' a.txt',
      "awk '{ print $1,\n  $2; if (length($0) > 120) print FILENAME }' src/*.ts",
      "awk -v n=3 'NR>n{for(i=1;i<=NF;i++) c[$i]++} END{for (w in c) print c[w], w}' a.txt",
      'awk \'{gsub(/"/, ""); split($0, p, ":"); print toupper(substr(p[1], 1, 3)) " | " p[2]}\' a.txt',
    ],
    false,
  );
  all(
    [
      'awk \'{print > "b.txt"}\' a.txt',
      'awk \'{print >> "b.txt"}\' a.txt',
      'awk \'{print | "sh"}\' a.txt',
      'awk \'BEGIN {system("rm a.txt")}\'',
      'awk \'BEGIN {"rm a.txt" | getline}\'',
      'awk \'BEGIN {print ENVIRON["OPENCODE_PASSWORD"]}\'',
      'awk -f run.awk a.txt',
      "awk -v 'x=1' -f run.awk a.txt",
      'awk 1 .env',
      'awk 1 /etc/passwd',
      "sed -n -e 1p -e 'w b.txt' a.txt",
      "sed -n '1p;w b.txt' a.txt",
      "sed 's|a|b|w c.txt' a.txt",
      "sed 's|a|b|e' a.txt",
      "sed '1r /etc/passwd' a.txt",
      'sed -f run.sed a.txt',
      // where a text or a pattern ends, and what belongs to a "print"
      'awk \'$0!="{"{print > "b.txt"}\' a.txt',
      'awk \'NR==1&&$0!="{"{print | "sh"}\' a.txt',
      'awk \'{for(print > "b.txt";i<0;);}\' a.txt',
      'awk \'{print $1,\n$2 > "b.txt"}\' a.txt',
      'awk \'{print ($1\n) > "b.txt"}\' a.txt',
      'awk \'{print \\\n > "b.txt"}\' a.txt',
      'awk \'/[/]/{print > "b.txt"}#/\' a.txt',
      'awk \'{x = 4 /2; print > "b.txt" /1}\' a.txt',
      'awk \'{print "a\\"" > "b.txt"}\' a.txt',
      'awk \'{print "#" > "b.txt"}\' a.txt',
      'awk \'BEGIN{f="system"; @f("rm a.txt")}\'',
      'awk \'{ $/"/; print | "sh" }#"\' a.txt',
      'awk \'{ 1e3length/"/; print | "sh" }#"\' a.txt',
      'awk \'BEGIN { x = 1e3getline < "conf/.env"; print }\'',
      'awk \'BEGIN { x = 0x1getline < "conf/.env"; print }\'',
      'awk \'{switch(x){case /"/: print > "b.txt"}}#"\' a.txt',
      'awk \'BEGIN{while(("rm a.txt" | getline x) > 0);}\'',
      'awk \'BEGIN{ARGV[1]="conf/.env"} 1\' a.txt',
      "awk 'BEGIN{for(k in SYMTAB) print k}'",
      "awk -v 'ENVIRON=1' 1 a.txt",
      'awk 1 a.txt -f run.awk',
      'awk 1 ARGV=x a.txt',
      "sed -n '/[]/p;s/a]/w src/g' a.txt",
      "sed -n '/[[:alpha:]/p;s/a]/w src/g' a.txt",
      "sed 's/[/]a/b/w c.txt' a.txt",
      "sed 's/[\\]/]/w c.txt' a.txt",
      "sed 's/a/b\\/;w c.txt' a.txt",
      "sed -n 'w b.txt' -e p a.txt",
      "sed -n p a.txt -e 'w b.txt'",
      "sed 's/a/b/;e' a.txt; sed '$!N;P;D' a.txt",
    ],
    true,
  );
});

test('the parts of Git that look around are fine, the ones that change something are not', () => {
  all(
    [
      'git -C . log --oneline -5',
      `git -C ${HOME} status --short`,
      'git stash list && git stash show -p stash@{0}',
      'git remote -v; git tag --list; git worktree list; git reflog -5',
      "git grep -n 'theme' -- src",
      'git log -L10,20:src/a.ts --no-patch',
      'git branch -a --contains HEAD; git branch --merged main; git tag -l "v*" --points-at HEAD; git branch --points-at HEAD',
      'git diff -M50 main -- src; git show-ref --heads; git diff-tree -r --name-only HEAD',
      'git stash list --date=short; git log -n 3 --format=%H -- src',
    ],
    false,
  );
  all(
    [
      'git stash',
      'git stash pop',
      'git stash -p list',
      'git stash --staged list',
      'git stash -u show',
      'git branch --list a; git branch a',
      'git branch -v a',
      'git tag v1 --sort=x',
      'git stash drop stash@{0}',
      'git remote add x y',
      'git tag v1',
      'git tag -d v1',
      'git worktree add ../x',
      'git reflog expire --all',
      'git checkout -- a.txt',
      'git fetch',
      'git -C .. log',
      'git -C /etc log',
      'git grep -O./run.sh x',
      'git grep --open-files-in-pager=./run.sh x',
      'git config core.pager ./run.sh',
    ],
    true,
  );
});

test('a search through everything says where to look for secrets first', () => {
  const trees = (line, workdir) => look(line, workdir)?.trees.map(({ at, only, skip }) => [at, ...only, ...skip]);
  assert.deepEqual(trees('grep -rn theme src'), [['src']]);
  assert.deepEqual(trees('grep -rn theme'), [['.']]);
  assert.deepEqual(trees('cd src && grep -rn theme .'), [['.'], ['src']], 'nobody knows whether cd works');
  assert.deepEqual(trees('grep -rn x . --exclude-dir=node_modules --exclude-dir=dist'), [
    ['.', 'node_modules', 'dist'],
  ]);
  assert.deepEqual(trees("grep -rn x . --exclude-dir='*'"), [['.']]);
  assert.deepEqual(trees('grep -rn x src --include=*.ts'), [['src', '*.ts']]);
  assert.deepEqual(trees('diff -r src lib'), [['src'], ['lib']]);
  assert.deepEqual(trees('cat conf/*'), [['conf', '*']]);
  assert.deepEqual(trees('for d in src lib; do grep -r x $d; done'), [['src'], ['lib']]);
  assert.equal(trees('grep -r x /etc'), undefined);
  assert.equal(trees('grep -r x ..'), undefined);
});

test('and it finds them', () => {
  const clean = folder('src/a.ts', 'src/deep/b.ts', '.env.example', 'x/c.js');
  const lines = [
    'grep -rn KEY .',
    'grep -rn KEY . --include=*.ts',
    "grep -rn KEY . --include='*.json'",
    "rg KEY -g '*.json'",
    'rg -t json KEY',
    'rg KEY src',
    'rg --hidden KEY',
    'rg KEY',
    'diff -rN x src',
    'git diff x src',
    'cat src/*',
    'cat src/*/*',
    'grep -rn KEY . --exclude-dir=CONF',
    'grep -rn KEY . --exclude-dir=conf',
    'for f in *; do cat "$f"; done',
    'for f in *; do cat $f; done',
    'cat *',
    'ls src/*',
  ];
  const asked = (...files) => {
    for (const f of files) {
      mkdirSync(dirname(join(clean, f)), { recursive: true });
      writeFileSync(join(clean, f), 'KEY=1\n');
    }
    const got = lines.filter((line) => asks(line, USUAL, undefined, clean));
    for (const f of files) rmSync(join(clean, f));
    return got;
  };
  assert.deepEqual(asked(), []);
  assert.deepEqual(asked('conf/.env'), [
    'grep -rn KEY .',
    'rg -t json KEY',
    'rg --hidden KEY',
    'grep -rn KEY . --exclude-dir=CONF',
  ]);
  assert.deepEqual(asked('conf/.env.json').slice(0, 4), [
    'grep -rn KEY .',
    "grep -rn KEY . --include='*.json'",
    "rg KEY -g '*.json'",
    'rg -t json KEY',
  ]);
  const safe = ['grep -rn KEY . --include=*.ts', "grep -rn KEY . --include='*.json'", "rg KEY -g '*.json'"];
  const names = ['for f in *; do cat "$f"; done', 'for f in *; do cat $f; done', 'cat *', 'ls src/*'];
  assert.deepEqual(
    asked('src/prod.env'),
    lines.filter((line) => ![...safe, ...names].includes(line)),
  );
  assert.ok(asked('src/deep/prod.env').includes('cat src/*/*'));
  // "$f" is one name, and without the quotes it can be several
  assert.deepEqual(asked('a .env b'), ['for f in *; do cat $f; done']);
  gitIn(clean);
  assert.ok(!asked('src/prod.env').includes('git diff x src'), 'in Git, it is about what Git knows');
  writeFileSync(join(clean, '.git/HEAD'), 'broken');
  assert.ok(asked('src/prod.env').includes('git diff x src'), 'but Git has to work there');
  // a name that looks like an option
  assert.ok(asks('awk 1 *', USUAL, undefined, folder('a=b')) && !asks('awk 1 *', USUAL, undefined, folder('a')));
  assert.deepEqual(asked('-n'), ['for f in *; do cat "$f"; done', 'for f in *; do cat $f; done', 'cat *']);
});

test('everything else is for you to decide', () => {
  all(
    [
      '',
      ' ; ls',
      'rm -rf src',
      'npm test',
      'node -e 1',
      'node a.js',
      'npm --version; npm ci',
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
      'cat a.{txt,md} > b.txt',
      'cat {a,/etc/passwd}',
      'cat .{env,txt}',
      '{rm,a.txt}',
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
      'npm --version',
      'ls; >/dev/null',
      '< a.txt',
      'cat < /etc/passwd',
      'cat < .env',
      'cat <<< a',
      'cat <> b.txt',
      'for f in a; do cat; done < a.txt',
      '2>/dev/null',
      // names from the shell that could turn into options
      'find * -name x',
      'cat -*',
      // values that some programs take for files
      'git diff -U /etc/passwd a.txt',
      'grep --context theme /etc/passwd',
      'grep --regexp= /etc/passwd',
      'grep --regexp= conf/.env',
      'rg --regexp= /etc/passwd',
      'rg --iglob= KEY conf/.env',
      'diff --exclude= /etc/passwd a.txt',
      'git branch --sort= new',
      'tree -Io x a.txt',
      'tree -Lo 1 a.txt',
      'head a.txt -n /etc/passwd',
      'head a.txt -n* /etc/passwd',
      'head -n* a.txt',
      'cut -c1-40 a.txt -d conf/.env',
      'sort a.txt -k /etc/passwd',
      'diff a.txt b.txt -U /etc/passwd',
      'grep -e x a.txt -m .env',
      'grep src/* a.txt',
      // outside the project
      'cat /etc/passwd',
      'cat ../other/a.txt',
      'cat src/../../a.txt',
      'cat ~/.ssh/id_rsa',
      'cat ~root/a.txt',
      'ls -d {,a}~/',
      "cat ''~/a.txt",
      '""=ls',
      'f=""; cat "$f"~/a.txt',
      'ls {,a}=ls',
      'cat .?/a.txt',
      'cat .*/a.txt',
      'cat src/.?/.?/a.txt',
      'cat .[.]/a.txt',
      'for f in .?; do cat $f/a.txt; done',
      'ls /',
      'echo /home/*',
      `cat ${HOME}-other/a.txt`,
      `cat ${HOME}/../other/a.txt`,
      'cd .. && ls',
      'cd && ls',
      'cd - && ls',
      'cd src; cat ../../a.txt',
      'cd "$HOME" && ls',
      'cd src; git status',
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
      'rg --files --json KEY conf/.env',
      'rg --hidden --files -c KEY .',
      "grep -rn KEY . --exclude=x --include='*.ts'",
      'cat conf/.env/',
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
