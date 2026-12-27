// EP-autopilot-run-S07 (R7–R7c; architecture AD17; Owner decisions 8, 9, 22, 29): the clean environment an agent
// session and its checks run in. `cleanEnv` takes the owner's environment and answers a copy with no GitHub or
// GitLab login in it, nothing that turns the hooks off or weakens the guard, git's credential helpers cleared,
// `gh` and `glab` pointed at an empty folder, and the run marker set. The Claude and Codex logins stay: a session
// needs them to work. `runChecksClean` runs `yad run checks` as a child process in that environment (TC-41).
//
// What this does NOT stop (R7c; Owner decision 9). The environment stops the usual ways a program finds the
// owner's login. It does not stop a program that looks for it on purpose:
//   - the macOS keychain, where `gh` and git's system helper `osxkeychain` keep tokens;
//   - a git run with its own `-c credential.helper=…`, or with `GIT_CONFIG_COUNT=0` (which drops the empty
//     helper set here, so the helpers of the system and global files come back);
//   - files such as `~/.git-credentials` and `~/.config/gh/hosts.yml`, read by a program pointed back at them;
//   - SSH keys in `~/.ssh` that have no passphrase (no agent is needed for those); an agent named by
//     `IdentityAgent` in `~/.ssh/config`; on macOS, `UseKeychain`, which unlocks keys that HAVE a passphrase; and
//     `GIT_SSH_COMMAND`, `GIT_SSH` and `core.sshCommand`, which are kept and may name a key or an agent;
//   - a login written inside git config itself: a token in a remote URL, in `url.<x>.insteadOf`, or in
//     `http.<url>.extraHeader`; the empty helper does not touch those;
//   - `glab` with no config: it still asks the keyring for gitlab.com (seen below).
// And `runChecksClean` ends the checks' process group, so a process that leaves the group on purpose (`setsid`,
// a detached child) escapes every group kill.
// The guard (it refuses `git push` and `gh` writes from the session itself) and the owner's merge stay the main
// walls. The architecture needs a risk row for this gap, added through a change.
//
// What was checked on 2026-12-27, on macOS with gh 2.103.3 and glab 1.125.0 (the Facts table's open fact):
//   - `gh auth status` with `GH_TOKEN` and `GITHUB_TOKEN` unset and `GH_CONFIG_DIR` an empty folder says
//     "You are not logged into any GitHub hosts" and exits 1, while the same machine's normal `gh auth status`
//     shows a login kept in the keyring. `gh` finds a keyring token only through the hosts its config names,
//     so an empty config folder hides it. It wrote nothing into the folder.
//   - `glab` reads `GLAB_CONFIG_DIR` ("Set to a directory path to override the global configuration location",
//     its own help text). With it an empty folder and the token variables unset, `glab auth status` said
//     "No token found (checked config file, keyring, and environment variables)". It also WROTE `config.yml`,
//     `aliases.yml` and `config.lock` into the folder, so a folder is empty only until a tool runs: every start
//     needs a new one (`makeEmptyDir`).
import { spawn as childSpawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout, clearTimeout } from 'node:timers';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { goalIdOk, runIdOk } from './record.mjs';

// The engine root: the folder that holds the running engine's `bin/yad.mjs`, two folders above this module.
export const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// The owner's GitHub and GitLab logins (AD17's five first), and the programs git and ssh ask for a password.
export const LOGIN_VARS = Object.freeze([
  'GH_TOKEN', 'GITHUB_TOKEN', 'GITLAB_TOKEN', 'GLAB_TOKEN', 'SSH_AUTH_SOCK',
  'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'CI_JOB_TOKEN', 'SDLC_GATE_TOKEN', 'NPM_TOKEN',
  'NODE_AUTH_TOKEN', 'GIT_ASKPASS', 'SSH_ASKPASS',
  // Owner decision 35 (the T05 review): glab's other two token variables, yad's own Product token, and two more
  // GitHub tokens other tools read.
  'GITLAB_ACCESS_TOKEN', 'OAUTH_TOKEN', 'YAD_PRODUCT_TOKEN', 'HOMEBREW_GITHUB_API_TOKEN', 'GITHUB_PAT',
]);
// Each turns the hooks off or weakens the guard. `CLAUDE_CODE_SIMPLE` is what `--bare` sets, and
// `CLAUDE_CODE_SAFE_MODE` what `--safe-mode` sets.
export const GUARD_VARS = Object.freeze(['CLAUDE_CODE_SIMPLE', 'CLAUDE_CODE_SAFE_MODE', 'YAD_HOOK_DISABLE', 'YAD_NO_PREAPPROVE', 'YAD_BIN']);
// git settings given through the environment. They go, every `GIT_CONFIG_KEY_<n>` and `GIT_CONFIG_VALUE_<n>`
// whatever its number, and two settings take their place: an empty `credential.helper`, which clears every helper
// set in a lower file (system, global), and an empty `core.askPass`, which turns off an askpass program a config
// file names (git then does not fall back to `SSH_ASKPASS` either; Owner decision 35). `GIT_CONFIG_GLOBAL` and
// `GIT_CONFIG_NOSYSTEM` are kept: they choose files, and the empty helper still wins over those files.
const GIT_CONFIG_VAR = /^GIT_CONFIG_(?:COUNT|PARAMETERS|KEY_\d+|VALUE_\d+)$/;

// The variables that point git at another repo or change what it reads. A call from inside a git hook has them
// set for the hook's own repo; `yad run checks` must find the repo from its working folder. The union of the
// lists in lock.mjs, hook.mjs and run-checks.mjs (which strips the first three for its gates).
export const GIT_PLACE_VARS = Object.freeze(['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_PREFIX', 'GIT_CEILING_DIRECTORIES', 'GIT_DISCOVERY_ACROSS_FILESYSTEM', 'GIT_NAMESPACE']);

// `<goal-id>/<run-id>`, both valid, as the guard reads the marker (hook.mjs, guardRunFor).
function markerOk(marker) {
  if (typeof marker !== 'string') return false;
  const [g, r, ...more] = marker.split('/');
  return more.length === 0 && goalIdOk(g) && runIdOk(r);
}

// The clean environment, a new object with no prototype, so nothing inherited (an `Object.prototype` value, or
// a `__proto__` key in parsed JSON) can reach a child; only `base`'s own keys whose values are text are copied.
// `base` is not changed. A bad marker throws. So does an `emptyDir` that is
// not an absolute path: an undefined one would leave `gh` reading the owner's own config.
export function cleanEnv(base, { marker, emptyDir } = {}) {
  if (!markerOk(marker)) throw new Error(`the run marker must be <goal-id>/<run-id> with both ids valid (got ${JSON.stringify(marker)})`);
  if (typeof emptyDir !== 'string' || !path.isAbsolute(emptyDir)) throw new Error('emptyDir must be the absolute path of an empty folder (makeEmptyDir)');
  const env = Object.create(null);
  for (const k of Object.keys(base ?? {})) {
    const v = base[k];
    if (typeof v !== 'string' || LOGIN_VARS.includes(k) || GUARD_VARS.includes(k) || GIT_CONFIG_VAR.test(k)) continue;
    env[k] = v;
  }
  env.GIT_CONFIG_COUNT = '2';
  env.GIT_CONFIG_KEY_0 = 'credential.helper';
  env.GIT_CONFIG_VALUE_0 = '';
  env.GIT_CONFIG_KEY_1 = 'core.askPass';
  env.GIT_CONFIG_VALUE_1 = '';
  env.GIT_TERMINAL_PROMPT = '0';
  env.GH_CONFIG_DIR = emptyDir;
  env.GLAB_CONFIG_DIR = emptyDir;
  env.YAD_AUTOPILOT_RUN = marker;
  return env;
}

// A new folder under the system temp folder, mode 0700, by its real path (on macOS the temp folder is a link).
export function makeEmptyDir({ tmp = os.tmpdir() } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'yad-session-empty-')));
  fs.chmodSync(dir, 0o700);
  return dir;
}

// True only for an absolute path to a real folder (not a link) that holds nothing.
export function emptyDirOk(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p)) return false;
  try {
    if (!fs.lstatSync(p).isDirectory()) return false;
    return fs.readdirSync(p).length === 0;
  } catch { return false; }
}

// The checks' own limit when the caller gives none: no check may hold a run forever.
export const CHECKS_TIMEOUT_MS = 30 * 60_000;
// After SIGTERM to the group, SIGKILL this much later. Longer than the 5 s `yad run checks` gives a gate before it
// sends the gate's own group SIGKILL (`onSignal`): each gate runs in a group of its own, which this SIGKILL does not
// reach, so yad must live long enough to end it.
export const CHECKS_KILL_MS = 7_000;
// The last part of the checks' standard error that is kept: the gates' output goes there with --json.
export const STDERR_TAIL_BYTES = 64 * 1024;
// How often the group is asked whether it is gone, and how long past SIGKILL the answer waits for it.
const GONE_POLL_MS = 25;
export const LEFTOVER_WAIT_MS = 2_000;

const refused = (why) => Promise.resolve({ ok: false, code: null, json: null, stderr: '', timedOut: false, why });

// R7b (TC-41; Owner decision 22): `yad run checks --json --no-fetch` in `repoDir`, as a child process with the
// clean environment, in its own process group. `--no-fetch`: with no credential a fetch would fail, so the runner
// fetches first with its own login (S08). Answers a promise of `{ ok, code, json, stderr, timedOut }`: `json` is
// the parsed answer or null, `stderr` its last 64 KiB (the gates' output), `ok` only for exit 0 with an answer;
// `leftover: true` when something in the group outlived SIGKILL. It answers once the group is gone, or at
// most LEFTOVER_WAIT_MS after SIGKILL.
// At `timeoutMs` the group gets SIGTERM (yad then ends the gate it runs, which has a group of its own), and
// SIGKILL `killMs` later. `env`, `node`, `engineRoot`, `spawn` and `platform` are for tests.
export function runChecksClean(repoDir, {
  base, product, marker, emptyDir, timeoutMs = CHECKS_TIMEOUT_MS, killMs = CHECKS_KILL_MS,
  env = process.env, node = process.execPath, engineRoot = ENGINE_ROOT, spawn = childSpawn, platform = process.platform,
} = {}) {
  if (platform === 'win32') return refused('the checks run in a process group of their own, which Windows does not have');
  if (typeof repoDir !== 'string' || !path.isAbsolute(repoDir)) return refused('repoDir must be an absolute path');
  if (!emptyDirOk(emptyDir)) return refused('emptyDir must be an absolute path to a real, empty folder (makeEmptyDir)');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) return refused('timeoutMs must be a whole number of 1 or more');
  for (const [name, v] of [['base', base], ['product', product]]) {
    if (v !== undefined && v !== null && (typeof v !== 'string' || v === '' || v.startsWith('-'))) return refused(`--${name} must be a ref or a path, not an option`);
  }
  let childEnv;
  try { childEnv = cleanEnv(env, { marker, emptyDir }); } catch (e) { return refused(e.message); }
  for (const k of GIT_PLACE_VARS) delete childEnv[k];
  const args = [path.join(engineRoot, 'bin', 'yad.mjs'), 'run', 'checks', '--json', '--no-fetch',
    ...(base ? ['--base', base] : []), ...(product ? ['--product', product] : [])];

  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(node, args, { cwd: repoDir, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    } catch (e) { resolve({ ok: false, code: null, json: null, stderr: '', timedOut: false, why: `could not start: ${e.message}` }); return; }
    const out = [];
    let err = Buffer.alloc(0);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => {
      err = Buffer.concat([err, d]);
      if (err.length > STDERR_TAIL_BYTES) err = err.subarray(err.length - STDERR_TAIL_BYTES);
    });
    // Whether anything is left in the group: signal 0 only asks, and only ESRCH means gone. A group that is gone is
    // never signalled again, so a later group with the same id is never hit.
    const groupAlive = () => { try { process.kill(-child.pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };
    const group = (sig) => { if (!groupAlive()) return; try { process.kill(-child.pid, sig); } catch { /* gone meanwhile */ } };
    let timedOut = false;
    let killTimer = null;
    const timer = setTimeout(() => {
      timedOut = true;
      group('SIGTERM');
      killTimer = setTimeout(() => group('SIGKILL'), killMs);
    }, timeoutMs);
    let done = false;
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      resolve(res);
    };
    const answer = (code, signal) => {
      let json = null;
      try {
        const o = JSON.parse(Buffer.concat(out).toString('utf8'));
        if (o && typeof o === 'object' && !Array.isArray(o)) json = o;
      } catch { /* not an answer */ }
      const ok = !timedOut && code === 0 && json !== null;
      return { ok, code, json, stderr: err.toString('utf8'), timedOut, ...(signal ? { signal } : {}) };
    };
    child.on('error', (e) => finish({ ok: false, code: null, json: null, stderr: err.toString('utf8'), timedOut, why: `could not start: ${e.message}` }));
    // Done when yad EXITS, not when every process holding its output lets go. Anything it left in the group gets
    // SIGTERM, then SIGKILL `killMs` later, as `runGate` ends what a gate left; the answer comes only once the
    // group is gone (or, past SIGKILL, after LEFTOVER_WAIT_MS more). The last output gets a short wait.
    let ended = 0;
    let exited = null;
    let ending = false;
    const waitGone = async (ms) => {
      for (const until = Date.now() + ms; Date.now() < until; await sleep(GONE_POLL_MS)) if (!groupAlive()) return true;
      return !groupAlive();
    };
    const end = async () => {
      if (done || ending) return;
      ending = true;
      child.stdout.destroy(); child.stderr.destroy();
      const res = answer(exited.code, exited.signal);
      if (groupAlive()) {
        group('SIGTERM');
        if (!(await waitGone(killMs))) {
          group('SIGKILL');
          if (!(await waitGone(LEFTOVER_WAIT_MS))) res.leftover = true;
        }
      }
      finish(res);
    };
    const streamEnd = () => { ended++; if (exited && ended === 2) end(); };
    child.stdout.on('end', streamEnd);
    child.stderr.on('end', streamEnd);
    child.on('exit', (code, signal) => {
      exited = { code, signal };
      if (ended === 2) end(); else setTimeout(end, 300);
    });
  });
}
