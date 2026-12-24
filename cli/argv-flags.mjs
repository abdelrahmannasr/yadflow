// The flags `yad` reads a value after (`--dir <path>`), and those it reads a list of (`--approver a --approver b`).
// Shared by the parser in bin/yad.mjs and the agent guard (cli/agent-guard.mjs), which must read a command line
// the way yad does: `yad --dir ../product gate approve …` is still `gate approve`. `-m` takes a value too.
export const VALUE_FLAGS = new Set(['--dir', '--issue', '--body-file', '--priority', '--status', '--assignee', '--date', '--sort', '--closed-since', '--type', '--message', '--task', '--ai', '--risk', '--repo', '--platform', '--base', '--title', '--scope', '--branch', '--pr', '--epic', '--team', '--body', '--out', '--since', '--until', '--member', '--format', '--reason', '--profile', '--parent', '--inherits', '--to', '--retro-ship', '--merge-commit', '--path', '--ide-targets', '--theme', '--thread', '--by', '--count', '--engagement', '--keep', '--role', '--fallback', '--detect', '--install', '--source', '--tz', '--verdict', '--ran-by', '--note', '--uid', '--run', '--via', '--kind', '--limit', '--older-than', '--from', '--logo', '--mark', '--include', '--feature',
  // EP-reported-agent-flow-S01: `yad worktree add|remove <epic> --story <story>`.
  '--story',
  // EP-foundation-first-epic-S01: `yad epic new <slug> --seed bootstrap|pack`.
  '--seed',
  // EP-foundation-first-epic-S03: `yad repo features --max <n>`.
  '--max',
  // E159: the setup answers an agent passes after asking the person.
  '--default-branch', '--design', '--design-url', '--testing', '--testing-url', '--learning', '--connect', '--coderabbit',
  // EP-autopilot-S05: `yad auto plan <goal> --id <goal-id>`, `yad auto choose <goal-id> --track … --scenario …`.
  '--id', '--track', '--scenario']);
export const LIST_FLAGS = new Set(['--signal', '--approver', '--add-repo', '--label', '--add', '--remove',
  // EP-autopilot-S05: `yad auto plan … --accept-override <ref> --accept-override <ref>`.
  '--accept-override',
  // EP-autopilot-run-S05 (R2): `yad auto choose … --confirm <ref> --confirm <ref>`. `yad report` takes the last one.
  '--confirm']);

// The value a single-value command reads from a list flag: the last one given, as a value flag kept it.
export const lastOf = (list) => (Array.isArray(list) ? list.at(-1) : list);
