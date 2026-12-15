// EP-autopilot (the hidden Autopilot track): the lock, the `yad auto` command and its guards.
// Every case runs with its own HOME, so the token file and ~/.config/yadflow are the test's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.YAD_NO_UPDATE_NOTIFIER = '1';
process.env.YAD_PLATFORM_LOGIN = '0';
process.env.YAD_PLATFORM_READ = '0';
process.env.YAD_CAPTURE = '0';

const { lockState, partsOff, tokenPath, LOCK_PARTS } = await import('./auto/lock.mjs');

// A temp Product (just its settings file) and a temp home.
function sandbox({ flag, legacy = false } = {}) {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'yad-auto-'));
  const root = path.join(T, 'product');
  const home = path.join(T, 'home');
  fs.mkdirSync(path.join(root, '.sdlc'), { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  const settings = { name: 'Orchard', platform: null };
  if (flag !== undefined) settings.autopilot = flag;
  fs.writeFileSync(path.join(root, '.sdlc', legacy ? 'hub.json' : 'product.json'), JSON.stringify(settings));
  return { T, root, home, done: () => fs.rmSync(T, { recursive: true, force: true }) };
}
const makeToken = (home) => {
  fs.mkdirSync(path.dirname(tokenPath(home)), { recursive: true });
  fs.writeFileSync(tokenPath(home), '');
};

// TC-01
test('lockState: each part is on only when it is on, in all 8 mixes', () => {
  for (let mask = 0; mask < 8; mask++) {
    const want = { flag: !!(mask & 1), env: !!(mask & 2), token: !!(mask & 4) };
    const s = sandbox({ flag: want.flag ? true : undefined });
    try {
      if (want.token) makeToken(s.home);
      const got = lockState(s.root, want.env ? { YAD_AUTOPILOT: '1' } : {}, s.home);
      assert.deepEqual(got, { ...want, on: want.flag && want.env && want.token }, `mask ${mask}`);
      assert.deepEqual(partsOff(got), LOCK_PARTS.filter((p) => !want[p]), `mask ${mask}`);
    } finally { s.done(); }
  }
});

test('lockState: only `"autopilot": true` and YAD_AUTOPILOT=1 count; the legacy settings name is read', () => {
  for (const v of ['true', 1, 'yes', false, null, {}]) {
    const s = sandbox({ flag: v });
    try { assert.equal(lockState(s.root, {}, s.home).flag, false, JSON.stringify(v)); } finally { s.done(); }
  }
  for (const v of ['true', 'yes', '0', '', ' 1']) assert.equal(lockState(null, { YAD_AUTOPILOT: v }, os.tmpdir()).env, false, v);
  const s = sandbox({ flag: true, legacy: true });
  try { assert.equal(lockState(s.root, {}, s.home).flag, true, 'hub.json alone'); } finally { s.done(); }
});

test('lockState: a broken or missing settings file is flag off, never a throw', () => {
  const s = sandbox();
  try {
    fs.writeFileSync(path.join(s.root, '.sdlc', 'product.json'), '{ not json');
    assert.equal(lockState(s.root, {}, s.home).flag, false);
    fs.writeFileSync(path.join(s.root, '.sdlc', 'product.json'), '[true]');
    assert.equal(lockState(s.root, {}, s.home).flag, false);
    fs.rmSync(path.join(s.root, '.sdlc', 'product.json'));
    assert.equal(lockState(s.root, {}, s.home).flag, false);
  } finally { s.done(); }
});

test('lockState: the token is a plain file at the one fixed place — no variable moves it, a folder or a link is not one', () => {
  const s = sandbox({ flag: true });
  try {
    // A token somewhere else, named by every variable a reader might try: still off.
    const elsewhere = path.join(s.T, 'elsewhere');
    makeToken(elsewhere);
    const env = { YAD_AUTOPILOT: '1', YAD_AUTOPILOT_TOKEN: tokenPath(elsewhere), YAD_AUTOPILOT_OWNER: tokenPath(elsewhere), XDG_CONFIG_HOME: path.join(elsewhere, '.config'), HOME: elsewhere };
    assert.equal(lockState(s.root, env, s.home).token, false);
    // A folder with the token's name.
    fs.mkdirSync(tokenPath(s.home), { recursive: true });
    assert.equal(lockState(s.root, env, s.home).token, false);
    fs.rmSync(tokenPath(s.home), { recursive: true });
    // A link to a real file.
    fs.symlinkSync(tokenPath(elsewhere), tokenPath(s.home));
    assert.equal(lockState(s.root, env, s.home).token, false);
    fs.rmSync(tokenPath(s.home));
    makeToken(s.home);
    assert.equal(lockState(s.root, env, s.home).on, true);
  } finally { s.done(); }
});

test('tokenPath: ~/.config/yadflow/autopilot-owner under the home given', () => {
  assert.equal(tokenPath('/h'), path.join('/h', '.config', 'yadflow', 'autopilot-owner'));
  assert.equal(tokenPath(), path.join(os.homedir(), '.config', 'yadflow', 'autopilot-owner'));
});
