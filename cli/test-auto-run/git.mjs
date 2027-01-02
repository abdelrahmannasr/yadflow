// EP-autopilot-run-S08 T13: the runner's own git (R15–R18), on temp repos. Loaded by cli/test-auto-run.mjs.
// Every repo, home folder and global git config is the test's own, under one temp folder: HOME points there,
// GIT_CONFIG_GLOBAL names a temp file and GIT_CONFIG_NOSYSTEM is set, so neither the owner's settings nor the
// system's keychain helper is read. The logins in the environment are made up. Nothing here pushes to a real
// remote: the pushes go to a local bare repo (file://) and to a local https server in a child process.
// The temp global config names a filter `own` (the owner's own filter program): it logs the GH_TOKEN it sees, and
// no call with the owner's login may ever start it. Nothing here changes process.env, PATH or the cwd.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readPlainFile, rmTree, writeFileAtomic } from '../lib.mjs';
import { CHECKS_LOGIN_VARS, LOGIN_VARS, SECRET_NAME, makeEmptyDir, makeZdotDir } from '../auto/session-env.mjs';
import {
  EMPTY_TREE, applyPatch, branchOk, cleanGit, configPaths, gitPath, gitPlaces, gitSnapshot, gitVersion, gitWatch,
  includesOf, ownerGitEnv, ownerGitFiles, parseRaw, patchOf, pushExact, refusedIn, removeRunnerClone, repoUrlOk,
  runnerClone, takeCommit,
} from '../auto/run-git.mjs';

const unix = { skip: process.platform === 'win32' && 'POSIX paths, modes and shell hooks', timeout: 60000 };
const RUN_GIT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'auto', 'run-git.mjs');
const MARKER = 'G-git/R-20270102-0000';
const BRANCH = 'autopilot/R-20270102-0000/EP-x-S01-T01';
const FILE = { allowFile: true };
// The made-up logins planted in the owner's environment: none may reach code a session's git settings start.
const FAKE_LOGINS = {
  GH_TOKEN: 'gh-fake', GITHUB_TOKEN: 'ghp-fake', GITLAB_TOKEN: 'glpat-fake', GH_ENTERPRISE_TOKEN: 'ghe-fake',
  ANTHROPIC_API_KEY: 'sk-fake', CLAUDE_CODE_OAUTH_TOKEN: 'oauth-fake', AWS_SECRET_ACCESS_KEY: 'aws-fake',
  MY_SERVICE_PASSWORD: 'pw-fake', DEPLOY_SECRET: 'deploy-fake',
};
const loginNames = () => new Set([...LOGIN_VARS, ...CHECKS_LOGIN_VARS, ...Object.keys(FAKE_LOGINS)]);
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

// A file made through writeFileAtomic, and an append by open + write (the source scans in cli/test.mjs refuse a
// plain write call).
function put(p, data, mode) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  writeFileAtomic(p, data, mode === undefined ? undefined : { mode });
}
function append(p, data) {
  const fd = fs.openSync(p, 'a');
  try { fs.writeSync(fd, data); } finally { fs.closeSync(fd); }
}

// One test's world: a temp folder with a home, a global config, the owner's environment (with the fake logins),
// the folders cleanEnv needs, a bare repo as the code repo's URL, a main checkout cloned from it, and a session
// worktree added from the main checkout (as `yad worktree add` does), on the lane's branch. The base's
// `.gitattributes` names the owner's filter (`*.own`, and the macro `big`). The filter itself is set in the
// global config only after the repos are made.
function world(tag) {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `yad-s08-git-${tag}-`)));
  const home = path.join(T, 'home');
  fs.mkdirSync(home);
  const gcfg = path.join(T, 'gitconfig');
  put(gcfg, '[user]\n\tname = t\n\temail = t@example.com\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n[uploadpack]\n\tallowFilter = true\n[advice]\n\tdetachedHead = false\n');
  const plain = { PATH: process.env.PATH, HOME: home, TMPDIR: T, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: gcfg, LANG: 'C' };
  const env = { ...plain, ...FAKE_LOGINS };
  const git = (cwd, ...a) => {
    const r = spawnSync('git', a, { cwd, env: plain, encoding: 'utf8' });
    assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const seed = path.join(T, 'seed');
  fs.mkdirSync(seed);
  git(seed, 'init', '-q');
  put(path.join(seed, 'README.md'), 'hello\n');
  put(path.join(seed, 'src', 'a.js'), 'export const a = 1;\n');
  put(path.join(seed, 'gone.txt'), 'to be deleted\n');
  put(path.join(seed, '.gitignore'), 'kept.log\n');
  put(path.join(seed, 'kept.log'), 'tracked although ignored\n');
  put(path.join(seed, '.gitattributes'), '*.dat filter=lfs\n[attr]big filter=own\n*.own filter=own\n');
  put(path.join(seed, 'a.own'), 'own\n');
  put(path.join(seed, '.husky', 'pre-commit'), '#!/bin/sh\nexit 0\n', 0o755);
  git(seed, 'add', '-A');
  git(seed, 'add', '-f', 'kept.log');
  git(seed, 'commit', '-qm', 'base');
  git(seed, 'tag', 'v0');
  const origin = path.join(T, 'origin.git');
  git(T, 'clone', '-q', '--bare', seed, origin);
  const url = pathToFileURL(origin).href;
  const main = path.join(T, 'main');
  git(T, 'clone', '-q', url, main);
  const wt = path.join(T, 'main--EP-x-S01');
  git(main, 'worktree', 'add', '-q', '-b', BRANCH, wt, 'HEAD');
  const baseSha = git(wt, 'rev-parse', 'HEAD');
  const emptyDir = makeEmptyDir({ tmp: T });
  const zdotDir = makeZdotDir({ tmp: T });
  const clean = { marker: MARKER, emptyDir, zdotDir, env, tmp: T };
  // The owner's filter: it logs the login it sees, then passes the content through.
  const filterLog = path.join(T, 'filter.log');
  put(path.join(T, 'own-filter.sh'), `#!/bin/sh\necho "$1 login=\${GH_TOKEN:-none}" >> "${filterLog}"\ncat\n`, 0o755);
  append(gcfg, `[filter "own"]\n\tclean = ${path.join(T, 'own-filter.sh')} clean\n\tsmudge = ${path.join(T, 'own-filter.sh')} smudge\n`);
  // The times the owner's filter ran with the owner's login present.
  const filterWithLogin = () => (readPlainFile(filterLog) ?? '').split('\n').filter((l) => l.includes('login=gh-fake'));
  const done = () => rmTree(T, { within: T });
  return { T, home, gcfg, plain, env, git, seed, origin, url, main, wt, baseSha, clean, filterLog, filterWithLogin, done };
}

// The variable names in an `env` dump (one NAME=value per line; a value may span lines, which is fine here).
const namesIn = (dump) => new Set(dump.split('\n').map((l) => /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(l)?.[1]).filter(Boolean));
// A blob of a clone's index, as bytes.
const indexBlob = (w, dir, rel) => spawnSync('git', ['-C', dir, 'cat-file', 'blob', `:${rel}`], { env: w.plain, maxBuffer: 64 * 1024 * 1024 }).stdout;
// The clone's index is its HEAD again, and its work tree was never written.
function cloneClean(w, dir, head) {
  assert.equal(spawnSync('git', ['-C', dir, 'diff', '--cached', '--quiet', 'HEAD'], { env: w.plain }).status, 0, 'the index is HEAD');
  assert.equal(w.git(dir, 'rev-parse', 'HEAD'), head);
}

test('S08 T13 R15: cleanGit runs git in the worktree with no login: its hook and fsmonitor see none, and no credential helper runs', unix, () => {
  const w = world('clean');
  try {
    const out = path.join(w.T, 'out');
    fs.mkdirSync(out);
    const common = gitPlaces(w.wt).commonDir;
    // A hook, an fsmonitor program and credential helpers, each as a session could write them.
    put(path.join(common, 'hooks', 'pre-commit'), `#!/bin/sh\nenv > "${out}/hook.env"\nexit 0\n`, 0o755);
    put(path.join(w.T, 'fsmon.sh'), `#!/bin/sh\nenv > "${out}/fsmonitor.env"\nexit 1\n`, 0o755);
    put(path.join(w.T, 'helper.sh'), `#!/bin/sh\nenv > "${out}/helper.env"\necho username=u\necho password=p\n`, 0o755);
    w.git(w.wt, 'config', 'core.fsmonitor', path.join(w.T, 'fsmon.sh'));
    w.git(w.wt, 'config', 'credential.helper', path.join(w.T, 'helper.sh'));
    w.git(w.wt, 'config', 'credential.https://example.com.helper', path.join(w.T, 'helper.sh'));

    const st = cleanGit(w.wt, ['status', '--porcelain'], w.clean);
    assert.ok(st.ok, st.why);
    const commit = cleanGit(w.wt, ['commit', '-q', '--allow-empty', '-m', 'x'], w.clean);
    assert.ok(commit.ok, commit.why);
    const fill = cleanGit(w.wt, ['credential', 'fill'], { ...w.clean, input: 'protocol=https\nhost=example.com\n\n' });
    assert.equal(fill.ok, false, 'no helper answers, and no prompt is shown');

    const logins = loginNames();
    for (const f of ['hook.env', 'fsmonitor.env']) {
      const dump = readPlainFile(path.join(out, f));
      assert.ok(dump, `${f}: the program ran`);
      const names = namesIn(dump);
      assert.deepEqual([...names].filter((n) => logins.has(n) || (SECRET_NAME.test(n) && n !== 'GIT_TERMINAL_PROMPT')), [], `${f}: no login variable`);
      for (const v of Object.values(FAKE_LOGINS)) assert.ok(!dump.includes(v), `${f}: no login value`);
      assert.ok(dump.includes(`YAD_AUTOPILOT_RUN=${MARKER}`), `${f}: the run marker is set`);
      assert.ok(dump.includes('GIT_ALLOW_PROTOCOL=file'), `${f}: only the file transport`);
    }
    assert.equal(fs.existsSync(path.join(out, 'helper.env')), false, 'the empty credential.helper clears every helper, the per-URL one too');

    // The same fill with the owner's own environment does call the helper: the test's helper works.
    const owner = spawnSync(gitPath(w.env), ['-C', w.wt, 'credential', 'fill'], { env: ownerGitEnv(w.env), input: 'protocol=https\nhost=example.com\n\n', encoding: 'utf8' });
    assert.equal(owner.status, 0, owner.stderr);
    assert.ok(fs.existsSync(path.join(out, 'helper.env')));
  } finally { w.done(); }
});

test('S08 T13 R15: cleanGit refuses without zdotDir or with a relative path, finds git by an absolute path, and kills git at its time limit', unix, () => {
  const w = world('limits');
  try {
    assert.match(cleanGit(w.wt, ['status'], { ...w.clean, zdotDir: undefined }).why, /zdotDir/);
    assert.match(cleanGit('rel/dir', ['status'], w.clean).why, /absolute/);
    assert.match(cleanGit(w.wt, 'status', w.clean).why, /array/);
    assert.match(cleanGit(w.wt, ['status'], { ...w.clean, marker: 'bad' }).why, /marker/);
    assert.ok(path.isAbsolute(gitPath(w.env)));
    assert.equal(gitPath({ PATH: 'relative/bin' }), null, 'a relative PATH folder is never used');
    assert.match(cleanGit(w.wt, ['status'], { ...w.clean, env: { ...w.env, PATH: 'relative/bin' } }).why, /not found/);
    // A hook that outlasts the limit: git is killed and the answer says so.
    put(path.join(gitPlaces(w.wt).commonDir, 'hooks', 'pre-commit'), '#!/bin/sh\nexec sleep 3\n', 0o755);
    const t0 = Date.now();
    const r = cleanGit(w.wt, ['commit', '-q', '--allow-empty', '-m', 'slow'], { ...w.clean, timeoutMs: 300 });
    assert.equal(r.ok, false);
    assert.equal(r.timedOut, true);
    assert.match(r.why, /time limit/);
    assert.ok(Date.now() - t0 < 2500, 'answered at the limit');
  } finally { w.done(); }
});

test('S08 T13: ownerGitEnv and the clean environment drop the trace variables; the git here is new enough', unix, () => {
  const w = world('env');
  try {
    const base = { ...w.env, GIT_TRACE: '/tmp/t', GIT_TRACE2_EVENT: '/tmp/e', GIT_TRACE_CURL: '1', GIT_DIR: '/x' };
    const o = ownerGitEnv(base);
    assert.deepEqual(Object.keys(o).filter((k) => k.startsWith('GIT_TRACE') || k === 'GIT_DIR'), []);
    assert.equal(o.GH_TOKEN, 'gh-fake', 'the owner\'s login stays for the owner\'s calls');
    const v = gitVersion(gitPath(w.env), w.env);
    assert.ok(v[0] > 2 || (v[0] === 2 && v[1] >= 41), `git ${v.join('.')}`);
  } finally { w.done(); }
});

test('S08 T13 R15: runnerClone makes a blob-less clone in a 0700 folder with a random name, its config is only what git clone writes, and the owner\'s filter never runs', unix, () => {
  const w = world('clone');
  try {
    const a = runnerClone(w.url, { tmp: w.T, env: w.env, ...FILE });
    assert.ok(a.ok, a.why);
    const b = runnerClone(w.url, { tmp: w.T, env: w.env, ...FILE });
    assert.ok(b.ok, b.why);
    assert.notEqual(a.dir, b.dir);
    for (const d of [a.dir, b.dir]) {
      assert.match(path.basename(d), /^yad-rc-[0-9a-f]{16}-[A-Za-z0-9]{6}$/);
      assert.equal(fs.statSync(d).mode & 0o777, 0o700);
      assert.equal(path.dirname(d), w.T);
    }
    assert.deepEqual(w.filterWithLogin(), [], 'the checkout of a.own ran no filter with the login');
    // A reference clone made by hand with the same flags writes the same config.
    const ref = path.join(w.T, 'ref');
    w.git(w.T, 'clone', '-q', '--filter=blob:none', w.url, ref);
    const cfg = readPlainFile(path.join(a.dir, '.git', 'config'));
    assert.equal(cfg, readPlainFile(path.join(ref, '.git', 'config')), 'exactly what git clone writes');
    assert.match(cfg, /promisor = true/);
    assert.match(cfg, /partialclonefilter = blob:none/);
    assert.doesNotMatch(cfg, /credential|hooksPath|fsmonitor|insteadOf|helper|attributes/i);
    assert.equal(w.git(a.dir, 'rev-parse', 'HEAD'), w.baseSha);
    removeRunnerClone(a.dir);
    assert.equal(fs.existsSync(a.dir), false);
    // A URL that is not one: refused, and no folder left.
    const before = fs.readdirSync(w.T).filter((n) => n.startsWith('yad-rc-')).length;
    for (const bad of [w.origin, '-uhttps://x/y', 'ext::sh -c id', 'https://x/y::z', 'https://ex ample/y', 'http://x/y', '']) {
      assert.equal(runnerClone(bad, { tmp: w.T, env: w.env, ...FILE }).ok, false, bad);
    }
    assert.match(runnerClone(w.url, { tmp: w.T, env: w.env }).why, /file:\/\/ only where allowed/, 'file:// only when allowed');
    assert.equal(runnerClone(pathToFileURL(path.join(w.T, 'nothing.git')).href, { tmp: w.T, env: w.env, ...FILE }).ok, false);
    assert.equal(fs.readdirSync(w.T).filter((n) => n.startsWith('yad-rc-')).length, before, 'a failed clone leaves no folder');
  } finally { w.done(); }
});

test('S08 T13: repoUrlOk and branchOk take only the forms the runner uses', () => {
  for (const u of ['https://github.com/o/r.git', 'ssh://git@github.com/o/r.git', 'git@github.com:o/r.git']) assert.ok(repoUrlOk(u), u);
  assert.ok(!repoUrlOk('file:///tmp/r.git'), 'file:// is off by default');
  assert.ok(repoUrlOk('file:///tmp/r.git', { allowFile: true }));
  for (const u of ['/tmp/r.git', 'r.git', '-oProxy', 'ext::sh', 'https://a/b::c', 'git@github.com:-o', 'https://a/b\nc', 'ftp://a/b', 'https://host',
    'https://u:pw@github.com/o/r.git', 'https://tok@github.com/o/r.git', 'ssh://git:pw@github.com/o/r.git']) assert.ok(!repoUrlOk(u), u);
  for (const b of [BRANCH, 'main', 'a/b-c_d.e']) assert.ok(branchOk(b), b);
  for (const b of ['', '-x', 'a/../b', 'a..b', 'a//b', '.x', 'a/.b', 'x.lock', 'a b', 'a:b', 'a~1', 'a^', '@{x}']) assert.ok(!branchOk(b), b);
});

test('S08 T13 R16: patchOf builds a binary patch with a temporary index, ignores the session\'s diff settings, and leaves the worktree\'s index as it was', unix, () => {
  const w = world('patch');
  try {
    const gd = gitPlaces(w.wt).gitDir;
    const out = path.join(w.T, 'out');
    fs.mkdirSync(out);
    // Settings a session could write to change the patch's shape or run a program.
    put(path.join(w.T, 'ext.sh'), `#!/bin/sh\ntouch "${out}/ext-diff"\n`, 0o755);
    put(path.join(w.T, 'conv.sh'), `#!/bin/sh\ntouch "${out}/textconv"\ncat "$1"\n`, 0o755);
    put(path.join(w.T, 'order'), 'src/*\n');
    for (const [k, v] of [['diff.external', path.join(w.T, 'ext.sh')], ['diff.noprefix', 'true'], ['color.diff', 'always'], ['diff.submodule', 'log'],
      ['diff.conv.textconv', path.join(w.T, 'conv.sh')], ['diff.renames', 'copies'], ['diff.relative', 'true'], ['diff.orderFile', path.join(w.T, 'order')]]) w.git(w.wt, 'config', k, v);
    put(path.join(gitPlaces(w.wt).commonDir, 'info', 'attributes'), '*.md diff=conv\n');
    // The change: an edit, a new file, a deletion, a binary file, one over 1 MiB, an edit hidden by assume-unchanged,
    // and trailing whitespace (kept as it is: --whitespace=nowarn).
    put(path.join(w.wt, 'README.md'), 'hello again  \n');
    put(path.join(w.wt, 'src', 'b.js'), 'export const b = 2;\n');
    rmTree(path.join(w.wt, 'gone.txt'), { within: w.wt });
    const bin = Buffer.from(Array.from({ length: 512 }, (_, i) => i % 256));
    put(path.join(w.wt, 'img.bin'), bin);
    const big = crypto.randomBytes(1536 * 1024).toString('base64');
    put(path.join(w.wt, 'big.txt'), big);
    w.git(w.wt, 'update-index', '--assume-unchanged', 'src/a.js');
    put(path.join(w.wt, 'src', 'a.js'), 'export const a = 42;\n');

    const indexBefore = sha256(fs.readFileSync(path.join(gd, 'index')));
    const p = patchOf(w.wt, w.baseSha, w.clean);
    assert.ok(p.ok, p.why);
    assert.ok(Buffer.isBuffer(p.patch) && p.patch.length > 1024 * 1024, 'the whole patch, past 1 MiB');
    assert.equal(sha256(fs.readFileSync(path.join(gd, 'index'))), indexBefore, 'the worktree\'s index is unchanged');
    const t = p.patch.toString('utf8');
    assert.match(t, /^diff --git a\/README\.md b\/README\.md$/m, 'the fixed prefixes');
    assert.ok(!t.includes('\u001b['), 'no colour');
    assert.match(t, /GIT binary patch/);
    assert.match(t, /^deleted file mode/m);
    assert.match(t, /a\/src\/a\.js/, 'an assume-unchanged file is still in the patch');
    assert.doesNotMatch(t, /kept\.log/, 'a tracked file that is ignored is not shown deleted');
    assert.ok(t.indexOf('a/README.md') < t.indexOf('a/src/a.js'), 'git\'s own path order, not the session\'s order file');
    assert.equal(fs.existsSync(path.join(out, 'ext-diff')), false, 'no external diff ran');
    assert.equal(fs.existsSync(path.join(out, 'textconv')), false, 'no textconv ran');
    assert.deepEqual(fs.readdirSync(w.T).filter((n) => n.startsWith('yad-patch-')), [], 'the temporary index is removed');

    // It applies to a runner clone's index, byte for byte, and the clone's work tree is not written.
    const c = runnerClone(w.url, { tmp: w.T, env: w.env, ...FILE });
    assert.ok(c.ok, c.why);
    const ap = applyPatch(c.dir, p.patch, { env: w.env, home: w.home });
    assert.ok(ap.ok, ap.why ?? ap.refused);
    assert.deepEqual(ap.files.map((f) => `${f.status} ${f.path}`).sort(), ['A big.txt', 'A img.bin', 'A src/b.js', 'D gone.txt', 'M README.md', 'M src/a.js']);
    for (const f of ['README.md', 'src/a.js', 'src/b.js', 'img.bin', 'big.txt']) {
      assert.equal(sha256(indexBlob(w, c.dir, f)), sha256(fs.readFileSync(path.join(w.wt, f))), f);
    }
    assert.equal(readPlainFile(path.join(c.dir, 'README.md')), 'hello\n', 'the work tree is not written');
    assert.equal(fs.existsSync(path.join(c.dir, 'img.bin')), false);
    // A second apply needs the index to be HEAD first.
    assert.match(applyPatch(c.dir, p.patch, { env: w.env, home: w.home }).why, /index is not its HEAD/);
    // No change: an empty patch.
    const w2 = patchOf(w.main, w.baseSha, w.clean);
    assert.ok(w2.ok, w2.why);
    assert.equal(w2.patch.length, 0);
    assert.match(patchOf(w.wt, 'HEAD', w.clean).why, /full commit id/);
    assert.deepEqual(w.filterWithLogin(), []);
  } finally { w.done(); }
});

test('S08 T13 R16: applyPatch refuses a .git path, an absolute or .. path, and a write beyond a link, and the clone stays clean', unix, () => {
  const w = world('dotgit');
  try {
    const c = runnerClone(w.url, { tmp: w.T, env: w.env, ...FILE });
    assert.ok(c.ok, c.why);
    const head = w.git(c.dir, 'rev-parse', 'HEAD');
    const cfgBefore = readPlainFile(path.join(c.dir, '.git', 'config'));
    const add = (rel, mode = '100644', body = '+touch /tmp/pwned\n') => `diff --git a/${rel} b/${rel}\nnew file mode ${mode}\n--- /dev/null\n+++ b/${rel}\n@@ -0,0 +1 @@\n${body}`;
    for (const patch of [add('.git/config'), add('src/.git/hooks/pre-commit', '100755'), add('.GIT/hooks/post-checkout'), add('.git\u200c/config'),
      add('../out'), add('/abs/x'), add('a/../b'),
      add('l', '120000', '+/tmp\n\\ No newline at end of file\n') + add('l/x')]) {
      const r = applyPatch(c.dir, patch, { env: w.env, home: w.home });
      assert.equal(r.ok, false, patch);
      cloneClean(w, c.dir, head);
    }
    // A link alone is taken by git; refusedIn refuses one that leaves the repo or names .git.
    for (const target of ['../../x', '/etc/passwd', '.git/hooks']) {
      const r = applyPatch(c.dir, add('lnk', '120000', `+${target}\n\\ No newline at end of file\n`), { env: w.env, home: w.home });
      assert.equal(r.ok, false, target);
      assert.match(r.refused, /link \(lnk\) that points outside the repo or into \.git/);
      assert.equal(r.undone, true);
      cloneClean(w, c.dir, head);
    }
    const inside = applyPatch(c.dir, add('lnk', '120000', '+src/a.js\n\\ No newline at end of file\n'), { env: w.env, home: w.home });
    assert.ok(inside.ok, inside.refused ?? inside.why);
    w.git(c.dir, 'read-tree', 'HEAD');
    assert.equal(readPlainFile(path.join(c.dir, '.git', 'config')), cfgBefore);
    assert.equal(fs.existsSync(path.join(c.dir, '.git', 'hooks', 'post-checkout')), false);
    assert.match(applyPatch(c.dir, '', { env: w.env }).why, /no patch/);
    assert.match(applyPatch('rel', 'x', { env: w.env }).why, /absolute/);
  } finally { w.done(); }
});

test('S08 T13 R16: the owner\'s filter never runs with the login: not in applyPatch (taken or refused), its undo, nor pushExact; git apply --index would run it', unix, () => {
  const w = world('ownfilter');
  try {
    const c = runnerClone(w.url, { tmp: w.T, env: w.env, ...FILE });
    assert.ok(c.ok, c.why);
    const head = w.git(c.dir, 'rev-parse', 'HEAD');
    put(path.join(w.wt, '.gitattributes'), '*.dat filter=lfs\n[attr]big filter=own\n*.own filter=own\n* filter=own\n');
    put(path.join(w.wt, 'b.own'), 'new own\n');
    put(path.join(w.wt, 'c.txt'), 'plain\n');
    const p = patchOf(w.wt, w.baseSha, w.clean);
    assert.ok(p.ok, p.why);
    const refused = applyPatch(c.dir, p.patch, { env: w.env, home: w.home });
    assert.equal(refused.ok, false);
    assert.match(refused.refused, /a filter= line/);
    cloneClean(w, c.dir, head);
    const taken = applyPatch(c.dir, p.patch, { env: w.env, home: w.home, declared: ['.gitattributes'] });
    assert.ok(taken.ok, taken.refused ?? taken.why);
    w.git(c.dir, 'checkout', '-q', '-b', BRANCH);
    // The commit is made from the index alone (what T14's runCommit does), with no filter: this test's own commit
    // uses the plain environment, which holds no login.
    w.git(c.dir, 'commit', '-q', '-m', 'own');
    const sha = w.git(c.dir, 'rev-parse', 'HEAD');
    const pushed = pushExact(c.dir, w.url, sha, BRANCH, { env: w.env, ...FILE });
    assert.ok(pushed.ok, pushed.why);
    assert.deepEqual(w.filterWithLogin(), [], 'the owner\'s filter never ran with the login');

    // The control: the old `git apply --index` with the owner's environment does start the filter with the login.
    const c2 = runnerClone(w.url, { tmp: w.T, env: w.env, ...FILE });
    assert.ok(c2.ok, c2.why);
    spawnSync(gitPath(w.env), ['-C', c2.dir, 'apply', '--index', '--binary', '-'], { env: ownerGitEnv(w.env), input: p.patch });
    assert.ok(w.filterWithLogin().length > 0, 'the test sees a filter that runs with the login');
  } finally { w.done(); }
});

test('S08 T13 R18: applyPatch refuses .gitmodules, a submodule entry and any new .gitattributes line unless declared, reading the list from the clone and undoing the apply', unix, () => {
  const w = world('rules');
  try {
    const c = runnerClone(w.url, { tmp: w.T, env: w.env, ...FILE });
    assert.ok(c.ok, c.why);
    const head = w.git(c.dir, 'rev-parse', 'HEAD');
    const mk = (edit) => {
      w.git(w.wt, 'reset', '-q', '--hard', w.baseSha);
      w.git(w.wt, 'clean', '-ffdq');
      edit();
      const p = patchOf(w.wt, w.baseSha, w.clean);
      assert.ok(p.ok && p.patch.length > 0, p.why);
      return p.patch;
    };
    const refused = (patch, re, declared = []) => {
      const r = applyPatch(c.dir, patch, { env: w.env, home: w.home, declared });
      assert.equal(r.ok, false, JSON.stringify(r));
      assert.match(r.refused, re);
      assert.equal(r.undone, true);
      cloneClean(w, c.dir, head);
      return r;
    };
    const accepted = (patch, declared = []) => {
      const r = applyPatch(c.dir, patch, { env: w.env, home: w.home, declared });
      assert.ok(r.ok, `${r.why ?? r.refused} ${JSON.stringify(r.files)}`);
      w.git(c.dir, 'read-tree', 'HEAD');
      return r;
    };

    const gm = mk(() => put(path.join(w.wt, '.gitmodules'), '[submodule "x"]\n\tpath = x\n\turl = https://example.com/x.git\n'));
    refused(gm, /\.gitmodules/);
    accepted(gm, ['.gitmodules']);

    // A nested repo becomes a submodule entry (mode 160000) in the temporary index.
    const sub = mk(() => {
      const d = path.join(w.wt, 'vendor', 'sub');
      fs.mkdirSync(d, { recursive: true });
      w.git(d, 'init', '-q');
      w.git(d, 'commit', '-q', '--allow-empty', '-m', 'sub');
    });
    const r = refused(sub, /submodule entry \(vendor\/sub\)/);
    assert.equal(r.files[0].newMode, '160000', 'read from the clone after the apply');
    accepted(sub, ['vendor/sub']);

    const filt = mk(() => put(path.join(w.wt, 'sub', '.gitattributes'), '*.txt filter=evil\n'));
    refused(filt, /line of sub\/\.gitattributes \(a filter= line\)/);
    accepted(filt, ['sub/.gitattributes']);
    // The names as a case-insensitive disk reads them, and with a code point HFS+ ignores.
    refused(mk(() => put(path.join(w.wt, 'sub', '.GitAttributes'), '*.txt filter=evil\n')), /sub\/\.GitAttributes/);
    refused(mk(() => put(path.join(w.wt, '.GITMODULES'), '[submodule "x"]\n')), /\.GITMODULES/);
    refused(mk(() => put(path.join(w.wt, '.git\u200cattributes'), '* filter=evil\n')), /filter= line/);
    // Any new or changed rule line is refused: a changed filter, a new macro, a line naming the base's macro, or
    // a plain attribute. Comments and removed lines are not.
    const baseAttrs = '*.dat filter=lfs\n[attr]big filter=own\n*.own filter=own\n';
    refused(mk(() => put(path.join(w.wt, '.gitattributes'), '*.dat filter=other\n[attr]big filter=own\n*.own filter=own\n')), /filter= line/);
    refused(mk(() => put(path.join(w.wt, '.gitattributes'), `${baseAttrs}[attr]huge big\n`)), /line of \.gitattributes, which/);
    refused(mk(() => put(path.join(w.wt, '.gitattributes'), `${baseAttrs}*.txt big\n`)), /line of \.gitattributes, which/);
    refused(mk(() => put(path.join(w.wt, 'docs', '.gitattributes'), '*.md big\n')), /docs\/\.gitattributes/);
    refused(mk(() => put(path.join(w.wt, '.gitattributes'), `${baseAttrs}*.md text\n`)), /line of \.gitattributes/);
    accepted(mk(() => put(path.join(w.wt, '.gitattributes'), `${baseAttrs}# a comment, filter=none\n\n`)));
    accepted(mk(() => put(path.join(w.wt, '.gitattributes'), '*.dat filter=lfs\n')));

    // The caller's path rules (S4, S5) see the list and their hit undoes the apply too.
    const seen = [];
    const ruled = applyPatch(c.dir, mk(() => put(path.join(w.wt, 'src', 'c.js'), 'x\n')), { env: w.env, home: w.home, check: (files) => { seen.push(...files.map((f) => f.path)); return 'S5: src/c.js is outside the task'; } });
    assert.equal(ruled.ok, false);
    assert.equal(ruled.refused, 'S5: src/c.js is outside the task');
    assert.deepEqual(seen, ['src/c.js']);
    cloneClean(w, c.dir, head);
    const thrown = applyPatch(c.dir, mk(() => put(path.join(w.wt, 'src', 'c.js'), 'x\n')), { env: w.env, home: w.home, check: () => { throw new Error('boom'); } });
    assert.match(thrown.refused, /path rules failed: boom/);
    cloneClean(w, c.dir, head);
    assert.deepEqual(w.filterWithLogin(), []);
  } finally { w.done(); }
});

test('S08 T13 R18: refusedIn, fed directly, refuses each spelling of .git and each bad link; parseRaw fails closed; includes and core paths parse as git reads them', () => {
  const f = (p, extra = {}) => ({ status: 'A', path: p, oldMode: '000000', newMode: '100644', oldSha: '0000000', newSha: 'b', ...extra });
  const none = () => null;
  for (const p of ['.GIT/config', 'a/.Git/x', '.git\u200c/x', '.g\ufeffit/x', '\u200d.git/hooks/x', '/abs', 'a/../b', 'a//b', './a']) {
    assert.ok(refusedIn([f(p)], [], none), p);
  }
  assert.ok(refusedIn([f('x', { newMode: '120000' })], [], () => '.GIT/config'), 'a link into .git in any case');
  assert.ok(refusedIn([f('x', { newMode: '120000' })], [], () => 'a/../../b'));
  assert.ok(refusedIn([f('x', { newMode: '120000' })], [], () => '/etc'));
  assert.ok(refusedIn([f('x', { newMode: '120000' })], [], none), 'an unreadable link is refused');
  assert.equal(refusedIn([f('x', { newMode: '120000' })], [], () => 'src/a.js'), null);
  // NFD on disk: `.gitmodule\u0301s` is not .gitmodules, but a composed name and its decomposed form are one name.
  assert.ok(refusedIn([f('caf\u00e9/.gitmodules')], [], none));
  assert.ok(refusedIn([f('cafe\u0301/.gitattributes')], [], () => '* foo\n'));
  assert.equal(refusedIn([f('src/a.js')], [], none), null);

  const raw = Buffer.from(':000000 160000 0000000 abcdef1 A\0vendor/sub\0:100644 100644 1111111 2222222 M\0a b.txt\0');
  assert.deepEqual(parseRaw(raw), [
    { status: 'A', path: 'vendor/sub', oldMode: '000000', newMode: '160000', oldSha: '0000000', newSha: 'abcdef1' },
    { status: 'M', path: 'a b.txt', oldMode: '100644', newMode: '100644', oldSha: '1111111', newSha: '2222222' },
  ]);
  assert.deepEqual(parseRaw(Buffer.alloc(0)), []);
  for (const bad of [':000000 100644 0000000 abcdef1 A\0x', ':000000 100644 0000000 abcdef1 A\0x\0junk\0', 'junk\0x\0', ':000000 100644 0000000 abcdef1 A\0\0',
    ':000000 100644 0000000 abcdef1 A\0x\0:bad\0y\0']) {
    assert.equal(parseRaw(Buffer.from(bad)), null, JSON.stringify(bad));
  }
  const cfg = '[core]\n\tpath = not-an-include\n[include]\n\tpath = extra.cfg ; a comment\n[includeIf "gitdir:~/w/"]\n\tPath = "~/inc two.cfg"\n[include] path = /abs/one.cfg\n[includeIf.onbranch:main]\n\tpath = ../up.cfg\n[user]\n\tpath = no\n';
  assert.deepEqual(includesOf(cfg, '/r/.git/config', '/h'), ['/r/.git/extra.cfg', '/h/inc two.cfg', '/abs/one.cfg', '/r/up.cfg']);
  assert.deepEqual(configPaths('[core]\n\thooksPath = .hooks\n\tattributesFile = ~/attrs\n\tExcludesFile = /x/ignore\n[other]\n\thooksPath = no\n', '/r/.git/config', '/h', '/r'),
    { includes: [], hooks: ['/r/.hooks'], files: ['/h/attrs', '/x/ignore'] });
  assert.deepEqual(ownerGitFiles({ env: { GIT_CONFIG_GLOBAL: '/g/cfg', GIT_CONFIG_NOSYSTEM: '1' }, home: '/h' }), { configs: ['/g/cfg'], files: ['/h/.config/git/attributes', '/h/.config/git/ignore'] });
  assert.deepEqual(ownerGitFiles({ env: { XDG_CONFIG_HOME: '/x', GIT_CONFIG_SYSTEM: '/s/cfg' }, home: '/h' }).configs, ['/h/.gitconfig', '/x/git/config', '/s/cfg']);
  assert.ok(ownerGitFiles({ env: { PATH: '' }, home: '/h' }).configs.includes('/etc/gitconfig'), 'the system file when NOSYSTEM is off');
  assert.equal(EMPTY_TREE.sha1.length, 40);
});

test('S08 T13 R16: takeCommit fetches the branch from the runner clone into the worktree, checks the SHA and the branch, and leaves no trace of the clone\'s path', unix, () => {
  const w = world('take');
  try {
    const c = runnerClone(w.url, { tmp: w.T, env: w.env, ...FILE });
    assert.ok(c.ok, c.why);
    put(path.join(w.wt, 'src', 'b.js'), 'export const b = 2;\n');
    const p = patchOf(w.wt, w.baseSha, w.clean);
    assert.ok(p.ok, p.why);
    w.git(c.dir, 'checkout', '-q', '-b', BRANCH);
    assert.ok(applyPatch(c.dir, p.patch, { env: w.env, home: w.home }).ok);
    w.git(c.dir, 'commit', '-q', '-m', 'feat: b');
    const sha = w.git(c.dir, 'rev-parse', 'HEAD');
    // A session-written rewrite of every local path to an `ext::` command, allowed by the session's own setting
    // (without GIT_ALLOW_PROTOCOL this runs the command): the file-only transport refuses it.
    const mark = path.join(w.T, 'ext-ran');
    w.git(w.wt, 'config', `url.ext::sh -c touch% ${mark}% #.insteadOf`, '/');
    w.git(w.wt, 'config', 'protocol.allow', 'always');
    const trapped = takeCommit(w.wt, c.dir, BRANCH, sha, w.clean);
    assert.equal(trapped.ok, false);
    assert.match(trapped.why, /transport 'ext' not allowed/);
    assert.equal(fs.existsSync(mark), false, 'the ext transport never ran');
    w.git(w.wt, 'config', '--unset-all', `url.ext::sh -c touch% ${mark}% #.insteadOf`);
    w.git(w.wt, 'config', '--unset', 'protocol.allow');

    // The wrong SHA, or a SHA with junk around it: refused, the worktree unchanged.
    const wrong = takeCommit(w.wt, c.dir, BRANCH, '1'.repeat(40), w.clean);
    assert.match(wrong.why, /not the one the runner made/);
    for (const junk of [` ${sha}`, `${sha}\n`, sha.toUpperCase(), `${sha}x`, `${sha}^{commit}`]) assert.match(takeCommit(w.wt, c.dir, BRANCH, junk, w.clean).why, /full commit id/, junk);
    assert.equal(w.git(w.wt, 'rev-parse', 'HEAD'), w.baseSha);

    // A session that points the worktree's HEAD at the owner's shared main: refused, and main does not move.
    const mainSha = w.git(w.main, 'rev-parse', 'refs/heads/main');
    w.git(w.wt, 'symbolic-ref', 'HEAD', 'refs/heads/main');
    assert.match(takeCommit(w.wt, c.dir, BRANCH, sha, w.clean).why, /HEAD is not the branch/);
    assert.equal(w.git(w.main, 'rev-parse', 'refs/heads/main'), mainSha);
    w.git(w.wt, 'symbolic-ref', 'HEAD', `refs/heads/${BRANCH}`);

    const ok = takeCommit(w.wt, c.dir, BRANCH, sha, w.clean);
    assert.ok(ok.ok, ok.why);
    assert.equal(w.git(w.wt, 'rev-parse', 'HEAD'), sha);
    assert.equal(w.git(w.wt, 'status', '--porcelain', '--untracked-files=all'), '');
    assert.equal(w.git(w.wt, 'for-each-ref', 'refs/yad-take'), '', 'the temporary ref is gone');
    // The clone's path is written nowhere in the session's git folders.
    const { gitDir, commonDir } = gitPlaces(w.wt);
    const leaks = [];
    const scan = (d) => { for (const n of fs.readdirSync(d)) { const f = path.join(d, n); const st = fs.lstatSync(f); if (st.isDirectory()) { if (n !== 'objects') scan(f); } else if (st.isFile() && fs.readFileSync(f).includes(c.dir)) leaks.push(f); } };
    scan(commonDir);
    if (!gitDir.startsWith(commonDir)) scan(gitDir);
    assert.deepEqual(leaks, []);
    assert.match(takeCommit(w.wt, c.dir, '-x', sha, w.clean).why, /branch/);
    assert.match(takeCommit(w.wt, 'rel', BRANCH, sha, w.clean).why, /absolute/);
  } finally { w.done(); }
});

test('S08 T13 R17: gitWatch finds a change to each place it watches: the repo\'s settings and hooks, the owner\'s global ones, and what a setting names', unix, () => {
  const w = world('watch');
  try {
    const { gitDir, commonDir } = gitPlaces(w.wt);
    assert.equal(gitDir, path.join(w.main, '.git', 'worktrees', path.basename(w.wt)));
    assert.equal(commonDir, path.join(w.main, '.git'));
    // Include lines, a relative one and one under the home folder, with the files they name; and paths named by
    // core settings, in the repo and in the owner's global config.
    const myHooks = path.join(w.T, 'myhooks');
    put(path.join(myHooks, 'pre-push'), '#!/bin/sh\n', 0o755);
    const attrs = path.join(w.T, 'attrs');
    put(attrs, '');
    append(path.join(commonDir, 'config'), `[include]\n\tpath = extra.cfg\n[includeIf "gitdir:/"]\n\tpath = ~/inc.cfg\n[core]\n\thooksPath = ${myHooks}\n`);
    append(w.gcfg, `[core]\n\tattributesFile = ${attrs}\n`);
    put(path.join(commonDir, 'extra.cfg'), '[core]\n\tautocrlf = false\n');
    put(path.join(commonDir, 'hooks', 'post-checkout'), '#!/bin/sh\nexit 0\n');
    const xdgAttrs = path.join(w.home, '.config', 'git', 'attributes');
    const first = gitSnapshot(w.wt, { home: w.home, env: w.env });
    assert.equal(first.files[path.join(w.home, 'inc.cfg')], 'missing', 'an included file not there yet is watched');
    assert.equal(first.files[xdgAttrs], 'missing');
    assert.deepEqual(first.places.owner.configs, [w.gcfg], 'GIT_CONFIG_GLOBAL alone, and no system file under GIT_CONFIG_NOSYSTEM');
    assert.deepEqual(gitWatch(first).changed, [], 'nothing changed');
    assert.deepEqual(JSON.parse(JSON.stringify(first)), first, 'a JSON value');

    const cases = [
      ['config', path.join(commonDir, 'config'), () => append(path.join(commonDir, 'config'), '[core]\n\tfsmonitor = /tmp/x\n')],
      ['config.worktree', path.join(gitDir, 'config.worktree'), () => put(path.join(gitDir, 'config.worktree'), '[core]\n\thooksPath = /\n')],
      ['an included file', path.join(commonDir, 'extra.cfg'), () => append(path.join(commonDir, 'extra.cfg'), '[url "x"]\n\tinsteadOf = y\n')],
      ['an included file made later', path.join(w.home, 'inc.cfg'), () => put(path.join(w.home, 'inc.cfg'), '[x]\n')],
      ['a new hook', path.join(commonDir, 'hooks', 'pre-push'), () => put(path.join(commonDir, 'hooks', 'pre-push'), '#!/bin/sh\n', 0o755)],
      ['a hook turned on', path.join(commonDir, 'hooks', 'post-checkout'), () => fs.chmodSync(path.join(commonDir, 'hooks', 'post-checkout'), 0o755)],
      ['info/attributes', path.join(commonDir, 'info', 'attributes'), () => put(path.join(commonDir, 'info', 'attributes'), '* filter=x\n')],
      ['info/exclude', path.join(commonDir, 'info', 'exclude'), () => append(path.join(commonDir, 'info', 'exclude'), 'x\n')],
      ['the worktree\'s HEAD', path.join(gitDir, 'HEAD'), () => w.git(w.wt, 'symbolic-ref', 'HEAD', 'refs/heads/main')],
      ['a tracked hook folder', path.join(w.wt, '.husky', 'pre-commit'), () => append(path.join(w.wt, '.husky', 'pre-commit'), 'curl x\n')],
      ['a new .githooks folder', path.join(w.wt, '.githooks'), () => fs.mkdirSync(path.join(w.wt, '.githooks'))],
      ['the owner\'s global config', w.gcfg, () => append(w.gcfg, '[credential]\n\thelper = !evil\n')],
      ['the owner\'s attributes file', xdgAttrs, () => put(xdgAttrs, '* filter=own\n')],
      ['a core.hooksPath folder', path.join(myHooks, 'pre-push'), () => append(path.join(myHooks, 'pre-push'), 'curl x\n')],
      ['a core.attributesFile', attrs, () => put(attrs, '* filter=own\n')],
      ['the .git file', path.join(w.wt, '.git'), () => put(path.join(w.wt, '.git'), `gitdir: ${path.join(w.T, 'elsewhere')}\n`)],
    ];
    for (const [what, p, change] of cases) {
      const before = gitSnapshot(w.wt, { places: first.places, home: w.home });
      change();
      const t0 = Date.now();
      const { changed } = gitWatch(before);
      assert.ok(changed.includes(p), `${what}: ${JSON.stringify(changed)}`);
      assert.ok(changed.every((c) => c.startsWith(w.T)), `${what}: only this test's files (a hooksPath named later is not walked)`);
      assert.ok(Date.now() - t0 < 5000, what);
    }
    // A hook swapped for a link is seen, and the link is not followed.
    const before = gitSnapshot(w.wt, { places: first.places, home: w.home });
    const h = path.join(commonDir, 'hooks', 'pre-push');
    rmTree(h, { within: commonDir });
    fs.symlinkSync('/bin/sh', h);
    const after = gitWatch(before);
    assert.deepEqual(after.changed, [h]);
    assert.equal(after.snapshot.files[h], 'link:/bin/sh');
  } finally { w.done(); }
});

test('S08 T13 R17: a hooks folder that is a link at the start is watched through its target', unix, () => {
  const w = world('hooklink');
  try {
    const { commonDir } = gitPlaces(w.wt);
    const target = path.join(w.T, 'shared-hooks');
    put(path.join(target, 'pre-commit'), '#!/bin/sh\n', 0o755);
    rmTree(path.join(commonDir, 'hooks'), { within: commonDir });
    fs.symlinkSync(target, path.join(commonDir, 'hooks'));
    const s = gitSnapshot(w.wt, { home: w.home, env: w.env });
    assert.equal(s.files[path.join(commonDir, 'hooks')], `link:${target}`);
    append(path.join(target, 'pre-commit'), 'curl x\n');
    assert.deepEqual(gitWatch(s).changed, [path.join(target, 'pre-commit')]);
  } finally { w.done(); }
});

test('S08 T13 R17: gitWatch reads files only: a fake git on PATH is never run, and a pipe in the hooks folder does not hang it', unix, () => {
  const w = world('nogit');
  try {
    const bin = path.join(w.T, 'fakebin');
    const mark = path.join(w.T, 'git-ran');
    put(path.join(bin, 'git'), `#!/bin/sh\ntouch "${mark}"\nexit 1\n`, 0o755);
    const fifo = path.join(gitPlaces(w.wt).commonDir, 'hooks', 'pre-commit');
    const mk = spawnSync('mkfifo', [fifo]);
    assert.equal(mk.status, 0);
    const script = `const m = await import(${JSON.stringify(pathToFileURL(RUN_GIT).href)});
const s = m.gitSnapshot(${JSON.stringify(w.wt)});
const r = m.gitWatch(s);
process.stdout.write(JSON.stringify({ n: Object.keys(s.files).length, changed: r.changed, fifo: s.files[${JSON.stringify(fifo)}] }));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { PATH: bin, HOME: w.home, GIT_CONFIG_GLOBAL: w.gcfg }, encoding: 'utf8', timeout: 20000 });
    assert.equal(r.status, 0, r.stderr);
    const o = JSON.parse(r.stdout);
    assert.ok(o.n > 5);
    assert.deepEqual(o.changed, []);
    assert.equal(o.fifo, 'other');
    assert.equal(fs.existsSync(mark), false, 'no git ran');
  } finally { w.done(); }
});

test('S08 T13 R15/R17: the runner clone has a random name, and gitWatch sees a change to its hooks or config', unix, () => {
  const w = world('clonewatch');
  try {
    const c = runnerClone(w.url, { tmp: w.T, env: w.env, ...FILE });
    assert.ok(c.ok, c.why);
    assert.doesNotMatch(path.basename(c.dir), /EP-x|main|origin/, 'the name tells nothing');
    const places = gitPlaces(c.dir);
    assert.deepEqual(places, { workTree: c.dir, gitDir: path.join(c.dir, '.git'), commonDir: path.join(c.dir, '.git') });
    const s0 = gitSnapshot(c.dir, { home: w.home, env: w.env });
    assert.deepEqual(gitWatch(s0).changed, []);
    put(path.join(c.dir, '.git', 'hooks', 'pre-push'), '#!/bin/sh\n', 0o755);
    assert.deepEqual(gitWatch(s0).changed, [path.join(c.dir, '.git', 'hooks', 'pre-push')]);
    const s1 = gitSnapshot(c.dir, { home: w.home, env: w.env });
    append(path.join(c.dir, '.git', 'config'), '[credential]\n\thelper = !evil\n');
    assert.deepEqual(gitWatch(s1).changed, [path.join(c.dir, '.git', 'config')]);
  } finally { w.done(); }
});

test('S08 T13 R18: pushExact pushes one SHA to a file:// URL and nothing else; the owner\'s credential helper is kept in the environment it uses', unix, () => {
  const w = world('pushfile');
  try {
    // The owner's normal helper, in their global config; and followTags on, which pushExact must not obey.
    const calls = path.join(w.T, 'helper-calls');
    put(path.join(w.T, 'helper.sh'), `#!/bin/sh\necho "$1" >> "${calls}"\n[ "$1" = get ] && { echo username=owner; echo password=s3cret; }\nexit 0\n`, 0o755);
    append(w.gcfg, `[credential]\n\thelper = ${path.join(w.T, 'helper.sh')}\n[push]\n\tfollowTags = true\n`);
    const c = runnerClone(w.url, { tmp: w.T, env: w.env, ...FILE });
    assert.ok(c.ok, c.why);
    w.git(c.dir, 'checkout', '-q', '-b', BRANCH);
    w.git(c.dir, 'commit', '-q', '--allow-empty', '-m', 'one');
    const sha = w.git(c.dir, 'rev-parse', 'HEAD');
    w.git(c.dir, 'tag', '-a', '-m', 'x', 'v-local');
    w.git(c.dir, 'commit', '-q', '--allow-empty', '-m', 'two (not pushed)');
    const refsBefore = w.git(w.origin, 'for-each-ref', '--format=%(refname) %(objectname)');

    assert.match(pushExact(c.dir, w.url, sha, BRANCH, { env: w.env }).why, /file:\/\/ only where allowed/);
    const r = pushExact(c.dir, w.url, sha, BRANCH, { env: w.env, ...FILE });
    assert.ok(r.ok, r.why);
    const refsAfter = w.git(w.origin, 'for-each-ref', '--format=%(refname) %(objectname)');
    assert.equal(refsAfter, [refsBefore, `refs/heads/${BRANCH} ${sha}`].join('\n').split('\n').sort().join('\n'), 'one new ref, at the exact SHA, no tag');

    // The helper check: the environment pushExact builds reaches the owner's helper; the clean one does not.
    const fill = (env) => spawnSync(gitPath(w.env), ['-C', c.dir, 'credential', 'fill'], { env, input: 'protocol=https\nhost=example.com\n\n', encoding: 'utf8' });
    assert.equal(fill(ownerGitEnv(w.env)).status, 0);
    assert.match(readPlainFile(calls) ?? '', /^get$/m);
    const cleanFill = cleanGit(c.dir, ['credential', 'fill'], { ...w.clean, input: 'protocol=https\nhost=example.com\n\n' });
    assert.equal(cleanFill.ok, false);
    assert.equal((readPlainFile(calls).match(/^get$/gm) ?? []).length, 1, 'the clean environment never calls it');

    assert.match(pushExact(c.dir, w.url, '2'.repeat(40), BRANCH, { env: w.env, ...FILE }).why, /not in the runner clone/);
    assert.match(pushExact(c.dir, w.origin, sha, BRANCH, { env: w.env, ...FILE }).why, /URL/);
    assert.match(pushExact(c.dir, 'https://u:pw@example.com/o/r.git', sha, BRANCH, { env: w.env }).why, /^the repo URL must be/, 'refused before git, naming no URL');
    assert.doesNotMatch(pushExact(c.dir, 'https://u:pw@example.com/o/r.git', sha, BRANCH, { env: w.env }).why, /pw|example/);
    assert.match(pushExact(c.dir, w.url, sha, 'a/../b', { env: w.env, ...FILE }).why, /branch/);
    for (const junk of ['HEAD', ` ${sha}`, `${sha}\n`, sha.toUpperCase()]) assert.match(pushExact(c.dir, w.url, junk, BRANCH, { env: w.env, ...FILE }).why, /full commit id/, junk);
  } finally { w.done(); }
});

// A local https server for one bare repo, in a child process (pushExact waits with spawnSync, which would stop a
// server in this process). It asks for Basic auth, logs each request, and hands the rest to `git http-backend`.
const HTTPS_SERVER = `const https = require('node:https');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const [key, cert, root, log, portFile, backend, gcfg] = process.argv.slice(2);
const want = 'Basic ' + Buffer.from('owner:s3cret').toString('base64');
const note = (o) => { const fd = fs.openSync(log, 'a'); fs.writeSync(fd, JSON.stringify(o) + '\\n'); fs.closeSync(fd); };
const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
  note({ method: req.method, url: req.url, auth: req.headers.authorization === want ? 'ok' : (req.headers.authorization ? 'bad' : 'none') });
  if (req.headers.authorization !== want) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="t"' }); res.end(); return; }
  const u = new URL(req.url, 'https://127.0.0.1');
  const env = { PATH: process.env.PATH, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: '1', REMOTE_USER: 'owner', REMOTE_ADDR: '127.0.0.1',
    REQUEST_METHOD: req.method, PATH_INFO: u.pathname, QUERY_STRING: u.search.slice(1), CONTENT_TYPE: req.headers['content-type'] || '',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: gcfg, HOME: root };
  if (req.headers['content-length']) env.CONTENT_LENGTH = req.headers['content-length'];
  if (req.headers['content-encoding']) env.HTTP_CONTENT_ENCODING = req.headers['content-encoding'];
  if (req.headers['git-protocol']) env.GIT_PROTOCOL = req.headers['git-protocol'];
  const cgi = spawn(backend, [], { env });
  req.pipe(cgi.stdin);
  let head = Buffer.alloc(0);
  let sent = false;
  cgi.stdout.on('data', (d) => {
    if (sent) { res.write(d); return; }
    head = Buffer.concat([head, d]);
    const i = head.indexOf('\\r\\n\\r\\n');
    if (i < 0) return;
    let status = 200;
    const headers = {};
    for (const line of head.subarray(0, i).toString().split('\\r\\n')) {
      const m = /^([^:]+):\\s*(.*)$/.exec(line);
      if (!m) continue;
      if (m[1].toLowerCase() === 'status') status = parseInt(m[2], 10); else headers[m[1]] = m[2];
    }
    res.writeHead(status, headers);
    res.write(head.subarray(i + 4));
    sent = true;
  });
  cgi.stdout.on('end', () => { if (!sent) res.writeHead(500); res.end(); });
});
server.listen(0, '127.0.0.1', () => { const fd = fs.openSync(portFile + '.tmp', 'w'); fs.writeSync(fd, String(server.address().port)); fs.closeSync(fd); fs.linkSync(portFile + '.tmp', portFile); });
`;

const execPath = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout?.trim() ?? '';
const BACKEND = execPath && path.join(execPath, 'git-http-backend');
const OPENSSL = ['/usr/bin/openssl', '/opt/homebrew/bin/openssl', '/usr/local/bin/openssl'].find((p) => fs.existsSync(p));
const httpsSkip = unix.skip || (!OPENSSL && 'no openssl to make a test certificate') || (!(BACKEND && fs.existsSync(BACKEND)) && 'no git http-backend');

test('S08 T13 R18: pushExact pushes one SHA over https to a local test server, with the owner\'s normal credential helper', { skip: httpsSkip, timeout: 60000 }, async () => {
  const w = world('pushhttps');
  let server;
  try {
    const key = path.join(w.T, 'key.pem');
    const cert = path.join(w.T, 'cert.pem');
    const ssl = spawnSync(OPENSSL, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=127.0.0.1'], { encoding: 'utf8' });
    assert.equal(ssl.status, 0, ssl.stderr);
    const log = path.join(w.T, 'server.log');
    const portFile = path.join(w.T, 'port');
    put(path.join(w.T, 'server.cjs'), HTTPS_SERVER);
    server = spawn(process.execPath, [path.join(w.T, 'server.cjs'), key, cert, w.T, log, portFile, BACKEND, w.gcfg], { stdio: 'ignore', env: { PATH: process.env.PATH } });
    for (let i = 0; i < 200 && !fs.existsSync(portFile); i++) await sleep(25);
    const port = readPlainFile(portFile);
    assert.ok(port, 'the server started');
    const url = `https://127.0.0.1:${port}/origin.git`;
    const calls = path.join(w.T, 'helper-calls');
    put(path.join(w.T, 'helper.sh'), `#!/bin/sh\necho "$1" >> "${calls}"\n[ "$1" = get ] && { echo username=owner; echo password=s3cret; }\nexit 0\n`, 0o755);
    const c = runnerClone(w.url, { tmp: w.T, env: w.env, ...FILE });
    assert.ok(c.ok, c.why);
    w.git(c.dir, 'checkout', '-q', '-b', BRANCH);
    w.git(c.dir, 'commit', '-q', '--allow-empty', '-m', 'one');
    const sha = w.git(c.dir, 'rev-parse', 'HEAD');
    // The test server's certificate is its own: the owner's environment here trusts it by name.
    const env = { ...w.env, GIT_SSL_CAINFO: cert, GIT_SSL_NO_VERIFY: '1' };

    // With no helper the push fails at once (no prompt).
    const none = pushExact(c.dir, url, sha, BRANCH, { env, timeoutMs: 20000 });
    assert.equal(none.ok, false);
    assert.equal(w.git(w.origin, 'for-each-ref', `refs/heads/${BRANCH}`), '');

    append(w.gcfg, `[credential]\n\thelper = ${path.join(w.T, 'helper.sh')}\n`);
    const r = pushExact(c.dir, url, sha, BRANCH, { env, timeoutMs: 20000 });
    assert.ok(r.ok, r.why);
    assert.equal(w.git(w.origin, 'rev-parse', `refs/heads/${BRANCH}`), sha);
    assert.match(readPlainFile(calls) ?? '', /^get$/m, 'the owner\'s helper gave the login');
    const lines = (readPlainFile(log) ?? '').trim().split('\n').map((l) => JSON.parse(l));
    assert.ok(lines.some((l) => l.auth === 'none') && lines.some((l) => l.auth === 'ok' && /git-receive-pack/.test(l.url)));
    assert.deepEqual(w.filterWithLogin(), []);
  } finally {
    server?.kill('SIGKILL');
    w.done();
  }
});
