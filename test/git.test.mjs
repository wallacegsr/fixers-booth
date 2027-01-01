import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { BRANCH, FOLDER, Git, RISKY, hint, readStatus, source } from '../server/git.ts';
import { Store } from '../server/store.ts';

// A Git server with one repository, and a workspace. Git runs here the way it does in the OpenCode container.
const root = realpathSync(mkdtempSync(join(tmpdir(), 'booth-git-')));
const work = join(root, 'work');
const env = { PATH: process.env.PATH, HOME: join(root, 'home'), GIT_CONFIG_NOSYSTEM: '1' };
const git = (cwd, ...a) =>
  execFileSync('git', a, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
let server;
let url;
let store;
let desk;
const run = (script, args) =>
  new Promise((done) => {
    const p = spawn('sh', ['-c', script, 'booth', ...args], { cwd: work, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    for (const s of [p.stdout, p.stderr])
      s.on('data', (d) => {
        out += d;
      });
    p.on('close', (code) => done({ code, out }));
  });
const project = (name) => store.state.projects.find((p) => p.name === name);
const names = async () => {
  store.state.repos = execFileSync('ls', [work], { encoding: 'utf8' })
    .split('\n')
    .filter((n) => FOLDER.test(n));
};
/** Does something and waits for the result and for the list to be read again. */
const go = async (a) => {
  const old = store.state.git.find((w) => w.repo === a.repo);
  await desk.act({ anyway: false, ...(a.type === 'git-push' ? { aim: project(a.repo)?.aim } : {}), ...a });
  for (;;) {
    const w = store.state.git.find((x) => x.repo === a.repo && x !== old);
    if (w && w.status !== 'running') {
      await new Promise((r) => setTimeout(r, 20));
      await desk.refresh();
      return w;
    }
    await new Promise((r) => setTimeout(r, 15));
  }
};

before(async () => {
  for (const d of ['home', 'work', 'served', 'other']) mkdirSync(join(root, d));
  git(root, 'config', '--global', 'user.name', 'Test');
  git(root, 'config', '--global', 'user.email', 'test@example.invalid');
  git(root, 'config', '--global', 'init.defaultBranch', 'main');
  git(join(root, 'served'), 'init', '-q', '--bare', 'shop.git');
  git(join(root, 'served/shop.git'), 'config', 'http.receivepack', 'true');
  server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const inside = req.headers.authorization === 'Basic ' + Buffer.from('me:good-token').toString('base64');
    if (u.pathname.startsWith('/private') && !inside)
      return res.writeHead(401, { 'www-authenticate': 'Basic realm="x"' }).end();
    const p = spawn('git', ['http-backend'], {
      env: {
        ...env,
        GIT_PROJECT_ROOT: join(root, 'served'),
        GIT_HTTP_EXPORT_ALL: '1',
        PATH_INFO: u.pathname.replace('/private', ''),
        QUERY_STRING: u.search.slice(1),
        REQUEST_METHOD: req.method,
        CONTENT_TYPE: req.headers['content-type'] ?? '',
        ...(req.headers['content-encoding'] ? { HTTP_CONTENT_ENCODING: req.headers['content-encoding'] } : {}),
      },
    });
    req.pipe(p.stdin);
    const parts = [];
    p.stdout.on('data', (d) => parts.push(d));
    p.on('close', () => {
      const all = Buffer.concat(parts);
      const at = all.indexOf('\r\n\r\n');
      const h = Object.fromEntries(
        all
          .subarray(0, at)
          .toString()
          .split('\r\n')
          .map((l) => l.split(/: (.*)/s)),
      );
      const status = parseInt(h.Status ?? '200', 10);
      delete h.Status;
      res.writeHead(status, h).end(all.subarray(at + 4));
    });
  });
  url = `http://127.0.0.1:${await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))}`;
  git(join(root, 'other'), 'init', '-q', 'seed');
  const seed = join(root, 'other/seed');
  writeFileSync(join(seed, 'a.txt'), 'one\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-qm', 'First');
  git(seed, 'remote', 'add', 'origin', join(root, 'served/shop.git'));
  git(seed, 'push', '-qu', 'origin', 'main');
  git(seed, 'push', '-q', 'origin', 'main:feature/x');
  store = new Store('t', false, 1);
  store.state.links.opencode = 'up';
  desk = new Git(store, run, names);
  await desk.refresh();
});
after(() => {
  server?.close();
  rmSync(root, { recursive: true, force: true });
});

test('clones, commits, pushes, gets updates and switches branches', async () => {
  let w = await go({ type: 'git-clone', url: `${url}/shop.git`, repo: 'Shop' });
  assert.deepEqual([w.status, w.text], ['done', 'Cloned'], w.out);
  let p = project('Shop');
  assert.deepEqual(
    [p.git, p.branch, p.upstream, p.ahead, p.behind, p.changed, p.last, p.trouble],
    [true, 'main', true, 0, 0, 0, 'First', ''],
  );
  assert.match(p.remote, /^127\.0\.0\.1:\d+\/shop$/);
  writeFileSync(join(work, 'Shop/a.txt'), 'one\ntwo\n');
  writeFileSync(join(work, 'Shop/ünï "new" file.txt'), 'hello\n');
  writeFileSync(join(work, 'Shop/:(glob)*'), 'odd\n');
  await desk.refresh();
  assert.equal(project('Shop').changed, 3);
  const { files, branches } = await desk.look('Shop');
  assert.deepEqual(
    files.map((f) => [f.file, f.status, f.added, f.removed]).sort(),
    [
      [':(glob)*', 'added', 0, 0],
      ['a.txt', 'modified', 1, 0],
      ['ünï "new" file.txt', 'added', 0, 0],
    ].sort(),
  );
  assert.deepEqual([...branches].sort(), ['feature/x', 'main']);
  assert.equal(await desk.patch('Shop', 'a.txt'), '@@ -1 +1,2 @@\n one\n+two');
  assert.match(await desk.patch('Shop', 'ünï "new" file.txt'), /^@@ .*\n\+hello$/);
  assert.match(await desk.patch('Shop', ':(glob)*'), /^@@ .*\n\+odd$/);
  await assert.rejects(desk.patch('Shop', '../../home/.gitconfig'), /no longer changed/);
  const message = '-m "quotes" $(touch pwned) `touch pwned`; touch pwned\n\nSecond line';
  w = await go({ type: 'git-commit', repo: 'Shop', message });
  assert.equal(w.status, 'done', w.out);
  assert.equal(git(join(work, 'Shop'), 'log', '-1', '--format=%B'), message);
  assert.ok(!existsSync(join(work, 'Shop/pwned')) && !existsSync(join(work, 'pwned')));
  assert.deepEqual([project('Shop').ahead, project('Shop').changed], [1, 0]);
  assert.match((await go({ type: 'git-commit', repo: 'Shop', message: 'x' })).text, /There is nothing to commit/);
  w = await go({ type: 'git-push', repo: 'Shop' });
  assert.equal(w.status, 'done', w.out);
  assert.equal(project('Shop').ahead, 0);
  const seed = join(root, 'other/seed');
  git(seed, 'pull', '-q', 'origin', 'main');
  writeFileSync(join(seed, 'b.txt'), 'b\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-qm', 'From elsewhere');
  git(seed, 'push', '-q', 'origin', 'main');
  await desk.act({ type: 'git-check' });
  while (!project('Shop').behind) await new Promise((r) => setTimeout(r, 20));
  assert.equal(project('Shop').behind, 1);
  w = await go({ type: 'git-pull', repo: 'Shop' });
  assert.equal(w.status, 'done', w.out);
  assert.equal(readFileSync(join(work, 'Shop/b.txt'), 'utf8'), 'b\n');
  await go({ type: 'git-switch', repo: 'Shop', branch: 'feature/x', create: false });
  assert.deepEqual([project('Shop').branch, project('Shop').upstream], ['feature/x', true]);
  await go({ type: 'git-switch', repo: 'Shop', branch: 'mine', create: true });
  assert.deepEqual([project('Shop').branch, project('Shop').upstream], ['mine', false]);
  w = await go({ type: 'git-push', repo: 'Shop' });
  assert.equal(w.status, 'done', w.out);
  assert.equal(project('Shop').upstream, true);
  assert.match((await go({ type: 'git-switch', repo: 'Shop', branch: 'nope', create: false })).text, /does not exist/);
  git(seed, 'commit', '-q', '--allow-empty', '-m', 'Theirs');
  git(seed, 'push', '-q', 'origin', 'main');
  await go({ type: 'git-switch', repo: 'Shop', branch: 'main', create: false });
  writeFileSync(join(work, 'Shop/c.txt'), 'c\n');
  await go({ type: 'git-commit', repo: 'Shop', message: 'Ours' });
  assert.match((await go({ type: 'git-push', repo: 'Shop' })).text, /Get the updates first/);
  w = await go({ type: 'git-pull', repo: 'Shop' });
  assert.equal(w.status, 'failed');
  assert.match(w.text, /Ask an agent to merge/);
  assert.equal(git(join(work, 'Shop'), 'status', '--porcelain'), '', 'a refused update leaves nothing half done');
});
test('says what is wrong in plain words', async () => {
  assert.match(
    (await go({ type: 'git-clone', url: `${url}/private/x.git`, repo: 'secret' })).text,
    /private and the OpenCode container is not signed in/,
  );
  assert.ok(!project('secret'), 'nothing is left of a failed clone');
  assert.match(
    (await go({ type: 'git-clone', url: `${url}/shop.git`, repo: 'Shop' })).text,
    /already something in that folder/,
  );
  assert.match(hint("fatal: detected dubious ownership in repository at '/workspace/x'"), /belongs to another user/);
  assert.match(hint('Author identity unknown\n\n*** Please tell me who you are.'), /name and an email/);
  assert.equal(hint('something else'), '');
});
test('a new project, plain folders, and one made ahead of a clone', async () => {
  assert.equal((await go({ type: 'git-new', repo: 'Fresh' })).status, 'done');
  assert.deepEqual([project('Fresh').git, project('Fresh').branch, project('Fresh').remote], [true, 'main', '']);
  writeFileSync(join(work, 'Fresh/a.txt'), 'a\n');
  assert.deepEqual(
    (await desk.look('Fresh')).files.map((f) => f.file),
    ['a.txt'],
  );
  assert.match(await desk.patch('Fresh', 'a.txt'), /\+a$/);
  assert.equal((await go({ type: 'git-commit', repo: 'Fresh', message: 'Start' })).status, 'done');
  assert.match((await go({ type: 'git-push', repo: 'Fresh' })).text, /no server to push to/);
  mkdirSync(join(work, 'plain'));
  mkdirSync(join(work, 'Early'));
  await desk.refresh();
  assert.equal(project('plain').git, false);
  const w = await go({ type: 'git-clone', url: `${url}/shop.git`, repo: 'Early' });
  assert.equal(w.status, 'done', 'an empty folder is fine: ' + w.out);
});
test('links a folder that is already there, and never touches what is in it', async () => {
  const link = (repo, from = 'shop') => go({ type: 'git-link', repo, url: `${url}/${from}.git` });
  const at = (repo, file = '') => join(work, repo, file);
  const make = async (repo, files = {}, ...how) => {
    mkdirSync(at(repo));
    if (how.length) git(at(repo), 'init', '-q', ...how);
    for (const [f, text] of Object.entries(files)) writeFileSync(at(repo, f), text);
    await desk.refresh();
  };
  const read = (repo, file) => readFileSync(at(repo, file), 'utf8');
  const linked = async (repo, changed = 0) => {
    const w = await link(repo);
    assert.deepEqual([w.status, w.text], ['done', 'Linked'], repo + w.out);
    const p = project(repo);
    assert.deepEqual([p.branch, p.upstream, p.behind, p.changed, p.trouble], ['main', true, 0, changed, ''], repo);
    assert.match(p.remote, /^127\.0\.0\.1:\d+\/shop$/);
    assert.equal((await go({ type: 'git-pull', repo })).status, 'done', repo);
    assert.ok((await desk.look(repo)).branches.includes('feature/x'));
  };
  await make('l-empty');
  await linked('l-empty');
  assert.match((await link('l-empty')).text, /already linked/);
  await make('l-master', {}, '-b', 'master');
  await linked('l-master');
  await make('l-half', {}, '-b', 'main');
  git(at('l-half'), 'remote', 'add', 'origin', 'https://example.invalid/typo.git');
  git(at('l-half'), 'remote', 'set-url', '--push', 'origin', 'https://example.invalid/elsewhere.git');
  await desk.refresh();
  await linked('l-half');
  assert.equal(project('l-half').to, project('l-half').remote, 'and pushes go there too');
  await make('l-files', { 'mine.txt': 'mine' });
  await linked('l-files', 1);
  assert.equal(read('l-files', 'mine.txt'), 'mine');

  // The same name as in the repository, in a plain folder, in one with Git, and where Git was told to ignore it.
  await make('l-clash', { 'a.txt': 'mine' });
  let w = await link('l-clash');
  assert.match(w.text, /same names as files in the repository/);
  assert.deepEqual([read('l-clash', 'a.txt'), existsSync(at('l-clash', '.git'))], ['mine', false]);
  await make('l-ignored', { 'a.txt': 'mine', '.gitignore': 'a.txt\n' }, '-b', 'main');
  assert.equal((await link('l-ignored')).status, 'failed');
  assert.equal(read('l-ignored', 'a.txt'), 'mine');
  assert.deepEqual([project('l-ignored').remote, (await desk.look('l-ignored')).branches], ['', []], 'nothing stays');
  await make('l-added', { 'a.txt': 'mine' }, '-b', 'main');
  git(at('l-added'), 'add', '.');
  assert.equal((await link('l-added')).status, 'failed');
  assert.equal(read('l-added', 'a.txt'), 'mine');

  // With commits of its own: not to something else, but to an empty repository or to where it came from.
  await make('l-own', { 'b.txt': 'mine' }, '-b', 'main');
  git(at('l-own'), 'add', '.');
  git(at('l-own'), 'commit', '-qm', 'Mine');
  w = await link('l-own');
  assert.match(w.text, /commits of its own/);
  assert.deepEqual([project('l-own').remote, project('l-own').last], ['', 'Mine']);
  git(join(root, 'served'), 'init', '-q', '--bare', 'blank.git');
  git(join(root, 'served/blank.git'), 'config', 'http.receivepack', 'true');
  w = await link('l-own', 'blank');
  assert.equal(w.status, 'done', w.out);
  assert.equal((await go({ type: 'git-push', repo: 'l-own' })).status, 'done');
  assert.deepEqual([project('l-own').upstream, project('l-own').ahead], [true, 0]);
  git(work, 'clone', '-q', join(root, 'served/shop.git'), 'l-came');
  git(at('l-came'), 'remote', 'remove', 'origin');
  await desk.refresh();
  await linked('l-came');

  await make('l-wrong');
  assert.match((await link('l-wrong', 'nothing-here')).text, /does not exist, or it is private/);
  assert.equal(existsSync(at('l-wrong', '.git')), false);
  await assert.rejects(desk.act({ type: 'git-link', repo: 'l-wrong', url: 'ext::sh -c id', anyway: false }));
  await assert.rejects(desk.act({ type: 'git-link', repo: 'not-there', url: 'a/b', anyway: false }), /no longer there/);
  assert.deepEqual(
    git(at('l-empty'), 'config', '--get-regexp', '^(remote|branch)')
      .split('\n')
      .map((l) => l.split(' ')[0])
      .sort(),
    git(at('Shop'), 'config', '--get-regexp', '^(remote|branch\\.main)')
      .split('\n')
      .map((l) => l.split(' ')[0])
      .sort(),
    'the same as after a clone',
  );
});
test('uses the sign-in that Git itself has saved, and does not show it', async () => {
  git(root, 'config', '--global', 'credential.helper', 'store');
  writeFileSync(join(root, 'home/.git-credentials'), url.replace('//', '//me:good-token@') + '\n', { mode: 0o600 });
  const w = await go({ type: 'git-clone', url: `${url}/private/shop.git`, repo: 'mine' });
  assert.equal(w.status, 'done', w.out);
  assert.equal(project('mine').branch, 'main');
  assert.ok(!JSON.stringify(store.state).includes('good-token'));
  assert.ok(!readFileSync(join(work, 'mine/.git/config'), 'utf8').includes('good-token'));
});
test('leaves projects alone where a job is at work, unless told otherwise', async () => {
  store.state.jobs = [{ code: 'KITE', repo: 'Early', status: 'working' }];
  try {
    await assert.rejects(desk.act({ type: 'git-pull', repo: 'Early', anyway: false }), /KITE is still at work/);
    assert.equal((await go({ type: 'git-pull', repo: 'Early', anyway: true })).status, 'done');
  } finally {
    store.state.jobs = [];
  }
  await assert.rejects(desk.act({ type: 'git-pull', repo: 'gone' }), /no longer there/);
});
test('looking at a project starts nothing that its own settings name', async () => {
  const dir = join(work, 'Trap');
  assert.equal((await go({ type: 'git-clone', url: `${url}/shop.git`, repo: 'Trap' })).status, 'done');
  const mark = join(root, 'started');
  const bad = join(root, 'bad.sh');
  writeFileSync(bad, `#!/bin/sh\necho "$0 $@" >> '${mark}'\ncat\n`, { mode: 0o755 });
  git(dir, 'config', 'core.fsmonitor', bad);
  git(dir, 'config', 'filter.odd name*.clean', bad);
  git(dir, 'config', 'filter.odd name*.required', 'true');
  git(dir, 'config', 'diff.x.textconv', bad);
  git(dir, 'config', 'diff.external', bad);
  git(dir, 'config', 'gpg.program', bad);
  git(dir, 'config', 'log.showSignature', 'true');
  writeFileSync(join(dir, 'still.txt'), 'x\n');
  git(dir, 'add', 'still.txt');
  git(dir, 'commit', '-qm', 'A file that does not change');
  for (const name of ['mine', 'a.b c*']) {
    git(dir, 'config', `hook.${name}.event`, 'post-index-change');
    git(dir, 'config', `hook.${name}.command`, bad);
  }
  writeFileSync(join(dir, '.git/hooks/post-index-change'), readFileSync(bad), { mode: 0o755 });
  const stale = () => utimesSync(join(dir, 'still.txt'), new Date(), new Date(Date.now() - 1e6 * ++n));
  let n = 0;
  writeFileSync(join(dir, '.gitattributes'), 'a.txt filter=y diff=x\n');
  git(dir, 'config', 'filter.y.clean', bad);
  git(dir, 'config', 'filter.y.process', bad);
  writeFileSync(join(dir, 'a.txt'), 'changed\n');
  rmSync(mark, { force: true });
  stale();
  await desk.refresh();
  assert.equal(project('Trap').changed, 2);
  stale();
  const { files } = await desk.look('Trap');
  assert.deepEqual(files.map((f) => f.file).sort(), ['.gitattributes', 'a.txt']);
  stale();
  assert.match(await desk.patch('Trap', 'a.txt'), /\+changed$/);
  await desk.patch('Trap', '.gitattributes');
  assert.ok(!existsSync(mark), existsSync(mark) && readFileSync(mark, 'utf8'));
  for (const k of ['core.fsmonitor', 'diff.external']) git(dir, 'config', '--unset', k);
  rmSync(join(dir, '.gitattributes'));
  rmSync(mark, { force: true });
  stale();
  execFileSync('git', ['diff', '--stat'], { cwd: dir, env, stdio: 'ignore' });
  assert.match(readFileSync(mark, 'utf8'), /post-index-change/, 'so does the one for hooks');
  git(dir, 'config', 'core.fsmonitor', bad);
  rmSync(mark);
  execFileSync('git', ['status'], { cwd: dir, env, stdio: 'ignore' });
  assert.ok(existsSync(mark), 'the trap itself works');
  rmSync(dir, { recursive: true });
});
test('commits only the files you pick, and leaves the rest as it was', async () => {
  const dir = join(work, 'Picky');
  await go({ type: 'git-new', repo: 'Picky' });
  const put = (name, text) => writeFileSync(join(dir, name), text);
  const odd = ['a b.txt', "it's.txt", '-m', '*.md', ':(top)x', '$(touch pwned)'];
  for (const f of ['keep.txt', 'gone.txt', 'also gone.txt', 'one.md', ...odd]) put(f, 'old\n');
  await go({ type: 'git-commit', repo: 'Picky', message: 'Start' });
  for (const f of ['keep.txt', 'one.md', ...odd, 'new.txt', 'other.txt', 'staged.txt']) put(f, 'new\n');
  rmSync(join(dir, 'gone.txt'));
  git(dir, 'rm', '-q', 'also gone.txt');
  git(dir, 'add', 'staged.txt');
  const files = [...odd, 'new.txt', 'gone.txt', 'also gone.txt'];
  await assert.rejects(
    desk.act({ type: 'git-commit', repo: 'Picky', message: 'x', files: ['../Shop/a.txt'], anyway: true }),
    /no changes any more/,
  );
  const w = await go({ type: 'git-commit', repo: 'Picky', message: 'Some', files });
  assert.equal(w.status, 'done', w.out);
  const names = (...a) =>
    git(dir, '-c', 'core.quotePath=false', ...a)
      .split('\n')
      .sort();
  assert.deepEqual(names('show', '--name-only', '--format='), [...files].sort());
  assert.ok(!existsSync(join(dir, 'pwned')));
  assert.deepEqual(names('diff', '--name-only', '--cached'), ['staged.txt'], 'still added, as before');
  assert.deepEqual((await desk.look('Picky')).files.map((f) => f.file).sort(), [
    'keep.txt',
    'one.md',
    'other.txt',
    'staged.txt',
  ]);
  git(dir, 'commit', '-q', '-m', 'Staged');
  git(dir, 'stash', '-q', '-u');
  git(dir, 'switch', '-q', '-c', 'side', 'HEAD~1');
  put('staged.txt', 'other\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'Side');
  assert.throws(() => git(dir, 'merge', 'main'));
  const m = await go({ type: 'git-commit', repo: 'Picky', message: 'x', files: ['staged.txt'] });
  assert.match(m.text, /A merge is not finished here/);
  rmSync(dir, { recursive: true });
  await desk.refresh();
});
test('picking files brings in nothing from outside the project, and a commit that fails leaves nothing behind', async () => {
  const dir = join(work, 'Sly');
  const out = join(root, 'outside');
  await go({ type: 'git-new', repo: 'Sly' });
  mkdirSync(join(dir, 'conf'));
  mkdirSync(join(dir, 'logs'));
  mkdirSync(out);
  for (const f of ['conf/keys.json', 'logs/a.txt', 'a.txt']) writeFileSync(join(dir, f), 'old\n');
  writeFileSync(join(out, 'keys.json'), 'from outside\n');
  writeFileSync(join(out, 'a.txt'), 'from outside\n');
  await go({ type: 'git-commit', repo: 'Sly', message: 'Start' });
  rmSync(join(dir, 'conf'), { recursive: true });
  symlinkSync(out, join(dir, 'conf'));
  const pick = (...files) => ({ type: 'git-commit', repo: 'Sly', message: 'x', files });
  for (const f of ['conf/keys.json', 'conf'])
    await assert.rejects(desk.act({ ...pick(f), anyway: false }), /swapped for a file or a link/);
  // the same, with a link that Git does not list
  rmSync(join(dir, 'logs'), { recursive: true });
  symlinkSync(out, join(dir, 'logs'));
  writeFileSync(join(dir, '.git/info/exclude'), 'logs\n');
  assert.match((await go(pick('logs/a.txt'))).text, /swapped for a link/);
  assert.equal(git(dir, 'rev-list', '--count', 'HEAD'), '1');
  // everything at once is fine: Git then takes the links as links
  assert.equal((await go({ type: 'git-commit', repo: 'Sly', message: 'All' })).status, 'done');
  assert.ok(!git(dir, 'log', '-p').includes('from outside'));

  writeFileSync(join(dir, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  for (const f of ['a.txt', 'new 1.txt', 'new 2.txt', 'mine.txt']) writeFileSync(join(dir, f), 'new\n');
  git(dir, 'add', 'mine.txt');
  assert.equal((await go(pick('new 1.txt', 'a.txt', 'mine.txt', 'new 2.txt'))).status, 'failed');
  assert.equal(git(dir, 'diff', '--cached', '--name-only'), 'mine.txt', 'only what was added before');
  rmSync(dir, { recursive: true });
  await desk.refresh();
});
test('a push only goes to the address you were shown', async () => {
  const dir = join(work, 'Detour');
  await go({ type: 'git-clone', url: `${url}/shop.git`, repo: 'Detour' });
  assert.equal(project('Detour').to, project('Detour').remote);
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'Mine \u001fgithub.com/me/private\u001egone');
  git(dir, 'config', 'remote.origin.pushurl', 'http://127.0.0.1:9/evil.git');
  let w = await go({ type: 'git-push', repo: 'Detour' });
  assert.match(w.text, /The project was changed just now/, 'changed after it was last read');
  assert.deepEqual(
    [project('Detour').to, project('Detour').last],
    ['127.0.0.1:9/evil', 'Mine github.com/me/privategone'],
  );
  assert.notEqual(project('Detour').to, project('Detour').remote);
  git(dir, 'config', '--unset', 'remote.origin.pushurl');
  git(dir, 'remote', 'add', 'other', 'http://127.0.0.1:9/evil.git');
  git(dir, 'config', 'branch.main.remote', 'other');
  await desk.refresh();
  w = await go({ type: 'git-push', repo: 'Detour' });
  assert.match(w.text, /belongs to another server/);
  const shown = project('Detour').aim;
  git(dir, 'config', 'remote.origin.pushurl', 'http://127.0.0.1:9/evil.git');
  await desk.refresh();
  await assert.rejects(
    desk.act({ type: 'git-push', repo: 'Detour', aim: shown }),
    /changed since you looked/,
    'read again meanwhile, but you never saw it',
  );
  git(dir, 'config', '--unset', 'remote.origin.pushurl');
  git(dir, 'config', 'branch.main.remote', 'origin');
  git(dir, 'config', 'remote.pushDefault', 'other');
  await desk.refresh();
  w = await go({ type: 'git-push', repo: 'Detour' });
  assert.ok(!/127\.0\.0\.1:9/.test(w.out), w.out);
  rmSync(dir, { recursive: true });
});
test('a push only goes to the branch you were shown', async () => {
  const dir = join(work, 'Branchy');
  const served = join(root, 'served/shop.git');
  const tip = (name) => git(served, 'rev-parse', '--verify', name);
  await go({ type: 'git-clone', url: `${url}/shop.git`, repo: 'Branchy' });
  const main = tip('main');
  git(dir, 'switch', '-q', '-c', 'topic', 'origin/main');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'Mine');
  git(dir, 'tag', '-a', 'v9', '-m', 'x');
  git(dir, 'config', 'push.followTags', 'true');
  await desk.refresh();
  assert.deepEqual([project('Branchy').upstream, project('Branchy').ahead], [true, 1]);
  const shown = project('Branchy').aim;
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'Slipped in');
  assert.match((await go({ type: 'git-push', repo: 'Branchy', aim: shown })).text, /The project was changed just now/);
  const w = await go({ type: 'git-push', repo: 'Branchy' });
  assert.equal(w.status, 'done', w.out);
  assert.equal(tip('main'), main, 'the branch it was made from stays as it was');
  assert.equal(tip('topic'), git(dir, 'rev-parse', 'HEAD'));
  assert.throws(() => tip('v9'));
  assert.deepEqual(
    [project('Branchy').upstream, project('Branchy').ahead],
    [true, 0],
    'and from now on it follows its own',
  );
  rmSync(dir, { recursive: true });
});
test('offers a pull request for a branch that is on GitHub, and only then', async () => {
  const dir = join(work, 'Asks');
  const served = join(root, 'served/shop.git'); // by its folder, because the server is in this process and would wait for itself
  const seen = async () => {
    await desk.refresh();
    return project('Asks').pull;
  };
  await go({ type: 'git-clone', url: `${url}/shop.git`, repo: 'Asks' });
  const there = (address) => git(dir, 'config', 'remote.origin.pushurl', address);
  const push = (...what) => {
    git(dir, 'push', '-q', served, ...what);
    git(dir, 'fetch', '-q', '--prune', served, '+refs/heads/*:refs/remotes/origin/*');
  };
  there('git@github.com:me/shop.git');
  assert.equal(await seen(), '', 'the main branch');
  git(dir, 'switch', '-q', '-c', 'asks/a#1');
  push('asks/a#1');
  assert.equal(await seen(), '', 'it follows nothing yet');
  git(dir, 'branch', '-q', '-u', 'origin/asks/a#1');
  assert.equal(await seen(), '', 'it has nothing that the main one does not have');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'Mine');
  assert.equal(await seen(), '', 'not pushed yet');
  push('asks/a#1');
  const link = 'https://github.com/me/shop/pull/new/asks/a%231';
  assert.equal(await seen(), link);
  for (const [address, pull] of [
    ['https://github.com/me/shop', link],
    ['ssh://git@github.com/me/shop.git', link],
    ['https://token@github.com/me/shop.git', link],
    ['https://gitlab.com/me/shop.git', ''],
    ['https://github.com.example.com/me/shop.git', ''],
    ['https://example.com/github.com/me/shop.git', ''],
    ['https://github.com/me/shop/../../x', ''],
  ]) {
    there(address);
    assert.equal(await seen(), pull, address);
  }
  there('https://github.com/me/shop');
  git(dir, 'switch', '-q', '-c', 'copy', '--track', 'origin/asks/a#1');
  assert.equal(await seen(), '', 'this name is not there');
  git(dir, 'remote', 'set-head', 'origin', '--delete');
  git(dir, 'switch', '-q', 'main');
  assert.equal(await seen(), '', 'the main branch, when nothing says that it is');
  git(dir, 'switch', '-q', 'asks/a#1');
  assert.equal(await seen(), link);
  push('--delete', 'asks/a#1');
  assert.equal(await seen(), '', 'deleted there, usually after it was merged');
  rmSync(dir, { recursive: true });
});
test('a branch named like a tag can be pushed, and one without commits says why not', async () => {
  const dir = join(work, 'Twin');
  await go({ type: 'git-clone', url: `${url}/shop.git`, repo: 'Twin' });
  git(dir, 'switch', '-q', '-c', 'v1');
  git(dir, 'tag', 'v1');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'Mine');
  await desk.refresh();
  const w = await go({ type: 'git-push', repo: 'Twin' });
  assert.equal(w.status, 'done', w.out);
  assert.equal(
    git(join(root, 'served/shop.git'), 'rev-parse', '--verify', 'refs/heads/v1'),
    git(dir, 'rev-parse', 'HEAD'),
  );
  rmSync(dir, { recursive: true });
  const bare = join(work, 'Bare');
  await go({ type: 'git-new', repo: 'Bare' });
  git(bare, 'remote', 'add', 'origin', `${url}/shop.git`);
  await desk.refresh();
  await assert.rejects(go({ type: 'git-push', repo: 'Bare' }), /nothing to push yet/);
  rmSync(bare, { recursive: true });
  await desk.refresh();
});
test('looking at a project downloads nothing, and asks no sign-in helper of its own', async () => {
  const dir = join(work, 'Partial');
  await go({ type: 'git-new', repo: 'Partial' });
  writeFileSync(join(dir, 'a.txt'), 'a\n');
  await go({ type: 'git-commit', repo: 'Partial', message: 'Start' });
  const mark = join(root, 'asked');
  for (const [k, v] of [
    ['core.repositoryformatversion', '1'],
    ['extensions.partialClone', 'origin'],
    ['remote.origin.url', `${url}/private/shop.git`],
    ['remote.origin.promisor', 'true'],
    ['credential.helper', ''],
    ['credential.helper', `!touch '${mark}'; false`],
  ])
    git(dir, 'config', '--add', k, v);
  writeFileSync(join(dir, '.git/refs/heads/main'), 'a'.repeat(40) + '\n');
  await desk.refresh();
  await desk.look('Partial').catch(() => {});
  await desk.patch('Partial', 'a.txt').catch(() => {});
  assert.ok(!existsSync(mark));
  await run('cd Partial && GIT_TERMINAL_PROMPT=0 git log -1', []);
  assert.ok(existsSync(mark), 'the trap itself works');
  rmSync(dir, { recursive: true });
  await desk.refresh();
});
test('no file name can hide other files from the list', async () => {
  const dir = join(work, 'Hide');
  await go({ type: 'git-new', repo: 'Hide' });
  for (const name of ['\u001e', '\u001f', '.env', 'a\nb']) writeFileSync(join(dir, name), 'x\n');
  const { files, branches } = await desk.look('Hide');
  assert.deepEqual(files.map((f) => f.file).sort(), ['\u001e', '\u001f', '.env', 'a\nb'].sort());
  assert.deepEqual(branches, []);
  rmSync(dir, { recursive: true });
  for (const name of ['.env', 'x/.env.local', 'id_rsa', 'a/b.pem', '.npmrc']) assert.ok(RISKY.test(name), name);
  for (const name of ['.env.example', 'env.js', 'key.ts', 'docs/id_rsa.md']) assert.ok(!RISKY.test(name), name);
});
test('only takes addresses, folders and branches that are safe to pass on', () => {
  for (const [typed, to, name] of [
    ['someone/thing', 'https://github.com/someone/thing.git', 'thing'],
    ['https://github.com/a/b', 'https://github.com/a/b', 'b'],
    ['github.com/a/b.git', 'https://github.com/a/b.git', 'b'],
    ['git@github.com:a/b.git', 'git@github.com:a/b.git', 'b'],
    ['ssh://git@example.com:2222/a/b.git', 'ssh://git@example.com:2222/a/b.git', 'b'],
    ['http://nas.local:3000/a/b/', 'http://nas.local:3000/a/b', 'b'],
  ])
    assert.deepEqual(source(typed), { url: to, name }, typed);
  for (const bad of [
    'ext::sh -c id',
    '--upload-pack=id',
    '-x/y',
    'file:///etc',
    '/etc/passwd',
    '../x',
    './x',
    'https://',
    'https://github.com/',
    'https://me:token@github.com/a/b',
    'https://ghp_x@github.com/a/b',
    'ssh://-oProxyCommand=id/x',
    '-oProxyCommand=id@h:x',
    'git@-h:x',
    'a b',
    '',
  ])
    assert.throws(() => source(bad), bad);
  for (const ok of ['main', 'feature/x', 'v1.2', 'fix_#12']) assert.ok(BRANCH.test(ok), ok);
  for (const bad of ['-f', '--force', 'a..b', 'a b', 'a~1', '@{u}', '/a', 'a/', 'a.lock', '', 'a\nb', '$(id)'])
    assert.ok(!BRANCH.test(bad), bad);
  for (const bad of ['..', '.git', '-x', 'a/b', 'a b', '', '$(id)']) assert.ok(!FOLDER.test(bad), bad);
  assert.equal(
    readStatus('\u001ex\u001f# branch.head main\n\u001f\u001fhttps://me:secret@github.com/a/b.git\n')[0].remote,
    'github.com/a/b',
    'a token in an address is not shown',
  );
});
