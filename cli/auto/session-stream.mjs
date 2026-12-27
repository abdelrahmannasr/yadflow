// EP-autopilot-run-S07 T06 — the writer's stream (R8, R8a; Owner decisions 18–21; TC-44).
// A writer is `claude -p --output-format stream-json --verbose`: it prints one JSON event per line. This module
// reads those lines and answers what the `step` record needs (record.mjs: `usage` is exactly
// {costMicroUsd, tokens, read}, whole numbers and a boolean; `denied` a whole number; `result` one of
// STEP_RESULTS). It keeps no text from the stream except the `init` values, each cleaned by `forTerminal`.
//
// The stream comes from another program, so every line is untrusted. A line that is not one JSON object, a line
// longer than MAX_LINE_CHARS, a `result` with a field of the wrong type, or no `result` at all makes `read` false.
// A `result` whose running total falls below an earlier one does too. Nothing here throws. `read: false` says the
// numbers cannot be trusted; `kind` is still the last `result`'s, and the caller writes the unit's full budget for
// the cost. An unread stream never gives the step result `ok` (Owner decision 34). Fields are read only when they are the
// object's own (a `__proto__` key in the text is an own key after JSON.parse, never a prototype); ids are kept in
// a Set, never as the keys of an object.
//
// The event shapes (code.claude.com/docs/en/agent-sdk/typescript, read 2026-12-27):
//   {type:"system", subtype:"init", session_id, model, claude_code_version, permissionMode, tools: string[],
//    mcp_servers: [{name, status}], plugins: [{name, path}], effort?}
//   {type:"result", subtype: "success" | "error_max_turns" | "error_during_execution" | "error_max_budget_usd" |
//    "error_max_structured_output_retries", is_error, num_turns, total_cost_usd,
//    usage: {input_tokens, output_tokens, cache_creation_input_tokens, cache_read_input_tokens, …},
//    permission_denials: [{tool_name, tool_use_id, tool_input}]}
//   {type:"rate_limit_event", rate_limit_info: {status: "allowed" | "allowed_warning" | "rejected", …}}
//   {type:"system", subtype:"permission_denied", tool_name, tool_use_id, …}
// A `result` can be followed by another turn and another `result`; `total_cost_usd` is a running total, so the
// last `result` gives the numbers (Owner decision 21). A rate limit that ends the run gives `subtype: "success"`
// with `is_error: true`, which is not `ok`.
import { forTerminal, isPlainObject } from '../lib.mjs';

// A longer line is not parsed: it makes `read` false. Generous, since a `result` repeats the input of each
// refused tool call (a whole file for a refused Write).
export const MAX_LINE_CHARS = 16 * 1024 * 1024;
// The `init` text kept: each value at most this many characters, each list at most this many entries.
export const INIT_TEXT_MAX = 256;
export const INIT_LIST_MAX = 512;
// Owner decision 19: all four are billed, so all four are counted.
// The documented rate limit states; any other is unreadable.
export const RATE_STATUSES = Object.freeze(['allowed', 'allowed_warning', 'rejected']);
export const TOKEN_FIELDS = Object.freeze(['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens']);

// A field only when it is the object's own.
const own = (o, k) => (isPlainObject(o) && Object.hasOwn(o, k) ? o[k] : undefined);
// A whole number ≥ 0 that the run log accepts (never -0), or null.
const whole = (v) => (Number.isSafeInteger(v) && v >= 0 ? v + 0 : null);
// Dollars to whole micro-dollars, rounded up. A product that is a whole number but for the float error of the
// multiply (0.000123 × 1e6 = 123.00000000000001) is that whole number, not one more: the tolerance is a few units
// of the last place of the product, so any real fraction (0.000123000001 × 1e6) still rounds up. `micro` is null
// when unreadable; `best` is the number kept for the best figure: the value, or MAX_SAFE_INTEGER when it is too
// big to write (as for tokens).
const microOf = (usd) => {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) return { micro: null, best: 0 };
  const m = usd * 1_000_000;
  const r = Math.round(m);
  const v = (Math.abs(m - r) <= Math.abs(m) * 4 * Number.EPSILON ? r : Math.ceil(m)) + 0;
  return Number.isSafeInteger(v) ? { micro: v, best: v } : { micro: null, best: Number.MAX_SAFE_INTEGER };
};
// The four token counts added up, or null when any is not a whole number ≥ 0 (or the sum is too big). `partial`
// is the sum of the readable ones, for the best number when the stream is not read: MAX_SAFE_INTEGER when a
// count or the sum is too big to write.
const tokensOf = (usage) => {
  let sum = 0, ok = isPlainObject(usage), over = false;
  for (const k of TOKEN_FIELDS) {
    const raw = own(usage, k);
    const n = whole(raw);
    if (n !== null) sum += n;
    else { ok = false; if (Number.isInteger(raw) && raw > 0) over = true; }
  }
  if (over || !Number.isSafeInteger(sum)) return { total: null, partial: Number.MAX_SAFE_INTEGER };
  return { total: ok ? sum : null, partial: sum };
};
const text = (v) => (typeof v === 'string' ? [...forTerminal(v)].slice(0, INIT_TEXT_MAX).join('') : null);
const list = (v, item) => (Array.isArray(v) ? v.slice(0, INIT_LIST_MAX).map(item).filter((x) => x !== null) : null);
// The init values S08 may show or put in the actor block. The lists keep names only (and each server's status).
const initOf = (ev) => ({
  sessionId: text(own(ev, 'session_id')),
  model: text(own(ev, 'model')),
  version: text(own(ev, 'claude_code_version')),
  permissionMode: text(own(ev, 'permissionMode')),
  effort: text(own(ev, 'effort')),
  tools: list(own(ev, 'tools'), text),
  mcpServers: list(own(ev, 'mcp_servers'), (s) => (isPlainObject(s) ? { name: text(own(s, 'name')), status: text(own(s, 'status')) } : null)),
  plugins: list(own(ev, 'plugins'), (p) => text(own(p, 'name'))),
});
const copyInit = (i) => i && {
  ...i,
  tools: i.tools && [...i.tools],
  mcpServers: i.mcpServers && i.mcpServers.map((s) => ({ ...s })),
  plugins: i.plugins && [...i.plugins],
};
const kindOf = (subtype, isError) => {
  if (subtype === 'error_max_turns') return 'max-turns';
  if (subtype === 'error_max_budget_usd') return 'max-budget';
  if (subtype === 'success' && isError === false) return 'ok';
  return 'error';
};
// Distinct ids, plus one for each entry with no readable id (counted, never merged): or null when not a list.
const deniedOf = (denials) => {
  if (!Array.isArray(denials)) return { count: null, ok: false };
  const ids = new Set();
  let bad = 0;
  for (const d of denials) {
    const id = own(d, 'tool_use_id');
    if (typeof id === 'string') ids.add(id); else bad += 1;
  }
  return { count: ids.size + bad, ok: bad === 0 };
};

// The line-by-line form: `push(line)` for each line as it comes, `end()` for the answer (safe to call again).
export function claudeStreamParser() {
  let read = true;
  let init = null;
  let rateLimited = false;
  // The last `result`, whole, or null when there was none.
  let last = null;
  // The best numbers over every `result` (each a running total), for when the stream is not read.
  let bestCost = 0, bestTokens = 0, bestDenied = 0;
  // The `system/permission_denied` events, for a stream with no readable `result` list.
  const eventIds = new Set();
  let eventBad = 0;

  const onResult = (ev) => {
    const subtype = own(ev, 'subtype');
    const isError = own(ev, 'is_error');
    if (typeof subtype !== 'string' || typeof isError !== 'boolean') read = false;
    const cost = microOf(own(ev, 'total_cost_usd'));
    const tokens = tokensOf(own(ev, 'usage'));
    const denied = deniedOf(own(ev, 'permission_denials'));
    if (cost.micro === null || tokens.total === null || !denied.ok) read = false;
    // A running total never falls: one that does is not the same session's count.
    if ((cost.micro !== null && cost.micro < bestCost) || (tokens.total !== null && tokens.total < bestTokens)) read = false;
    bestCost = Math.max(bestCost, cost.best);
    bestTokens = Math.max(bestTokens, tokens.partial);
    if (denied.count !== null) bestDenied = Math.max(bestDenied, denied.count);
    last = { kind: kindOf(subtype, isError), cost: cost.micro, tokens: tokens.total, denied: denied.count, numTurns: whole(own(ev, 'num_turns')) };
  };
  const onEvent = (ev) => {
    const type = own(ev, 'type');
    const subtype = own(ev, 'subtype');
    if (type === 'result') return onResult(ev);
    if (type === 'rate_limit_event') {
      const status = own(own(ev, 'rate_limit_info'), 'status');
      if (!RATE_STATUSES.includes(status)) read = false;
      if (status === 'rejected') rateLimited = true;
      return;
    }
    if (type === 'system' && subtype === 'init' && init === null) init = initOf(ev);
    if (type === 'system' && subtype === 'permission_denied') {
      const id = own(ev, 'tool_use_id');
      if (typeof id === 'string') eventIds.add(id); else { eventBad += 1; read = false; }
    }
  };
  const push = (line) => {
    try {
      if (typeof line !== 'string' || line.length > MAX_LINE_CHARS) { read = false; return; }
      if (line.trim() === '') return;
      let ev;
      try { ev = JSON.parse(line); } catch { read = false; return; }
      if (!isPlainObject(ev)) { read = false; return; }
      onEvent(ev);
    } catch {
      read = false;
    }
  };
  const end = () => {
    const ok = read && last !== null;
    return {
      read: ok,
      kind: last ? last.kind : 'error',
      costMicroUsd: ok ? last.cost : bestCost,
      tokens: ok ? last.tokens : bestTokens,
      // Owner decision 20: the last result's list. With none readable, the largest of the earlier results' counts
      // and the permission_denied events.
      denied: last && last.denied !== null ? last.denied : Math.max(bestDenied, eventIds.size + eventBad),
      rateLimited,
      init: copyInit(init),
      numTurns: last ? last.numTurns : null,
    };
  };
  return { push, end };
}

// The whole-text form: the same parser, fed one line at a time.
export function parseClaudeStream(input) {
  const p = claudeStreamParser();
  if (typeof input !== 'string') p.push(input);
  else for (const line of input.split('\n')) p.push(line);
  return p.end();
}

// A field read once, only when own; a getter that throws reads as nothing.
const pick = (o, k) => {
  try { return isPlainObject(o) && Object.hasOwn(o, k) ? o[k] : undefined; } catch { return undefined; }
};
// R8a: the step result, the first that holds (Owner decision 18). The runner's own act wins, then the limit that
// explains the end (these hold even when the stream was not fully read); `ok` needs a clean `result`, a stream read
// whole (`read: true`, Owner decision 34) and exit code 0. Anything else is `error`.
export function stepResult(input) {
  if (pick(input, 'stopped') === true) return 'stopped';
  if (pick(input, 'timedOut') === true) return 'timeout';
  const parsed = pick(input, 'parsed');
  if (pick(parsed, 'rateLimited') === true) return 'rate-limited';
  const kind = pick(parsed, 'kind');
  if (kind === 'max-budget') return 'max-budget';
  if (kind === 'max-turns') return 'max-turns';
  if (kind === 'ok' && pick(parsed, 'read') === true && pick(input, 'exitCode') === 0) return 'ok';
  return 'error';
}
