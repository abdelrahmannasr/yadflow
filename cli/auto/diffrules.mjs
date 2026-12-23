// EP-autopilot-run-S03 (R8, R9, R11): the diff check. It reads the text of a lane's diff (base to head), works out
// every path the diff names, and runs the path rules (S4, S5, Σ1, Σ2) over them. S12's answer rides along in
// `tests`; its findings come in T04, so for now every style answers `unknown` and nothing can pass.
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

// The diff text → [{ oldPath, newPath, added, deleted, binary, removedLines, addedLines }], one per file. Throws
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
      header: head.slice('diff --git '.length), named: null, added: false, deleted: false, binary: false, removedLines: [], addedLines: [] };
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
      while (oldLeft > 0 || newLeft > 0) {
        if (i >= lines.length) fail();
        const line = lines[i];
        const sign = line[0];
        if (sign === ' ' && oldLeft > 0 && newLeft > 0) { oldLeft -= 1; newLeft -= 1; }
        else if (sign === '-' && oldLeft > 0) { oldLeft -= 1; file.removedLines.push(line.slice(1)); }
        else if (sign === '+' && newLeft > 0) { newLeft -= 1; file.addedLines.push(line.slice(1)); }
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
    removedLines: file.removedLines, addedLines: file.addedLines };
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

// The text of `package.json` on one side, parsed: it must be a JSON object.
function readPackage(textOf) {
  if (typeof textOf !== 'string') fail();
  let v;
  try { v = JSON.parse(textOf); } catch { fail(); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail();
  return v;
}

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
  // R10b reads both sides of package.json; T03 only checks that they can be read.
  if (paths.some((p) => p.toLowerCase() === 'package.json')) {
    if (!plainObject(packageJson)) fail();
    readPackage(packageJson.base);
    readPackage(packageJson.head);
  }
  // S4, S5 and Σ2 judge git's spelling and the lower case (a disk that ignores case); Σ1 judges git's spelling only.
  const both = [...new Set([...paths, ...paths.map((p) => p.toLowerCase())])];
  const autopilotFlagChanged = both.some((p) => PRODUCT_FILES.has(p));
  const caseHits = pathRules({ paths: both, tags: inputs.tags, contractChange: inputs.contractChange, autopilotFlagChanged }).filter((h) => h.id !== 'Σ1');
  const scopeHits = pathRules({ paths, tags: inputs.tags, declared: inputs.declared }).filter((h) => h.id === 'Σ1');
  // S12's findings come in T04: until then the answer is `unknown` for every style, never `pass`.
  const tests = { readable: true, style, answer: 'unknown', findings: [], unknownPaths: [] };
  const s12 = testRule(tests);
  const hits = [...caseHits, ...scopeHits, ...(s12 ? [s12] : [])].sort(byTable);
  if (s12) tests.answer = 'fired';
  return { readable: true, paths, hits, tests };
}
