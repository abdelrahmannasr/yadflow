// EP-autopilot-run-S07 T06: the writer's stream (TC-44; R8, R8a). The saved streams below follow the event shapes
// of the Agent SDK docs (system/init, assistant, result, rate_limit_event, system/permission_denied). Every case
// runs the whole-text form and the line form, and checks that each answer fits the `step` record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STEP_RESULTS } from '../auto/record.mjs';
import { parseClaudeStream, claudeStreamParser, stepResult, MAX_LINE_CHARS, INIT_TEXT_MAX } from '../auto/session-stream.mjs';

const KEYS = ['read', 'kind', 'costMicroUsd', 'tokens', 'denied', 'rateLimited', 'init', 'numTurns'];
// The run log's own rule for usage numbers (record.mjs `whole`).
const wholeOk = (v) => Number.isSafeInteger(v) && v >= 0 && !Object.is(v, -0);

const line = (o) => JSON.stringify(o);
const init = (over = {}) => line({
  type: 'system', subtype: 'init', uuid: 'u-1', session_id: 'sess-1', apiKeySource: 'none', claude_code_version: '2.1.358',
  cwd: '/tmp/wt', tools: ['Read', 'Edit', 'Bash'], mcp_servers: [{ name: 'claude-artifacts', status: 'connected' }],
  model: 'claude-opus-5-5', permissionMode: 'dontAsk', slash_commands: [], output_style: 'default', skills: [],
  plugins: [], effort: 'high', ...over,
});
const assistant = () => line({ type: 'assistant', uuid: 'u-2', session_id: 'sess-1', parent_tool_use_id: null,
  message: { role: 'assistant', content: [{ type: 'text', text: 'working on it' }] } });
const usage = (over = {}) => ({ input_tokens: 100, output_tokens: 200, cache_creation_input_tokens: 300,
  cache_read_input_tokens: 400, server_tool_use: null, service_tier: 'standard', ...over });
const denial = (id, name = 'Bash') => ({ tool_name: name, tool_use_id: id, tool_input: { command: 'git push' } });
const result = (over = {}) => line({
  type: 'result', subtype: 'success', uuid: 'u-3', session_id: 'sess-1', duration_ms: 1000, duration_api_ms: 900,
  is_error: false, num_turns: 4, result: 'done', stop_reason: 'end_turn', total_cost_usd: 0.123456,
  usage: usage(), modelUsage: {}, permission_denials: [], ...over,
});
const rate = (status) => line({ type: 'rate_limit_event', rate_limit_info: { status, resetsAt: 1798000000 },
  uuid: 'u-4', session_id: 'sess-1' });
const deniedEvent = (id) => line({ type: 'system', subtype: 'permission_denied', tool_name: 'Bash', tool_use_id: id,
  message: 'refused', uuid: 'u-5', session_id: 'sess-1' });
const stream = (...lines) => `${lines.join('\n')}\n`;

// Every stream used below, by name, so the line form can be checked against each.
const streams = new Map();
const parse = (name, text) => {
  streams.set(name, text);
  const got = parseClaudeStream(text);
  assert.deepEqual(Object.keys(got), KEYS, name);
  assert.ok(wholeOk(got.costMicroUsd) && wholeOk(got.tokens) && wholeOk(got.denied), `${name}: whole numbers`);
  assert.equal(typeof got.read, 'boolean');
  return got;
};

test('TC-44: a success stream gives its cost, the four-field token sum and ok', () => {
  const got = parse('success', stream(init(), assistant(), result()));
  assert.equal(got.read, true);
  assert.equal(got.costMicroUsd, 123456);
  assert.equal(got.tokens, 1000);
  assert.equal(got.kind, 'ok');
  assert.equal(got.denied, 0);
  assert.equal(got.rateLimited, false);
  assert.equal(got.numTurns, 4);
  assert.equal(stepResult({ stopped: false, timedOut: false, exitCode: 0, parsed: got }), 'ok');
  // The passing side of exit code 0.
  assert.equal(stepResult({ stopped: false, timedOut: false, exitCode: 1, parsed: got }), 'error');
});

test('TC-44: a rejected rate limit is rate-limited, a warning is not', () => {
  const rejected = parse('rate-rejected', stream(init(), rate('rejected'), result({ is_error: true })));
  assert.equal(rejected.rateLimited, true);
  assert.equal(stepResult({ exitCode: 1, parsed: rejected }), 'rate-limited');
  // Owner decision 18: it counts even when the run went on and ended well.
  const wentOn = parse('rate-rejected-then-ok', stream(init(), rate('rejected'), rate('allowed'), result()));
  assert.equal(stepResult({ exitCode: 0, parsed: wentOn }), 'rate-limited');
  // A rate limit event whose status cannot be read is not read past.
  for (const [name, ev] of [['rate-no-info', { type: 'rate_limit_event' }], ['rate-status-number', { type: 'rate_limit_event', rate_limit_info: { status: 1 } }], ['rate-status-unknown', { type: 'rate_limit_event', rate_limit_info: { status: 'blocked' } }]]) {
    assert.equal(parse(name, stream(init(), line(ev), result())).read, false, name);
  }
  const warning = parse('rate-warning', stream(init(), rate('allowed_warning'), rate('allowed'), result()));
  assert.equal(warning.rateLimited, false);
  assert.equal(warning.read, true);
  assert.equal(stepResult({ exitCode: 0, parsed: warning }), 'ok');
});

test('TC-44: three refused tool calls (one refused twice) give denied 3', () => {
  const three = parse('denied-3', stream(init(), result({ permission_denials: [denial('t1'), denial('t2'), denial('t1'), denial('t3', 'Write')] })));
  assert.equal(three.denied, 3);
  assert.equal(three.read, true);
  const two = parse('denied-2', stream(init(), result({ permission_denials: [denial('t1'), denial('t2'), denial('t2')] })));
  assert.equal(two.denied, 2);
  // An id spelled "__proto__" is an id like any other.
  const proto = parse('denied-proto', stream(result({ permission_denials: [denial('__proto__'), denial('constructor'), denial('__proto__')] })));
  assert.equal(proto.denied, 2);
});

test('TC-44: a broken last line gives read false, with the cost and tokens still read', () => {
  const got = parse('broken-last', `${stream(init(), result())}{"type":"assistant","message":{"con`);
  assert.equal(got.read, false);
  assert.equal(got.costMicroUsd, 123456);
  assert.equal(got.tokens, 1000);
  // The whole stream with the line mended reads.
  assert.equal(parse('mended-last', stream(init(), result(), assistant())).read, true);
  // The kind is still the last result's, but a stream not read whole never gives `ok` (Owner decision 34).
  assert.equal(got.kind, 'ok');
  assert.equal(stepResult({ exitCode: 0, parsed: got }), 'error');
});

test('each result subtype gives its kind', () => {
  const kinds = [
    ['error_max_turns', true, 'max-turns', 'max-turns'],
    ['error_max_budget_usd', true, 'max-budget', 'max-budget'],
    ['error_during_execution', true, 'error', 'error'],
    ['error_max_structured_output_retries', true, 'error', 'error'],
    ['success', true, 'error', 'error'],
    ['success', false, 'ok', 'ok'],
    ['something_new', false, 'error', 'error'],
  ];
  for (const [subtype, isError, kind, step] of kinds) {
    const got = parse(`kind-${subtype}-${isError}`, stream(init(), result({ subtype, is_error: isError })));
    assert.equal(got.kind, kind, subtype);
    assert.equal(got.read, true, subtype);
    assert.equal(stepResult({ exitCode: 0, parsed: got }), step, subtype);
  }
});

test('no result gives read false and error; denied comes from the permission_denied events', () => {
  const got = parse('no-result', stream(init(), assistant(), deniedEvent('a'), deniedEvent('b'), deniedEvent('a')));
  assert.equal(got.read, false);
  assert.equal(got.kind, 'error');
  assert.equal(got.costMicroUsd, 0);
  assert.equal(got.tokens, 0);
  assert.equal(got.denied, 2);
  assert.equal(stepResult({ exitCode: 0, parsed: got }), 'error');
  // An event with no id of its own still counts, and the stream is not read.
  const noId = parse('denied-event-no-id', stream(deniedEvent('a'), line({ type: 'system', subtype: 'permission_denied', tool_name: 'Bash' }), result()));
  assert.equal(noId.read, false);
  assert.equal(parse('denied-events-ok', stream(deniedEvent('a'), result())).read, true);
  assert.equal(parse('denied-event-no-id-no-result', stream(deniedEvent('a'), line({ type: 'system', subtype: 'permission_denied', tool_use_id: 7 }))).denied, 2);
  // A last result with no readable list: the largest of the earlier results' counts and the events.
  const earlier = denial;
  const fallback = parse('denied-fallback-earlier', stream(result({ permission_denials: [earlier('a'), earlier('b'), earlier('c')] }), deniedEvent('x'), result({ permission_denials: undefined })));
  assert.equal(fallback.read, false);
  assert.equal(fallback.denied, 3);
  const events = parse('denied-fallback-events', stream(result({ permission_denials: [earlier('a')] }), deniedEvent('w'), deniedEvent('x'), deniedEvent('y'), result({ permission_denials: 'none' })));
  assert.equal(events.denied, 3);
  // With a result, its own list wins over the events (Owner decision 20).
  const withResult = parse('result-wins', stream(deniedEvent('a'), deniedEvent('b'), result({ permission_denials: [denial('a')] })));
  assert.equal(withResult.denied, 1);
  assert.equal(parse('empty', '').read, false);
  assert.equal(parse('blank-lines', '\n\n  \n').kind, 'error');
});

test('two results: the last one gives the numbers and the kind', () => {
  const got = parse('two-results', stream(init(), result({ subtype: 'error_max_turns', is_error: true, total_cost_usd: 0.1 }),
    assistant(), result({ total_cost_usd: 0.25, usage: usage({ input_tokens: 1000 }), num_turns: 9 })));
  assert.equal(got.read, true);
  assert.equal(got.costMicroUsd, 250000);
  assert.equal(got.tokens, 1900);
  assert.equal(got.kind, 'ok');
  assert.equal(got.numTurns, 9);
  // The numbers are not added up (Owner decision 21: that counts the money twice).
  assert.notEqual(got.costMicroUsd, 350000);
  // A good result, then a bad last one: the last one's kind, never the earlier success.
  const badLast = parse('bad-last-result', stream(result(), result({ subtype: 'success', is_error: 'no', total_cost_usd: 'x' })));
  assert.equal(badLast.kind, 'error');
  assert.equal(badLast.read, false);
  assert.equal(badLast.costMicroUsd, 123456);
  assert.equal(stepResult({ exitCode: 0, parsed: badLast }), 'error');
});

test('a cost or a token count of the wrong kind gives read false', () => {
  const bad = {
    'cost-negative': { total_cost_usd: -0.01 },
    'cost-missing': { total_cost_usd: undefined },
    'cost-text': { total_cost_usd: '0.5' },
    'cost-true': { total_cost_usd: true },
    'cost-null': { total_cost_usd: null },
    'cost-list': { total_cost_usd: [0.5] },
    'cost-huge': { total_cost_usd: 1e12 },
    'usage-missing': { usage: undefined },
    'usage-list': { usage: [1, 2] },
    'tokens-fraction': { usage: usage({ input_tokens: 1.5 }) },
    'tokens-negative': { usage: usage({ output_tokens: -1 }) },
    'tokens-null': { usage: usage({ cache_read_input_tokens: null }) },
    'tokens-text': { usage: usage({ cache_creation_input_tokens: '300' }) },
    'tokens-huge': { usage: usage({ input_tokens: Number.MAX_SAFE_INTEGER, output_tokens: 10 }) },
    'denials-missing': { permission_denials: undefined },
    'denials-object': { permission_denials: { t1: true } },
    'denials-no-id': { permission_denials: [denial('t1'), { tool_name: 'Bash' }] },
    'subtype-missing': { subtype: undefined },
    'is-error-text': { is_error: 'false' },
  };
  for (const [name, over] of Object.entries(bad)) {
    const got = parse(name, stream(init(), result(over)));
    assert.equal(got.read, false, name);
  }
  // An entry with no id still counts as one refusal.
  assert.equal(parseClaudeStream(streams.get('denials-no-id')).denied, 2);
  // Numbers too big to write fall back the same way for cost and tokens: the largest whole number, with the kind kept.
  const huge = parseClaudeStream(streams.get('cost-huge'));
  assert.equal(huge.costMicroUsd, Number.MAX_SAFE_INTEGER);
  assert.equal(huge.kind, 'ok');
  assert.equal(parseClaudeStream(streams.get('tokens-huge')).tokens, Number.MAX_SAFE_INTEGER);
  const bigField = parse('tokens-field-huge', stream(result({ usage: usage({ input_tokens: 1e20 }) })));
  assert.equal(bigField.read, false);
  assert.equal(bigField.tokens, Number.MAX_SAFE_INTEGER);
  // A cost of 1e999 in the text is Infinity after parsing.
  assert.equal(parse('cost-infinity', stream(result().replace('0.123456', '1e999'))).read, false);
  // The passing side: a cost of zero, and a cost of -0 (whole as 0, never -0).
  const zero = parse('cost-zero', stream(result({ total_cost_usd: 0 })));
  assert.equal(zero.read, true);
  assert.equal(zero.costMicroUsd, 0);
  const minusZero = parse('cost-minus-zero', stream(result().replace('0.123456', '-0')));
  assert.equal(minusZero.read, true);
  assert.ok(Object.is(minusZero.costMicroUsd, 0));
  // A turn count of -0 is 0; one of the wrong kind is null.
  assert.ok(Object.is(parse('turns-minus-zero', stream(result().replace('"num_turns":4', '"num_turns":-0'))).numTurns, 0));
  assert.equal(parse('turns-text', stream(result({ num_turns: '4' }))).numTurns, null);
});

test('a running total that falls makes the stream unread', () => {
  const cost = parse('cost-falls', stream(result({ subtype: 'error_during_execution', is_error: true, total_cost_usd: 5 }), result({ total_cost_usd: 0.000001 })));
  assert.equal(cost.read, false);
  assert.equal(cost.costMicroUsd, 5000000);
  const tokens = parse('tokens-fall', stream(
    result({ subtype: 'error_during_execution', is_error: true, usage: usage({ input_tokens: 9000003, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }) }),
    result({ usage: usage({ input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 1, cache_read_input_tokens: 1 }) })));
  assert.equal(tokens.read, false);
  assert.equal(tokens.tokens, 9000003);
  // The passing side: equal and rising totals read.
  assert.equal(parse('totals-equal', stream(result(), result())).read, true);
  assert.equal(parse('totals-rise', stream(result({ total_cost_usd: 0.1, usage: usage({ input_tokens: 1 }) }), result())).read, true);
});

test('the cost is rounded up to a whole micro-dollar, without the float error of the multiply', () => {
  const cost = (usd) => parse(`cost-${usd}`, stream(result({ total_cost_usd: usd }))).costMicroUsd;
  assert.equal(cost(0.0000004), 1);
  assert.equal(cost(0.0000015), 2);
  assert.equal(cost(0.000123), 123); // 0.000123 × 1e6 = 123.00000000000001
  assert.equal(cost(4.03), 4030000); // 4.03 × 1e6 = 4030000.0000000005
  assert.equal(cost(0.07), 70000);
  assert.equal(cost(12.5), 12500000);
  // A real fraction above a whole number still rounds up, however small.
  assert.equal(cost(0.084000000001), 84001);
  assert.equal(cost(0.000123000001), 124);
  assert.equal(cost(1e-13), 1);
});

test('init holds the first system/init values, cleaned for the terminal', () => {
  const got = parse('init', stream(init(), init({ model: 'other', session_id: 'sess-2' }), result()));
  assert.deepEqual(got.init, {
    sessionId: 'sess-1', model: 'claude-opus-5-5', version: '2.1.358', permissionMode: 'dontAsk', effort: 'high',
    tools: ['Read', 'Edit', 'Bash'], mcpServers: [{ name: 'claude-artifacts', status: 'connected' }], plugins: [],
  });
  const dirty = parse('init-dirty', stream(init({ model: 'opus\u001b[2J\u0007', plugins: [{ name: 'p‮1', path: '/x' }] }), result()));
  assert.equal(dirty.init.model, 'opus [2J ');
  assert.deepEqual(dirty.init.plugins, ['p 1']);
  const odd = parse('init-odd', stream(init({ model: 42, effort: undefined, tools: 'Read', session_id: { a: 1 } }), result()));
  assert.equal(odd.init.model, null);
  assert.equal(odd.init.effort, null);
  assert.equal(odd.init.tools, null);
  assert.equal(odd.init.sessionId, null);
  const long = parse('init-long', stream(init({ model: 'm'.repeat(10_000) }), result()));
  assert.equal(long.init.model.length, INIT_TEXT_MAX);
  assert.equal(parse('no-init', stream(result())).init, null);
  // The answer is a copy: changing it changes nothing in the parser.
  const p = claudeStreamParser();
  p.push(init());
  p.end().init.tools.push('Evil');
  assert.deepEqual(p.end().init.tools, ['Read', 'Edit', 'Bash']);
});

test('untrusted lines never throw and never make the stream read', () => {
  const ok = stream(init(), result());
  const hostile = {
    'not-json': `not json at all\n${ok}`,
    'json-array': `[1,2]\n${ok}`,
    'json-number': `42\n${ok}`,
    'json-null': `null\n${ok}`,
    'json-text': `"result"\n${ok}`,
    'two-on-a-line': `${result()}${result()}\n`,
    'deep-nesting': `${'['.repeat(100_000)}${']'.repeat(100_000)}\n${ok}`,
  };
  for (const [name, text] of Object.entries(hostile)) assert.equal(parse(name, text).read, false, name);
  // The fields of a result under a `__proto__` key are not its own fields.
  const proto = parse('proto-result', stream(`{"type":"result","__proto__":${JSON.stringify(JSON.parse(result()))}}`));
  assert.equal(proto.read, false);
  assert.equal(proto.kind, 'error');
  assert.equal(stepResult({ exitCode: 0, parsed: proto }), 'error');
  // A `type` only under `__proto__` is no event at all.
  const protoType = parse('proto-type', stream(`{"__proto__":{"type":"result","subtype":"success","is_error":false}}`));
  assert.equal(protoType.kind, 'error');
});

test('a line longer than the limit is not read; a long event under it is', () => {
  const big = parse('big-ok', stream(init(), line({ type: 'assistant', message: { content: [{ type: 'text', text: 'x'.repeat(3_000_000) }] } }), result()));
  assert.equal(big.read, true);
  const huge = `{"type":"assistant","pad":"${'x'.repeat(MAX_LINE_CHARS)}"}`;
  const got = parse('huge', `${huge}\n${stream(init(), result())}`);
  assert.equal(got.read, false);
  assert.equal(got.costMicroUsd, 123456);
});

test('what is not a line of text is not read, and nothing throws', () => {
  const evil = { get length() { throw new Error('boom'); }, toString() { throw new Error('boom'); } };
  for (const v of [undefined, null, 42, {}, evil, Symbol('s')]) {
    const p = claudeStreamParser();
    p.push(init());
    p.push(result());
    assert.doesNotThrow(() => p.push(v));
    assert.equal(p.end().read, false);
    assert.doesNotThrow(() => parseClaudeStream(v));
    assert.equal(parseClaudeStream(v).read, false);
  }
});

test('the line form gives the same answer as the whole-text form, for every stream above', () => {
  assert.ok(streams.size > 40);
  for (const [name, text] of streams) {
    const p = claudeStreamParser();
    for (const l of text.split('\n')) p.push(l);
    assert.deepEqual(p.end(), parseClaudeStream(text), name);
    // Lines ending in \r\n read the same.
    const crlf = claudeStreamParser();
    for (const l of text.split('\n')) crlf.push(`${l}\r`);
    assert.deepEqual(crlf.end(), parseClaudeStream(text), `${name} (crlf)`);
  }
  // end() can be called twice.
  const p = claudeStreamParser();
  p.push(result());
  assert.deepEqual(p.end(), p.end());
});

test('stepResult follows R8a order', () => {
  const parsed = (over = {}) => ({ read: true, kind: 'ok', rateLimited: false, ...over });
  const table = [
    [{ stopped: true, timedOut: true, exitCode: 0, parsed: parsed({ rateLimited: true, kind: 'max-budget' }) }, 'stopped'],
    [{ stopped: false, timedOut: true, exitCode: 0, parsed: parsed({ rateLimited: true }) }, 'timeout'],
    [{ timedOut: true, parsed: null }, 'timeout'],
    [{ stopped: true, parsed: 'garbage' }, 'stopped'],
    [{ exitCode: 0, parsed: parsed({ rateLimited: true, kind: 'max-budget' }) }, 'rate-limited'],
    [{ exitCode: 1, parsed: parsed({ kind: 'max-budget' }) }, 'max-budget'],
    [{ exitCode: 1, parsed: parsed({ kind: 'max-turns' }) }, 'max-turns'],
    [{ exitCode: 0, parsed: parsed() }, 'ok'],
    [{ exitCode: '0', parsed: parsed() }, 'error'],
    [{ exitCode: null, parsed: parsed() }, 'error'],
    [{ exitCode: 0, parsed: parsed({ kind: 'error' }) }, 'error'],
    [{ exitCode: 0, parsed: parsed({ rateLimited: 'yes' }) }, 'ok'],
    // Owner decision 34: a stream not read whole is never ok; the results above `ok` still hold.
    [{ exitCode: 0, parsed: parsed({ read: false }) }, 'error'],
    [{ exitCode: 0, parsed: parsed({ read: 'true' }) }, 'error'],
    [{ exitCode: 0, parsed: parsed({ read: undefined }) }, 'error'],
    [{ exitCode: 0, parsed: parsed({ read: false, rateLimited: true }) }, 'rate-limited'],
    [{ exitCode: 1, parsed: parsed({ read: false, kind: 'max-budget' }) }, 'max-budget'],
    [{ exitCode: 1, parsed: parsed({ read: false, kind: 'max-turns' }) }, 'max-turns'],
    [{ stopped: true, parsed: parsed({ read: false }) }, 'stopped'],
    [{ timedOut: true, parsed: parsed({ read: false }) }, 'timeout'],
    [{ stopped: 'true', timedOut: 1, exitCode: 0, parsed: parsed() }, 'ok'],
    [{ exitCode: 0 }, 'error'],
    [{}, 'error'],
    [null, 'error'],
    [undefined, 'error'],
  ];
  for (const [input, want] of table) {
    assert.equal(stepResult(input), want, JSON.stringify(input));
    assert.ok(STEP_RESULTS.includes(want));
  }
});

test('stepResult never throws, and never reads a field it did not own', () => {
  const throwing = { stopped: false, get parsed() { throw new Error('boom'); }, exitCode: 0 };
  assert.equal(stepResult(throwing), 'error');
  const stoppedFirst = { stopped: true, get parsed() { throw new Error('boom'); } };
  assert.equal(stepResult(stoppedFirst), 'stopped');
  const badParsed = { exitCode: 0, parsed: { get kind() { throw new Error('boom'); }, rateLimited: false } };
  assert.equal(stepResult(badParsed), 'error');
  // A value that changes each time it is read is read once.
  let n = 0;
  const flip = { exitCode: 0, parsed: { read: true, rateLimited: false, get kind() { n += 1; return n === 1 ? 'ok' : 'max-turns'; } } };
  assert.equal(stepResult(flip), 'ok');
  assert.equal(n, 1);
  // Inherited fields do not count.
  assert.equal(stepResult(Object.create({ stopped: true })), 'error');
  assert.equal(stepResult({ exitCode: 0, parsed: Object.create({ kind: 'ok' }) }), 'error');
});

test('fields are read only when the event owns them, even when Object.prototype has them', () => {
  const keys = { subtype: 'success', is_error: false, total_cost_usd: 0.5, usage: usage(), permission_denials: [] };
  let got;
  try {
    for (const [k, v] of Object.entries(keys)) Object.defineProperty(Object.prototype, k, { value: v, configurable: true, writable: true });
    got = parseClaudeStream('{"type":"result"}\n');
  } finally {
    for (const k of Object.keys(keys)) delete Object.prototype[k];
  }
  assert.equal(got.read, false);
  assert.equal(got.kind, 'error');
  assert.equal(got.costMicroUsd, 0);
});
