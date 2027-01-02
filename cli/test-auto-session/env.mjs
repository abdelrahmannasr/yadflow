// EP-autopilot-run-S07 T05: the clean environment and the checks run with no credential (TC-40 at unit level,
// TC-41; R7–R7c). Every case runs in its own temp folder. No case changes `process.env`: each passes its own
// `env` to what it starts. git runs with no system or global config unless a case gives it one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { rmTree, writeFileAtomic } from '../lib.mjs';

const {
  cleanEnv, makeEmptyDir, emptyDirOk, runChecksClean, LOGIN_VARS, GUARD_VARS, CLAUDE_LOGIN_VARS, HOST_KEPT_VARS, ENGINE_ROOT, STDERR_TAIL_BYTES,
  SECRET_NAME, SECRET_KEPT_VARS, NOT_SECRET_VARS, CHECKS_LOGIN_VARS, makeZdotDir, zdotDirOk, shellOk, ZSH_PATH, MESSAGING_SOCKET,
} = await import('../auto/session-env.mjs');

const MARKER = 'G-env-check/R-20261227-0001';
// The `ZDOTDIR` folder the cases that never start zsh pass (S08 R11: cleanEnv needs one).
const ZDOT = '/x/zdot';
const tmp = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `yad-s07-env-${name}-`)));
// Every temp folder is made by its real path under the temp folder, so no folder on the way is a link.
const TMP = fs.realpathSync(os.tmpdir());
const write = (p, s, mode) => writeFileAtomic(p, s, { within: TMP, ...(mode ? { mode } : {}) });
const rm = (...dirs) => { for (const d of dirs) rmTree(d, { within: TMP }); };
// git with nothing from the machine: no system file, no global file, no prompt.
const GIT_BASE = { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_TERMINAL_PROMPT: '0' };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };
async function gone(pid, ms = 3000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (!alive(pid)) return true;
  return !alive(pid);
}

// R7's lists, written out here so a change to the module's lists fails a test.
const REMOVED = ['GH_TOKEN', 'GITHUB_TOKEN', 'GITLAB_TOKEN', 'GLAB_TOKEN', 'SSH_AUTH_SOCK', 'GH_ENTERPRISE_TOKEN',
  'GITHUB_ENTERPRISE_TOKEN', 'CI_JOB_TOKEN', 'SDLC_GATE_TOKEN', 'NPM_TOKEN', 'NODE_AUTH_TOKEN', 'GIT_ASKPASS', 'SSH_ASKPASS',
  'GITLAB_ACCESS_TOKEN', 'OAUTH_TOKEN', 'YAD_PRODUCT_TOKEN', 'HOMEBREW_GITHUB_API_TOKEN', 'GITHUB_PAT',
  'CODEX_GITHUB_PERSONAL_ACCESS_TOKEN', 'CODEX_CONNECTORS_TOKEN', 'GITHUB_PERSONAL_ACCESS_TOKEN',
  'CLAUDE_CODE_SIMPLE', 'CLAUDE_CODE_SAFE_MODE', 'YAD_HOOK_DISABLE', 'YAD_NO_PREAPPROVE', 'YAD_BIN'];
const KEPT = { ANTHROPIC_API_KEY: 'sk-ant-keep', CLAUDE_CODE_OAUTH_TOKEN: 'oauth-keep', CLAUDE_CONFIG_DIR: '/x/claude',
  OPENAI_API_KEY: 'sk-openai-keep', CODEX_API_KEY: 'codex-keep', CODEX_HOME: '/x/codex', HOME: '/x/home', PATH: '/x/bin:/usr/bin',
  GIT_CONFIG_GLOBAL: '/x/gitconfig', GIT_CONFIG_NOSYSTEM: '1', LANG: 'en_US.UTF-8', GH_HOST: 'github.com' };

test('S07 R7: every listed login and guard variable set in base is gone; nothing else is', () => {
  assert.deepEqual([...LOGIN_VARS, ...GUARD_VARS].sort(), [...REMOVED].sort(), 'the module removes exactly R7\'s lists');
  for (const k of REMOVED) {
    const base = { ...KEPT, [k]: `value-of-${k}` };
    const env = cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
    assert.equal(Object.hasOwn(env, k), false, `${k} is removed`);
    // The passing twin: without it in base, the rest is all there.
    for (const [kk, v] of Object.entries(KEPT)) assert.equal(env[kk], v, `${kk} is kept when ${k} is removed`);
  }
});

test('S07 R7: the Claude and Codex logins, HOME and PATH stay, with their values', () => {
  const env = cleanEnv({ ...KEPT, GH_TOKEN: 'gh-secret' }, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
  for (const k of ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CONFIG_DIR', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_HOME', 'HOME', 'PATH']) {
    assert.equal(env[k], KEPT[k], k);
  }
  assert.equal(Object.values(env).includes('gh-secret'), false, 'no value of a removed variable is left under another name');
});

// Owner decisions 39 and 40: what T10's first real session inherited from the Claude Code session (in Orca) it ran
// in, the further families the T13 review found, and new names of each, which the prefixes drop too.
const PARENT = {
  'CLAUDE_CODE_*': ['CLAUDE_CODE_CHILD_NOTES_DIR', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_EXECPATH',
    'CLAUDE_CODE_FORCE_TERMINAL_IMAGES', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_PLUGIN_DIRS',
    'CLAUDE_CODE_SESSION_ATTENDED', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS',
    'CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST', 'CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR', 'CLAUDE_CODE_TMPDIR', 'CLAUDE_CODE_CERT_STORE',
    'CLAUDE_CODE_SOME_FUTURE_NAME', 'CLAUDE_CODE_'],
  'CLAUDE_* (other)': ['CLAUDE_PLUGIN_DATA', 'CLAUDE_PLUGIN_ROOT', 'CLAUDE_PID', 'CLAUDE_EFFORT', 'CLAUDE_ENV_FILE', 'CLAUDE_BG_X',
    'CLAUDE_BRIDGE_SESSION_ID', 'CLAUDE_RUNNER_X', 'CLAUDE_SSH_X', 'CLAUDE_REMOTE_X', 'CLAUDE_SDK_X', 'CLAUDE_AGENT_SDK_VERSION',
    'CLAUDE_SESSION_ID', 'CLAUDE_TRUSTED_DEVICE_TOKEN', 'CLAUDE_SECURESTORAGE_CONFIG_DIR', 'CLAUDE_CHROME_X', 'CLAUDE_COWORK_X',
    'CLAUDE_DEV_MODS_DIR', 'CLAUDE_CC_X', 'CLAUDE_JOB_DIR', 'CLAUDE_SKILL_DIR', 'CLAUDE_PROJECT_DIR', 'CLAUDE_CODEX', 'CLAUDE_PIDS', 'CLAUDE_'],
  'CCR_*': ['CCR_SESSION_ID', 'CCR_SOME_FUTURE_NAME', 'CCR_'],
  'MCP_*': ['MCP_TIMEOUT', 'MCP_SERVER_URL', 'MCP_'],
  'CODEX_*': ['CODEX_COMPANION_SESSION_ID', 'CODEX_THREAD_ID', 'CODEX_SANDBOX', 'CODEX_EXEC_SERVER_URL', 'CODEX_SOME_FUTURE_NAME'],
  'ORCA_*': ['ORCA_AGENT_HOOK_TOKEN', 'ORCA_AGENT_LAUNCH_TOKEN', 'ORCA_WORKTREE_ID', 'ORCA_SOME_FUTURE_NAME'],
  'VSCODE_*': ['VSCODE_INSPECTOR_OPTIONS', 'VSCODE_GIT_IPC_HANDLE', 'VSCODE_GIT_ASKPASS_NODE', 'VSCODE_GIT_ASKPASS_MAIN', 'VSCODE_IPC_HOOK_CLI'],
  CLAUDECODE: ['CLAUDECODE'],
  FORCE_AUTOUPDATE_PLUGINS: ['FORCE_AUTOUPDATE_PLUGINS'],
  ANTHROPIC_UNIX_SOCKET: ['ANTHROPIC_UNIX_SOCKET'],
  NODE_OPTIONS: ['NODE_OPTIONS'],
  NODE_PATH: ['NODE_PATH'],
  TMUX: ['TMUX'],
  TMUX_PANE: ['TMUX_PANE'],
};
// The Claude Code login and provider variables kept on purpose, the whole kept list, and names close to the
// dropped ones that stay.
const CLAUDE_LOGINS = ['CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_OAUTH_REFRESH_TOKEN', 'CLAUDE_CODE_OAUTH_SCOPES', 'CLAUDE_CODE_CUSTOM_OAUTH_URL',
  'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY', 'CLAUDE_CODE_USE_MANTLE', 'CLAUDE_CODE_USE_GATEWAY',
  'CLAUDE_CODE_USE_ANTHROPIC_AWS', 'CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD',
  'CLAUDE_CODE_SKIP_BEDROCK_AUTH', 'CLAUDE_CODE_SKIP_VERTEX_AUTH', 'CLAUDE_CODE_SKIP_FOUNDRY_AUTH', 'CLAUDE_CODE_SKIP_MANTLE_AUTH',
  'CLAUDE_CODE_SKIP_ANTHROPIC_AWS_AUTH', 'CLAUDE_CODE_SKIP_ANTHROPIC_GOOGLE_CLOUD_AUTH',
  'CLAUDE_CODE_PROXY_RESOLVES_HOSTS', 'CLAUDE_CODE_ENABLE_PROXY_AUTH_HELPER',
  'CLAUDE_CODE_GOOGLE_CREDENTIAL_HOSTS', 'CLAUDE_CODE_SKIP_GOOGLE_CREDENTIAL_CHECK',
  'CLAUDE_CODE_CLIENT_CERT', 'CLAUDE_CODE_CLIENT_KEY', 'CLAUDE_CODE_CLIENT_KEY_PASSPHRASE', 'CLAUDE_CODE_API_KEY_HELPER_TTL_MS'];
const HOST_KEPT = ['CLAUDE_CONFIG_DIR', ...CLAUDE_LOGINS, 'CODEX_HOME', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN', 'CODEX_CA_CERTIFICATE'];
const NEAR_KEPT = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_CUSTOM_HEADERS', 'HTTPS_PROXY',
  'NODE_ENV', 'NODE_EXTRA_CA_CERTS', 'MCPX', 'XMCP_Y', 'CCRX', 'CODEX', 'ORCA', 'MY_ORCA_X', 'XCLAUDE_CODE_Y', 'CLAUDECODE_X',
  'CLAUDE', 'TMUXX', 'MY_TMUX', 'VSCODE', 'OPENAI_API_KEY', 'USER', 'HOME'];

test('S07 R7 (decisions 39, 40): each host family is dropped, every name in it', () => {
  for (const [family, names] of Object.entries(PARENT)) {
    const base = { ...KEPT, ...Object.fromEntries(names.map((k) => [k, `value-of-${k}`])) };
    const env = cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
    for (const k of names) assert.equal(Object.hasOwn(env, k), false, `${family}: ${k} is dropped`);
    for (const [kk, v] of Object.entries(KEPT)) assert.equal(env[kk], v, `${family}: ${kk} stays`);
  }
});

test('S07 R7 (decisions 39, 40): the kept lists are exact; each kept login and each near name stays', () => {
  assert.deepEqual([...CLAUDE_LOGIN_VARS].sort(), [...CLAUDE_LOGINS].sort(), 'the Claude Code kept list is exactly the login and provider names');
  assert.deepEqual([...HOST_KEPT_VARS].sort(), [...HOST_KEPT].sort(), 'the host kept list is exact');
  for (const k of [...HOST_KEPT, ...NEAR_KEPT]) {
    const env = cleanEnv({ [k]: `value-of-${k}`, CLAUDE_CODE_MESSAGING_TOKEN: 'parent' }, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
    assert.equal(env[k], `value-of-${k}`, `${k} is kept`);
    assert.equal(Object.hasOwn(env, 'CLAUDE_CODE_MESSAGING_TOKEN'), false);
  }
  // The guard variables stay dropped though they share the CLAUDE_CODE_ prefix.
  for (const k of ['CLAUDE_CODE_SIMPLE', 'CLAUDE_CODE_SAFE_MODE']) {
    assert.equal(HOST_KEPT_VARS.includes(k), false);
    assert.equal(Object.hasOwn(cleanEnv({ [k]: '1' }, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT }), k), false, k);
  }
});

test('S07 R7c: ANTHROPIC_BASE_URL and HTTPS_PROXY are kept on purpose (the gateway note)', () => {
  const env = cleanEnv({ ANTHROPIC_BASE_URL: 'https://gw.example', HTTPS_PROXY: 'http://proxy.example:3128' }, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
  assert.equal(env.ANTHROPIC_BASE_URL, 'https://gw.example', 'R7c: a run cannot tell the owner\'s gateway from a host\'s, so it stays');
  assert.equal(env.HTTPS_PROXY, 'http://proxy.example:3128', 'R7c: the owner\'s proxy may be needed, so it stays');
});

test('S07 R7 (decision 40): the two Codex tokens are removed, and the claude.ai tool servers are off', () => {
  for (const k of ['CODEX_GITHUB_PERSONAL_ACCESS_TOKEN', 'CODEX_CONNECTORS_TOKEN']) {
    assert.ok(LOGIN_VARS.includes(k), `${k} is on the login list`);
    assert.equal(Object.hasOwn(cleanEnv({ ...KEPT, [k]: 'x' }, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT }), k), false, k);
  }
  for (const given of [undefined, 'true', '1', 'false']) {
    const base = given === undefined ? { ...KEPT } : { ...KEPT, ENABLE_CLAUDEAI_MCP_SERVERS: given };
    assert.equal(cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT }).ENABLE_CLAUDEAI_MCP_SERVERS, 'false', String(given));
  }
});

// Owner decision 42: names shaped like a secret, in several forms and cases, each dropped by SECRET_NAME.
const SECRET_SHAPED = ['GITHUB_PERSONAL_ACCESS_TOKEN', 'FOO_TOKEN', 'token', 'MyToken', 'GHTOKEN', 'TOKEN_FILE', 'ACCESS_TOKEN_2',
  'npm_config__authToken', 'MAX_THINKING_TOKENS', 'TOKENIZER', 'my_secret', 'CLIENT_SECRET_X', 'AWS_SECRETS_ID', 'DB_PASSWORD',
  'mysql_password', 'PASSWD', 'db_passwd', 'SERVICE_CREDENTIALS', 'git_credential_x', 'X_PAT', 'x_pat', 'GITLAB_PAT',
  'STRIPE_KEY', 'stripe_key', 'SSH_KEY', 'AZURE_CLIENT_SECRET', 'AZURE_FEDERATED_TOKEN_FILE', 'AWS_WEB_IDENTITY_TOKEN_FILE',
  'AWS_CONTAINER_AUTHORIZATION_TOKEN',
  // Owner decision 45: the publish and post logins.
  'NPM_CONFIG__AUTH', 'npm_config__auth', 'HATCH_INDEX_AUTH', 'DOCKER_AUTH_CONFIG', 'AUTH', 'auth_x', 'DD_APIKEY', 'apikey',
  'GPG_PASSPHRASE', 'ssh_passphrase_x', 'SLACK_WEBHOOK_URL', 'webhook', 'GRAFANA_JWT', 'jwt_x', 'SESSION_COOKIE', 'cookie_jar',
  'SMTP_PASS', 'db_pass', 'MYSQL_PWD', 'redis_pwd', 'APP_SESSION', 'x_session',
  // A false hit kept on purpose (Owner decision 45): a Linux desktop's session name; it only changes desktop detection.
  'DESKTOP_SESSION'];
// The logins kept although named like a secret: the host kept names the rule matches, then the docs' login names.
const SECRET_KEPT_HOST = ['CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_OAUTH_REFRESH_TOKEN', 'CLAUDE_CODE_GOOGLE_CREDENTIAL_HOSTS',
  'CLAUDE_CODE_SKIP_GOOGLE_CREDENTIAL_CHECK', 'CLAUDE_CODE_CLIENT_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN',
  // Owner decision 45's `AUTH` and `PASSPHRASE`.
  'CLAUDE_CODE_SKIP_BEDROCK_AUTH', 'CLAUDE_CODE_SKIP_VERTEX_AUTH', 'CLAUDE_CODE_SKIP_FOUNDRY_AUTH', 'CLAUDE_CODE_SKIP_MANTLE_AUTH',
  'CLAUDE_CODE_SKIP_ANTHROPIC_AWS_AUTH', 'CLAUDE_CODE_SKIP_ANTHROPIC_GOOGLE_CLOUD_AUTH', 'CLAUDE_CODE_ENABLE_PROXY_AUTH_HELPER',
  'CLAUDE_CODE_CLIENT_KEY_PASSPHRASE'];
const SECRET_KEPT = [...SECRET_KEPT_HOST, 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_AWS_API_KEY',
  'ANTHROPIC_IDENTITY_TOKEN', 'ANTHROPIC_IDENTITY_TOKEN_FILE',
  'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_BEARER_TOKEN_BEDROCK', 'AWS_SHARED_CREDENTIALS_FILE',
  'GOOGLE_APPLICATION_CREDENTIALS', 'ANTHROPIC_FOUNDRY_API_KEY', 'ANTHROPIC_FOUNDRY_AUTH_TOKEN', 'OPENAI_API_KEY'];
// Names close to the rule's words that are not caught.
const SECRET_NEAR = ['KEYBOARD', 'KEYCHAIN_X', 'MONKEY', 'X_KEYS', 'KEY_FILE', 'SSH_KEY_PATH', 'AWS_ACCESS_KEY_ID', 'PATH', 'X_PATH',
  'LD_LIBRARY_PATH', 'PATTERN_X', 'PATH_X', 'X_PATS', 'PWD', 'OLDPWD', 'TOKE', 'PASSWOR', 'CREDENTIA', 'SECURITYSESSIONID',
  'AWS_PROFILE', 'AWS_REGION', 'GOOGLE_CLOUD_PROJECT', 'ANTHROPIC_FOUNDRY_RESOURCE', 'HOME', 'USER', 'LANG',
  // Close to Owner decision 45's parts.
  'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'AUTHOR', 'OAUTHX', 'X_AUTHORITY', 'API_KEYS_DIR', 'PASSPHRAS', 'WEBHOO', 'JW_T',
  'COOKI', 'BYPASS', 'X_BYPASS', 'X_PASSAGE', 'X_PASS_DIR', 'X_PWD_DIR', 'XDG_SESSION_TYPE', 'TERM_SESSION_ID', 'X_SESSIONS',
  'ANTHROPIC_FEDERATION_RULE_ID', 'ANTHROPIC_ORGANIZATION_ID'];
// What cleanEnv sets itself; none may be caught.
const OWN_SET = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0', 'GIT_CONFIG_KEY_1', 'GIT_CONFIG_VALUE_1',
  'GIT_TERMINAL_PROMPT', 'GH_CONFIG_DIR', 'GLAB_CONFIG_DIR', 'ZDOTDIR', 'SHLVL', 'YAD_AUTOPILOT_RUN', 'ENABLE_CLAUDEAI_MCP_SERVERS'];

test('S07 R7 (decision 42): GITHUB_PERSONAL_ACCESS_TOKEN is on the login list and is gone', () => {
  assert.ok(LOGIN_VARS.includes('GITHUB_PERSONAL_ACCESS_TOKEN'));
  const env = cleanEnv({ ...KEPT, GITHUB_PERSONAL_ACCESS_TOKEN: 'pat-value' }, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
  assert.equal(Object.hasOwn(env, 'GITHUB_PERSONAL_ACCESS_TOKEN'), false);
  assert.equal(Object.values(env).includes('pat-value'), false, 'its value is under no other name');
  for (const [k, v] of Object.entries(KEPT)) assert.equal(env[k], v, `${k} stays`);
});

test('S07 R7 (decision 42): every name shaped like a secret is dropped, in any case', () => {
  for (const k of SECRET_SHAPED) {
    assert.ok(SECRET_NAME.test(k), `${k} matches the rule`);
    const env = cleanEnv({ ...KEPT, [k]: 'secret-value' }, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
    assert.equal(Object.hasOwn(env, k), false, `${k} is dropped`);
    for (const [kk, v] of Object.entries(KEPT)) assert.equal(env[kk], v, `${kk} stays when ${k} is dropped`);
  }
});

test('S07 R7 (decision 42): the logins named like a secret stay; the kept list is exact and takes nothing off another list', () => {
  assert.deepEqual([...SECRET_KEPT_VARS].sort(), [...SECRET_KEPT].sort(), 'the kept list is exactly these logins');
  assert.deepEqual(HOST_KEPT_VARS.filter((k) => SECRET_NAME.test(k)).sort(), [...SECRET_KEPT_HOST].sort(), 'these host kept names match the rule');
  for (const k of SECRET_KEPT) {
    assert.ok(SECRET_NAME.test(k), `${k} matches the rule, so only the kept list keeps it`);
    const env = cleanEnv({ [k]: `value-of-${k}`, FOO_TOKEN: 'x' }, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
    assert.equal(env[k], `value-of-${k}`, `${k} is kept`);
    assert.equal(Object.hasOwn(env, 'FOO_TOKEN'), false);
  }
  // The kept list rescues a name from the rule only: no login, guard or host variable is on it.
  for (const k of SECRET_KEPT_VARS) {
    assert.equal(LOGIN_VARS.includes(k) || GUARD_VARS.includes(k), false, `${k} is on no drop list`);
    if (/^(CLAUDE_|CODEX_)/.test(k)) assert.ok(HOST_KEPT_VARS.includes(k), `${k} is a kept host name`);
  }
});

test('S07 R7 (decision 42): names close to the rule stay; what cleanEnv sets itself is never caught', () => {
  for (const k of SECRET_NEAR) {
    assert.equal(SECRET_NAME.test(k), false, `${k} does not match`);
    const env = cleanEnv({ [k]: `value-of-${k}` }, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
    assert.equal(env[k], `value-of-${k}`, `${k} is kept`);
  }
  for (const k of OWN_SET) assert.equal(SECRET_NAME.test(k), false, `${k} does not match`);
  const base = { ...KEPT, ...Object.fromEntries(SECRET_SHAPED.map((k) => [k, 'secret-value'])) };
  const env = cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
  for (const k of OWN_SET) assert.ok(Object.hasOwn(env, k), `${k} is set`);
  assert.equal(env.YAD_AUTOPILOT_RUN, MARKER);
  assert.equal(env.GH_CONFIG_DIR, '/x/empty');
  assert.equal(Object.values(env).includes('secret-value'), false, 'no secret-shaped value is left');
});

test('S07 R7 (decision 45): TOKENIZERS_PARALLELISM, a build setting, stays for the session and the checks', () => {
  assert.deepEqual([...NOT_SECRET_VARS], ['TOKENIZERS_PARALLELISM']);
  assert.ok(SECRET_NAME.test('TOKENIZERS_PARALLELISM'), 'it matches the rule, so only the named exception keeps it');
  for (const forChecks of [false, true]) {
    const env = cleanEnv({ TOKENIZERS_PARALLELISM: 'false', TOKENIZERS_X: 'x' }, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT, forChecks });
    assert.equal(env.TOKENIZERS_PARALLELISM, 'false', `kept (forChecks ${forChecks})`);
    assert.equal(Object.hasOwn(env, 'TOKENIZERS_X'), false, 'only that one name');
  }
});

// Owner decision 44: what the checks lose that a session keeps.
const CHECKS_ONLY_DROPPED = [...HOST_KEPT, ...SECRET_KEPT, 'AWS_ACCESS_KEY_ID', 'ANTHROPIC_FEDERATION_RULE_ID', 'ANTHROPIC_ORGANIZATION_ID',
  'ANTHROPIC_SERVICE_ACCOUNT_ID', 'ANTHROPIC_WORKSPACE_ID', 'ANTHROPIC_PROFILE', 'ANTHROPIC_CONFIG_DIR'];

test('S07 R7 (decision 44): the checks get no Claude, Codex or cloud login; the session keeps each', () => {
  assert.deepEqual([...CHECKS_LOGIN_VARS].sort(), [...new Set(CHECKS_ONLY_DROPPED)].sort(), 'the checks list is exact');
  for (const k of CHECKS_ONLY_DROPPED) {
    const base = { ...KEPT, [k]: `value-of-${k}` };
    const session = cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
    assert.equal(session[k], `value-of-${k}`, `${k} stays for the session`);
    const checks = cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT, forChecks: true });
    assert.equal(Object.hasOwn(checks, k), false, `${k} is dropped for the checks`);
  }
  // The rest is the same for both: what the session drops, the checks drop too, and what is set is set.
  const base = { ...KEPT, GH_TOKEN: 'x', FOO_TOKEN: 'x', CLAUDE_CODE_PLUGIN_DIRS: 'x', ANTHROPIC_BASE_URL: 'https://gw.example', NODE_ENV: 'test' };
  const session = cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
  const checks = cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT, forChecks: true });
  assert.deepEqual(Object.keys(checks).sort(), Object.keys(session).filter((k) => !CHECKS_LOGIN_VARS.includes(k)).sort());
  for (const k of ['PATH', 'HOME', 'LANG', 'ANTHROPIC_BASE_URL', 'NODE_ENV', 'GH_CONFIG_DIR', 'YAD_AUTOPILOT_RUN']) assert.equal(checks[k], session[k], k);
  assert.equal(cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT, forChecks: false }).ANTHROPIC_API_KEY, KEPT.ANTHROPIC_API_KEY, 'false is the session');
});

test('S07 R7 (decisions 39, 40, 42): a real child started with cleanEnv sees none of the host or secret-shaped variables', () => {
  const names = [...Object.values(PARENT).flat(), ...SECRET_SHAPED];
  const base = { PATH: process.env.PATH, ...Object.fromEntries(names.map((k) => [k, 'parent-value'])), CLAUDE_CODE_OAUTH_TOKEN: 'login-kept', CODEX_HOME: '/x/codex', AWS_SECRET_ACCESS_KEY: 'login-kept' };
  const env = cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
  const seen = spawnSync(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(Object.keys(process.env)))'], { env, encoding: 'utf8' });
  const keys = JSON.parse(seen.stdout);
  assert.deepEqual(names.filter((k) => keys.includes(k)), []);
  assert.ok(keys.includes('CLAUDE_CODE_OAUTH_TOKEN') && keys.includes('CODEX_HOME') && keys.includes('AWS_SECRET_ACCESS_KEY'), 'the logins reach the child');
});

test('S07 R7: GIT_CONFIG_* from base are replaced by the empty helper and the empty askPass; GIT_CONFIG_GLOBAL and NOSYSTEM stay', () => {
  const base = { ...KEPT, GIT_CONFIG_COUNT: '3', GIT_CONFIG_KEY_0: 'credential.helper', GIT_CONFIG_VALUE_0: 'osxkeychain',
    GIT_CONFIG_KEY_1: 'core.sshCommand', GIT_CONFIG_VALUE_1: 'ssh -i key', GIT_CONFIG_KEY_12: 'x.y', GIT_CONFIG_VALUE_12: 'z',
    GIT_CONFIG_PARAMETERS: "'credential.helper=store'", GIT_TERMINAL_PROMPT: '1' };
  const env = cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
  const git = Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith('GIT_')));
  assert.deepEqual(git, { GIT_CONFIG_GLOBAL: '/x/gitconfig', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'credential.helper', GIT_CONFIG_VALUE_0: '', GIT_CONFIG_KEY_1: 'core.askPass', GIT_CONFIG_VALUE_1: '',
    GIT_TERMINAL_PROMPT: '0' });
});

test('S07 R7: GH_CONFIG_DIR and GLAB_CONFIG_DIR are the empty folder and YAD_AUTOPILOT_RUN the marker, over what base had', () => {
  const env = cleanEnv({ ...KEPT, GH_CONFIG_DIR: '/home/me/.config/gh', GLAB_CONFIG_DIR: '/home/me/.config/glab', YAD_AUTOPILOT_RUN: 'G-other/R-1' },
    { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
  assert.equal(env.GH_CONFIG_DIR, '/x/empty');
  assert.equal(env.GLAB_CONFIG_DIR, '/x/empty');
  assert.equal(env.YAD_AUTOPILOT_RUN, MARKER);
});

test('S07 R7 (decisions 46, 47): ZDOTDIR is its own folder for the session and the checks, over what base had', () => {
  for (const forChecks of [false, true]) {
    for (const base of [{ ...KEPT }, { ...KEPT, ZDOTDIR: '/home/me/.zsh' }]) {
      const env = cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: '/x/zdot', forChecks });
      assert.equal(env.ZDOTDIR, '/x/zdot', `forChecks ${forChecks}, base ${Object.hasOwn(base, 'ZDOTDIR') ? 'sets' : 'has no'} ZDOTDIR`);
      // S08 R11: there is no stand-in; a missing zdotDir throws.
      assert.throws(() => cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', forChecks }), /zdotDir must be/);
    }
  }
  for (const zdotDir of [undefined, '/x/empty', '/x/empty/', '/x/./empty', 'rel/zdot', '', 7, null]) {
    assert.throws(() => cleanEnv({}, { marker: MARKER, emptyDir: '/x/empty', zdotDir }), /zdotDir must be/, String(zdotDir));
  }
  // The same folder through a link is caught by its real path.
  const T = tmp('zdot-same');
  try {
    const real = path.join(T, 'real');
    fs.mkdirSync(real);
    fs.symlinkSync(real, path.join(T, 'link'));
    assert.throws(() => cleanEnv({}, { marker: MARKER, emptyDir: real, zdotDir: path.join(T, 'link') }), /zdotDir must be/);
    fs.mkdirSync(path.join(T, 'other'));
    assert.equal(cleanEnv({}, { marker: MARKER, emptyDir: real, zdotDir: path.join(T, 'other') }).ZDOTDIR, path.join(T, 'other'));
  } finally { rm(T); }
  assert.equal(SECRET_NAME.test('ZDOTDIR'), false, 'the secret rule does not catch it');
});

test('S07 R7a (decision 47): makeZdotDir gives a new, empty 0500 folder by its real path; zdotDirOk; rmTree removes it', () => {
  const T = tmp('zdot-make');
  try {
    const a = makeZdotDir({ tmp: T });
    const b = makeZdotDir({ tmp: T });
    assert.notEqual(a, b);
    assert.equal(path.dirname(a), T);
    assert.equal(fs.realpathSync(a), a);
    assert.equal(fs.lstatSync(a).mode & 0o777, 0o500);
    assert.deepEqual(fs.readdirSync(a), []);
    assert.equal(zdotDirOk(a), true);
    assert.equal(zdotDirOk(makeEmptyDir({ tmp: T })), false, 'a folder that can be written is not one');
    assert.equal(zdotDirOk('rel/x'), false);
    assert.equal(zdotDirOk(path.join(T, 'missing')), false);
    rmTree(a, { within: T });
    assert.equal(fs.existsSync(a), false, 'its owner can remove it');
  } finally { rm(T); }
});

// The owner's four zsh start files, each exporting a fake secret name, in a temp HOME (never the real one).
const ZSH_FILES = { '.zshenv': 'FAKE_ZSHENV_TOKEN', '.zprofile': 'FAKE_ZPROFILE_TOKEN', '.zlogin': 'FAKE_ZLOGIN_TOKEN', '.zshrc': 'FAKE_ZSHRC_TOKEN' };
const zshInstalled = spawnSync('zsh', ['-fc', 'true']).status === 0;
test('S07 R7 (decisions 46, 47): zsh -c, -lc and -ic read none of the owner\'s files with cleanEnv; each is read without ZDOTDIR; zsh writes nothing into the folder', { skip: !zshInstalled && 'zsh is not installed here' }, () => {
  const T = tmp('zdotdir');
  const emptyDir = makeEmptyDir();
  const zdotDir = makeZdotDir();
  try {
    for (const [file, name] of Object.entries(ZSH_FILES)) write(path.join(T, file), `export ${name}=from-${file}\n`);
    const env = cleanEnv({ PATH: process.env.PATH, HOME: T }, { marker: MARKER, emptyDir, zdotDir });
    assert.equal(env.ZDOTDIR, zdotDir);
    // Only whether each is set is printed, never a value; in the order of ZSH_FILES.
    const probe = `print -r -- "${Object.values(ZSH_FILES).map((n) => `\${+${n}}`).join(' ')}"`;
    const sees = (flag, e) => {
      const r = spawnSync('zsh', [flag, probe], { env: e, cwd: T, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      return r.stdout.trim().split('\n').pop();
    };
    const { ZDOTDIR, ...without } = env;
    assert.equal(ZDOTDIR, zdotDir);
    for (const [flag, control] of [['-c', '1 0 0 0'], ['-lc', '1 1 1 0'], ['-ic', '1 0 0 1']]) {
      assert.equal(sees(flag, env), '0 0 0 0', `zsh ${flag} with cleanEnv reads no file of the owner's`);
      assert.equal(sees(flag, without), control, `the control: zsh ${flag} without ZDOTDIR reads them`);
    }
    assert.ok(zdotDirOk(zdotDir), 'an interactive zsh wrote nothing (no .zsh_history) into the ZDOTDIR folder');
  } finally { rm(T, emptyDir, zdotDir); }
});

// No standard input, as a gate gets it (run-checks.mjs): with a socket there (Node's 'pipe' on macOS) and no
// SHLVL, bash takes itself to be run by a remote shell and reads ~/.bashrc instead of BASH_ENV (R7c).
const BASH_STDIO = ['ignore', 'pipe', 'pipe'];

test('S07 R7 (decision 48): SHLVL is 1 unless base has a valid level; a bash with a socket stdin then reads no ~/.bashrc', (t) => {
  for (const [given, want] of [[undefined, '1'], ['0', '1'], ['', '1'], ['x', '1'], ['-3', '1'], ['1.5', '1'], ['3', '3'], ['12', '12']]) {
    const base = given === undefined ? { ...KEPT } : { ...KEPT, SHLVL: given };
    for (const forChecks of [false, true]) assert.equal(cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT, forChecks }).SHLVL, want, `SHLVL ${given}`);
  }
  const T = tmp('bashrc');
  try {
    write(path.join(T, '.bashrc'), 'export FAKE_BASHRC_TOKEN=from-bashrc\n');
    const env = cleanEnv({ PATH: process.env.PATH, HOME: T }, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
    // A pipe for standard input: Node makes it a socket on macOS.
    const sees = (e) => spawnSync('bash', ['-c', 'echo "${FAKE_BASHRC_TOKEN+1}"'], { env: e, cwd: T, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).stdout.trim();
    const { SHLVL, ...without } = env;
    assert.equal(SHLVL, '1');
    if (sees(without) !== '1') { t.diagnostic('this bash reads no ~/.bashrc with a socket stdin and no SHLVL: the control does not apply here'); return; }
    assert.equal(sees(env), '', 'with SHLVL=1, bash reads no ~/.bashrc');
  } finally { rm(T); }
});
test('S07 R7 (decision 48): BASH_ENV and ENV are dropped; a real bash -c does not run the file BASH_ENV named', () => {
  const T = tmp('bashenv');
  try {
    const file = path.join(T, 'bash-env.sh');
    write(file, 'export FAKE_BASH_ENV_TOKEN=from-bash-env\n');
    const base = { PATH: process.env.PATH, HOME: T, BASH_ENV: file, ENV: file };
    for (const forChecks of [false, true]) {
      const env = cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT, forChecks });
      assert.equal(Object.hasOwn(env, 'BASH_ENV'), false);
      assert.equal(Object.hasOwn(env, 'ENV'), false);
      const seen = spawnSync('bash', ['-c', 'echo "${FAKE_BASH_ENV_TOKEN+1}"'], { env, cwd: T, encoding: 'utf8', stdio: BASH_STDIO }).stdout.trim();
      assert.equal(seen, '', `bash ran no BASH_ENV file (forChecks ${forChecks})`);
    }
    const control = spawnSync('bash', ['-c', 'echo "${FAKE_BASH_ENV_TOKEN+1}"'], { env: base, cwd: T, encoding: 'utf8', stdio: BASH_STDIO }).stdout.trim();
    assert.equal(control, '1', 'the control: with BASH_ENV kept, bash runs the file');
  } finally { rm(T); }
});

test('S07 R7 (decision 48): SHELL is zsh whatever base had; left out when that shell is not a file that runs; CLAUDE_CODE_SHELL goes', () => {
  const T = tmp('shell');
  try {
    const runs = path.join(T, 'zsh');
    write(runs, '#!/bin/sh\n', 0o755);
    const still = path.join(T, 'still');
    write(still, '#!/bin/sh\n', 0o644);
    assert.equal(ZSH_PATH, '/bin/zsh');
    const base = { ...KEPT, SHELL: '/bin/bash', CLAUDE_CODE_SHELL: '/bin/bash' };
    for (const forChecks of [false, true]) {
      const opts = { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT, forChecks };
      assert.equal(cleanEnv(base, { ...opts, shell: runs }).SHELL, runs, 'the shell given');
      for (const bad of [path.join(T, 'missing'), still, T, 'zsh']) {
        assert.equal(shellOk(bad), false, bad);
        assert.equal(Object.hasOwn(cleanEnv(base, { ...opts, shell: bad }), 'SHELL'), false, `no SHELL for ${bad}, not base's bash`);
      }
      const env = cleanEnv(base, opts);
      assert.equal(env.SHELL, shellOk(ZSH_PATH) ? ZSH_PATH : undefined, 'the default is /bin/zsh');
      assert.equal(Object.hasOwn(env, 'CLAUDE_CODE_SHELL'), false, 'the CLAUDE_ prefix drops it');
    }
    assert.equal(shellOk(runs), true);
  } finally { rm(T); }
});

test('S07 R7: base is not changed, and the answer is a new object', () => {
  const base = { ...KEPT, GH_TOKEN: 'gh-secret', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'a.b', GIT_CONFIG_VALUE_0: 'c', YAD_HOOK_DISABLE: '1' };
  const before = { ...base };
  const env = cleanEnv(base, { marker: MARKER, emptyDir: '/x/empty', zdotDir: ZDOT });
  assert.notEqual(env, base);
  assert.deepEqual(base, before);
  env.PATH = 'changed';
  assert.equal(base.PATH, before.PATH);
});

test('S07 R7: a bad marker throws; a good one passes; an emptyDir that is not absolute throws', () => {
  for (const marker of [undefined, null, '', 'G-x', 'G-x/', '/R-1', 'G-x/R-1/more', 'bad/R-1', 'G-X/R-1', 'G-x/-R', 'G-x/R 1', 'G-x/R-1\n', 42]) {
    assert.throws(() => cleanEnv({}, { marker, emptyDir: '/x/empty', zdotDir: ZDOT }), /run marker/, JSON.stringify(marker));
  }
  assert.equal(cleanEnv({}, { marker: 'G-a/R.1_b-2', emptyDir: '/x/empty', zdotDir: ZDOT }).YAD_AUTOPILOT_RUN, 'G-a/R.1_b-2');
  for (const emptyDir of [undefined, '', 'relative/dir', 7]) {
    assert.throws(() => cleanEnv({}, { marker: MARKER, emptyDir, zdotDir: ZDOT }), /emptyDir/, JSON.stringify(emptyDir));
  }
});

// TC-40 at unit level: a helper in a lower config file that prints a password, and an askpass program.
test('S07 R7 (TC-40): git credential fill fills no password with cleanEnv; without it, it does', () => {
  const T = tmp('cred');
  try {
    const helper = path.join(T, 'helper.sh');
    write(helper, '#!/bin/sh\n[ "$1" = get ] && { echo username=owner; echo password=helper-secret; }\nexit 0\n', 0o755);
    const askpass = path.join(T, 'askpass.sh');
    write(askpass, '#!/bin/sh\necho askpass-secret\n', 0o755);
    const globalFile = path.join(T, 'gitconfig');
    write(globalFile, `[credential]\n\thelper = ${helper}\n`);
    const emptyDir = makeEmptyDir();
    const fill = (env) => spawnSync('git', ['credential', 'fill'], { cwd: T, env, input: 'protocol=https\nhost=example.invalid\n\n', encoding: 'utf8' });
    const getAllKey = (env, key) => spawnSync('git', ['config', '--get-all', key], { cwd: T, env, encoding: 'utf8' });
    const getAll = (env) => spawnSync('git', ['config', '--get-all', 'credential.helper'], { cwd: T, env, encoding: 'utf8' });

    // The helper in the global file.
    const base = { ...GIT_BASE, HOME: T, GIT_CONFIG_GLOBAL: globalFile };
    assert.match(fill(base).stdout, /password=helper-secret/, 'the control: the helper fills a password');
    const clean = cleanEnv(base, { marker: MARKER, emptyDir, zdotDir: ZDOT });
    const r = fill(clean);
    assert.doesNotMatch(r.stdout, /password=/);
    assert.notEqual(r.status, 0, 'git gives up: no helper and no prompt');
    const helpers = getAll(clean).stdout.split('\n');
    assert.equal(helpers.at(-2), '', 'the last helper value is empty');
    assert.ok(helpers.includes(helper), 'the global file\'s helper is still read, then cleared');

    // A helper given through the environment, which cleanEnv replaces.
    const viaEnv = { ...GIT_BASE, HOME: T, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'credential.helper', GIT_CONFIG_VALUE_0: helper };
    assert.match(fill(viaEnv).stdout, /password=helper-secret/, 'the control: the helper from the environment fills one');
    assert.doesNotMatch(fill(cleanEnv(viaEnv, { marker: MARKER, emptyDir, zdotDir: ZDOT })).stdout, /password=/);

    // An entry past the count in base (KEY_2) is gone, so it cannot add a third setting.
    const pastCount = { ...GIT_BASE, HOME: T, GIT_CONFIG_COUNT: '3', GIT_CONFIG_KEY_0: 'a.b', GIT_CONFIG_VALUE_0: 'c',
      GIT_CONFIG_KEY_1: 'd.e', GIT_CONFIG_VALUE_1: 'f', GIT_CONFIG_KEY_2: 'credential.helper', GIT_CONFIG_VALUE_2: helper };
    assert.match(fill(pastCount).stdout, /password=helper-secret/, 'the control: the third entry fills one');
    const cleanPast = cleanEnv(pastCount, { marker: MARKER, emptyDir, zdotDir: ZDOT });
    assert.equal(Object.hasOwn(cleanPast, 'GIT_CONFIG_KEY_2'), false);
    assert.equal(Object.hasOwn(cleanPast, 'GIT_CONFIG_VALUE_2'), false);
    assert.doesNotMatch(fill(cleanPast).stdout, /password=/);

    // A helper in the system file that GIT_CONFIG_SYSTEM names.
    const systemFile = path.join(T, 'system-gitconfig');
    write(systemFile, `[credential]\n\thelper = ${helper}\n`);
    const viaSystem = { PATH: process.env.PATH, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_SYSTEM: systemFile, HOME: T };
    assert.match(fill(viaSystem).stdout, /password=helper-secret/, 'the control: the system file\'s helper fills one');
    assert.doesNotMatch(fill(cleanEnv(viaSystem, { marker: MARKER, emptyDir, zdotDir: ZDOT })).stdout, /password=/);

    // core.askPass in a config file names an askpass program: the empty core.askPass turns it off (Owner decision 35).
    const askFile = path.join(T, 'askpass-gitconfig');
    write(askFile, `[core]\n\taskPass = ${askpass}\n`);
    const viaAskConfig = { ...GIT_BASE, HOME: T, GIT_CONFIG_GLOBAL: askFile };
    assert.match(fill(viaAskConfig).stdout, /password=askpass-secret/, 'the control: core.askPass fills one');
    const cleanAsk = cleanEnv(viaAskConfig, { marker: MARKER, emptyDir, zdotDir: ZDOT });
    assert.doesNotMatch(fill(cleanAsk).stdout, /password=/);
    assert.equal(getAllKey(cleanAsk, 'core.askPass').stdout.split('\n').at(-2), '', 'the last core.askPass value is empty');

    // GIT_ASKPASS: git asks it even with prompts off.
    const withAsk = { ...GIT_BASE, HOME: T, GIT_ASKPASS: askpass };
    assert.match(fill(withAsk).stdout, /password=askpass-secret/, 'the control: the askpass program fills one');
    assert.doesNotMatch(fill(cleanEnv(withAsk, { marker: MARKER, emptyDir, zdotDir: ZDOT })).stdout, /password=/);
    rm(emptyDir);
  } finally { rm(T); }
});

test('S07 R7: nothing inherited reaches a child: a __proto__ key in parsed JSON, an Object.prototype value, a value that is not text', () => {
  const emptyDir = makeEmptyDir();
  const had = Object.hasOwn(Object.prototype, 'GITHUB_TOKEN');
  try {
    const base = JSON.parse(`{"__proto__":{"GH_TOKEN":"proto-secret-gh"},"PATH":${JSON.stringify(process.env.PATH)},"NUM":7}`);
    // One on R7's list, one on no list: an inherited key must not be copied at all.
    Object.defineProperty(Object.prototype, 'GITHUB_TOKEN', { value: 'proto-secret-github', configurable: true, enumerable: true, writable: true });
    Object.defineProperty(Object.prototype, 'YAD_PROTO_LEAK', { value: 'proto-secret-leak', configurable: true, enumerable: true, writable: true });
    const env = cleanEnv(base, { marker: MARKER, emptyDir, zdotDir: ZDOT });
    assert.equal(Object.getPrototypeOf(env), null);
    assert.equal(Object.hasOwn(env, 'NUM'), false, 'a value that is not text is not copied');
    const seen = spawnSync(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(process.env))'], { env, encoding: 'utf8' });
    const child = JSON.parse(seen.stdout);
    // Own keys only: in this process `child.GITHUB_TOKEN` would read the test's own Object.prototype value.
    assert.equal(Object.hasOwn(child, 'GH_TOKEN'), false);
    assert.equal(Object.hasOwn(child, 'GITHUB_TOKEN'), false);
    assert.equal(Object.hasOwn(child, 'YAD_PROTO_LEAK'), false);
    assert.doesNotMatch(seen.stdout, /proto-secret/);
    assert.equal(child.YAD_AUTOPILOT_RUN, MARKER, 'the child got this environment');
  } finally {
    if (!had) delete Object.prototype.GITHUB_TOKEN;
    delete Object.prototype.YAD_PROTO_LEAK;
    rm(emptyDir);
  }
});

test('S07 R7a: makeEmptyDir gives a new, empty 0700 folder by its real path under the temp folder', () => {
  const a = makeEmptyDir();
  const b = makeEmptyDir();
  try {
    assert.notEqual(a, b);
    assert.ok(path.isAbsolute(a));
    assert.equal(fs.realpathSync(a), a);
    assert.ok(a.startsWith(`${fs.realpathSync(os.tmpdir())}${path.sep}`));
    const st = fs.lstatSync(a);
    assert.ok(st.isDirectory());
    if (process.platform !== 'win32') assert.equal(st.mode & 0o777, 0o700);
    assert.deepEqual(fs.readdirSync(a), []);
    assert.equal(emptyDirOk(a), true);
  } finally { rm(a, b); }
});

test('S07 R7a: emptyDirOk is false for a link, a file, a folder with a file in it, a relative path and a missing one', () => {
  const T = tmp('ok');
  try {
    const empty = path.join(T, 'empty');
    fs.mkdirSync(empty);
    assert.equal(emptyDirOk(empty), true, 'the passing case');
    const link = path.join(T, 'link');
    fs.symlinkSync(empty, link);
    assert.equal(emptyDirOk(link), false, 'a link to an empty folder');
    const file = path.join(T, 'file');
    write(file, 'x');
    assert.equal(emptyDirOk(file), false, 'a file');
    const full = path.join(T, 'full');
    write(path.join(full, 'config.yml'), 'x');
    assert.equal(emptyDirOk(full), false, 'a folder with a file in it');
    const hidden = path.join(T, 'hidden');
    write(path.join(hidden, '.x'), '');
    assert.equal(emptyDirOk(hidden), false, 'a folder with a hidden file in it');
    assert.equal(emptyDirOk(path.relative(process.cwd(), empty)), false, 'a relative path');
    assert.equal(emptyDirOk(path.join(T, 'missing')), false, 'a missing folder');
    for (const v of [undefined, null, '', 3]) assert.equal(emptyDirOk(v), false, JSON.stringify(v));
  } finally { rm(T); }
});

// The kept logins a gate must not see (Owner decision 44), each set by parentEnv.
const GATE_LOGINS = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'AWS_SECRET_ACCESS_KEY', 'AWS_ACCESS_KEY_ID', 'CLAUDE_CODE_OAUTH_TOKEN', 'CODEX_API_KEY', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME'];
// A temp code repo with one gate, `checks/build-test-lint.sh`, that prints what it sees.
function codeRepo(T) {
  const repo = path.join(T, 'repo');
  write(path.join(repo, 'checks', 'build-test-lint.sh'), [
    '#!/usr/bin/env bash',
    'echo "GH_TOKEN=${GH_TOKEN-}"',
    'echo "GITHUB_TOKEN=${GITHUB_TOKEN-}"',
    'echo "GH_CONFIG_DIR=${GH_CONFIG_DIR-}"',
    'echo "GLAB_CONFIG_DIR=${GLAB_CONFIG_DIR-}"',
    'echo "YAD_AUTOPILOT_RUN=${YAD_AUTOPILOT_RUN-}"',
    ...GATE_LOGINS.map((k) => `echo "${k}=\${${k}-}"`),
    'echo "TOKENIZERS_PARALLELISM=${TOKENIZERS_PARALLELISM-}"',
    // gh only in the clean run: in the control it would sign in with the test's token.
    'if [ -n "${GH_CONFIG_DIR-}" ] && command -v gh >/dev/null 2>&1; then gh auth status 2>&1; fi',
    'exit 0', '',
  ].join('\n'), 0o755);
  const g = (...a) => spawnSync('git', ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0', '-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, env: GIT_BASE, encoding: 'utf8' });
  g('init', '-q', '-b', 'main');
  g('add', '.');
  g('commit', '-qm', 'init');
  return repo;
}
// What the parent runs with: the suite's own environment, a token in both variables, nothing that reaches a network.
const parentEnv = () => ({ ...process.env, ...GIT_BASE, GH_TOKEN: 'tc41-secret-gh', GITHUB_TOKEN: 'tc41-secret-github',
  ...Object.fromEntries(GATE_LOGINS.map((k) => [k, `tc41-secret-${k}`])), TOKENIZERS_PARALLELISM: 'false',
  YAD_NO_UPDATE_NOTIFIER: '1', YAD_PLATFORM_LOGIN: '0', YAD_PLATFORM_READ: '0', YAD_CAPTURE: '0' });
const ghInstalled = spawnSync('gh', ['--version'], { encoding: 'utf8' }).status === 0;

test('S07 R7b (TC-41; decision 44): a gate run by runChecksClean sees no token and no kept login, the empty folder and the marker; gh says not logged in', { timeout: 60_000 }, async (t) => {
  const T = tmp('tc41');
  const emptyDir = makeEmptyDir();
  try {
    const repo = codeRepo(T);
    const env = parentEnv();
    // The control: the same gate through plain `yad run checks` in the parent's environment shows the token.
    const plain = spawnSync(process.execPath, [path.join(ENGINE_ROOT, 'bin', 'yad.mjs'), 'run', 'checks', '--json', '--no-fetch', '--base', 'HEAD'], { cwd: repo, env: { ...env, GH_CONFIG_DIR: '' }, encoding: 'utf8' });
    assert.match(plain.stderr, /GITHUB_TOKEN=tc41-secret-github/, 'the control: runChecks passes GITHUB_TOKEN on');
    assert.match(plain.stderr, /ANTHROPIC_API_KEY=tc41-secret-ANTHROPIC_API_KEY/, 'the control: and the Claude login');

    const calls = [];
    const spy = (cmd, args, opts) => { calls.push({ cmd, args, env: opts.env, detached: opts.detached }); return spawn(cmd, args, opts); };
    const r = await runChecksClean(repo, { base: 'HEAD', marker: MARKER, emptyDir, env, spawn: spy });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, process.execPath);
    assert.deepEqual(calls[0].args, [path.join(ENGINE_ROOT, 'bin', 'yad.mjs'), 'run', 'checks', '--json', '--no-fetch', '--base', 'HEAD']);
    assert.equal(calls[0].detached, true, 'its own process group');
    assert.equal(calls[0].env.GH_TOKEN, undefined);
    const zdot = calls[0].env.ZDOTDIR;
    assert.ok(zdot && zdot !== emptyDir && path.basename(zdot).startsWith('yad-session-zdot-'), 'the checks get a ZDOTDIR folder of their own (Owner decision 47)');
    assert.equal(env.GH_TOKEN, 'tc41-secret-gh', 'the parent\'s environment is not changed');

    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.ok, true);
    assert.equal(r.timedOut, false);
    assert.ok(r.json, 'the --json answer is parsed');
    assert.equal(fs.existsSync(zdot), false, 'its ZDOTDIR folder is removed once the answer is ready');
    assert.equal(r.json.gates.find((x) => x.name === 'build/test/lint')?.status, 'pass');
    assert.match(r.stderr, /^\s*GH_TOKEN=$/m, 'GH_TOKEN is empty for the gate');
    assert.match(r.stderr, /^\s*GITHUB_TOKEN=$/m, 'GITHUB_TOKEN is empty for the gate');
    for (const k of GATE_LOGINS) assert.match(r.stderr, new RegExp(`^\\s*${k}=$`, 'm'), `${k} is empty for the gate (Owner decision 44)`);
    assert.match(r.stderr, /^\s*TOKENIZERS_PARALLELISM=false$/m, 'a build setting named like a secret reaches the gate');
    assert.doesNotMatch(`${r.stderr}${JSON.stringify(r.json)}`, /tc41-secret/, 'no token anywhere in the output');
    assert.match(r.stderr, new RegExp(`^\\s*GH_CONFIG_DIR=${emptyDir}$`, 'm'));
    assert.match(r.stderr, new RegExp(`^\\s*GLAB_CONFIG_DIR=${emptyDir}$`, 'm'));
    assert.match(r.stderr, new RegExp(`^\\s*YAD_AUTOPILOT_RUN=${MARKER}$`, 'm'), 'the marker reaches the checks (Owner decision 29)');
    if (!ghInstalled) t.diagnostic('gh is not installed here: the "not logged in" part of TC-41 was not checked');
    else assert.match(r.stderr, /not logged in/i, 'gh finds no login, not even the keychain\'s');
  } finally { rm(T, emptyDir); }
});

test('S07 R7b: at timeoutMs a real `yad run checks` ends a gate that ignores SIGTERM, though it has a group of its own', { timeout: 60_000 }, async () => {
  const T = tmp('gate');
  const emptyDir = makeEmptyDir();
  try {
    const repo = path.join(T, 'repo');
    write(path.join(repo, 'checks', 'build-test-lint.sh'), '#!/usr/bin/env bash\ntrap "" TERM\necho "GATE $$"\nwhile :; do sleep 0.2; done\n', 0o755);
    const g = (...a) => spawnSync('git', ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0', '-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, env: GIT_BASE });
    g('init', '-q', '-b', 'main'); g('add', '.'); g('commit', '-qm', 'init');
    const r = await runChecksClean(repo, { base: 'HEAD', marker: MARKER, emptyDir, env: parentEnv(), timeoutMs: 3000 });
    assert.equal(r.timedOut, true);
    assert.equal(r.ok, false);
    const pid = Number(r.stderr.match(/GATE (\d+)/)?.[1]);
    assert.ok(pid > 1, `the gate started: ${r.stderr.slice(-500)}`);
    assert.equal(await gone(pid), true, 'the gate is gone: yad lived long enough to send its group SIGKILL');
  } finally { rm(T, emptyDir); }
});

test('S07 R7b (decision 47): when the start throws, no ZDOTDIR folder is left in tmp', async () => {
  const T = tmp('zdot-throw');
  const emptyDir = makeEmptyDir();
  try {
    let zdot = null;
    const spawnThrows = (cmd, args, opts) => { zdot = opts.env.ZDOTDIR; assert.ok(fs.existsSync(zdot), 'made before the start'); throw new Error('no such program'); };
    const r = await runChecksClean(T, { marker: MARKER, emptyDir, env: { PATH: process.env.PATH }, spawn: spawnThrows, tmp: T });
    assert.equal(r.ok, false);
    assert.match(r.why, /could not start/);
    assert.ok(zdot && path.dirname(zdot) === T);
    assert.deepEqual(fs.readdirSync(T).filter((n) => n.startsWith('yad-session-zdot-')), [], 'its folder is removed');
  } finally { rm(T, emptyDir); }
});

test('S08 R11: runChecksClean passes its own ZDOTDIR folder to cleanEnv, and removes it when cleanEnv refuses', async () => {
  const T = tmp('zdot-refused');
  const emptyDir = makeEmptyDir();
  try {
    const calls = [];
    const fake = () => { calls.push(1); throw new Error('stop here'); };
    const r = await runChecksClean(T, { marker: 'not a marker', emptyDir, env: {}, spawn: fake, tmp: T });
    assert.equal(r.ok, false);
    assert.match(r.why, /run marker/);
    assert.equal(calls.length, 0, 'nothing was started');
    assert.deepEqual(fs.readdirSync(T).filter((n) => n.startsWith('yad-session-zdot-')), [], 'the folder made for zsh is removed');
  } finally { rm(T, emptyDir); }
});

test('S08 R11: when anything throws after the start, runChecksClean answers and leaves no zsh folder', async () => {
  const T = tmp('zdot-broken');
  const emptyDir = makeEmptyDir();
  try {
    // A child with no output streams: reading them throws inside the promise.
    const r = await runChecksClean(T, { marker: MARKER, emptyDir, env: {}, spawn: () => ({}), tmp: T });
    assert.equal(r.ok, false);
    assert.match(r.why, /the checks could not be run/);
    assert.deepEqual(fs.readdirSync(T).filter((n) => n.startsWith('yad-session-zdot-')), [], 'the folder made for zsh is removed');
  } finally { rm(T, emptyDir); }
});

test('S08 R45: MESSAGING_SOCKET is "unchecked" until T17 records what it found', () => {
  assert.equal(MESSAGING_SOCKET, 'unchecked');
});

test('S07 R7b: --base and --product are passed on; nothing starts for a refused input', async () => {
  const T = tmp('args');
  try {
    const emptyDir = makeEmptyDir();
    const calls = [];
    const fake = (cmd, args) => { calls.push(args); throw new Error('stop here'); };
    const r = await runChecksClean(T, { base: 'origin/main', product: '/x/product', marker: MARKER, emptyDir, env: {}, spawn: fake });
    assert.deepEqual(calls[0].slice(1), ['run', 'checks', '--json', '--no-fetch', '--base', 'origin/main', '--product', '/x/product']);
    assert.equal(r.ok, false);
    assert.match(r.why, /could not start: stop here/);
    calls.length = 0;
    await runChecksClean(T, { marker: MARKER, emptyDir, env: {}, spawn: fake });
    assert.deepEqual(calls[0].slice(1), ['run', 'checks', '--json', '--no-fetch'], 'no --base or --product when none is given');

    const full = path.join(T, 'full');
    write(path.join(full, 'config.yml'), 'x');
    calls.length = 0;
    const refusals = [
      [T, { marker: MARKER, emptyDir, platform: 'win32' }, /Windows/],
      ['relative', { marker: MARKER, emptyDir }, /absolute/],
      [T, { marker: MARKER, emptyDir: full }, /empty folder/],
      [T, { marker: MARKER }, /empty folder/],
      [T, { marker: 'G-x', emptyDir }, /run marker/],
      [T, { marker: MARKER, emptyDir, timeoutMs: 0 }, /timeoutMs/],
      [T, { marker: MARKER, emptyDir, timeoutMs: 1.5 }, /timeoutMs/],
      [T, { marker: MARKER, emptyDir, base: '--upload-pack=x' }, /--base/],
      [T, { marker: MARKER, emptyDir, product: '-p' }, /--product/],
    ];
    for (const [dir, opts, why] of refusals) {
      const x = await runChecksClean(dir, { env: {}, spawn: fake, ...opts });
      assert.equal(x.ok, false);
      assert.match(x.why, why, JSON.stringify(opts));
      assert.equal(x.json, null);
    }
    assert.equal(calls.length, 0, 'nothing was started for a refused input');
    rm(emptyDir);
  } finally { rm(T); }
});

// A fake engine whose `bin/yad.mjs` is the program given.
function fakeEngine(T, body) {
  const root = path.join(T, 'engine');
  write(path.join(root, 'bin', 'yad.mjs'), body);
  return root;
}

test('S07 R7b: at timeoutMs the group gets SIGTERM, then SIGKILL; a child in the group is gone too', { timeout: 20_000 }, async () => {
  const T = tmp('timeout');
  const emptyDir = makeEmptyDir();
  try {
    // It ignores SIGTERM, starts a child in its group, says both pids, and never ends.
    const engineRoot = fakeEngine(T, `
      import { spawn } from 'node:child_process';
      process.on('SIGTERM', () => {});
      const c = spawn('sleep', ['60'], { stdio: 'ignore' });
      process.stderr.write('PIDS ' + process.pid + ' ' + c.pid + '\\n');
      setInterval(() => {}, 1000);
    `);
    const started = Date.now();
    const r = await runChecksClean(T, { marker: MARKER, emptyDir, env: { PATH: process.env.PATH }, engineRoot, timeoutMs: 400, killMs: 200 });
    assert.equal(r.timedOut, true);
    assert.equal(r.ok, false);
    assert.equal(r.signal, 'SIGKILL', 'SIGTERM was ignored, so SIGKILL ended it');
    assert.ok(Date.now() - started < 5000);
    const [leader, child] = r.stderr.match(/PIDS (\d+) (\d+)/).slice(1).map(Number);
    assert.equal(await gone(leader), true);
    assert.equal(await gone(child), true, 'the child in the group is gone');
  } finally { rm(T, emptyDir); }
});

test('S07 R7b: at timeoutMs a program that obeys SIGTERM ends on it, before SIGKILL', { timeout: 20_000 }, async () => {
  const T = tmp('term');
  const emptyDir = makeEmptyDir();
  try {
    const engineRoot = fakeEngine(T, 'setInterval(() => {}, 1000);');
    const started = Date.now();
    const r = await runChecksClean(T, { marker: MARKER, emptyDir, env: { PATH: process.env.PATH }, engineRoot, timeoutMs: 300, killMs: 10_000 });
    assert.equal(r.timedOut, true);
    assert.equal(r.signal, 'SIGTERM');
    assert.ok(Date.now() - started < 5000, 'it did not wait for SIGKILL');
  } finally { rm(T, emptyDir); }
});

test('S07 R7b: a process left in the group after yad exits is ended; the answer is read', { timeout: 20_000 }, async () => {
  const T = tmp('left');
  const emptyDir = makeEmptyDir();
  try {
    // It prints an answer, leaves a child holding its output, and exits 0.
    const engineRoot = fakeEngine(T, `
      import { spawn } from 'node:child_process';
      const c = spawn('sleep', ['60'], { stdio: ['ignore', 'inherit', 'inherit'] });
      process.stdout.write(JSON.stringify({ gates: [], argv: process.argv.slice(2), run: process.env.YAD_AUTOPILOT_RUN, left: c.pid }));
      process.exit(0);
    `);
    const r = await runChecksClean(T, { marker: MARKER, emptyDir, env: { PATH: process.env.PATH }, engineRoot, killMs: 200 });
    assert.equal(r.ok, true);
    assert.equal(r.code, 0);
    const { left, ...answer } = r.json;
    assert.deepEqual(answer, { gates: [], argv: ['run', 'checks', '--json', '--no-fetch'], run: MARKER });
    assert.equal(alive(left), false, 'the leftover child is gone when the answer comes');
  } finally { rm(T, emptyDir); }
});

test('S07 R7b: a leftover that ignores SIGTERM and SIGHUP is dead when the answer comes, not later', { timeout: 20_000 }, async () => {
  const T = tmp('stubborn');
  const emptyDir = makeEmptyDir();
  try {
    const engineRoot = fakeEngine(T, `
      import { spawn } from 'node:child_process';
      // It answers only once the leftover's traps are set, so SIGTERM cannot reach it before them.
      const c = spawn('sh', ['-c', 'trap "" TERM HUP; echo ready; exec 1>&-; while :; do sleep 0.2; done'], { stdio: ['ignore', 'pipe', 'ignore'] });
      c.stdout.once('data', () => {
        process.stdout.write(JSON.stringify({ left: c.pid }));
        process.exit(0);
      });
    `);
    const r = await runChecksClean(T, { marker: MARKER, emptyDir, env: { PATH: process.env.PATH }, engineRoot, killMs: 300 });
    assert.equal(alive(r.json.left), false, 'dead at the moment the promise resolves');
    assert.equal(r.ok, true);
    assert.equal(r.leftover, undefined);
  } finally { rm(T, emptyDir); }
});

test('S07 R7b: yad gets no git place variable, so a call from a git hook cannot point it at another repo', { timeout: 20_000 }, async () => {
  const T = tmp('place');
  const emptyDir = makeEmptyDir();
  try {
    const engineRoot = fakeEngine(T, 'process.stdout.write(JSON.stringify({ git: Object.keys(process.env).filter((k) => k.startsWith("GIT_")).sort() }));');
    const place = { GIT_DIR: '/x/other/.git', GIT_COMMON_DIR: '/x/other/.git', GIT_WORK_TREE: '/x/other', GIT_INDEX_FILE: '/x/other/.git/index',
      GIT_OBJECT_DIRECTORY: '/x/o', GIT_ALTERNATE_OBJECT_DIRECTORIES: '/x/a', GIT_PREFIX: 'sub/', GIT_CEILING_DIRECTORIES: '/x',
      GIT_DISCOVERY_ACROSS_FILESYSTEM: '1', GIT_NAMESPACE: 'ns' };
    const r = await runChecksClean(T, { marker: MARKER, emptyDir, env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', ...place }, engineRoot });
    assert.deepEqual(r.json.git, ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_KEY_1', 'GIT_CONFIG_NOSYSTEM', 'GIT_CONFIG_VALUE_0', 'GIT_CONFIG_VALUE_1', 'GIT_TERMINAL_PROMPT']);
  } finally { rm(T, emptyDir); }
});

test('S07 R7b: an answer that is not JSON gives json null; a failing exit is not ok; stderr keeps its last 64 KiB', { timeout: 20_000 }, async () => {
  const T = tmp('answers');
  const emptyDir = makeEmptyDir();
  try {
    const env = { PATH: process.env.PATH };
    const notJson = fakeEngine(path.join(T, 'a'), 'process.stdout.write("not json"); process.stderr.write("x".repeat(70000) + "END");');
    const a = await runChecksClean(T, { marker: MARKER, emptyDir, env, engineRoot: notJson });
    assert.equal(a.code, 0);
    assert.equal(a.json, null);
    assert.equal(a.ok, false, 'exit 0 with no answer is not ok');
    assert.equal(Buffer.byteLength(a.stderr), STDERR_TAIL_BYTES);
    assert.ok(a.stderr.endsWith('END'), 'the tail is kept');

    const failing = fakeEngine(path.join(T, 'b'), 'process.stdout.write(JSON.stringify({ failed: 1 })); process.exitCode = 1;');
    const b = await runChecksClean(T, { marker: MARKER, emptyDir, env, engineRoot: failing });
    assert.equal(b.code, 1);
    assert.deepEqual(b.json, { failed: 1 });
    assert.equal(b.ok, false);

    const array = fakeEngine(path.join(T, 'c'), 'process.stdout.write("[1]");');
    assert.equal((await runChecksClean(T, { marker: MARKER, emptyDir, env, engineRoot: array })).json, null, 'an array is not an answer');
  } finally { rm(T, emptyDir); }
});
