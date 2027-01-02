// EP-autopilot-run-S07 (R7–R7c; architecture AD17; Owner decisions 8, 9, 22, 29, 42): the clean environment an agent
// session and its checks run in. `cleanEnv` takes the owner's environment and answers a copy with no GitHub or
// GitLab login in it, no other variable named like a secret, nothing that turns the hooks off or weakens the guard,
// git's credential helpers cleared, `gh` and `glab` pointed at an empty folder, and the run marker set. The Claude
// and Codex logins stay: a session needs them to work. `runChecksClean` runs `yad run checks` as a child process
// in that environment (TC-41).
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
//   - a gateway or proxy: `ANTHROPIC_BASE_URL`, `ANTHROPIC_CUSTOM_HEADERS` and `HTTPS_PROXY` stay, as the owner's
//     own set-up may need them, and a run cannot tell the owner's gateway from one a host app set;
//   - host apps reached over a local socket (Owner decision 41): the Orca command-line tool on PATH reaches the
//     Orca app with no `ORCA_*` variable at all (`orca status` answered "connected" under `env -i`), and Orca
//     (`orca terminal send`), tmux (`send-keys`, through its default socket named by the user id), VS Code's IPC,
//     and other terminals with remote control (kitty `KITTY_LISTEN_ON`, WezTerm `WEZTERM_UNIX_SOCKET`, Zellij) can
//     type into the owner's open terminals, which hold the owner's logins. The writer is kept out of them by
//     its allow-list; check scripts are not. The later story that limits the network (Owner decision 33) fixes
//     it, for example with a second system user (Owner decision 9, option b), before any real run.
//   - a shell's own system files (`/etc/zshenv`, which this Mac does not have; `/etc/zprofile` and `/etc/zshrc` for
//     a login or an interactive zsh), which zsh reads whatever `ZDOTDIR` says (Owner decision 46). With `ZDOTDIR`
//     a folder of its own, the owner's zsh aliases and functions do not load in a run, and neither does the
//     owner's `~/.zprofile`: in a login shell macOS's `/etc/zprofile` (`path_helper`) can then put `/usr/bin`
//     before `/opt/homebrew/bin`, so the Bash tool may find a `git` or `python3` other than the one Owner
//     decision 36 vetted (Owner decision 49: recorded, and checked in T10);
//   - bash's own start files: `BASH_ENV` and `ENV` are dropped (Owner decision 48) and `SHELL` is zsh, but a bash
//     started as a login shell still reads `~/.bash_profile`. A bash whose standard input is a socket takes itself
//     to be run by a remote shell and reads `~/.bashrc` only when `SHLVL` is missing or 0 (seen on macOS's bash
//     3.2 with Node's 'pipe'), so cleanEnv sets `SHLVL=1` when `base` has no valid level;
//   - the `ZDOTDIR` folder's mode 0500 stops accidental writes (zsh's history, a start file), not a script that
//     changes the mode first;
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
import { rmTree } from '../lib.mjs';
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
  // Owner decision 40 (the T13 review): the GitHub and connector tokens Codex reads.
  'CODEX_GITHUB_PERSONAL_ACCESS_TOKEN', 'CODEX_CONNECTORS_TOKEN',
  // Owner decision 42 (T10's rerun, 2026-12-29): a GitHub token set in the owner's own shell that reached the
  // session's Bash tool. SECRET_NAME below catches it too; the name stays here so the list says what is known.
  'GITHUB_PERSONAL_ACCESS_TOKEN',
]);
// Each turns the hooks off or weakens the guard. `CLAUDE_CODE_SIMPLE` is what `--bare` sets, and
// `CLAUDE_CODE_SAFE_MODE` what `--safe-mode` sets.
export const GUARD_VARS = Object.freeze(['CLAUDE_CODE_SIMPLE', 'CLAUDE_CODE_SAFE_MODE', 'YAD_HOOK_DISABLE', 'YAD_NO_PREAPPROVE', 'YAD_BIN']);
// Owner decisions 39 and 40 (T10's first real session, 2026-12-28, and the T13 review, 2026-12-29): the runner
// may itself run inside a Claude Code or Codex session, or an app that hosts one (Orca, VS Code, tmux). That
// session's own variables reached the writer: it loaded the parent's plug-ins (`CLAUDE_CODE_PLUGIN_DIRS`, which
// S06's no-add-ons check cannot see) and was linked to the parent session (`CLAUDE_CODE_MESSAGING_SOCKET`/`_TOKEN`,
// `CLAUDE_CODE_CHILD_SESSION`). Other names of the same families do worse: `CLAUDE_ENV_FILE` names a script run
// before every Bash command, a parent Codex session's `CODEX_*` can send command runs to another server, and
// `NODE_OPTIONS` can load code into the guard's own `node`. So whole families go, by name prefix, so that a new
// variable of the same family goes too: every `CLAUDE_*` (`CLAUDE_CODE_*`, `CLAUDE_PLUGIN_*`, `CLAUDE_ENV_FILE`,
// `CLAUDE_BG_*`, `CLAUDE_BRIDGE_*`, `CLAUDE_SESSION_*`, …), `CCR_*`, `MCP_*`, `CODEX_*`, `ORCA_*` and `VSCODE_*`,
// and the single names below. Kept from those families: only `HOST_KEPT_VARS`. `NODE_OPTIONS` is dropped whole, so
// a build that relies on it (for example `--max-old-space-size`) can fail; that failure is loud, not silent.
export const HOST_PREFIXES = Object.freeze(['CLAUDE_', 'CCR_', 'MCP_', 'CODEX_', 'ORCA_', 'VSCODE_']);
export const HOST_VARS = Object.freeze(['CLAUDECODE', 'FORCE_AUTOUPDATE_PLUGINS', 'ANTHROPIC_UNIX_SOCKET', 'NODE_OPTIONS', 'NODE_PATH', 'TMUX', 'TMUX_PANE']);
// The `CLAUDE_CODE_*` variables kept, each because a Claude Code login, the choice of provider, or the way to reach
// it needs it (code.claude.com/docs/en/env-vars, read 2026-12-28 and 29; each name is also in the 2.1.358 binary):
//   - the claude.ai login given as a variable: `CLAUDE_CODE_OAUTH_TOKEN` ("takes precedence over keychain-stored
//     credentials"; made by `claude setup-token`), and `CLAUDE_CODE_OAUTH_REFRESH_TOKEN` with the
//     `CLAUDE_CODE_OAUTH_SCOPES` it needs; `CLAUDE_CODE_CUSTOM_OAUTH_URL`, a company's own sign-in address;
//   - the provider: `CLAUDE_CODE_USE_*` (Bedrock, Vertex, Foundry, Mantle, a gateway, Claude Platform on AWS or
//     Google Cloud), and the `CLAUDE_CODE_SKIP_*_AUTH` a gateway set-up needs;
//   - the way to it: `CLAUDE_CODE_PROXY_RESOLVES_HOSTS`, `CLAUDE_CODE_ENABLE_PROXY_AUTH_HELPER`, and for Google
//     Cloud `CLAUDE_CODE_GOOGLE_CREDENTIAL_HOSTS` and `CLAUDE_CODE_SKIP_GOOGLE_CREDENTIAL_CHECK`;
//   - the mTLS client login: `CLAUDE_CODE_CLIENT_CERT`, `CLAUDE_CODE_CLIENT_KEY`, `CLAUDE_CODE_CLIENT_KEY_PASSPHRASE`;
//     and `CLAUDE_CODE_API_KEY_HELPER_TTL_MS`, for an `apiKeyHelper` login.
// Not kept: `CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR` and `CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR` (a session gets only
// its three pipes, so a parent's descriptor number means nothing there); `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST`
// (the parent's host, not this run, would choose the provider); `CLAUDE_CODE_TMPDIR` (a parent's temp folder,
// which Claude Code then shares with the session; the default is used); and `CLAUDE_CODE_CERT_STORE` (a parent
// could narrow or widen the TLS trust; the default, the bundled and the system stores, is used).
export const CLAUDE_LOGIN_VARS = Object.freeze([
  'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_OAUTH_REFRESH_TOKEN', 'CLAUDE_CODE_OAUTH_SCOPES', 'CLAUDE_CODE_CUSTOM_OAUTH_URL',
  'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY', 'CLAUDE_CODE_USE_MANTLE', 'CLAUDE_CODE_USE_GATEWAY',
  'CLAUDE_CODE_USE_ANTHROPIC_AWS', 'CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD',
  'CLAUDE_CODE_SKIP_BEDROCK_AUTH', 'CLAUDE_CODE_SKIP_VERTEX_AUTH', 'CLAUDE_CODE_SKIP_FOUNDRY_AUTH', 'CLAUDE_CODE_SKIP_MANTLE_AUTH',
  'CLAUDE_CODE_SKIP_ANTHROPIC_AWS_AUTH', 'CLAUDE_CODE_SKIP_ANTHROPIC_GOOGLE_CLOUD_AUTH',
  'CLAUDE_CODE_PROXY_RESOLVES_HOSTS', 'CLAUDE_CODE_ENABLE_PROXY_AUTH_HELPER',
  'CLAUDE_CODE_GOOGLE_CREDENTIAL_HOSTS', 'CLAUDE_CODE_SKIP_GOOGLE_CREDENTIAL_CHECK',
  'CLAUDE_CODE_CLIENT_CERT', 'CLAUDE_CODE_CLIENT_KEY', 'CLAUDE_CODE_CLIENT_KEY_PASSPHRASE', 'CLAUDE_CODE_API_KEY_HELPER_TTL_MS',
]);
// Every name kept from the host families: the Claude Code logins above; `CLAUDE_CONFIG_DIR`, where the Claude Code
// login and settings are kept; and the Codex logins and home (`CODEX_HOME`, `CODEX_API_KEY`, `CODEX_ACCESS_TOKEN`,
// and `CODEX_CA_CERTIFICATE` for a company's TLS proxy; each is in the codex-cli 0.179.0 binary). The other logins
// match no family and stay as they are: `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` and the other `ANTHROPIC_*`
// (`ANTHROPIC_UNIX_SOCKET` aside), `OPENAI_API_KEY`, `HTTPS_PROXY`, and `HOME` and `USER`, through which Claude Code
// finds its login in the macOS keychain. Those of them named like a secret are kept by name (SECRET_KEPT_VARS).
export const HOST_KEPT_VARS = Object.freeze(['CLAUDE_CONFIG_DIR', ...CLAUDE_LOGIN_VARS, 'CODEX_HOME', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN', 'CODEX_CA_CERTIFICATE']);
// Owner decision 48 (the T17 review): the files a non-interactive bash (`BASH_ENV`) or sh (`ENV`) runs first. A
// parent that set one would run its file before every check script and every shell command of the session.
export const SHELL_START_VARS = Object.freeze(['BASH_ENV', 'ENV']);
// The shell a session runs (Owner decision 48): zsh, whose start files `ZDOTDIR` points away from the owner's.
// Claude Code and Codex run `SHELL`; a bash there would read the owner's `~/.bash_profile` and `BASH_ENV`.
export const ZSH_PATH = '/bin/zsh';
// S08 R45 (S07 decision 51): what is known about the session's own messaging socket (the one Claude Code opens
// for `CLAUDE_CODE_MESSAGING_TOKEN`), as T17 finds it: `closed` (the clean environment holds the setting that turns
// it off, and S10 checks it), `harmless` (a message to it can do nothing the guard would refuse, for the version in
// tested-versions.json), or `open` (harmful and cannot be closed: the runner stays refused). Until T17 is done it
// is `unchecked`, and R39 refuses a run.
export const MESSAGING_SOCKET = 'unchecked';
// True only for an absolute path to a file this user may run (a link to one is followed).
export function shellOk(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p)) return false;
  try {
    if (!fs.statSync(p).isFile()) return false;
    fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch { return false; }
}
// A host session's variable: in a family above, and not kept.
const hostVar = (k) => !HOST_KEPT_VARS.includes(k) && (HOST_VARS.includes(k) || HOST_PREFIXES.some((p) => k.startsWith(p)));

// Owner decision 42 (T10's rerun, 2026-12-29: `GITHUB_PERSONAL_ACCESS_TOKEN`, not on any list, reached the session's
// Bash tool). A list of names always misses one, so every variable NAMED like a secret goes too: its name, in any
// case, holds `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD` or `CREDENTIAL`, or ends in `_PAT` or `_KEY`. Owner decision
// 45 (the T15 review) adds the names of publish and post logins: `AUTH` as a whole word (`NPM_CONFIG__AUTH`,
// `HATCH_INDEX_AUTH`, `DOCKER_AUTH_CONFIG`; not `GIT_AUTHOR_NAME`), `APIKEY`, `PASSPHRASE`, `WEBHOOK`, `JWT` and
// `COOKIE` anywhere, and the endings `_PASS`, `_PWD` and `_SESSION` (not `PWD` or `OLDPWD`). The rule looks at
// names only, never at values, and only at `base`'s names: the variables cleanEnv sets itself are set after it.
// What it catches that is not a secret: counts such as `MAX_THINKING_TOKENS` and `MAX_MCP_OUTPUT_TOKENS` (a
// session then uses Claude Code's defaults) and a name such as `TOKENIZER_PATH`; a build that needs one fails
// loudly. One build setting is kept by name (`NOT_SECRET_VARS`). What it misses: a secret whose name has none of
// these words, a password inside a URL (`DATABASE_URL`, `SENTRY_DSN`), a value in a file, and the gaps of R7c.
export const SECRET_NAME = /TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|APIKEY|PASSPHRASE|WEBHOOK|JWT|COOKIE|(?:^|_)AUTH(?:$|_)|_PAT$|_KEY$|_PASS$|_PWD$|_SESSION$/i;
// Named like a secret, and not one: the Hugging Face tokenizers' thread switch, which builds set.
export const NOT_SECRET_VARS = Object.freeze(['TOKENIZERS_PARALLELISM']);
// The logins a session needs, kept although named like a secret: `HOST_KEPT_VARS`, then each name Claude Code's
// docs give for a login (code.claude.com/docs/en/env-vars, authentication, amazon-bedrock, google-vertex-ai and
// microsoft-foundry, read 2026-12-29; each is also in the 2.1.358 binary), and Codex's `OPENAI_API_KEY`:
//   - Anthropic's API: `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` (a gateway's bearer token), and
//     `ANTHROPIC_AWS_API_KEY` (Claude Platform on AWS);
//   - Workload Identity Federation (the `oidc_federation` login): `ANTHROPIC_IDENTITY_TOKEN` and
//     `ANTHROPIC_IDENTITY_TOKEN_FILE` (the authentication page and platform.claude.com's WIF reference); its ids
//     (`ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID`, …) match no rule and stay;
//   - Amazon Bedrock: `AWS_SECRET_ACCESS_KEY` and `AWS_SESSION_TOKEN` (with `AWS_ACCESS_KEY_ID`, which the rule
//     does not catch), `AWS_BEARER_TOKEN_BEDROCK` (a Bedrock API key), and `AWS_SHARED_CREDENTIALS_FILE` (a path);
//   - Google Cloud: `GOOGLE_APPLICATION_CREDENTIALS` (the path of a key or credential file);
//   - Microsoft Foundry: `ANTHROPIC_FOUNDRY_API_KEY` and `ANTHROPIC_FOUNDRY_AUTH_TOKEN`.
// Not kept: the cloud SDKs' other credential names that no Claude Code docs page gives, such as
// `AWS_WEB_IDENTITY_TOKEN_FILE`, `AWS_CONTAINER_AUTHORIZATION_TOKEN`, `AZURE_CLIENT_SECRET` and
// `AZURE_FEDERATED_TOKEN_FILE` (each in the binary). A login through one of them fails loudly at the first
// request; a profile file (`AWS_PROFILE`, `~/.aws`) or `az login` still works. Every name kept here reaches the
// session's own Bash tool: Claude Code passes its environment on, so the writer cannot be split (R7c).
export const SECRET_KEPT_VARS = Object.freeze([
  ...HOST_KEPT_VARS.filter((k) => SECRET_NAME.test(k)),
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_AWS_API_KEY', 'ANTHROPIC_IDENTITY_TOKEN', 'ANTHROPIC_IDENTITY_TOKEN_FILE',
  'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_BEARER_TOKEN_BEDROCK', 'AWS_SHARED_CREDENTIALS_FILE',
  'GOOGLE_APPLICATION_CREDENTIALS', 'ANTHROPIC_FOUNDRY_API_KEY', 'ANTHROPIC_FOUNDRY_AUTH_TOKEN', 'OPENAI_API_KEY',
]);
// Named like a secret, and neither a kept login nor a known setting.
const secretVar = (k) => SECRET_NAME.test(k) && !SECRET_KEPT_VARS.includes(k) && !NOT_SECRET_VARS.includes(k);

// Owner decision 44 (the T15 review): the checks never need a Claude, Codex or cloud login, and a check script the
// session edited could use one to spend money, deploy or push to a cloud registry. So `runChecksClean` drops
// them too: every kept host name (`HOST_KEPT_VARS`: the Claude Code logins and provider switches, and
// `CLAUDE_CONFIG_DIR` and `CODEX_HOME`, the folders that hold the Claude and Codex logins; no check runs Claude
// Code or Codex), every `SECRET_KEPT_VARS`, the other half of an AWS key (`AWS_ACCESS_KEY_ID`), and the rest of
// the federation login (its ids, `ANTHROPIC_PROFILE` and `ANTHROPIC_CONFIG_DIR`, the folder of its profiles).
export const CHECKS_LOGIN_VARS = Object.freeze([...new Set([
  ...HOST_KEPT_VARS, ...SECRET_KEPT_VARS, 'AWS_ACCESS_KEY_ID',
  'ANTHROPIC_FEDERATION_RULE_ID', 'ANTHROPIC_ORGANIZATION_ID', 'ANTHROPIC_SERVICE_ACCOUNT_ID', 'ANTHROPIC_WORKSPACE_ID',
  'ANTHROPIC_PROFILE', 'ANTHROPIC_CONFIG_DIR',
])]);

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

// One folder under two spellings: the same text, the same resolved path (a trailing slash), or, for folders that
// exist, the same real path (a link).
function sameFolder(a, b) {
  if (a === b || path.resolve(a) === path.resolve(b)) return true;
  try { return fs.realpathSync(a) === fs.realpathSync(b); } catch { return false; }
}

// The clean environment, a new object with no prototype, so nothing inherited (an `Object.prototype` value, or
// a `__proto__` key in parsed JSON) can reach a child; only `base`'s own keys whose values are text are copied.
// `base` is not changed. A bad marker throws. So does an `emptyDir` that is
// not an absolute path: an undefined one would leave `gh` reading the owner's own config. `forChecks: true` also
// drops the logins a session keeps (CHECKS_LOGIN_VARS; Owner decision 44). `zdotDir` is the read-only folder
// `ZDOTDIR` names (makeZdotDir; Owner decision 47). It is required (S08 R11): a missing one throws, as does one
// that is the folder for gh and glab under another spelling. `shell` is for tests: when it is not a file this user may run, `SHELL` is left out (the session's start refuses then).
export function cleanEnv(base, { marker, emptyDir, zdotDir, forChecks = false, shell = ZSH_PATH } = {}) {
  if (!markerOk(marker)) throw new Error(`the run marker must be <goal-id>/<run-id> with both ids valid (got ${JSON.stringify(marker)})`);
  if (typeof emptyDir !== 'string' || !path.isAbsolute(emptyDir)) throw new Error('emptyDir must be the absolute path of an empty folder (makeEmptyDir)');
  if ((typeof zdotDir !== 'string' || !path.isAbsolute(zdotDir) || sameFolder(zdotDir, emptyDir))) throw new Error('zdotDir must be the absolute path of a folder of its own (makeZdotDir), not the folder for gh and glab');
  const env = Object.create(null);
  for (const k of Object.keys(base ?? {})) {
    const v = base[k];
    if (typeof v !== 'string' || LOGIN_VARS.includes(k) || GUARD_VARS.includes(k) || GIT_CONFIG_VAR.test(k) || hostVar(k) || secretVar(k)) continue;
    if (forChecks && CHECKS_LOGIN_VARS.includes(k)) continue;
    if (SHELL_START_VARS.includes(k) || k === 'SHELL') continue;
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
  // Owner decision 46 (T10's third run, 2026-12-29): zsh reads `$ZDOTDIR/.zshenv` (by default `~/.zshenv`) on every
  // start, the `zsh -c` that Claude Code's Bash tool runs for each command too, and the owner's file exported a
  // token that cleanEnv had dropped. Pointed at a folder of its own that holds nothing and cannot be written
  // (Owner decision 47), zsh finds no file of the owner's to read and writes none (no `.zsh_history`).
  env.ZDOTDIR = zdotDir;
  if (shellOk(shell)) env.SHELL = shell;
  // bash takes itself to be run by a remote shell, and reads `~/.bashrc`, when its standard input is a socket and
  // `SHLVL` is missing or 0 (bash 3.2 on macOS; Node's 'pipe' is a socket there). A valid level is kept.
  if (!/^[1-9]\d*$/.test(env.SHLVL ?? '')) env.SHLVL = '1';
  env.YAD_AUTOPILOT_RUN = marker;
  // The owner's claude.ai tool servers are not fetched (Owner decision 40).
  env.ENABLE_CLAUDEAI_MCP_SERVERS = 'false';
  return env;
}

// A new folder under the system temp folder, mode 0700, by its real path (on macOS the temp folder is a link).
export function makeEmptyDir({ tmp = os.tmpdir() } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'yad-session-empty-')));
  fs.chmodSync(dir, 0o700);
  return dir;
}

// Owner decision 47: the folder `ZDOTDIR` names, its own, apart from the one for gh and glab, made like it, then
// set to mode 0500 so that zsh can write no start file and no history into it. Its owner can still remove it
// (rmTree opens a folder first).
export function makeZdotDir({ tmp = os.tmpdir() } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'yad-session-zdot-')));
  fs.chmodSync(dir, 0o500);
  return dir;
}

// True only for an empty real folder (emptyDirOk) that no one may write into.
export function zdotDirOk(p) {
  if (!emptyDirOk(p)) return false;
  try { return (fs.lstatSync(p).mode & 0o222) === 0; } catch { return false; }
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

// R7b (TC-41; Owner decisions 22 and 44): `yad run checks --json --no-fetch` in `repoDir`, as a child process with
// the clean environment for checks (no Claude, Codex or cloud login either), in its own process group. `--no-fetch`: with no credential a fetch would fail, so the runner
// fetches first with its own login (S08). Answers a promise of `{ ok, code, json, stderr, timedOut }`: `json` is
// the parsed answer or null, `stderr` its last 64 KiB (the gates' output), `ok` only for exit 0 with an answer;
// `leftover: true` when something in the group outlived SIGKILL. It answers once the group is gone, or at
// most LEFTOVER_WAIT_MS after SIGKILL.
// At `timeoutMs` the group gets SIGTERM (yad then ends the gate it runs, which has a group of its own), and
// SIGKILL `killMs` later. The checks get a `ZDOTDIR` folder of their own (makeZdotDir, under `tmp`), never a
// session's, removed once the answer is ready (Owner decision 47). `env`, `node`, `engineRoot`, `spawn`,
// `platform` and `tmp` are for tests.
export function runChecksClean(repoDir, {
  base, product, marker, emptyDir, timeoutMs = CHECKS_TIMEOUT_MS, killMs = CHECKS_KILL_MS,
  env = process.env, node = process.execPath, engineRoot = ENGINE_ROOT, spawn = childSpawn, platform = process.platform,
  tmp = os.tmpdir(),
} = {}) {
  if (platform === 'win32') return refused('the checks run in a process group of their own, which Windows does not have');
  if (typeof repoDir !== 'string' || !path.isAbsolute(repoDir)) return refused('repoDir must be an absolute path');
  if (!emptyDirOk(emptyDir)) return refused('emptyDir must be an absolute path to a real, empty folder (makeEmptyDir)');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) return refused('timeoutMs must be a whole number of 1 or more');
  for (const [name, v] of [['base', base], ['product', product]]) {
    if (v !== undefined && v !== null && (typeof v !== 'string' || v === '' || v.startsWith('-'))) return refused(`--${name} must be a ref or a path, not an option`);
  }
  const args = [path.join(engineRoot, 'bin', 'yad.mjs'), 'run', 'checks', '--json', '--no-fetch',
    ...(base ? ['--base', base] : []), ...(product ? ['--product', product] : [])];
  let zdotDir;
  try { zdotDir = makeZdotDir({ tmp }); } catch (e) { return refused(`the folder for zsh could not be made: ${e.message}`); }
  const removeZdot = () => { try { rmTree(zdotDir, { within: path.dirname(zdotDir) }); } catch { /* left in the temp folder */ } };
  let childEnv;
  try {
    childEnv = cleanEnv(env, { marker, emptyDir, zdotDir, forChecks: true });
    for (const k of GIT_PLACE_VARS) delete childEnv[k];
  } catch (e) { removeZdot(); return refused(e.message); }
  if (!zdotDirOk(zdotDir)) { removeZdot(); return refused('the folder for zsh is missing, not empty, or not read-only, so the checks were not run'); }

  // Anything that throws in here answers, and removes the zsh folder, rather than leave a promise that rejects.
  return new Promise((resolve) => {
    try {
      let child;
      try {
        child = spawn(node, args, { cwd: repoDir, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
      } catch (e) { removeZdot(); resolve({ ok: false, code: null, json: null, stderr: '', timedOut: false, why: `could not start: ${e.message}` }); return; }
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
        removeZdot();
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
    } catch (e) {
      removeZdot();
      resolve({ ok: false, code: null, json: null, stderr: '', timedOut: false, why: `the checks could not be run: ${e.message}` });
    }
  });
}

