// EP-autopilot-run-S07 T08: the reviewer's command line (R12–R15; AD6; TC-45; Owner decisions 11, 12, 26).
// A reviewer is Codex started as `codex exec`. It reads what it is handed on standard input and answers with a
// verdict that fits VERDICT_SCHEMA. It runs in a scratch folder outside every repo, with a read-only sandbox,
// no saved session, and none of the owner's own config or command rules. This module only builds the parts:
// the schema, the arguments, the scratch folder, the stream reader and the version check. T09 starts it.
// - `--skip-git-repo-check` is needed because the scratch folder is not a git repo, and `codex exec` refuses
//   such a folder without it. `--ignore-rules` keeps the owner's own command rules out, for the same reason as
//   `--ignore-user-config` (Owner decision 12).
// - Codex gives no cost in dollars. The stream gives tokens only; S10 prices them.
// - Open for T10 to prove on the real tool: that the final answer is the last `agent_message` item of the
//   `--json` stream (`{"type":"item.completed","item":{"type":"agent_message","text":…}}`).
// - Only a Codex version in the `codex` list of tested-versions.json starts a reviewer (Owner decision 11).
//   S10 checks only Claude Code (S06 Owner decision 13), so this is the one check on Codex.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { forTerminal, isPlainObject, readPlainFile, rmTree, run, writeFileAtomic } from '../lib.mjs';
import { TESTED_VERSIONS_PATH } from './integrity.mjs';
import { VERDICTS } from './record.mjs';

// The seven words of the review marker's `category` (contract: Data model, "The review marker").
export const REVIEW_CATEGORIES = Object.freeze(['acceptance-unmet', 'test-missing', 'test-weakened', 'scope-overrun', 'contract-touch', 'security', 'other']);

const deepFreeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') deepFreeze(v);
  return Object.freeze(o);
};

// The contract's verdict (Data model, "The verdict") as a JSON Schema. Every object names every property as
// required and allows no other, as Codex's strict output schema needs (Owner decision 26). S10 checks each
// answer against it.
export const VERDICT_SCHEMA = deepFreeze({
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'sha', 'findings'],
  properties: {
    verdict: { type: 'string', enum: [...VERDICTS] },
    sha: { type: 'string' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['file', 'line', 'category', 'note'],
        properties: {
          file: { type: 'string' },
          line: { type: 'integer' },
          category: { type: 'string', enum: [...REVIEW_CATEGORIES] },
          note: { type: 'string' },
        },
      },
    },
  },
});

// The arguments after `codex`, exactly R13's. There is no prompt word: the inputs go on standard input.
export function reviewerArgs({ schemaPath }) {
  if (typeof schemaPath !== 'string' || !path.isAbsolute(schemaPath)) throw new Error('reviewerArgs needs the absolute path of the schema file');
  return ['exec', '--sandbox', 'read-only', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check',
    '--json', '--output-schema', schemaPath];
}

// A new `0700` folder under the system temp folder, by its real path (on macOS the temp folder is under a
// link), holding `schema.json`. The reviewer runs with it as its working folder. `tmp` is for tests only.
export function reviewScratch({ tmp = os.tmpdir() } = {}) {
  const root = fs.realpathSync(tmp);
  const dir = fs.mkdtempSync(path.join(root, 'yad-review-'));
  try {
    fs.chmodSync(dir, 0o700);
    const schemaPath = path.join(dir, 'schema.json');
    writeFileAtomic(schemaPath, `${JSON.stringify(VERDICT_SCHEMA, null, 2)}\n`, { within: dir, mode: 0o600 });
    return { dir, schemaPath };
  } catch (e) {
    try { rmTree(dir, { within: root }); } catch { /* keep the first error */ }
    throw e;
  }
}

const realOrNull = (p) => {
  if (typeof p !== 'string' || !p) return null;
  try { return fs.realpathSync(p); } catch { return null; }
};
// True when `child` is `parent` or inside it, by path parts (so `/x/repo2` is not inside `/x/repo`, and a
// folder named `..x` inside it is).
const within = (child, parent) => {
  const rel = path.relative(parent, child);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};

// A folder's identity on disk (device and inode), or null. Two paths to one folder (another letter case on a
// disk that ignores case, a macOS firmlink such as /System/Volumes/Data/…, a link) give the same identity.
const idOf = (p) => {
  try { const st = fs.statSync(p); return st.isDirectory() ? `${st.dev}:${st.ino}` : null; } catch { return null; }
};

// True only when `dir` is outside every folder of `repoDirs` (every registered repo and the Product), and
// neither it nor any folder above it holds `.git` (a folder, or a worktree's file). Each folder from the real
// path of `dir` up to `/` is compared with each repo by its identity on disk, not by its path text; the real
// paths are compared by path parts too. An empty repo list, and anything that cannot be resolved, is false.
export function scratchOk(dir, repoDirs) {
  if (!Array.isArray(repoDirs) || !repoDirs.length) return false;
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return false;
  const real = realOrNull(dir);
  if (!real) return false;
  try { if (!fs.lstatSync(real).isDirectory()) return false; } catch { return false; }
  const ids = new Set();
  for (const repo of repoDirs) {
    // A repo that is not on disk has no identity and cannot hold the folder; its own path is compared then.
    const r = realOrNull(repo) ?? (typeof repo === 'string' && path.isAbsolute(repo) ? path.resolve(repo) : null);
    if (!r || within(real, r)) return false;
    const id = idOf(r);
    if (id) ids.add(id);
  }
  for (let d = real; ; d = path.dirname(d)) {
    const id = idOf(d);
    if (!id || ids.has(id)) return false;
    try { fs.lstatSync(path.join(d, '.git')); return false; } catch (e) { if (e.code !== 'ENOENT') return false; }
    if (path.dirname(d) === d) return true;
  }
}

const count = (n) => Number.isSafeInteger(n) && n >= 0;
// The one place that says which item is the reviewer's answer (T10 proves the shape).
const agentText = (item) => (isPlainObject(item) && item.type === 'agent_message' && typeof item.text === 'string' ? item.text : null);

// The `codex exec --json` stream, one line at a time, so a long session is not kept in memory.
// `end()` answers { read, kind, tokens, finalText }. It fails closed: no verdict unless the stream is whole.
// - every non-empty line must be one JSON object, else `read: false` (a broken last line too);
// - `tokens` is input_tokens + output_tokens summed over the `turn.completed` events; a count that is not a
//   whole number ≥ 0 (a safe integer), or no `turn.completed` at all, makes `read: false`;
// - `kind` is `error` when `read` is false, when there is a `turn.failed` or `error` event, when the number of
//   `turn.started` is not the number of `turn.completed`, or when the last event is not `turn.completed`
//   (a stream cut off mid-turn); else `ok`;
// - `finalText` is the text of the last agent message that a later `turn.completed` closed, and null whenever
//   `kind` is `error`.
// It never throws.
export function codexStreamParser() {
  let read = true;
  let tokens = 0;
  let started = 0;
  let completed = 0;
  let failed = false;
  let last = null;
  let open = null;
  let finalText = null;
  const push = (line) => {
    if (typeof line !== 'string') { read = false; return; }
    if (!line.trim()) return;
    let e;
    try { e = JSON.parse(line); } catch { read = false; return; }
    if (!isPlainObject(e)) { read = false; return; }
    last = e.type;
    if (e.type === 'turn.failed' || e.type === 'error') failed = true;
    else if (e.type === 'turn.started') started += 1;
    else if (e.type === 'turn.completed') {
      completed += 1;
      if (open !== null) { finalText = open; open = null; }
      const u = e.usage;
      if (!isPlainObject(u) || !count(u.input_tokens) || !count(u.output_tokens)) { read = false; return; }
      tokens += u.input_tokens + u.output_tokens;
    } else if (e.type === 'item.completed') {
      const t = agentText(e.item);
      if (t !== null) open = t;
    }
  };
  const end = () => {
    const ok = read && completed > 0 && !failed && started === completed && last === 'turn.completed';
    return { read: read && completed > 0, kind: ok ? 'ok' : 'error', tokens, finalText: ok ? finalText : null };
  };
  return { push, end };
}

// The whole stream at once (R14).
export function parseCodexStream(text) {
  const p = codexStreamParser();
  if (typeof text !== 'string') { p.push(null); return p.end(); }
  for (const line of text.split('\n')) p.push(line);
  return p.end();
}

// `x.y.z` from `codex --version` (`codex-cli 0.179.0`), or null.
export function parseCodexVersion(text) {
  if (typeof text !== 'string') return null;
  const m = /^codex-cli (\d+\.\d+\.\d+)$/.exec(text.trim().split('\n')[0].trim());
  return m ? m[1] : null;
}

// The `codex` list of tested-versions.json: { versions } or { why }. Read here, not by readTestedVersions,
// which reads only the `claude-code` list (and integrity.mjs does not change in this story).
export function readTestedCodex(p = TESTED_VERSIONS_PATH) {
  const shown = forTerminal(String(p));
  let text;
  try { text = readPlainFile(p); } catch { return { why: `${shown} is not a plain file` }; }
  if (text === null) return { why: `${shown} is missing` };
  let o;
  try { o = JSON.parse(text); } catch { return { why: `${shown} is not JSON` }; }
  const list = isPlainObject(o) ? o.codex : null;
  if (!Array.isArray(list) || !list.every((v) => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v))) return { why: `${shown} has no "codex" list of x.y.z versions` };
  return { versions: list };
}

// Runs `codex --version` and answers { ok, version, why? }: `ok` only when the version is in the `codex` list
// of tested-versions.json. `version` is for the `session` record's `assistantVersion` (null when none was read).
// A reviewer is not started unless `ok` (R15). `bin` and `env` are the program and environment the reviewer
// will be started with, so the version read is the one that runs. `runner` is lib.mjs's `run` shape.
export function codexVersionOk({ bin = 'codex', env, runner = run, testedVersionsPath = TESTED_VERSIONS_PATH } = {}) {
  let r;
  try { r = runner(bin, ['--version'], env === undefined ? {} : { env }); } catch { r = null; }
  if (!r?.ok || typeof r.stdout !== 'string' || !r.stdout.trim()) return { ok: false, version: null, why: '`codex --version` gave no answer' };
  const version = parseCodexVersion(r.stdout);
  if (!version) return { ok: false, version: null, why: '`codex --version` gave no codex-cli x.y.z version' };
  const list = readTestedCodex(testedVersionsPath);
  if (!list.versions) return { ok: false, version, why: `the tested versions could not be read: ${list.why}` };
  return list.versions.includes(version) ? { ok: true, version } : { ok: false, version, why: `Codex ${version} is not a tested version` };
}
