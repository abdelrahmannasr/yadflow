// EP-autopilot-run-S07 T03 — the writer's command line: the guard hook, the session settings, the arguments
// of `claude -p` and the limits a unit's budget gives (R1–R5; architecture AD3, AD18).
//
// The settings are built to pass S10's `hook-configured` and `hook-timeout` checks (cli/auto/integrity.mjs): a
// `PreToolUse` entry with matcher `*`, one command hook with only the keys that check accepts, a command with
// no shell operator whose words are Node and the guard, and `"onFailure": "block"`.
//
// The guard is the engine's own entry, `<engine root>/bin/yad.mjs hook agent-guard --format exit` (Owner
// decision 3). Inside a run it fails closed, and a crash exits 1, which `onFailure: "block"` turns into a
// refusal. The guard files a repo holds (`checks/agent-guard.mjs`) fail open, so they are not used here.
//
// The settings go to Claude Code as one JSON string after `--settings` (Owner decision 4): no file to protect.
// Every function here is pure except `runnerGuard`, which reads the guard file with `lstat`. Nothing here
// starts a program.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { forTerminal, isPlainObject } from '../lib.mjs';
import { HOOK_TIMEOUT_MIN_S, commandWords } from './integrity.mjs';
import { CEILING_PERMILLE } from './stops.mjs';

// The folder that holds the running engine's `bin/yad.mjs`: two folders above this module.
export const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// The turn limit grows with the wall time (Owner decision 13): money and time stay the real limits.
export const TURNS_MIN = 10;
export const TURNS_PER_MIN = 3;

// A path with one of these can never pass `hook-configured`: a quote ends the word, `$` and `` ` `` would be
// expanded, `\` escapes, and the rest are shell operators (integrity.mjs, `commandWords` and SHELL_OPERATOR).
const UNSAFE_PATH = new Set(['"', '$', '`', '\\', '|', '&', ';', '<', '>']);
// Control characters (C0, DEL and C1), the line breaks with them.
const isControl = (ch) => { const n = ch.charCodeAt(0); return n < 32 || (n >= 127 && n <= 159); };
const unsafePath = (p) => [...p].some((ch) => UNSAFE_PATH.has(ch) || isControl(ch));
const shown = (p) => forTerminal(p);

// R1 — the guard command → { ok: true, guardPath, command } or { ok: false, why }.
export function runnerGuard({ node = process.execPath, engineRoot = ENGINE_ROOT } = {}) {
  // Word 1 must be Node by its absolute path, as `hook-configured` reads it.
  if (typeof node !== 'string' || !path.isAbsolute(node) || path.basename(node) !== 'node') return { ok: false, why: `the Node path is not an absolute path named node (${shown(node)})` };
  if (typeof engineRoot !== 'string' || !path.isAbsolute(engineRoot)) return { ok: false, why: `the engine root is not an absolute path (${shown(engineRoot)})` };
  const guardPath = path.join(engineRoot, 'bin', 'yad.mjs');
  for (const [what, p] of [['Node path', node], ['guard path', guardPath]]) {
    if (unsafePath(p)) return { ok: false, why: `the ${what} ${shown(p)} holds a quote, a shell character or a control character, so the hook cannot run it as one word` };
  }
  // A plain file, read with lstat: a link could be pointed elsewhere, and a missing guard makes the hook fail.
  let st;
  try { st = fs.lstatSync(guardPath); } catch { return { ok: false, why: `the guard ${shown(guardPath)} is missing` }; }
  if (!st.isFile()) return { ok: false, why: `the guard ${shown(guardPath)} is not a plain file` };
  return { ok: true, guardPath, command: `"${node}" "${guardPath}" hook agent-guard --format exit` };
}

// The words after the guard in R1's command.
const GUARD_ARGS = Object.freeze(['hook', 'agent-guard', '--format', 'exit']);
// S10's own rule for a hook command (integrity.mjs, SHELL_OPERATOR): an operator could run the guard and then
// throw its answer away (`… || true`).
const SHELL_OPERATOR = /[|&;`<>\n\r]|\$\(/;
// A guard command as R1 builds it: no shell operator or control character, and words that are an absolute
// Node, an absolute guard path, then exactly `hook agent-guard --format exit`.
function guardCommandOk(command) {
  if (typeof command !== 'string' || SHELL_OPERATOR.test(command) || [...command].some(isControl)) return false;
  const w = commandWords(command);
  return Array.isArray(w) && w.length === 2 + GUARD_ARGS.length && path.isAbsolute(w[0]) && path.basename(w[0]) === 'node'
    && path.isAbsolute(w[1]) && GUARD_ARGS.every((a, i) => w[2 + i] === a);
}
const keysAre = (o, keys) => isPlainObject(o) && Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
// True only for the exact shape sessionSettings builds: one PreToolUse entry, matcher `*`, one blocking
// command hook running the guard with at least S10's timeout, and no other key (`disableAllHooks`, …) anywhere.
function settingsShapeOk(s) {
  if (!keysAre(s, ['hooks']) || !keysAre(s.hooks, ['PreToolUse'])) return false;
  const entries = s.hooks.PreToolUse;
  if (!Array.isArray(entries) || entries.length !== 1 || !keysAre(entries[0], ['matcher', 'hooks']) || entries[0].matcher !== '*') return false;
  const hooks = entries[0].hooks;
  if (!Array.isArray(hooks) || hooks.length !== 1) return false;
  const h = hooks[0];
  return keysAre(h, ['type', 'command', 'timeout', 'onFailure']) && h.type === 'command' && guardCommandOk(h.command)
    && Number.isSafeInteger(h.timeout) && h.timeout >= HOOK_TIMEOUT_MIN_S && h.onFailure === 'block';
}

// R3 — the session settings, given R1's answer (or any object with its `command`). Exactly these keys: any
// other key on the hook (`if`, `once`, …) could make it skip a call. The timeout is S10's floor (R2).
export function sessionSettings({ command } = {}) {
  if (!guardCommandOk(command)) throw new TypeError('sessionSettings needs the guard command from runnerGuard: Node, the guard, then hook agent-guard --format exit, with no shell operator');
  return { hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command, timeout: HOOK_TIMEOUT_MIN_S, onFailure: 'block' }] }] } };
}

// T16 (Owner decision 43): the tools the writer is never offered, by whole name, as one `--disallowedTools` value.
// This list is best effort, as of Claude Code 2.1.358: a later version can add a tool it does not name. The wall
// is the guard: inside a run it refuses every tool not on its table (cli/hook.mjs, `runCallVerdict`, its last
// line: the shell, the read tools Read, Grep, Glob, LS and NotebookRead, the edit tools Edit, Write, MultiEdit and
// NotebookEdit, and TodoWrite, Skill, BashOutput and KillShell). This list takes the rest away before the model
// sees them, so it never plans with them. It is every name Claude Code 2.1.358 listed in T10's rerun (2026-12-29),
// the other tool names found in the 2.1.358 program, and every tool in Claude Code's tools reference
// (code.claude.com/docs/en/tools-reference, read 2026-12-29) that is not on the guard's table, less
// `EndConversation` (the docs: a rule can't remove it while any other tool remains) and `TaskOutput` (removed in
// v2.1.277). `Task` is the name T10 saw and `Agent` the one the docs give; both are listed.
// The test (cli/test-auto-session/args.mjs) asks the real guard that each name here is refused in a run and that
// each tool on its table is not here.
//
// Two effects to know:
//   - `ToolSearch` is removed (and the guard refuses it anyway). Claude Code may defer a tool (offer only its
//     name until ToolSearch loads it), so a deferred allowed tool, `NotebookEdit` say, may be out of reach. T10
//     checks that the session's `init.tools` holds Bash, Read, Edit, Write, Glob, Grep and Skill.
//   - In 2.1.x the to-do tools are TaskCreate, TaskGet, TaskList and TaskUpdate (removed here). `TodoWrite`,
//     `BashOutput` and `KillShell` on the guard's table are older names. So a writer has no to-do tool, and cannot
//     read or stop a Bash command it put in the background; the end of the session kills the whole process group,
//     which covers such a command.
//
// Why whole names work where session-allow.mjs's scoped rules do not: its `Bash(git log *)`-style deny rules
// match a command's text as written, so another spelling of the same command passes. A bare tool name is not a
// pattern. Claude Code's CLI reference (code.claude.com/docs/en/cli-reference, `--disallowedTools`, read
// 2026-12-29): "A bare tool name removes the matching tools from Claude's context: `"Edit"` removes Edit … A scoped
// rule such as `Bash(rm *)` leaves the tool available and denies only calls that match as written." Its permissions
// page (code.claude.com/docs/en/permissions): "A bare tool name like `Bash` removes the tool from Claude's context
// entirely, so Claude never sees it", and "Rules are evaluated in order: deny, then ask, then allow … An allow rule
// can't carve an exception out of a deny rule." So the list works with `--allowedTools` and `dontAsk` (which only
// refuses what would ask): a tool here is gone even if an allow rule named it, which is why writerArgs refuses an
// allow-list entry whose tool is on this list (it would be removed without a word).
export const DISALLOWED_TOOLS = Object.freeze([
  'Agent', 'Task', 'advisor', 'Artifact', 'ArtifactCheck', 'ArtifactComments', 'ArtifactData', 'AskUserQuestion',
  'CodeHost', 'CronCreate', 'CronDelete', 'CronList', 'EnterPlanMode', 'ExitPlanMode', 'EnterWorktree',
  'ExitWorktree', 'ListAgents', 'ListConnectors', 'ListMcpResourcesTool', 'ListPlugins', 'ListSkills', 'LSP',
  'McpEvents', 'McpTaskCheck', 'Monitor', 'PowerShell', 'PushNotification', 'ReadMcpResourceTool',
  'ReadNotifications', 'RemoteTrigger', 'REPL', 'ReportFindings', 'SavePlugin', 'ScheduleWakeup',
  'SearchMcpRegistry', 'SearchPlugins', 'SearchSkills', 'SendFeedback', 'SendMessage', 'SendUserFile',
  'SendUserMessage', 'ShareOnboardingGuide', 'SubagentHandback', 'SuggestConnectors', 'SuggestPluginInstall',
  'SuggestSkills', 'TaskCreate', 'TaskGet', 'TaskList', 'TaskStop', 'TaskUpdate', 'TeamCreate', 'TeamDelete',
  'ToolSearch', 'WaitForMcpServers', 'WebFetch', 'WebSearch', 'Workflow',
]);
const DISALLOWED_SET = new Set(DISALLOWED_TOOLS);
// The tool an allow-list entry names: the text before its `(` (or the whole entry), without the spaces around
// it, so `WebFetch (x)` is read as WebFetch.
const toolOf = (entry) => entry.split('(')[0].trim();

// A value given to a flag: text that is not blank, is not read as a flag, and holds no control character.
const flagValueOk = (v) => typeof v === 'string' && v.trim() !== '' && !v.startsWith('-') && ![...v].some(isControl);
// Every `(` is closed by a `)` after it, so one rule cannot swallow the next.
const bracketsOk = (v) => {
  let depth = 0;
  for (const ch of v) { if (ch === '(') depth++; else if (ch === ')' && --depth < 0) return false; }
  return depth === 0;
};
// A money limit of zero dollars would end the session before its first call.
const ZERO_USD = /^0+\.0{6}$/;

// R4 — the arguments of `claude`, in AD3's order. No prompt word: the prompt goes on standard input. `--model`
// and `--effort` only when given (Owner decision 24). Bad input throws: it is the caller's mistake, and no
// session may start from it.
export function writerArgs({ settings, allowList, limits, model, effort } = {}) {
  // No session starts without the guard: only the settings sessionSettings builds are taken.
  if (!settingsShapeOk(settings)) throw new TypeError('writerArgs needs the session settings sessionSettings builds, and nothing else in them');
  // One `--allowedTools` value joined by commas, so an entry must not hold a comma.
  if (!Array.isArray(allowList) || !allowList.length || !allowList.every((e) => flagValueOk(e) && !e.includes(',') && bracketsOk(e))) throw new TypeError('writerArgs needs an allow-list of tool rules, none blank, holding a comma or with unbalanced brackets');
  // A deny rule wins over an allow rule: an allowed tool on DISALLOWED_TOOLS would be taken away without a word.
  const denied = allowList.find((e) => DISALLOWED_SET.has(toolOf(e)));
  if (denied !== undefined) throw new TypeError(`writerArgs: the allow-list entry ${shown(denied)} names a tool the session is never offered (DISALLOWED_TOOLS)`);
  // Only sessionLimits' yes: a refused budget starts no session.
  if (!isPlainObject(limits) || limits.ok !== true) throw new TypeError('writerArgs needs the limits sessionLimits gave with ok: true');
  if (!Number.isSafeInteger(limits.turns) || limits.turns < 1) throw new TypeError('writerArgs needs a whole turn limit of at least 1');
  if (typeof limits.usd !== 'string' || !/^\d+\.\d{6}$/.test(limits.usd) || ZERO_USD.test(limits.usd)) throw new TypeError('writerArgs needs a money limit above zero, in dollars with six decimals');
  for (const [name, v] of [['model', model], ['effort', effort]]) {
    if (v !== undefined && v !== null && !flagValueOk(v)) throw new TypeError(`writerArgs: the ${name} is not a plain word`);
  }
  const args = [
    '-p', '--output-format', 'stream-json', '--verbose', '--setting-sources', 'project', '--strict-mcp-config',
    '--permission-mode', 'dontAsk', '--allowedTools', allowList.join(','),
    // One value joined by commas, as `--allowedTools`: no name holds a comma (the test checks).
    '--disallowedTools', DISALLOWED_TOOLS.join(','), '--max-turns', String(limits.turns),
    '--max-budget-usd', limits.usd,
  ];
  if (model !== undefined && model !== null) args.push('--model', model);
  if (effort !== undefined && effort !== null) args.push('--effort', effort);
  args.push('--settings', JSON.stringify(settings));
  return args;
}

const wholeAtLeast = (v, min) => Number.isSafeInteger(v) && v >= min;
// ⌈a × b ÷ 1000⌉ in whole numbers, exact for any safe a and b; null when the answer is not a safe number.
const ceilPermille = (a, b) => {
  const n = (BigInt(a) * BigInt(b) + 999n) / 1000n;
  return n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : null;
};

// R5 — the session's limits from a unit's budget → { ok: true, costMicroUsd, usd, wallMs, turns } or
// { ok: false, why }. A budget that is "not available", 0 or not whole starts no session (Owner decision 14).
export function sessionLimits(budget, { multiplePermille = CEILING_PERMILLE } = {}) {
  if (!isPlainObject(budget)) return { ok: false, why: 'the unit has no budget' };
  if (!wholeAtLeast(budget.costMicroUsd, 1)) return { ok: false, why: `the unit's cost budget is not a whole number of at least 1 µ$ (${shown(String(budget.costMicroUsd))})` };
  if (!wholeAtLeast(budget.timeMin, 1)) return { ok: false, why: `the unit's time budget is not a whole number of at least 1 minute (${shown(String(budget.timeMin))})` };
  if (!wholeAtLeast(multiplePermille, 1000)) return { ok: false, why: `the multiple is not a whole number of at least 1000‰ (${shown(String(multiplePermille))})` };
  const costMicroUsd = ceilPermille(budget.costMicroUsd, multiplePermille);
  const wallMin = ceilPermille(budget.timeMin, multiplePermille);
  if (costMicroUsd === null || wallMin === null || !Number.isSafeInteger(wallMin * 60_000)) return { ok: false, why: 'the limits are too large to count' };
  // Dollars with six decimals, built from whole numbers so no rounding can creep in.
  const usd = `${Math.floor(costMicroUsd / 1_000_000)}.${String(costMicroUsd % 1_000_000).padStart(6, '0')}`;
  return { ok: true, costMicroUsd, usd, wallMs: wallMin * 60_000, turns: Math.max(TURNS_MIN, wallMin * TURNS_PER_MIN) };
}
