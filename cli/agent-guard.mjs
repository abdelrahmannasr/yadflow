// The agent guard (E158): a hook that runs before an AI agent's shell command, in Claude Code (`PreToolUse`,
// matcher `Bash`) and Cursor (`beforeShellExecution`), and refuses four kinds of command:
//   - a yad command only the person may run (`classify` in cli/agent-rules.mjs says `human-only`: an
//     approval, a gate comment or advance or reopen, a commit past the ledger guard);
//   - approving or merging a PR/MR on the platform (`gh pr review --approve`, `gh pr merge`, `glab mr approve`,
//     `glab mr merge` or `accept`, or the same through `gh api`/`glab api` and GraphQL): the person's, even
//     when the agent's login could;
//   - a force push (`git push --force`, `-f`, `--force-with-lease`, `--force-if-includes`, `--mirror`, a `+`
//     refspec);
//   - skipping the git hooks, the ledger guard's door (`git commit --no-verify` or `-n`, `YAD_HOOK_DISABLE=…`,
//     `git -c core.hooksPath=…`, `git config core.hooksPath <path>`): the person's, through `yad commit --manual`.
// The refusal says what to do instead: ask the person to run it themselves (`! <command>` in Claude Code).
//
// A SPEED BUMP, NOT PROOF. It reads the command line the agent sends, so a command hidden in a script, an
// alias, or an `eval` of a value known only when the line runs is not seen; Codex has no hooks at all. What proves an approval is the platform (and CI's
// ledger guard). The rules in AGENTS.md are what the agent follows; this catches the plain mistake.
//
// FAIL-OPEN, like the ledger guard: a payload it cannot read, or no command in it, is allowed.
import fs from 'node:fs';
import path from 'node:path';
import { streamGuard, zshDiffers } from './guard-stream.mjs';
import { fileURLToPath } from 'node:url';
import { classify, readAllowList } from './agent-rules.mjs';
import { VALUE_FLAGS, LIST_FLAGS } from './argv-flags.mjs';
import { PROJECT_FILES } from './manifest.mjs';
import { SELF_NAMES, commandStops, isSecretFile, maskTrigger, pathRules, ruleById } from './auto/stops.mjs';

// A heredoc's `<<` and its end word: bare (`EOF`), quoted (`'EOF'`, `"EOF"`, `E"OF"`) or escaped (`\EOF`). Any
// quote or `\` in the word makes the text plain text, as bash reads it: nothing in it runs. The word is every
// character the shell reads as one word (#492): anything but a space, a tab, a newline or `; & | ( ) < >` — so
// `EOF#`, `EOF+` and a CR (`EOF\r`, from a line written with CRLF) are part of it. Sticky, matched in place
// (`heredocAt`): slicing the rest of the line for each `<<` made a long line take quadratic time.
const HEREDOC = /<<(-?)[ \t]*((?:\\.|'[^'\n]*'|"[^"\n]*"|[^ \t\n;&|()<>'"\\])+)/y;
// An end word holding `$` or a backtick is read as no heredoc (#492 review): inside `bash -c "…"` the outer shell
// expands it first (`EOF$x` becomes `EOF`), so where it ends cannot be known here, and the lines after it are
// judged as commands instead.
// It is still a redirect (`<<"E$x" gh pr merge 1` runs gh), so the `<<word` is read past either way: only no
// heredoc is recorded for it (`expands`).
const heredocAt = (line, i) => { HEREDOC.lastIndex = i; const m = HEREDOC.exec(line); if (m) m.expands = /[$`]/.test(m[2]); return m; };

// A `$'…'` string from `from` (just past `$'`): its text with the escapes bash applies, and the index of its closing
// quote (or the end). `\'` is a quote in it, so it does not end the string.
const ANSI = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' };
function ansiC(line, from) {
  let text = '';
  let i = from;
  for (; i < line.length && line[i] !== "'"; i++) {
    if (line[i] !== '\\' || i + 1 >= line.length) { text += line[i]; continue; }
    const c = line[i + 1];
    let m;
    if (c in ANSI) { text += ANSI[c]; i++; } else if ((m = /^x([0-9A-Fa-f]{1,2})/.exec(line.slice(i + 1, i + 4)))) { text += String.fromCharCode(parseInt(m[1], 16)); i += m[0].length; } else if ((m = /^[0-7]{1,3}/.exec(line.slice(i + 1, i + 4)))) { text += String.fromCharCode(parseInt(m[0], 8)); i += m[0].length; } else if ((m = /^u([0-9A-Fa-f]{1,4})/.exec(line.slice(i + 1, i + 6)))) { text += String.fromCharCode(parseInt(m[1], 16)); i += m[0].length; } else { text += `\\${c}`; i++; }
  }
  return { text, end: i };
}

// Where each line of `text` starts, by its exact text and by its text with leading tabs removed (`<<-`), so a
// heredoc's end line is found by a binary search, not by scanning on: a line of many heredocs with different
// end words is read in near-linear time (#492). `endAfter` gives the index just past the first line at or
// after `at` that reads `word`, or -1.
function lineIndex(text) {
  const exact = new Map(), stripped = new Map();
  for (let at = 0; at <= text.length;) {
    const eol = text.indexOf('\n', at);
    const t = text.slice(at, eol < 0 ? text.length : eol);
    for (const [map, k] of [[exact, t], [stripped, t.replace(/^\t+/, '')]]) { const list = map.get(k); if (list) list.push(at); else map.set(k, [at]); }
    at = eol < 0 ? text.length + 1 : eol + 1;
  }
  return {
    endAfter(word, tabs, at) {
      const list = (tabs ? stripped : exact).get(word);
      if (!list) return -1;
      let lo = 0, hi = list.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] < at) lo = mid + 1; else hi = mid; }
      if (lo === list.length) return -1;
      const eol = text.indexOf('\n', list[lo]);
      return eol < 0 ? text.length + 1 : eol + 1;
    },
  };
}
const heredocOf = (m) => ({ word: m[2].replace(/\\(.)|['"]/g, '$1'), tabs: m[1] === '-', quoted: /['"\\]/.test(m[2]) });

// One command line split into its simple commands: on `;`, `&`, `&&`, `||`, `|` and newlines, outside
// quotes. Each part is a list of words, with quotes removed and `\` escapes applied. Read as the shell reads it
// in the ways an agent's commands use most: a `\` at the end of a line joins the next line on, a `#` that
// starts a word begins a comment, and the body of a heredoc (`cat > notes.md <<EOF` … `EOF`) is text fed to a
// command, never commands. A `<<` whose end line never comes (an arithmetic shift, `$((1<<2))`) is not a
// heredoc: nothing after it is skipped. `<<<` is a here-string, one word of text. A command substitution
// (`$(…)` or backticks, outside single quotes) stays inside its word, and its text is also kept in
// `parts.subs`, so the caller judges the command it runs: `r=$(yad gate approve …)` runs an approval. Quotes
// inside it are its own (`"$(cat <<'EOF' … EOF)"` holds any `"` in the heredoc's text).
// `mode` picks the reading where bash and zsh decide by context the reader does not track (#492): `literalExpanding`
// reads an end word holding `$` or a backtick as a heredoc ending at that literal word (else: no heredoc), and
// `hashAfterParen` reads a `#` right after `(` or `)` as a comment (else: text). agentGuardDecision judges both.
// Which shell's redirect reading this is (#518): 'bash' or 'zsh', or '' for main's. Its own field, never the `$(…)`
// end rule (`mode.ends`): judgeReadings crosses the two, so main's redirect reading runs under every end rule.
const shellOf = (mode) => mode?.redir ?? '';
export function shellParts(rawLine, mode = {}) {
  // The private-use characters that shield quoted braces (below) cannot come from the line itself: a typed one
  // would turn into a real `{` when a carried command is re-read (`bash -c "gh pr {merge,\uE000} 5"`).
  const line = rawLine.replace(/[\uE000-\uE002]/g, '\uFFFD');
  const parts = [];
  // Not enumerable: `parts` reads as the plain list of parts it always was. `bodies` and `herestrings` (#495) are
  // the text a part's heredocs and here-strings feed it, by part index: a shell reading them runs them.
  Object.defineProperty(parts, 'subs', { value: [] });
  Object.defineProperty(parts, 'bodies', { value: [] });
  Object.defineProperty(parts, 'herestrings', { value: [] });
  let words = [];
  let word = '';
  let inWord = false;
  let quote = null;
  const heredocs = [];
  // A redirect's target is not a word of the command (#495): `gh >x pr merge 5` runs `gh pr merge 5`.
  let dropWord = false;
  let hereString = false;
  // Which words hold an unquoted `{` (#495): only those are brace-expanded, as the shell does — quoted JSON is not.
  Object.defineProperty(parts, 'braced', { value: [] });
  // Which parts read the previous part's output through a pipe (`|`, `|&`), by index.
  Object.defineProperty(parts, 'piped', { value: new Set() });
  // Words whose backslashes in double quotes the shell keeps (#498), by part: their kept spelling.
  Object.defineProperty(parts, 'posix', { value: [] });
  let partPosix = null;
  // Text that reaches a shell (#498, rows 1, 2, 8), by part: `procsubs` (a `<(…)`, `>(…)` or zsh `=(…)`, with the
  // words before it and its inner parts), `subst` (each word's `$(…)` and backtick spans, for the words their
  // printed text makes), `writes` (`>`, `>>` targets) and `reads` (`<` targets).
  Object.defineProperty(parts, 'procsubs', { value: [] });
  Object.defineProperty(parts, 'subst', { value: [] });
  Object.defineProperty(parts, 'writes', { value: [] });
  Object.defineProperty(parts, 'reads', { value: [] });
  Object.defineProperty(parts, 'pipedWrites', { value: [] });
  Object.defineProperty(parts, 'groups', { value: [] });
  // R11 (EP-autopilot-run-S02): every file a redirect on the line writes, whatever its fd, a word built at run time
  // included (`2> f`, `> "$(git rev-parse --git-dir)/hooks/x"`, `( … ) > f`), for the S5 test in a run only.
  Object.defineProperty(parts, 'redirectWrites', { value: [] });
  const braceGroups = [];
  let closedGroup = null;
  let partSubst = null;
  const wordSubs = [];
  let partWrites = null;
  let partReads = null;
  // The redirect whose target is the next word: `{op, fd}`, and the one before it when that one's target is
  // still to come (`bash < <(…)`: the process substitution is the target of a `<`).
  let redirect = null;
  let redirectBefore = null;
  // One entry per open `(`: `{proc, cases}`, `proc` set for a process substitution; `cases` counts the `case`
  // commands open inside it, whose pattern `)` closes nothing (#498 review: `bash <(case x in x) …;; esac)`).
  const parens = [];
  // The process substitution just closed, while the command it belongs to goes on (`bash < <(a) < <(b)`).
  let afterProc = null;
  const wordKeep = [];
  let orAt = -1;
  let realMarks = null;
  let wordBraced = false;
  // A word with no quote or escape in it: only such a `case` or `esac` is the reserved word.
  let wordPlain = true;
  // The word after a bare `>&` (#498 review): `>&f` and `>& f` write the file f, as `&>f` does. The word stays a
  // word of the command, as main reads it.
  let afterDup = null;
  let partBraced = null;
  const endWord = () => {
    if (inWord) {
      // A here-string is the command's input, not one of its words (`x=<<<1 git commit …` runs git).
      // The kept spelling is built in one pass (#498 review: a rebuild per backslash was quadratic).
      let kept = null;
      if (wordKeep.length) {
        kept = '';
        let from = 0;
        for (const at of wordKeep) { kept += `${word.slice(from, at)}\\`; from = at; }
        kept = unshieldBraces(kept + word.slice(from));
      }
      const subs = wordSubs.length ? { word, subs: wordSubs.slice() } : null;
      if (hereString) {
        parts.herestrings.push({ part: parts.length, text: unshieldBraces(word), subst: subs });
        // A shell fed the here-string reads the kept backslashes too (#498 review).
        if (kept !== null) parts.herestrings.push({ part: parts.length, text: kept });
      } else if (!dropWord) {
        words.push(unshieldBraces(word));
        const top = parens.at(-1);
        if (top && wordPlain && (words.length === 1 || CASE_LEAD.has(words[words.length - 2]))) {
          const wd = words[words.length - 1];
          // `esac` only as a command's first word: after `then` it may be an argument (`echo then esac`).
          if (wd === 'case') top.cases++; else if (wd === 'esac' && top.cases && words.length === 1) top.cases--;
        }
        if (afterDup?.write) {
          const wd = words[words.length - 1];
          if (!/[$`]/.test(word) && !DEVICE.test(wd)) (partWrites ??= []).push({ target: wd, append: false });
          if (!DEVICE.test(wd)) parts.redirectWrites.push(wd);
        }
        if (wordBraced) (partBraced ??= new Map()).set(words.length - 1, word);
        if (kept !== null) (partPosix ??= new Map()).set(words.length - 1, kept);
        if (subs) (partSubst ??= new Map()).set(words.length - 1, subs);
      } else if (redirect && !/[$`]/.test(word)) {
        // A redirect's target (#498, row 8): a file written (only by the output a shell would write, fd 1) or read.
        const target = unshieldBraces(word);
        if (!DEVICE.test(target)) {
          if (redirect.op === '<') (partReads ??= []).push(target);
          else if (redirect.op !== '<>' && (redirect.fd === '' || redirect.fd === '1')) (partWrites ??= []).push({ target, append: redirect.op.endsWith('>>') });
          if (redirect.op !== '<') parts.redirectWrites.push(target);
        }
      } else if (redirect && redirect.op !== '<') {
        parts.redirectWrites.push(word);
      }
    }
    wordBraced = false;
    wordKeep.length = 0;
    wordSubs.length = 0;
    wordPlain = true;
    if (inWord) afterDup = null;
    // Reset only once the target (or the here-string) was read: a space before it ends no word.
    if (inWord) { dropWord = false; hereString = false; redirect = null; redirectBefore = null; }
    word = ''; inWord = false;
  };
  const endPart = () => {
    endWord(); dropWord = false; hereString = false; redirect = null; redirectBefore = null;
    afterDup = null;
    if (words[0] === '{') braceGroups.push(parts.length);
    if (words[0] === '}' && braceGroups.length) {
      // A copy: main's own `parts.writes` holds `partWrites`, and the group's list must never change it (#532 review 1).
      parts.groups.push({ from: braceGroups.pop(), to: parts.length, writes: [...(partWrites ?? [])], brace: true });
    }
    if (words.length) { parts.braced.push(partBraced); parts.posix.push(partPosix); parts.subst.push(partSubst); parts.writes.push(partWrites); parts.reads.push(partReads); parts.push(words); }
    // A redirect alone after a pipe: zsh writes what it is piped to the file (`echo … | > f`), as `cat > f` would.
    else if (partWrites && parts.length && parts.piped.has(parts.length)) parts.pipedWrites.push({ after: parts.length - 1, writes: partWrites });
    // Only the redirect-only part straight after a `( … )` writes that subshell's output (`( … ) > f`); any later
    // part is another command, so the record is cleared at every part's end (#532 review 1).
    if (!words.length && partWrites && closedGroup) closedGroup.writes.push(...partWrites);
    closedGroup = null;
    words = []; partBraced = null; partPosix = null; partSubst = null; partWrites = null; partReads = null;
  };
  // Where the heredocs opened on this line end: the index just past the last one's end line, or -1 when an end
  // line never comes. The text of one whose end word is not quoted (`<<EOF`, not `<<'EOF'`) still runs its
  // `$(…)` and backticks, so those go to `parts.subs`.
  // The end line must match exactly: `EOF\r` ends only a heredoc whose word is `EOF\r`, as in bash and zsh (a
  // shell that drops CRs is the other reading, judged by agentGuardDecision). A heredoc whose end line never
  // comes is ended by the shell at the end of the input, and an unquoted one still runs its `$(…)` there: those
  // are judged too, as the rest of the line is also read as commands.
  let index = null;
  let restFrom = -1;
  let restBody = false;
  const heredocsEnd = (from) => {
    index ??= lineIndex(line);
    let at = from;
    const bodies = [];
    for (const h of heredocs) {
      const start = at;
      const next = index.endAfter(h.word, h.tabs, at);
      if (next >= 0) parts.bodies.push({ part: h.part, text: line.slice(start, line.lastIndexOf('\n', next - 2) + 1 || start) });
      if (next < 0) {
        // `bash+` (#516): its text is the rest of the input, what a `cat` of it prints, as in
        // `eval "$(cat <<'E'⏎git p)ush -f"`, where bash 3.2 ends the `$(…)` at the `)` and runs `git p` joined to
        // `ush -f`. Only in that reading: in the others, a text here kept the `$(…)` from being judged as commands.
        // Once, as below: each later heredoc's text is inside it (one per heredoc was quadratic, review round 3).
        if (mode.ends === 'bash+' && !restBody) { restBody = true; parts.bodies.push({ part: h.part, text: line.slice(start) }); }
        // Once is enough: a later heredoc that never ends starts further on, inside text already judged.
        if (restFrom < 0 && heredocs.some((x) => !x.quoted)) { restFrom = from; const subs = substitutionsIn(line.slice(from), mode); if (subs.tooComplex) parts.tooComplex = true; for (const x of subs) parts.subs.push(x); }
        return -1;
      }
      if (!h.quoted) bodies.push(line.slice(start, line.lastIndexOf('\n', next - 2) + 1 || start));
      at = next;
    }
    // A loop, not a spread: a body of 124,000 `$(` overflowed the stack with `push(...)` (#492 review).
    for (const body of bodies) { const subs = substitutionsIn(body, mode); if (subs.tooComplex) parts.tooComplex = true; for (const x of subs) parts.subs.push(x); }
    return at;
  };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    // A command substitution, unquoted or in double quotes (single quotes keep it as text).
    if (quote !== '\'' && ((ch === '$' && line[i + 1] === '(') || ch === '`')) {
      const end = ch === '`' ? backtickEnd(line, i + 1) : substitutionEnd(line, i + 2, () => (index ??= lineIndex(line)), mode);
      // Past the budget for `case` words or the deadline (#498): refused, not read on.
      if (end < 0) { parts.tooComplex = true; break; }
      const subText = ch === '`' ? line.slice(i + 1, end).replace(/\\`/g, '`') : line.slice(i + 2, end);
      parts.subs.push(subText);
      // A `case` in it: its `x)` closes no `$(` to the shell (#495), so the text up to the line's last `)` is
      // judged too. Only refuses more.
      // The marks are found once per line, so this costs no scan per `$(` (#498 review: it was quadratic).
      if (ch === '$' && markWithin((realMarks ??= marksOf(line)).cases, i + 2, end)) {
        const eol = firstAtOrAfter(realMarks.newlines, i);
        const stop = eol < 0 ? line.length : eol;
        const last = line.lastIndexOf(')', stop - 1);
        if (last > end) parts.subs.push(line.slice(i + 2, last));
      }
      // Where it sits in the word, for the words its printed text makes (#498, row 2).
      wordSubs.push({ at: word.length, len: end + 1 - i, text: subText, quoted: quote === '"' });
      word += line.slice(i, end + 1); inWord = true;
      i = end;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"' && line[i + 1] === '\n') i++;
      else if (ch === '\\' && quote === '"' && i + 1 < line.length) {
        // In double quotes the shell keeps the backslash unless `$`, a backtick, `"`, `\\` or a newline follows
        // (#498): a line re-read by `bash -c` or `eval` sees it. Kept as an extra spelling of the word.
        if (!'$`"\\\n'.includes(line[i + 1])) wordKeep.push(word.length);
        word += shieldBrace(line[++i]);
      }
      else word += shieldBrace(ch);
      continue;
    }
    // `$'…'` is read with its escapes (`\'` is a quote in it, #495); `$"…"` is a double-quoted string.
    if (ch === '$' && line[i + 1] === '\'') { wordPlain = false; const r = ansiC(line, i + 2); word += [...r.text].map(shieldBrace).join(''); inWord = true; i = r.end; continue; }
    if (ch === '$' && line[i + 1] === '"') { continue; }
    if (ch === '\'' || ch === '"') { quote = ch; inWord = true; wordPlain = false; continue; }
    if (ch === '\\' && line[i + 1] === '\n') { i++; continue; }
    // `\` + CR + LF is NOT a line join: bash and zsh read an escaped CR, then run the next line as its own
    // command. So it falls through to the escape below (the CR is a character of the word), and the LF ends the part.
    if (ch === '\\' && i + 1 < line.length) { word += shieldBrace(line[++i]); inWord = true; wordPlain = false; continue; }
    // A `#` starts a comment only where a word starts after a space, a tab, a newline, `;`, `&` or `|` (or at the
    // start): right after `(` or `)` it is text to zsh's globs and to bash's `[[ =~ ]]` (#492 review).
    if (ch === '#' && !inWord && (i === 0 || (mode.hashAfterParen ? /[ \t\n;&|()]/ : /[ \t\n;&|]/).test(line[i - 1])) && !(mode.hashAfterBar && line[i - 1] === '|')) { while (i + 1 < line.length && line[i + 1] !== '\n') i++; continue; }
    if (ch === '<' && line[i + 1] === '<' && line[i + 2] === '<') { endWord(); hereString = true; i += 2; continue; }
    if (ch === '<' && line[i + 1] === '<') {
      // A heredoc: its delimiter, bare or quoted, with `<<-` stripping leading tabs from the lines.
      const m = heredocAt(line, i);
      if (m) { if (!m.expands || mode.literalExpanding) heredocs.push({ ...heredocOf(m), part: parts.length }); endWord(); i += m[0].length - 1; continue; }
    }
    if (ch === '\n' && heredocs.length) {
      endPart();
      const at = heredocsEnd(i + 1);
      heredocs.length = 0;
      // No end line: not a heredoc after all, so the next lines are read as commands.
      if (at >= 0) i = at - 1 - 1;
      continue;
    }
    // A redirect (#495): `[n]>`, `>>`, `>|`, `&>`, `&>>`, `<`, `<>`, `[n]>&n`, `[n]<&n`, `>&-`. Its operator and its
    // target are not words of the command, and the `&` in it splits nothing (`git push origin main 2>&1 --force`
    // pushes with --force). A `(` right after it is a process substitution: the part break below reads it.
    // zsh's numeric glob (`<->`, `<1-9>`) is one word, not two redirects (#495 review): judged both ways.
    if (mode.numericGlob && ch === '<') {
      const g = /^<[0-9]*-[0-9]*>/.exec(line.slice(i, i + 24));
      if (g) { word += g[0]; inWord = true; i += g[0].length - 1; continue; }
    }
    if ((ch === '>' || ch === '<') || (ch === '&' && line[i + 1] === '>')) {
      let fd = '';
      if (inWord && /^[0-9]+$/.test(word)) { fd = word; word = ''; inWord = false; wordKeep.length = 0; wordSubs.length = 0; } else endWord();
      let j = i + (ch === '&' ? 2 : 1);
      if (line[j] === '>' || line[j] === '|' || (ch === '<' && line[j] === '>')) j++;
      // #518: zsh's `>!`, `>>!`, `&>!`, `&>>!` and `>>|` write the file, as `>|` does (the `!` or `|` is the operator's).
      // After `>|` or `&>|` a `!` is the target's (zsh writes the file `!`), not the operator's (review 1).
      if (shellOf(mode) === 'zsh' && ch !== '<' && ((line[j] === '!' && line[j - 1] !== '|') || (line[j] === '|' && line[j - 1] === '>'))) j++;
      // `>&n` and `>&-` copy or close a file descriptor, read as before; a bare `>&` before a word writes it.
      if (line[j] === '&') {
        j++;
        // #518: how bash 3.2 and zsh read the word after `>&` / `<&` (blanks allowed before it), each in its own mode;
        // main's reading below stays as it was. Both: digits alone copy a descriptor.
        //   bash: an unquoted `-` closes it, and what follows is a word of the command (`>&--n` and `>& --n` pass
        //         `-n`; `>&--{n,x}` passes `-n -x`); digits and `-` move one; any other word after `>&` is a file
        //         written, as `&>` writes it (`>&1--n`, `>&p`).
        //   zsh:  `-` alone closes, `p` alone is the coprocess; any other word after `>&` is a file written, the whole
        //         word (`>&--n` writes `--n`, `>&1-` writes `1-`); `>&|` and `>&!` write the next word, as `&>|` does.
        const shell = shellOf(mode);
        if (shell) {
          const into = ch !== '<';
          if (shell === 'zsh' && into && (line[j] === '|' || line[j] === '!')) {
            redirectBefore = dropWord ? redirect : null;
            redirect = { op: '>', fd: fd || '1' };
            dropWord = true;
            i = j;
            continue;
          }
          let k = j;
          while (line[k] === ' ' || line[k] === '\t') k++;
          const ends = (at) => at >= line.length || /[\s;&|<>()]/.test(line[at]);
          const digits = /^[0-9]*/.exec(line.slice(k, k + 24))[0];
          if (k < line.length && !ends(k)) {
            if (digits && ends(k + digits.length)) { i = k + digits.length - 1; continue; }
            if (shell === 'bash' && digits && line[k + digits.length] === '-' && ends(k + digits.length + 1)) { i = k + digits.length; continue; }
            if (line[k] === '-' && (shell === 'bash' || ends(k + 1))) {
              // bash reads the `-` as a token of its own, so a `#` right after it starts a comment (review 1).
              if (shell === 'bash' && line[k + 1] === '#') { i = k + 1; while (i + 1 < line.length && line[i + 1] !== '\n') i++; continue; }
              i = k;
              continue;
            }
            if (shell === 'zsh' && line[k] === 'p' && ends(k + 1)) { i = k; continue; }
            redirectBefore = dropWord ? redirect : null;
            redirect = { op: into ? '>' : '<', fd: into ? (fd || '1') : fd };
            dropWord = true;
            i = k - 1;
            continue;
          }
        }
        const from = j;
        while (j < line.length && /[0-9-]/.test(line[j])) j++;
        if (j === from) afterDup = { write: ch !== '<' && (fd === '' || fd === '1') };
        i = j - 1;
        continue;
      }
      redirectBefore = dropWord ? redirect : null;
      redirect = { op: line.slice(i, j).replace(/[|!]/g, ''), fd: ch === '&' ? '1' : fd };
      dropWord = true;
      i = j - 1;
      continue;
    }
    // `(` and `)` end a part too (#492): `<(cmd)`, `>(cmd)`, `f(){ cmd; }` and `case x in x) cmd;;` run `cmd`.
    if (ch === '\n' || ch === ';' || ch === '&' || ch === '|' || ch === '(' || ch === ')') {
      const prevProc = afterProc;
      afterProc = null;
      if (ch === '(') {
        // A process substitution (#498, row 1): `<(…)` or `>(…)` (the `<` read as a redirect just before), or
        // zsh's `=(…)` (a word that is just `=`). The words before it are its owner's (with those before an
        // earlier one the same command holds), and the word it makes stands at `position` (the `=` word
        // itself, which stays a word of the part as written).
        const zshEq = inWord && word === '=' && !wordSubs.length;
        const isProc = zshEq || (dropWord && redirect && (line[i - 1] === '<' || line[i - 1] === '>'));
        // Carried only while short: a shell's script word comes before its first few words end (a carry with no
        // bound grew with every `<(…)` on a long line, #498 review).
        // Past the bound, the first owner's first words are kept and the substitution is judged whenever they
        // start a shell (`maybe`): only refuses more.
        const carry = prevProc && prevProc.owner.length + words.length < 64;
        const owner = !isProc ? null : carry ? [...prevProc.owner, ...(prevProc.viaStdin ? [] : ['\0']), ...words] : prevProc ? prevProc.owner.slice(0, 64) : words.slice();
        const viaStdin = !zshEq && redirectBefore?.op === '<';
        endPart();
        parens.push({ from: parts.length, proc: owner && owner.length ? { owner, position: owner.length, viaStdin, maybe: !!prevProc && !carry, sourceFrom: i + 1, from: parts.length } : null, cases: 0 });
        continue;
      }
      endPart();
      if (ch === ')' && !parens.at(-1)?.cases) {
        const top = parens.pop();
        const p = top?.proc;
        if (top && !p) { closedGroup = { from: top.from, to: parts.length, writes: [] }; parts.groups.push(closedGroup); }
        // A held `)` before already recorded this substitution: its record now runs to this, the real close.
        if (p && top.held) { top.held.to = parts.length; top.held.text = line.slice(p.sourceFrom, i); afterProc = p; } else if (p) { parts.procsubs.push({ ...p, to: parts.length, text: line.slice(p.sourceFrom, i) }); afterProc = p; }
        // A redirect-only part straight after it is its command's (`cat <(…) > f`): kept in `after`, which only the
        // output pass reads (#532 review 2).
        const rec = p && (top.held ?? parts.procsubs.at(-1));
        if (rec) closedGroup = { writes: (rec.after ??= []) };
      } else if (ch === ')' && parens.at(-1)?.held) {
        // One record per substitution, run on to each later held `)` (#498 review: a `case` the reader took
        // for the reserved word may hold every one).
        parens.at(-1).held.to = parts.length;
      } else if (ch === ')' && parens.at(-1)?.proc) {
        // A `)` read as a `case` pattern's: it may close the process substitution after all (a `case` the reader
        // took for the reserved word), so that reading is judged too.
        const rec = { ...parens.at(-1).proc, to: parts.length };
        parts.procsubs.push(rec);
        parens.at(-1).held = rec;
      }
      if (ch === '|') {
        // The second `|` of `||` is known by where the first one was, not by the raw text before it (`\||bash`).
        if (line[i + 1] === '|' && orAt !== i) orAt = i + 1;
        else if (orAt !== i) parts.piped.add(parts.length);
      }
      continue;
    }
    // A CR is a character of the word, as bash and zsh read it (#492): `x\r#` is one word, so its `#` starts no
    // comment. A shell that drops CRs is the other reading, judged by agentGuardDecision.
    if (ch === ' ' || ch === '\t') { endWord(); continue; }
    if (ch === '{') wordBraced = true;
    word += ch; inWord = true;
  }
  endPart();
  return parts;
}

// Where the word `case` and each newline stand in a line, in order: found once per line, so each `$(` asks by a
// binary search whether its text holds a `case`, never by a scan (a scan per `$(` was quadratic, #498 review).
function marksOf(line) {
  const cases = [], newlines = [];
  for (const m of line.matchAll(/\bcase\b|\n/g)) (m[0] === '\n' ? newlines : cases).push(m.index);
  return { cases, newlines };
}
// The first index in `sorted` at or after `from`, or -1.
function firstAtOrAfter(sorted, from) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < from) lo = mid + 1; else hi = mid; }
  return lo < sorted.length ? sorted[lo] : -1;
}
function markWithin(marks, from, to) {
  const at = firstAtOrAfter(marks, from);
  return at >= 0 && at < to;
}

// Where the `$(` whose text starts at `from` closes: the index of its `)`, or the end of the line when it never
// closes. Quotes, nested `(…)` and a heredoc's text inside it are its own, so a `)` in them does not close it.
// `getIndex` gives the line index of `line`, built once per text and shared by every `$(` in it (#492 review: one
// per call made many `$(…)` holding heredocs take quadratic time).
function substitutionEnd(line, from, getIndex, mode = {}) {
  let depth = 1;
  let quote = null;
  const heredocs = [];
  // `mode.ends` (#498), the end rule of the whole reading. Unset: main's. `bash`: `$'…'` is skipped with its
  // escapes (`\'` does not end it), a `#` comment and backticks are skipped, and a `case` is text, as bash 3.2
  // reads them. `zsh`: `$'…'` and comments the same, and a `case <word> in` makes its `x)` patterns close
  // nothing, as zsh reads them. Each is a reading of its own, never mixed in one.
  // `bash+` and `zsh+` (#516) add the rarer forms each shell takes, as readings beside `bash` and `zsh`, so main's
  // readings stay as they were and a line is only ever refused more: `bash+` reads a heredoc's text as code;
  // `zsh+` takes a `case` word in backticks, a comment or `;` before `in`, `case x { … }`, and `esac` in more spots.
  const shell = mode.ends?.replace('+', '');
  const rare = !!mode.ends?.endsWith('+');
  const ansi = shell === 'bash' || shell === 'zsh';
  // One entry per open `case`, and (`zsh+`) per `{ … }` group opened inside one; `at` is the depth of the
  // innermost `case`, whose `x)` patterns close nothing.
  const cases = [];
  // `mode.until`: scan no further (a bound on a `case` word).
  const stop = Math.min(line.length, mode.until ?? Infinity);
  for (let i = from; i < stop; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"') i++;
      continue;
    }
    if (ch === '\\') { i++; continue; }
    if (ansi && ch === '$' && line[i + 1] === '\'') {
      let j = i + 2;
      while (j < stop && line[j] !== '\'') j += line[j] === '\\' ? 2 : 1;
      i = j;
      continue;
    }
    // Both shells read a `#` that starts a word as a comment to the end of the line: a `)` in it closes nothing
    // (#498 review round 6). Not `$#`, `${#x}` or `16#ff`, where it starts no word. bash 3.2 starts one only after
    // a blank or a newline (`;#` is no comment to it); zsh after `;`, `&`, `|`, `(` and `)` too (round 7).
    if (ansi && ch === '#' && (i === from || (shell === 'bash' ? /[ \t\n]/ : /[\s;&|()]/).test(line[i - 1]))) {
      const nl = line.indexOf('\n', i);
      if (nl < 0 || nl >= stop) return line.length;
      i = nl - 1;
      continue;
    }
    // bash 3.2 reads backticks inside `$(…)` as nested: a `)` in them closes nothing (zsh does not).
    if (shell === 'bash' && ch === '`') { i = backtickEnd(line, i + 1); continue; }
    if (shell === 'zsh' && (ch === 'c' || ch === 'e' || (rare && (ch === '{' || ch === '}'))) && (i === from || /[\s;&|(]/.test(line[i - 1]) || (rare && line[i - 1] === ')' && ch !== 'c' && ch !== 'e'))) {
      const top = cases[cases.length - 1];
      if (ch === 'c' && line.startsWith('case', i)) {
        const at = caseInEnd(line, i, getIndex, rare);
        // What a `case` word costs is charged to one budget per reading: past it, the command is refused.
        if ((caseLeft.n -= caseScanned) < 0 || Date.now() > deadline) return -2;
        if (at >= 0) { cases.push({ at: depth, braces: line[at - 1] === '{' }); i = at - 1; continue; }
      }
      // `esac` ends a case only where a command starts: `echo esac` is a word (#498 review). `zsh+`: also right
      // after `}`, `esac`, `]]`, `!` or the case's `in` (#516).
      if (ch === 'e' && top && !top.group && /^esac(?![^\s;&|()<>])/.test(line.slice(i, i + 5)) && (rare ? zshReservedAt : commandStart)(line, i, from)) { cases.pop(); i += 3; continue; }
      if (rare && top && /^.(?![^\s;&|()<>])/.test(line.slice(i, i + 2))) {
        // zsh reads a `}` word as the end of the open `{` anywhere, `echo }` too (#516); a `{` opens a group only
        // where a command starts, and its `}` is never read as the end of the case.
        if (ch === '}' && (top.group || top.braces)) { cases.pop(); continue; }
        if (ch === '{' && zshReservedAt(line, i, from)) { cases.push({ at: top.at, group: true }); continue; }
      }
    }
    if (ch === '\'' || ch === '"') { quote = ch; continue; }
    // `bash+`: bash 3.2 reads a heredoc's text inside `$(…)` as code (#516), so a `)` or a quote in it counts.
    if (ch === '<' && line[i + 1] === '<' && line[i + 2] !== '<' && mode.ends !== 'bash+') {
      const m = heredocAt(line, i);
      if (m) { if (!m.expands || mode.literalExpanding) heredocs.push(heredocOf(m)); i += m[0].length - 1; continue; }
    }
    if (ch === '\n' && heredocs.length) {
      // Skip each heredoc's text to its end line; one that never ends is not a heredoc.
      const index = getIndex();
      let at = i + 1;
      let found = true;
      for (const h of heredocs) {
        const next = index.endAfter(h.word, h.tabs, at);
        if (next < 0) { found = false; break; }
        at = next;
      }
      heredocs.length = 0;
      if (found) i = at - 2;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')' && cases.length && depth === cases[cases.length - 1].at) continue;
    else if (ch === ')' && --depth === 0) return i;
  }
  return line.length;
}

// After the `case` at `i`, the index just past its `in`, or -1 (#498 review): the word between may be quoted,
// escaped, a `$(…)` or a `${…}`, and `in` may follow a newline.
const CASE_WORD = 4096;
// How far the last caseInEnd scanned, charged by its caller to one budget per reading.
let caseScanned = 0;
function caseInEnd(line, i, getIndex, rare = false) {
  const limit = Math.min(line.length, i + CASE_WORD);
  let j = i + 4;
  const done = (at) => { caseScanned = Math.min(Math.max(j, i + 4), limit) - i; return at; };
  if (line[j] !== ' ' && line[j] !== '\t') return done(-1);
  while (j < limit && (line[j] === ' ' || line[j] === '\t')) j++;
  const start = j;
  for (; j < limit && !/[\s;&|()<>]/.test(line[j]); j++) {
    const c = line[j];
    if (c === '\\') j++;
    // zsh takes a word in backticks (#516).
    else if (rare && c === '`') { j = backtickEnd(line, j + 1); if (j >= limit) return done(-1); }
    else if (c === '\'') { j++; while (j < limit && line[j] !== '\'') j++; if (j >= limit) return done(-1); }
    else if (c === '"') { j++; while (j < limit && line[j] !== '"') j += line[j] === '\\' ? 2 : 1; if (j >= limit) return done(-1); }
    // The default scan, never the shells' own: that one reads a `case` here again, and the two calling each other
    // doubled the time at each `case $(` (#498 review round 2).
    else if (c === '$' && line[j + 1] === '(') { j = substitutionEnd(line, j + 2, getIndex, { until: limit }); if (j >= limit) return done(-1); }
    else if (c === '$' && line[j + 1] === '{') {
      let d = 0;
      for (; j < limit; j++) { if (line[j] === '{') d++; else if (line[j] === '}' && --d === 0) break; }
      if (j >= limit) return done(-1);
    }
  }
  if (j === start || j >= limit) return done(-1);
  // `zsh+` (#516): zsh also takes `;` and `#` comments before `in` (a `#` starts one only after a blank), and its
  // other form, `case x { … }` (the index just past its `{`).
  for (;;) {
    while (j < limit && (rare ? /[\s;]/ : /\s/).test(line[j])) j++;
    if (!rare || j >= limit || line[j] !== '#') break;
    while (j < limit && line[j] !== '\n') j++;
  }
  if (rare && j < limit && line[j] === '{' && /\s/.test(line[j - 1])) return done(j + 1);
  return done(/^in(?![^\s;&|()<>])/.test(line.slice(j, j + 3)) ? j + 2 : -1);
}
// Whether a command starts at `i`: only blanks between it and `from`, or a `;`, `&`, `)` or newline (not `|` or
// `(`: in `case x in a|esac)` the `esac` is a pattern).
function commandStart(line, i, from) {
  let k = i - 1;
  while (k >= from && (line[k] === ' ' || line[k] === '\t')) k--;
  return k < from || /[;&)\n]/.test(line[k]);
}
// Whether zsh reads a reserved word (`esac`, `{`) at `i` (#516): only blanks between it and `from`, or after a
// `;`, `&`, `)` or newline (not `|` or `(`: in `case x in a|esac)` the `esac` is a pattern), or right after a
// `}`, `esac`, `]]`, `!` or `in` word.
function zshReservedAt(line, i, from) {
  let k = i - 1;
  while (k >= from && (line[k] === ' ' || line[k] === '\t')) k--;
  if (k < from || /[;&)\n]/.test(line[k])) return true;
  let w = k;
  while (w >= from && !/[\s;&|()<>]/.test(line[w])) w--;
  return ['}', 'esac', ']]', '!', 'in'].includes(line.slice(w + 1, k + 1));
}

// The commands of every `$(…)` and backticks in a heredoc's text, where quotes are plain characters and `\`
// keeps the next one as text.
function substitutionsIn(text, mode = {}) {
  const out = [];
  let index = null;
  const getIndex = () => (index ??= lineIndex(text));
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') { i++; continue; }
    if ((ch === '$' && text[i + 1] === '(') || ch === '`') {
      const end = ch === '`' ? backtickEnd(text, i + 1) : substitutionEnd(text, i + 2, getIndex, { ends: mode.ends });
      if (end < 0) { out.tooComplex = true; break; }
      out.push(ch === '`' ? text.slice(i + 1, end).replace(/\\`/g, '`') : text.slice(i + 2, end));
      i = end;
    }
  }
  return out;
}

// Where the backtick whose text starts at `from` closes, or the end of the line.
function backtickEnd(line, from) {
  for (let i = from; i < line.length; i++) {
    if (line[i] === '\\') i++;
    else if (line[i] === '`') return i;
  }
  return line.length;
}

// Words that only set up how a command runs, skipped to find the command itself: `env`, `VAR=value`, `sudo`,
// `command`, `exec`, `time`, `nohup`, `nice`, `timeout` with its duration, the shell's own words (`then`, `do`,
// `else`, `{`, `!`), `xargs`, `stdbuf`, `watch`, and a `(` stuck to the front of the first word. The options of a prefix are skipped with
// it, and the value of one that takes a value (`sudo -u <user>`, `nice -n <n>`, `env -u <name>`).
// #495 adds `builtin`, zsh's `noglob` and `nocorrect`, `coproc [NAME]`, `function NAME` and `exec -a NAME`.
const PREFIXES = new Set(['env', 'sudo', 'command', 'exec', 'time', 'nohup', 'nice', 'xargs', 'stdbuf', 'watch', 'then', 'do', 'else', 'elif', 'if', 'while', 'until', '{', '!',
  'builtin', 'noglob', 'nocorrect', 'coproc', 'function']);
const PREFIX_VALUE_OPTIONS = new Set(['-u', '-g', '-n', '-C', '-h', '-U', '-r', '-t', '-s', '-k', '-o', '--user', '--group', '--signal',
  '--kill-after', '--unset', '--chdir', '--adjustment', '--output']);
// A prefix whose letters mean something else (`xargs -r` and `-t` take no value, `sudo -E` none either) reads
// only its own options that take a value, never the shared list.
const PREFIX_OWN_VALUE_OPTIONS = {
  // `-J`, `-R` and `-S` are the BSD (macOS) xargs's.
  xargs: new Set(['-n', '-s', '-I', '-L', '-P', '-d', '-E', '-a', '-J', '-R', '-S', '--replace', '--max-lines', '--max-args', '--max-chars',
    '--max-procs', '--delimiter', '--arg-file', '--eof']),
  stdbuf: new Set(['-i', '-o', '-e', '--input', '--output', '--error']),
  watch: new Set(['-n', '--interval']),
  exec: new Set(['-a']),
};
const stripPrefix = (words) => {
  // The common case, a plain first word, in one look (it is called many times per part).
  const w0 = words[0];
  if (w0 && !w0.includes('=') && w0 !== 'function' && w0 !== 'coproc' && w0 !== 'timeout' && !PREFIXES.has(w0) && w0[0] !== '(' && w0[0] !== '{') return words.slice();
  const w = words.slice();
  // A `(` or a `{` stuck to the first word (zsh reads `{gh pr merge 5;}` as a group).
  if (w.length && /^[({]/.test(w[0])) w[0] = w[0].replace(/^[({]+/, '');
  let i = 0;
  for (;;) {
    while (i < w.length && w[i] === '') i++;
    if (i < w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[i])) { i++; continue; }
    // `function NAME`, and `coproc NAME {` (a name only before a `{`): the name is not the command.
    if (i < w.length && w[i] === 'function') { i += 2; continue; }
    if (i < w.length && w[i] === 'coproc' && w[i + 2] === '{') { i += 2; continue; }
    if (i < w.length && (PREFIXES.has(w[i]) || w[i] === 'timeout')) {
      const isTimeout = w[i] === 'timeout';
      const own = PREFIX_OWN_VALUE_OPTIONS[w[i]];
      i++;
      const valued = own || PREFIX_VALUE_OPTIONS;
      while (i < w.length && w[i].startsWith('-')) i += valued.has(w[i]) ? 2 : 1;
      if (isTimeout) i++; // the duration
      continue;
    }
    return w.slice(i);
  }
};
// A word with no path and no extension is its own program (the common case, without two regexes).
const programOf = (word) => (typeof word === 'string' && !/[\\/.]/.test(word) ? word : word.split(/[\\/]/).pop().replace(/\.(exe|cmd)$/i, ''));

// How package runners start a program. `npx [-y] yadflow[@v] …` or `npx yad …` (and pnpx, bunx), `npx -p
// yadflow yad …`, `npm [opts] exec|x yadflow|yad -- …`, `pnpm [opts] exec|dlx …`, `pnpm yad …`, `yarn [opts]
// [workspace <name>] [exec|dlx|run] yad …`, `bun x|run yad …`. `yad` is the program the yadflow package
// installs, so a local install runs it as `npx yad`.
const NODE_VALUE_OPTIONS = new Set(['-r', '--require', '--import', '--loader', '--experimental-loader', '-e', '--eval', '-p', '--print', '--input-type', '--conditions', '-C',
  '--env-file', '--env-file-if-exists', '--watch-path']);
const NPX_VALUE_OPTIONS = new Set(['-p', '--package', '-c', '--call', '--cache', '--registry', '--userconfig', '--prefix']);
// The options that take a value and may come before the subcommand or the program (`pnpm -C x yad …`,
// `npm -w web exec …`). pnpm's `-c` is `--shell-mode` and its `-w` is `--workspace-root`: neither takes one.
const RUNNER_VALUE_OPTIONS = new Set([...NPX_VALUE_OPTIONS, '-C', '--dir', '--cwd', '--filter', '-F', '--workspace', '-w',
  '--filter-prod', '--loglevel', '--reporter', '--workspace-concurrency', '--include', '--exclude', '--from', '-j', '--jobs']);
const PNPM_VALUE_OPTIONS = new Set([...RUNNER_VALUE_OPTIONS].filter((o) => o !== '-c' && o !== '-w'));
// bun's own options that take a value (`bun --env-file .env run …`).
const BUN_VALUE_OPTIONS = new Set([...RUNNER_VALUE_OPTIONS, '--env-file', '--preload', '-r', '--config', '-e', '--eval', '--tsconfig-override']);
const isYadflow = (x) => /^yadflow(@.*)?$/.test(x);
const dropDashDash = (args) => (args[0] === '--' ? args.slice(1) : args);
// The first plain word of `w` at or after `from`, past options and the value of an option that takes one.
const plainAfter = (w, from, valued) => {
  let i = from;
  while (i < w.length && w[i].startsWith('-')) i += valued.has(w[i]) ? 2 : 1;
  return i;
};

// A package runner's parts: `{prog, start, valued}`, where `start` is the index its options before the program
// begin at (just past `exec`, `dlx`, `run`, `x` or `workspace <name>`), or null when `w` is not a runner that
// starts a program.
function runnerOf(w) {
  if (!w.length) return null;
  const prog = programOf(w[0]);
  const valued = prog === 'pnpm' ? PNPM_VALUE_OPTIONS : prog === 'bun' ? BUN_VALUE_OPTIONS : RUNNER_VALUE_OPTIONS;
  if (prog === 'npx' || prog === 'pnpx' || prog === 'bunx') return { prog, start: 1, valued };
  if (prog === 'bun') {
    // bun's own options may come first: `bun --filter web run …`, `bun --bun x …`.
    const k = plainAfter(w, 1, valued);
    return w[k] === 'x' || w[k] === 'run' ? { prog, start: k + 1, valued, sub: w[k] } : null;
  }
  if (prog === 'npm') {
    const k = plainAfter(w, 1, valued);
    return w[k] === 'exec' || w[k] === 'x' ? { prog, start: k + 1, valued, sub: w[k] } : null;
  }
  if (prog === 'pnpm' || prog === 'yarn') {
    let k = plainAfter(w, 1, valued);
    // `yarn workspace <name> <program> …` runs the program in that workspace; `yarn workspaces foreach [opts]
    // run|exec …` runs it in each one.
    if (prog === 'yarn' && w[k] === 'workspace') k = plainAfter(w, k + 2, valued);
    else if (prog === 'yarn' && w[k] === 'workspaces' && w[k + 1] === 'foreach') k = plainAfter(w, k + 2, valued);
    const subs = prog === 'yarn' ? ['exec', 'dlx', 'run'] : ['exec', 'dlx'];
    return subs.includes(w[k]) ? { prog, start: k + 1, valued, sub: w[k] } : { prog, start: k, valued };
  }
  return null;
}

// The command line a shell runs from its `-c` argument (`bash -c "yad gate approve …"`), or null. A package
// runner's `-c`/`--call` before its program is one too (`npx -c '<line>'`, `npm exec -c '<line>'`), and
// `pnpm exec|dlx -c` runs the rest of its words as a shell line. A program's own `-c` (`vitest -c x`) is not.
const SHELLS = ['bash', 'sh', 'zsh', 'dash', 'ksh'];
// The device files a redirect writes to or reads from that are not files the line can run (#498, row 8).
// The words after which a word starts a command, for `case` and `esac` (#498 review).
// Commands that only print their words: a file read past its limits there is printed, not run.
const PRINTERS = new Set(['echo', 'printf', 'print', 'cat']);
const CASE_LEAD = new Set(['then', 'do', 'else', 'elif', '{', '!', 'time', 'if', 'while', 'until']);
const DEVICE = /^\/dev\/(null|stdin|stdout|stderr|tty|zero|fd\/[0-9]+)$/;
// A shell reading its script from its input, not from a file: no `-c`, and either no plain word, or `-s` among its
// options (the words after are `$1…`), or the first plain word is the input itself (`-`, `/dev/stdin`,
// `/dev/fd/0`, `/proc/self/fd/0`); `source` / `.` of the input too. `--rcfile` / `--init-file` take a value.
const STDIN_FILES = /^(-|\/dev\/stdin|\/dev\/fd\/0|\/proc\/self\/fd\/0)$/;
function bareShell(w) {
  if (!w.length) return false;
  const prog = programOf(w[0]);
  if ((prog === 'source' || prog === '.') && STDIN_FILES.test(w[1] ?? '')) return true;
  if (!SHELLS.includes(prog) || shellC(w) !== null) return false;
  for (let k = 1; k < w.length; k++) {
    if (w[k] === '--') return k + 1 >= w.length || STDIN_FILES.test(w[k + 1]);
    if (/^--(rcfile|init-file|emulate)$/.test(w[k])) { k++; continue; }
    if (/^-[A-Za-z]*s[A-Za-z]*$/.test(w[k])) return true;
    // A cluster holding `o` or `O` takes the next word as its value (`-euo pipefail`).
    if (/^[-+][A-Za-z]*[oO][A-Za-z]*$/.test(w[k])) { k++; continue; }
    if (/^[-+]/.test(w[k]) && w[k] !== '-') continue;
    // A word that may expand to nothing (`bash $NOPE`, `"$@"`): the next one decides.
    if (/[$`]/.test(w[k])) continue;
    return STDIN_FILES.test(w[k]);
  }
  return true;
}
// Where a shell's script file is among its words (#498, rows 1, 8): the first plain word after its options, as
// bareShell reads them, or 1 for `source` and `.`; -1 when there is none, or the shell runs `-c` or reads `-s`.
function scriptAt(w) {
  if (!w.length) return -1;
  const prog = programOf(w[0]);
  if (prog === 'source' || prog === '.') { const k = w[1] === '--' ? 2 : 1; return w.length > k ? k : -1; }
  if (!SHELLS.includes(prog) || shellC(w) !== null) return -1;
  for (let k = 1; k < w.length; k++) {
    if (w[k] === '--') return k + 1 < w.length ? k + 1 : -1;
    if (/^--(rcfile|init-file|emulate)$/.test(w[k])) { k++; continue; }
    if (/^-[A-Za-z]*s[A-Za-z]*$/.test(w[k])) return -1;
    if (/^[-+][A-Za-z]*[oO][A-Za-z]*$/.test(w[k])) { k++; continue; }
    if (/^[-+]/.test(w[k]) && w[k] !== '-') continue;
    return k;
  }
  return -1;
}
// A quoted or escaped `{`, `}` or `,` is text to the shell, not brace syntax: the reader carries it as a private-use
// character until the word's expansion is done (`git commit -m {'}',-n}` is a list of `}` and `-n`).
const QUOTED_BRACE = { '{': '\uE000', '}': '\uE001', ',': '\uE002' };
const shieldBrace = (c) => QUOTED_BRACE[c] ?? c;
const unshieldBraces = (x) => (/[\uE000-\uE002]/.test(x) ? x.replace(/\uE000/g, '{').replace(/\uE001/g, '}').replace(/\uE002/g, ',') : x);
// A word's brace expansion, as the shell makes it: every alternative of each list, lists side by side multiplied,
// lists inside lists expanded, `{x..y}` sequences (any one character, as zsh allows: `{-..-}` is `-`). A number
// sequence stands for one word, since digits spell no flag. Null when the word is too long to expand (over
// BRACE_WORD characters with a `{`) or would make more than BRACE_CAP words: the line is refused. The length bound
// keeps every scan here small, so nesting and long lists cannot make it slow (#495 review).
const BRACE_CAP = 64;
const BRACE_WORD = 4096;
// `bash` (#498): bash closes a list only at a `}` after one of its commas, or where its body is a sequence; a
// `}` before that is text (`{x},merge}` is `x}` and `merge`), and a `{` that never closes is passed over. zsh
// reads the first `}` as the close, the default.
const SEQUENCE = /^(-?\d+|.)\.\.(-?\d+|.)(?:\.\.-?\d+)?$/s;
// Bash's rule may scan from each `{` to the end of its word: past this many characters scanned for one word, the
// word is not judged (refused), so a long word of `{x}` cannot cost a scan per brace (#498 review).
const BASH_BRACE_SCAN = 65536;
function braceExpand(x, budget = { left: BRACE_CAP }, opts = {}) {
  if (x.length > BRACE_WORD || Date.now() > deadline) return null;
  // Nothing to expand: no scan of its braces, whatever their nesting.
  if (!x.includes(',') && !x.includes('..')) return --budget.left < 0 ? null : [x];
  const lastSep = Math.max(x.lastIndexOf(','), x.lastIndexOf('..'));
  for (let i = x.indexOf('{'); i >= 0 && i < lastSep; i = x.indexOf('{', i + 1)) {
    if (Date.now() > deadline) return null;
    let depth = 0, close = -1;
    const commas = [];
    for (let j = i; j < x.length; j++) {
      if (x[j] === '{') depth++;
      else if (x[j] === '}') {
        if (opts.bash && depth === 1 && !commas.length && !(j - i - 1 <= 64 && SEQUENCE.test(x.slice(i + 1, j)))) continue;
        depth--; if (depth === 0) { close = j; break; }
      } else if (x[j] === ',' && depth === 1) commas.push(j);
    }
    if (opts.bash && (budget.scanned = (budget.scanned ?? 0) + (close < 0 ? x.length : close) - i) > BASH_BRACE_SCAN) return null;
    if (close < 0) { if (opts.bash) continue; break; }
    const body = x.slice(i + 1, close), pre = x.slice(0, i), post = x.slice(close + 1);
    let alts = null;
    if (commas.length) {
      alts = [];
      let from = i + 1;
      for (const c of [...commas, close]) { alts.push(x.slice(from, c)); from = c + 1; }
    } else {
      const m = SEQUENCE.exec(body);
      if (m) {
        const num = /^-?\d+$/.test(m[1]) && /^-?\d+$/.test(m[2]);
        if (num) alts = [m[1]];
        else if (m[1].length === 1 && m[2].length === 1) {
          const a = m[1].charCodeAt(0), b = m[2].charCodeAt(0);
          if (Math.abs(b - a) + 1 > BRACE_CAP) return null;
          alts = [];
          for (let k = a; a <= b ? k <= b : k >= b; k += a <= b ? 1 : -1) alts.push(String.fromCharCode(k));
        }
      }
    }
    if (!alts) continue;
    const out = [];
    for (const alt of alts) {
      const more = braceExpand(pre + alt + post, budget, opts);
      if (!more) return null;
      for (const y of more) out.push(y);
    }
    return out;
  }
  // A finished word: only these count against the cap.
  return --budget.left < 0 ? null : [x];
}
// A word's `$(…)`, backticks and `${…}` with their braces and commas shielded (#498): to bash and zsh a brace
// list does not see into them (`{$(echo '}'),-n}` is `$(echo '}')` and `-n`).
function shieldExpansions(raw, mode = {}) {
  let out = '';
  let index = null;
  for (let k = 0; k < raw.length; k++) {
    const ch = raw[k];
    let end = -1;
    if (ch === '$' && raw[k + 1] === '(') { end = substitutionEnd(raw, k + 2, () => (index ??= lineIndex(raw)), { ends: mode.ends }); if (end < 0) return null; }
    else if (ch === '`') end = backtickEnd(raw, k + 1);
    else if (ch === '$' && raw[k + 1] === '{') {
      let d = 0;
      for (let j = k + 1; j < raw.length; j++) { if (raw[j] === '{') d++; else if (raw[j] === '}' && --d === 0) { end = j; break; } }
      if (end < 0) end = raw.length;
    }
    if (end < 0) { out += ch; continue; }
    out += [...raw.slice(k, end + 1)].map(shieldBrace).join('');
    k = end;
  }
  return out;
}
// A word quoted for a shell line, so a carried command re-read as a line keeps its words (`find -exec sh -c '…'`).
const shq = (x) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(x) ? x : `'${x.replace(/'/g, "'\\''")}'`);
function shellC(words) {
  const w = stripPrefix(words);
  if (!w.length) return null;
  const prog = programOf(w[0]);
  if (SHELLS.includes(prog)) {
    const c = w.findIndex((x, n) => n > 0 && /^-[A-Za-z]*c[A-Za-z]*$/.test(x));
    if (c < 0) return null;
    // The line is the first word after the options that follow `-c` (#495): `bash -c -- "…"`, `bash -c -x "…"`,
    // and `-o NAME` / `-O NAME`, which take a value.
    let k = c + 1;
    while (k < w.length) {
      if (w[k] === '--' || w[k] === '-') { k++; break; }
      if (/^[-+][oO]$/.test(w[k])) { k += 2; continue; }
      if (/^[-+][A-Za-z]+$/.test(w[k])) { k++; continue; }
      break;
    }
    return k < w.length ? w[k] : null;
  }
  const r = runnerOf(w);
  if (!r) return null;
  if (r.prog === 'pnpm') {
    if (r.sub !== 'exec' && r.sub !== 'dlx') return null;
    // pnpm reads `-c` before or after `exec`: every option up to the program.
    for (let i = 1; i < w.length; i++) {
      if (w[i] === r.sub && i === r.start - 1) continue;
      if (!w[i].startsWith('-')) return null;
      if (w[i] === '-c' || w[i] === '--shell-mode') return i + 1 < w.length ? w.slice(i + 1).join(' ') : null;
      if (r.valued.has(w[i])) i++;
    }
    return null;
  }
  if (!['npx', 'pnpx', 'npm'].includes(r.prog)) return null;
  for (let i = r.start; i < w.length && w[i].startsWith('-'); i++) {
    if (w[i] === '-c' || w[i] === '--call') return i + 1 < w.length ? w[i + 1] : null;
    if (/^(--call|-c)=/.test(w[i])) return w[i].slice(w[i].indexOf('=') + 1);
    if (r.valued.has(w[i])) i++;
  }
  return null;
}

// Every command line a part carries and runs (#495): a shell's `-c` line (`shellC`); `env -S "<line>"`; each
// `find … -exec|-execdir|-ok|-okdir <cmd…> ;|+`; a `git -c alias.NAME=VALUE … NAME …` (a `!VALUE` is a shell
// line, any other VALUE runs as `git VALUE …`); and `eval <args>`, joined.
function innerLines(part) {
  const out = [];
  const c = shellC(part);
  if (c !== null) out.push(c);
  const lead = part.slice(0, part.length - stripPrefix(part).length);
  const envAt = lead.lastIndexOf('env') >= 0 ? lead.indexOf('env') : (part[0] === 'env' ? 0 : -1);
  if (envAt >= 0) {
    for (let i = envAt + 1; i < part.length; i++) {
      const a = part[i];
      if (a === '-S' || a === '--split-string') { out.push([part[i + 1] ?? '', ...part.slice(i + 2)].join(' ')); break; }
      const m = /^(?:-S|--split-string=)(.+)$/.exec(a);
      if (m) { out.push([m[1], ...part.slice(i + 1)].join(' ')); break; }
      // `env`'s options that take a value come before `-S` too (`env -u X -S "…"`).
      if (['-u', '--unset', '-C', '--chdir', '-a', '--argv0'].includes(a)) { i++; continue; }
      if (!a.startsWith('-') && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(a)) break;
    }
  }
  const w = stripPrefix(part);
  const prog = w.length ? programOf(w[0]) : '';
  if (prog === 'find') {
    for (let i = 1; i < w.length; i++) {
      if (!/^-(exec|execdir|ok|okdir)$/.test(w[i])) continue;
      let j = i + 1;
      while (j < w.length && w[j] !== ';' && w[j] !== '+') j++;
      out.push(w.slice(i + 1, j).map(shq).join(' '));
      i = j;
    }
  }
  if (prog === 'git') {
    const alias = new Map();
    let i = 1;
    while (i < w.length && w[i].startsWith('-')) {
      const m = w[i] === '-c' ? /^alias\.([^=]+)=(.*)$/s.exec(w[i + 1] ?? '') : null;
      if (m) alias.set(m[1].toLowerCase(), m[2]);
      i += GIT_VALUE_OPTIONS.has(w[i]) ? 2 : 1;
    }
    // Aliases may name aliases (`-c alias.a=b -c alias.b='push --force' a`): followed a few steps.
    let rest = w.slice(i);
    for (let step = 0; step < 5 && rest.length; step++) {
      const value = alias.get(rest[0].toLowerCase());
      if (value === undefined) break;
      if (value.startsWith('!')) { out.push([value.slice(1), ...rest.slice(1).map(shq)].join(' ')); break; }
      out.push(['git', value, ...rest.slice(1).map(shq)].join(' '));
      rest = [...value.split(/\s+/).filter(Boolean), ...rest.slice(1)];
    }
  }
  if (prog === 'eval') out.push(w.slice(1).join(' '));
  return out;
}

// The yad argv after the program, or null when the part does not run yad: `yad …` (any path, `yad.mjs` too),
// yadflow's `yad` through a package runner (`runnerOf`), or `node [options] …/yad.mjs …`.
function yadArgs(words) {
  const w = stripPrefix(words);
  if (!w.length) return null;
  const prog = programOf(w[0]);
  if (prog === 'yad' || prog === 'yad.mjs') return w.slice(1);
  const r = runnerOf(w);
  if (r) {
    const i = plainAfter(w, r.start, r.valued);
    return i < w.length && (isYadflow(w[i]) || programOf(w[i]) === 'yad') ? dropDashDash(w.slice(i + 1)) : null;
  }
  if (prog === 'node') {
    const i = plainAfter(w, 1, NODE_VALUE_OPTIONS);
    return i < w.length && programOf(w[i]) === 'yad.mjs' ? w.slice(i + 1) : null;
  }
  return null;
}

// The command words and flag names of yad's argv, read as bin/yad.mjs reads it: flags may come anywhere, a
// flag that takes a value (`--dir <path>`, `-m <text>`, `-o <file>`) takes the word after it, and `--` is a word like any
// other (yad has no end-of-flags marker). `help` is set for `--help`/`-h`: that run only prints the help.
export function yadWords(args) {
  const words = [];
  const flags = [];
  let help = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') { help = true; continue; }
    if (a.startsWith('--') && a !== '--') {
      const name = a.split('=')[0];
      flags.push(name.slice(2));
      if (!a.includes('=') && (VALUE_FLAGS.has(name) || LIST_FLAGS.has(name))) i++;
    // The short forms are recorded by their long names, so a flag the rules class is classed however it is spelled.
    } else if (a === '-m' || a === '-o') { flags.push(a === '-m' ? 'message' : 'out'); i++; }
    else if (a.startsWith('-') && a !== '--') continue;
    else if (words.length < 2) words.push(a);
  }
  return { words, flags, help };
}

// The git subcommand and its arguments, past git's own options (`-C <dir>`, `-c <k=v>`, `--git-dir <dir>`, …).
// `--attr-source <tree-ish>` (git 2.40) and `--shallow-file <file>` take their value as the next word too:
// `git --attr-source x push --force`.
const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--attr-source', '--shallow-file']);
function gitArgs(words) {
  const w = stripPrefix(words);
  if (!w.length || programOf(w[0]) !== 'git') return null;
  let i = 1;
  while (i < w.length && w[i].startsWith('-')) i += GIT_VALUE_OPTIONS.has(w[i]) ? 2 : 1;
  return w.slice(i);
}

// Is this part a force push? `git push … --force | -f | --force-with-lease[=…] | --force-if-includes | a refspec
// starting with `+`` | --mirror. The value of an option that takes one (`-o <text>`) is text, never a refspec.
const PUSH_VALUE_OPTIONS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
function forcePush(words) {
  const g = gitArgs(words);
  if (!g || g[0] !== 'push' || g.includes('--help') || g.includes('-h')) return false;
  for (let i = 1; i < g.length; i++) {
    const a = g[i];
    if (PUSH_VALUE_OPTIONS.has(a)) { i++; continue; }
    // `--mirror` makes the remote match this clone: it overwrites and deletes refs there, as a force push does.
    if (a === '--force' || a === '--mirror' || a === '--force-if-includes' || /^--force-with-lease(=|$)/.test(a)
      || (/^-[A-Za-z]+$/.test(a) && a.includes('f')) || /^\+/.test(a)) return true;
  }
  return false;
}

// Does this part skip the git hooks, the ledger guard's door? `git commit --no-verify` or `-n` (alone or in a
// cluster such as `-nm`), `git -c core.hooksPath=… <any>`, `git config [scope] core.hooksPath <path>`, or `YAD_HOOK_DISABLE=…` set for the command or
// exported. That is what `yad commit --manual` does, with the reason recorded: the person's.
const COMMIT_VALUE_OPTIONS = new Set(['-m', '--message', '-F', '--file', '-t', '--template', '-c', '--reedit-message', '-C',
  '--reuse-message', '--author', '--date', '--fixup', '--squash', '--trailer', '--cleanup']);
function hookSkip(words) {
  const w = stripPrefix(words);
  const lead = words.slice(0, words.length - w.length);
  const disables = (x) => /^YAD_HOOK_DISABLE=./.test(x);
  if (lead.some(disables)) return true;
  if (w.length && ['export', 'declare', 'typeset'].includes(w[0]) && w.slice(1).some(disables)) return true;
  if (!w.length || programOf(w[0]) !== 'git') return false;
  for (let i = 1; i < w.length && w[i].startsWith('-'); i++) {
    if (w[i] === '-c' && /^core\.hookspath=/i.test(w[i + 1] || '')) return true;
    // `--config-env core.hooksPath=VAR` sets it from a variable, in either spelling.
    if (w[i] === '--config-env' && /^core\.hookspath=/i.test(w[i + 1] || '')) return true;
    if (/^--config-env=core\.hookspath=/i.test(w[i])) return true;
    if (GIT_VALUE_OPTIONS.has(w[i])) i++;
  }
  // The same setting through git's variables: `GIT_CONFIG_KEY_<n>=core.hooksPath`, `GIT_CONFIG_PARAMETERS`.
  if (lead.some((x) => /^GIT_CONFIG_KEY_[0-9]+=core\.hookspath$/i.test(x) || /^GIT_CONFIG_PARAMETERS=.*core\.hookspath/i.test(x))) return true;
  const g = gitArgs(words);
  if (!g || g.includes('--help') || g.includes('-h')) return false;
  // Setting it, not reading it: a value follows the key (`git config --unset core.hooksPath` puts it back).
  if (g[0] === 'config') {
    const k = g.findIndex((x) => /^core\.hookspath$/i.test(x));
    return k > 0 && k + 1 < g.length && !g.slice(1, k).some((x) => /^--(unset|unset-all|get|get-all|get-regexp)$/.test(x));
  }
  if (g[0] !== 'commit') return false;
  for (let i = 1; i < g.length; i++) {
    const a = g[i];
    if (a === '--') break;
    if (COMMIT_VALUE_OPTIONS.has(a)) { i++; continue; }
    if (a === '--no-verify') return true;
    if (/^-[A-Za-z]+$/.test(a)) {
      // A short cluster: the letters up to the first one that takes a value (`-mn` is `-m n`, `-uno` is `-u no`).
      for (const c of a.slice(1)) {
        if (c === 'n') return true;
        if ('mFtcCuS'.includes(c)) break;
      }
    }
  }
  return false;
}

// Is this part an approval or a merge of a PR/MR on the platform? `gh pr review … --approve|-a`, `gh pr merge`,
// `glab mr approve`, `glab mr merge` (or `accept`), and the same through the API: a PUT to `gh api …/pulls/<n>/merge`
// (a plain GET there only asks whether it was merged), an approving review (`…/pulls/<n>/reviews` with
// `event=APPROVE`), a PUT to `glab api …/merge_requests/<n>/merge` or a POST to `…/approve`, and the GraphQL merge
// and approve mutations. The person's, even when the agent's login could do it. The options
// that take a value (`-R <repo>`) are skipped with it, so `gh -R o/r pr merge 5` is read as `pr merge`.
const PLATFORM_VALUE_OPTIONS = new Set(['-R', '--repo', '-b', '--body', '-F', '--body-file', '-t', '--subject', '-m', '--message', '--match-head-commit', '--author-email', '--sha',
  '-f', '--field', '--raw-field', '-X', '--method', '-H', '--header', '--input', '-q', '--jq', '--template', '--hostname', '--cache']);
// The HTTP method of a `gh api`/`glab api` call: `-X PUT`, `-XPUT`, `--method PUT` or `--method=PUT`; else POST
// when fields are sent, as both tools do; else GET.
function apiMethod(w) {
  for (let i = 1; i < w.length; i++) {
    if ((w[i] === '-X' || w[i] === '--method') && i + 1 < w.length) return w[i + 1].toUpperCase();
    const m = /^(?:-X=?|--method=)(.+)$/.exec(w[i]);
    if (m) return m[1].toUpperCase();
  }
  return w.some((x) => /^(-f|-F|--field|--raw-field|--input)$/.test(x) || /^(--(raw-)?field=|-[fF].)/.test(x)) ? 'POST' : 'GET';
}
function apiMethods(w) {
  const out = new Set([apiMethod(w)]);
  for (let i = 1; i < w.length; i++) {
    if ((w[i] === '-X' || w[i] === '--method') && i + 1 < w.length) out.add(w[i + 1].toUpperCase());
    const m = /^(?:-X=?|--method=)(.+)$/.exec(w[i]);
    if (m) out.add(m[1].toUpperCase());
  }
  if (w.some((x) => /^(-f|-F|--field|--raw-field|--input)$/.test(x) || /^(--(raw-)?field=|-[fF].)/.test(x))) out.add('POST');
  return out;
}
function apiApproval(prog, w, rest) {
  if (rest[0] !== 'api') return false;
  const path = rest[1] || '';
  if (path === 'graphql') {
    return w.some((x) => /\b(mergePullRequest|enablePullRequestAutoMerge|mergeRequestAccept|mergeRequestApprove)\b/.test(x)
      || /\b(addPullRequestReview|submitPullRequestReview)\b[\s\S]*\bAPPROVE\b/.test(x));
  }
  // Every method a reading may give: an `-X` may be another option's value (`--template -X -X PUT`), so each
  // `-X` / `--method` counts, and so does the POST that fields make.
  const methods = apiMethods(w);
  if (prog === 'glab') {
    return (methods.has('PUT') && /merge_requests\/\d+\/merge(\?|$)/.test(path))
      || (methods.has('POST') && /merge_requests\/\d+\/approve(\?|$)/.test(path));
  }
  if (methods.has('PUT') && /\/pulls\/\d+\/merge(\?|$)/.test(path)) return true;
  return /\/pulls\/\d+\/reviews(\/\d+\/events)?(\?|$)/.test(path) && w.some((x) => /^(?:--(?:raw-)?field=|-[fF]=?)?event=APPROVE$/i.test(x));
}
function platformApproval(words) {
  const w = stripPrefix(words);
  if (!w.length) return false;
  const prog = programOf(w[0]);
  if (prog !== 'gh' && prog !== 'glab') return false;
  // Both tools find their command words the way cobra does: an option before them takes the next word as its
  // value unless it is written with `=` (`gh pr -A x merge 5` is `gh pr merge 5 --author-email x`). The command
  // then reads its own options. Each reading is judged; either one that approves or merges is refused.
  return [false, true].some((greedy) => platformReading(prog, w, greedy));
}
function platformReading(prog, w, greedy) {
  const rest = [];
  const options = [];
  let help = false;
  for (let i = 1; i < w.length; i++) {
    if (w[i].startsWith('-')) {
      options.push(w[i]);
      // Only help when it is an option, never an option's value (`gh pr merge 5 -t -h` merges, subject "-h").
      // A word before it that is an option written without `=` may take it as its value (`-A -h`, `-p -h`): this
      // does not know every option of every command, so then it is not help.
      if (w[i] === '--help' || w[i] === '-h') { if (!(w[i - 1].startsWith('-') && !w[i - 1].includes('=') && i > 1)) help = true; continue; }
      if (PLATFORM_VALUE_OPTIONS.has(w[i]) || (greedy && rest.length < 2 && !w[i].includes('=') && (w[i].startsWith('--') || w[i].length === 2))) i++;
      continue;
    }
    rest.push(w[i]);
  }
  if (help) return false;
  if (apiApproval(prog, w, rest)) return true;
  if (prog === 'gh') {
    if (rest[0] !== 'pr') return false;
    // `--disable-auto` only turns auto-merge off: it merges nothing.
    if (rest[1] === 'merge') return !options.includes('--disable-auto');
    // An option, never an option's value (`--body "-a"` is text).
    return rest[1] === 'review' && options.some((x) => /^--approve(=|$)/.test(x) || x === '-a');
  }
  // `glab mr accept` is `glab mr merge` by another name.
  return rest[0] === 'mr' && ['approve', 'merge', 'accept'].includes(rest[1]);
}

// The verdict for one shell command line: `{allow: true}` or `{allow: false, message}`.
// Bash and zsh read a CR as a character of a word; a shell that drops CRs (Git Bash with `igncr`) does not, and
// reads `\` + CR + LF as a line join. Refuse under either reading (#353, #492): a line holding a CR is judged
// again with every CR removed, at every depth, since a `bash -c` string built from quoted pieces holds one only
// once its quotes are gone. A line too long to judge in a hook's time is refused, never let through.
export const MAX_JUDGED = 1_000_000;
// Every reading costs time, so the whole judgement has a budget: past it the line is refused, as a line too long
// is — a hook that runs out its harness's time lets the command through (#492).
// (agentGuardPreapproval asks again for an allowed line, so a hook can spend it twice: about 10 s at worst, well
// under a harness's hook timeout. Each reading is linear, so a 1 MB line costs well under a second per reading.)
export const JUDGE_BUDGET_MS = 5000;
let deadline = Infinity;
// The budget each judgement gets: JUDGE_BUDGET_MS, unless a test in this same process sets another (#234: a slow
// CI runner, under coverage, took past 5 s on lines a test expects allowed, and they were refused at random).
// Module state, never an environment variable: the hook judges in a worker thread, which loads its own copy of
// this module and so always has JUDGE_BUDGET_MS; an environment variable would reach that worker, which inherits
// process.env. `ms` undefined
// puts the real budget back; the budget it replaces is returned, for a test to put back in a `finally`.
let budgetMs = JUDGE_BUDGET_MS;
export function setJudgeBudgetForTests(ms) {
  if (ms !== undefined && (typeof ms !== 'number' || Number.isNaN(ms))) throw new TypeError('the judge budget is a number of ms');
  const was = budgetMs;
  budgetMs = ms ?? JUDGE_BUDGET_MS;
  return was;
}
// How many characters of `case` words one reading may scan (#498 review round 2).
const CASE_SCAN = 1 << 20;
const caseLeft = { n: Infinity };
// How many characters of readings one reading of the command may build: the joins of what parts print, and the
// words a `$(…)` is read into (#498 review: each `$(…)` reading paired with a long one, or many joins each under
// a per-join cap, ran the hook out of memory before the 5 s cut-off, and a crashed hook lets the command run).
// Past it, the line is refused. A 900,000-character commit message through `printf … | cat | cat` builds about 40
// times its length.
const BUILT_CHARS = 64 * 1_000_000;
const built = { n: 0 };
const TOO_MANY_READINGS = { allow: false, message: 'yad agent guard: this command has too many `case` words inside `$(…)` to judge. Run it as separate commands.' };
const OUT_OF_TIME = { allow: false, message: 'yad agent guard: this command took too long to judge. Run it as separate commands.' };
// The files a reading of the command writes (#498, row 8): each path's texts, every one ever written (a write
// that may not run must not hide an earlier one), plus the text a run of `>>` writes in all. One map per reading
// of the top-level command, shared by every line it carries, so `echo … > f; bash -c 'bash f'` is seen.
// `seen` logs each read as [path, the file's version then]; `appends` counts `>>` writes. A pass whose reads all
// saw the final version, with no `>>`, would be judged the same again, so it is not (see judgeLine).
const files = { map: new Map(), judged: 0, writes: 0, version: 0, seen: [], appends: 0 };
const resetFiles = () => { files.map = new Map(); files.judged = 0; files.writes = 0; files.version = 0; files.seen = []; files.appends = 0; };
const TOO_MUCH_WRITTEN = { allow: false, message: 'yad agent guard: this command runs files it writes too many times, or too much text, to judge. Run it as separate commands.' };
// `ends`: the end rule the reading this line came from uses (#498); a `$(…)` inside a line is read by the same
// shell. Unset for a line read afresh (the top line, or what `bash -c` or `eval` runs). `redir` likewise (#518): the
// redirect reading of the reading this `$(…)` came from — '' for main's, 'bash' or 'zsh' — or null to read afresh.
export function agentGuardDecision(line, depth = 0, ends = undefined, redir = null) {
  // EP-autopilot-S01 R7: a redirect into the Autopilot token, however its path is spelled (`>> $HOME/…`, whose
  // target the reader below does not follow because it expands). Only refuses more.
  if (typeof line === 'string' && lockLine(line)) return LOCK_REFUSAL;
  if (typeof line === 'string' && stopLine(line)) return STOP_REFUSAL;
  if (typeof line === 'string' && decisionLine(line)) return DECISION_REFUSAL;
  if (typeof line === 'string' && runLogLine(line)) return RUN_LOG_REFUSAL;
  const inDir = typeof line === 'string' ? recordFileLine(line) : null;
  if (inDir) return inDir;
  if (guardRun && typeof line === 'string' && SECRET_REDIRECT.test(line)) return runStop({ id: 'S4', name: ruleById('S4').name, trigger: 'a redirect into or from a secret file' }, line);
  // Inside a run, a line that switches branches or changes a setting makes the branch of a later part unknown (S2).
  if (guardRun && depth === 0 && typeof line === 'string') lineMovesBranch = MOVES_BRANCH.test(line);
  if (typeof line === 'string' && line.length > MAX_JUDGED) {
    return { allow: false, message: `yad agent guard: this command is too long to judge (${line.length} characters, more than ${MAX_JUDGED}). Write what it carries to a file with your editor, or run it as separate commands.` };
  }
  if (depth > 0) return judgeReadings(line, depth, ends, redir);
  deadline = Date.now() + budgetMs;
  caseLeft.n = CASE_SCAN;
  built.n = 0;
  resetFiles();
  // A reading of what a command writes or prints also stops at the deadline, and says "too much written": past
  // the deadline, the refusal says what stopped it — the time (#535 CI: a slow runner got the wrong reason).
  const timed = (d) => (d === TOO_MUCH_WRITTEN && Date.now() > deadline ? OUT_OF_TIME : d);
  try {
    heldRun = null;
    const v = timed(judgeReadings(line, depth));
    // EP-autopilot-run-S02 R8-R10: a run's read-only refusal is held until the whole line is judged, so a stop a
    // later part gives (S1-S5, S9: a record and a notice) is never hidden behind it.
    return v.allow && heldRun ? heldRun : v;
  } catch (e) {
    if (e?.code === 'YAD_GUARD_OUTPUT_LIMIT') return timed(TOO_MUCH_WRITTEN);
    if (e?.code === 'YAD_GUARD_TOO_DEEP') return TOO_DEEP;
    if (e?.code === 'YAD_GUARD_TOO_MANY_PROCSUBS') return TOO_MANY_PROCSUBS;
    if (e?.code === 'YAD_GUARD_BLOCKS_DEEP') return { allow: false, message: 'yad agent guard: this command nests `if`, `for`, `while` or `( … )` blocks too deep to judge. Run it as separate commands.' };
    // A line the reader cannot judge is refused, never let through: the payload was read, so this is a bug here.
    return { allow: false, message: `yad agent guard: this command could not be judged (${e?.message ?? e}). Run it as separate commands, and report it with \`yad report\`.` };
  } finally {
    deadline = Infinity;
    heldRun = null;
    lineMovesBranch = false;
    caseLeft.n = Infinity;
    built.n = 0;
    resetFiles();
  }
}
// Where the first heredoc whose end word expands (`<<E$x`, `<<"E\`x\`"`) opens, or -1: read from the actual matches,
// one `<<` at a time, so it is linear (a regex over the line backtracked: quadratic on a run of `<<`).
function firstExpandingHeredoc(text) {
  for (let i = text.indexOf('<<'); i >= 0; i = text.indexOf('<<', i + 2)) {
    const m = heredocAt(text, i);
    if (m?.expands) return i;
  }
  return -1;
}
// Every reading the shells may make of the line: as written; with CRs dropped (a CR-dropping shell); with every
// `\` + newline join made, CRs dropped first (a `$\<LF>(`, an end word split by a join: `EO\<LF>F`); and, where
// the line has the context the reader does not track, each mode of shellParts. Refused if any reading refuses.
function judgeReadings(line, depth, ends, inherited = null) {
  if (typeof line !== 'string') return { allow: true };
  // The end rules of `$(…)` (#498): main's, bash 3.2's and zsh's (see substitutionEnd).
  // A line inside a `$(…)` keeps its reading's rule; a fresh one gets each rule that can differ here.
  const rules = ends !== undefined ? [ends] : [''];
  if (ends === undefined && line.includes('$(')) {
    const ansi = line.includes('$\'') || line.includes('#');
    if (ansi || line.includes('`')) rules.push('bash');
    if (ansi || /\bcase\b/.test(line)) rules.push('zsh');
    // #516: the rarer forms, as readings of their own beside main's (see substitutionEnd).
    if (line.includes('<<')) rules.push('bash+');
    if (/\bcase\b/.test(line)) rules.push('zsh+');
  }
  const texts = [line];
  if (line.includes('\r')) texts.push(line.replace(/\r/g, ''));
  if (/\\\r?\n/.test(line)) texts.push(line.replace(/\r/g, '').replace(/\\\n/g, ''));
  // #518: how bash and zsh read the word after `>&` / `<&`, and zsh's `>!`, `>>!`, `>>|` and `>&|` (see shellParts).
  // A dimension of its own, crossed with every end rule above: main's redirect reading stays under each of them, and
  // these only add readings (review 1 — tied to the end rule, they replaced main's under bash's and zsh's). Only
  // where some text of the line has one: a descriptor number written right after `>&` (`2>&1`) reads the same in
  // every shell, so the common lines are read once. A blank before the number (`>& 1`) does not (review 1). A `-`
  // after `>&` brings them in even where it only closes (`2>&-`): bash's comment after it (`>&-#`) needs it.
  // `>|!` needs no zsh trigger: main's reading already writes the file `!` there, as zsh does.
  // A line inside a `$(…)` keeps its reading's shell (review 2), as it keeps its end rule: read again by every shell
  // at every level, a nested line was read 3 times more per level, and in shells the outer reading is not.
  const redirs = [undefined];
  if (inherited !== null) redirs[0] = inherited || undefined;
  else if (texts.some((t) => /[<>]&[ \t]*(?:[^\s0-9;&|<>()]|[0-9]+[^\s0-9;&|<>()])|[<>]&[ \t]+[0-9]/.test(t))) redirs.push('bash', 'zsh');
  else if (texts.some((t) => />>?!|>>\||>&[|!]/.test(t))) redirs.push('zsh');
  const expandsAt = firstExpandingHeredoc(line);
  const flags = [];
  if (expandsAt >= 0) flags.push('literalExpanding');
  if (/[()]#/.test(line)) flags.push('hashAfterParen');
  // A `#` right after `|` is a comment in command position, text in `[[ =~ ]]` (#495).
  if (/\|#/.test(line)) flags.push('hashAfterBar');
  if (/<[0-9]*-[0-9]*>/.test(line)) flags.push('numericGlob');
  // Every combination of the readings that apply (at most 16).
  const flagModes = [{}];
  for (const f of flags) for (const m of flagModes.slice()) flagModes.push({ ...m, [f]: true });
  const modes = [];
  // The rarer readings (#516) take only the two `#` flags, `)#` and `|#`: a `#'` right after a `)` or `|` on an
  // earlier line otherwise hides the forms they read (review rounds 2 and 3). Each is one more pass over the whole line, and with every flag and text
  // too they doubled the time on a long line.
  const rareModes = [{}];
  for (const f of ['hashAfterParen', 'hashAfterBar']) if (flags.includes(f)) for (const m of rareModes.slice()) rareModes.push({ ...m, [f]: true });
  // #518: each shell's redirect reading is crossed with every end rule, the rarer ones too; main's (no `redir`) stays
  // under all of them.
  for (const redir of redirs) for (const rule of rules) for (const m of rule.endsWith('+') ? rareModes : flagModes) modes.push(redir ? { ...m, ends: rule, redir } : { ...m, ends: rule });
  // The rarer readings are bash 3.2's and zsh's, and neither drops a CR (Git Bash, which can, is bash 4 or later): the
  // line as written, and with its `\` + newline joins made.
  const rareTexts = /\\\n/.test(line) ? [line, line.replace(/\\\n/g, '')] : [line];
  for (const mode of modes) {
    for (const text of mode.ends?.endsWith('+') ? rareTexts : texts) {
      // Each reading of the command gets its own budget for `case` words (#498).
      if (depth === 0) { caseLeft.n = CASE_SCAN; built.n = 0; resetFiles(); }
      const v = judgeLine(text, depth, mode);
      if (!v.allow) return v;
      if (depth === 0) {
        const api = {
          // Each output parse gets its own case scan.
          shellParts: (s, m) => { const saved = caseLeft.n; caseLeft.n = CASE_SCAN; try { return shellParts(s, m); } finally { caseLeft.n = saved; } },
          stripPrefix, programOf, bareShell, scriptAt, innerLines,
          judge: (t) => agentGuardDecision(t, 1),
          charge: (n) => { if ((built.n += n) > BUILT_CHARS || Date.now() > deadline) throw Object.assign(new Error('output reading budget exceeded'), { code: 'YAD_GUARD_OUTPUT_LIMIT' }); } };
        // Read as bash prints, then as zsh prints when the two may differ (escapes, zsh's `echo -`). Each pass
        // gets its own text budget, as each reading does: charged on top of what judgeLine just built, a long
        // text through a few `tee` stages was refused where main allows it (#532 review 11). The deadline is shared.
        for (const zsh of zshDiffers(text) ? [false, true] : [false]) {
          built.n = 0;
          const extra = streamGuard(text, mode, api, zsh);
          if (!extra.allow) return extra;
        }
      }
    }
  }
  // An end word that expands can end the heredoc on any line, whatever the variable holds (`bash -c "cat <<E$x …"`
  // with an empty $x ends at `E`): each line is judged on its own too, so the command after it is seen wherever
  // the heredoc ends. Only refuses more.
  if (expandsAt >= 0) {
    for (const text of texts) {
      const from = firstExpandingHeredoc(text);
      for (const one of text.slice(from < 0 ? 0 : from).split('\n')) {
        for (const redir of redirs) for (const rule of rules) {
          if (depth === 0) { caseLeft.n = CASE_SCAN; built.n = 0; resetFiles(); }
          const v = judgeLine(one, depth, redir ? { ends: rule, redir } : { ends: rule });
          if (!v.allow) return v;
        }
      }
    }
  }
  return { allow: true };
}
// EP-autopilot-S01 (R7): the Autopilot lock is the person's, so an agent may never turn a part of it on, whether
// the lock is on or off and whether or not a run is going. Two of its parts can be reached from a command line:
//   - YAD_AUTOPILOT and YAD_AUTOPILOT_RUN, set for a command (`VAR=… cmd`, `env VAR=… cmd`, or a lone `VAR=…`) or
//     exported (`export|declare|typeset|readonly|local VAR[=…]`), read as the YAD_HOOK_DISABLE check reads them;
//   - the owner's token file, ~/.config/yadflow/autopilot-owner: named by a program that is not only a reader, or
//     written through a redirect. Its folder may not be removed or moved either. Reading it stays allowed.
// The flag in .sdlc/product.json is an edit, which the file-edit hook judges (cli/hook.mjs).
const AUTOPILOT_VAR = /^YAD_AUTOPILOT(?:_RUN)?(?:=|$)/;
function autopilotVar(words) {
  const w = stripPrefix(words);
  const lead = words.slice(0, words.length - w.length);
  if (lead.some((x) => /^YAD_AUTOPILOT(?:_RUN)?=/.test(x))) return true;
  return w.length > 0 && ['export', 'declare', 'typeset', 'readonly', 'local'].includes(w[0]) && w.slice(1).some((x) => AUTOPILOT_VAR.test(x));
}
// A word whose last path part is the token's name, however the path to it is written (`./autopilot-owner`,
// `yadflow/autopilot-owner`, `$HOME/.config/yadflow/autopilot-owner`), in any case: the default macOS file system
// (APFS) finds `AUTOPILOT-OWNER` as the token (EP-autopilot-S07 review).
const isTokenWord = (x) => typeof x === 'string' && !/\s/.test(x) && /(?:^|\/)autopilot-owner\/?$/i.test(x.replace(/["']/g, ''));
// The token's folder, or the one above it: removing, moving, linking or copying over either swaps the token.
const TOKEN_DIR = /^\S*(?:^|\/)\.config(?:\/yadflow)?\/?$/i;
// The programs that write, move, link or remove a file they name. Any other program may name the token (a search,
// a read, a commit message): refusing those would stop ordinary work on this very feature.
const TOKEN_WRITERS = new Set(['touch', 'cp', 'mv', 'ln', 'install', 'tee', 'dd', 'truncate', 'rm', 'rmdir', 'unlink', 'chmod', 'chown', 'mkfifo', 'mknod',
  'vi', 'vim', 'nvim', 'nano', 'emacs', 'ed', 'ex', 'sed', 'perl', 'rsync', 'scp', 'ditto', 'tar', 'unzip', 'curl', 'wget']);
function tokenWrite(words) {
  const w = stripPrefix(words);
  if (!w.length) return false;
  const prog = programOf(w[0]);
  if (!TOKEN_WRITERS.has(prog)) return false;
  return w.slice(1).some((x) => isTokenWord(x) || (prog !== 'touch' && TOKEN_DIR.test(x.replace(/["']/g, ''))));
}
// The whole line, for what the part reader cannot follow (EP-autopilot-S01 review): a redirect into the token,
// however its path is spelled; an interpreter one-liner that names the token or sets YAD_AUTOPILOT; a write of
// YAD_AUTOPILOT=… to any file (a shell profile, .envrc), which turns it on for later commands; and a shell write to
// the Product settings (`sed -i`, `jq … > t && mv t …`) on a line that names `autopilot`.
const TOKEN_REDIRECT = /(?:>|>>|>\||&>)\s*["']?\S*?(?:^|\/)autopilot-owner(?=$|[\s;|&)'"])/i;
const SETS_VAR = /YAD_AUTOPILOT(?:_RUN)?=/;
const WRITES_FILE = /(?:^|[^<>&|0-9])(?:>|>>|>\|)\s*\S|\btee\b|\bsed\s+(?:-[^\s]*\s+)*-i|\bperl\s+(?:-[^\s]*\s+)*-[^\s]*i/;
const ONE_LINER = /\b(?:node|python3?|perl|ruby|deno|bun|osascript)\b[^;&|]*\s-(?:e|c|-eval|p)\b/;
// The Product settings under both of their names (PROJECT_FILES), as one pattern.
const SETTINGS_NAMES = [PROJECT_FILES.productConfig, PROJECT_FILES.productConfigLegacy].map((f) => f.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')).join('|');
const SETTINGS_FILE = new RegExp(`(?:${SETTINGS_NAMES})`, 'i');
const SHELL_WRITE = new RegExp(String.raw`\bsed\s+(?:-[^\s]*\s+)*-i|\bperl\s+(?:-[^\s]*\s+)*-[^\s]*i|(?:^|[^<>&|0-9])(?:>|>>|>\|)\s*\S*(?:${SETTINGS_NAMES})|\b(?:mv|cp|install|tee|dd|rsync)\b[^;&|]*(?:${SETTINGS_NAMES})`, 'i');
function lockLine(line) {
  if (TOKEN_REDIRECT.test(line)) return true;
  if (ONE_LINER.test(line) && (/autopilot-owner/i.test(line) || SETS_VAR.test(line) || (SETTINGS_FILE.test(line) && /autopilot/.test(line)))) return true;
  if (SETS_VAR.test(line) && WRITES_FILE.test(line)) return true;
  return SETTINGS_FILE.test(line) && /autopilot/.test(line) && SHELL_WRITE.test(line);
}
export const isAutopilotTokenPath = (p) => isTokenWord(p);
// EP-autopilot-S07 (R8): this clone's Autopilot stop file, <git common dir>/yad-autopilot-stop, is the person's to
// clear, always (lock on or off, in a run or not): a write, move, link or delete of it by a writer program, a
// redirect into it, an interpreter one-liner that names it, or a variable holding its path handed to a writer.
// The path may be spelled any way (`.git/…`, `"$(git rev-parse --git-common-dir)/…"`, a glob that matches it).
// Reading it, and text that only names it (a commit message), pass. `yad auto stop` writes it as the command it
// is; `yad auto stop --clear` is refused by its human-only class.
const STOP_NAME = 'yad-autopilot-stop';
// In any case: APFS finds `YAD-AUTOPILOT-STOP` as the stop file.
function isStopWord(x) {
  if (typeof x !== 'string') return false;
  const last = x.replace(/["']/g, '').replace(/\/+$/, '').split('/').pop();
  if (last.toLowerCase() === STOP_NAME) return true;
  // A glob counts when it could match the name and spells some of it (`yad-*`, `*-stop`), not a bare `*`.
  if (!/[*?[]/.test(last) || last.replace(/[*?[\]]/g, '').length < 3) return false;
  const re = new RegExp(`^${last.replace(/[\\^$.+(){}|]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
  try { return re.test(STOP_NAME); } catch { return true; }
}
// `find` options that name what it matches, and the actions that delete or run a program on each match.
const FIND_NAMES = new Set(['-name', '-iname', '-path', '-ipath', '-wholename', '-iwholename', '-regex', '-iregex']);
const FIND_ACTS = new Set(['-delete', '-exec', '-execdir', '-ok', '-okdir']);
function stopWrite(words) {
  const w = stripPrefix(words);
  if (!w.length) return false;
  const prog = programOf(w[0]);
  // Deletion by search: `find .git -name 'yad-*' -delete`, `find . -iname YAD-AUTOPILOT-STOP -exec rm {} +`.
  if (prog === 'find') {
    const names = w.some((x, i) => FIND_NAMES.has(x) && i + 1 < w.length && (isStopWord(w[i + 1]) || String(w[i + 1]).toLowerCase().includes(STOP_NAME)));
    return names && w.some((x) => FIND_ACTS.has(x));
  }
  if (!TOKEN_WRITERS.has(prog)) return false;
  return w.slice(1).some(isStopWord);
}
const STOP_REDIRECT = /(?:>|>>|>\||&>)\s*["']?\S*?yad-autopilot-stop(?=$|[\s;|&)'"])/i;
const STOP_VAR = /(?:^|[\s;&|(])[A-Za-z_]\w*=[^;&|\n]*yad-autopilot-stop/i;
const STOP_WRITER = /(?:^|[\s;&|(])(?:rm|unlink|mv|cp|ln|tee|truncate|touch|install|dd|rsync)\s/;
// `xargs` handed a writer on a line that names the stop file, or a glob matching it (`find … | xargs rm`).
const XARGS_WRITER = /\bxargs\b[^;&|]*?\s(?:rm|unlink|mv|cp|ln|tee|truncate|touch|install|dd|rsync)\b/;
const namesStop = (line) => line.toLowerCase().includes(STOP_NAME) || line.split(/[\s=]+/).some(isStopWord);
const stopLine = (line) => namesStop(line) && (STOP_REDIRECT.test(line) || (line.toLowerCase().includes(STOP_NAME) && ONE_LINER.test(line))
  || XARGS_WRITER.test(line) || (STOP_VAR.test(line) && STOP_WRITER.test(line)));
const STOP_REFUSAL = { allow: false, message: 'yad agent guard: the Autopilot stop is the person\'s to clear, never the agent\'s: writing, moving or removing this clone\'s stop file (<git common dir>/yad-autopilot-stop) and `yad auto stop --clear` are theirs. `yad auto stop` (to stop) is fine. Tell the person what you wanted to run and why; they decide.' };
// EP-autopilot-S05 (R8): the owner's choice, autopilot/<goal-id>/decision.json, is written only by `yad auto choose`,
// which is human-only. So a shell write of it is refused, always: a redirect into it, a writer program naming it
// (TOKEN_WRITERS), or an interpreter one-liner naming it. In any case (APFS). Reading it (`cat`, `rg`, `git show`) passes.
const DECISION_PATH = /(?:^|\/)autopilot\/g-[a-z0-9]+(?:-[a-z0-9]+)*\/decision\.json$/i;
const isDecisionWord = (x) => typeof x === 'string' && !/\s/.test(x) && DECISION_PATH.test(x.replace(/["']/g, ''));
function decisionWrite(words) {
  const w = stripPrefix(words);
  if (!w.length) return false;
  if (!TOKEN_WRITERS.has(programOf(w[0]))) return false;
  return w.slice(1).some(isDecisionWord);
}
const DECISION_IN_LINE = /autopilot\/g-[a-z0-9]+(?:-[a-z0-9]+)*\/decision\.json/i;
const DECISION_REDIRECT = /(?:>|>>|>\||&>)\s*["']?(?:\S*\/)?autopilot\/g-[a-z0-9]+(?:-[a-z0-9]+)*\/decision\.json(?=$|[\s;|&)'"])/i;
const decisionLine = (line) => DECISION_REDIRECT.test(line) || (DECISION_IN_LINE.test(line) && ONE_LINER.test(line));
const DECISION_REFUSAL = { allow: false, message: 'yad agent guard: the Autopilot choice is the person\'s: autopilot/<goal-id>/decision.json is written only by `yad auto choose`, which the person runs. Reading it is fine. Tell the person what you wanted to change and why; they decide.' };
// EP-autopilot-S08 (R11): a goal's run log, autopilot/<goal-id>/run-log.jsonl, is written only by yad (record.mjs
// appendRunLog), always: a redirect into it (`>>` too), a writer program naming it, or a one-liner naming it is
// refused, as for decision.json above. Reading it passes.
const RUN_LOG_PATH = /(?:^|\/)autopilot\/g-[a-z0-9]+(?:-[a-z0-9]+)*\/run-log\.jsonl$/i;
const isRunLogWord = (x) => typeof x === 'string' && !/\s/.test(x) && RUN_LOG_PATH.test(x.replace(/["']/g, ''));
function runLogWrite(words) {
  const w = stripPrefix(words);
  if (!w.length || !TOKEN_WRITERS.has(programOf(w[0]))) return false;
  return w.slice(1).some(isRunLogWord);
}
const RUN_LOG_IN_LINE = /autopilot\/g-[a-z0-9]+(?:-[a-z0-9]+)*\/run-log\.jsonl/i;
const RUN_LOG_REDIRECT = /(?:>|>>|>\||&>)\s*["']?(?:\S*\/)?autopilot\/g-[a-z0-9]+(?:-[a-z0-9]+)*\/run-log\.jsonl(?=$|[\s;|&)'"])/i;
const runLogLine = (line) => RUN_LOG_REDIRECT.test(line) || (RUN_LOG_IN_LINE.test(line) && ONE_LINER.test(line));
// The two record files by their names, wherever the words put them: `dd of=<file>`; a copy or move of a file by
// that name into a goal's folder (`cp /tmp/run-log.jsonl autopilot/g-y/`); and, on a line that enters a goal's
// folder (`cd autopilot/g-y && …`), a redirect into or a writer naming the bare file name. Always on. Reads pass.
const RECORD_NAMES = { 'run-log.jsonl': 'runlog', 'decision.json': 'decision' };
const GOAL_DIR = /(?:^|\/)autopilot\/g-[a-z0-9]+(?:-[a-z0-9]+)*(?:\/\.?)?$/i;
const recordRefusal = (kind) => (kind === 'decision' ? DECISION_REFUSAL : RUN_LOG_REFUSAL);
// `git checkout <ref> -- <path>`, `git restore [--source=<ref>] <path>`: a path that is a record file, or a folder
// that holds them (`autopilot/`, `autopilot/g-y`), puts back an older one: refused, always.
const HOLDS_RECORDS = /^(?:\.\/)?(?:[^\s]*\/)?autopilot(?:\/(?:g-[a-z0-9]+(?:-[a-z0-9]+)*)?)?\/?$/i;
function gitRestoresRecord(words) {
  const g = gitArgs(words);
  if (!g || !['checkout', 'restore'].includes(g[0])) return null;
  // Paths: after `--`; else, for checkout, every word but the first (the ref or branch); for restore, every word.
  const dd = g.indexOf('--');
  const plain = g.slice(1).filter((x) => !String(x).startsWith('-'));
  const paths = dd >= 0 ? g.slice(dd + 1) : g[0] === 'checkout' ? plain.slice(1) : plain;
  for (const raw of paths) {
    const a = String(raw).replace(/["']/g, '');
    if (isDecisionWord(a)) return DECISION_REFUSAL;
    if (isRunLogWord(a) || HOLDS_RECORDS.test(a)) return RUN_LOG_REFUSAL;
  }
  return null;
}
function recordDirWrite(words) {
  const restored = gitRestoresRecord(words);
  if (restored) return restored;
  const w = stripPrefix(words);
  if (!w.length || !TOKEN_WRITERS.has(programOf(w[0]))) return null;
  const args = w.slice(1).map((x) => String(x).replace(/["']/g, ''));
  for (const a of args) {
    const v = a.replace(/^of=/, '');
    if (v !== a && (isRunLogWord(v) || isDecisionWord(v))) return recordRefusal(isDecisionWord(v) ? 'decision' : 'runlog');
  }
  if (args.some((a) => GOAL_DIR.test(a))) {
    const named = args.map((a) => RECORD_NAMES[a.split('/').pop().toLowerCase()]).find(Boolean);
    if (named) return recordRefusal(named);
  }
  return null;
}
// A line that enters autopilot/ (or a folder under it) with `cd` or `pushd`, and then writes a record file by a
// relative name (`run-log.jsonl`, `g-y/decision.json`), or restores one from git.
const CD_GOAL = /\b(?:cd|pushd)\s+["']?[^\s;&|]*autopilot(?:\/[^\s;&|]*)?["']?(?=$|[\s;&|)])/i;
const BARE_REDIRECT = /(?:>|>>|>\||&>)\s*["']?(?:\S*\/)?(run-log\.jsonl|decision\.json)(?=$|[\s;|&)'"])/i;
const BARE_WRITER = /(?:^|[\s;&|(])(?:rm|unlink|mv|cp|ln|tee|truncate|touch|install|dd|rsync|sed|perl|chmod|git\s+(?:checkout|restore))\s[^;&|]*?(?:^|[\s=/'"])(run-log\.jsonl|decision\.json)(?=$|[\s;|&)'"])/i;
function recordFileLine(line) {
  if (!CD_GOAL.test(line)) return null;
  const m = BARE_REDIRECT.exec(line) ?? BARE_WRITER.exec(line);
  return m ? recordRefusal(RECORD_NAMES[m[1].toLowerCase()]) : null;
}
const RUN_LOG_REFUSAL = { allow: false, message: 'yad agent guard: an Autopilot run log, autopilot/<goal-id>/run-log.jsonl, is written only by yad itself: its stops, warnings and notices are the record the owner reads. Reading it is fine. Tell the person what you wanted to change and why; they decide.' };
// EP-autopilot-S08 (R10, architecture D3): the command stop rules of cli/auto/stops.mjs, applied only inside an
// Autopilot run. The hook works the run's context out from its OWN environment (YAD_AUTOPILOT_RUN set, whatever the
// lock says: EP-autopilot-run-S02 R1) and hands it to the worker: `{ goalId, runId, product, productFound, repo,
// branch, pushed, defaultBranch, defaultBranches }`. With none set, no command
// rule applies, so a classic session in a locked project is judged exactly as before. A fired rule refuses the
// command and its verdict carries `stop: { rule, trigger }`, plain text only, for the hook to record once.
let guardRun = null;
// Set for the line being judged (depth 0): it switches branches or changes a git setting (S2's branchUnknown).
let lineMovesBranch = false;
// Also another work tree or git folder (`-C`, `--git-dir`, `--work-tree`, GIT_DIR=, GIT_WORK_TREE=, `worktree`) and a
// moved HEAD (`symbolic-ref HEAD`): the branch a later push or merge runs on is then not the session's.
const MOVES_BRANCH = /\bgit\b[^;&|\n]*?\s(?:checkout|switch|config|worktree|symbolic-ref|-C|--git-dir|--work-tree|branch\s+(?:\S+\s+)*?(?:-[a-zA-Z]*[fFmMcC][a-zA-Z]*|--force|--move|--copy))(?=$|[\s;&|)'"=])|\bGIT_(?:DIR|WORK_TREE|COMMON_DIR)=/;
export function setGuardRun(ctx) {
  const was = guardRun;
  guardRun = ctx && typeof ctx === 'object' ? { ...ctx } : null;
  return was;
}
// The guard's view of one command part, for the command rules: the words past the env prefix, the git and yad
// arguments, and whether it is a force push (the guard's own parsers).
export function commandView(part) {
  const yad = yadArgs(part);
  return { words: stripPrefix(part), git: gitArgs(part), yad, yadCmd: yad ? yadWords(yad) : null, forcePush: forcePush(part) };
}
// A redirect into or out of a secret file (`> .env`, `< id.key`), in a run: S4.
const SECRET_REDIRECT = /(?:<|>|>>|>\||&>)\s*["']?(?:\S*\/)?(?:\.env(?:\.[^\s;|&)'"]*)?|[^\s;|&)'"/]*\.(?:pem|key)|secrets[^\s;|&)'"/]*)(?=$|[\s;|&)'"])/i;
const TRIGGER_MAX = 200;
// R11: a write target that is a `.git` folder or one of S5's paths. The guard does not know the folder a line runs
// in, so the target is judged at each of its folder boundaries (`/w/.claude/x`, `$(git rev-parse --show-toplevel)/checks/x`,
// `cli/../.claude/x`), as written and in lower case: the safe side, so `src/hooks/x` counts too. A name with a glob
// counts as each S5 name (or `.git`) it could match, since a shell expands it (`.gi?/config`). Linear in the parts:
// S5's paths are at most two names deep, so three names from each boundary are enough.
const SELF_GLOB_NAMES = ['.git', ...SELF_NAMES];
function selfNameOptions(seg) {
  const low = seg.toLowerCase();
  if (!/[*?[]/.test(low)) return low === seg ? [seg] : [seg, low];
  let re;
  try { re = new RegExp(`^${low.replace(/[\\^$.+(){}|]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i'); } catch { return SELF_GLOB_NAMES; }
  // CODEOWNERS is matched as written, so it is offered in capitals too.
  const hits = SELF_GLOB_NAMES.filter((x) => re.test(x)).flatMap((x) => (x === 'codeowners' ? [x, 'CODEOWNERS'] : [x]));
  return hits.length ? hits : [low];
}
function isSelfWord(x) {
  if (typeof x !== 'string' || !x) return false;
  const segs = [];
  for (const seg of x.replace(/["'\\]/g, '').split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') { segs.pop(); continue; }
    segs.push(seg);
  }
  const opts = segs.map(selfNameOptions);
  if (opts.some((o) => o.some((n) => n.toLowerCase() === '.git'))) return true;
  for (let i = 0; i < opts.length; i++) {
    let tails = [''];
    for (let k = i; k < Math.min(i + 3, opts.length); k++) {
      tails = tails.flatMap((t) => opts[k].map((o) => (t ? `${t}/${o}` : o)));
      if (pathRules({ paths: tails }).some((h) => h.id === 'S5')) return true;
    }
  }
  return false;
}
function runStop(hit, text) {
  // The owner's decision (2026-12-16): an S4 trigger holds only the program names, never an argument or value.
  // `exact`: the rule's own words are the trigger (a push whose target is not known).
  const trigger = hit.exact ? hit.trigger : hit.id === 'S4' ? maskTrigger(String(text)).slice(0, TRIGGER_MAX) : String(text).slice(0, TRIGGER_MAX);
  return { allow: false, message: `yad agent guard: Autopilot stop ${hit.id} (${hit.name}): ${hit.trigger}, inside an Autopilot run. The command was not run. The stop is written to the goal's run log and the owner is told; only the owner resumes.${hit.hint ? ` Next time, ${hit.hint}.` : ''} Do not try another way to do it.`, stop: { rule: hit.id, trigger } };
}
// EP-autopilot-S07 (R9, architecture D3): inside an Autopilot run (YAD_AUTOPILOT_RUN set in the hook's own
// environment, worked out by cli/hook.mjs and handed to the worker), an agent may not turn the
// committed kill switch off. Outside a run `yad unkill` is judged as it always was.
let guardInRun = false;
export function setGuardInRun(on) {
  const was = guardInRun;
  guardInRun = on === true;
  return was;
}
const UNKILL_REFUSAL = { allow: false, message: 'yad agent guard: inside an Autopilot run, `yad unkill` is the person\'s, never the agent\'s: the kill switch stops the run, and an agent may not turn it off. Tell the person why you wanted it off; they decide.' };
const LOCK_REFUSAL = { allow: false, message: 'yad agent guard: the Autopilot lock is the person\'s to turn on or off, never the agent\'s: setting YAD_AUTOPILOT or YAD_AUTOPILOT_RUN (for a command, exported, or written to a file), changing `autopilot` in .sdlc/product.json, and making, changing or removing ~/.config/yadflow/autopilot-owner, are theirs. Tell the person what you wanted to run and why; they decide. (Only text in a commit message? Write the message to a file with your editor and use `git commit -F <file>`.)' };

// EP-autopilot-run-S02 R8-R10: inside a run, git, gh, glab and yad only read. A refusal, not a stop: nothing is
// written, since an agent may try `git commit` out of habit and the runner commits anyway. Every list here is an
// allow-list, so an alias, an extension or a new subcommand is refused. The first refusal of a line is held in
// `heldRun` and given only when nothing else on the line refuses.
let heldRun = null;
const runRefusal = (what, why = 'A run session only reads, and edits files in its worktree: the runner commits, pushes, opens the PR and records each step.') => ({ allow: false,
  message: `yad agent guard: inside an Autopilot run, \`${what}\` is not the session's to run. ${why} The command was not run. Leave your change in the worktree, and say in your summary what you wanted to run.` });
const RUN_GIT_SUBS = new Set(['status', 'diff', 'log', 'show', 'blame', 'grep', 'ls-files', 'ls-tree', 'cat-file', 'rev-parse', 'merge-base', 'describe', 'shortlog',
  'add', 'rm', 'mv', 'restore', 'stash']);
// git's own options before the subcommand that a run may use. Any other is refused: an option this does not know may
// take a value (`git --attr-source status log` runs `log`), and `-c`, `--exec-path`, `--git-dir`, `--work-tree` change
// what git runs or where.
const RUN_GIT_GLOBAL = new Set(['--no-pager', '-P', '--no-optional-locks', '--literal-pathspecs', '--no-replace-objects']);
const RUN_BRANCH_LIST = new Set(['--list', '-l', '-a', '--all', '-r', '--remotes', '--show-current', '-v', '-vv', '--verbose']);
const RUN_CONFIG_READ = new Set(['--get', '--get-all', '--get-regexp', '--list', '-l']);
const RUN_CONFIG_WRITE = /^(?:--(?:add|unset|unset-all|replace-all|rename-section|remove-section|edit)|-e)$/;
// The branch-creating options of checkout and switch, by their long names: git takes any unique shortening (`--orp`).
// `--track` and `--guess` make a local branch from a remote one, so they are refused too.
const RUN_CREATE_LONG = ['--orphan', '--create', '--force-create', '--track', '--guess'];
// GitHub's older git wrapper, which runs git commands under its own name. Written with a character class so the
// E124 scan, which looks for the Product's old name, does not read it as one: this is another word.
const GIT_WRAPPER = /^h[u]b$/;
function runGitRefusal(w) {
  let i = 1;
  for (; i < w.length && w[i].startsWith('-'); i++) {
    if (w[i] === '-C') { i++; continue; }
    if (!RUN_GIT_GLOBAL.has(w[i])) return runRefusal(`git ${w[i]}`, 'In a run, git takes no option before its subcommand but -C, --no-pager, -P, --no-optional-locks, --literal-pathspecs and --no-replace-objects.');
  }
  const [sub, ...args] = w.slice(i);
  if (sub === undefined) return null;
  const upTo = args.includes('--') ? args.slice(0, args.indexOf('--')) : args;
  // What every allowed subcommand may not do: write a file anywhere, run a program (`grep -O<cmd>`), or read one
  // from anywhere (the pre-approval's risky options).
  const shortRisk = sub === 'grep' ? 'O' : GIT_RISKY_SHORT[sub] ?? '';
  for (const a of upTo) {
    const name = a.split('=')[0];
    if (a.startsWith('--') && !GIT_EXACT_SAFE.has(name) && name.length > 2 && GIT_RISKY.some((r) => r.startsWith(name))) return runRefusal(`git ${sub} ${name}`);
    if (shortRisk && /^-[A-Za-z]/.test(a) && !a.startsWith('--') && new RegExp(`^-[A-Za-z]*[${shortRisk}]`).test(a)) return runRefusal(`git ${sub} ${a.slice(0, 3)}`);
  }
  // `git stash branch <name>` makes a branch.
  if (sub === 'stash' && args[0] === 'branch') return runRefusal('git stash branch', 'In a run, a session never makes a branch: the runner made the branch for this task.');
  if (RUN_GIT_SUBS.has(sub)) return null;
  if (sub === 'checkout' || sub === 'switch') {
    const creates = upTo.some((a) => (/^-[A-Za-z]+$/.test(a) && /[bBcCt]/.test(a)) || (a.startsWith('--') && a.split('=')[0].length > 3 && RUN_CREATE_LONG.some((r) => r.startsWith(a.split('=')[0]))));
    return creates ? runRefusal(`git ${sub}`, 'In a run, `git checkout` and `git switch` may change branch, never make one: the runner made the branch for this task.') : null;
  }
  if (sub === 'branch') return args.every((a) => RUN_BRANCH_LIST.has(a)) ? null : runRefusal('git branch', 'In a run, `git branch` only lists (`--list`, `-a`, `-r`, `--show-current`, `-v`).');
  if (sub === 'config') return args.some((a) => RUN_CONFIG_READ.has(a)) && !args.some((a) => RUN_CONFIG_WRITE.test(a)) ? null : runRefusal('git config', 'In a run, `git config` only reads (`--get`, `--get-all`, `--get-regexp`, `--list`).');
  return runRefusal(`git ${sub}`);
}
const RUN_GH_READS = new Set(['pr view', 'issue view', 'run view', 'release view', 'repo view', 'pr list', 'issue list', 'run list', 'release list',
  'pr status', 'pr checks', 'pr diff', 'issue status', 'run watch']);
const RUN_GLAB_READS = new Set(['mr view', 'issue view', 'ci view', 'repo view', 'mr list', 'issue list', 'ci list', 'mr diff', 'ci status']);
function runPlatformRefusal(prog, w) {
  const what = [prog];
  const cmd = [];
  let i = 1;
  // Only `-R`/`--repo` (with its value) may come before or between the two command words: an option this does not
  // know may take a value (`gh pr -A view merge` runs `merge`).
  for (; i < w.length && cmd.length < 2; i++) {
    if (w[i] === '-R' || w[i] === '--repo') { i++; continue; }
    if (/^(?:--repo=|-R.)/.test(w[i])) continue;
    if (w[i].startsWith('-')) return runRefusal(`${prog} ${w[i]}`, `In a run, \`${prog}\` takes no option before its command but -R / --repo.`);
    cmd.push(w[i]);
    if (cmd[0] === 'api' || cmd[0] === 'search') { i++; break; }
  }
  what.push(...cmd);
  if (cmd[0] === 'search' && prog === 'gh') return null;
  if (cmd[0] === 'api') return apiPart(prog, w.slice(i)) ? null : runRefusal(`${prog} api`, `In a run, \`${prog} api\` only reads: a GET of a REST path (never graphql), with no field.`);
  if (!cmd.length) return null;
  return (prog === 'gh' ? RUN_GH_READS : RUN_GLAB_READS).has(cmd.join(' ')) ? null : runRefusal(what.join(' '), `In a run, \`${prog}\` only reads (view, list, status, checks, diff): the runner opens and merges PRs.`);
}
function runYadRefusal(args) {
  if (args.some((a) => a === '--actor' || a.startsWith('--actor='))) return runRefusal('yad … --actor', 'The runner alone records who acted (AD2): a session never names an actor.');
  const { words, flags, help } = yadWords(args);
  // `yad hook …` and `yad capture --hook` run before yad reads `--help` (bin/yad.mjs), so for them it is no escape.
  if (help && words[0] !== 'hook' && words[0] !== 'capture') return null;
  if (words[0] === 'auto' && words[1] === 'stop' && !flags.includes('clear')) return null;
  return classify(words, flags) === 'read' ? null : runRefusal(`yad ${words.join(' ')}`.trim(), 'In a run, a session runs only the yad commands that read: the runner records each step.');
}
// The run's read-only refusal for one part, or null.
// A variable that makes git (or a program it starts) run a command or read other settings: `GIT_EXTERNAL_DIFF`,
// `GIT_CONFIG_COUNT`/`_KEY_n`/`_VALUE_n`, `GIT_CONFIG_PARAMETERS`, `GIT_EDITOR`, `GIT_SSH_COMMAND`, the editor and
// pager. In a run it is refused when set for a command, alone (`set -a` exports it), or with `export`.
const RUN_GIT_VAR = /^(?:GIT_[A-Za-z0-9_]*|EDITOR|VISUAL|PAGER|LESSOPEN|LESSCLOSE)=/;
function runReadOnly(part) {
  const w = stripPrefix(part);
  const lead = part.slice(0, part.length - w.length);
  const declares = w.length && ['export', 'declare', 'typeset', 'local', 'readonly'].includes(w[0]) ? w.slice(1) : [];
  const v = [...lead, ...declares].find((x) => RUN_GIT_VAR.test(x));
  if (v) return runRefusal(v.split('=')[0], 'In a run, a session sets no git, editor or pager variable: each can make git run another program.');
  if (!w.length) return null;
  const prog = programOf(w[0]);
  const lc = prog.toLowerCase();
  // A case-blind file system (macOS) runs `GIT` as git: the program is judged by its name as written in lower case.
  if (['git', 'gh', 'glab', 'yad', 'yad.mjs'].includes(lc) && prog !== lc) return runRefusal(prog, 'Write the program name in lower case.');
  if (/^git-/.test(lc) || GIT_WRAPPER.test(lc)) return runRefusal(prog, 'In a run, git runs only as `git`, so its subcommand is judged.');
  if (lc === 'git') return runGitRefusal(w);
  if (lc === 'gh' || lc === 'glab') return runPlatformRefusal(lc, w);
  const args = yadArgs(part);
  return args ? runYadRefusal(args) : null;
}

// The four refusals for one part's words.
function partVerdict(part) {
  if (autopilotVar(part) || tokenWrite(part)) return LOCK_REFUSAL;
  if (stopWrite(part)) return STOP_REFUSAL;
  if (decisionWrite(part)) return DECISION_REFUSAL;
  if (runLogWrite(part)) return RUN_LOG_REFUSAL;
  const toDir = recordDirWrite(part);
  if (toDir) return toDir;
  // Inside a run, the command stop rules come before the classic refusals, so a force push names S1.
  if (guardRun) {
    const hit = commandStops(commandView(part), { ...guardRun, ...(lineMovesBranch ? { branchUnknown: true } : {}) })[0];
    if (hit) return runStop({ id: hit.id, name: hit.rule.name, trigger: hit.trigger, hint: hit.hint, exact: hit.exact }, stripPrefix(part).join(' '));
  }
  const args = yadArgs(part);
  if (args) {
    const { words, flags, help } = yadWords(args);
    if (guardInRun && !help && words[0] === 'unkill') return UNKILL_REFUSAL;
    if (!help && classify(words, flags) === 'human-only') {
      return { allow: false, message: `yad agent guard: \`yad ${words.join(' ')}${flags.includes('manual') ? ' --manual' : ''}\` is the person's to run, never the agent's (an approval, a gate comment or advance or reopen, or a commit past the ledger guard). Ask the person to run it themselves — in Claude Code they type it with \`!\` in front — then confirm by reading (\`yad gate status\` / \`yad guide --json\`).` };
    }
  }
  if (platformApproval(part)) {
    return { allow: false, message: 'yad agent guard: approving or merging a PR/MR is the person\'s, never the agent\'s (the yadflow rules), even when your login could. Give the person the link and the exact steps, wait, then confirm by reading (`yad gate status` / `yad guide --json`).' };
  }
  if (hookSkip(part)) {
    return { allow: false, message: 'yad agent guard: skipping the git hooks (`--no-verify`, `-n`, `YAD_HOOK_DISABLE`, `core.hooksPath`) is the person\'s, never the agent\'s (the yadflow rules): it is the door past the ledger guard. When a hook refuses a commit, follow its message; if the commit must go through, the person runs `yad commit --manual --reason "<why>"` themselves (`!` in front in Claude Code).' };
  }
  if (forcePush(part)) {
    return { allow: false, message: 'yad agent guard: a force push is never the agent\'s (the yadflow rules). Tell the person why the push was refused and what a force push would overwrite; if it is needed, they run it themselves.' };
  }
  // Inside a run, git, gh, glab and yad only read (R8-R10): held, never returned here (see agentGuardDecision).
  if (guardRun && !heldRun) heldRun = runReadOnly(part);
  return { allow: true };
}
const TOO_MANY_BRACES = { allow: false, message: 'yad agent guard: this command\'s brace lists expand to too many words, or a word with them is too long, to judge. Write the words out, quote them, or run it as separate commands.' };
const TOO_DEEP = { allow: false, message: 'yad agent guard: this command nests `$(…)`, backticks or `bash -c` too deep to judge. Run it as separate commands.' };
// Text that reaches a shell (#498, rows 1, 2, 8). A path as the shell finds it again: `./f` and `d/../f` are `f`.
const normPath = (p) => path.posix.normalize(p).replace(/^(?:\.\/+)+/, '');
// At most this many texts are kept for one file; running a file with more is refused, and so is reading one
// into anything a shell then runs.
const FILE_TEXTS = 64;
// What a read of a file past these limits gives: a text that refuses the line once a shell would run it, so a
// file only printed (`cat notes.md`) is not refused for its size (#498 review).
const OVER = '\0yad-guard-too-much-written\0';
// Every text a file may hold when it is read (each write, and each reading of the whole run of `>>`), or null
// when it holds too many, or too much text was read from files in all (each read is judged again, so this keeps
// it linear).
function fileTexts(p) {
  const key = normPath(p);
  const f = files.map.get(key);
  files.seen.push([key, f ? f.v : 0]);
  if (!f) return [];
  if (f.over || f.texts.size > FILE_TEXTS) return null;
  const out = [...f.texts];
  for (const a of f.all ?? []) if (!f.texts.has(a)) out.push(a);
  for (const t of out) if ((files.judged += t.length) > MAX_JUDGED) return null;
  // #518: the readings with no newline after a write that printed none are kept APART (`out.glued`), never in
  // the list: readings are paired by their place, and one put among them moves the pairs main makes (review 1).
  const glued = [];
  for (const a of [...(f.allOpen ?? []), ...(f.gluedTexts ?? [])]) if (!f.texts.has(a) && !glued.includes(a)) glued.push(a);
  for (const t of glued) if ((files.judged += t.length) > MAX_JUDGED) return null;
  if (glued.length) out.glued = glued;
  // The file's last write ended with no newline, so what is read after it runs on into its last line.
  if (f.open) out.open = true;
  return out;
}
// A write of `texts` (the readings of what a part prints) to a file: added to its texts, never replacing one.
// `all` holds the readings of the whole file, should every write before have run: `>>` joins each reading of
// what was there with each new one (side by side, as zipJoin does).
function writeFile(target, texts, append) {
  files.writes++;
  const key = normPath(target);
  let f = files.map.get(key);
  if (!f) files.map.set(key, (f = { texts: new Set(), all: null, allOpen: null, gluedTexts: null, open: false, over: false, v: 0 }));
  if (append) files.appends++;
  const size = f.texts.size;
  const oldAll = f.all;
  const oldAllOpen = f.allOpen;
  const wasOver = f.over;
  const wasOpen = f.open;
  const gluedSize = f.gluedTexts?.size ?? 0;
  for (const t of texts) if (t !== '') f.texts.add(t);
  for (const t of texts.glued ?? []) if (t !== '' && !f.texts.has(t)) (f.gluedTexts ??= new Set()).add(t);
  // Joined one by one, not through zipJoin's reduce, so a long run of `>>` stays linear (#498 review).
  // #518: `allOpen` is the same run read with no newline after a write that printed none (`printf 'gh pr ' > f;
  // echo merge 1 >> f`), beside `all`, which keeps the newline reading. One list beside the other: linear too.
  if (append) {
    if (texts.length) {
      const old = f.all;
      if (old === null) { f.all = texts.slice(); f.allOpen = texts.glued?.length ? [...texts.glued, ...texts] : null; } else {
        const prior = f.allOpen ?? old;
        // The run kept apart also takes the new write's own readings kept apart (a `printf` format with its escapes
        // made), first, so they meet the first reading of what is there: this run pairs with nothing else, so the
        // order moves no reading main pairs.
        const next = texts.glued?.length ? [...texts.glued, ...texts] : texts;
        const n = Math.max(old.length, texts.length);
        const m = Math.max(prior.length, next.length);
        const glued = f.open || f.allOpen !== null || next !== texts;
        f.all = [];
        f.allOpen = glued ? [] : null;
        for (let j = 0; j < n; j++) f.all.push(`${old[Math.min(j, old.length - 1)]}\n${texts[Math.min(j, texts.length - 1)]}`);
        if (glued) for (let j = 0; j < m; j++) f.allOpen.push(`${prior[Math.min(j, prior.length - 1)]}${f.open ? '' : '\n'}${next[Math.min(j, next.length - 1)]}`);
      }
      f.open = !!texts.open;
    }
  } else {
    for (const a of f.all ?? []) if (a !== '') f.texts.add(a);
    for (const a of f.allOpen ?? []) if (a !== '' && !f.texts.has(a)) (f.gluedTexts ??= new Set()).add(a);
    f.all = texts.length ? texts.slice() : null;
    f.allOpen = texts.glued?.length ? [...texts.glued, ...texts] : null;
    f.open = !!(texts.length && texts.open);
  }
  if ((f.all && (f.all.length > FILE_TEXTS || f.all.some((a) => a.length > MAX_JUDGED))) || (f.allOpen && (f.allOpen.length > FILE_TEXTS || f.allOpen.some((a) => a.length > MAX_JUDGED))) || (f.gluedTexts?.size ?? 0) > FILE_TEXTS) { f.all = null; f.allOpen = null; f.gluedTexts = null; f.over = true; }
  // A new version only when a read would now give something else.
  const same = (a, b) => a === b || (a !== null && b !== null && a.length === b.length && a.every((x, j) => x === b[j]));
  if (f.v === 0 || f.texts.size !== size || (f.gluedTexts?.size ?? 0) !== gluedSize || !same(oldAll, f.all) || !same(oldAllOpen, f.allOpen) || f.over !== wasOver || f.open !== wasOpen) f.v = ++files.version;
}
// The text each part is fed (its heredocs and here-strings), grouped once by part. A here-string's `$(…)` is also
// read with its printed text in place (#498, row 2), one level deep: `bash <<< "$(echo '…; gh pr merge 5')"`.
function fedOf(parts, mode, deep) {
  const fed = new Map();
  const add = (n, t) => { if (!fed.has(n)) fed.set(n, []); fed.get(n).push(t); };
  for (const x of parts.bodies) add(x.part, x.text);
  for (const x of parts.herestrings) {
    add(x.part, x.text);
    if (deep && x.subst) {
      const s = spellWord(x.subst, mode, true);
      if (s === null) return null;
      for (const ws of s) add(x.part, ws.join(' '));
      // Kept apart (`fed.apart`), as spellWord keeps them: `fed` heads printedOf's paired list (#518 review 2).
      for (const ws of s.glued ?? []) { fed.apart ??= new Map(); if (!fed.apart.has(x.part)) fed.apart.set(x.part, []); fed.apart.get(x.part).push(ws.join(' ')); }
    }
  }
  return fed;
}
// What part `n` prints, read from each of its spellings `lists` (words with the prefix stripped): the text it is
// fed, `echo`'s words, `printf`'s two readings, and every text a `cat <file>` may hold (#498, row 8), with the
// files of one `cat` also joined. `input` is what it reads from a pipe or a `<` file, which `cat` (with no file,
// or `-`) and `tee` print. A file read past its limits gives OVER; null when its joins are too long (see zipJoin).
function printedOf(fed, n, lists, input = []) {
  const out = [];
  const add = (...xs) => { for (const x of xs) { if ((built.n += x.length + 64) > BUILT_CHARS) throw Object.assign(new Error('output reading budget exceeded'), { code: 'YAD_GUARD_OUTPUT_LIMIT' }); out.push(x); } };
  for (const x of fed.get(n) ?? []) add(x);
  // #518: readings kept APART from the list (`out.glued`): those with no newline where a text printed none, and a
  // `printf` format with its escapes made. In the list they would move the pairs the joins make by place (review 1).
  const apart = [];
  for (const pw of lists) {
    if (!pw.length) continue;
    const prog = programOf(pw[0]);
    // Only `echo`'s leading options are options: `echo git commit -n` prints the `-n` (#498 review). zsh's `-`
    // (and `print`'s `--`) ends them and is not printed; `print -f` takes a format, as printf does.
    if (prog === 'echo' || prog === 'print') {
      let k = 1;
      let format = false;
      while (k < pw.length && (prog === 'echo' ? /^-[neE]+$/ : /^-[A-Za-z]+$/).test(pw[k])) { if (prog === 'print' && pw[k].includes('f')) format = true; if (pw[k].includes('n')) out.open = true; k++; }
      add(pw.slice(k).join(' '));
      // `\c` ends the output with no newline (zsh's echo always reads it, bash's with -e); `print -f` adds none, as printf.
      if (pw.slice(k).some((x) => x.includes('\\c')) || (format && !endsInNewline(pw[k] ?? ''))) out.open = true;
      // And its text with the escapes made (zsh's echo makes them, bash's with -e), apart.
      const made = printfEscapes(pw.slice(k).join(' '));
      if (made !== pw.slice(k).join(' ')) apart.push(made);
      // And main's reading, every `-n`/`-e`/`-E` word dropped wherever it stands: judged on its own, as main
      // judged it, and kept out of the joins (in the list, it moved the readings the joins pair, #498 review).
      if (prog === 'echo') (out.alone ??= []).push(pw.slice(1).filter((x) => !/^-[neE]+$/.test(x)).join(' '));
      if (pw[k] === '-' || (prog === 'print' && pw[k] === '--') || format) add(pw.slice(k + 1).join(' '));
    }
    // `printf` prints its format and its words; also its words after the format (`--` ends its options).
    if (prog === 'printf') {
      const f = pw[1] === '--' ? 2 : 1;
      add(pw.slice(1).join(' '), pw.slice(f).join(' '), pw.slice(f + 1).join(' '));
      // #518: a format that does not end in a newline prints none (`printf 'gh pr '`, `printf '%s' x`): what is
      // printed next runs on into the same line. Unknown counts as none; the newline reading is kept as well.
      if (!endsInNewline(pw[f] ?? '') || /(?:^|[^\\])(?:\\\\)*\\c/.test(pw[f] ?? '')) out.open = true;
      // And the format with its escapes made (`printf 'git push --force\n'` prints a line a shell runs), apart.
      const made = printfEscapes(pw.slice(f).join(' '));
      if (made !== pw.slice(f).join(' ')) apart.push(made);
    }
    if (prog === 'cat' || prog === 'tee') {
      // A word read past its limits stays, even as an option (`cat -$(cat f)` may be `cat -- h`, #498 review).
      const args = pw.slice(1).filter((a) => !a.startsWith('-') || a === '-' || (prog === 'cat' && a.includes(OVER)));
      if (prog === 'tee' || !args.length || args.includes('-')) { for (const x of input) add(x); for (const x of input.glued ?? []) apart.push(x); if (input.open) out.open = true; }
      if (prog === 'cat') {
        const per = [];
        for (const a of args) {
          if (a === '-') continue;
          // A file name read past its limits (`cat $(cat f)`): the file it names is unknown, so is what it prints
          // (#498 review: it read as no file, and `cat $(cat f) | bash` was let through).
          // Each file word costs a lookup and a list, counted too (#498 review: many words, each read again per reading).
          if ((built.n += 64 + a.length) > BUILT_CHARS) return null;
          if (a.includes(OVER)) { fileTexts(a); per.push([OVER]); continue; }
          const t = fileTexts(a);
          per.push(t === null ? [OVER] : t.length ? t : ['']);
        }
        // Every reading, empty ones too: the joins pair readings by their place, so dropping one moves the rest
        // (#498 review). Their memory is bounded by BUILT_CHARS.
        for (const t of per) { for (const x of t) add(x); for (const x of t.glued ?? []) apart.push(x); }
        if (per.length > 1) { const z = zipJoin(per); if (z === null) return null; for (const x of z) add(x); for (const x of z.glued ?? []) apart.push(x); }
        if (per.length && per[per.length - 1].open) out.open = true;
      }
    }
  }
  for (const t of fed.apart?.get(n) ?? []) apart.push(t);
  // What its spellings kept apart print (#518 review 2): read the same way, every reading of it kept apart.
  if (lists.glued?.length) {
    const more = printedOf(new Map(), n, lists.glued, input);
    if (more === null) return null;
    for (const t of more) apart.push(t);
    for (const t of more.glued ?? []) apart.push(t);
    if (more.open) out.open = true;
  }
  if (apart.length) out.glued = apart;
  return out;
}
// Does a printf format (or `print -f`'s) end in a newline: a real one, or `\n` after an even run of backslashes
// (`\\n` prints a backslash and an n).
const endsInNewline = (f) => f.endsWith('\n') || /(?:^|[^\\])(?:\\\\)*\\n$/.test(f);
// A printf format's escapes made, as printf makes them: `\n`, `\t`, `\\`, and `\c` (nothing after it is printed).
const printfEscapes = (s) => s.replace(/\\([ntc\\])/g, (_, e) => ({ n: '\n', t: '\t', c: '\0', '\\': '\\' }[e])).replace(/\0[\s\S]*$/, '');
// Readings side by side: the j-th joins each list's j-th reading (its last, once it has no more) by newlines, as
// their output is, so every reading is in one of them and the count stays the longest list's. Built from pieces,
// one join each, so a long `cat f f f …` stays linear (#498 review). Null once the line's BUILT_CHARS are
// spent: the line is refused. Never a text in place of the readings: a check that does not look for it would
// let them through.
// #518: a list marked `open` printed no newline at its end, so its text runs on into the next one's. Each such join
// is also made with nothing between them, as more readings after the newline ones, which are always kept — one
// more string per reading, so it stays linear. The mark is on the list, never in the text.
// What a part prints that is piped on to the next part is that part's input, not text of its own beside it: its
// missing newline is not glued to the next text (#518 review 1: `printf 'gh pr ' | cat; echo merge 1`).
const producedFor = (outs, pipedOn) => (pipedOn && outs.open ? Object.assign(outs.slice(), outs.glued ? { glued: outs.glued } : {}) : outs);
function zipCore(per, glue) {
  let n = 0;
  for (const p of per) n = Math.max(n, p.length);
  const out = [];
  for (let j = 0; j < n; j++) {
    const pieces = [];
    for (let q = 0; q < per.length; q++) {
      if ((q & 4095) === 0 && Date.now() > deadline) return [OVER];
      const x = per[q][Math.min(j, per[q].length - 1)];
      if ((built.n += x.length + 1) > BUILT_CHARS) return null;
      if (q) pieces.push(glue && per[q - 1].open ? '' : '\n');
      pieces.push(x);
    }
    out.push(pieces.join(''));
  }
  return out;
}
// The readings joined, as before, in the list; the joins with no newline after an open text (and those made with
// each list's own no-newline readings) kept APART in `.glued`, never in the list, where they would move the pairs a
// later join or a word's spelling makes by place (#518 review 1). At most two more strings per reading: linear.
function zipJoin(per) {
  const out = zipCore(per, false);
  if (out === null || (out.length === 1 && out[0] === OVER)) return out;
  const glued = [];
  const withOwn = per.some((p) => p.glued?.length);
  if (per.slice(0, -1).some((p) => p.open) || withOwn) {
    const g = zipCore(per, true);
    if (g === null) return null;
    const has = new Set(out);
    for (const x of g) if (!has.has(x)) glued.push(x);
  }
  if (withOwn) {
    const g = zipCore(per.map((p) => (p.glued?.length ? Object.assign(p.glued.slice(), { open: p.open }) : p)), true);
    if (g === null) return null;
    for (const x of g) glued.push(x);
  }
  if (glued.length) out.glued = glued;
  if (per.length && per[per.length - 1].open) out.open = true;
  return out;
}
// The readings of what a `$(…)` prints, when its text says (#498, row 2): `$(<f)`, and the `echo`, `printf`,
// `cat` and heredoc text of its parts, in order, trailing newlines dropped. One level: a `$(…)` inside is not
// read. `['']` when nothing it prints is known, null when a file read holds too much.
function subOutputs(text, mode) {
  const m = /^\s*<\s*([^\s;&|<>()$`'"\\]+)\s*$/.exec(text);
  if (m) { const t = fileTexts(m[1]); return t === null ? [OVER] : (t.length ? t : Object.assign([''], t.glued ? { glued: t.glued } : {})); }
  if (!/echo|printf|print|cat|<</.test(text.replace(/[\\'"]/g, ''))) return [''];
  // What a `$(…)` prints is read by the reading's shell too (review 2: `$(echo gh >& 1 pr merge 5)` runs the merge).
  const sp = shellParts(text, { ends: mode.ends, redir: mode.redir });
  if (sp.tooComplex) return [''];
  const fed = fedOf(sp, mode, false);
  const per = [];
  let prev = [];
  for (let k = 0; k < sp.length; k++) {
    if (Date.now() > deadline) return [OVER];
    const t = printedOf(fed, k, spellingsOf(sp, k, null), sp.piped.has(k) ? prev : []);
    if (t === null) return null;
    if (t.length) per.push(producedFor(t, sp.piped.has(k + 1)));
    prev = t;
  }
  const z = zipJoin(per);
  if (z === null) return null;
  const out = z.map((x) => x.replace(/\n+$/, ''));
  // Kept apart, as zipJoin keeps them (#518 review 1): spellWord reads them in a pass of their own.
  const apart = [...(z.glued ?? []), ...per.flatMap((p) => p.glued ?? [])].map((x) => x.replace(/\n+$/, ''));
  const res = out.length ? out : [''];
  if (apart.length) res.glued = apart;
  return res;
}
// A word with each `$(…)` replaced by a reading of what it prints, as the shell makes it: split on blanks into
// words outside double quotes (an empty one drops out), kept whole inside them. One list of words per reading,
// or null when a file read holds too much.
function spellWord(entry, mode, noSplit = false) {
  const outs = [];
  for (const s of entry.subs) { const o = subOutputs(s.text, mode); if (o === null) return null; outs.push(o); }
  const res = spellPass(entry, outs, noSplit);
  // #518: the readings a `$(…)` prints that are kept apart, in a pass of their own after main's, so they move none
  // of the pairs main's pass makes by place (review 1).
  // Returned apart (`res.glued`), never in `res`, which its callers pair by place too (review 2).
  if (res !== null && outs.some((o) => o.glued?.length)) {
    const more = spellPass(entry, outs.map((o) => (o.glued?.length ? o.glued : o)), noSplit);
    if (more === null) return null;
    if (more.length) res.glued = more;
  }
  return res;
}
function spellPass(entry, outs, noSplit) {
  let n = 1;
  for (const o of outs) n = Math.max(n, o.length);
  const res = [];
  for (let j = 0; j < n; j++) {
    const ws = [];
    let cur = '';
    let from = 0;
    let kept = false;
    entry.subs.forEach((s, q) => {
      cur += entry.word.slice(from, s.at);
      const text = outs[q][Math.min(j, outs[q].length - 1)];
      built.n += text.length + s.at - from;
      if (s.quoted || noSplit) { cur += text; kept = true; } else {
        const toks = text.split(/[ \t\n]+/);
        cur += toks[0];
        for (let t = 1; t < toks.length; t++) { if (cur !== '') ws.push(cur); cur = toks[t]; }
      }
      from = s.at + s.len;
    });
    cur += entry.word.slice(from);
    if (cur !== '' || kept) ws.push(cur);
    if (built.n > BUILT_CHARS) return null;
    res.push(ws.map(unshieldBraces));
  }
  return res;
}
// A part's spellings, prefix stripped: as written, and with the backslashes double quotes keep (#498). `subst`
// adds the spellings with each `$(…)` read for what it prints.
function spellingsOf(parts, n, subst) {
  const part = parts[n];
  const out = [stripPrefix(part)];
  const posix = parts.posix[n];
  if (posix) { const kept = part.slice(); for (const [k, v] of posix) kept[k] = v; out.push(stripPrefix(kept)); }
  if (subst) for (const s of subst) out.push(stripPrefix(s));
  // The spellings kept apart (#518 review 2): printedOf reads them into its own readings kept apart.
  if (subst?.glued?.length) out.glued = subst.glued.map(stripPrefix);
  return out;
}
// The spellings of part `n` with each `$(…)` read for what it prints (#498, row 2), whole parts with the prefix;
// null when a file read holds too much. Only the words with a `$(…)` change.
function substituted(parts, n, mode) {
  const subst = parts.subst[n];
  if (!subst) return [];
  const part = parts[n];
  const alts = new Map();
  let m = 0;
  for (const [k, e] of subst) {
    const a = spellWord(e, mode);
    if (a === null) return null;
    alts.set(k, a); m = Math.max(m, a.length);
  }
  const pass = (pick, count) => {
    const res = [];
    for (let j = 0; j < count; j++) {
      if (Date.now() > deadline) return null;
      const ws = [];
      for (let k = 0; k < part.length; k++) {
        const a = pick(k);
        // Every word is copied once per reading, so each is counted (#498 review).
        if (!a) { built.n += part[k].length + 1; ws.push(part[k]); continue; }
        for (const x of a[Math.min(j, a.length - 1)]) { built.n += x.length + 1; ws.push(x); }
      }
      if (built.n > BUILT_CHARS) return null;
      res.push(ws);
    }
    return res;
  };
  const out = pass((k) => alts.get(k), m);
  if (out === null) return null;
  // #518 review 2: the spellings each word's `$(…)` gives apart (spellWord's `.glued`), in a pass of their own and
  // returned apart (`out.glued`): in `out` they would move the spellings printedOf pairs by place.
  if ([...alts.values()].some((a) => a.glued?.length)) {
    let m2 = 0;
    for (const a of alts.values()) m2 = Math.max(m2, (a.glued?.length ? a.glued : a).length);
    const more = pass((k) => { const a = alts.get(k); return a && (a.glued?.length ? a.glued : a); }, m2);
    if (more === null) return null;
    if (more.length) out.glued = more;
  }
  return out;
}
function judgeLine(line, depth, mode = {}) {
  if (typeof line !== 'string' || !line.trim()) return { allow: true };
  if (Date.now() > deadline) return OUT_OF_TIME;
  const parts = shellParts(line, mode);
  if (parts.tooComplex) return Date.now() > deadline ? OUT_OF_TIME : TOO_MANY_READINGS;
  // The commands a `$(…)` or backticks run are judged too, three levels deep; one deeper is refused (#492).
  if (parts.subs.length && depth >= 3) return TOO_DEEP;
  // At most twice, when the first pass writes a file (#498 review): a `$(…)` is judged before the parts that write, and a
  // loop or a function may run a file a later part writes (`g(){ bash f; }; echo … > f; g`). The second pass
  // judges it all again with the files the first one saw. Only refuses more.
  // Each pass reads the files on its own budget (#498 review: the second read halved it).
  // A second pass is needed only when a read in the first saw a file a later write changed, or a `>>` ran (a
  // second append joins the text again); otherwise it would judge the same texts again (#498 CI: twice at every
  // level made `x=$(echo a > f; bash f);` repeated pass the 5 s cut-off on a slower machine).
  const judgedBefore = files.judged;
  for (let pass = 0; pass < 2; pass++) {
    files.judged = judgedBefore;
    const writesBefore = files.writes;
    const seenFrom = files.seen.length;
    const appendsBefore = files.appends;
    const v = judgeParts(parts, depth, mode);
    if (!v.allow || files.writes === writesBefore) return v;
    if (files.appends === appendsBefore && !files.seen.slice(seenFrom).some(([k, ver]) => (files.map.get(k)?.v ?? 0) !== ver)) return v;
  }
  return { allow: true };
}
// Each process substitution's inner parts are walked once per owner; nested ones walk them again, so past this
// many in all for one line the line is refused, not read on (#498 review: nested `bash <(` was quadratic).
const PROCSUB_WALK = 200000;
const TOO_MANY_PROCSUBS = { allow: false, message: 'yad agent guard: this command nests too many process substitutions (`<(…)`) to judge. Run it as separate commands.' };
function judgeParts(parts, depth, mode) {
  for (const sub of parts.subs) {
    const v = agentGuardDecision(sub, depth + 1, mode.ends ?? '', mode.redir ?? '');
    if (!v.allow) return v;
  }
  // The text each part is fed, grouped once by part (a loop over every body for every part was quadratic).
  const fed = fedOf(parts, mode, true);
  if (fed === null) return TOO_MUCH_WRITTEN;
  const printed = [];
  const printedPer = [];
  // The process substitutions each part owns (#498, row 1), and what the part before this one printed (`tee`).
  const procsubs = new Map();
  for (const p of parts.procsubs) { if (!procsubs.has(p.from - 1)) procsubs.set(p.from - 1, []); procsubs.get(p.from - 1).push(p); }
  const pipedWrites = new Map();
  for (const p of parts.pipedWrites) { if (!pipedWrites.has(p.after)) pipedWrites.set(p.after, []); for (const wr of p.writes) pipedWrites.get(p.after).push(wr); }
  let before = [];
  let walked = 0;
  const selfWrite = guardRun ? parts.redirectWrites.find(isSelfWord) : undefined;
  // A line of redirects only (`> .git/config`) has no part for the loop below to reach.
  if (selfWrite && !parts.length) return runStop({ id: 'S5', name: ruleById('S5').name, trigger: `a shell write into ${selfWrite.slice(0, 120)}`, exact: true }, selfWrite);
  for (let n = 0; n < parts.length; n++) {
    const part = parts[n];
    // Every way the shell may read this part's words (#495): as written; with a command word that expands
    // (`$(echo gh)`, `${x:-gh}`, `=gh`, `$SHELL`) dropped (it may be empty) or as each guarded program or a
    // shell; and with its unquoted brace lists expanded, with the empty words kept (zsh) and dropped (bash).
    if (Date.now() > deadline) return OUT_OF_TIME;
    const w = stripPrefix(part);
    const variants = [part];
    // The backslashes kept in double quotes (#498): what `bash -c` and `eval` re-read.
    const posix = parts.posix[n];
    if (posix) { const kept = part.slice(); for (const [k, v] of posix) kept[k] = v; variants.push(kept); }
    const braced = parts.braced[n];
    if (braced) {
      // Four readings: the first-`}` rule with the empty words kept (zsh) and dropped (bash), as before; then with
      // `$(…)`, backticks and `${…}` opaque, by the first-`}` rule with empty words kept (zsh) and by bash's own
      // rule with them dropped (#498). Duplicates are judged once.
      const readings = [{}, { drop: true }, { shield: true }, { shield: true, bash: true, drop: true }];
      const seen = new Set();
      for (const r of readings) {
        const out = [];
        let added = 0;
        for (let k = 0; k < part.length; k++) {
          if (!braced.has(k)) { out.push(part[k]); continue; }
          const raw = r.shield ? shieldExpansions(braced.get(k), mode) : braced.get(k);
          const e = raw === null ? null : braceExpand(raw, { left: BRACE_CAP }, { bash: r.bash });
          if (!e || (added += e.length - 1) > 4 * BRACE_CAP) return Date.now() > deadline ? OUT_OF_TIME : TOO_MANY_BRACES;
          // Only an expansion's empty words are dropped, as bash does; a quoted `''` is a word.
          for (const y of e) if (!(r.drop && y === '')) out.push(unshieldBraces(y));
        }
        const key = JSON.stringify(out);
        if (!seen.has(key)) { seen.add(key); variants.push(out); }
      }
    }
    // Every reading so far is one a real shell makes; the ones below are not. Each `$(…)` read for what it prints
    // (#498, row 2): `bash -c "$(cat <<'EOF' … EOF)"` runs the heredoc's text. Then the command-word guesses.
    const real = variants.length;
    const subst = substituted(parts, n, mode);
    if (subst === null) return TOO_MUCH_WRITTEN;
    // A file read past its limits whose text is the command (`$(<f)`): refused, as a shell would run it.
    // A file read past its limits, in a word of a command that is not a printer (`gh $(<f)`): refused.
    // The spellings kept apart (#518 review 2) are judged too: `variants` pairs nothing by place.
    for (const s of [...subst, ...(subst.glued ?? [])]) {
      const sw = stripPrefix(s);
      if (sw.length && (sw[0].includes(OVER) || (!PRINTERS.has(programOf(sw[0])) && sw.some((x) => x.includes(OVER))))) return TOO_MUCH_WRITTEN;
      variants.push(s);
    }
    for (const base of variants.slice()) {
      const bw = stripPrefix(base);
      const raw = base[base.length - bw.length] ?? '';
      if (bw.length && (/[$`]/.test(raw) || /^=[A-Za-z]/.test(raw))) {
        const bl = base.slice(0, base.length - bw.length);
        // Six copies of the words, counted like every other reading built (#498 review).
        let size = 0;
        for (const x of base) size += x.length + 1;
        if ((built.n += 6 * size) > BUILT_CHARS || Date.now() > deadline) return TOO_MUCH_WRITTEN;
        variants.push([...bl, ...bw.slice(1)], ...['gh', 'glab', 'git', 'yad', 'bash'].map((prog) => [...bl, prog, ...bw.slice(1)]));
      }
    }
    // The lines each variant carries (`bash -c`, `env -S`, `find -exec`, a git alias, `eval`) are judged too, as deep;
    // one deeper is refused. A shell that reads its input runs what it is fed: its own heredoc or here-string, and
    // any text an earlier part prints (a pipe, `tee`, a `cat <<EOF` body), each judged once, by the first shell.
    const carried = [];
    let readsInput = false;
    for (const vw of variants) for (const t of innerLines(vw)) carried.push(t);
    // A real shell (as written, or brace-expanded) takes all the text printed before it: through a pipe, a group
    // (`{ echo …; } | bash`), or a file it reads back. A command word only guessed to be a shell needs a real pipe:
    // otherwise any `$x` line after a docs heredoc would be judged as running it.
    let realShell = false;
    variants.forEach((vw, k) => { if (bareShell(stripPrefix(vw))) { readsInput = true; if (k < real) realShell = true; } });
    if (readsInput) {
      for (const t of fed.get(n) ?? []) carried.push(t);
      // Each text, and the texts of the parts before joined as their output is (`{ printf 'gh pr '; echo merge 5; }
      // | bash`, #498 review).
      if (realShell || parts.piped.has(n)) {
        for (const t of printed) carried.push(t);
        // Also joined by newlines, as their output is: a quote one text opens, a later one closes.
        if (printedPer.length > 1) { const z = zipJoin(printedPer); if (z === null) return TOO_MUCH_WRITTEN; for (const t of z) carried.push(t); for (const t of z.glued ?? []) carried.push(t); }
        printed.length = 0; printedPer.length = 0;
      }
    }
    // A process substitution this part runs as its script, or reads as its input (#498, row 1): what its parts
    // print, in order (`bash <(echo …)`, `source <(…)`, `bash < <(…)`, zsh's `=(…)`).
    // A command word that expands is also read as a shell (`$SHELL <(…)`), as for the part's own words.
    for (const p of procsubs.get(n) ?? []) {
      const owners = [p.owner];
      const ow0 = stripPrefix(p.owner);
      if (ow0.length && (/[$`]/.test(ow0[0]) || /^=[A-Za-z]/.test(ow0[0]))) owners.push([...p.owner.slice(0, p.owner.length - ow0.length), 'bash', ...ow0.slice(1)]);
      const maybeShell = p.maybe && (SHELLS.includes(programOf(ow0[0] ?? '')) || ['source', '.'].includes(programOf(ow0[0] ?? '')));
      const runs = maybeShell || owners.some((o) => {
        const ow = [...o, '\0'];
        const sw = stripPrefix(ow);
        return scriptAt(sw) === p.position - (ow.length - sw.length) || (p.viaStdin && bareShell(stripPrefix(o)));
      });
      if (!runs) continue;
      if ((walked += p.to - p.from) > PROCSUB_WALK) return TOO_MANY_PROCSUBS;
      const per = [];
      let prev = [];
      for (let k = p.from; k < p.to; k++) {
        if (Date.now() > deadline) return OUT_OF_TIME;
        const t = printedOf(fed, k, spellingsOf(parts, k, null), parts.piped.has(k) ? prev : []);
        if (t === null) return TOO_MUCH_WRITTEN;
        if (t.length) per.push(producedFor(t, parts.piped.has(k + 1) && k + 1 < p.to));
        prev = t;
      }
      const z = zipJoin(per);
      if (z === null) return TOO_MUCH_WRITTEN;
      for (const t of z) carried.push(t);
      for (const t of z.glued ?? []) carried.push(t);
    }
    // A file written earlier on the line (#498, row 8), run as a shell's script, through `source` or `.`, as a
    // program by its path (`./f`), or read by a shell through `<`: each text it may hold.
    const runs = new Set();
    for (const vw of variants) {
      const sw = stripPrefix(vw);
      if (!sw.length) continue;
      const k = scriptAt(sw);
      if (k >= 0) { runs.add(sw[k]); if (/[$`]/.test(sw[k]) && k + 1 < sw.length) runs.add(sw[k + 1]); }
      if (sw[0].includes('/')) runs.add(sw[0]);
      if (bareShell(sw)) for (const r of parts.reads[n] ?? []) runs.add(r);
    }
    for (const f of runs) {
      const t = fileTexts(f);
      if (t === null) return TOO_MUCH_WRITTEN;
      for (const x of t) carried.push(x);
      for (const x of t.glued ?? []) carried.push(x);
    }
    if (carried.length && depth >= 3) return TOO_DEEP;
    for (const inner of carried) {
      // A file read past its limits, run by a shell (#498, row 8).
      if (inner.includes(OVER)) return TOO_MUCH_WRITTEN;
      const v = agentGuardDecision(inner, depth + 1);
      if (!v.allow) return v;
    }
    for (const vw of variants) {
      const v = partVerdict(vw);
      if (!v.allow) return v;
    }
    // A redirect into the Autopilot token (EP-autopilot-S01 R7): `> ~/.config/yadflow/autopilot-owner`.
    if ((parts.writes[n] ?? []).some((wr) => isTokenWord(wr.target))) return LOCK_REFUSAL;
    if ((parts.writes[n] ?? []).some((wr) => isStopWord(wr.target))) return STOP_REFUSAL;
    if ((parts.writes[n] ?? []).some((wr) => isDecisionWord(wr.target))) return DECISION_REFUSAL;
    if ((parts.writes[n] ?? []).some((wr) => isRunLogWord(wr.target))) return RUN_LOG_REFUSAL;
    if (guardRun && [...(parts.writes[n] ?? []).map((wr) => wr.target), ...(parts.reads[n] ?? [])].some((x) => typeof x === 'string' && isSecretFile(x))) {
      return runStop({ id: 'S4', name: ruleById('S4').name, trigger: 'a redirect into or from a secret file' }, w.join(' '));
    }
    // EP-autopilot-run-S02 R11: in a run, a redirect into Autopilot's own safeguards (S5's paths) or into a `.git`
    // folder is an S5 stop: every redirect on the line (a part's own write targets are among them), found once per
    // line. The trigger names the target only, never what was written.
    if (selfWrite) return runStop({ id: 'S5', name: ruleById('S5').name, trigger: `a shell write into ${selfWrite.slice(0, 120)}`, exact: true }, selfWrite);
    // What this part prints or is fed, for a shell later on the line: as written, with the backslashes double
    // quotes keep (#498 review: `echo "\\'; …" | bash`), and with each `$(…)` read for what it prints.
    // `cat` and `tee` print what they read from a pipe or a `<` file too.
    const prog = w.length ? programOf(w[0]) : '';
    // What it reads keeps its no-newline mark and its readings kept apart (#518 review 1: `printf 'gh pr ' | tee f`).
    const input = parts.piped.has(n) ? Object.assign(before.slice(), before.open ? { open: true } : {}, before.glued ? { glued: before.glued.slice() } : {}) : [];
    if (prog === 'cat' || prog === 'tee') {
      for (const r of parts.reads[n] ?? []) {
        const t = fileTexts(r);
        if (t === null) { input.push(OVER); continue; }
        for (const x of t) input.push(x);
        if (t.glued) (input.glued ??= []).push(...t.glued);
        if (t.open) input.open = true;
      }
    }
    const outs = printedOf(fed, n, spellingsOf(parts, n, subst), input);
    if (outs === null) return TOO_MUCH_WRITTEN;
    for (const t of outs) printed.push(t);
    for (const t of outs.alone ?? []) printed.push(t);
    for (const t of outs.glued ?? []) printed.push(t);
    if (outs.length) printedPer.push(producedFor(outs, parts.piped.has(n + 1)));
    // The files it writes (#498, row 8): its output through `>` or `>>` (with what it is piped, which a filter
    // like `cat` or `sort` passes on), and, for `tee`, its file words.
    const passes = parts.piped.has(n) && prog !== 'cat' && prog !== 'tee';
    const written = passes ? [...outs, ...before] : outs;
    // A filter passes on what it is piped, and so its missing newline (`printf 'gh pr ' | tr a a > f`).
    if (passes) { if (outs.open || before.open) written.open = true; const g = [...(outs.glued ?? []), ...(before.glued ?? [])]; if (g.length) written.glued = g; }
    // Each file once per part (`>&f >&f …` wrote the part's text once per redirect, #498 review).
    const once = new Set();
    for (const wr of parts.writes[n] ?? []) { const key = `${wr.append}:${wr.target}`; if (!once.has(key)) { once.add(key); writeFile(wr.target, written, wr.append); } }
    for (const wr of pipedWrites.get(n) ?? []) writeFile(wr.target, outs, wr.append);
    if (prog === 'tee') {
      const append = w.slice(1).some((x) => x === '--append' || /^-[A-Za-z]*a/.test(x));
      for (const a of w.slice(1)) if (!a.startsWith('-')) writeFile(a, outs, append);
    }
    before = outs;
  }
  return { allow: true };
}

// The shell command in a harness's payload: Claude Code's `tool_input.command` (tool `Bash`), Cursor's
// `command` (`beforeShellExecution`). Anything else is not a shell call: null.
export function payloadCommand(payload) {
  if (!payload || typeof payload !== 'object') return null;
  if (typeof payload.tool_input?.command === 'string') return payload.tool_input.command;
  if (typeof payload.command === 'string') return payload.command;
  return null;
}

// Cursor's payload names its event; Claude Code's says `PreToolUse`.
export const isCursorPayload = (payload) => payload?.hook_event_name === 'beforeShellExecution' || typeof payload?.cursor_version === 'string';

// ---------------------------------------------------------------------------------------------------------------
// PRE-APPROVAL (E167, issue #353). The other half of the guard: a command line it can SEE only reads runs with no
// permission prompt. Claude Code's allow rules match the start of a command, so `Bash(gh api:*)` would also pass
// `gh api -X DELETE …`; this reads each word instead. It answers "allow" only when EVERY part of the line is one of
// the reads below, written in a form it knows; anything else gets no answer, which is the prompt the person had
// before. So a mistake here, or a hook that fails, costs a prompt, never a write. A team's own `deny` and `ask`
// rules still win over a hook's "allow" (Claude Code's rule), and `YAD_NO_PREAPPROVE=1` turns this half off.
//
// Never pre-approved, whatever the form: a secret, token, variable, key or webhook (the person's, HUMAN_ONLY_ACTS
// in cli/agent-rules.mjs), GraphQL (a mutation rides the same call as a query), any API call that is not a GET, a
// file written or a file read from outside the project, a `$(…)`, a `bash -c`, an env prefix, and any program not
// named here. What it lists is printed by `yad setup` and given to agents by `yad guide --json`.
export const PREAPPROVED = Object.freeze({
  api: 'gh api / glab api: a GET (no -X other than GET, no fields, no --input, --hostname or --cache, only an Accept header), not graphql, and no secrets, secure files, variables, tokens, keys, hooks, e-mails, triggers, integrations, services, credentials, Terraform state, schedules, CI logs, traces or artifacts, admin settings (application) or user in the path, with or without a .json-style suffix',
  git: 'git log, status, diff, show, rev-parse, ls-files, blame (no git option before them; no --output, --ext-diff, --textconv, --no-index, --contents, --show-signature or a shortening of one, no %G in a format, git diff paths inside the project; git still runs what its own config names, such as an external diff or fsmonitor)',
  jq: 'jq (a filter on the line, never from a file; no env, $ENV, import or include in it; files inside the project)',
  filters: 'head, tail, wc, grep (not -R), cut, uniq, tr, cat (files inside the project)',
  yad: 'the read-only yad commands of the settings allow list',
  gates: 'the read-only gates in checks/ (spec-link, contract-check, commit-message, lineage-check, epic-open, reconcile-debt-check, risk-map-check, verified-commits, ledger-guard, member-check), only while the file is the copy this yadflow ships',
  never: 'secrets, tokens, variables, keys, webhooks, GraphQL, API writes, file writes, $ (variables) outside single quotes, brace lists, globs, ( ), a word starting with ~ or =, $(…), bash -c, env prefixes',
});
export const PREAPPROVED_GATES = Object.freeze(['spec-link.sh', 'contract-check.sh', 'commit-message.sh', 'lineage-check.sh', 'epic-open.sh',
  'reconcile-debt-check.sh', 'risk-map-check.sh', 'verified-commits.sh', 'ledger-guard.sh', 'member-check.mjs']);
const SHIPPED_CHECKS = fileURLToPath(new URL('../skills/yad-checks/templates/checks/', import.meta.url));

// The line with its harmless redirects blanked out (`2>/dev/null`, `>/dev/null`, `&>/dev/null`, `2>&1`, `>&2`),
// or null when it has any other: a `>` to a file writes it, a `<` (a file, a heredoc, a here-string) or a
// process substitution feeds text from somewhere this does not judge. Quotes are respected, so the `>` in
// `jq '.a > 1'` is text. Null too for anything the shell EXPANDS before the program sees it, because the words
// judged here would not be the words run: a `$` outside single quotes (`"$GH_TOKEN"`, `${HOME}`, `$((…))`).
// Unquoted text is held to an ALLOW list of characters — letters, digits, `_ . / : @ % + , ^ ~ = -`, spaces and
// the separators — because bash and zsh each expand more than any list of bad ones names: a brace list
// (`{~/.ssh/id_rsa,x}`), a glob (`*`, `?`, `[`, which can reach a link out of the project), zsh's glob
// qualifiers (`file(e:cmd:)` runs cmd) and `=(cmd)` / `=ls`. So also: no `=` or `~` starting a word. One form is
// let through because neither shell expands it: a brace around one plain word (`{owner}` in a gh path, `@{u}`).
// Only a space, a tab and a newline break words: `\r`, `\v`, a no-break space are word characters to the shell,
// and a guard that read them as breaks would judge different words than the shell runs. No `#` either: where a
// comment starts depends on that same reading (a `\`-newline joins words), so a `#` gets the prompt.
// Not `^`: zsh's `extendedglob` (on in setups such as Prezto) makes it a glob.
const UNQUOTED_SAFE = /[A-Za-z0-9_./:@%+,~=-]/;
function blankHarmlessRedirects(line) {
  let out = '';
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (quote === '"' && (ch === '$' || ch === '`')) return null;
      else if (ch === '\\' && quote === '"') { out += ch + (line[i + 1] ?? ''); i++; continue; }
      out += ch;
      continue;
    }
    // An escaped character is literal, except a CR, which the guard's reader and the shell do not split alike.
    if (ch === '\\') { if (line[i + 1] === '\r') return null; out += ch + (line[i + 1] ?? ''); i++; continue; }
    if (ch === '\'' || ch === '"') { quote = ch; out += ch; continue; }
    const wordStart = i === 0 || /[ \t\n;|&]/.test(line[i - 1]);
    if ((ch === '~' || ch === '=') && (wordStart || /[=:]/.test(line[i - 1]))) return null;
    if (ch === '{') {
      const m = /^\{[A-Za-z0-9_]*\}/.exec(line.slice(i));
      if (!m) return null;
      out += m[0]; i += m[0].length - 1; continue;
    }
    if (ch === '<') return null;
    if (ch !== '>' && !UNQUOTED_SAFE.test(ch) && !/[ \t\n;|&]/.test(ch)) return null;
    if (ch !== '>') { out += ch; continue; }
    // The fd before it (`2>`) or `&>`: blanked with it.
    let start = out.length;
    while (start > 0 && /[0-9&]/.test(out[start - 1])) start--;
    if (start > 0 && !/[\s;|&]/.test(out[start - 1])) return null;
    let j = i + 1;
    if (line[j] === '(') return null;
    let dup = false;
    if (line[j] === '>') j++;
    else if (line[j] === '&') { dup = true; j++; } else if (line[j] === '|') return null;
    while (line[j] === ' ' || line[j] === '\t') j++;
    let k = j;
    while (k < line.length && !/[\s;|&<>()'"`$\\]/.test(line[k])) k++;
    const target = line.slice(j, k);
    if (!(dup ? /^[0-9]+$/.test(target) : target === '/dev/null')) return null;
    // The target ends the word: `2>/dev/null"x"` writes to `/dev/nullx`.
    if (k < line.length && !/[\s;|&)]/.test(line[k])) return null;
    out = `${out.slice(0, start)}${' '.repeat(i - start)}${' '.repeat(k - i)}`;
    i = k - 1;
  }
  return quote ? null : out;
}

// A file named on a command line, read inside the project only: no `~`, no `$`, nothing that resolves (through a
// link too) outside the project. `at` is `{ cwd, root }`: the word resolves from `cwd` and must land in `root`.
// `-` is standard input.
function insideProject(word, at) {
  if (word === '-') return true;
  if (!word || /^~|\$/.test(word)) return false;
  let root, cwd;
  // Both through realpath, so a link in either (macOS's /var is /private/var) does not make a file look outside.
  try { root = fs.realpathSync(at.root); cwd = fs.realpathSync(at.cwd); } catch { return false; }
  let full = path.resolve(cwd, word);
  try { full = fs.realpathSync(full); } catch { /* not there yet (or a glob): judged by its spelling */ }
  const rel = path.relative(root, full);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// Read a program's arguments against its options: `bool` takes no value, `value` takes one (`-n 5`, `-n5`,
// `--lines=5`, `--lines 5`), `pairs` takes two (`--arg name value`). Short options may be clustered (`-in`) while
// they take no value. `numeric` allows `-5` (head, tail). Returns the plain operands, or null for an option it
// does not know: an unknown option is never guessed at.
function operandsOf(args, { bool = [], value = [], pairs = [], numeric = false } = {}) {
  const B = new Set(bool), V = new Set(value), P = new Set(pairs);
  const ops = [];
  const values = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { ops.push(...args.slice(i + 1)); break; }
    if (a === '-' || !a.startsWith('-')) { ops.push(a); continue; }
    if (a.startsWith('--')) {
      const [name, eq] = [a.split('=')[0], a.includes('=')];
      if (B.has(name) && !eq) continue;
      if (V.has(name)) { (values[name] ??= []).push(eq ? a.slice(a.indexOf('=') + 1) : args[++i]); if (!eq && i >= args.length) return null; continue; }
      if (P.has(name) && !eq) { (values[name] ??= []).push([args[i + 1], args[i + 2]]); i += 2; if (i >= args.length) return null; continue; }
      return null;
    }
    if (numeric && /^-[0-9]+$/.test(a)) continue;
    // A short option or a cluster of them.
    for (let c = 1; c < a.length; c++) {
      const o = `-${a[c]}`;
      if (B.has(o)) continue;
      if (V.has(o)) {
        const rest = a.slice(c + 1);
        (values[o] ??= []).push(rest || args[++i]);
        if (!rest && i >= args.length) return null;
        break;
      }
      return null;
    }
  }
  return { ops, values };
}

// The tools a part may run, each judged on its own words (the program name first, bare: `./gh` is a script).
const FILTERS = {
  head: { bool: ['-q', '-v', '--quiet', '--silent', '--verbose'], value: ['-n', '-c', '--lines', '--bytes'], numeric: true },
  tail: { bool: ['-q', '-v', '-r', '--quiet', '--silent', '--verbose'], value: ['-n', '-c', '--lines', '--bytes'], numeric: true },
  wc: { bool: ['-l', '-w', '-c', '-m', '-L', '--lines', '--words', '--bytes', '--chars', '--max-line-length'] },
  cut: { bool: ['-s', '-n', '--only-delimited', '--complement'], value: ['-d', '-f', '-c', '-b', '--delimiter', '--fields', '--characters', '--bytes', '--output-delimiter'] },
  cat: { bool: ['-n', '-b', '-s', '-v', '-e', '-t', '-A', '-E', '-T', '-u', '--number', '--number-nonblank', '--squeeze-blank', '--show-all'] },
  grep: { bool: ['-i', '-v', '-c', '-n', '-E', '-F', '-G', '-o', '-q', '-w', '-x', '-l', '-L', '-h', '-H', '-s', '-r', '-z', '-a', '-I',
    '--ignore-case', '--invert-match', '--count', '--line-number', '--extended-regexp', '--fixed-strings', '--only-matching', '--quiet', '--silent',
    '--word-regexp', '--line-regexp', '--files-with-matches', '--files-without-match', '--no-filename', '--with-filename', '--recursive', '--color', '--no-messages'],
  // Not -R / --dereference-recursive: it follows every link under the folder, out of the project too.
  value: ['-e', '-m', '-A', '-B', '-C', '--regexp', '--max-count', '--after-context', '--before-context', '--context', '--include', '--exclude', '--exclude-dir'] },
};
function filterPart(prog, args, at) {
  if (prog === 'uniq') {
    const r = operandsOf(args, { bool: ['-c', '-d', '-u', '-i', '--count', '--repeated', '--unique', '--ignore-case'] });
    // A second operand is the file uniq WRITES.
    return Boolean(r && r.ops.length <= 1 && r.ops.every((f) => insideProject(f, at)));
  }
  if (prog === 'tr') {
    const r = operandsOf(args, { bool: ['-d', '-s', '-c', '-C', '--delete', '--squeeze-repeats', '--complement'] });
    return Boolean(r && r.ops.length >= 1 && r.ops.length <= 2);
  }
  const spec = FILTERS[prog];
  if (!spec) return false;
  const r = operandsOf(args, spec);
  if (!r) return false;
  // grep's first operand is its pattern, unless one came with -e.
  const files = prog === 'grep' && !r.values['-e'] && !r.values['--regexp'] ? r.ops.slice(1) : r.ops;
  if (prog === 'grep' && !r.values['-e'] && !r.values['--regexp'] && !r.ops.length) return false;
  return files.every((f) => insideProject(f, at));
}

const JQ_SPEC = { bool: ['-r', '-j', '-c', '-n', '-s', '-e', '-a', '-S', '-C', '-M', '--raw-output', '--join-output', '--compact-output', '--null-input',
  '--slurp', '--exit-status', '--ascii-output', '--sort-keys', '--color-output', '--monochrome-output', '--tab', '--seq', '--stream', '--raw-output0', '--raw-input', '-R'],
// Not -f / --from-file: the filter would come from a file this does not read (it could hold `env`); not -L.
value: ['--indent'], pairs: ['--arg', '--argjson', '--slurpfile', '--rawfile'] };
// `env` and `$ENV` print the environment, where the platform tokens live; `import` and `include` read a file
// from any path. A filter that only names a field `.env` is caught too: it gets the prompt, which is safe.
const READS_ENV = /\benv\b|\bENV\b|\$__prog_args\b|\bimport\b|\binclude\b/;
function jqPart(args, at) {
  const r = operandsOf(args, JQ_SPEC);
  if (!r) return false;
  const filter = r.ops[0];
  if (filter === undefined || READS_ENV.test(filter)) return false;
  for (const [, f] of [...(r.values['--slurpfile'] ?? []), ...(r.values['--rawfile'] ?? [])]) if (!insideProject(f, at)) return false;
  return r.ops.slice(1).every((f) => insideProject(f, at));
}

// `gh api` / `glab api`: a GET of a REST path, with only the options that keep it one.
const API_SPEC = { bool: ['--paginate', '--slurp', '-i', '--include', '--silent', '--verbose'], value: ['-X', '--method', '-H', '--header', '-q', '--jq', '-t', '--template', '-p', '--preview'] };
// (Not --cache: it writes gh's cache files, outside the project.)
// Any path segment that names a secret, token, variable, key or hook (`gpg_keys`, `webhooks`, `access_tokens`),
// a person's e-mail addresses, a pipeline trigger (its token), an integration or service (a webhook URL), a
// credential, CI logs, traces and artifacts (masking there is best effort, or none), GitLab's secure files,
// Terraform state, pipeline schedules (one lists its variables with their values) and admin settings, and
// GitLab's `user` (the caller's private e-mail).
const NEVER_PATH = /secret|secure|token|variable|key|hook|email|trigger|integration|service|credential|terraform|schedule|artifact|^logs$|^trace$|^application$|^user$/i;
function apiPart(prog, args) {
  const r = operandsOf(args, API_SPEC);
  if (!r || r.ops.length !== 1) return false;
  const methods = [...(r.values['-X'] ?? []), ...(r.values['--method'] ?? [])];
  if (methods.some((m) => String(m).toUpperCase() !== 'GET')) return false;
  if ([...(r.values['-H'] ?? []), ...(r.values['--header'] ?? [])].some((h) => !/^accept\s*:/i.test(String(h)))) return false;
  if ([...(r.values['-q'] ?? []), ...(r.values['--jq'] ?? [])].some((q) => READS_ENV.test(String(q)))) return false;
  const endpoint = r.ops[0];
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(endpoint) || /\$/.test(endpoint)) return false;
  // Decoded first, then split, so `user%2F` is two parts; each part is tested as written and without a format
  // suffix (`user.json`).
  const bare = decodeURIComponent(endpoint.split(/[?#]/)[0]);
  if (bare.replace(/^\/+/, '') === 'graphql') return false;
  if (bare.split('/').some((seg) => NEVER_PATH.test(seg) || NEVER_PATH.test(seg.replace(/\.[A-Za-z0-9]*$/, '')))) return false;
  return apiMethod([prog, 'api', ...args]) === 'GET';
}

const GIT_READS = new Set(['log', 'status', 'diff', 'show', 'rev-parse', 'ls-files', 'blame']);
// The options that write a file, read one from anywhere, or run a program. git accepts any unique shortening of a
// long option in some commands (`git blame --conten=/etc/hosts` is `--contents`), so a long option is refused
// when it is a prefix of one of these, not only when it equals one. The short ones: blame's `-S <file>`,
// ls-files' `-X <file>`, diff's `-O<file>`, in any cluster.
const GIT_RISKY = ['--output', '--output-directory', '--ext-diff', '--textconv', '--no-index', '--contents', '--open-files-in-pager', '--ignore-revs-file',
  '--exclude-from', '--exclude-per-directory', '--pathspec-from-file', '--orderfile', '--show-signature', '--rotate-to', '--skip-to'];
// Real options that happen to begin a risky one: allowed as written.
const GIT_EXACT_SAFE = new Set(['--text', '--ignore-rev', '--output-indicator-new', '--output-indicator-old', '--output-indicator-context']);
// The short options that read a file, by command: blame's `-S <file>`, ls-files' `-X <file>`, `-O<file>` (diff's
// order file). `git log -S <text>` is a search, not a file, so it stays.
const GIT_RISKY_SHORT = { blame: 'S', 'ls-files': 'X', diff: 'O', log: 'O', show: 'O' };
function gitPart(args, at) {
  if (!GIT_READS.has(args[0])) return false;
  const shortRisk = GIT_RISKY_SHORT[args[0]] ?? '';
  let afterDashes = false;
  for (const a of args.slice(1)) {
    if (a === '--') { afterDashes = true; continue; }
    // `%G…` in a format makes git check signatures, which runs gpg.
    if (/%G/.test(a)) return false;
    if (!afterDashes && a.startsWith('--')) {
      const name = a.split('=')[0];
      if (!GIT_EXACT_SAFE.has(name) && name.length > 2 && GIT_RISKY.some((r) => r.startsWith(name))) return false;
    } else if (!afterDashes && a.startsWith('-') && shortRisk && new RegExp(`^-[A-Za-z]*[${shortRisk}]`).test(a)) return false;
    // `git diff` turns to --no-index by itself when a path is outside the repo, and prints both files: every path
    // it is given must be inside the project. A ref (`main`, `origin/main`, `HEAD~1`) reads as one inside.
    else if (args[0] === 'diff' && (afterDashes || !a.startsWith('-')) && !insideProject(a, at)) return false;
  }
  return true;
}

// A read gate run from checks/, unchanged from the copy this yadflow ships.
function gatePart(prog, args, at) {
  const file = args[0] ?? '';
  const name = file.replace(/^\.\//, '');
  const m = /^checks\/([A-Za-z0-9._-]+)$/.exec(name);
  if (!m || !PREAPPROVED_GATES.includes(m[1])) return false;
  if (m[1].endsWith('.mjs') ? prog !== 'node' : !(prog === 'bash' || prog === 'sh')) return false;
  if (!insideProject(name, at)) return false;
  try {
    // A plain file only: a named pipe there would block the read, and the hook with it (#498 review).
    const local = path.resolve(at.cwd, name);
    if (!fs.statSync(local).isFile()) return false;
    return fs.readFileSync(local).equals(fs.readFileSync(path.join(SHIPPED_CHECKS, m[1])));
  } catch { return false; }
}

function yadPart(args) {
  const { words, flags } = yadWords(args);
  // yad's own reading of the words and flags must be a read too (`check --fix` is not, whatever the prefix).
  if (classify(words, flags) !== 'read') return false;
  const key = words.join(' ');
  return readAllowList().some((rule) => {
    const k = rule.slice('Bash(yad '.length, -':*)'.length);
    return key === k || key.startsWith(`${k} `);
  });
}

// What one part of the line is, when it is a read this pre-approves; else null.
function readKind(words, at) {
  if (!words.length) return null;
  const [prog, ...args] = words;
  // A bare program name: no path (a script that shares a name), no `VAR=value`, no prefix (`env`, `sudo`, …).
  if (!/^[a-z][a-z0-9_-]*$/.test(prog) || PREFIXES.has(prog)) return null;
  if ((prog === 'gh' || prog === 'glab') && args[0] === 'api') return apiPart(prog, args.slice(1)) ? `${prog} api GET` : null;
  if (prog === 'git') return gitPart(args, at) ? `git ${args[0]}` : null;
  if (prog === 'jq') return jqPart(args, at) ? 'jq' : null;
  if (prog === 'yad') return yadPart(args) ? 'a read-only yad command' : null;
  if (prog === 'bash' || prog === 'sh' || prog === 'node') return gatePart(prog, args, at) ? `the ${args[0].replace(/^\.\/|^checks\//g, '')} gate` : null;
  return filterPart(prog, args, at) ? prog : null;
}

// `{ preapproved: true, reason }` when every part of the line is a read named above, else `{ preapproved: false }`.
// It never judges a refusal: the caller asks `agentGuardDecision` first, and a refused line is never pre-approved.
// `cwd` is where the line runs (files resolve from it); `root` is the project, and `cwd` must be inside it — an
// agent that changed to `/` would otherwise make every file "inside".
export function agentGuardPreapproval(line, { cwd = process.cwd(), root = cwd } = {}) {
  const no = { preapproved: false };
  try {
    if (typeof line !== 'string' || !line.trim() || !agentGuardDecision(line).allow) return no;
    // The reader replaces these (the brace shield), so a file named with one would be judged under another name.
    if (/[\uE000-\uE002]/.test(line)) return no;
    const at = { cwd: path.resolve(root, cwd), root };
    if (!insideProject('.', at)) return no;
    const clean = blankHarmlessRedirects(line);
    if (clean === null) return no;
    if (clean.includes('`') || /\$\(/.test(clean)) return no;
    const parts = shellParts(clean);
    if (!parts.length || parts.subs.length) return no;
    const kinds = [];
    for (const words of parts) {
      const kind = readKind(words, at);
      if (!kind) return no;
      if (!kinds.includes(kind)) kinds.push(kind);
    }
    return { preapproved: true, reason: kinds.join(', ') };
  } catch {
    return no;
  }
}
