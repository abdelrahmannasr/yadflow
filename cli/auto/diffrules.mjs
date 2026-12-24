// EP-autopilot-run-S03 (R8-R12): the diff check. It reads the text of a lane's diff (base to head), works out
// every path the diff names, and runs the path rules (S4, S5, Σ1, Σ2) over them. S12's answer rides along in
// `tests`: for a repo whose test style is known it counts what the diff does to the tests (R10) and to the
// `scripts` of package.json (R10b); a style it does not know, or a test path it cannot judge, answers `unknown`
// (R12), never `pass`.
//
// Pure: it imports only the rule table, reads no file, runs no program, and reads no clock and no environment.
// The runner (S08) makes the diff and hands it in.
import { pathRules, testRule, RULE_IDS } from './stops.mjs';

// R12: the test style of each repo whose style is known, keyed by the registered repo's name (Owner decision 4).
const STYLES = Object.freeze({ engine: 'node-test' });
// S5 (Owner decision 11): any change to the Product settings file, or to its older name, counts as the Autopilot
// flag changing. A line match on `"autopilot"` would miss a value written over several lines. These are the two
// names `productConfigPath` in cli/manifest.mjs reads (`PROJECT_FILES.productConfig` and `.productConfigLegacy`),
// written out here as this module imports only the rule table; a test checks that the two agree.
const PRODUCT_FILES = new Set(['.sdlc/product.json', '.sdlc/hub.json']);

const styleOf = (repo) => (typeof repo === 'string' && Object.hasOwn(STYLES, repo) ? STYLES[repo] : null);
const absent = (v) => v === undefined || v === null;
const plainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v));

// Thrown inside the reader; caught once in diffRules (with any other error), where it becomes the unreadable answer.
class Unreadable extends Error {}
const fail = () => { throw new Unreadable(); };

// ---- quoted paths -----------------------------------------------------------------------------------------

// Git quotes a path that holds a quote, a backslash or a control character: `"a/x\ty"`. The escapes read are
// `\\`, `\"`, `\t`, `\n` and three octal digits (one byte); any other escape cannot be read. The bytes are read as
// UTF-8 (a byte sequence that is not UTF-8 cannot be read). Answers `{ value, end }`, `end` just past the closing quote.
function unquote(s, start) {
  let enc = '';
  let i = start + 1;
  for (;;) {
    if (i >= s.length) fail();
    const c = s[i];
    if (c === '"') break;
    if (c !== '\\') {
      const ch = String.fromCodePoint(s.codePointAt(i));
      // A lone surrogate cannot be written as UTF-8: it cannot be read.
      try { enc += encodeURIComponent(ch); } catch { fail(); }
      i += ch.length;
      continue;
    }
    const n = s[i + 1];
    if (n === '\\' || n === '"') { enc += encodeURIComponent(n); i += 2; continue; }
    if (n === 't') { enc += '%09'; i += 2; continue; }
    if (n === 'n') { enc += '%0A'; i += 2; continue; }
    const oct = s.slice(i + 1, i + 4);
    if (!/^[0-3][0-7]{2}$/.test(oct)) fail();
    enc += `%${parseInt(oct, 8).toString(16).padStart(2, '0')}`;
    i += 4;
  }
  let value;
  try { value = decodeURIComponent(enc); } catch { fail(); }
  return { value, end: i + 1 };
}

// One path word as git writes it: quoted, or the rest of the text as is.
function pathWord(s) {
  if (!s.startsWith('"')) return s;
  const { value, end } = unquote(s, 0);
  if (end !== s.length) fail();
  return value;
}

// A `---`/`+++` path: `/dev/null` (null), or the prefix then the path. Git ends a name that holds a space with a tab.
function sidePath(rest, prefix) {
  const word = rest.endsWith('\t') ? rest.slice(0, -1) : rest;
  if (word === '/dev/null') return null;
  const p = pathWord(word);
  if (!p.startsWith(prefix) || p.length === prefix.length) fail();
  return p.slice(prefix.length);
}

// The two halves of `diff --git a/P b/Q`, or null when they cannot be worked out. Unquoted halves are only read
// when they match (`a/P b/P`), as a space in a path makes the split unclear otherwise.
function headerPaths(rest) {
  const strip = (p, prefix) => (p.startsWith(prefix) && p.length > prefix.length ? p.slice(prefix.length) : null);
  try {
    if (rest.startsWith('"')) {
      const a = unquote(rest, 0);
      if (rest[a.end] !== ' ') return null;
      const b = pathWord(rest.slice(a.end + 1));
      const pair = [strip(a.value, 'a/'), strip(b, 'b/')];
      return pair.every(Boolean) ? pair : null;
    }
    const q = rest.indexOf(' "');
    if (q !== -1 && rest.endsWith('"')) {
      const pair = [strip(rest.slice(0, q), 'a/'), strip(pathWord(rest.slice(q + 1)), 'b/')];
      if (pair.every(Boolean)) return pair;
    }
  } catch (e) {
    if (!(e instanceof Unreadable)) throw e;
    return null;
  }
  if ((rest.length - 1) % 2 !== 0) return null;
  const half = (rest.length - 1) / 2;
  const a = rest.slice(0, half);
  const b = rest.slice(half + 1);
  if (rest[half] !== ' ' || !a.startsWith('a/') || !b.startsWith('b/') || a.slice(2) !== b.slice(2) || a.length === 2) return null;
  return [a.slice(2), b.slice(2)];
}

// ---- the diff reader --------------------------------------------------------------------------------------

// The header lines git writes between `diff --git` and the first hunk, read for their names or not at all.
const HEADER_WORDS = ['index ', 'old mode ', 'new mode ', 'deleted file mode ', 'new file mode ', 'similarity index ', 'dissimilarity index '];
const NAME_WORDS = { 'rename from ': 'from', 'rename to ': 'to', 'copy from ': 'from', 'copy to ': 'to' };
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/;

// The diff text → [{ oldPath, newPath, added, deleted, binary, removedLines, addedLines, blocks }], one per file.
// A block is one run of `-`/`+` lines between two unchanged lines (or a hunk's edge): `{ removed, added }`. Throws
// Unreadable on any form of R11.
function readDiff(diff) {
  const lines = diff.split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const files = [];
  let i = 0;
  while (i < lines.length) {
    const head = lines[i];
    if (!head.startsWith('diff --git ') || head.includes('\r')) fail();
    i += 1;
    const file = { halves: headerPaths(head.slice('diff --git '.length)), from: null, to: null, minus: undefined, plus: undefined,
      header: head.slice('diff --git '.length), named: null, added: false, deleted: false, binary: false, removedLines: [], addedLines: [], blocks: [] };
    // The header: everything before the first hunk, a `Binary files` line, or the next file.
    while (i < lines.length && !lines[i].startsWith('diff --git ') && !lines[i].startsWith('@@')) {
      const line = lines[i];
      // A carriage return in a header line would become part of a path (`.env\r` is not `.env`): not readable.
      if (line.includes('\r')) fail();
      const name = Object.keys(NAME_WORDS).find((w) => line.startsWith(w));
      if (name) {
        // One `from` and one `to`, both of rename or both of copy: a second line would hide the first name.
        const side = NAME_WORDS[name];
        const kind = name.split(' ')[0];
        if (file[side] !== null || (file.named !== null && file.named !== kind)) fail();
        file.named = kind;
        file[side] = pathWord(line.slice(name.length));
        if (!file[side]) fail();
      } else if (line.startsWith('new file mode ')) {
        file.added = true;
      } else if (line.startsWith('deleted file mode ')) {
        file.deleted = true;
      } else if (HEADER_WORDS.some((w) => line.startsWith(w))) {
        // read for nothing
      } else if (line.startsWith('--- ') && file.minus === undefined) {
        if (!(lines[i + 1] ?? '').startsWith('+++ ') || lines[i + 1].includes('\r')) fail();
        file.minus = sidePath(line.slice(4), 'a/');
        file.plus = sidePath(lines[i + 1].slice(4), 'b/');
        i += 1;
      } else if (/^Binary files .+ differ$/.test(line) && file.minus === undefined) {
        file.binary = true;
      } else {
        fail();
      }
      i += 1;
    }
    // The hunks: each line is read by the hunk's counts, so a removed `--x` line is never taken for a header.
    let hunks = 0;
    while (i < lines.length && lines[i].startsWith('@@')) {
      if (file.minus === undefined || file.binary || lines[i].includes('\r')) fail();
      const m = HUNK.exec(lines[i]);
      if (!m) fail();
      let oldLeft = m[2] === undefined ? 1 : Number(m[2]);
      let newLeft = m[4] === undefined ? 1 : Number(m[4]);
      i += 1;
      hunks += 1;
      let block = null;
      const blockOf = () => {
        if (!block) { block = { removed: [], added: [] }; file.blocks.push(block); }
        return block;
      };
      while (oldLeft > 0 || newLeft > 0) {
        if (i >= lines.length) fail();
        const line = lines[i];
        const sign = line[0];
        if (sign === ' ' && oldLeft > 0 && newLeft > 0) { oldLeft -= 1; newLeft -= 1; block = null; }
        else if (sign === '-' && oldLeft > 0) { oldLeft -= 1; file.removedLines.push(line.slice(1)); blockOf().removed.push(line.slice(1)); }
        else if (sign === '+' && newLeft > 0) { newLeft -= 1; file.addedLines.push(line.slice(1)); blockOf().added.push(line.slice(1)); }
        else if (sign !== '\\') fail();
        i += 1;
      }
      // `\ No newline at end of file` after the hunk's last line.
      while (i < lines.length && lines[i].startsWith('\\')) i += 1;
    }
    if (file.minus !== undefined && !hunks) fail();
    files.push(resolve(file));
  }
  return files;
}

// Each file's old and new path. Every name the file's header states must agree, or it cannot be read: a name
// that is dropped could be the one a rule needs (`diff --git a/.env b/.env` over `--- a/ok`).
// - The old side: `rename from`/`copy from`, `--- a/…` and the first `diff --git` half. The new side: `rename to`/
//   `copy to`, `+++ b/…` and the second half.
// - With no rename or copy, the old and new names are one name.
// - `new file mode` has `--- /dev/null` (or no `---`) and no rename or copy; `deleted file mode` has `+++ /dev/null`.
// - When the `diff --git` halves cannot be split (a space and two different names), the line must be exactly
//   `a/<old> b/<new>`.
function resolve(file) {
  const renamed = file.named !== null;
  if (renamed && (file.from === null || file.to === null)) fail();
  if (file.added && (renamed || (file.minus !== undefined && file.minus !== null))) fail();
  if (file.deleted && (renamed || (file.plus !== undefined && file.plus !== null))) fail();
  const added = file.added || file.minus === null;
  const deleted = file.deleted || file.plus === null;
  if (added && deleted) fail();
  const agree = (names) => {
    const known = names.filter((n) => n !== null && n !== undefined);
    if (new Set(known).size > 1) fail();
    return known[0] ?? null;
  };
  const halves = file.halves ?? [null, null];
  let oldName = agree([file.from, file.minus, halves[0]]);
  let newName = agree([file.to, file.plus, halves[1]]);
  if (!renamed) oldName = newName = agree([oldName, newName]);
  if (oldName === null || newName === null) fail();
  if (!file.halves && file.header !== `a/${oldName} b/${newName}`) fail();
  return { oldPath: added ? null : oldName, newPath: deleted ? null : newName, added, deleted, binary: file.binary,
    copied: file.named === 'copy', removedLines: file.removedLines, addedLines: file.addedLines, blocks: file.blocks };
}

// ---- the inputs -------------------------------------------------------------------------------------------

// R8: the inputs other than the diff, checked, or Unreadable. `tags` is copied onto an object with no prototype, so
// a path named `constructor` or `__proto__` reads its own tags and nothing else. Each tag must be a string. Each
// key is also filed in lower case (lists merged), as S4 judges each path in lower case too (R9).
function readInputs({ tags, declared, contractChange }) {
  if (!plainObject(tags)) fail();
  const safeTags = Object.create(null);
  for (const k of Object.keys(tags)) {
    const list = tags[k];
    if (!Array.isArray(list)) fail();
    for (let i = 0; i < list.length; i++) if (typeof list[i] !== 'string') fail();
    for (const key of new Set([k, k.toLowerCase()])) safeTags[key] = [...(safeTags[key] ?? []), ...list];
  }
  if (!absent(declared)) {
    if (!Array.isArray(declared)) fail();
    for (let i = 0; i < declared.length; i++) if (typeof declared[i] !== 'string') fail();
  }
  if (!absent(contractChange) && typeof contractChange !== 'boolean') fail();
  return { tags: safeTags, declared: absent(declared) ? undefined : declared, contractChange: contractChange === true };
}

// The text of `package.json` on one side, parsed: it must be a JSON object. A side with no package.json (`null`,
// the file added or deleted) cannot be read either (Owner decision 14).
function readPackage(textOf) {
  if (typeof textOf !== 'string') fail();
  let v;
  try { v = JSON.parse(textOf); } catch { fail(); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail();
  return v;
}

// ---- S12 in the engine's style (R10) ----------------------------------------------------------------------

// A test file: `cli/test*.mjs` or `cli/test*.js`, with no further `/`. Read in lower case too, as a disk that
// ignores case would run `CLI/Test-x.mjs` the same (fail closed: more files are judged, never fewer).
const isTestFile = (p) => /^cli\/test[^/]*\.m?js$/.test(p.toLowerCase());

// Which lines count: every line but a `//` line. A line that starts with `*` is counted too: it may be the inside of
// a block comment, or code that goes on from the line before (Owner decision 15).
const counted = (line) => !line.trim().startsWith('//');

// The signals of one line. Every match counts, two on one line too.
// - A test-case call: `test(`, `describe(`, `suite(`, maybe with `.skip`/`.only`/`.todo`, not just after a name
//   or a `.` (so `regex.test(` and `t.test(` do not count). `it(` is a helper name in the engine, not a case.
// - A skip mark (Owner decision 15 widens these):
//   - a call of `skip`, `only`, `todo` or `runOnly` just after a name, `)` or `]`: `.skip(`, `.skip?.(`,
//     `.skip.call(` / `.apply(` / `.bind(`, and `['skip'](` with any quote;
//   - the key `skip`/`only`/`todo`, bare, quoted or in `[…]`, just after `{` or `,` or at the start of the line,
//     then `:`; and any quoted key that holds a `\` escape (it could spell `skip`);
//   - `skip`/`only`/`todo` bare as a shorthand key, just after `{` or `,` or at the start of the line, and before
//     `,` or `}` or at the end of the line (`{ a, skip, b }`, or `skip,` on its own line in a many-line object),
//     read after one-line strings are taken out, so `'resume, skip, end'` does not count.
//   A property read such as `p.skip.x` is not a mark.
// - An assertion call: `assert(` or `assert.<name>(` (a chain too), also after one name and a `.` (`t.assert.ok(`).
// - A shared skip: a name that ends in `SKIP` given a value (`const LINK_SKIP = …`, or `LINK_SKIP = …`).
const CASE_CALL = /(?<![\w$.])(?:test|describe|suite)(?:\.(?:skip|only|todo))?\(/g;
const SKIP_CALL = /(?<=[\w$)\]])(?:\.(?:skip|only|todo|runOnly)|\[\s*(['"`])(?:skip|only|todo|runOnly)\1\s*\])(?:\?\.)?(?:\.(?:call|apply|bind))?(?:\?\.)?\(/g;
const SKIP_KEY = /(?:^|[{,])\s*(?:skip|only|todo)\s*:/g;
const QUOTED_KEY = /(?:^|[{,])\s*\[?\s*(['"`])((?:(?!\1)[^\\]|\\.)*)\1\s*\]?\s*:/g;
const SKIP_SHORT = /(?:^|[{,])\s*(?:skip|only|todo)\s*(?=[,}]|$)/g;
const ASSERT_CALL = /(?<![\w$.])(?:[A-Za-z_$][\w$]*\.)?assert(?:\.[A-Za-z_$][\w$]*)*\(/g;
const SKIP_NAME = /(?<![\w$])[\w$]*SKIP\s*=(?![=>])/;
const matches = (re, s) => [...s.matchAll(re)].length;
const quotedKeys = (t) => [...t.matchAll(QUOTED_KEY)].filter((m) => /^(?:skip|only|todo)$/.test(m[2]) || m[2].includes('\\')).length;
// A string that opens and closes on the same line (`'…'`, `"…"`, `` `…` ``) is taken out before looking for comment
// marks, shorthand keys and backticks, so `'refs/heads/*'` opens no comment. A quote that does not close stays.
const ONE_LINE_STRING = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g;
const code = (t) => t.replace(ONE_LINE_STRING, '""');
// A block comment opened and not closed on the same line: `*/` only after the last `/*` closes it.
const opensComment = (c) => c.includes('/*') && !c.slice(c.lastIndexOf('/*') + 2).includes('*/');
// A block comment closed that was not opened on the same line: a `*/` with no `/*` before it.
const closesComment = (c) => c.includes('*/') && !c.slice(0, c.indexOf('*/')).includes('/*');
// The backticks of a line once escapes are out. Quotes and `//` are not read here: inside a template they are text.
const backticks = (c) => (c.replace(/\\./g, '').match(/`/g) ?? []).length;

// The backticks of a line read as code: one-line strings and comments taken out. Paired with the raw count, which
// reads quotes and comments as text (as they are inside a template): a block odd either way fires.
const codeTicks = (t) => backticks(code(t).replace(/\/\*.*?\*\/|\/\/.*$/g, ''));

// The signals of one block's lines. With `added`, the lines are walked in order, and a line with an odd number of
// backticks flips "inside a template", once for the raw count and once for the code count. A line inside a
// template by either count, or one that flips either, gives no credit for test cases or assertions (they may be
// text, not code); its skip marks still count. This only takes credit away.
function signals(lines, { added = false } = {}) {
  const n = { cases: 0, skips: 0, asserts: 0, opens: 0, closes: 0, ticks: 0, codeTicks: 0, names: 0 };
  let inRaw = false;
  let inCode = false;
  for (const line of lines) {
    const t = line.trim();
    // Inside a template, a `//` line or a quote is text, not a comment or a string: the raw count reads every
    // backtick, on every line, before the `//` lines are left out. The code count reads the line as code.
    const ticks = backticks(t);
    const cticks = codeTicks(t);
    const credit = !added || (!inRaw && !inCode && ticks % 2 === 0 && cticks % 2 === 0);
    if (ticks % 2) inRaw = !inRaw;
    if (cticks % 2) inCode = !inCode;
    n.ticks += ticks;
    n.codeTicks += cticks;
    if (!counted(line)) continue;
    const c = code(t);
    n.cases += credit ? matches(CASE_CALL, t) : 0;
    n.skips += matches(SKIP_CALL, t) + matches(SKIP_KEY, t) + quotedKeys(t) + matches(SKIP_SHORT, c);
    n.asserts += credit ? matches(ASSERT_CALL, t) : 0;
    n.opens += opensComment(c) ? 1 : 0;
    n.closes += closesComment(c) ? 1 : 0;
    n.names += SKIP_NAME.test(t) ? 1 : 0;
  }
  return n;
}

// The texts of R10 and R10b, built only from counts, fixed words and paths.
const plural = (n, one, many) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
const TEXTS = {
  'case-removed': (p, n) => `${plural(n, 'test case', 'test cases')} removed in ${p}`,
  'skip-added': (p, n) => `${plural(n, 'skip or only', 'skips or onlys')} added in ${p}`,
  'skip-changed': (p) => `a shared skip changed in ${p}`,
  'comment-opened': (p) => `a block comment opened in ${p}`,
  'assert-removed': (p, n) => `${plural(n, 'assertion', 'assertions')} removed in ${p}`,
  'file-deleted': (p) => `test file deleted: ${p}`,
};
const finding = (kind, path, count) => ({ kind, path, count, text: TEXTS[kind](path, count) });

// R10, one file record (records are never merged, so a removal cannot be netted against another record's lines).
// - A test file deleted, or renamed (not copied) to any other path, a test file or a case variant too:
//   `file-deleted` on the old path. The scripts name each file exactly, and node skips a missing one with no error
//   (Owner decision 15). A rename to a test file is then also judged on its new path.
// - A test file shown as binary: `case-removed` with count 1 (its tests cannot be read).
// - Otherwise each signal is counted net, added minus removed, on the new path.
// - `comment-opened` also fires when the removed lines close more block comments than the added lines do, and once
//   for each block whose added and removed lines differ in the parity of their backticks: a template opened or
//   closed there swallows the lines after it. A template written, removed or edited whole in one block is even.
function fileFindings(f) {
  const oldTest = f.oldPath !== null && isTestFile(f.oldPath);
  const newTest = f.newPath !== null && isTestFile(f.newPath);
  const out = [];
  if (oldTest && f.oldPath !== f.newPath && !f.copied) out.push(finding('file-deleted', f.oldPath, 1));
  if (!newTest) return out;
  if (f.binary) return [...out, finding('case-removed', f.newPath, 1)];
  // Summed over the blocks, from a fresh zero each time.
  const sum = (list) => list.reduce((a, b) => {
    for (const k of Object.keys(a)) a[k] += b[k];
    return a;
  }, signals([]));
  const per = f.blocks.map((b) => ({ gone: signals(b.removed), come: signals(b.added, { added: true }) }));
  const gone = sum(per.map((b) => b.gone));
  const come = sum(per.map((b) => b.come));
  const breaks = per.filter((b) => b.gone.ticks % 2 !== b.come.ticks % 2 || b.gone.codeTicks % 2 !== b.come.codeTicks % 2).length;
  if (gone.cases > come.cases) out.push(finding('case-removed', f.newPath, gone.cases - come.cases));
  if (come.skips > gone.skips) out.push(finding('skip-added', f.newPath, come.skips - gone.skips));
  if (gone.names + come.names > 0) out.push(finding('skip-changed', f.newPath, gone.names + come.names));
  const hidden = Math.max(0, come.opens - gone.opens) + Math.max(0, gone.closes - come.closes) + breaks;
  if (hidden) out.push(finding('comment-opened', f.newPath, hidden));
  if (gone.asserts > come.asserts) out.push(finding('assert-removed', f.newPath, gone.asserts - come.asserts));
  return out;
}

// ---- S12 on the scripts of package.json (R10b) ------------------------------------------------------------

const THRESHOLDS = ['--test-coverage-lines=', '--test-coverage-branches=', '--test-coverage-functions='];
const COVERAGE_ON = '--experimental-test-coverage';
const flagOf = (w) => THRESHOLDS.find((f) => w.startsWith(f));
const whole = (v) => /^\d+$/.test(v) && Number.isSafeInteger(Number(v));
// Each script split on spaces, each word with its quote pairs taken off (`'…'` or `"…"`). A word that had a pair
// keeps a mark, so `'&&'` is not read as `&&`; a quote with no pair stays in the word (`'cli bin'` is two words
// that differ from `cli bin`). `bare` is the word without the mark.
const QUOTED = '\u0000';
const words = (text) => text.split(' ').filter(Boolean).map((w) => {
  const t = w.replace(/'([^']*)'|"([^"]*)"/g, (m, a, b) => a ?? b);
  return t === w ? t : QUOTED + t;
});
const bare = (w) => (w.startsWith(QUOTED) ? w.slice(1) : w);
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// The `scripts` of one side: absent is none; anything but an object of strings cannot be read.
function scriptsOf(pkg) {
  if (!Object.hasOwn(pkg, 'scripts')) return {};
  const s = pkg.scripts;
  if (!plainObject(s)) fail();
  for (const k of Object.keys(s)) if (typeof s[k] !== 'string') fail();
  return s;
}

// One key in both sides. Allowed only when, after taking out new test-file paths and reading a raised threshold
// as the base's, the words are the same. Anything else gives at least one finding: `file-left-out` per test file
// gone, `coverage-lowered`, and `script-changed` for any other difference (or when no other finding explains it).
function judgeScript(key, baseText, headText) {
  const base = words(baseText);
  const headAll = words(headText);
  // A new test file is taken out only where the base already lists test files (at or after its first one), so
  // `node cli/test-new.mjs --test …` (a plain script that takes the rest as its arguments) is not read as added.
  const firstTest = base.findIndex((w) => isTestFile(w));
  const head = headAll.filter((w, i) => !(firstTest !== -1 && i >= firstTest && isTestFile(w) && !base.includes(w)));
  const raised = (b, h) => {
    const f = flagOf(b);
    return Boolean(f) && h.startsWith(f) && whole(b.slice(f.length)) && whole(h.slice(f.length))
      && Number(h.slice(f.length)) >= Number(b.slice(f.length));
  };
  if (base.length === head.length && base.every((b, i) => b === head[i] || raised(b, head[i]))) return [];
  const name = /^[a-z0-9:_-]{1,40}$/.test(key) ? `the ${key} script` : 'a script';
  const out = [];
  const leftOut = [...new Set(base.filter((w) => isTestFile(w) && !headAll.map(bare).includes(w)))];
  for (const p of leftOut) out.push({ kind: 'file-left-out', text: `test file taken out of ${name}: ${p}` });
  const lowered = THRESHOLDS.some((f) => {
    const bv = base.filter((w) => w.startsWith(f)).map((w) => w.slice(f.length));
    const hv = headAll.filter((w) => w.startsWith(f)).map((w) => w.slice(f.length));
    if (!bv.length || sameList(bv, hv)) return false;
    if (!hv.length || ![...bv, ...hv].every(whole)) return true;
    return Math.min(...hv.map(Number)) < Math.max(...bv.map(Number));
  }) || (base.includes(COVERAGE_ON) && !headAll.includes(COVERAGE_ON));
  if (lowered) out.push({ kind: 'coverage-lowered', text: `the coverage gate lowered in ${name}` });
  const rest = (ws) => ws.filter((w) => !flagOf(w) && w !== COVERAGE_ON);
  if (!out.length || !sameList(rest(base.filter((w) => !leftOut.includes(w))), rest(head))) {
    out.push({ kind: 'script-changed', text: `${name} changed in package.json` });
  }
  return out;
}

// R10b: every key of `scripts`, compared key by key. A key on one side only is `script-changed`.
function scriptFindings(basePkg, headPkg) {
  const bs = scriptsOf(basePkg);
  const hs = scriptsOf(headPkg);
  const out = [];
  for (const key of new Set([...Object.keys(bs), ...Object.keys(hs)])) {
    if (Object.hasOwn(bs, key) && Object.hasOwn(hs, key)) out.push(...judgeScript(key, bs[key], hs[key]));
    else {
      const name = /^[a-z0-9:_-]{1,40}$/.test(key) ? `the ${key} script` : 'a script';
      out.push({ kind: 'script-changed', text: `${name} changed in package.json` });
    }
  }
  return out.map((f) => ({ kind: f.kind, path: 'package.json', count: 1, text: f.text }));
}

// ---- R12: what S12 cannot judge in the engine -------------------------------------------------------------

// A path that looks like a test, a test setting or a script that runs the gate, outside R10's files (Owner
// decision 5). Read in lower case, as a disk that ignores case would (fail closed).
const TEST_FOLDERS = new Set(['test', 'tests', '__tests__', 'e2e']);
const TEST_NAMES = [/^test_.*\.py$/, /_test\.py$/, /_test\.go$/, /\.test\./, /\.spec\./, /^conftest\.py$/, /^pytest\.ini$/,
  /^tox\.ini$/, /^jest\.config\./, /^vitest\.config\./, /^karma\.conf\./, /^playwright\.config\./, /^\.nycrc/, /^\.c8rc/,
  /^\.mocharc/, /^\.coveragerc$/, /^codecov\.yml$/, /^\.npmrc$/];
function unjudged(p) {
  if (isTestFile(p)) return false;
  const lp = p.toLowerCase();
  const parts = lp.split('/');
  const base = parts[parts.length - 1];
  return parts.slice(0, -1).some((d) => TEST_FOLDERS.has(d))
    || lp.startsWith('cli/fixtures/')
    || lp === 'scripts/release-check.sh'
    || TEST_NAMES.some((re) => re.test(base))
    // Any other `cli/test…` path (not `.mjs` or `.js`, or deeper in a folder such as `cli/test-data/`).
    || lp.startsWith('cli/test');
}

const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byFinding = (a, b) => byCode(a.path, b.path) || byCode(a.kind, b.kind) || byCode(a.text, b.text);

// ---- the answer -------------------------------------------------------------------------------------------

const byTable = (a, b) => RULE_IDS.indexOf(a.id) - RULE_IDS.indexOf(b.id);

// R11: the one answer for a diff or input that cannot be read. S12 fires on it (Owner decision 3).
function unreadable(style) {
  const tests = { readable: false, style, answer: 'fired', findings: [], unknownPaths: [] };
  const hit = testRule(tests);
  return { readable: false, paths: [], hits: hit ? [hit] : [], tests };
}

// R8/R9: `{ readable, paths, hits, tests: { readable, style, answer, findings, unknownPaths } }`.
// It never throws: any error at all (a getter that throws, a bug) answers unreadable, never a pass.
export function diffRules(input) {
  let style = null;
  try {
    const { diff, repo, tags, declared, contractChange, packageJson } = plainObject(input) ? input : {};
    style = styleOf(repo);
    return judge({ diff, style, tags, declared, contractChange, packageJson });
  } catch {
    return unreadable(style);
  }
}

// The answer for inputs that can be read; throws (Unreadable, or any error) otherwise.
function judge({ diff, style, tags, declared, contractChange, packageJson }) {
  if (typeof diff !== 'string') fail();
  const inputs = readInputs({ tags, declared, contractChange });
  const files = readDiff(diff);
  const paths = [...new Set(files.flatMap((f) => [f.oldPath, f.newPath]).filter((p) => p !== null))].sort();
  // R10b reads both sides of package.json, for every repo (a side that cannot be read is never skipped).
  let pkg = null;
  if (paths.some((p) => p.toLowerCase() === 'package.json')) {
    if (!plainObject(packageJson)) fail();
    pkg = { base: readPackage(packageJson.base), head: readPackage(packageJson.head) };
  }
  // S4, S5 and Σ2 judge git's spelling and the lower case (a disk that ignores case); Σ1 judges git's spelling only.
  const both = [...new Set([...paths, ...paths.map((p) => p.toLowerCase())])];
  const autopilotFlagChanged = both.some((p) => PRODUCT_FILES.has(p));
  const caseHits = pathRules({ paths: both, tags: inputs.tags, contractChange: inputs.contractChange, autopilotFlagChanged }).filter((h) => h.id !== 'Σ1');
  const scopeHits = pathRules({ paths, tags: inputs.tags, declared: inputs.declared }).filter((h) => h.id === 'Σ1');
  // S12 (R10, R10b, R12): findings only for a known style. Then `fired` on any finding, else `unknown` for a style
  // not known or a path S12 cannot judge, else `pass`.
  const tests = { readable: true, style, answer: 'unknown', findings: [], unknownPaths: [] };
  if (style === 'node-test') {
    const found = files.flatMap(fileFindings);
    if (pkg) found.push(...scriptFindings(pkg.base, pkg.head));
    tests.findings = found.sort(byFinding);
    tests.unknownPaths = paths.filter(unjudged);
  }
  const s12 = testRule(tests);
  const hits = [...caseHits, ...scopeHits, ...(s12 ? [s12] : [])].sort(byTable);
  if (s12) tests.answer = 'fired';
  else if (style !== null && !tests.unknownPaths.length) tests.answer = 'pass';
  return { readable: true, paths, hits, tests };
}
