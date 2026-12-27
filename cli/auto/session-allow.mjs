// EP-autopilot-run-S07 (R6, AD5; Owner decisions 5, 6, 7, 31): what an Autopilot writer session may run without asking.
// `allowList(worktree)` gives the `--allowedTools` entries for `claude -p --permission-mode dontAsk`, in this order:
//   1. the read and edit tools: each is one the guard judges inside a run (`cli/hook.mjs`, `runCallVerdict`). The
//      file tools are named in their scoped form, `Read(*)`, `Edit(*)`, `Write(*)`, `MultiEdit(*)` and
//      `NotebookEdit(*)` (Owner decision 31). Claude Code's permissions docs say a bare `Edit`, `Write` or
//      `NotebookEdit` approves paths outside the working folders too, and that its check of a shell redirect's
//      target uses the Edit rules. Scoped, a file write or a redirect target is approved only inside the working
//      folders. `Grep` and `Glob` stay bare: they only read;
//   2. read-only git: `git status`, `git diff`, `git log`, `git show`;
//   3. `bash checks/<script>` for each code gate of `yad run checks` (`CODE_GATES`) installed in the worktree as a
//      plain file, in the order the gates run.
// Under `dontAsk`, a call that matches no entry is refused without asking. The guard still judges every call.
//
// How Claude Code reads a Bash rule (its permissions docs, checked 2026-12-27): a compound command (`&&`, `||`, `;`,
// `|`, `&`, a line break) runs only when every part is allowed. So `git status && git push` is not allowed by
// `Bash(git status *)`.
//
// This depends on Claude Code refusing command substitution (`$( )` and backticks) in a command under `dontAsk`, so
// that `git log $(curl …)` does not pass as `Bash(git log *)`. The docs do not say so plainly: T10 must prove it.
//
// The file checks below (a real `checks/` folder, each gate a plain file) run once, when the session starts. After
// that only the guard's S5 rule (an edit of `checks/` is a stop) keeps the session from changing what they allowed.
//
// Three gaps, kept on purpose:
//   - Not literally "nothing else" (Owner decision 5). Under `dontAsk`, Claude Code still runs its own built-in
//     read-only commands (`ls`, `cat`, `grep`, read-only `git`, …) with no rule. Taking them away needs `--tools`,
//     which is not one of AD3's flags.
//   - Read-only git that can write (Owner decision 7). `Bash(git diff *)` and `Bash(git log *)` also allow
//     `git diff --output=<file>`, `git log --output=<file>` and `--ext-diff` (which runs a program). No
//     `--disallowedTools` rule is added: such rules match the text as written and are not a wall. Inside a run the
//     guard judges every shell command, and it is the wall for these forms.
//   - The gate rules are not safe commands. `build-test-lint.sh` runs the repo's `package.json` scripts and
//     `install-deps.sh` runs the package install, and the session can edit `package.json`, the lockfile and the
//     code they run. So a gate rule is a path to any shell command and to the network, with no guard judging what
//     runs inside it. The clean environment (`session-env.mjs`) takes away the credentials, so a push as the owner
//     fails, but it does not take away the network.
import fs from 'node:fs';
import path from 'node:path';
import { CODE_GATES } from '../run-checks.mjs';

export const ALLOW_TOOLS = Object.freeze(['Read(*)', 'Grep', 'Glob', 'Edit(*)', 'Write(*)', 'MultiEdit(*)', 'NotebookEdit(*)']);
export const ALLOW_GIT = Object.freeze(['Bash(git status *)', 'Bash(git diff *)', 'Bash(git log *)', 'Bash(git show *)']);

// A gate script name that is plain: letters, digits and `-`, ending `.sh`. No space, quote, glob, `/` or shell
// sign can reach the rule's text through it. This makes the rule well formed, not what it runs safe (see above).
const PLAIN_SCRIPT = /^[a-z0-9][a-z0-9-]*\.sh$/;

const lstat = (p) => { try { return fs.lstatSync(p); } catch { return null; } };

// The `--allowedTools` entries for a writer in `worktree` (an absolute path). `gates` is for tests.
export function allowList(worktree, { gates = CODE_GATES } = {}) {
  if (typeof worktree !== 'string' || !path.isAbsolute(worktree)) throw new TypeError('allowList: the worktree must be an absolute path');
  const out = [...ALLOW_TOOLS, ...ALLOW_GIT];
  // The checks folder itself must be a real folder: one reached through a link is not the worktree's own.
  const dir = path.join(worktree, 'checks');
  if (!lstat(dir)?.isDirectory()) return out;
  const seen = new Set();
  for (const g of gates) {
    const script = g?.script;
    if (typeof script !== 'string' || !PLAIN_SCRIPT.test(script) || seen.has(script)) continue;
    // A plain file only: a link or a folder is left out.
    if (!lstat(path.join(dir, script))?.isFile()) continue;
    seen.add(script);
    out.push(`Bash(bash checks/${script} *)`);
  }
  return out;
}
