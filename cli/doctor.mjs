// `yad doctor` — environment + state health, the complement of `yad check` (file drift).
// Five sections: environment (tools on PATH, auth), project state (config files parse and point at
// real repos), shape (what schemaVersion the files are on vs the engine), epics (each ledger loads),
// and threads (feature-thread lineage). Pure reporting: exit 1 on any FAIL, 0 with warnings.
// `--json` emits the checks for CI / bug reports.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { c, log, ok, info, warn, fail, hand, run, has, exists, isPlainObject, readJSON, readJSONStrict, readPlainJSON, readPlainFile, readPlainText, NOT_PLAIN_FILE, FILE_TOO_BIG, TOO_BIG_SAID, notPlainSaid, emitJSON, asArg, nodeSupport, nodeEndOfLife, NODE_FLOOR, NODE_SUPPORTED } from './lib.mjs';
import { VERSION, BACKUP_SUFFIX, MIRRORED_FILES, mirrorDrift, PROJECT_FILES, MODULE_CONFIG, epicFiles, DESIGN_TOOLS, TESTING_TOOLS, LEARNING_TOOLS, HOOK_ADAPTERS, CAPTURE_ADAPTERS, HOOK_WIRING, CAPTURE_WIRING, ACTIVITY_WIRING, ACTIVITY_ADAPTERS, PROTECTION_GUIDE_URL, isVerifiedLedger , productConfigPath, settingsEditHint, PRODUCT_LINK, ADVANCE_FROM_AUTOMATION, DRIVER_FROM_ASSISTANCE } from './manifest.mjs';
import { mergeHookSettings, hookMatcherFires, ideTargetsFor, agentFilesState, safeIdeTargetStateFor, hookScriptReady, miswiredGuardCommand, gitHookState, localSetupNoticeStates, localSetupNoticeAdvice, noticeCopyState, legacyModuleActions, legacyProductActions, renamedNameHits, PRODUCT_CHECK_WORKFLOWS, productProfileEffect, workflowsPassingProduct, productGateBlockers, oldProfileAdvice, gateProfileFix, linkedHookSaid } from './plan.mjs';
import { hasSiblingRepo, workspaceFileState, WORKSPACE_FILE } from './find-product.mjs';
import { planMigration } from './migrate.mjs';
import { ACTION_DIALS, ADVANCE_VALUES, isGateStep, killSwitchOn, loadAutomation, stepDef as catalogueStep, loadLedger, owedSteps, epicIds, epicRel, epicRoot, FOUNDATION_DIR, FOUNDATION_EPIC, DISCOVERY_EPIC, staleFoundationGuards, unwrittenSections, artifactBase, artifactAgrees, epicStories, laneStarted, retiredRecord, storyRetired, isValidEpicId, epicLineage, isGenesisType, readFrontmatter, stripFrontmatterComment, resolveThread, stateInvariants, contractSurfaceHash, resolveContractLock, describeLockBreak, doneStepUnapproved, workItemType, WORK_ITEM_TYPES, themeOf, themeKey, stepPhase, stepDef, matchLifecycleProfile, lifecycleProfile, LIFECYCLE_PROFILES, SENTINELS, normalizeBindings, stepsReadingBinding, optionalStepsFor, isSkippableStep, recordedRouteDisagrees, isPassed, stepStatus, claimsSkipped, STEP_STATES, isStepRecord, RECORDED_STEP_STATES, productDriftPairs } from './epic-state.mjs';
import { loadDebt } from './thread.mjs';
import { readShips } from './ledger.mjs';
import { gitHead, insideWorkspace } from './setup.mjs';
import { judgeRepo, runnable, shown as forTerminal, duplicateRepoEntries, duplicateLine, DUPLICATE_HINT } from './workspace.mjs';
import { cliFor, hostFromGitUrl, ambiguousLegacyNames, plainHost, detectPlatform } from './platform.mjs';
import { legacyLogins, stampLegacyLogins, ciPin, olderThan } from './gate.mjs';
import { checkRepo } from './riskmap-command.mjs';
import { checkCodeowners, codeownersFindings, unguardedHint, unguardedWords } from './codeowners-command.mjs';
import { RISK_MAP_FILE } from './riskmap.mjs';
import { readProtection, protectionLine, protectionJSON, hideAddresses, repoPathFromGitUrl, repoGitUrl, configuredGitUrl, shown } from './protection.mjs';
import { tracksHere } from './brain-activity.mjs';
import { readTokenPlacement, tokenLine, readExpiringProductTokens, TOKEN_NAME } from './product-token.mjs';
import { soloTeamHint, TEAM_CMD } from './people.mjs';
import { pagesWorkflowPath, pagesWorkflowFailsOnBuild, wiredPagesPlatform } from './docs.mjs';
import { indexFreshness, INDEX_FILE } from './product-index.mjs';
import { productGit, resolveDefaultBranch } from './productcommit.mjs';
import { readOwners } from './owners.mjs';
import { readMembers, judgedMemberFiles } from './members.mjs';
import { loadChoices, readToolboxFile } from './toolbox.mjs';
import { signingDoctorLine } from './signing.mjs';
import { localSetupWaiting, localSetupFixHint } from './local-setup.mjs';
import { nodePins, satisfies, nodeFix, dockerReasons, dockerState, glabConfigs } from './machine.mjs';
import { allStoryFrames, FRAMES_KEY } from './story-frames.mjs';
import { cacheFile, readCache, parseVersion, normalizeVersion, isNewer } from './update-notice.mjs';
import { ciIncludeFindings } from './ci-check.mjs';
import { previewPattern, PREVIEW_KEY } from './preview.mjs';
import { readBrand, contrastProblems, brandPath, sourceFingerprint, BRAND_FILE } from './brand.mjs';

// The design, testing and learning rows (E165 follow-up). The files are the team's, committed: `source` says
// what was found on the machine of whoever refreshed last, so a row says what was RECORDED, and the refresh
// checks this machine. A refresh with no `tool` checks the skill's default tool, not the team's, so every
// hint names it. The tool is one of DESIGN_TOOLS / TESTING_TOOLS / LEARNING_TOOLS by the time these run,
// each with a connect recipe; one that is installed but cannot be reached (signed out, its app closed)
// needs the person, not a connect step.
const connectThenRefresh = (skill, tool) => `if ${tool} is not on this machine, your agent can connect it: \`yad toolbox connect ${tool} --json\` (it asks you first); if it is, make sure it can be reached (signed in, its app open). Then run \`${skill}\` with \`action: refresh\` and \`tool: ${tool}\``;
const confirmByRefresh = (skill, tool) => `run \`${skill}\` with \`action: refresh\` and \`tool: ${tool}\` in your AI agent to check it on this machine`;

// A registered path doctor may run git in (E81): a checkout the judgement accepts — never a refused
// entry (git run in a folder the Product shaped as a repo reads its `config`, which can run a command),
// and never one reached through a link inside a repo's tree (`yad repo sync` and `refresh` skip it too).
// The repos check reports every other entry.
const isCheckout = (root, repo) => runnable(judgeRepo(root, repo));
// The same for a registry `default_branch` inside a git command to copy: a valid branch name can hold
// `;`, `|`, `$(` or start a path part with `-` (E81 review 11), so only a plain one is printed.
const branchArg = (b) => (typeof b === 'string' && /^\w[\w./-]*$/.test(b) && !b.includes('..') ? b : '<default-branch>');

const MIN_NODE = NODE_FLOOR;

// Solo mode (a lone developer): approval waived, merge + resolved threads still gate. Persisted in
// hub.json. Mirrors gate.mjs / next.mjs.
const isSolo = (productConfig) => !!(productConfig && (productConfig.solo === true || productConfig.review_gate?.solo === true));
// Is an already-resolved path nested under the project root? Repo paths are contained to the WORKSPACE
// (the root's parent, see setup.insideWorkspace), so a registered sibling resolves outside the root —
// which is what distinguishes "absent because it lives elsewhere" from "absent because it is broken".
// The path.sep suffix keeps /proj-evil from reading as inside /proj.
const underProjectRoot = (root, p) => {
  const projectRoot = path.resolve(root);
  return p === projectRoot || p.startsWith(projectRoot + path.sep);
};
// An absent path is only excused as "a sibling that lives elsewhere" when it is one the connect step
// would actually accept. A hand-edited registry pointing outside the workspace entirely (../../x) is
// corruption, and must not be reassured away as an expected sibling.
const isRegistrableSibling = (root, rpath) => insideWorkspace(root, rpath);

// Each check: { id, section, status: 'ok'|'warn'|'fail', message, hint?, …extra }
// `extra` carries structured detail for the `--json` consumer that would be unreadable in the prose
// line — e.g. the per-file shape table behind a one-sentence drift summary.
function check(checks, id, section, status, message, hint = '', extra = null) {
  checks.push({ id, section, status, message, ...(hint ? { hint } : {}), ...(extra || {}) });
}

// Where bash is missing, what that costs. The check gates are bash, but they run on the team's CI, not
// here. On Windows it costs more (E113): Claude Code runs hook commands in Git Bash and falls back to
// PowerShell without it, and the hook entries yad writes (`node "$CLAUDE_PROJECT_DIR/…"`) are bash
// spelling — so there the agent hooks do not run at all.
export const bashMissingHint = (platform = process.platform) => (platform === 'win32'
  ? 'install Git for Windows with its Git Bash (or set CLAUDE_CODE_GIT_BASH_PATH) — Claude Code runs hook commands in Git Bash, and without it yad\'s hooks do not run under Claude Code; Cursor is not affected, and the check gates run on your CI'
  : 'the check gates are bash scripts — needed only to run one here by hand; your CI runs them');

// Is there a bash this machine's agent hooks can use? Elsewhere, bash on PATH. On Windows, Git Bash —
// which the Git for Windows installer does NOT put on PATH (only `Git\cmd` is), and a `bash` that IS on
// PATH may be WSL's launcher in System32. So look where Claude Code looks: `CLAUDE_CODE_GIT_BASH_PATH`,
// then `bin\bash.exe` beside the `cmd\git.exe` on PATH.
export function hasBash({ platform = process.platform, env = process.env, runner = run } = {}) {
  if (platform !== 'win32') return has('bash');
  if (env.CLAUDE_CODE_GIT_BASH_PATH && exists(env.CLAUDE_CODE_GIT_BASH_PATH)) return true;
  const where = runner('where', ['git']);
  if (!where.ok) return false;
  return where.stdout.split(/\r?\n/).some((gitExe) => exists(path.join(path.dirname(path.dirname(gitExe.trim())), 'bin', 'bash.exe')));
}

export function envChecks(checks, { nodeVersion = process.versions.node } = {}) {
  const support = nodeSupport(nodeVersion);
  if (support === 'ok') check(checks, 'node', 'environment', 'ok', `node ${nodeVersion}`);
  // E161: end of life still runs yadflow 4, so a warning, not a failure.
  else if (support === 'end-of-life') check(checks, 'node', 'environment', 'warn', `${nodeEndOfLife(nodeVersion)} [YAD-ENV-004]`, `install Node.js ${NODE_SUPPORTED} or newer (an LTS line)`);
  else check(checks, 'node', 'environment', 'fail', `node ${nodeVersion} is below the supported range [YAD-ENV-003]`, `install Node.js ${NODE_SUPPORTED} or newer (yadflow 4 runs on ${MIN_NODE} and later)`);

  if (has('git')) check(checks, 'git', 'environment', 'ok', 'git present');
  else check(checks, 'git', 'environment', 'fail', 'git not found on PATH [YAD-ENV-001]', 'install git — every yad command needs it');

  for (const tool of ['npx', 'bash']) {
    // On Windows the bash that matters is Git Bash, found beside git rather than on PATH — say so by name.
    const name = tool === 'bash' && process.platform === 'win32' ? 'Git Bash' : tool;
    if (tool === 'bash' ? hasBash() : has(tool)) check(checks, tool, 'environment', 'ok', `${name} present`);
    else check(checks, tool, 'environment', 'warn', name === 'Git Bash' ? 'Git Bash not found' : `${tool} not found on PATH`, tool === 'npx' ? 'repomix packing will be skipped' : bashMissingHint());
  }
}

// E160a: whether commits made here are signed — this machine's git config only, so doctor makes no network
// call for it. `yad signing check` reads the account too.
export function signingChecks(checks, root) {
  const line = signingDoctorLine(root);
  check(checks, 'signing', 'environment', line.status, line.message, line.hint, { alwaysHint: true });
}

// E185 — this machine against the Product's local setup script: the steps not answered for yet. The same cheap
// reading `yad guide` makes (no gh, no network); `yad local-setup` runs every check. Silent with no script.
export function localSetupChecks(checks, root) {
  const w = localSetupWaiting(root);
  if (!w) return;
  if (w.error) { check(checks, 'local-setup', 'environment', 'warn', `local setup: ${forTerminal(w.error)}`, `${localSetupFixHint(w.error)}; \`yad local-setup\` says more`); return; }
  if (w.recordError) check(checks, 'local-setup-record', 'environment', 'warn', `local setup: this machine's record ${w.recordError} — read as empty, so every step is asked again`, 'delete it (inside .git/yad/): it only remembers which steps you did or said no to');
  const ids = [...w.pending, ...w.ask];
  if (!ids.length) return;
  check(checks, 'local-setup', 'environment', 'warn', `local setup: ${ids.length} step(s) for this machine are waiting for your answer: ${ids.join(', ')}${w.changed.length ? ` (${w.changed.length} changed since you answered)` : ''}`,
    'your agent can go through them with you: `yad local-setup` shows why each is needed and what it changes for you');
}

// #352 — the machine setup local work depends on (cli/machine.mjs): the active Node against each repo's
// pinned version, Docker where a repo asks for it, and duplicate glab config files. The Product folder and
// every registered repo cloned here are read; the rest is not this machine's to judge.
export function machineChecks(checks, root, { nodeVersion = process.versions.node, env = process.env, home = os.homedir(), platform = process.platform, runner } = {}) {
  const tilde = (p) => (p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p);
  const folders = [];
  if (exists(productConfigPath(root))) folders.push({ name: 'the Product', dir: root, id: 'product' });
  const registry = readJSON(path.join(root, PROJECT_FILES.reposRegistry), { repos: [] });
  for (const repo of Array.isArray(registry?.repos) ? registry.repos : []) {
    if (!repo || typeof repo.name !== 'string' || typeof repo.path !== 'string' || !repo.path) continue;
    const dir = path.resolve(root, repo.path);
    if (path.resolve(dir) === path.resolve(root) || !isCheckout(root, repo)) continue;
    folders.push({ name: forTerminal(repo.name), dir, id: `repo:${forTerminal(repo.name)}` });
  }

  // Node: one warning per folder with the pins the running Node does not meet; one ok line when every pin
  // read is met. A pin yad cannot read as a version is counted as skipped, never judged.
  let read = 0;
  let skipped = 0;
  let wrong = 0;
  for (const { name, dir, id } of folders) {
    const unmet = [];
    for (const { source, want } of nodePins(dir)) {
      const meets = satisfies(nodeVersion, want);
      if (meets === null) { skipped += 1; continue; }
      read += 1;
      if (!meets) unmet.push({ source, want });
    }
    if (!unmet.length) continue;
    wrong += 1;
    check(checks, `node-version:${id}`, 'environment', 'warn',
      `node ${nodeVersion} does not meet what ${name} pins: ${unmet.map((u) => `${forTerminal(u.want)} (${u.source})`).join(', ')}`,
      `${nodeFix(unmet[0].want, { env, home })} — the Node that runs yad is the active one (your version manager's default in a new shell)`);
  }
  if (read && !wrong) check(checks, 'node-version', 'environment', 'ok', `node ${nodeVersion} meets every Node version the repos pin (${read} read${skipped ? `, ${skipped} not a version yad reads` : ''})`);

  // Docker: asked only where a repo names it.
  const needs = folders.map((f) => ({ ...f, why: dockerReasons(f.dir) })).filter((f) => f.why.length);
  if (needs.length) {
    const who = needs.map((f) => `${f.name} (${f.why.join('; ')})`).join(', ');
    const state = dockerState(runner ? { runner } : {});
    if (state === 'running') check(checks, 'docker', 'environment', 'ok', `Docker is running, as ${who} needs`);
    else check(checks, 'docker', 'environment', 'warn', state === 'missing' ? `Docker is not installed, and ${who} asks for it` : `Docker is not running, and ${who} asks for it`,
      state === 'missing' ? 'install Docker (Docker Desktop, or the docker engine), start it, then run those local checks again' : 'start Docker (Docker Desktop, or the docker service), then run those local checks again — the CI runs them either way');
  }

  // glab: more than one config file.
  const confs = glabConfigs({ env, home, platform });
  if (confs.length > 1) {
    check(checks, 'glab-config', 'environment', 'warn', `glab has ${confs.length} config files: ${confs.map((f) => forTerminal(tilde(f))).join(', ')}`,
      'glab reads only one of them and ignores the other (a login saved there is not used), and warns about it on every run, which also breaks JSON for any tool that reads glab\'s output and errors together — keep the file glab\'s warning says it uses, copy into it any host it lacks from the other, then delete the other');
  }
}

// `headCount` is a count of people the caller already read (E74); the CLI passes none, a test passes one.
export function projectChecks(checks, root, { headCount = null } = {}) {
  const productPath = productConfigPath(root);
  // The file actually read (E122: product.json when it exists), named in every message below — naming
  // the old one would send a person to edit the file that is not read, which is a refused drift.
  const settingsRel = path.relative(root, productPath).split(path.sep).join('/');
  const regPath = path.join(root, PROJECT_FILES.reposRegistry);
  const verPath = path.join(root, PROJECT_FILES.version);
  if (!exists(productPath) && !exists(regPath) && !exists(verPath)) {
    check(checks, 'project', 'project', 'warn', 'no yad project here (.sdlc/ not initialised)', 'run `yad setup` to start one — environment checks above still apply');
    return null;
  }

  // version stamp
  const ver = readJSON(verPath, null);
  if (!ver) check(checks, 'cli-version', 'project', 'warn', `${PROJECT_FILES.version} missing or unreadable`, 'run `yad check --fix`');
  // The stamp is not only cosmetic: in verified mode the wired gate-sync job resolves the yadflow it
  // RUNS from it — unless hub.json pins `gate_sync_version`, a YAD_VERSION variable overrides, or the
  // stamp is not an exact release of the current major (then the job skips it and floats). So a stale
  // stamp can mean CI is running an old gate; say so, or the warning reads as bookkeeping.
  else if (ver.version !== VERSION) check(checks, 'cli-version', 'project', 'warn', `project stamped v${ver.version}, CLI is v${VERSION} — this also drives the wired gate-sync pin`, 'run `yad update --open-pr` to reconcile (it updates each repo on its own branch and opens a PR/MR; `yad update` alone changes the files here)');
  else check(checks, 'cli-version', 'project', 'ok', `version stamp matches (v${VERSION})`);
  if (ver) versionBehindCheck(checks, ver.version);

  // hub.json: parse + shape
  let productConfig = null;
  if (!exists(productPath)) {
    check(checks, 'product', 'project', 'warn', `${settingsRel} absent — local gate`, 'run `yad setup` to configure a platform');
  } else {
    let productConfigBroken = false;
    try {
      productConfig = readJSONStrict(productPath, null);
    } catch (e) {
      productConfigBroken = true;
      // Under a linked folder (#214) it is not read at all: named as such, never as a file that does not parse.
      check(checks, 'product', 'project', 'fail', `${settingsRel} ${e.folder ? notPlainSaid(e) : 'does not parse'} [${e.code || 'YAD-STATE-001'}]`, e.hint || 'fix the JSON or restore it from git');
    }
    if (productConfigBroken) { /* reported above */ }
    else if (typeof productConfig !== 'object' || Array.isArray(productConfig) || productConfig === null) check(checks, 'product', 'project', 'fail', `${settingsRel} has the wrong shape [YAD-STATE-002]`, 'expected a JSON object');
    else if (![null, undefined, 'github', 'gitlab'].includes(productConfig.platform)) check(checks, 'product', 'project', 'fail', `${settingsRel}: unknown platform '${forTerminal(productConfig.platform)}' [YAD-CFG-001]`, 'expected github, gitlab, or null');
    else {
      check(checks, 'product', 'project', 'ok', `product: ${productConfig.platform || 'local'}`);
      // E62 removed the roster. A list an older release wrote is kept on disk and decides nothing — its
      // name → login pairs only let the first sync recognise older approvals (`legacyLogins`) — so say so
      // — a team that still edits it would otherwise believe it decides something. An empty list (what a
      // solo setup used to write) says nothing about people and is left quiet.
      const r = productConfig.roster;
      const listed = Array.isArray(r) ? r.length > 0 : (r && typeof r === 'object' ? Object.keys(r).length > 0 : !!r);
      if (listed) {
        // When it can go (E64): once every older record it can place names the login. Counted with the same
        // stamp the gate writes, so this says exactly what the next gate write would still change.
        let waiting = 0;
        let unplaced = 0;
        const waitingIn = [];
        const aliases = legacyLogins(productConfig);
        const clashed = ambiguousLegacyNames(productConfig);
        for (const e of epicIds(root)) {
          try {
            const led = loadLedger(epicRoot(root, e));
            const st = stampLegacyLogins({ approvals: led.approvals, comments: led.comments }, { aliases, clashed });
            if (st.stamped) { waiting += st.stamped; waitingIn.push(e); }
            unplaced += st.unplaced;
          } catch { /* an unreadable ledger is reported by its own check */ }
        }
        const when = !productConfig.platform
          ? `nothing reads it on a Product with no platform — delete the \`roster\` key from ${settingsEditHint(root)}`
          : waiting
            ? `keep it for now: ${waiting} older approval/comment record(s) in ${waitingIn.join(', ')} still name people by roster name. The next gate write records their logins — ${isVerifiedLedger(productConfig) ? 'CI\'s run on the next merged review' : '`yad gate sync <epic>`'} — then delete the \`roster\` key from ${settingsEditHint(root)}`
            : unplaced
              ? `every older record it can place names its login now; ${unplaced} it cannot place (a name two logins share, or records that disagree about which review they are) are matched by submission time or given again on a new review — delete the \`roster\` key from ${settingsEditHint(root)} once those reviews are closed`
              : `no older record needs it any more — delete the \`roster\` key from ${settingsEditHint(root)}`;
        check(checks, 'people:roster-unused', 'project', 'warn',
          `${settingsRel} has a \`roster\` that no longer decides who approves — a gate needs one approval (not the author's own) from anyone with access`,
          when);
        // Those pairs are exact only when the roster is: a name two logins share cannot say which person an
        // older record means. Named here, because on an open review that approval may then have to be given
        // again. (A name equal to ANOTHER entry's login is exact — a record under a name was written from
        // that entry, and an unlisted login was written `unverified` — so it is not warned about.) The hint
        // does NOT say "rename it": renaming one entry hands every older record under the name to whoever
        // keeps it, which can put someone's approval of old content on a person who never gave it.
        const unclear = [...ambiguousLegacyNames(productConfig).keys()];
        if (unclear.length) {
          check(checks, 'people:roster-ambiguous', 'project', 'warn',
            `${settingsRel} roster name(s) ${unclear.map(forTerminal).join(', ')} are given to more than one login — an older approval under that name cannot be recognised by name`,
            'leave the roster as it is: an older approval under that name is matched only when its submission time says whose it is, and otherwise may need to be given again on a new PR. Renaming an entry hands those records to whoever keeps the name — only do it if you know whose approval each one was');
        }
      }
      if (isSolo(productConfig)) {
        check(checks, 'solo', 'project', 'ok', 'mode: solo — approval waived; the PR merge + resolved threads gate the step');
        // E74: suggest team mode when the count shows more than one person may work here. Counted ONLY
        // in solo mode, because the count walks the git history of every connected repo; team mode
        // pays nothing. A suggestion, never a switch — so a warning, never a failure. An unknown count
        // is a warning too (the user's choice, 2026-09-22): doctor is where a count that cannot be read
        // is fixed, and a ✓ beside "could not be counted" would read as healthy.
        const hint = soloTeamHint(root, productConfig, { solo: true, headCount });
        if (hint.line && hint.known) {
          check(checks, 'mode:suggest-team', 'project', 'warn', hint.line,
            `run \`${TEAM_CMD}\` if more than one person works here; if it is only you (for example two accounts, two spellings of your name, a robot committing or auto-approving, or your own approval on a local ledger), leave solo mode on`);
        } else if (hint.line) {
          check(checks, 'mode:suggest-team', 'project', 'warn', hint.line,
            'the reason in brackets names what could not be read — clone the missing repo, unshallow it, or fix the file — then run `yad doctor` again');
        }
      }
      // E10 writes `mode: solo|team` beside `solo`, and `solo` is still the one read. A hand edit can leave
      // the two saying different things; name that, and say which one the gates follow. Silent on a file
      // with no `mode`, which is every Product set up before E10 (the frozen golden one included).
      if (productConfig.mode !== undefined) {
        const acting = isSolo(productConfig) ? 'solo' : 'team';
        if (productConfig.mode !== acting) {
          check(checks, 'mode:disagree', 'project', 'warn',
            `${settingsRel} says mode: ${JSON.stringify(forTerminal(productConfig.mode))}, but solo mode is ${acting === 'solo' ? 'on' : 'off'} — the old \`solo\` flag is the one the gates read`,
            ['solo', 'team'].includes(productConfig.mode)
              ? `\`yad mode ${acting}\` keeps what the gates do now; \`yad mode ${productConfig.mode === 'solo' ? 'solo --reason "<why>"' : 'team'}\` makes the gates follow \`mode\``
              : `\`yad mode ${acting}\` writes a mode the gates recognise`);
        }
      }
      // platform CLI + auth (best-effort; auth probing is the user's own session)
      const cli = cliFor(productConfig.platform);
      if (cli) {
        // git_url is required whenever a platform is set — doctor needs it to scope the auth probe
        // and the verified ledger/PR flow needs it to open PRs. Warn on its absence directly (not on the
        // resolved host), so it fires even when an origin remote can substitute: the field itself
        // is required regardless.
        if (!hostFromGitUrl(productConfig.git_url)) {
          // Set, but not an address yad can read a host from (`gitlab.example.com`, no scheme) — not "missing".
          const set = typeof productConfig.git_url === 'string' && productConfig.git_url.trim();
          check(checks, 'product-git-url', 'project', 'warn',
            set ? `${settingsRel}'s git_url is not an address yad can read a host from (it needs a scheme, such as https://, or the user@host:path form) [YAD-CFG-005]`
              : `${settingsRel} sets platform '${productConfig.platform}' but has no git_url [YAD-CFG-005]`,
            set ? `fix git_url in ${settingsEditHint(root)} to the Product's full address, or re-run \`yad setup\` — it replaces it from origin when origin names a repo`
              : `add git_url to ${settingsEditHint(root)} (or re-run \`yad setup\`) — auth/PR checks need the Product host`);
        } else if (!repoGitUrl(productConfig.git_url)) {
          // A host and no repo (#513): every platform read falls back to origin, but the record is still
          // wrong — and code repos' product-link records copy it. Only the host is shown, never the value.
          const where = plainHost(hostFromGitUrl(productConfig.git_url));
          check(checks, 'product-git-url', 'project', 'warn',
            `${settingsRel}'s git_url names no repo, only a host${where ? ` (${where})` : ''} — yad takes the Product's repo path from its origin remote instead [YAD-CFG-005]`,
            `edit git_url in ${settingsEditHint(root)} to the Product's full address, or re-run \`yad setup\` — it sets it from origin when origin is on the same host`);
        }
        // Scope the auth probe to the Product's own host (derived from git_url, falling back to the
        // origin remote). `${cli} auth status` without --hostname exits non-zero when ANY configured
        // instance fails, so an unrelated stale login (e.g. a dead gitlab.com token) would falsely
        // flag a working self-hosted Product — so we SKIP the probe entirely when no host resolves
        // rather than run the flaky unscoped form.
        const rawHost = hostFromGitUrl(productConfig.git_url)
          || hostFromGitUrl(run('git', ['remote', 'get-url', 'origin'], { cwd: root }).stdout);
        // Never asked about or repeated unless it is a plain host name (E81 review 14): it is printed
        // inside `gh auth login --hostname …` for the person to run.
        const host = plainHost(rawHost);
        if (!has(cli)) check(checks, 'platform-cli', 'project', 'warn', `${cli} not found on PATH [YAD-ENV-002]`, `install ${cli} — the gate degrades to local without it`);
        else if (rawHost && !host) check(checks, 'platform-cli', 'project', 'warn', 'auth check skipped — the Product\'s git remote URL names a host that is not a plain host name', `fix git_url in ${settingsEditHint(root)} (or fix the origin remote) to name a plain host`);
        else if (!host) check(checks, 'platform-cli', 'project', 'warn', 'auth check skipped — the Product\'s host is unknown (no git_url / origin)', `add git_url to ${settingsEditHint(root)}, so the auth probe can target the right host`);
        else if (!run(cli, ['auth', 'status', '--hostname', host]).ok) check(checks, 'platform-cli', 'project', 'warn', `${cli} present but not authenticated for ${host} [YAD-ENV-002]`, `run \`${cli} auth login --hostname ${host}\``);
        else {
          check(checks, 'platform-cli', 'project', 'ok', `${cli} present and authenticated`);
          // GitLab API reachability: the gate reads MR state via `glab api …` (approvals, discussions).
          // A present+authenticated glab whose token lacks api scope would still break readPrGitLab, so
          // probe a cheap api call (warn-only) to surface it before a sync silently holds the gate.
          if (productConfig.platform === 'gitlab') {
            // Scope the probe to the Product's own host (like the auth check above) so a multi-instance
            // setup doesn't hit the wrong GitLab. `host` is guaranteed truthy here (we skip the whole
            // auth branch when it cannot be resolved), so the probe is always host-scoped.
            if (!run('glab', ['api', 'version', '--hostname', host]).ok) {
              check(checks, 'gitlab-api', 'project', 'warn', `glab is authenticated but \`glab api\` failed for ${host} [YAD-ENV-002]`, 'ensure the token has `api` scope — the gate reads MR approvals/discussions via the API');
            }
          }
          // Solo mode's "a required approval blocks your own merge" warning moved to the `protection`
          // section (E70), which reads rulesets as well as classic protection, asks the Product's own host,
          // and says "not known" when a call fails instead of staying quiet.
        }
      }
    }
  }

  // The harness ledger guard (#171). Only meaningful in verified mode: there the ledger is CI-owned and
  // an agent's hand-edit is always rejected later by `ledger-guard`, so the local hook that refuses it
  // up front should be installed. With a local ledger nothing guards it, and the hand-edit the
  // authoring skills describe is correct — nothing to report, so the check is silent rather than `ok`.
  const productConfigForHooks = readJSON(productPath, null);
  if (isVerifiedLedger(productConfigForHooks)) {
    const unwired = [];
    const broken = [];
    // PRESENT. The entry runs it as `node <file>` (E113), so no execute bit is involved.
    for (const w of HOOK_WIRING) if (!hookScriptReady(root, w.dest)) unwired.push(w.dest);
    // The SAME target list `hookActions` wires — the persisted `ideTargets`, not "does the directory
    // exist". Keyed on the directory, a project whose targets are `['.agents']` but which also has a
    // stray `.claude/` would be told to run `yad check --fix` forever, while that command builds no
    // action for `.claude` and correctly reports "already up to date". Never name a remedy that
    // cannot reach the thing being reported.
    const unreadable = [];
    // Settings files that are a link or not a plain file (E125 b): never read, so neither "does not parse"
    // nor "not wired" — `yad check --fix` refuses them too, and only replacing the file clears it.
    const notPlain = [];
    // Settings files larger than any real one (#215): never read, and named as such — not "does not parse",
    // and not "restore it from git", which has no smaller copy when the big file is what is committed.
    const tooBig = [];
    // Targets with no pre-edit hook protocol at all. Collected rather than skipped: a project whose
    // only target is `.agents` had this whole section report `ok` — "agent ledger guard wired" — while
    // nothing local guarded anything, because the loop found no adapter and said nothing. Silence
    // about an unguarded target reads as a guarded one (E11).
    const noProtocol = [];
    // Targets whose directory is unsafe (a symlink, or a file). `hookActions` filters these through
    // `safeIdeTargetsFor` and THROWS on them, so reporting one as "not wired — run `yad check --fix`"
    // names a remedy that aborts instead of fixing it. The rule ten lines above is the same one:
    // never name a remedy that cannot reach the thing being reported.
    const unsafeTargets = [];
    const miswired = [];
    // Read ONCE, like the settings files below — the block's own rule, and two reads can disagree.
    const targets = ideTargetsFor(root);
    const safe = new Set(safeIdeTargetStateFor(root, targets).targets);
    for (const ide of targets) {
      if (!safe.has(ide)) { unsafeTargets.push(ide); continue; }
      const adapter = HOOK_ADAPTERS[ide];
      if (!adapter) { noProtocol.push(ide); continue; }
      // The SCRIPT THE ENTRY POINTS AT, which is not always the shared one. `.cursor`'s entry names
      // `hooks/ledger-guard-cursor.mjs`, and only the shared `hooks/ledger-guard.mjs` was checked above
      // — so a project whose wrapper was deleted, gitignored or lost in a partial checkout had
      // `yad check` calling it `new` while `yad doctor` printed a green "guard wired". The two
      // commands disagreeing about one project is the worst version of this: whichever the human
      // believes, Cursor is invoking a command that does not exist on every single file write.
      for (const w of adapter.wiring) {
        if (!hookScriptReady(root, w.dest)) unwired.push(w.dest);
      }
      const relDest = adapter.settings;
      const settingsPath = path.join(root, relDest);
      // A file that exists but does not parse is its OWN report. `readJSON` returns null for both
      // "absent" and "broken", and null merges as "not wired" — which would send the human to
      // `yad check --fix`, a command that (correctly) refuses to rewrite a settings file it cannot
      // parse. The warning would then repeat forever with advice that can never apply.
      // Read ONCE and reuse: parsing the same file twice lets `unreadable` and the merge check
      // describe different content if it changes in between.
      // A plain file only (E125 b): the file is committed, so a link could point outside the Product or at a
      // device whose read never ends. A link whose target is missing is a link too, not a missing file.
      let settings = null;
      let text;
      try { text = readPlainFile(settingsPath); } catch (e) {
        if (e?.code === NOT_PLAIN_FILE) { notPlain.push(relDest); continue; }
        if (e?.code === FILE_TOO_BIG) { tooBig.push(relDest); continue; }
        text = ''; // cannot be read: reported below as a file that does not parse, as before
      }
      if (text !== null) {
        let parsed;
        try { parsed = JSON.parse(text); } catch { /* reported below */ }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { unreadable.push(relDest); continue; }
        settings = parsed;
      }
      // BEFORE the merge check, which `continue`s: a miswired command reads as "ours is absent", so
      // the scan would never run on the very file that needs it.
      for (const entry of settings?.hooks?.[adapter.event] || []) {
        const why = miswiredGuardCommand(entry, adapter);
        if (why) miswired.push(`${relDest}: ${why}`);
      }
      if (mergeHookSettings(settings, adapter).changed) { unwired.push(relDest); continue; }
      // Present is not the same as armed. The entry's matcher is the team's to narrow (the merge
      // deliberately leaves it alone), but one that no longer selects any file-editing tool means
      // nothing is intercepted — and reporting that as `ok` is how a disarmed guard passes for
      // healthy until a ledger edit fails in CI.
      if (!hookMatcherFires(settings, adapter)) broken.push(`${relDest} (expected \`${adapter.matcher}\`)`);
    }
    // One clause, appended to whichever verdict below is reached, so the unguarded targets are named
    // on the healthy path too — which is the path they are most likely to be read on.
    const alsoUnguarded = noProtocol.length
      ? ` — no pre-edit hook protocol on ${noProtocol.join(', ')}, so an agent using ${noProtocol.length > 1 ? 'those directories are' : 'that directory is'} guarded by CI only`
      : '';
    // NOTHING local guards this Product. Every target it has is one no harness can hook, so the
    // script is installed and attached to no event anywhere. Naming that while reporting `ok` was a
    // half-fix: `status` is the only machine-readable signal, the release check filters on `fail`,
    // and a dashboard reading `--json` saw green on a verified project with no local guard at all.
    // It is a warn, not a fail, because it is a real and reasonable setup — CI still fails closed.
    const nothingWired = noProtocol.length > 0 && noProtocol.length === targets.length;
    if (unsafeTargets.length) {
      check(checks, 'hooks', 'project', 'warn', `agent ledger guard cannot be wired — ${unsafeTargets.join(', ')} is not a usable directory${alsoUnguarded}`,
        'the target is a symbolic link or a file; `yad check --fix` refuses to write through it, so make it a real directory or drop it from `ideTargets` in `.sdlc/cli-version.json`');
    } else if (notPlain.length) {
      check(checks, 'hooks', 'project', 'warn', `agent ledger guard cannot be wired — ${notPlain.join(', ')} ${SETTINGS_NOT_PLAIN} [YAD-STATE-001]${alsoUnguarded}`,
        'replace it with the real file (not a link), then run `yad check --fix` — yad never reads or rewrites a settings file through a link, and restoring it from git brings back a link that is committed');
    } else if (tooBig.length) {
      check(checks, 'hooks', 'project', 'warn', `agent ledger guard cannot be wired — ${tooBig.join(', ')} ${TOO_BIG_SAID} [YAD-STATE-001]${alsoUnguarded}`,
        'replace it with a file of the right size, then run `yad check --fix` — yad never reads or rewrites a settings file that big');
    } else if (unreadable.length) {
      check(checks, 'hooks', 'project', 'warn', `agent ledger guard cannot be wired — ${unreadable.join(', ')} does not parse [YAD-STATE-001]${alsoUnguarded}`,
        'fix the JSON by hand, then run `yad check --fix` — yad never rewrites a settings file it cannot parse, so nothing else can clear this');
    } else if (miswired.length) {
      // BEFORE `unwired`, though a miswired command also reads as "ours is absent". It is the more
      // specific fact and by far the more damaging one, and the `unwired` remedy is wrong here: a
      // `yad check --fix` would add our entry BESIDE theirs, leaving the one that refuses everything
      // still in place, while the report said the guard was simply missing.
      check(checks, 'hooks', 'project', 'warn', `agent ledger guard wired with a command that will refuse every write: ${miswired.join('; ')}`,
        'this harness answers with a JSON verdict and reads an empty answer as a deny; replace that command with `node hooks/ledger-guard-cursor.mjs`, which `yad check --fix` installs, or have your own wrapper run `yad hook ledger-guard --format cursor` and pass its stdout through');
    } else if (unwired.length) {
      check(checks, 'hooks', 'project', 'warn', `agent ledger guard not wired: ${unwired.join(', ')}${alsoUnguarded}`,
        'run `yad check --fix` — until then an agent can hand-edit the CI-owned ledger and only find out when the review PR/MR fails');
    } else if (broken.length) {
      check(checks, 'hooks', 'project', 'warn', `agent ledger guard installed but its matcher no longer selects file edits: ${broken.join(', ')}${alsoUnguarded}`,
        'restore the matcher named beside each file — as it stands the hook is wired but never fires');
    } else if (nothingWired) {
      check(checks, 'hooks', 'project', 'warn', `agent ledger guard installed but attached to nothing: no target (${noProtocol.join(', ')}) has a pre-edit hook protocol, so nothing local guards the ledger`,
        'add a target whose agent can refuse a write before it lands (`.claude` or `.cursor`) if you want the local half; otherwise CI is the only guard, and it only speaks at merge time');
    } else {
      // Name every script that is actually wired, not just the shared one — on a `.cursor` project the
      // file Cursor invokes is the wrapper, and a health line that never mentions it is a health line
      // about something else.
      const wiredScripts = [...HOOK_WIRING.map((w) => w.dest),
        ...targets.flatMap((ide) => (HOOK_ADAPTERS[ide]?.wiring || []).map((w) => w.dest))];
      check(checks, 'hooks', 'project', 'ok', `agent ledger guard wired (${[...new Set(wiredScripts)].join(', ')})${alsoUnguarded}`);
    }
    gitHookCheck(root, checks);
  }
  // E80: any Product whose repos live beside it.
  workspaceFileCheck(root, checks);

  // Background capture (E43), on any Product in either ledger mode: is the post-edit hook wired, and will
  // a push to the `yad/wip/*` branches start the team's own CI?
  if (exists(productPath)) captureChecks(root, checks, readJSON(productPath, null));
  if (exists(productPath)) activityChecks(root, checks, readJSON(productPath, null));
  if (exists(productPath)) brandChecks(root, checks);
  // E185 part 4: this clone's notice after a pull, in either ledger mode.
  if (exists(productPath)) localSetupNoticeCheck(root, checks);
  docsWorkflowChecks(root, checks);
  gateSyncPinCheck(root, checks);
  if (exists(productPath)) lineEndingChecks(root, checks);

  // design.json: parse + shape + tool + MCP confirmation (absent is the normal markdown-only default —
  // pre-feature projects have none, so silence rather than warn when the file does not exist).
  const designPath = path.join(root, PROJECT_FILES.designConfig);
  if (exists(designPath)) {
    let design = null, designBroken = false;
    try {
      design = readJSONStrict(designPath, null);
    } catch (e) {
      designBroken = true;
      check(checks, 'design', 'project', 'fail', `${PROJECT_FILES.designConfig} does not parse [${e.code || 'YAD-STATE-001'}]`, e.hint || 'fix the JSON or restore it from git');
    }
    if (designBroken) { /* reported above */ }
    else if (typeof design !== 'object' || Array.isArray(design) || design === null) check(checks, 'design', 'project', 'fail', `${PROJECT_FILES.designConfig} has the wrong shape [YAD-STATE-002]`, 'expected a JSON object');
    else if (design.tool === 'none') check(checks, 'design', 'project', 'ok', 'design: markdown-only');
    else if (!DESIGN_TOOLS.includes(design.tool)) check(checks, 'design', 'project', 'fail', `${PROJECT_FILES.designConfig}: unknown or missing design tool '${design.tool}' [YAD-CFG-002]`, `expected one of ${DESIGN_TOOLS.join(', ')}, or none`);
    else if (design.source && design.source !== 'unavailable') check(checks, 'design', 'project', 'ok', `design: ${design.tool} (${design.source})`);
    else if (design.source === 'unavailable') check(checks, 'design', 'project', 'warn', `design: ${design.tool} recorded as not found when last checked — yad-ui runs markdown-only`, connectThenRefresh('yad-connect-design', design.tool));
    else check(checks, 'design', 'project', 'warn', `design: ${design.tool} recorded but not confirmed`, confirmByRefresh('yad-connect-design', design.tool));
  }

  // testing.json: parse + shape + tool + MCP confirmation (absent is the normal artifacts-only default —
  // pre-feature projects have none, so silence rather than warn when the file does not exist).
  const testingPath = path.join(root, PROJECT_FILES.testingConfig);
  if (exists(testingPath)) {
    let testing = null, testingBroken = false;
    try {
      testing = readJSONStrict(testingPath, null);
    } catch (e) {
      testingBroken = true;
      check(checks, 'testing', 'project', 'fail', `${PROJECT_FILES.testingConfig} does not parse [${e.code || 'YAD-STATE-001'}]`, e.hint || 'fix the JSON or restore it from git');
    }
    if (testingBroken) { /* reported above */ }
    else if (typeof testing !== 'object' || Array.isArray(testing) || testing === null) check(checks, 'testing', 'project', 'fail', `${PROJECT_FILES.testingConfig} has the wrong shape [YAD-STATE-002]`, 'expected a JSON object');
    else if (testing.tool === 'none') check(checks, 'testing', 'project', 'ok', 'testing: artifacts-only');
    else if (!TESTING_TOOLS.includes(testing.tool)) check(checks, 'testing', 'project', 'fail', `${PROJECT_FILES.testingConfig}: unknown or missing testing tool '${testing.tool}' [YAD-CFG-003]`, `expected one of ${TESTING_TOOLS.join(', ')}, or none`);
    else if (testing.source && testing.source !== 'unavailable') check(checks, 'testing', 'project', 'ok', `testing: ${testing.tool} (${testing.source})`);
    else if (testing.source === 'unavailable') check(checks, 'testing', 'project', 'warn', `testing: ${testing.tool} recorded as not found when last checked — yad-test-cases runs artifacts-only`, connectThenRefresh('yad-connect-testing', testing.tool));
    else check(checks, 'testing', 'project', 'warn', `testing: ${testing.tool} recorded but not confirmed`, confirmByRefresh('yad-connect-testing', testing.tool));
  }

  // learning.json: parse + shape + tool + CLI confirmation (absent is the normal harness-native default —
  // pre-feature projects have none, so silence rather than warn when the file does not exist). DeepTutor
  // has no MCP, so `source` is deeptutor-cli (found on PATH) or harness-native (degraded).
  const learningPath = path.join(root, PROJECT_FILES.learningConfig);
  if (exists(learningPath)) {
    let learning = null, learningBroken = false;
    try {
      learning = readJSONStrict(learningPath, null);
    } catch (e) {
      learningBroken = true;
      check(checks, 'learning', 'project', 'fail', `${PROJECT_FILES.learningConfig} does not parse [${e.code || 'YAD-STATE-001'}]`, e.hint || 'fix the JSON or restore it from git');
    }
    if (learningBroken) { /* reported above */ }
    else if (typeof learning !== 'object' || Array.isArray(learning) || learning === null) check(checks, 'learning', 'project', 'fail', `${PROJECT_FILES.learningConfig} has the wrong shape [YAD-STATE-002]`, 'expected a JSON object');
    else if (learning.tool === 'none') check(checks, 'learning', 'project', 'ok', 'learning: harness-native');
    else if (!LEARNING_TOOLS.includes(learning.tool)) check(checks, 'learning', 'project', 'fail', `${PROJECT_FILES.learningConfig}: unknown or missing learning tool '${learning.tool}' [YAD-CFG-004]`, `expected one of ${LEARNING_TOOLS.join(', ')}, or none`);
    else if (learning.source === 'deeptutor-cli') check(checks, 'learning', 'project', 'ok', `learning: ${learning.tool} (${learning.source})`);
    else if (learning.source === 'harness-native') check(checks, 'learning', 'project', 'warn', `learning: ${learning.tool} recorded as not found when last checked — yad-learn tutors harness-native`, connectThenRefresh('yad-connect-learning', learning.tool));
    else if (learning.source == null) check(checks, 'learning', 'project', 'warn', `learning: ${learning.tool} recorded but not confirmed`, confirmByRefresh('yad-connect-learning', learning.tool));
    else check(checks, 'learning', 'project', 'fail', `${PROJECT_FILES.learningConfig}: unknown source '${learning.source}' [YAD-STATE-002]`, 'expected deeptutor-cli, harness-native, or null');
  }

  // skills.json: which skill runs which step, when the project does not want the engine's default.
  // Called from HERE rather than from `collectDoctor` beside the other E6 code so its findings land
  // inside the `project` block. The renderer prints a header every time the section CHANGES, so a
  // `project` check added after the `shape` section prints the word "project" a second time.
  skillBindingChecks(checks, root);
  toolboxFileChecks(checks, root);
  agentFileChecks(checks, root);

  // repos.json: parse + every entry is a live git repo; staleness vs syncedHead
  let registry = { repos: [] };
  let regBroken = false;
  try {
    registry = readJSONStrict(regPath, { repos: [] });
  } catch (e) {
    regBroken = true;
    check(checks, 'repos', 'project', 'fail', `${PROJECT_FILES.reposRegistry} does not parse [${e.code || 'YAD-STATE-001'}]`, e.hint || 'fix the JSON or restore it from git');
  }
  if (regBroken) { /* reported above */ }
  else if (!Array.isArray(registry?.repos)) check(checks, 'repos', 'project', 'fail', `${PROJECT_FILES.reposRegistry} has the wrong shape [YAD-STATE-002]`, 'expected a `repos` array');
  else {
    // An entry that is not an object (`null`, `5`) is named, never dereferenced (E81).
    const repoEntries = registry.repos.filter((r) => isPlainObject(r));
    const odd = registry.repos.length - repoEntries.length;
    if (odd) check(checks, 'repos:not-an-entry', 'project', 'fail', `${odd} entr${odd > 1 ? 'ies' : 'y'} in ${PROJECT_FILES.reposRegistry} ${odd > 1 ? 'are' : 'is'} not an object [YAD-STATE-002]`, 'fix or remove it in repos.json');
    for (const repo of repoEntries) {
      // A missing/empty path must NOT fall back to the project root (which is itself a git repo and
      // would read as "healthy") — an entry with no path is malformed.
      if (typeof repo.path !== 'string' || !repo.path) { check(checks, `repo:${repo.name || '(unnamed)'}`, 'project', 'fail', `${forTerminal(repo.name || '(unnamed)')}: no \`path\` in repos.json [YAD-STATE-003]`, 're-connect the repo (`yad setup`)'); continue; }
      const repoRoot = path.resolve(root, repo.path);
      // Judged before git runs (E81) — the same judgement `yad repo clone` makes, so the hint names that
      // command only for a repo it would clone, and git never runs in a folder with no `.git` (a
      // committed folder shaped like a bare repo would have git read its `config`).
      const judged = judgeRepo(root, repo);
      const { name: nm, path: pth } = judged;   // shown in the terminal: control characters made spaces
      const cloneHint = judged.state === 'missing' ? 'run `yad repo clone` to clone it here' : null;
      // A registered repo may be a SIBLING of the Product (`../backend`, the standard multi-repo layout).
      // Such a checkout is legitimately absent wherever only the Product is checked out — Product CI, a fresh
      // clone — so its absence is a warn, not corruption. A missing path INSIDE the project root is
      // still a hard fail: nothing but damage explains it.
      if (!exists(repoRoot)) {
        if (underProjectRoot(root, repoRoot) || !isRegistrableSibling(root, repo.path)) check(checks, `repo:${repo.name}`, 'project', 'fail', `${nm}: path ${pth} does not exist [YAD-STATE-003]`, cloneHint || 'fix the path in repos.json or re-connect the repo');
        else check(checks, `repo:${repo.name}`, 'project', 'warn', `${nm}: ${pth} is not present in this checkout (sibling repo, outside the Product)`, cloneHint ? `expected when only the Product is checked out; ${cloneHint}` : `expected when only the Product is checked out; \`yad repo clone\` will not clone it (${judged.reason}) — clone it alongside the Product by hand to work on it here`);
        continue;
      }
      // There, but refused (outside the workspace, through `.git` or a link, or a folder with no `.git`):
      // said with the reason, and git is not run in it.
      if (judged.state === 'refused') { check(checks, `repo:${repo.name}`, 'project', 'fail', `${nm}: ${pth} — ${judged.reason} [YAD-STATE-003]`, 'fix the path in repos.json or re-connect the repo'); continue; }
      // Reached through a link inside a repo's tree (a link the Product commits): `yad repo sync` and
      // `refresh` skip it, and so do doctor's other checks — said, not read.
      if (judged.linked) { check(checks, `repo:${repo.name}`, 'project', 'warn', `${nm}: ${pth} is reached through a link inside a repo's tree, so the checkout is not where the path says — yad skips it`, 'register the checkout at its own path'); continue; }
      const head = judged.state === 'present' || judged.state === 'product' ? gitHead(repoRoot) : null;
      if (!head) { check(checks, `repo:${repo.name}`, 'project', 'fail', `${nm}: ${pth} is not a git repository (or has no commits) [YAD-STATE-003]`, cloneHint || 'init/clone the repo, then re-connect it'); continue; }
      if (!repo.syncedHead) check(checks, `repo:${repo.name}`, 'project', 'warn', `${nm}: registered without a code-context pack (greenfield)`, 'run `yad repo refresh ' + asArg(repo.name) + '` once it has code');
      else if (head !== repo.syncedHead) check(checks, `repo:${repo.name}`, 'project', 'warn', `${nm}: code-context is stale (HEAD moved since last pack)`, 'run `yad repo refresh ' + asArg(repo.name) + '`');
      else check(checks, `repo:${repo.name}`, 'project', 'ok', `${nm}: git repo, context fresh`);
    }
    if (!registry.repos.length) check(checks, 'repos', 'project', 'warn', 'no code repos registered', 'run `yad setup` to connect one');
    for (const d of duplicateRepoEntries(root, repoEntries)) check(checks, 'repos:duplicate', 'project', 'warn', duplicateLine(d), DUPLICATE_HINT);
    previewChecks(checks, repoEntries);
    // The checks below read files in each repo and run git there: only in a checkout the judgement accepts
    // (E125). Each other entry is already named, with its reason, by its `repo:<name>` check above.
    const checkouts = repoEntries.filter((r) => typeof r.path === 'string' && r.path && isCheckout(root, r));
    // Per-repo owners went with the roster (E62). Named only where a repo actually lists someone: every
    // repo an older setup connected carries an EMPTY `domain_owner`, which says nothing.
    const owned = repoEntries.filter((r) => (Array.isArray(r.domain_owners) && r.domain_owners.length) || (typeof r.domain_owner === 'string' && r.domain_owner));
    if (owned.length) {
      check(checks, 'people:domain-owners-unused', 'project', 'warn',
        `${PROJECT_FILES.reposRegistry} names domain owners that nothing reads any more: ${owned.map((r) => forTerminal(r.name)).join(', ')}`,
        'delete `domain_owner` / `domain_owners` when convenient; request reviewers on the PR itself');
    }
    // The verified-commits author allowlist went with the roster too (E62): the gate checks signatures
    // only, and write access decides who can author. Name what an older release left — the free-form
    // list in hub.json and every generated file — so nobody maintains a list that no longer protects.
    const allowFiles = [
      { where: 'the Product', file: path.join(root, '.sdlc', 'verified-authors') },
      ...checkouts.map((r) => ({ where: forTerminal(r.name), file: path.join(path.resolve(root, r.path), '.sdlc', 'verified-authors') })),
    ].filter((x) => exists(x.file)).map((x) => x.where);
    const listedAuthors = productConfig && typeof productConfig === 'object' && Array.isArray(productConfig.verified_authors) && productConfig.verified_authors.length > 0;
    if (allowFiles.length || listedAuthors) {
      const what = [listedAuthors ? `\`verified_authors\` in ${settingsRel}` : null, allowFiles.length ? `.sdlc/verified-authors in ${allowFiles.join(', ')}` : null].filter(Boolean).join(' and ');
      check(checks, 'people:verified-authors-unused', 'project', 'warn',
        `${what} — the verified-commits gate no longer reads an author list; it checks signatures only`,
        `delete them when convenient${listedAuthors ? ` (\`verified_authors\` from ${settingsEditHint(root)})` : ''}; write access to the repo decides who can author a commit`);
    }
    // A wired `verified-commits.sh` from before E62 still ENFORCES the author list. On a verified ledger
    // `yad check --fix` refreshes it; on a local ledger the Product's CI files are not managed, so an older
    // copy stays and keeps failing commits from unlisted authors (E62 upgrade simulation). Named, not fixed.
    const oldGates = [
      { where: 'the Product', file: path.join(root, 'checks', 'verified-commits.sh') },
      ...checkouts.map((r) => ({ where: forTerminal(r.name), file: path.join(path.resolve(root, r.path), 'checks', 'verified-commits.sh') })),
    ].filter((x) => /SDLC_VERIFIED_AUTHORS|ALLOWLIST=/.test(readPlainText(x.file) ?? '')).map((x) => x.where);
    if (oldGates.length) {
      check(checks, 'people:allowlist-gate-stale', 'project', 'warn',
        `checks/verified-commits.sh in ${oldGates.join(', ')} is an older copy that still enforces the author list`,
        'run `yad check --fix` (it refreshes the gate on a verified ledger and on code repos); on a local-ledger Product, copy skills/yad-checks/templates/checks/verified-commits.sh over it');
    }
    // E114. An older contract-check / backfill-check names a rename by its new path only, so moving a
    // slice out of specs/<story>/contracts/ (or a file out of src/<feature>/) passes the gate. `yad check
    // --fix` refreshes a wired contract-check nobody changed; one changed by hand is kept, and
    // backfill-check is never wired at all — every copy is placed by hand. Named, not fixed.
    const gateRoots = [{ where: 'the Product', root }, ...checkouts.map((r) => ({ where: forTerminal(r.name), root: path.resolve(root, r.path) }))];
    const renameBlind = gateRoots
      .flatMap((x) => RENAME_BLIND_GATES.map((rel) => ({ ...x, rel })))
      .filter((x) => renameBlindGate(path.join(x.root, x.rel)))
      .map((x) => `${x.rel} in ${x.where}`);
    if (renameBlind.length) {
      check(checks, 'checks:rename-blind', 'project', 'warn',
        `${renameBlind.join(', ')} ${renameBlind.length > 1 ? 'are older copies that list' : 'is an older copy that lists'} a renamed file by its new path only — moving a file out of what the gate guards passes it`,
        'run `yad check --fix` (it refreshes a wired contract-check nobody changed by hand); otherwise copy the shipped template over it (skills/yad-checks/templates/checks/contract-check.sh, skills/yad-backfill/templates/checks/backfill-check.sh) — or build each list as the template does: `git diff --no-renames --name-only -z … | tr \'\\0\' \'\\n\'`, with `export LC_ALL=C` at the top, because `--no-renames` alone still lets git quote an odd path past the gate');
    }
    // E115. An older contract-check reads paths only, so a symlink or submodule under specs/ (at `specs`,
    // `specs/<story>`, `specs/<story>/contracts`, a slice, link.md) hides the slice — and every later edit
    // to the link's target passes. The current one reads the tree at HEAD first. Named, not fixed.
    const symlinkBlind = gateRoots.filter((x) => symlinkBlindGate(path.join(x.root, 'checks/contract-check.sh'))).map((x) => x.where);
    if (symlinkBlind.length) {
      check(checks, 'checks:symlink-blind', 'project', 'warn',
        `checks/contract-check.sh in ${symlinkBlind.join(', ')} ${symlinkBlind.length > 1 ? 'are older copies that do' : 'is an older copy that does'} not refuse a symlink or submodule under specs/ — a link there hides the contract slice, and every later edit to its target passes`,
        'run `yad check --fix` (it refreshes a wired contract-check nobody changed by hand); otherwise copy skills/yad-checks/templates/checks/contract-check.sh over it');
    }
    // #233. An older contract-check follows a pointer lock ONE hop, so a lock that needs more fails in CI
    // although doctor now says it is ok. Said only when some lock in this Product needs more than one hop
    // (a flattened lock passes every copy). The current gate defines `lock_walk`. Named, not fixed.
    const hopBlind = gateRoots.filter((x) => pointerBlindGate(path.join(x.root, 'checks/contract-check.sh'))).map((x) => x.where);
    if (hopBlind.length) {
      const longer = epicIds(root).filter((e) => {
        const dir = epicRoot(root, e);
        if (fs.existsSync(path.join(dir, 'contract.md')) || !fs.existsSync(path.join(dir, '.sdlc', 'contract-lock.json'))) return false;
        const w = resolveContractLock(root, dir);
        return !w.broken && w.hops.length > 1;
      });
      if (longer.length) {
        check(checks, 'checks:pointer-one-hop', 'project', 'warn',
          `checks/contract-check.sh in ${hopBlind.join(', ')} ${hopBlind.length > 1 ? 'are older copies that follow' : 'is an older copy that follows'} a pointer lock one hop only, and the lock of ${longer.join(', ')} needs more — CI will refuse a story of ${longer.length > 1 ? 'those epics' : 'that epic'} that quotes its contract`,
          'run `yad check --fix` (it refreshes a wired contract-check nobody changed by hand); otherwise copy skills/yad-checks/templates/checks/contract-check.sh over it — or point each such lock straight at the epic that holds contract.md (`"inheritedFrom": "EP-<owner>"`, `"ref": "../../EP-<owner>/.sdlc/contract-lock.json"`), with the hash unchanged');
      }
    }
    // E116. An older backfill-check reads the spec (and its `verified: true`) from the PR itself, so a PR
    // can approve itself or delete the spec; and it reads paths only, so a symlink or submodule at `src`,
    // `src/<feature>` or inside the feature hides every later edit to its target. Never wired: named, not fixed.
    const backfillBlind = gateRoots.filter((x) => backfillBlindGate(path.join(x.root, 'checks/backfill-check.sh'))).map((x) => x.where);
    if (backfillBlind.length) {
      check(checks, 'checks:backfill-blind', 'project', 'warn',
        `checks/backfill-check.sh in ${backfillBlind.join(', ')} ${backfillBlind.length > 1 ? 'are older copies that read' : 'is an older copy that reads'} the approval from the PR itself and does not refuse a symlink under src/ — a PR can approve its own change, and an edit behind a link passes`,
        'copy skills/yad-backfill/templates/checks/backfill-check.sh over it — backfill-check is never wired, so `yad check --fix` does not refresh it');
    }
    // E117. An older Product-reading gate takes link.md's `product-repo` as the PR leaves it, so a PR can
    // point it at nothing (a deferral, a PASS) or at a Product it commits itself. The current four read
    // `product-repo` from the base and a tracked Product from the base commit. Named, not fixed.
    const pathBlind = gateRoots
      .flatMap((x) => PRODUCT_PATH_GATES.map((rel) => ({ ...x, rel })))
      .filter((x) => productPathBlindGate(path.join(x.root, x.rel)))
      .map((x) => `${x.rel} in ${x.where}`);
    if (pathBlind.length) {
      check(checks, 'checks:product-path-blind', 'project', 'warn',
        `${pathBlind.join(', ')} ${pathBlind.length > 1 ? 'are older copies that read' : 'is an older copy that reads'} the Product from wherever the PR's link.md points — a PR can point it at nothing, or at a Product it commits itself, and pass`,
        'run `yad check --fix` (it refreshes a wired gate nobody changed by hand); otherwise copy the shipped one over it from skills/yad-checks/templates/checks/');
    }
    // E120. An older Product-reading gate never reads `.sdlc/product-link.json`, so it still takes where
    // the Product lives from link.md; and a checks workflow the team changed by hand (which `yad update`
    // keeps) may not run checks/product-checkout.sh, so CI never checks the Product out. Named, not fixed.
    const blindGates = gateRoots.flatMap((x) => PRODUCT_PATH_GATES.map((rel) => ({ ...x, rel })))
      .filter((x) => productRecordBlindGate(path.join(x.root, x.rel)))
      .map((x) => `${x.rel} in ${x.where}`);
    // A `#` line naming the script is prose, not a step that runs it (review 1). Since #426 the shipped
    // workflow runs the base branch's copy, `"$YAD_CHECKS/product-checkout.sh"`; an older one, `checks/…`.
    const blindFlows = gateRoots.filter((x) => x.where !== 'the Product').flatMap((x) => CHECK_WORKFLOWS.map((rel) => ({ ...x, rel })))
      .filter((x) => {
        const src = readPlainText(path.join(x.root, x.rel));
        if (src === null) return false;
        return !src.split('\n').some((l) => !/^\s*#/.test(l) && /(?:\bchecks|\$\{?YAD_CHECKS\}?)\/product-checkout\.sh/.test(l));
      })
      .map((x) => `${x.rel} in ${x.where}`);
    const said = [
      ...(blindGates.length ? [`${blindGates.join(', ')} ${blindGates.length > 1 ? 'never read' : 'never reads'} .sdlc/product-link.json, so where the Product lives is taken from link.md`] : []),
      ...(blindFlows.length ? [`${blindFlows.join(', ')} ${blindFlows.length > 1 ? 'do' : 'does'} not run checks/product-checkout.sh, so CI never checks the Product out`] : []),
    ];
    if (said.length) {
      check(checks, 'checks:product-record-blind', 'project', 'warn', said.join('; '),
        'run `yad check --fix` (it refreshes wired files nobody changed by hand); otherwise copy the shipped gate or workflow over it from skills/yad-checks/templates/');
    }
    // #425. A gate workflow that still starts on `edited`: its gate jobs skip that run, a skipped job counts as
    // passed, and the newer run turns a failed gate green. The shipped copies no longer start on it; one the
    // team changed by hand is kept by `yad update`, so name it.
    const editRun = gateRoots.flatMap((x) => EDIT_RUN_WORKFLOWS.map((rel) => ({ ...x, rel })))
      .filter((x) => editRunWorkflow(path.join(x.root, x.rel)))
      .map((x) => `${x.rel} in ${x.where}`);
    if (editRun.length) {
      check(checks, 'checks:edit-run', 'project', 'warn',
        `${editRun.join(', ')} ${editRun.length > 1 ? 'start' : 'starts'} on an edit of the PR text (\`edited\`) — the gate jobs skip that run, GitHub counts a skipped job as passed, so editing the title or description can turn a failed gate green`,
        'run `yad update --overwrite-local` — it replaces every hand-edited managed file, keeping a `.yad-orig` copy of each; the PR-text checks now run from yad-pr-text.yml / yad-product-pr-text.yml. Or, by hand, remove `edited` from that file\'s `types:` and delete its `pr-title` and `pr-template` jobs: the PR-text file runs them now, and two runs under one check name let either decide');
    }
    // E120. A wired code repo (not the Product's own git repo) whose record is not COMMITTED: its gates
    // fall back to link.md, and CI has nothing to check the Product out from. Committed, not on disk
    // (review 1): the gates read it from the default branch, and one that setup wrote and nobody
    // committed looked fine here. Wired only: a repo with no gates has nothing to read it, and the
    // hint would install its whole wiring.
    const top = (d) => { const x = run('git', ['rev-parse', '--show-toplevel'], { cwd: d }); return x.ok ? path.resolve(x.stdout.trim()) : ''; };
    const rootTop = top(root);
    const unlinked = checkouts.map((r) => ({ r, dir: path.resolve(root, r.path) }))
      .filter(({ dir }) => exists(path.join(dir, '.sdlc/managed.json')) || exists(path.join(dir, 'checks/contract-check.sh')))
      .filter(({ dir }) => { const t = top(dir); return t && t !== rootTop; })
      .map(({ r, dir }) => {
        const branch = r.default_branch || 'main';
        const onRemote = run('git', ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`], { cwd: dir }).ok;
        const ref = onRemote ? `origin/${branch}` : 'HEAD';
        const shown = run('git', ['show', `${ref}:${PRODUCT_LINK}`], { cwd: dir });
        // What is on disk (what yad last wrote) against what the default branch holds (what CI reads):
        // a record updated on disk and never committed is as stale as a missing one (review 2).
        let disk = null;
        try { disk = readPlainJSON(path.join(dir, PRODUCT_LINK)); } catch { /* none, not JSON, or not a plain file (E125 b) */ }
        let there;
        try { there = shown.ok ? JSON.parse(shown.stdout) : null; } catch { there = null; }
        const ignored = run('git', ['check-ignore', '-q', '--', PRODUCT_LINK], { cwd: dir }).ok;
        const same = (a, b) => ['git_url', 'path', 'default_branch'].every((k) => (a?.[k] ?? null) === (b?.[k] ?? null));
        const behind = !there || (disk && !same(disk, there));
        if (!behind) return null;
        if (ignored) return { name: r.name, branch, why: 'ignored' };
        // Committed here and never pushed (review 3): a --push whose push was refused (a protected
        // branch) leaves the record `ok` for the writer, so `--fix --push` stages nothing — the fix is to
        // push the commit, not to run it again.
        // The disk copy IS this clone's committed one (HEAD), and origin's differs: which side is ahead is
        // git's to say, not the copies' (reviews 4–5). One table, every case:
        //   no commit to the record in origin/<b>..HEAD  → this clone is only behind: on <b>, pull;
        //                                                  elsewhere, nothing — CI's copy is the newer one
        //   such a commit, on <b>, origin not ahead      → not pushed: push it
        //   such a commit, on <b>, origin also ahead     → diverged: pull, settle the record, push
        //   such a commit, on a detached HEAD            → check out <b> first
        //   such a commit, on another branch             → merge it into <b> (a PR)
        // The branch this clone is on: a hint that ends in `--push` only works on <b> (review 6).
        const cur = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: dir });
        const onBranch = cur.ok ? cur.stdout.trim() : 'HEAD';
        const offBranch = onBranch !== branch ? onBranch : null;
        if (onRemote && disk) {
          let head;
          try { const h = run('git', ['show', `HEAD:${PRODUCT_LINK}`], { cwd: dir }); head = h.ok ? JSON.parse(h.stdout) : null; } catch { head = null; }
          if (head && same(head, disk)) {
            const count = (range, ...only) => {
              const x = run('git', ['rev-list', '--count', range, ...(only.length ? ['--', ...only] : [])], { cwd: dir });
              return x.ok ? Number(x.stdout.trim()) || 0 : 0;
            };
            const ahead = count(`origin/${branch}..HEAD`, PRODUCT_LINK) > 0;
            // Not ahead and off <b>: nothing to say only while <b> still holds a readable record, which is
            // then the newer one (review 6: one deleted or broken on <b> was passed over in silence).
            if (!ahead && onBranch === branch) return { name: r.name, branch, why: 'behind' };
            if (!ahead && there) return null;
            if (ahead && onBranch === branch) return { name: r.name, branch, why: count(`HEAD..origin/${branch}`) > 0 ? 'diverged' : 'unpushed' };
            if (ahead && onBranch === 'HEAD') return { name: r.name, branch, why: 'detached' };
            if (ahead) return { name: r.name, branch, onBranch, why: 'elsewhere' };
          }
        }
        // A copy ON DISK that is not JSON is what a plain --fix leaves alone (review 8) — not the default
        // branch's copy, which a clone off that branch only picks up once it switches and pulls.
        const diskBad = !disk && exists(path.join(dir, PRODUCT_LINK));
        // Off the default branch, the hint's first step is a switch, and a switch REPLACES a record this
        // branch tracks with the default branch's (review 9) — so judge the copy it will have then.
        const trackedHere = !!offBranch && run('git', ['cat-file', '-e', `HEAD:${PRODUCT_LINK}`], { cwd: dir }).ok;
        if (!there) return { name: r.name, branch, offBranch, diskBad, trackedHere, why: shown.ok ? 'unreadable' : 'missing' };
        return { name: r.name, branch, offBranch, why: 'stale' };
      })
      .filter(Boolean)
      // Everything below prints these (E81 review 11): the registry's name and branch, and the clone's own
      // branch names, made safe once here — names for prose, the branch for the git commands to copy.
      .map((u) => ({ ...u, name: forTerminal(u.name), branch: branchArg(u.branch),
        ...(u.onBranch ? { onBranch: forTerminal(u.onBranch) } : {}), ...(u.offBranch ? { offBranch: forTerminal(u.offBranch) } : {}) }));
    const named = (why) => unlinked.filter((u) => u.why === why).map((u) => u.name);
    const missing = named('missing');
    const unreadable = named('unreadable');
    const stale = named('stale');
    const ignoredRepos = named('ignored');
    const unpushed = unlinked.filter((u) => u.why === 'unpushed');
    if (missing.length || unreadable.length || stale.length) {
      check(checks, 'repos:product-link-missing', 'project', 'warn', [
        ...(missing.length ? [`${missing.join(', ')} ${missing.length > 1 ? 'have' : 'has'} no ${PRODUCT_LINK} on the default branch — the gates there take where the Product lives from link.md, and CI cannot check the Product out`] : []),
        ...(unreadable.length ? [`${unreadable.join(', ')} ${unreadable.length > 1 ? 'have' : 'has'} no readable ${PRODUCT_LINK} on the default branch (it is not JSON) — CI cannot read it`] : []),
        ...(stale.length ? [`${stale.join(', ')} ${stale.length > 1 ? 'hold' : 'holds'} a ${PRODUCT_LINK} on disk that differs from the one on the default branch — CI reads the default branch's`] : []),
      ].join('; '),
        // One step per repo that needs more than the plain command (review 7): which branch it is on, and
        // --overwrite-local where the copy is not JSON (a plain --fix leaves such a copy alone).
        (() => {
          const listed = unlinked.filter((u) => ['missing', 'unreadable', 'stale'].includes(u.why));
          const where = (u) => (u.offBranch === 'HEAD' ? 'a detached HEAD' : u.offBranch);
          const off = listed.filter((u) => u.offBranch);
          // --overwrite-local only where a plain --fix would leave the copy alone: it is not JSON on disk
          // now, or will not be once an off-branch clone pulls the default branch's unreadable one.
          const bad = listed.filter((u) => (!u.offBranch ? u.diskBad
            : u.trackedHere ? u.why === 'unreadable' : u.diskBad || u.why === 'unreadable'));
          return [
            ...(off.length ? [`first bring ${off.length > 1 ? 'each clone' : 'the clone'} to its default branch — ${off.map((u) => `${u.name} (on ${where(u)}): \`git checkout ${u.branch} && git pull origin ${u.branch}\``).join('; ')} — or commit the record on the branch ${off.length > 1 ? 'each is' : 'it is'} on and merge it with a PR`] : []),
            `${off.length ? 'then ' : ''}from the Product run \`yad check --fix --push\`: it writes the record into each connected repo and commits it to the default branch`,
            ...(bad.length ? [`add \`--overwrite-local\` for ${bad.map((u) => u.name).join(', ')}, whose copy is not JSON and is otherwise left alone — the flag applies to the whole run: it also replaces files changed by hand in the Product and in every connected repo, after saving each`] : []),
          ].join('; ');
        })());
    }
    const elsewhere = unlinked.filter((u) => u.why === 'elsewhere');
    if (elsewhere.length) {
      check(checks, 'repos:product-link-missing', 'project', 'warn',
        elsewhere.map((u) => `${u.name} has ${PRODUCT_LINK} committed on branch ${u.onBranch}, not on ${u.branch} — CI reads ${u.branch}`).join('; '),
        `merge it into the default branch (${elsewhere.map((u) => `a PR from ${u.onBranch} into ${u.branch} in ${u.name}`).join(', ')})`);
    }
    const behind = unlinked.filter((u) => u.why === 'behind');
    if (behind.length) {
      check(checks, 'repos:product-link-missing', 'project', 'warn',
        `${behind.map((u) => u.name).join(', ')} ${behind.length > 1 ? 'are' : 'is'} behind the default branch for ${PRODUCT_LINK} — someone changed it there since this clone last pulled`,
        `pull (${behind.map((u) => `\`git pull origin ${u.branch}\` in ${u.name}`).join(', ')}); the default branch's record is the one CI reads`);
    }
    const diverged = unlinked.filter((u) => u.why === 'diverged');
    if (diverged.length) {
      check(checks, 'repos:product-link-missing', 'project', 'warn',
        `${diverged.map((u) => u.name).join(', ')} ${diverged.length > 1 ? 'have' : 'has'} a ${PRODUCT_LINK} commit the default branch lacks, and the default branch has moved on too — a push would be refused`,
        `pull (rebase or merge) in ${diverged.map((u) => u.name).join(', ')}, settle the record, then push — or open a PR`);
    }
    const detached = unlinked.filter((u) => u.why === 'detached');
    if (detached.length) {
      check(checks, 'repos:product-link-missing', 'project', 'warn',
        `${detached.map((u) => u.name).join(', ')} ${detached.length > 1 ? 'have' : 'has'} a ${PRODUCT_LINK} commit the default branch lacks, on a detached HEAD`,
        `check out the default branch (${detached.map((u) => `\`git checkout ${u.branch}\` in ${u.name}`).join(', ')}), bring the commit onto it, then push`);
    }
    if (unpushed.length) {
      check(checks, 'repos:product-link-missing', 'project', 'warn',
        `${unpushed.map((u) => u.name).join(', ')} ${unpushed.length > 1 ? 'have' : 'has'} ${PRODUCT_LINK} committed but not pushed — CI reads the default branch, which does not have it yet`,
        `push that commit (${unpushed.map((u) => `\`git push origin ${u.branch}\` in ${u.name}`).join(', ')}), or open a PR with it if the branch is protected — \`yad check --fix --push\` has nothing left to commit`);
    }
    if (ignoredRepos.length) {
      check(checks, 'repos:product-link-missing', 'project', 'warn',
        `${ignoredRepos.join(', ')} ${ignoredRepos.length > 1 ? 'ignore' : 'ignores'} ${PRODUCT_LINK} (.gitignore), so \`yad check --fix --push\` cannot commit it — CI cannot read it`,
        `un-ignore ${PRODUCT_LINK} in that repo's .gitignore (or \`git add -f\` it), and commit it to the default branch`);
    }
  }

  ciTagsChecks(checks, root, productConfig, registry);
  ciIncludeChecks(checks, root);
  return { productConfig, registry };
}

// How far the Product's yadflow is behind the latest release (#734). The latest is the one the update notice
// saved on this machine (`update-check.json` in the cache folder): no network call here. With no release ever
// saved (CI, a source checkout), nothing is said; with the notice turned off, a release saved before stays and
// can be old. Far means a whole major
// behind, or FAR_MINORS minor versions or more within the same major; a smaller gap is `cli-version`'s to say.
export const FAR_MINORS = 5;
export function versionBehindCheck(checks, projectVersion, { env = process.env, installed = VERSION } = {}) {
  const latestRaw = readCache(cacheFile({ env }))?.latest;
  const p = parseVersion(projectVersion);
  const l = parseVersion(latestRaw);
  if (!p || !l || l.pre || !isNewer(latestRaw, projectVersion)) return;
  const majors = l.major - p.major;
  const minors = majors === 0 ? l.minor - p.minor : 0;
  if (majors < 1 && minors < FAR_MINORS) return;
  const was = normalizeVersion(projectVersion);
  const now = normalizeVersion(latestRaw);
  const gap = majors >= 1 ? `${majors} major version${majors > 1 ? 's' : ''}` : `${minors} minor versions`;
  const first = isNewer(latestRaw, installed) ? `install the latest yad on this machine first (\`npm install -g yadflow@latest\`; it has v${normalizeVersion(installed)}), then ` : '';
  const major = majors >= 1 ? ' — a new major version can change commands and files: read its release notes before you merge the update' : '';
  check(checks, 'version-behind', 'project', 'warn',
    `the Product is on yadflow v${was}, ${gap} behind the latest release (v${now}) — the gap grows harder to cross`,
    `${first}run \`yad update --open-pr\`, which updates each repo on its own branch and opens a PR/MR${major}`);
}

// GitLab runs yad's jobs only when the root CI file includes their fragments (#731). The same test as
// `yad ci check`, offline: it assumes GitLab reads `.gitlab-ci.yml`, and says so. A gap warns; a file whose
// include yad cannot read is `ok` with its hint shown, since a custom setup may well run the jobs.
export function ciIncludeChecks(checks, root) {
  for (const f of ciIncludeFindings(root)) {
    const where = f.kind === 'product' ? 'the Product' : f.name;
    if (f.status === 'gap') {
      check(checks, 'ci-include', 'project', 'warn', `${where}: ${f.message}`,
        `${f.noRoot ? `create ${f.file} with a top-level \`include:\` that lists` : `under the top-level \`include:\` of ${f.file} (add the key if there is none), add`} ${f.lines.join(', ')}, through a pull request — \`yad ci check\` gives the full steps (yad assumed GitLab reads ${f.assumed}; \`yad ci check\` asks GitLab)`);
    } else {
      check(checks, 'ci-include', 'project', 'ok', `${where}: ${f.message}`,
        `${f.steps[0]} (yad assumed GitLab reads ${f.assumed})`, { alwaysHint: true });
    }
  }
}

// GitLab CI runner tags and Node line: the wired fragments run docker-image jobs. On instances whose
// runners are all tag-locked (run_untagged: false), an untagged image job matches no runner and sits
// `pending` forever — silently blocking the gates (issue #50). A current fragment carries
// `tags: [$YAD_RUNNER_TAGS]`; warn on any wired GitLab fragment that sets an `image:` but has no `tags:`
// (an old install, or one hand-reverted by a sync). A current fragment also takes its Node line from the
// `YAD_NODE_VERSION` CI/CD variable; one that still names a fixed `node:<n>` image is an install from
// before that (#364), whose Node line can only be changed by editing a file `yad` rewrites. Pure local
// read — no API calls, so neither the variables' values nor the runner's executor are known here.
export function ciTagsChecks(checks, root, productConfig, registry) {
  // Absent, or a link, a folder or a device (#222): not this check's concern.
  const read = (p) => readPlainText(p);
  // A plain update replaces an outdated copy but leaves a hand-edited (`modified`) one alone — and a copy
  // edited to fit a runner is the case #364 is about, so the hint names both (review 1).
  const UPDATE = 'run `yad update` (if `yad check` lists the file as `modified`, move your change into the `YAD_RUNNER_TAGS` / `YAD_NODE_VERSION` CI/CD variables, then run `yad update --overwrite-local` — it replaces every hand-edited managed file, keeping a `.yad-orig` copy of each)';
  const fragments = [];
  if (productConfig?.platform === 'gitlab' && isVerifiedLedger(productConfig)) {
    fragments.push(
      { scope: 'product', file: '.gitlab/ci/yad-gate-sync.yml', path: path.join(root, '.gitlab/ci/yad-gate-sync.yml') },
      { scope: 'product', file: '.gitlab/ci/yad-verified-commits.yml', path: path.join(root, '.gitlab/ci/yad-verified-commits.yml') },
      { scope: 'product', file: '.gitlab/ci/yad-product-checks.yml', path: path.join(root, '.gitlab/ci/yad-product-checks.yml') },
      { scope: 'product', file: '.gitlab/ci/yad-update-guard.yml', path: path.join(root, '.gitlab/ci/yad-update-guard.yml') },
      // Its old name (E123), while it is still there — `renamed:` says to run `yad update`.
      { scope: 'product', file: '.gitlab/ci/yad-hub-checks.yml', path: path.join(root, '.gitlab/ci/yad-hub-checks.yml') },
    );
  }
  // The Pages job `yad docs sync --wire` writes for a GitLab Pages target. Only that command rewrites it,
  // and only a file that carries its header is ours (a team's own file is left to the team).
  const docsRel = pagesWorkflowPath(wiredPagesPlatform(readJSON(path.join(root, PROJECT_FILES.docsConfig), null)));
  if (docsRel.startsWith('.gitlab/')) {
    fragments.push({ scope: 'product', file: docsRel, path: path.join(root, docsRel), ours: (t) => t.startsWith('# yad-managed — built by `yad docs sync --wire`'),
      fix: 'run `yad docs sync --wire` and commit the file (it rewrites the whole file, so re-apply any change your team made to it)' });
  }
  for (const repo of Array.isArray(registry?.repos) ? registry.repos : []) {
    if (!isPlainObject(repo) || repo.platform !== 'gitlab' || !repo.path || !isCheckout(root, repo)) continue;
    for (const file of ['.gitlab/ci/yad-checks.yml', '.gitlab/ci/yad-update-guard.yml']) {
      fragments.push({ scope: forTerminal(repo.name), repo: true, file, path: path.join(path.resolve(root, repo.path), file) });
    }
  }
  // A repo kept at the Product's own root (a monorepo) shares its files: one warning per file (review 1).
  const seen = new Set();
  for (const f of fragments) {
    const at = path.resolve(f.path);
    if (seen.has(at)) continue;
    seen.add(at);
    const txt = read(f.path);
    if (txt === null || (f.ours && !f.ours(txt))) continue;
    // The id cannot tell the Product from a repo named `product`; this key can (E124 review 1).
    const extra = { product: f.scope === 'product' && !f.repo };
    if (/^\s*image:/m.test(txt) && !/^\s*tags:/m.test(txt)) {
      check(checks, `ci-tags:${f.scope}`, 'project', 'warn',
        `${f.scope}: ${f.file} runs a docker job with no \`tags:\` [YAD-CI-001]`,
        `tag-locked runners (run_untagged: false) will strand it at \`pending\` — ${f.fix || UPDATE}, then set the \`YAD_RUNNER_TAGS\` CI/CD variable`,
        extra);
    }
    const pinned = txt.match(/^\s*image:\s*["']?node:(\d[\w.-]*)/m);
    if (pinned) {
      check(checks, `ci-node:${f.scope}`, 'project', 'warn',
        `${f.scope}: ${f.file} runs a fixed \`node:${forTerminal(pinned[1])}\` image [YAD-CI-002]`,
        `${f.fix || UPDATE}; the Node line then comes from the \`YAD_NODE_VERSION\` CI/CD variable (default 22), set in project settings so it survives every sync`,
        extra);
    }
  }
}

// Is `.sdlc/contract-lock.json` still the hash of the surface it claims to lock? The lock is what the
// spec pins and what contract-check compares a code repo's slice against, but nothing ever verified it
// against the live contract.md — so a surface edited without a re-lock (or locked with a different
// recipe) read as "locked" while binding nothing. FAIL on a mismatch: a decorative lock is worse than
// none, because everyone downstream treats it as proof.
//
// Two shapes (yad-change references/triage.md): a SURFACE lock, verified against this epic's own
// contract.md, and a POINTER lock — a change-epic that inherited architecture, which carries no
// contract.md at all and instead copies the parent's hash verbatim. Its integrity property is that the
// copy still equals what the referenced lock holds, so verify it there.
function contractLockCheck(checks, root, epic, ledger) {
  const id = `epic:${epic}:contract-lock`;
  const lock = ledger.contractLock;
  const epicDir = epicRoot(root, epic);
  // An epic that has not reached the lock yet simply has no lock file — that is the normal pre-lock
  // state and stays silent. A lock file that EXISTS but carries no usable hash is the opposite: it is
  // the decorative lock this check was added to catch, so it must never read as "not locked yet".
  // `readJSONStrict` yields null both for an absent file and for one holding literal `null`, so ask the
  // filesystem — the second is a malformed lock, not a missing one.
  if (lock === null && !exists(ledger.files.contractLock)) return;
  const stored = typeof lock?.hash === 'string' && /^sha256:[0-9a-f]{64}$/.test(lock.hash) ? lock.hash : null;
  if (!stored) {
    check(checks, id, 'epics', 'fail',
      `${epic}: contract-lock.json exists but carries no usable sha256 hash`,
      're-lock the surface (yad-architecture Step 5) or delete the file — a lock nobody can verify is worse than none');
    return;
  }
  const short = (h) => `${h.slice(0, 19)}…`;

  if (lock.inheritedFrom || lock.ref) {
    // THE SAME WALK `yad epic new --parent` RUNS (#598), so the two never disagree: follow the pointers
    // to the epic whose contract.md the lock copies — each ref inside this Product's epics/ (a lock file
    // must not point the check at arbitrary JSON elsewhere on disk), no loop, a few hops at most, every
    // hash equal to the next, and that last contract.md still hashing to its lock.
    // A pointer-lock epic has no contract.md by construction (the surface physically cannot drift). One
    // that DOES have a contract.md is a change-epic that re-authored architecture but left the inherited
    // fields behind: its pointer is still followed (`followOwn`), and then its live surface is verified
    // below rather than trusting the pointer.
    const own = exists(path.join(epicDir, 'contract.md'));
    const w = resolveContractLock(root, epicDir, { followOwn: true });
    if (w.broken) {
      const [message, hint] = w.broken === 'outside' && w.at === epic
        ? [`${epic}: pointer-lock ref '${forTerminal(w.ref)}' resolves outside epics/ (or to no epic's .sdlc/contract-lock.json)`,
          'a pointer-lock must reference another epic in this Product — fix `ref` (`yad epic new --parent` writes ../../EP-<owner>/.sdlc/contract-lock.json, where the owner is the epic along the parent\'s line that holds the contract)']
        : w.broken === 'missing' && w.chain.length === 2
          ? [`${epic}: pointer-lock references ${w.at}, whose contract-lock.json is missing or has no hash`,
            're-seed the change-epic (`yad epic new --parent`) so it points at the real lock of the epic that owns the contract']
          : w.broken === 'mismatch' && w.from === epic
            ? [`${epic}: pointer-lock pins ${short(stored)} but ${w.at} now locks ${short(w.locked)}`,
              'the inherited surface was re-locked upstream — re-copy the owner\'s hash, or re-author architecture in this epic']
            : [`${epic}: pointer-lock cannot be followed — ${describeLockBreak(w)}`,
              'point the lock straight at the epic that holds contract.md, with that epic\'s hash (`yad epic new --parent` writes ../../EP-<owner>/.sdlc/contract-lock.json), or fix the lock named above'];
      check(checks, id, 'epics', 'fail', message, hint);
      return;
    }
    if (!own) {
      // Over any number of hops: CI's checks/contract-check.sh follows the same chain the same way (#233).
      const via = w.hops.length > 1 ? ` via ${w.chain.slice(1, -1).join(' → ')}` : '';
      check(checks, id, 'epics', 'ok', `${epic}: pointer-lock matches ${w.ownerId}${via} (${short(stored)})`);
      return;
    }
    check(checks, `${id}:inherited`, 'epics', 'warn',
      `${epic}: lock is marked inherited from ${forTerminal(lock.inheritedFrom || lock.ref)} but this epic has its own contract.md`,
      're-authored architecture? drop `inheritedFrom`/`ref` and re-lock against this epic\'s surface');
    // and fall through to verify the live surface too
  }

  if (!exists(path.join(epicDir, 'contract.md'))) {
    check(checks, id, 'epics', 'fail',
      `${epic}: contract-lock.json pins ${short(stored)} but there is no contract.md to lock`,
      'restore contract.md, or record the lock as inherited (`inheritedFrom` + `ref`) if this epic threads off a parent');
    return;
  }
  const current = contractSurfaceHash(epicDir);
  if (current === null) {
    check(checks, id, 'epics', 'fail',
      `${epic}: contract-lock.json pins ${short(stored)} but contract.md has no readable CONTRACT-SURFACE block`,
      'restore the BEGIN/END markers around the surface, then re-lock (see yad-architecture Step 5)');
    return;
  }
  if (current !== stored) {
    check(checks, id, 'epics', 'fail',
      `${epic}: contract surface drifted from its lock — contract.md hashes ${short(current)}, contract-lock.json pins ${short(stored)}`,
      'the surface changed without a re-lock: re-run the yad-architecture Step 5 recipe and re-open the architecture gate');
    return;
  }
  check(checks, id, 'epics', 'ok', `${epic}: contract surface matches its lock (${short(stored)})`);
}

// Two findings on a review step that is already `done`, both about the approval record behind it.
//
//   FAIL — it holds NO qualifying approval at all (outside solo mode). This is the state the gate
//   exists to prevent: the step advanced without the record that justifies it. It reads approvals the
//   way `gatePredicate` does (`status === 'approved'`, with `inherited`/`skipped` steps short-circuited
//   before it), so a step reported here is one the gate itself would refuse today. It is deliberately
//   deliberately the WEAKER question: it asks whether any qualifying approval RECORD exists, not whether
//   enough distinct people approved for the step's reported count (`gateRuleFor`, E7 — which holds no
//   gate and so has nothing to audit against). Zero approvals is the one state that was never legitimate
//   under any rule, and re-auditing a step that already passed against a number that arrived afterwards
//   would flood a healthy project with findings nobody can act on.
//
//   WARN — it holds approvals, but none still bind to the artifact as it stands. The gate is
//   deliberately one-way — nothing pulls a chain backward once work is built on it — so the only way
//   this surfaces is if something reports it. `gate sync` records the gap on the step it is syncing;
//   this reports it for the whole epic, so a re-locked surface that was never re-approved is visible
//   in the one command people run when something looks wrong. A warning, because the state is a fact
//   about history and the fix (re-open the review) is a human decision.
function staleGateCheck(checks, root, epic, ledger, { solo = false } = {}) {
  const epicDir = epicRoot(root, epic);
  for (const s of ledger.state.steps) {
    // `stepStatus(s) === 'done'` is the whole of the old three-part condition (E38): a step that
    // passed AND was authored here. An inherited step reads `satisfied` and a skipped one `skipped`,
    // so both drop out by name instead of by a flag check beside the status.
    if (s.type !== 'review+approve' || stepStatus(s) !== 'done') continue;
    const forStep = ledger.approvals.filter((a) => a.step === s.id && a.status === 'approved');
    // Checked BEFORE the artifact hash below: "done holding no approval" is a claim about the ledger,
    // not about content, so it must not depend on there being something to hash. Gating it behind the
    // hash would keep hiding it on every epic with no locked surface.
    if (!forStep.length) {
      // Solo mode waives the approval requirement outright (you cannot approve your own PR) — the
      // merge + resolved threads are what advance the step, so an empty record is the documented
      // shape there, not a finding. Everywhere else it is the gate being silently defeated.
      if (solo) continue;
      const records = ledger.approvals.filter((a) => a.step === s.id).length;
      check(checks, `epic:${epic}:${s.id}:unapproved`, 'epics', 'fail',
        `${epic}: ${forTerminal(s.id)} is done but holds no approval${records ? ` (${records} record(s), none of them live)` : ''}`,
        'the step advanced without the record the gate exists to keep — re-open the review (a fresh PR/MR) and re-approve, or run `yad gate sync` if the approvals are on the PR but never reached the ledger');
      continue;
    }
    // The shared rule (#418): nothing to fingerprint is no staleness claim, and one live approval clears it.
    const changed = doneStepUnapproved(epicDir, s, ledger.approvals);
    if (!changed) continue;
    check(checks, `epic:${epic}:${s.id}:stale`, 'epics', 'warn',
      `${epic}: ${forTerminal(s.id)} is done, but all ${changed.count} approval(s) are bound to an older ${forTerminal(s.artifact)}`,
      'the artifact changed after it was approved — re-open the review (a fresh PR/MR) so the record matches what shipped');
  }
}

// Every walker goes through `epicIds`, which lists only VALID ids — so a folder under `epics/` whose name
// is not one (`EP-Foo`, with a capital, which macOS happily creates) is read by nothing, and nothing
// said so. Name it (rule 6). Two kinds are meant to be skipped and are not named: a `*.yad-orig` backup,
// which `yad migrate` makes, and a dot-folder.
export function strayEpicDirChecks(checks, root) {
  const dir = path.join(root, 'epics');
  if (!exists(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.') || e.name.endsWith(BACKUP_SUFFIX) || isValidEpicId(e.name)) continue;
    check(checks, `epic-dir:${e.name}`, 'epics', 'warn',
      `epics/${e.name}/ is not a valid epic id, so no command reads it`,
      'rename it to `EP-<slug>` — lowercase letters, digits and dashes — or remove it if it is not an epic');
  }
}

export function epicChecks(checks, root) {
  strayEpicDirChecks(checks, root);
  // Read once for the whole sweep: whether approval is waived is a project fact, not a per-epic one.
  const solo = isSolo(readJSON(productConfigPath(root), null));
  // `epicIds` — every VALID epic id plus the Foundation (E75). The old listing took any directory under
  // `epics/`, so a folder that is not an epic got an "epic not seeded" warning it could never satisfy.
  for (const e of epicIds(root)) {
    try {
      const ledger = loadLedger(epicRoot(root, e));
      if (!ledger.state) check(checks, `epic:${e}`, 'epics', 'warn', `${e}: no state.json — epic not seeded`,
        e === FOUNDATION_EPIC ? `seed it with \`yad foundation new\`, or remove ${FOUNDATION_DIR}/.sdlc/` : 'author it via yad-epic, or remove the directory');
      else {
        check(checks, `epic:${e}`, 'epics', 'ok', `${e}: currentStep ${ledger.state.currentStep}`);
        // Chain consistency: a passed review gate whose author step was never closed. currentStep alone
        // cannot see this, yet it blocks every later step (including the parallel test-cases track).
        for (const v of stateInvariants(ledger.state)) {
          check(checks, `epic:${e}:${v.authorStep}`, 'epics', 'fail',
            `${e}: ${v.message} [${v.code}]`,
            // On a verified Product the repair's hand commit is refused by the git pre-commit guard (E48);
            // `--push` makes the commit yad owns, so that is the command named there.
            `run \`yad gate repair ${e}${isVerifiedLedger(readJSON(productConfigPath(root), null)) ? ' --push' : ''}\` to close it`);
        }
        // Migration guard (pre-3.0 model): under the current model CI records the ledger on the
        // default branch only at merge (when the step is already done), and writes nothing during
        // review — so an OPEN (non-done) review PR recorded here means it was opened under an older
        // model. Merge/close it under the version that opened it before relying on the CI flow.
        const openPr = (ledger.productPrs || []).find((p) => {
          const step = ledger.state.steps.find((s) => s.id === p.step);
          return !!step && !isPassed(step);
        });
        if (openPr) check(checks, `epic:${e}:migration`, 'epics', 'warn',
          `${e}: an open review PR (${openPr.artifact}${openPr.number ? ` #${openPr.number}` : ''}) is recorded on the default branch`,
          'opened under a pre-3.0 yadflow? merge/close it before continuing — CI now records the gate ledger on the default branch only at merge');
        contractLockCheck(checks, root, e, ledger);
        staleGateCheck(checks, root, e, ledger, { solo });
      }
    } catch (err) {
      check(checks, `epic:${e}`, 'epics', 'fail', `${e}: ${err.message} [${err.code || 'YAD-STATE-001'}]`, err.hint || 'fix the file or restore it from git');
    }
  }
}

// ---- the Foundation is guarded only once the wired checks know its folder (E75) ------------------
// On a VERIFIED Product, CI is the only writer of the ledger, and what enforces that is
// `checks/ledger-guard.sh` — committed in the user's own repo and refreshed by `yad update`, which is a
// separate act from upgrading the CLI or running `yad migrate`. A copy from before E75 guards `epics/`
// only. So a Product that has a Foundation and has not refreshed its checks has a ledger nobody
// guards: a human can hand-edit `foundation/.sdlc/approvals.json` and the review PR goes green. The
// two PR gates have the same gap for a Foundation section riding a non-review branch.
//
// Rule 6 says the engine never goes quiet about what is unprotected, so this is a WARNING that names
// the consequence and the one command that fixes it. It never fires without a Foundation — there is
// nothing to guard — nor on a local ledger, where humans write the ledger by design.
//
// Detected by the ARM that does the guarding, not by the folder name anywhere in the text: a comment
// that merely mentions `foundation/` must not make an outdated script read as current. The wired copy
// is byte-for-byte a template, so each template's arm is a fixed string.
//
// The same section reports the three ways a product can have the WRONG number of product levels:
//   foundation:two     a Foundation AND an old `epics/EP-discovery/` ledger — fail. Two product levels
//                      is a bug by the roadmap's own words, and only a person knows which is real.
//   foundation:stray   an `epics/EP-foundation/` folder — fail. That id's folder is `foundation/`; this
//                      one is never read, so anything written into it is silently lost.
//   foundation:legacy  the old spelling alone. On a local ledger that is a warning with the command
//                      that converts it. On a verified one there is nothing to run — CI owns the
//                      ledger — so it is reported as fine, because a warning nobody can clear teaches
//                      people to stop reading warnings.
export function foundationChecks(checks, root) {
  const productConfig = readJSON(productConfigPath(root), null);
  const hasFoundation = exists(path.join(epicRoot(root, FOUNDATION_EPIC), '.sdlc', 'state.json'));
  const hasLegacy = exists(path.join(epicRoot(root, DISCOVERY_EPIC), '.sdlc', 'state.json'));
  if (hasFoundation && hasLegacy) {
    check(checks, 'foundation:two', 'project', 'fail',
      `two product levels: ${FOUNDATION_DIR}/ and epics/${DISCOVERY_EPIC}/ — a product has one Foundation`,
      `decide which one is real. \`yad next\` uses ${FOUNDATION_DIR}/; to keep the old one instead, move ${FOUNDATION_DIR}/ aside and run \`yad migrate --apply\``);
  } else if (hasLegacy) {
    if (isVerifiedLedger(productConfig)) {
      // CI moves it (cli/gate.mjs `convertProductLevel`), but only once the committed checks know the
      // Foundation — so the stale case is the one with something for a person to do.
      const stale = staleFoundationGuards(root);
      if (stale.length) {
        check(checks, 'foundation:legacy', 'project', 'warn',
          `the product level is in its old spelling (epics/${DISCOVERY_EPIC}/), and CI will not move it: ${stale.join(', ')} ${stale.length === 1 ? 'predates' : 'predate'} the Foundation`,
          `run \`yad update\` and commit the refreshed checks — the next gate run on the default branch then moves it to ${FOUNDATION_DIR}/`);
      } else {
        check(checks, 'foundation:legacy', 'project', 'ok',
          `the product level is in its old spelling (epics/${DISCOVERY_EPIC}/) — read as the Foundation; CI moves it to ${FOUNDATION_DIR}/ at its next gate run on the default branch`);
      }
    } else {
      check(checks, 'foundation:legacy', 'project', 'warn',
        `the product level is in its old spelling (epics/${DISCOVERY_EPIC}/)`,
        `run \`yad migrate\` to preview, then \`yad migrate --apply\` — it moves to ${FOUNDATION_DIR}/ with its files and approvals kept (docs/migrations/shape-8.md)`);
    }
  }
  if (exists(path.join(root, 'epics', FOUNDATION_EPIC))) {
    check(checks, 'foundation:stray', 'project', 'fail',
      `epics/${FOUNDATION_EPIC}/ exists, but that id's folder is ${FOUNDATION_DIR}/ — nothing ever reads this one`,
      `move anything real into ${FOUNDATION_DIR}/, then delete epics/${FOUNDATION_EPIC}/`);
  }
  foundationGuardChecks(checks, root, productConfig);
  if (hasFoundation) foundationSectionChecks(checks, root);
}

// A Foundation whose review has OPENED or PASSED while a section is still only its template (E76).
// While it is being authored an empty section is simply work not done yet, so nothing is said then;
// once reviewers are looking at it, or have approved it, an empty section is part of what they approved.
// A warning: the fix — write the section, re-open the review — is a person's decision.
//
// Only a review bound to `foundation/`. A Foundation converted from the old spelling keeps
// `artifact: "discovery/"` and its six old files (shape 8), and those were never templates of this kind.
// A ledger that does not load is left to the epic checks, which already report it.
export function foundationSectionChecks(checks, root) {
  const dir = epicRoot(root, FOUNDATION_EPIC);
  let state;
  try { state = loadLedger(dir).state; } catch { return; }
  if (!state) return;                                        // no state.json — no Foundation to read
  const review = state.steps.find((s) => s.id === 'foundation-review');
  // `validateState` does not require `artifact`, and `artifactBase` throws without one: a hand-edited
  // step missing it is `catalogueChecks`' finding to report, so this check must not crash doctor first.
  if (!review || typeof review.artifact !== 'string' || artifactBase(review.artifact) !== 'foundation') return;
  const status = stepStatus(review);
  if (status !== 'in_review' && status !== 'done') return;
  const empty = unwrittenSections(dir);
  if (!empty.length) return;
  check(checks, 'foundation:unwritten', 'project', 'warn',
    `${FOUNDATION_EPIC}: ${empty.join(', ')} ${empty.length === 1 ? 'holds nothing but its' : 'hold nothing but their'} template, and its review has ${status === 'done' ? 'passed' : 'opened'}`,
    status === 'done'
      ? 'write the section, then re-open the review (a fresh PR/MR) — the approval on record approved an empty section'
      : 'write the section before the review is approved — the yad-discovery skill says what each section needs');
}

function foundationGuardChecks(checks, root, productConfig) {
  if (!exists(path.join(root, FOUNDATION_DIR, '.sdlc'))) return;
  if (!isVerifiedLedger(productConfig)) return;
  const stale = staleFoundationGuards(root);
  if (!stale.length) return;
  check(checks, 'foundation:guard', 'project', 'warn',
    `the wired checks predate the Foundation: ${stale.join(', ')} ${stale.length === 1 ? 'does' : 'do'} not know \`${FOUNDATION_DIR}/\``,
    `run \`yad update\` and commit the refreshed checks — until then CI does not stop a hand-edit of ${FOUNDATION_DIR}/.sdlc/ or a Foundation change on a non-review branch`);
}

// ---- file shape (schemaVersion) -------------------------------------------------------------
// What shape this project's files are in, against the shape this engine writes. The stamp itself is
// silent by design (cli/lib.mjs), and `yad migrate` only speaks when you run it — so without this
// section a project could sit a shape behind, or a shape ahead, with nothing ever saying so. Rule 6:
// the engine never goes quiet about what is unprotected.
//
// The reading comes from `planMigration`, the same function `yad migrate` previews with, so doctor and
// migrate can never disagree about what state a project is in or what would fix it.
//
// Three outcomes, and the middle one is the whole point:
//   ok    every file is on the engine's shape
//   warn  a file is BEHIND — `yad migrate` walks it forward, and the message says so
//   fail  a file is AHEAD — written by a newer yadflow than this one; migrating would downgrade it,
//         so the fix is to upgrade the CLI, not to touch the file
const scopeOf = (rel) => {
  const parts = rel.split(path.sep);
  if (parts[0] === FOUNDATION_DIR && parts.length > 1) return FOUNDATION_EPIC;   // E75
  return parts[0] === 'epics' && parts.length > 1 ? parts[1] : null;
};

function shapeCheckFor(checks, id, label, rows, engine) {
  // A file that does not parse has no shape to compare. It still gets said out loud here, because
  // nothing else in doctor reads these files — a corrupt change.json or build-log shard would
  // otherwise pass a clean health check while `yad migrate` refuses to touch the project over it.
  const unreadable = rows.filter((r) => r.from === null);
  if (unreadable.length) {
    check(checks, `${id}:unreadable`, 'shape', 'fail',
      `${label}: ${unreadable.length} state file(s) do not parse — ${unreadable.map((r) => (r.folder ? `${r.file} (under ${r.folder}, a linked folder, so not read)` : r.file)).join(', ')}`,
      'restore them from git — a broken state file blocks `yad migrate` and cannot be read by the gate');
  }

  const readable = rows.filter((r) => r.from !== null);
  if (!readable.length) return;
  const ahead = readable.filter((r) => r.action === 'ahead');
  // A file behind the engine on a VERIFIED Product is real drift, but `yad migrate` deliberately refuses
  // to touch it — CI is its only writer. Pointing at migrate there would send someone to a command
  // that changes nothing while the warning never clears, so those are counted and named separately.
  const behind = readable.filter((r) => r.from < engine && r.action !== 'ci-owned');
  const behindCi = readable.filter((r) => r.from < engine && r.action === 'ci-owned');
  // An object with no key yet is shape 1 by rule 1 — correct, not drifted. Read from the bytes
  // (`stamped`), not from `action`: that fires on any byte difference, a re-indent included.
  const unstamped = readable.filter((r) => !r.stamped).length;
  const shapes = [...new Set(readable.map((r) => r.from))].sort((a, b) => a - b);
  const on = shapes.length === 1 ? `shape ${shapes[0]}` : `shapes ${shapes.join(' and ')}`;
  const detail = { shape: { engine, files: readable.map((r) => ({ file: r.file, shape: r.from, stamped: !!r.stamped })) } };

  if (ahead.length) {
    check(checks, id, 'shape', 'fail',
      `${label} is on ${on}, the engine is on shape ${engine} — ${ahead.length} file(s) are newer than this yadflow`,
      'upgrade yadflow (`npm i -g yadflow@latest`) — migrating would move those files BACKWARD and lose what the newer version wrote',
      detail);
    return;
  }
  if (behind.length || behindCi.length) {
    const parts = [];
    if (behind.length) parts.push(`${behind.length} file(s) are behind`);
    if (behindCi.length) parts.push(`${behindCi.length} are CI-owned and behind`);
    check(checks, id, 'shape', 'warn',
      `${label} is on ${on}, the engine is on shape ${engine} — ${parts.join(', ')}`,
      behind.length
        ? 'run `yad migrate` to see what would change, then `yad migrate --apply` (each file is backed up first)'
        : 'nothing to run — in verified mode CI owns these files and moves them on its next gate sync',
      detail);
    return;
  }
  // The suggestion lives in the MESSAGE, not the hint: runDoctor prints hints only for warn/fail, so a
  // hint on a passing check would reach `--json` and never the person reading the terminal.
  check(checks, id, 'shape', 'ok',
    `${label} is on shape ${engine}, the engine is on shape ${engine}`
      + (unstamped ? ` (${unstamped} file(s) do not record it yet — counted as shape 1; \`yad migrate --apply\` writes it in)` : ''),
    '',
    detail);
}

// `plan` is injectable for the same reason `yad migrate` takes an injectable migration list: while the
// engine is on shape 1 nothing can be BEHIND it, so the warn branch — the one this section exists for —
// is unreachable from a real project until the first real shape change lands. Tests supply a plan that
// reaches it, which is how the drift report is proven before there is any drift to report.
// A file that lives under two names must say the same thing under both. The engine writes them
// together, so they only drift when something outside the engine touched one — a person editing the
// name they happen to know, a script, a half-finished merge. Since E122 no command reads a drifted
// pair (every one refuses, YAD-STATE-008), so this is a failure, with the one command that ends it.
// When the pair agrees, one plain line says why the old name is still there and when it goes.
export function mirrorChecks(checks, root) {
  const pairs = MIRRORED_FILES.map(({ canonical, legacy }) => ({ canonical, legacy, epic: null }));
  // The per-epic PR ledger is renamed the same way, so it drifts the same way. It is not in
  // MIRRORED_FILES because that list is project-relative and this one exists once per epic.
  // `epicIds` reads with `withFileTypes`, so a dangling symlink is simply not a directory — it cannot
  // throw here and take the whole health check down, which is what the old `statSync` guard was for.
  for (const e of epicIds(root)) {
    const f = epicFiles(epicRel(e));
    pairs.push({ canonical: f.productPrs, legacy: f.productPrsLegacy, epic: e });
  }
  let kept = false;
  for (const { canonical, legacy, epic } of pairs) {
    const a = path.join(root, canonical);
    const b = path.join(root, legacy);
    // Only the settings file reaches this branch in practice: the per-epic PR ledgers are top-level
    // arrays, which carry no shape at all, so `shape >= 3` is never true for them. They can be
    // reported as DRIFTED (below) but never as half-made, and that is correct — their new name
    // appears when a gate command next writes them, not when the project migrates.
    //
    // One side missing is NORMAL before `yad migrate` — an un-migrated project has only the old name.
    // It is not normal once the file says shape 3, because from then on every save writes both. And
    // `writeMirrored` cannot repair it on its own: when the authoritative copy already matches, it
    // correctly does nothing, so a half-made pair stays half-made and silent.
    if (exists(a) !== exists(b)) {
      const present = exists(a) ? a : b;
      let shape;
      // Raw and unstamped, and only from a plain file (E125 b): a link is skipped like a broken file.
      try { shape = readPlainJSON(present)?.schemaVersion ?? 1; } catch { continue; }
      if (typeof shape === 'number' && shape >= 3) {
        check(
          checks, `mirror:${canonical}`, 'shape', 'warn',
          `${exists(a) ? legacy : canonical} is missing — it should exist beside ${path.relative(root, present)} on shape ${shape}`,
          'run `yad migrate --apply` — a missing partner counts as a change, so it writes the pair back into step',
        );
      }
      continue;
    }
    if (!exists(a)) continue;
    if (!mirrorDrift(a, b)) { if (!epic) kept = true; continue; }
    // An epic's drifted pair is already a failure of that epic's own check (`loadLedger` refuses it,
    // with the same code and hint), so it is not said twice.
    if (epic) continue;
    check(
      checks, `mirror:${canonical}`, 'shape', 'fail',
      `${canonical} and ${legacy} say different things — every command refuses until one is chosen [YAD-STATE-008]`,
      'run `yad migrate` to see the difference, then `yad migrate --apply` to choose the copy to keep (or `--apply --keep product` / `--keep hub`)',
    );
  }
  if (kept) {
    check(
      checks, 'mirror:legacy-names', 'shape', 'ok',
      `${PROJECT_FILES.productConfigLegacy} (and each epic's hub-prs.json) is kept beside the new name for check gates an older yadflow installed — ${PROJECT_FILES.productConfig} is the one read, and v5 deletes the old name`,
    );
  }
}

// The two dials are one setting under two spellings, exactly like the mirrored file names, so they
// drift the same way and are reported the same way. Two things can go wrong, and they need different
// answers:
//
//   DISAGREE  a step says `assistance: heavy` and `driver: human`. Somebody edited one spelling, or a
//             tool wrote one and a person wrote the other. The OLD name is the one that counts, and
//             `yad migrate` will not fix it — the step already has the new key, so the step is
//             skipped as done. Only a person can say which was meant.
//   A REVIEW STEP CLAIMING AUTO  `advance: auto` on a step a human must sign off. The rule that never
//             bends, and worth failing over rather than warning: it is the one dial value that can
//             let work past a person.
//
// Scoped to the per-step dials only. `trust-log.json` records what a dial WAS on a past run and is
// not a live setting, so a mismatch there is history, not drift.
export function dialChecks(checks, root) {
  const disagree = [];
  const reviewAuto = [];
  const newOnly = [];
  const shapeStateAuto = [];
  const lockedAuto = [];

  const inspect = (rel, where, steps) => {
    if (!Array.isArray(steps)) return;
    for (const s of steps) {
      if (!isPlainObject(s)) continue;
      const at = `${rel}${where ? ` (${where})` : ''} step \`${s.id || '?'}\``;
      if (typeof s.assistance === 'string' && typeof s.driver === 'string'
          && DRIVER_FROM_ASSISTANCE[s.assistance] !== s.driver) {
        disagree.push(`${at}: \`assistance: ${s.assistance}\` but \`driver: ${s.driver}\``);
      }
      if (typeof s.automation === 'string' && typeof s.advance === 'string'
          && ADVANCE_FROM_AUTOMATION[s.automation] !== s.advance) {
        disagree.push(`${at}: \`automation: ${s.automation}\` but \`advance: ${s.advance}\``);
      }
      // A step holding ONLY the new name is the half-made pair, and it is silent from every other
      // direction: this CLI reads it fine, `yad migrate` only ever adds new-from-old so it can never
      // repair it, and an OLDER CLI finds no dial at all and falls back to `human_approve` — turning
      // a lane earned to auto back into a manual one with nothing to say why. That is the exact
      // failure the two-name window exists to prevent, so doctor has to be the one that sees it.
      if (typeof s.driver === 'string' && typeof s.assistance !== 'string') {
        newOnly.push(`${at}: \`driver\` with no \`assistance\``);
      }
      if (typeof s.advance === 'string' && typeof s.automation !== 'string') {
        newOnly.push(`${at}: \`advance\` with no \`automation\``);
      }
      const isReview = isGateStep(s);
      const saysAuto = s.advance === 'auto' || s.automation === 'machine_advance';
      if (isReview && saysAuto) {
        reviewAuto.push(at);
      }
      // Two `auto`s E34 changed the meaning of (neither is a failure — nothing breaks, but the file says
      // something that does not happen, or no longer holds). `where` is empty for state.json, a repo for
      // build-state.
      const def = catalogueStep(s.id);
      if (!isReview && saysAuto && def?.kind === 'author') {
        if (def.phase !== 'build' && !where) shapeStateAuto.push(at);
        else if (def.phase === 'build' && s.locked === true) lockedAuto.push(at);
      }
    }
  };

  for (const e of epicIds(root)) {
    const f = epicFiles(epicRel(e));
    const state = readJSON(path.join(root, f.state), null);
    if (state) inspect(f.state, '', state.steps);
    const bsDir = path.join(root, f.buildStateDir);
    if (!exists(bsDir)) continue;
    let names;
    try { names = fs.readdirSync(bsDir).filter((n) => n.endsWith('.json')).sort(); } catch { continue; }
    for (const n of names) {
      const bs = readJSON(path.join(bsDir, n), null);
      if (!bs || typeof bs.repos !== 'object' || bs.repos === null) continue;
      for (const [repo, r] of Object.entries(bs.repos)) inspect(`${f.buildStateDir}/${n}`, repo, r?.steps);
    }
  }

  if (reviewAuto.length) {
    check(
      checks, 'dials:review-auto', 'shape', 'fail',
      `a review step is set to advance on its own: ${reviewAuto.slice(0, 3).join('; ')}${reviewAuto.length > 3 ? ` (+${reviewAuto.length - 3} more)` : ''}`,
      'a review gate can never be `auto` — set it back to `advance: human` (`automation: human_approve`). `yad migrate` never writes this value; something else did',
    );
  }
  if (newOnly.length) {
    check(
      checks, 'dials:new-only', 'shape', 'warn',
      `${newOnly.length} step(s) carry only the new dial name: ${newOnly.slice(0, 2).join('; ')}${newOnly.length > 2 ? ` (+${newOnly.length - 2} more)` : ''}`,
      'add the older name beside it (`driver` needs `assistance`, `advance` needs `automation`) — an older yadflow reads only the old one and would see no dial at all. `yad migrate` cannot repair this: it only ever adds the new name from the old',
    );
  }
  if (shapeStateAuto.length) {
    check(
      checks, 'dials:shape-auto-unread', 'shape', 'warn',
      `${shapeStateAuto.length} Shape author step(s) say auto in state.json, where nothing reads a Shape dial: ${shapeStateAuto.slice(0, 2).join('; ')}${shapeStateAuto.length > 2 ? ` (+${shapeStateAuto.length - 2} more)` : ''}`,
      'a Shape author step\'s dial is read from .sdlc/automation.json (E34) — set it with `yad dial <step> --to auto`',
    );
  }
  if (lockedAuto.length) {
    check(
      checks, 'dials:locked-auto', 'shape', 'warn',
      `${lockedAuto.length} Build step(s) are locked and set to auto, and \`locked\` no longer holds a Build author step at human (E34): ${lockedAuto.slice(0, 2).join('; ')}${lockedAuto.length > 2 ? ` (+${lockedAuto.length - 2} more)` : ''}`,
      'if it should wait for a person: `yad dial <epic> <story> --repo <name> <step> --to human`',
    );
  }
  if (disagree.length) {
    check(
      checks, 'dials:disagree', 'shape', 'warn',
      `${disagree.length} step(s) carry two different dial values: ${disagree.slice(0, 2).join('; ')}${disagree.length > 2 ? ` (+${disagree.length - 2} more)` : ''}`,
      'the OLD name (`assistance`/`automation`) is the one being read. Set both to the value you meant — `yad migrate` skips a step that already has the new key, so it cannot decide this for you',
    );
  }
}

// The advance dial and the kill switch (E34). Silent on a project that never touched either, so a project
// with no `.sdlc/automation.json` — the frozen golden one included — reads exactly as before.
export function automationChecks(checks, root) {
  const rel = PROJECT_FILES.automationConfig;
  const a = loadAutomation(root);
  if (a.error) {
    check(checks, 'automation', 'project', 'fail',
      `${rel} ${a.error} — every step is held at advance: human until it is fixed`,
      'fix the JSON, or delete the file to go back to the defaults (kill switch off, every Shape step human)');
  } else {
    if (a.kill?.on) {
      const who = [a.kill.by ? `by ${a.kill.by}` : '', a.kill.date ? `on ${a.kill.date}` : ''].filter(Boolean).join(' ');
      check(checks, 'automation:kill', 'project', 'warn',
        `the kill switch is ON${who ? ` (${who})` : ''}${a.kill.reason ? `: ${a.kill.reason}` : ''} — every step is held at advance: human`,
        'turn it off with `yad unkill` once the reason is gone');
    }
    const gates = [];
    const build = [];
    const unknown = [];
    for (const [id, v] of Object.entries(a.steps)) {
      const def = catalogueStep(id);
      if (!ADVANCE_VALUES.includes(v)) unknown.push(`${id}: ${JSON.stringify(v)} is not human or auto`);
      else if (!def) unknown.push(`${id}: not a step this release knows`);
      else if (def.kind === 'review' && v === 'auto') gates.push(id);
      else if (def.phase === 'build') build.push(id);
    }
    if (gates.length) {
      check(checks, 'automation:gate', 'project', 'fail',
        `${rel} sets a review gate to auto: ${gates.join(', ')}`,
        'a gate is never auto (rule 1), and nothing honours this line — remove it');
    }
    if (build.length) {
      check(checks, 'automation:build-step', 'project', 'warn',
        `${rel} lists Build step(s) nothing reads here: ${build.join(', ')}`,
        'a Build step\'s dial is set per lane — `yad dial <epic> <story> --repo <name> <step> --to auto`');
    }
    for (const [id, v] of Object.entries(a.actions || {})) {
      if (!ACTION_DIALS.includes(id)) unknown.push(`actions.${id}: not an action this release knows`);
      else if (!ADVANCE_VALUES.includes(v)) unknown.push(`actions.${id}: ${JSON.stringify(v)} is not human or auto`);
    }
    if (unknown.length) {
      check(checks, 'automation:unknown', 'project', 'warn',
        `${rel}: ${unknown.slice(0, 3).join('; ')}${unknown.length > 3 ? ` (+${unknown.length - 3} more)` : ''}`,
        'only `auto` on a Shape author step, or on an action under `actions` (`open-pr`), is read; everything else is ignored');
    }
  }
  // The switch's OLD home. Before E34 it was `kill_switch: true` in the module config `yad update` installs.
  // Nothing reads that key now, so a team that set it by hand has a kill switch that silently turned OFF —
  // the one change this row must never make quietly.
  const legacy = path.join(root, '_bmad', 'sdlc', 'config.yaml');
  // An unreadable module config (or a link, a folder, a device: #222) has nothing to say about the switch.
  const text = readPlainText(legacy) ?? '';
  // Every spelling YAML reads as true, and the old skill (a model reading the file) would have honoured.
  if (/^\s*kill_switch:\s*(?:true|yes|on)\b/im.test(text) && !killSwitchOn(a)) {
    check(checks, 'automation:legacy-kill', 'project', 'fail',
      '_bmad/sdlc/config.yaml says `kill_switch: true`, and nothing reads that key any more — the kill switch is OFF',
      'turn it on where it is read: `yad kill --reason "<why>"`. Then set that line back to false, or delete _bmad/sdlc/ (see `module:legacy-bmad`)');
  }
}

// The module's OLD install folder (E3). Until E3, `yad setup` copied the module config into `_bmad/sdlc/`,
// because yadflow was packaged as a BMAD module. Nothing reads that folder now, and nothing deletes it:
// `automation:legacy-kill` above reads a `kill_switch` line in it, and a delete run before the doctor
// would hide that the switch is off. So the folder is named here, and the team removes it. `_bmad/` on its
// own is BMAD's install and none of ours; only the `sdlc/` folder inside it was written by yadflow.
export function legacyModuleChecks(checks, root) {
  if (!exists(path.join(root, '_bmad', 'sdlc'))) return;
  const installed = exists(path.join(root, MODULE_CONFIG));
  check(checks, 'module:legacy-bmad', 'project', 'warn',
    `_bmad/sdlc/ is left over from before E3, and nothing reads it — the module config is ${MODULE_CONFIG} now`,
    `${installed ? '' : `run \`yad check --fix\` to install ${MODULE_CONFIG}, then `}copy any value you changed in _bmad/sdlc/config.yaml into ${MODULE_CONFIG}, then delete _bmad/sdlc/. If \`automation:legacy-kill\` shows, clear it first — it reads that folder`);
}

// The work-item type, mid-rename. Shape 5 writes `type:` beside `kind:` in `epic.md` and copies the
// value into `state.json`; `kind:` is still the name that is READ. Four things can go wrong while two
// names are alive, and only one of them is a failure:
//
//   A GATE THAT CANNOT SEE THE TYPE   `type:` alone, with no `kind:`, on a change/defect/hotfix.
//             `templates/checks/lineage-check.sh` runs inside the user's repository and is refreshed
//             by `yad update`, which is a separate act from `yad migrate` with no ordering between
//             them — so a repo that migrated but did not update has a copy that reads only `kind:`.
//             It finds none, defaults to `feature`, decides the epic is a parent-free genesis, and
//             stops asking it for its parent. A lineage gate silently disarmed by an upgrade is worth
//             failing over; everything else here is drift a person can take their time with.
//   ONLY THE NEW NAME, on a genesis type. The same half-made pair with nothing at stake — `feature`
//             is what an older reader defaults to anyway.
//   TWO DIFFERENT VALUES   `kind:` and `type:` disagree. The OLD one is being read, and `yad migrate`
//             skips an epic that already has the new key, so only a person can say which was meant.
//   A LEDGER THAT DISAGREES WITH THE EPIC   `state.json` records a `type` that is not what `epic.md`
//             says. The epic.md value is the one the engine reads, so this is a stale copy.
//   A TYPE NOBODY DEFINED   a value outside the five. It reads as a non-genesis type, so the lineage
//             gate gets stricter rather than looser — a warning, not a failure.
//
// `state.json`'s own top-level `kind` is NOT looked at here. That is the `stub` / `foundation` / `discovery`
// lifecycle marker, a different axis, and a stub legitimately carries both at once.
export function typeChecks(checks, root) {
  const epicsDir = path.join(root, 'epics');
  if (!exists(epicsDir)) return;
  const gateBlind = [];
  const newOnly = [];
  const disagree = [];
  const ledger = [];
  const unknown = [];

  for (const e of fs.readdirSync(epicsDir).sort()) {
    if (!isValidEpicId(e)) continue;
    const md = path.join(epicsDir, e, 'epic.md');
    if (!exists(md)) continue; // no epic.md — EP-discovery, not a work item on the ladder
    const fm = readFrontmatter(md);
    const hasOld = typeof fm.kind === 'string' && fm.kind;
    const hasNew = typeof fm.type === 'string' && fm.type;
    const resolved = workItemType(fm);

    if (hasNew && !hasOld) {
      if (isGenesisType(fm.type)) newOnly.push(`${e}: \`type: ${fm.type}\` with no \`kind:\``);
      else gateBlind.push(`${e}: \`type: ${fm.type}\` with no \`kind:\``);
    }
    if (hasOld && hasNew && fm.kind !== fm.type) {
      disagree.push(`${e}: \`kind: ${fm.kind}\` but \`type: ${fm.type}\``);
    }
    if (!WORK_ITEM_TYPES.includes(resolved)) unknown.push(`${e}: \`${resolved}\``);

    const state = readJSON(path.join(epicsDir, e, '.sdlc', 'state.json'), null);
    if (isPlainObject(state) && typeof state.type === 'string' && state.type !== resolved) {
      ledger.push(`${e}: epic.md says \`${resolved}\`, state.json says \`${state.type}\``);
    }
  }

  const some = (list, n) => `${list.slice(0, n).join('; ')}${list.length > n ? ` (+${list.length - n} more)` : ''}`;
  if (gateBlind.length) {
    check(
      checks, 'type:gate-blind', 'shape', 'fail',
      `${gateBlind.length} epic(s) record a type only the newest yadflow can see: ${some(gateBlind, 3)}`,
      'add `kind:` beside `type:` in epic.md. `lineage-check.sh` inside your repo reads `kind:` and, finding none, treats the epic as a parent-free genesis — so it stops requiring the `parent:` a change/defect/hotfix must have. Run `yad update` to refresh the check gates too',
    );
  }
  if (newOnly.length) {
    check(
      checks, 'type:new-only', 'shape', 'warn',
      `${newOnly.length} epic(s) carry only the new name: ${some(newOnly, 2)}`,
      'add `kind:` beside `type:` — it is still the name every other reader uses. Nothing can do it for you: `yad migrate` never writes `epic.md` at all',
    );
  }
  if (disagree.length) {
    check(
      checks, 'type:disagree', 'shape', 'warn',
      `${disagree.length} epic(s) name two different types: ${some(disagree, 2)}`,
      'the OLD name (`kind:`) is the one being read. Set both to the type you meant',
    );
  }
  if (ledger.length) {
    check(
      checks, 'type:ledger', 'shape', 'warn',
      `${ledger.length} epic ledger(s) disagree with their epic.md: ${some(ledger, 2)}`,
      'epic.md is where the type is authored and is what the engine reads. Correct `type` in `.sdlc/state.json`, or fix epic.md if the ledger was right',
    );
  }
  if (unknown.length) {
    check(
      checks, 'type:unknown', 'shape', 'warn',
      `${unknown.length} epic(s) use a type nobody defined: ${some(unknown, 3)}`,
      `a work item is one of ${WORK_ITEM_TYPES.join(' · ')}. An unrecognised value reads as a non-genesis type, so the lineage gate will demand a \`parent:\` for it`,
    );
  }
}

// The grouping theme (E31) — a free tag on `epic.md` that puts several epics under one heading. It is
// deliberately unvalidated: there is no list of allowed themes, and having none is normal. So there is
// nothing here to check about a SINGLE epic. Both reports below are about the tag failing at the one
// job it has, which is putting epics together.
//
// Reported in the `shape` section beside the type and phase checks: those three are the engine's own
// vocabulary, and the golden test freezes the `epics` and `threads` sections against exactly this kind
// of addition (rule 6).
export function themeChecks(checks, root) {
  const epicsDir = path.join(root, 'epics');
  if (!exists(epicsDir)) return;
  const spellings = new Map();   // folded key -> the distinct spellings seen, in first-seen order
  const unreadable = [];
  const commented = [];
  const wholeComment = [];   // `theme: #checkout-revamp` — the form `yad next` prints, which YAML reads as a comment

  for (const e of fs.readdirSync(epicsDir).sort()) {
    if (!isValidEpicId(e)) continue;
    const md = path.join(epicsDir, e, 'epic.md');
    if (!exists(md)) continue;   // no epic.md — EP-discovery, not a work item on the ladder
    const fm = readFrontmatter(md);
    // `readFrontmatter` turns `theme: [a, b]` into an array, and a theme is ONE tag. Left alone the
    // value would simply read as absent, so the epic would drop out of every grouping in silence.
    // An EMPTY list is not this — `theme: []` plainly says "no theme", and so does a blank `theme:`,
    // which is what the skill templates ship.
    if (Array.isArray(fm.theme)) {
      if (fm.theme.length) unreadable.push(`${e}: \`theme: [${fm.theme.join(', ')}]\``);
      continue;
    }
    const t = themeOf(fm);
    if (!t) {
      // The reader cuts `theme: #checkout-revamp` to nothing (#618), as YAML does — but that is the form
      // `yad next` prints, so it was almost certainly meant as the tag. Read the raw line to say so. Only
      // a single `#word` is taken for a tag: `theme: # none yet` is a real comment, and says nothing.
      const raw = rawFrontmatterValue(md, 'theme');
      if (raw !== null && /^#+[^\s#]\S*$/.test(raw.replace(/^[ \t]+|[ \t]+$/g, ''))) wholeComment.push(`${e}: \`theme:${forTerminal(raw)}\``);
      continue;
    }
    // A `#` left inside the tag is almost always a comment that was not read as one: `readFrontmatter`
    // and the check gates' `fm_val` cut a `#` with a space before it (#618), but not one with none
    // (`checkout#note`) or one inside quotes, so it lands in the value. The tag IS read — it is not
    // unreadable — but it now includes the note, so it groups only with epics carrying that exact
    // text. Reported on its own rather than as a spelling variant, which would be true of
    // `#checkout-revamp` beside `checkout-revamp` while naming the wrong problem.
    if (t.includes('#')) { commented.push(`${e}: \`theme: ${t}\``); continue; }
    const key = themeKey(t);
    // Nothing left after the fold — a tag of pure punctuation or symbols, like `🎯`. Nothing is wrong
    // with it: it reads, and two epics carrying it group by being the same string. It is only left OUT
    // of the variant report, which has nothing to compare. Keeping it IN would be the bug: every such
    // tag folds to the same empty key, so `🎯` and `···` would be reported as one theme spelled two
    // ways — which is exactly backwards.
    if (!key) continue;
    const seen = spellings.get(key) || [];
    if (!seen.includes(t)) seen.push(t);
    spellings.set(key, seen);
  }

  const variants = [...spellings.values()].filter((v) => v.length > 1);
  const some = (list, n) => `${list.slice(0, n).join('; ')}${list.length > n ? ` (+${list.length - n} more)` : ''}`;
  if (variants.length) {
    check(
      checks, 'theme:variants', 'shape', 'warn',
      `${variants.length} grouping theme(s) are spelled more than one way: ${some(variants.map((v) => v.map((x) => `\`${x}\``).join(' / ')), 2)}`,
      'these are one theme typed differently, and they group as two. Pick one spelling and use it in every `epic.md` that belongs to the group',
    );
  }
  if (unreadable.length) {
    check(
      checks, 'theme:unreadable', 'shape', 'warn',
      `${unreadable.length} epic(s) have a \`theme:\` nothing can read: ${some(unreadable, 3)}`,
      'a theme is ONE free tag — a word or short phrase, in any language. A list is read as no theme at all, so the epic drops out of every grouping',
    );
  }
  // One row for both: a `#` left in the tag, and a tag that is wholly a comment.
  if (commented.length || wholeComment.length) {
    const said = [
      commented.length && `${commented.length} epic(s) have a \`#\` inside the theme itself: ${some(commented, 3)}`,
      wholeComment.length && `${wholeComment.length} epic(s) have a \`theme:\` that is only a comment, so they have no theme: ${some(wholeComment, 3)}`,
    ].filter(Boolean);
    const hints = [
      commented.length && 'the frontmatter readers cut a `# comment` only when a space or tab comes before the `#` and it is outside quotes, so a `#` with none, or in quotes, and everything after it is part of the tag — the epic then groups only with epics carrying that exact text. Write the tag bare.',
      wholeComment.length && 'In `theme: #tag` this whole value is a YAML comment (a `#` after a space starts one), so the epic is in no group — write the tag bare, without the `#`.',
    ].filter(Boolean);
    check(
      checks, 'theme:commented', 'shape', 'warn', said.join('; '),
      `${hints.join(' ')} \`yad next\` and \`yad thread\` print a \`#\` in front of it, but that is decoration on the screen, not part of the value`,
    );
  }
}

// The raw text after `key:` on that key's last line in the first frontmatter block (the line the reader
// keeps, since a later key wins), or null when there is none. For a report that must see what the
// reader cut.
function rawFrontmatterValue(file, key) {
  const m = String(readPlainText(file) ?? '').match(/^---\n([\s\S]*?)\n---/);
  if (!m) return null;
  const lines = m[1].split('\n').filter((l) => l.startsWith(`${key}:`));
  return lines.length ? lines[lines.length - 1].slice(key.length + 1) : null;
}

// #354 — the design frames each story records (`design-frames: [id, …]`). The rule is `frameFindings` in
// cli/story-frames.mjs, the same one `yad story frames` prints, and every finding is a warning there too,
// so the two never disagree. No row at all when no story records frames: most Products have no design
// tool, and a line saying so on every run would teach people to skip the section.
export function storyFrameChecks(checks, root) {
  const epicsDir = path.join(root, 'epics');
  if (!exists(epicsDir)) return;
  const stories = allStoryFrames(root, epicIds(root).sort());
  if (!stories.length) return;
  const problems = stories.flatMap((s) => s.findings.map((f) => `${forTerminal(s.story)}: ${f.message}`));
  if (!problems.length) {
    const withFrames = stories.filter((s) => s.frames > 0).length;
    const noScreens = stories.length - withFrames;
    const parts = [
      ...(withFrames ? [`${withFrames} story(ies) record design frames, and every frame ID is in its epic's design-links.json`] : []),
      ...(noScreens ? [`${noScreens} story(ies) say they have no screens (\`${FRAMES_KEY}: []\`)`] : []),
    ];
    check(checks, 'stories:design-frames', 'shape', 'ok', parts.join('; '));
    return;
  }
  const shownN = 3;
  const list = `${problems.slice(0, shownN).join('; ')}${problems.length > shownN ? ` (+${problems.length - shownN} more)` : ''}`;
  check(
    checks, 'stories:design-frames', 'shape', 'warn',
    `${problems.length} problem(s) with the design frames stories record: ${list}`,
    `run \`yad story frames <story>\` for one story's frames and findings, and rename a story file whose name is not \`<epic>-S<n>.md\` (the command cannot read it). Fixing \`${FRAMES_KEY}\` changes the story file, so a stories review that already passed must approve it again`,
  );
}

// A project's chain against the step catalogue (E4). `phaseChecks` below asks whether a step id is
// KNOWN; this asks whether a known step is set up the way the catalogue says it is.
//
// IT REPORTS AND CHANGES NOTHING, and when the two disagree THE FILE WINS for this whole major
// (rule 3). `yad epic new` seeds from the catalogue and three of the five authoring skills now call
// it, so a fresh epic on those routes cannot disagree with it by accident — but `yad-discovery` and
// `yad-change` still write their own, a chain may legitimately leave a step out (not every epic has a
// `ui-design`), and a project may hold a chain from a newer yadflow. So a mismatch is a warning about a file somebody should look at, never
// a rewrite — the same discipline as `workItemType`.
//
// Nothing here reports a step that is ABSENT from a chain. Skipping `ui-design` on an epic with no
// screens is a normal thing to do, and a check that nagged about it would train people to ignore the
// section that also carries the two below, which are real breakage.
export function catalogueChecks(checks, root) {
  const wrongArtifact = [];
  const noArtifact = [];
  const wrongKind = [];
  const orphanGate = [];
  const offRoute = [];

  for (const e of epicIds(root)) {
    const state = readJSON(path.join(epicRoot(root, e), '.sdlc', 'state.json'), null);
    if (!isPlainObject(state) || !Array.isArray(state.steps)) continue;
    const present = new Set(state.steps.map((s) => s?.id).filter((x) => typeof x === 'string'));

    // Which lifecycle profile is this epic walking? Worked out from the CHAIN, not from the `profile`
    // key shape 6 records — the key says which route the epic was started on, and this is about the
    // steps as they stand. (`profileChecks` below is what compares the two.) A chain matching NO
    // profile carries a step no route has, or has them out of order, and `yad next` walks a chain in
    // array order: the step it names next is then whatever happens to sit there, not the step that
    // comes next in any route.
    if (state.steps.length && !matchLifecycleProfile(state.steps)) {
      const known = state.steps.filter((x) => stepDef(x?.id));
      // Only reported when every step is one the catalogue knows. An id from a newer release is
      // `phase:unknown`'s business, and a chain full of them would otherwise be reported twice.
      if (known.length === state.steps.length) {
        offRoute.push(`${e}: \`${state.steps.map((x) => x.id).join(' → ')}\``);
      }
    }

    for (const step of state.steps) {
      const def = step && typeof step.id === 'string' ? stepDef(step.id) : null;
      if (!def) continue;   // unknown id — `phase:unknown` below is the check for that
      // ONLY THE ARTIFACT COMPARISON skips a Build id, and only because there is nothing to compare:
      // Build runs per story per code repo out of `build-state/`, so those catalogue rows carry no
      // epic-level artifact. The two checks below still run on a Build id in an epic chain, which is
      // right — `implement` written as a `review+approve` step is wrong wherever it appears.
      //
      // The artifact is what the gate HASHES. A chain naming a different one binds the approval to
      // the wrong file, so the gate can pass while the artifact everybody reviewed sits unapproved.
      //
      // Compared through `artifactBase`, which is how every consumer reads this field
      // (`findReviewStep`, `artifactHash`, `yad gate`). It maps `stories`, `stories/`, `stories.md`
      // and `stories/EP-x-S01.md` all to one gate, so those spellings differ on paper and are the
      // same artifact in fact. Comparing the raw strings would warn that a chain which gates, hashes
      // and approves perfectly is bound to the wrong file — a false statement, and the kind that
      // teaches people to stop reading warnings.
      if (def.artifact && typeof step.artifact === 'string' && step.artifact
          && !artifactAgrees(def, step.artifact)) {
        wrongArtifact.push(`${e} \`${step.id}\`: \`${step.artifact}\`, catalogue says \`${def.artifact}\``);
      }
      // A Shape step with NO artifact at all is the one shape that crashes rather than misfires:
      // `artifactBase(undefined)` throws, so `yad gate` on such a chain dies with an unhandled
      // TypeError instead of a message. Reported here because this is where the catalogue knows the
      // step should have named a file.
      if (def.artifact && (step.artifact === undefined || step.artifact === null || step.artifact === '')) {
        noArtifact.push(`${e} \`${step.id}\` (should be \`${def.artifact}\`)`);
      }
      // `type` in the file is `author` or `review+approve`; the catalogue calls the second one
      // `review`. A step on the wrong side of that line is not driven by what drives it: an author
      // step written as a gate is never closed by `yad gate`, and a gate written as an author step is
      // handed to a skill that has no artifact to write.
      const fileKind = step.type === 'review+approve' ? 'review' : step.type === 'author' ? 'author' : null;
      if (fileKind && fileKind !== def.kind) {
        wrongKind.push(`${e} \`${step.id}\`: \`${step.type}\`, catalogue says \`${def.kind}\``);
      }
      // A gate whose author step is not in the chain has nothing to review. Note what this does NOT
      // do: it does not block the steps after it. `preconditionsMet` only requires the steps BEFORE
      // one in the array to be done, and an absent step is in no such position — that is the
      // different problem of an author step present and stranded (issue #131), which
      // `stateInvariants` already reports.
      if (def.reviews && !present.has(def.reviews)) {
        orphanGate.push(`${e} \`${step.id}\` reviews \`${def.reviews}\`, which is not in the chain`);
      }
    }
  }

  const some = (list, n) => `${list.slice(0, n).join('; ')}${list.length > n ? ` (+${list.length - n} more)` : ''}`;
  if (offRoute.length) {
    const routes = LIFECYCLE_PROFILES.map((p) => `\`${p.id}\` (${p.title})`).join(' · ');
    check(
      checks, 'step:off-route', 'shape', 'warn',
      `${offRoute.length} epic(s) walk a chain that matches no lifecycle profile: ${some(offRoute, 2)}`,
      `a profile is the route an epic takes through the steps — ${routes}. Leaving a step OUT is fine; a step no route has, or two in the wrong order, is not: \`yad next\` reads the chain in the order it is written, so it will name whatever sits next rather than what comes next. In \`.sdlc/state.json\`, put the steps back in a route's order — and REMOVE any step no route has, which reordering cannot fix. A Build step (\`spec\`, \`tasks\`, \`implement\`, \`checks\`, \`engineer-review\`) is one of those: Build runs per story per repo out of \`build-state/\`, so it belongs in no epic chain`,
    );
  }
  if (wrongArtifact.length) {
    check(
      checks, 'step:artifact', 'shape', 'warn',
      `${wrongArtifact.length} step(s) name an artifact the catalogue does not: ${some(wrongArtifact, 3)}`,
      'the artifact is the file the review gate hashes, so a wrong one binds the approval to the wrong file. Correct `artifact` in `.sdlc/state.json`, or leave it if this project deliberately runs a different chain — nothing is rewritten either way',
    );
  }
  if (noArtifact.length) {
    check(
      checks, 'step:no-artifact', 'shape', 'warn',
      `${noArtifact.length} step(s) name no artifact at all: ${some(noArtifact, 3)}`,
      'the gate reads this field to know what to hash, and a missing one is not treated as "nothing" — `yad gate` stops with an unhandled error on this epic. Add `artifact` to the step in `.sdlc/state.json`',
    );
  }
  if (wrongKind.length) {
    check(
      checks, 'step:kind', 'shape', 'warn',
      `${wrongKind.length} step(s) are the wrong kind of step: ${some(wrongKind, 3)}`,
      'an author step is run by a skill and a `review+approve` step by `yad gate`. On the wrong side of that line the step is never driven by the thing that drives it',
    );
  }
  if (orphanGate.length) {
    check(
      checks, 'step:orphan-gate', 'shape', 'warn',
      `${orphanGate.length} review gate(s) review a step that is not there: ${some(orphanGate, 3)}`,
      'nothing in this chain tells anyone to write the artifact the gate reviews, and for a directory artifact the hash comes back empty, so the gate has nothing to bind an approval to. Add the author step, or drop the gate if this chain deliberately inherits that artifact from its parent epic',
    );
  }
}

// The lifecycle profile an epic RECORDS (E17, shape 6) against the chain it actually walks.
//
// Before shape 6 the route was only ever derived, so it could not be wrong — it was whatever the chain
// said. Now `state.json` names it, and a name can go stale: someone edits the chain by hand, or copies
// a ledger from another epic, and the file claims a route it is no longer on. That matters because the
// name is what a seed and a renderer trust WITHOUT re-reading the chain.
//
// Reported, never corrected. The file wins for this whole major (rule 3) — an epic may carry a route
// from a newer yadflow, and `yad migrate` deliberately never overwrites a `profile` somebody wrote.
//
// NO OVERLAP WITH `step:off-route`, on purpose. That check fires when a chain fits no route at all,
// and it already tells the user their chain is broken and how. Re-reporting the same epic here as
// "the recorded route disagrees" would name the same fault twice with two different remedies, so this
// check speaks only when the chain fits a route CLEANLY and it is a different one from the record.
export function profileChecks(checks, root) {
  const unknown = [];
  const disagree = [];

  for (const e of epicIds(root)) {
    const state = readJSON(path.join(epicRoot(root, e), '.sdlc', 'state.json'), null);
    // No key at all is the normal state for a chain that matches no route: `stampProfile` declines to
    // invent one, and `step:off-route` is what reports that chain. Nothing to say here.
    if (!isPlainObject(state) || !('profile' in state)) continue;
    const recorded = state.profile;
    if (!lifecycleProfile(recorded)) {
      unknown.push(`${e}: \`${recorded === null ? 'null' : String(recorded)}\``);
      continue;
    }
    const matched = matchLifecycleProfile(state.steps);
    if (matched && matched !== recorded) {
      disagree.push(`${e}: records \`${recorded}\`, its chain is \`${matched}\``);
    }
  }

  const some = (list, n) => `${list.slice(0, n).join('; ')}${list.length > n ? ` (+${list.length - n} more)` : ''}`;
  if (unknown.length) {
    check(
      checks, 'profile:unknown', 'shape', 'warn',
      `${unknown.length} epic(s) record a lifecycle profile nobody defined: ${some(unknown, 3)}`,
      `a profile is one of ${LIFECYCLE_PROFILES.map((p) => p.id).join(' · ')}. An unrecognised value means nothing can say which route this epic is on, so every reader falls back to matching the chain — set \`profile\` in \`.sdlc/state.json\` to the route it walks, or delete the key and let it be derived`,
    );
  }
  if (disagree.length) {
    check(
      checks, 'profile:disagree', 'shape', 'warn',
      `${disagree.length} epic(s) record a route their chain is not on: ${some(disagree, 2)}`,
      'the chain is what `yad next` walks step by step, and the recorded name is the label on top of it — so a stale label misleads whoever reads the record instead of the steps. It is not only cosmetic: the recorded name is what decides which steps this epic may SKIP (E35), deliberately, because a chain carrying a step from a newer release fits no route here and must not lose its optional steps for it. Correct `profile` in `.sdlc/state.json` to the route the chain shows',
    );
  }
}

// A step marked N/A ("skipped") that the epic's own route does NOT mark optional (E35).
//
// This could not be reported before, because the engine kept one list of skippable steps for the whole
// project: a step optional on any route was skippable on every epic. Now the question is answered by
// the route the epic is on, so the two can disagree — a chain edited by hand, a recorded route changed,
// or a ledger copied from an epic on a different route.
//
// WHAT IT COSTS, stated the same way the hint states it. `gatePredicate` honours `skipped: true` only
// for a step this epic's route marks optional, so a skip the route does not allow stops
// short-circuiting. NOTHING BREAKS: the step is already `done`, so `yad gate sync` takes its
// already-done branch, reports that the rule no longer holds and changes nothing — no step is
// un-advanced, no review re-opens. What is lost is the justification: the gate stops treating the skip
// as the reason the step passed, which is the whole point of recording a skip. This says so before the
// next sync rather than after it.
//
// Reported, never corrected, like everything else here: clearing the flag would erase a recorded
// decision, and re-marking the step `blocked` would undo work the team may have finished.
export function skipChecks(checks, root) {
  const some = (list, n) => `${list.slice(0, n).join('; ')}${list.length > n ? ` (+${list.length - n} more)` : ''}`;
  const bad = [];

  for (const e of epicIds(root)) {
    const state = readJSON(path.join(epicRoot(root, e), '.sdlc', 'state.json'), null);
    if (!isPlainObject(state) || !Array.isArray(state.steps)) continue;
    // Silent on an epic `profile:disagree` already names. Both findings come from the same stale
    // label, and that check's remedy — correct `profile` to the route the chain shows — clears this
    // one too. Naming one fault twice with two remedies is what this file forbids itself elsewhere.
    if (recordedRouteDisagrees(state)) continue;
    const optional = optionalStepsFor(state);
    // `claimsSkipped`, not the canonical state: this check exists to report a claim the route does not
    // allow, so it has to see the claim before it can refuse it. A HALF-STAMPED one — `skipped: true`
    // on a step that is not `done` — is the case most worth reporting, and reading the canonical state
    // would let exactly that one through silently (E38).
    // A `deferred` step (E37) needs the same route permission, because the chain walks past it with no
    // approvals on its review — so the same finding covers it. It has no legacy flag, so its status word
    // is the claim.
    const skipped = new Set(state.steps.filter((x) => (claimsSkipped(x) || stepStatus(x) === 'deferred') && typeof x.id === 'string').map((x) => x.id));
    for (const step of state.steps) {
      if (!skipped.has(step.id)) continue;
      if (isSkippableStep(step.id, optional)) continue;
      // AUTHOR STEPS ONLY, when the pair is both marked. One `yad skip` stamps a step and its gate, so
      // listing both reads as two faults for one action — and the remedy below takes the author step's
      // id. A gate marked on its own is a different, real fault and is still reported.
      if (step.id.endsWith('-review') && skipped.has(step.id.replace(/-review$/, ''))) continue;
      bad.push(`${e}/${step.id}`);
    }
  }

  if (bad.length) {
    check(
      checks, 'skip:not-optional', 'shape', 'warn',
      `${bad.length} skipped or deferred step(s) their epic's route does not mark optional: ${some(bad, 3)}`,
      'the gate fails closed on a skip the route does not allow, so it stops treating the skip as the reason the step passed. On a step already marked N/A in full nothing breaks: it reads as passed either way, and `yad gate sync` reports that the rule no longer holds and changes nothing — what is lost is the justification. A HALF-STAMPED one is different and is why this reads the claim rather than the state: `skipped: true` on a step that is not finished is a flag nothing honours, so the step is simply not done and the chain waits on it. Either the epic is on the wrong route (`step:off-route`), or the skip was written by hand — `yad unskip <epic> <step>` puts the step back in the chain (`yad undefer <epic> <step>` for a deferred one). It refuses, naming the step, once work has started past the step that follows the skipped pair, or that step is finished: the chain has been built on the skip by then, and putting it right is a decision about that later work, not a command',
    );
  }
}

// ---- the step-state model (E38) -----------------------------------------------------------------
//
// Two findings about a step's `status`, both REPORTED and never corrected — the same discipline as
// every other check in this file. Correcting either one would mean this command deciding what
// somebody's file meant, which is exactly what a project runs `yad doctor` to avoid.
//
// `step:unknown-status` — a status no word in STEP_STATES names, and no legacy spelling either.
// This is NOT automatically a fault. A project may hold a step written by a NEWER yadflow, and for
// this whole major the file wins (the same rule as the step catalogue and the work-item type). What
// it costs is real and worth saying once: `stepStatus` fails closed on a word it cannot name, so
// every reader treats the step as neither passed nor authored — the chain stops there, and
// `yad next` will keep naming the step before it.
//
// `step:no-record` — a status that must say WHY and does not. Four of the eight states carry a
// record: `skipped`, `deferred`, `satisfied` and `blocked`. A skip with no reason is the thing the
// whole design refuses — "a recorded skip is not a hole in the audit trail, it IS the audit trail" —
// so a recorded state with nothing recorded on it is a hole wearing the shape of a record.
//
// TWO DELIBERATE NARROWINGS, and each of them is what keeps this check honest rather than noisy:
//
//  1. It reads the `status` FIELD literally, not `stepStatus`. The legacy encodings carry their own
//     provenance — a skipped step has `skipReason`/`skippedBy`/`skippedAt`, an inherited one has
//     `inheritedFrom`/`boundHash` — and for this major those ARE the record. Asking a pre-shape-7
//     project for a `record` it had no way to write would report every change-epic in the project,
//     including the frozen one the golden test pins.
//  2. A literal `blocked` is asked for a record only at shape 7 and above. Below it, `blocked` is the
//     old spelling of "not started" and there is nothing to explain. At shape 7 the stamper has
//     already rewritten those, so one that remains was hand-written — and it still READS as `todo`,
//     which is the surprising half and what the hint leads with.

// The shape in which `blocked` stopped meaning "not started". A FIXED historical number, not
// `SCHEMA_VERSION`: that one moves with every future shape change, and this fact does not.
const BLOCKED_CHANGED_MEANING_AT = 7;

export function stepStateChecks(checks, root) {
  const some = (list, n) => `${list.slice(0, n).join('; ')}${list.length > n ? ` (+${list.length - n} more)` : ''}`;
  const unknown = [];
  const noRecord = [];
  const owed = [];

  for (const e of epicIds(root)) {
    const state = readJSON(path.join(epicRoot(root, e), '.sdlc', 'state.json'), null);
    if (!isPlainObject(state) || !Array.isArray(state.steps)) continue;
    // The shape as the FILE records it, by rule 1: no key means shape 1.
    const shape = Number.isInteger(state.schemaVersion) ? state.schemaVersion : 1;
    for (const d of owedSteps(state)) owed.push(`${e}/${d.id.replace(/-review$/, '')} (${stepStatus(d) ?? d.status})`);
    for (const step of state.steps) {
      if (!isPlainObject(step) || typeof step.id !== 'string') continue;
      if (typeof step.status !== 'string') continue; // `validateState` is what reports a missing one
      if (!stepStatus(step)) { unknown.push(`${e}/${step.id}: \`${step.status}\``); continue; }
      if (!RECORDED_STEP_STATES.includes(step.status)) continue;
      if (step.status === 'blocked' && shape < BLOCKED_CHANGED_MEANING_AT) continue;
      if (!isStepRecord(step.record)) noRecord.push(`${e}/${step.id} (${step.status})`);
    }
  }

  if (unknown.length) {
    check(
      checks, 'step:unknown-status', 'shape', 'warn',
      `${unknown.length} step(s) carry a status this release does not know: ${some(unknown, 3)}`,
      `the states this engine knows are ${STEP_STATES.map((x) => x.id).join(' · ')}. Nothing is rewritten: a chain may legitimately come from a newer yadflow, and the file wins. But an unnamed state fails closed — the step counts as neither passed nor authored, so the chain stops there and \`yad next\` keeps naming the step in front of it. Either upgrade the CLI to the release that wrote it, or correct the value in \`.sdlc/state.json\``,
    );
  }
  // `step:debt` (E41) — a reminder, not a fault: the team chose to owe the work (`yad defer --debt`), and
  // this repeats on every run until the step's review passes, which is what clears the flag.
  if (owed.length) {
    check(
      checks, 'step:debt', 'shape', 'warn',
      `${owed.length} step(s) still owed as debt: ${some(owed, 3)}`,
      `a debt is a step deferred with \`--debt\`: owed back, and reminded until paid. \`yad undefer <epic> <step>\` starts paying it — after later work has finished, the step re-opens beside that work, which stays done — and the debt clears when the step's review passes${isVerifiedLedger(readJSON(productConfigPath(root), null)) ? '. On this verified Product `yad undefer` is refused once an epic\'s ledger is on the default branch: only CI writes `state.json` there, and CI has no step for it yet' : ''}`,
    );
  }
  if (noRecord.length) {
    check(
      checks, 'step:no-record', 'shape', 'warn',
      `${noRecord.length} step(s) hold a recorded state with nothing recorded: ${some(noRecord, 3)}`,
      `${RECORDED_STEP_STATES.join(' · ')} each have to say WHY — a \`record\` of \`{ reason, by, date, link? }\` — because the reason is the audit trail the state exists to leave. A \`blocked\` with no record is the one that also changes meaning: every reader falls back to treating it as \`todo\` (not started), so the step does not read as waiting on anybody. Add the \`record\` in \`.sdlc/state.json\`, or move the step to the state that describes it`,
    );
  }
}

// `owners:ignored` (E47). A step owner file that cannot be read is skipped in silence everywhere else —
// `yad next` prints no owner and the capture hook warns nobody — so the assignment the team thinks it made
// does nothing. Say so here. A file for a step that cannot be assigned, or that is not on the epic's chain,
// is the same kind of dead line.
export function ownerChecks(checks, root) {
  const bad = epicIds(root).flatMap((e) => readOwners(root, e))
    .filter((o) => o.error || o.onChain === false)
    .map((o) => (o.error ? o : { ...o, error: `${o.path}: ${o.step} is not on ${o.epic}'s chain` }));
  if (!bad.length) return;
  const shown = bad.slice(0, 3).map((o) => o.error).join('; ');
  check(checks, 'owners:ignored', 'project', 'warn',
    `${bad.length} step owner file(s) do nothing: ${shown}${bad.length > 3 ? ` (+${bad.length - 3} more)` : ''}`,
    'such a file is ignored — no owner is shown and the edit-time warning is off. For a step on the chain, `yad assign <epic> <step> --force` replaces it and `yad unassign <epic> <step> --force` removes it; for any other, delete it (`git rm <path>`). `yad owners` lists them all');
}

// `members:*` (E131). A member file that cannot be used, or an account or email two files share, pairs
// nothing — the person it was meant to join counts twice, and nobody is told anywhere else. And where no
// CI runs (a local ledger, no platform), nothing checks a member file: say that it is its owner's statement.
export function memberChecks(checks, root) {
  let got;
  try { got = readMembers(root); } catch { return; }
  const some = (list) => `${list.slice(0, 3).join('; ')}${list.length > 3 ? ` (+${list.length - 3} more)` : ''}`;
  if (got.errors.length) {
    check(checks, 'members:unreadable', 'project', 'warn', `${got.errors.length} member file(s) pair nothing: ${some(got.errors.map((e) => e.error))}`,
      'such a file joins no email to any login, so its person counts twice and is not on the team list. Its owner runs `yad member add` to write it again; otherwise delete it (`yad member remove <login> --reason …`)');
  }
  if (got.duplicates.length) {
    check(checks, 'members:duplicate', 'project', 'warn', `an account or email is in two member files: ${some(got.duplicates)}`,
      'one account and one email belong to one member. Until one file is fixed, neither file joins it. On a verified Product the member-check gate refuses the PR that adds the second');
  }
  // Which files the gate COUNT leaves out, and why (review 3): no live gate, or a file the gate never judged.
  if (got.members.length && got.identity.verified && got.identity.platform === 'github') {
    const judged = judgedMemberFiles(root, got.identity);
    const left = got.members.filter((m) => !judged.files.has(m.rel)).map((m) => m.rel);
    if (left.length) {
      check(checks, 'members:untrusted', 'project', 'warn', `${left.length} member file(s) are not used by the active-people count: ${left.slice(0, 3).join('; ')}${left.length > 3 ? ` (+${left.length - 3} more)` : ''}`,
        judged.live ? 'no gate as shipped judged them: each was last changed before the member-check gate or its workflow last changed on origin\'s default branch (every `yad update` that changes either resets this), or differs here from origin — its owner runs `yad member add` again, and that change is judged'
          : 'the member-check gate or its workflow on origin\'s default branch is missing, edited, or from another yadflow version than this one — `yad update` installs the shipped copies, then each member runs `yad member add` again');
    }
  }
  if (got.members.length && !got.identity.verified) {
    check(checks, 'members:unchecked', 'project', 'ok', `${got.members.length} member file(s), and no CI checks them on this Product`,
      'with a local ledger or no platform, no member-check gate runs, so each member file is its owner\'s own statement');
  }
}

// The installed gates whose changed list must name a rename by both paths (E114), and the test for one
// that does not. Read as bash reads it, one command at a time, so one fixed command never hides its blind
// twin: a `#` line is prose and is dropped FIRST (a `\` at its end does not go on); then a line ending in
// `\` goes on to the next, as a hand-edited copy may split `git … \ diff --name-only`; then each line is
// cut at `&&`, `||`, `;` and `|`, so `fixed && \ blind` is two commands, not one.
export const RENAME_BLIND_GATES = ['checks/contract-check.sh', 'checks/backfill-check.sh'];
const renameBlindCommand = (c) => /\bgit\b.*\bdiff\b.*(--name-only|--raw)/.test(c) && !/--no-renames/.test(c);
export const renameBlindText = (src) => src.split('\n').map((l) => (/^\s*#/.test(l) ? '' : l)).join('\n')
  .replace(/\\\r?\n/g, ' ').split('\n').some((l) => l.split(/&&|\|\||;|\|/).some(renameBlindCommand));
export function renameBlindGate(file) {
  const src = readPlainText(file);
  if (src === null) return false;
  return renameBlindText(src);
}
// E115: a contract-check that never reads the tree for links under specs/. Read like the one above — a
// `#` line is prose, a line ending in `\` goes on — and it is enough that ONE command runs `git ls-tree`
// on HEAD: no older copy ever did, and the current one reads the whole tree (the name `specs` is in its
// awk). HEAD, because E117 added a second `git ls-tree`, of the BASE, that finds sibling link.md files.
export const symlinkBlindText = (src) => !src.split('\n').map((l) => (/^\s*#/.test(l) ? '' : l)).join('\n')
  .replace(/\\\r?\n/g, ' ').split('\n').some((l) => /\bgit\b.*\bls-tree\b.*\bHEAD\b/.test(l));
export function symlinkBlindGate(file) {
  const src = readPlainText(file);
  if (src === null) return false;
  return symlinkBlindText(src);
}
// #233: a contract-check from before the gate followed a pointer lock over every hop. The current one
// defines `lock_walk`; a `#` line is prose.
export const pointerBlindText = (src) => !src.split('\n').some((l) => /^\s*lock_walk\s*\(\)/.test(l));
export function pointerBlindGate(file) {
  const src = readPlainText(file);
  if (src === null) return false;
  return pointerBlindText(src);
}
// E116: a backfill-check that reads the spec from the PR's working tree, or never reads the tree at HEAD
// for links under src/, or splits its --raw list with `tr`. Read like the ones above; no older copy ran
// `git ls-tree` or `git cat-file`.
export const backfillBlindText = (src) => {
  const lines = src.split('\n').map((l) => (/^\s*#/.test(l) ? '' : l)).join('\n').replace(/\\\r?\n/g, ' ').split('\n');
  return !lines.some((l) => /\bgit\b.*\bls-tree\b.*\bHEAD\b/.test(l)) || !lines.some((l) => /\bgit\s+cat-file\s/.test(l))
    // The first E116 copy split its --raw list into lines with `tr`, so one path with a newline hid every
    // feature after it (review 1). The current one pairs the records NUL by NUL.
    || lines.some((l) => /\bgit\b.*\bdiff\b.*--raw\b.*\|\s*tr\b/.test(l));
};
export function backfillBlindGate(file) {
  const src = readPlainText(file);
  if (src === null) return false;
  return backfillBlindText(src);
}
// E120: a Product-reading gate that never reads `.sdlc/product-link.json` (no non-comment command naming
// it). Read like the ones above.
export const productRecordBlindText = (src) => !src.split('\n').map((l) => (/^\s*#/.test(l) ? '' : l)).join('\n')
  .replace(/\\\r?\n/g, ' ').split('\n').some((l) => /\bgit\b.*product-link\.json/.test(l));
export function productRecordBlindGate(file) {
  const src = readPlainText(file);
  if (src === null) return false;
  return productRecordBlindText(src);
}
// #425. The GitHub gate workflows that must never start on `edited` (the Product's under the old name too).
export const EDIT_RUN_WORKFLOWS = Object.freeze(['.github/workflows/yad-checks.yml', '.github/workflows/yad-product-checks.yml', '.github/workflows/yad-hub-checks.yml']);
// `edited` in a `types:` list, inline or as a block item; a `#` comment is prose, not a trigger.
export const editRunText = (src) => src.split('\n').map((l) => l.replace(/(^|\s)#.*$/, '')).some((l) =>
  /^\s*types:.*(?:^|[\s[,'"])edited(?:$|[\s\],'"])/.test(l) || /^\s*-\s*(['"]?)edited\1\s*$/.test(l));
export function editRunWorkflow(file) {
  const src = readPlainText(file);
  if (src === null) return false;
  return editRunText(src);
}
// The checks workflows a connected repo may carry (one per platform).
export const CHECK_WORKFLOWS = ['.github/workflows/yad-checks.yml', '.gitlab/ci/yad-checks.yml'];
// E117: a Product-reading gate that does not read link.md from the base (`git show`) or a tracked Product
// from the base commit (`git checkout-index`, from a throwaway index). Read like the two above; no older
// copy ran either command.
export const PRODUCT_PATH_GATES = ['checks/contract-check.sh', 'checks/lineage-check.sh', 'checks/epic-open.sh', 'checks/reconcile-debt-check.sh'];
export const productPathBlindText = (src) => {
  const lines = src.split('\n').map((l) => (/^\s*#/.test(l) ? '' : l)).join('\n').replace(/\\\r?\n/g, ' ').split('\n');
  return !lines.some((l) => /\bgit\s+show\s/.test(l)) || !lines.some((l) => /\bgit\s+checkout-index\s/.test(l));
};
export function productPathBlindGate(file) {
  const src = readPlainText(file);
  if (src === null) return false;
  return productPathBlindText(src);
}

// `owners:rename-blind` (E47). The wired `pr-title` / `pr-template` checks let a PR of step owner files alone
// through, and of the issue-links and roadmap-items records (#512: one pattern, found by its owners half). Safe only
// while the product-checks workflow lists renames by BOTH paths (`--no-renames`).
// `yad update` keeps a workflow the team changed by hand, so a Product can hold the new checks and the old
// workflow — and then `git mv epic.md .sdlc/owners/epic.json` on a non-review branch passes. Say so.
// The old names too (E123): an edited `yad-hub-checks.yml` is kept by `yad update`, and still runs.
export function ownerGuardChecks(checks, root) {
  const read = (rel) => readPlainText(path.join(root, rel));
  // The exemption's own pattern, not any mention of the folder: a comment is not a rule.
  const exempting = ['checks/pr-title.sh', 'checks/pr-template.sh'].filter((rel) => read(rel)?.includes('\\.sdlc/owners/[^/]+\\.json$'));
  if (!exempting.length) return;
  // Line by line: one fixed diff line must not hide its blind twin in the other job.
  const blind = PRODUCT_CHECK_WORKFLOWS.filter((rel) => renameBlindText(read(rel) || ''));
  if (!blind.length) return;
  // The records' half (#512) is named only when every exempting copy has it: an older copy the team edited
  // exempts owner files alone, and the message must not claim more than the copy on disk lets through.
  const records = exempting.every((rel) => read(rel)?.includes('issue-links\\.json$'));
  check(checks, 'owners:rename-blind', 'project', 'warn',
    records
      ? `${blind.join(', ')} lists a PR's changes without \`--no-renames\`, while ${exempting.join(' and ')} let a PR of step owner files, issue-links files or the roadmap-items file alone through — so moving an artifact into .sdlc/owners/, or onto .sdlc/issue-links.json or .sdlc/roadmap-items.json, on a non-review branch passes both`
      : `${blind.join(', ')} lists a PR's changes without \`--no-renames\`, while ${exempting.join(' and ')} let a PR of step owner files alone through — so moving an artifact into .sdlc/owners/ on a non-review branch passes both`,
    'add `--no-renames` (and `-c core.quotePath=false`) to that workflow\'s `git diff --name-only` lines, as the shipped one has — `yad update` did not replace it because it was changed by hand');
}

// Names the `hub` -> Product rename moved (E123), on the Product. Two kinds, both warnings:
//   renamed:<old path>   something yad installed is still under its old name — a skill folder, or a CI
//                        file. `yad update` renames it; an edited CI file it keeps, and says how to finish.
//   renamed-ref:<file>   a file of the team's own names one of our old CI names, by file and line. yad
//                        never edits those files; the one exception is the include line in the root
//                        .gitlab-ci.yml, which `yad update` rewrites when it replaces the old fragment.
// Silent when nothing old is left, so a project that never had the old names sees no line at all.
export function renamedChecks(checks, root) {
  if (!exists(productConfigPath(root))) return;
  let installed = [];
  // An unreadable provenance record or IDE target is named by its own check; this one then says nothing.
  try { installed = [...legacyModuleActions(root), ...legacyProductActions(root)]; } catch { /* named elsewhere */ }
  for (const a of installed) {
    const { from, to } = a.rename;
    check(checks, `renamed:${from}`, 'project', 'warn',
      `${from} is an old name — renamed ${to}`,
      a.status === 'modified'
        ? `it was edited, so \`yad update\` keeps it: \`yad update --overwrite-local\` replaces it with ${to} (your copy is saved as ${path.basename(from)}${BACKUP_SUFFIX}); then copy your edits into ${to}`
        : 'run `yad update` — it installs the new name and removes the old one');
  }
  const byFile = new Map();
  // The same pairs every other command refuses on (`productDriftError`): then only `yad migrate` comes first.
  const profileFirst = oldProfileAdvice(productGateBlockers(root, { drift: productDriftPairs(root) }));
  for (const h of renamedNameHits(root)) {
    if (!byFile.has(h.file)) byFile.set(h.file, []);
    byFile.get(h.file).push(h);
  }
  for (const [file, hits] of byFile) {
    const listed = hits.map((h) => `line ${h.line} \`${h.old}\` → \`${h.new}\``).join(', ');
    const theirs = hits.filter((h) => !h.rewrittenBy);
    // The include line is rewritten by yad — by a plain `yad update`, or, when the old fragment was edited,
    // only by `--overwrite-local`. Until then the new fragment is not installed, so a hand edit of that line
    // would include a file that is not there and fail every pipeline (review 1): say to leave it.
    const late = hits.some((h) => h.rewrittenBy === 'overwrite-local');
    const by = late ? '`yad update --overwrite-local`' : '`yad update`';
    const all = theirs.length === hits.length;
    // One mention per line, though a line may hold two old names (review 3).
    const what = all ? (hits.length > 1 ? 'each' : 'it') : [...new Set(theirs.map((h) => h.line))].map((l) => `line ${l}`).join(', ');
    const hint = theirs.length === 0
      ? `${by} rewrites it when it replaces the old fragment${late ? ' — leave it until then: the new fragment is not installed before that' : ''}`
      : `yad does not edit this file — change ${what} to ${!all && theirs.length > 1 ? 'their new names' : 'its new name'}${all ? '' : ` (${by} rewrites the include line itself${late ? ' — leave that one until then' : ''})`}${
        // E124 reviews 2–3: a gate that would mishandle `product` must be fixed, or replaced, before the change.
        hits.some((h) => h.profile && !h.rewrittenBy) && profileFirst ? `; ${profileFirst}` : ''}`;
    check(checks, `renamed-ref:${file}`, 'project', 'warn',
      `${file} names what 4.0 renamed: ${listed}`, hint);
  }
}

// `profile:<gate>` (E123). A Product workflow passes `--profile product` to the pattern gates, and a gate the
// team edited before 4.0 — which `yad update` keeps — accepts only `code|hub`, so every Product PR fails it.
// A warning, like E123's other lines. Only when a workflow on disk passes that profile; an old workflow still
// passing `hub` breaks nothing.
export function productProfileChecks(checks, root) {
  if (!exists(productConfigPath(root))) return;
  const passing = workflowsPassingProduct(root);
  if (!passing.length) return;
  // What to do depends on the gate's state in the provenance record, as in `renamed-ref:` (E124 review 4).
  for (const b of productGateBlockers(root, { drift: productDriftPairs(root) })) {
    check(checks, `profile:${b.gate}`, 'project', 'warn',
      productProfileEffect(b.gap, b.gate, `${passing.join(' and ')} ${passing.length > 1 ? 'pass' : 'passes'}`),
      gateProfileFix(b));
  }
}

// `.sdlc/skills.json`: which skill runs which step, when the project does not want the engine's
// default (E6). Absent is the normal case and says nothing — most projects run the shipped skills.
//
// REPORTS, NEVER CORRECTS, and never judges a skill NAME. The engine cannot know which skills a team
// has installed — that is E50's job — and binding a skill this release has never heard of is the whole
// point of the file. So the only things checked here are the ones the engine CAN know: does the file
// parse, is a value usable, and is the step id one this engine runs at all.
//
// Three warnings, all of them "your line did nothing", which is the failure a config file makes easy
// to miss. A typo in a step id is silent otherwise: the binding sits in the file, `yad next` never
// looks it up, and the team concludes the feature does not work.
export function skillBindingChecks(checks, root) {
  const rel = PROJECT_FILES.skillsConfig;
  const file = path.join(root, rel);
  if (!exists(file)) return;

  let raw;
  try {
    raw = readJSONStrict(file, null);
  } catch (e) {
    check(checks, 'skills', 'project', 'fail', `${rel} does not parse [${e.code || 'YAD-STATE-001'}]`,
      e.hint || 'fix the JSON or restore it from git');
    return;
  }
  if (!isPlainObject(raw)) {
    check(checks, 'skills', 'project', 'fail', `${rel} has the wrong shape [YAD-STATE-002]`, 'expected a JSON object');
    return;
  }
  // `steps` missing entirely is fine — a file holding only `schemaVersion` is what `yad skill unbind`
  // leaves behind when the last binding goes, and it binds nothing, correctly.
  if (raw.steps !== undefined && !isPlainObject(raw.steps)) {
    check(checks, 'skills', 'project', 'fail', `${rel}: \`steps\` must be a JSON object [YAD-STATE-002]`,
      'expected `"steps": { "<step-id>": "<skill>" }`');
    return;
  }

  const bindings = normalizeBindings(raw);
  const bound = Object.entries(bindings.steps);
  // Dropped by `normalizeBindings` — a number, an empty string, an empty list. The line is in the file
  // and does nothing, which is the one thing a person editing it would never guess.
  const unusable = Object.keys(raw.steps || {})
    .filter((id) => !Object.hasOwn(bindings.steps, id));
  // A step id this engine does not run. The file still wins — a project may hold a step from a newer
  // release — so this changes nothing and only says the binding is asleep.
  const unknown = bound.map(([id]) => id).filter((id) => !stepDef(id));
  // A step id the engine knows but runs no skill for: a Shape review gate, driven by `yad gate`.
  const gates = bound.map(([id]) => id).filter((id) => stepDef(id) && !stepDef(id).skill);

  if (unusable.length) {
    check(checks, 'skills', 'project', 'warn',
      `${rel}: ${unusable.length} binding(s) name no skill and are ignored — ${unusable.join(', ')} [YAD-CFG-006]`,
      'each value must be a skill name or a non-empty list of them');
  }
  if (unknown.length) {
    check(checks, 'skills:unknown-step', 'project', 'warn',
      `${rel} binds ${unknown.length} step(s) this yadflow does not run: ${unknown.join(', ')}`,
      'check the spelling against `yad skill list`, or upgrade yadflow if the step is from a newer release');
  }
  if (gates.length) {
    check(checks, 'skills:review-step', 'project', 'warn',
      `${rel} binds ${gates.join(', ')}, which no skill runs — review gates are driven by \`yad gate\``,
      'bind the author step instead (for example `architecture`, not `architecture-review`)');
  }
  const routeBound = profileBindingChecks(checks, rel, raw.profiles);
  if (routeBound === null) return;
  // Its OWN id, not `skills` again. A file with one good binding and one broken line fires both, and
  // two checks sharing an id put a green tick under the complaint in prose — and, worse, let a `--json`
  // consumer keying by id overwrite the warning with the tick.
  if (bound.length || routeBound) {
    const chained = bound.filter(([, list]) => list.length > 1).length;
    check(checks, 'skills:bound', 'project', 'ok',
      `skills: ${bound.length} step(s) bound${chained ? `, ${chained} to more than one skill` : ''}`
        + (routeBound ? `; ${routeBound} more for one route only` : ''));
  }
}

// `profiles.<p>.steps` (E51): the same three "your line did nothing" warnings, each naming its route,
// plus the two only a route can have — a route this release does not carry, and a step the route never
// walks (`architecture` on `spike`: no epic on it ever reaches that step, which is why `yad skill bind`
// refuses the same line). Returns how many lines bind something, or null after a fail.
function profileBindingChecks(checks, rel, profiles) {
  if (profiles === undefined) return 0;
  if (!isPlainObject(profiles)) {
    check(checks, 'skills:profiles', 'project', 'fail', `${rel}: \`profiles\` must be a JSON object [YAD-STATE-002]`,
      'expected `"profiles": { "<profile>": { "steps": { "<step-id>": "<skill>" } } }`');
    return null;
  }
  const broken = Object.entries(profiles)
    .filter(([, v]) => !isPlainObject(v) || (v.steps !== undefined && !isPlainObject(v.steps)))
    .map(([id]) => id);
  if (broken.length) {
    check(checks, 'skills:profiles', 'project', 'fail',
      `${rel}: ${broken.map((id) => `\`profiles.${id}\``).join(', ')} must hold a \`steps\` object [YAD-STATE-002]`,
      'expected `"<profile>": { "steps": { "<step-id>": "<skill>" } }`');
    return null;
  }
  const bindings = normalizeBindings({ profiles });
  const unusable = [];
  const unknownStep = [];
  const gates = [];
  const offRoute = [];
  const unknownRoute = [];
  let bound = 0;
  for (const [id, entry] of Object.entries(profiles)) {
    const kept = (Object.hasOwn(bindings.profiles, id) ? bindings.profiles[id].steps : null) || {};
    const route = lifecycleProfile(id);
    if (!route && Object.keys(kept).length) unknownRoute.push(id);
    for (const step of Object.keys(entry.steps || {})) {
      if (!Object.hasOwn(kept, step)) { unusable.push(`${id}: ${step}`); continue; }
      bound += 1;
      const def = stepDef(step);
      if (!def) unknownStep.push(`${id}: ${step}`);
      else if (!def.skill) gates.push(`${id}: ${step}`);
      else if (route && (def.phase === 'build' ? route.level !== 'feature'
        : !stepsReadingBinding(step).some((s) => route.rows.some((r) => r.id === s)))) offRoute.push(`${id}: ${step}`);
    }
  }
  if (unusable.length) {
    check(checks, 'skills:profile-unusable', 'project', 'warn',
      `${rel}: ${unusable.length} route binding(s) name no skill and are ignored — ${unusable.join(', ')} [YAD-CFG-006]`,
      'each value must be a skill name or a non-empty list of them');
  }
  if (unknownRoute.length) {
    check(checks, 'skills:unknown-profile', 'project', 'warn',
      `${rel} binds skills for ${unknownRoute.length} route(s) this yadflow does not have: ${unknownRoute.join(', ')}`,
      `check the spelling against the routes (${LIFECYCLE_PROFILES.map((p) => p.id).join(', ')}), or upgrade yadflow if the route is from a newer release`);
  }
  if (unknownStep.length) {
    check(checks, 'skills:profile-unknown-step', 'project', 'warn',
      `${rel} binds ${unknownStep.length} route step(s) this yadflow does not run: ${unknownStep.join(', ')}`,
      'check the spelling against `yad skill list`, or upgrade yadflow if the step is from a newer release');
  }
  if (gates.length) {
    check(checks, 'skills:profile-review-step', 'project', 'warn',
      `${rel} binds ${gates.join(', ')}, which no skill runs — review gates are driven by \`yad gate\``,
      'bind the author step instead (for example `architecture`, not `architecture-review`)');
  }
  if (offRoute.length) {
    check(checks, 'skills:off-route', 'project', 'warn',
      `${rel} binds ${offRoute.join(', ')}, a step that route never walks — no epic on it reaches the step`,
      'bind it for a route that has the step, or project-wide under `steps`');
  }
  return bound;
}

// E158: the rules block an AI agent reads first, in AGENTS.md (and CLAUDE.md importing it, for Claude Code).
// Only the Product's own files: a connected repo's short block is `yad check`'s to report.
export function agentFileChecks(checks, root) {
  let files;
  try { files = agentFilesState(root); } catch (e) {
    check(checks, 'agent-files', 'project', 'warn', `the yadflow rules for AI agents could not be checked: ${e?.message || e}`, 'run `yad check` to see why');
    return;
  }
  const bad = files.filter((f) => f.state === 'refused' || f.state === 'unreadable');
  const behind = files.filter((f) => f.state === 'missing' || f.state === 'outdated');
  if (bad.length) {
    check(checks, 'agent-files', 'project', 'warn', `${bad.map((f) => `${f.file}: ${f.refused}`).join('; ')} — the yadflow rules for AI agents are not written there`,
      'fix the markers by hand (or delete both, to have the block added again), then run `yad check --fix`');
  } else if (behind.length) {
    check(checks, 'agent-files', 'project', 'warn', `${behind.map((f) => (f.state === 'outdated' ? `${f.file} has an older yadflow rules block` : f.exists ? `${f.file} has no yadflow rules block` : `${f.file} is missing`)).join('; ')} — an AI agent may not follow the rules`,
      'run `yad update --open-pr` (or `yad check --fix`) to write it; your own text in the file is kept');
  } else {
    check(checks, 'agent-files', 'project', 'ok', `${files.map((f) => f.file).join(' and ')}: the yadflow rules for AI agents are current`);
  }
}

// `.sdlc/toolbox.json`: which toolbox tools this Product uses or skips, and its own tools (E86). Absent is
// the normal case. THE FILE ONLY: whether a tool is installed is `yad toolbox check`'s answer, and a
// missing tool is never a doctor line (decided with E86 — no tool is required). A broken file fails, as
// skills.json does; a line that does nothing warns, because `yad toolbox list` quietly shows the default.
export function toolboxFileChecks(checks, root) {
  const rel = PROJECT_FILES.toolboxConfig;
  if (!exists(path.join(root, rel))) return;
  const { error } = readToolboxFile(root);
  if (error) {
    check(checks, 'toolbox', 'project', 'fail', `${rel} ${error}`, 'fix the JSON or restore it from git — `yad toolbox list` shows the defaults until then');
    return;
  }
  const { problems, unreachable, shipped, custom } = loadChoices(root);
  if (problems.length) {
    // An entry with no id (or an empty one) is out of `remove`'s reach; only hand-editing fixes it.
    check(checks, 'toolbox', 'project', 'warn', `${rel}: ${problems.length} line(s) do nothing — ${problems.map((p) => p.replace(`${rel}: `, '')).join('; ')} [YAD-CFG-007]`,
      `fix them by hand, or \`yad toolbox remove <id>\` — it clears whatever the file holds under that id — and add the tool again${unreachable ? ' (an entry with no id, or an empty one: fix it by hand)' : ''}`);
    return;
  }
  check(checks, 'toolbox', 'project', 'ok', `toolbox: ${shipped.size} shipped tool choice(s), ${custom.length} tool(s) of this project's own`);
}

// A step this release does not recognise. Every step the engine can run has a row in the step
// catalogue (E4), and that row is what gives it both a phase and a skill. So an id no phase claims is
// an id with no row at all: one `yad next` cannot guide, `yad gate` has no artifact rule for, and no
// renderer can place in the lifecycle. It is reported rather than ignored, and only warned about rather than failed: a project
// may legitimately hold a step from a newer yadflow than the one being run, and a hand-written
// `state.json` is allowed to be ahead of the tool reading it.
//
// THREE PLACES A STEP ID CAN APPEAR, and all three are read:
//   * `state.json` `steps[]` — the Shape chain;
//   * `state.json` `currentStep` — the field `yad thread --json` derives its `phase` from, and the one
//     nothing else validates. A typo there does not break `yad next`, which falls back to the first
//     step that is not done, so it would otherwise sit in a project unreported;
//   * `build-state/<story>.json` `repos.<name>.steps[]` — the Build half. Without these, five of the
//     twelve known step ids have no reader on this path at all.
// The four `currentStep` sentinels are markers rather than steps and are skipped by name.
export function phaseChecks(checks, root) {
  const unplaced = [];
  // One report per unknown id per epic. `currentStep` usually names a step that is also in `steps[]`,
  // so a single typo would otherwise be listed twice and push a genuinely different one out of the
  // three the message has room for.
  let seen = new Set();
  const consider = (where, id) => {
    if (typeof id !== 'string' || !id || SENTINELS.includes(id) || seen.has(id)) return;
    if (stepPhase(id)) return;
    seen.add(id);
    unplaced.push(`${where}: \`${id}\``);
  };
  const considerSteps = (where, steps) => {
    if (!Array.isArray(steps)) return;
    for (const s of steps) if (isPlainObject(s)) consider(where, s.id);
  };
  for (const e of epicIds(root)) {
    seen = new Set();
    const state = readJSON(path.join(epicRoot(root, e), '.sdlc', 'state.json'), null);
    if (isPlainObject(state)) {
      considerSteps(e, state.steps);
      consider(`${e} (currentStep)`, state.currentStep);
    }
    const bsDir = path.join(epicRoot(root, e), '.sdlc', 'build-state');
    if (!exists(bsDir)) continue;
    let names;
    try { names = fs.readdirSync(bsDir).filter((n) => n.endsWith('.json')).sort(); } catch { continue; }
    for (const n of names) {
      const bs = readJSON(path.join(bsDir, n), null);
      if (!isPlainObject(bs) || !isPlainObject(bs.repos)) continue;
      for (const [repo, r] of Object.entries(bs.repos)) considerSteps(`${e}/${n} (${repo})`, r?.steps);
    }
  }
  if (unplaced.length) {
    check(
      checks, 'phase:unknown', 'shape', 'warn',
      `${unplaced.length} step(s) belong to no phase: ${unplaced.slice(0, 3).join('; ')}${unplaced.length > 3 ? ` (+${unplaced.length - 3} more)` : ''}`,
      'this yadflow does not recognise that step id, so it cannot say which phase it is in, which skill runs it, or what `yad next` should tell you to do. Check the spelling, or upgrade if the step comes from a newer release',
    );
  }
}

// ---- Build lanes set aside (E39) ----------------------------------------------------------------
// A Build lane — one story in one repo, in `build-state/<story>.json` — may be SKIPPED WHOLE with
// `yad skip <epic> <story> --repo <name>`, and nothing smaller: no single Build step may be set aside (the
// user's E39 decision). The file is written by skills and by hand as well, so it is read for four faults:
//   lane:<epic>:<story>:<repo>:contradiction   fail — skipped, yet work started in it or a ship is
//                                              recorded. Two records say opposite things.
//   …:no-record                                warn — skipped with no reason: a hole, not an audit trail.
//   …:undeclared                               warn — skipped for a repo the story does not declare, so
//                                              it owes no lane there and the skip means nothing.
//   …:step-set-aside                           warn — one Build step `skipped` or `deferred` inside a lane.
//                                              `buildNextForRepo` walks past a passed step, so this would
//                                              read as done work nobody did.
// A whole story may be RETIRED (#621, `yad story retire`), which skips each lane it declares. Two more:
//   story:<epic>:<story>:retired-contradiction  fail — retired, yet a ship is recorded or work started in
//                                              one of its lanes. Said once for the story, in place of the
//                                              lane's own contradiction row, whose fix (`yad unskip`) a
//                                              retired story refuses.
//   story:<epic>:<story>:retired-no-record      warn — retired with no reason.
//   stories:<epic>:all-retired                  warn — every story of the epic is retired, so nothing is
//                                              left to ship and the epic can never seal.
export function laneChecks(checks, root) {
  for (const e of epicIds(root)) {
    const epicDir = epicRoot(root, e);
    const bsDir = path.join(epicDir, '.sdlc', 'build-state');
    if (!exists(bsDir)) continue;
    let names;
    try { names = fs.readdirSync(bsDir).filter((n) => n.endsWith('.json')).sort(); } catch { continue; }
    const stories = new Map(epicStories(epicDir).map((st) => [st.id, st]));
    if (stories.size && [...stories.keys()].every((id) => storyRetired(epicDir, id))) {
      check(checks, `stories:${e}:all-retired`, 'epics', 'warn', `${e}: every story is retired, so nothing is left to ship and the epic can never seal`,
        'an epic where no story will be built is a question for its stories review: add the stories it still needs, or stop the epic there');
    }
    let ships = [];
    try { ships = readShips(epicDir); } catch { /* an unreadable build-log is reported by the epic checks */ }
    for (const n of names) {
      const bs = readJSON(path.join(bsDir, n), null);
      if (!isPlainObject(bs) || !isPlainObject(bs.repos)) continue;
      const storyId = typeof bs.story === 'string' && bs.story ? bs.story : n.replace(/\.json$/, '');
      const retired = retiredRecord(bs);
      if (retired) {
        const sid = (kind) => `story:${e}:${storyId}:${kind}`;
        const shippedIn = [...new Set(ships.filter((sh) => sh.story === storyId).map((sh) => sh.repo))].sort();
        const startedIn = Object.keys(bs.repos).sort().filter((r) => laneStarted(bs.repos[r]));
        if (shippedIn.length || startedIn.length) {
          check(checks, sid('retired-contradiction'), 'epics', 'fail',
            `${e}: ${storyId} is retired, but ${shippedIn.length ? `a ship is recorded for it in ${shippedIn.join(', ')}` : `work has started in ${startedIn.join(', ')}`}`,
            `decide which is true: if ${storyId} is being built, take the \`retired\` record and its skipped lanes out of build-state/${n}; if it really will not be built, remove the work and the ship records for it`);
        }
        if (!isStepRecord(retired)) {
          check(checks, sid('retired-no-record'), 'epics', 'warn', `${e}: ${storyId} is retired with no recorded reason`,
            `a retirement is an audit trail only with its reason — add \`"reason"\` to the \`retired\` record in build-state/${n}`);
        }
      }
      for (const [repo, lane] of Object.entries(bs.repos)) {
        if (!isPlainObject(lane)) continue;
        const where = `${e}: ${storyId} / ${repo}`;
        const id = (kind) => `lane:${e}:${storyId}:${repo}:${kind}`;
        const steps = Array.isArray(lane.steps) ? lane.steps.filter(isPlainObject) : [];
        if (lane.status === 'skipped') {
          const shipped = ships.some((sh) => sh.story === storyId && sh.repo === repo);
          const started = laneStarted(lane);   // an unknown status word counts as started (E39 review)
          if ((shipped || started) && !retired) {
            check(checks, id('contradiction'), 'epics', 'fail',
              `${where} is skipped, but ${shipped ? 'a ship is recorded for it' : 'work has started in it'}`,
              `decide which is true: if the lane is owed, put it back with \`yad unskip ${e} ${storyId} --repo ${repo}\`; if it really needs no change, remove the work from build-state/${n}`);
          }
          if (!isStepRecord(lane.record)) {
            check(checks, id('no-record'), 'epics', 'warn', `${where} is skipped with no recorded reason`,
              `a skip is an audit trail only with its record — put it back with \`yad unskip ${e} ${storyId} --repo ${repo}\`, then skip it again with --reason`);
          }
          const story = stories.get(storyId);
          if (story && !story.repos.includes(repo)) {
            check(checks, id('undeclared'), 'epics', 'warn', `${where} is skipped, but ${storyId} does not declare ${repo}`,
              `the story owes no lane there, so the skip means nothing — remove the \`${repo}\` entry from build-state/${n}`);
          }
          continue;
        }
        const aside = steps.filter((st) => ['skipped', 'deferred'].includes(stepStatus(st)));
        if (aside.length) {
          check(checks, id('step-set-aside'), 'epics', 'warn',
            `${where}: ${aside.map((st) => `${st.id} is ${stepStatus(st)}`).join(', ')} — no single Build step may be set aside`,
            `a Build lane is skipped whole or not at all: \`yad skip ${e} ${storyId} --repo ${repo} --reason "<why>"\` when the story needs no change in ${repo}; otherwise set the step back to todo`);
        }
      }
    }
  }
}

export function shapeChecks(checks, root, { plan: injected = null } = {}) {
  if (!injected && !exists(productConfigPath(root)) && !exists(path.join(root, PROJECT_FILES.version))) return;
  let plan = injected;
  if (!plan) {
    try {
      plan = planMigration(root);
    } catch (e) {
      // Say so rather than returning quietly. The failure modes here do not overlap with the other
      // sections — an unreadable shard DIRECTORY, say, throws while `loadLedger` never looks at it —
      // so a silent return would drop this whole section and let doctor print "all clear" over it.
      check(checks, 'shape', 'shape', 'warn',
        `could not read this project's file shapes: ${e.message}`,
        'fix the path in the message, then re-run — until then neither doctor nor `yad migrate` can tell you what shape this project is on');
      return;
    }
  }
  const { rows, engine } = plan;
  // A list ledger has no key to read and never will (rule 1's second half) — reporting it as a file
  // that "does not record its shape" would be a permanent nag about something that is already correct.
  const relevant = rows.filter((r) => r.action !== 'list');

  shapeCheckFor(checks, 'shape', 'this project', relevant.filter((r) => scopeOf(r.file) === null), engine);
  const epics = [...new Set(relevant.map((r) => scopeOf(r.file)).filter(Boolean))].sort();
  for (const e of epics) {
    shapeCheckFor(checks, `shape:${e}`, e, relevant.filter((r) => scopeOf(r.file) === e), engine);
  }
}

// The risk map of each connected code repo (E65): one line per directory giving it a level, no names.
// Advisory like the PR check — a stale map warns and never fails doctor. Doctor prints no approver count:
// the count (E66) is a fact about one change, read by the PR check, `checks/risk-route.sh` and `yad open-pr`,
// and doctor has no change in front of it. A repo that is not on disk, or not a git repo, is the repos
// check's to report, not this one's.
export function riskMapChecks(checks, root) {
  const registry = readJSON(path.join(root, PROJECT_FILES.reposRegistry), { repos: [] });
  const repos = Array.isArray(registry?.repos) ? registry.repos : [];
  for (const repo of repos) {
    if (!repo || typeof repo.name !== 'string' || typeof repo.path !== 'string' || !repo.path) continue;
    const repoRoot = path.resolve(root, repo.path);
    if (!isCheckout(root, repo) || !gitHead(repoRoot)) continue;
    const r = checkRepo(repoRoot);
    if (!r.git) continue;
    const id = `risk-map:${repo.name}`;
    // Printed (E81 review 11): the name in prose through `shown`, and in a command to copy only as a plain word.
    const nm = forTerminal(repo.name);
    const arg = asArg(repo.name);
    if (!r.map) {
      check(checks, id, 'risk-map', 'ok', `${nm}: no ${RISK_MAP_FILE} yet — no directory has a risk level (\`yad risk-map draft ${arg}\` starts one)`);
      continue;
    }
    if (!r.findings.length) { check(checks, id, 'risk-map', 'ok', `${nm}: every directory has a confirmed level`); continue; }
    const groups = [];
    for (const f of r.findings) {
      let g = groups.find((x) => x.code === f.code);
      if (!g) { g = { code: f.code, targets: [] }; groups.push(g); }
      if (f.target) g.targets.push(forTerminal(f.target));   // a folder name from the repo's own tree (E81 review 13)
    }
    const said = groups.map((g) => {
      const shown = g.targets.slice(0, 3).join(', ') + (g.targets.length > 3 ? ` +${g.targets.length - 3} more` : '');
      return `${g.code}${shown ? ` (${shown})` : ''}`;
    }).join('; ');
    check(checks, id, 'risk-map', 'warn', `${nm}: ${RISK_MAP_FILE} is out of date — ${said}`,
      `\`yad risk-map check ${arg}\` lists each one; fix the map in ${nm} through a PR (advisory — it blocks nothing)`,
      { findings: r.findings });
  }
}

// E69 — a stale CODEOWNERS, per connected repo on disk. FACTS only (a line that matches no file, a file
// the platform never reads or will not load, a line yad cannot read): the "owner seems inactive" hint is
// a guess, and it prints only in `yad codeowners check`, never here. Advisory — a warning, never a
// failure: CODEOWNERS is a hint (Part 3). No file at all is a note; a repo with no review rules at all is
// E70's to warn about. A repo not on disk, or not a git repo, is the repos check's to report.
// #426: gate files (checks/, every CI file) with no owner whose review the platform can require are a warning
// too, with or without a CODEOWNERS file — on each code repo and on the Product, which runs its own gates (once:
// a Product registered as one of its own repos is not said twice). The hint gives the lines.
export function codeownersChecks(checks, root) {
  const registry = readJSON(path.join(root, PROJECT_FILES.reposRegistry), { repos: [] });
  const repos = Array.isArray(registry?.repos) ? registry.repos : [];
  const real = (d) => { try { return fs.realpathSync.native(d); } catch { return d; } };
  const seen = new Set();
  const can = { github: 'GitHub', gitlab: 'GitLab' };
  for (const repo of repos) {
    if (!repo || typeof repo.name !== 'string' || typeof repo.path !== 'string' || !repo.path) continue;
    const repoRoot = path.resolve(root, repo.path);
    if (!isCheckout(root, repo) || !gitHead(repoRoot)) continue;
    seen.add(real(repoRoot));
    const r = checkCodeowners(repoRoot, { platform: repo.platform || null });
    if (!r.git) continue;
    const id = `codeowners:${repo.name}`;
    const nm = forTerminal(repo.name);   // printed as in riskMapChecks (E81 review 11)
    const more = `\`yad codeowners check ${asArg(repo.name)}\``;
    if (r.unknown) { check(checks, id, 'codeowners', 'warn', `${nm}: CODEOWNERS could not be checked — ${forTerminal(r.unknown)}`, more); continue; }
    if (r.none && !r.unguarded) { check(checks, id, 'codeowners', 'ok', `${nm}: no CODEOWNERS — nothing to check`); continue; }
    if (r.none) {
      check(checks, id, 'codeowners', 'warn', `${nm}: no CODEOWNERS, so ${unguardedWords(r.unguarded)} have no code owner`, unguardedHint(r.platform, r.unguarded), { findings: codeownersFindings(r) });
      continue;
    }
    const findings = codeownersFindings(r);
    if (!findings.length) { check(checks, id, 'codeowners', 'ok', `${nm}: every ${r.path} line yad can read matches a file`); continue; }
    const lines = (code) => findings.filter((f) => f.code === code).map((f) => f.line);
    const listed = (ns) => ns.slice(0, 3).join(', ') + (ns.length > 3 ? ` +${ns.length - 3} more` : '');
    const said = [];
    if (r.tooBig) said.push(`${r.path} is 3 MB or more, so GitHub does not load it`);
    for (const p of r.ignored) said.push(`${p} is never read (${r.path} is read first)`);
    const dead = lines('matches-nothing');
    if (dead.length) said.push(`in ${r.path}, ${dead.length === 1 ? '1 line matches' : `${dead.length} lines match`} no file (line${dead.length === 1 ? '' : 's'} ${listed(dead)})`);
    const unread = lines('not-read');
    if (unread.length) said.push(`in ${r.path}, ${unread.length === 1 ? '1 line' : `${unread.length} lines`} yad could not read (line${unread.length === 1 ? '' : 's'} ${listed(unread)})`);
    const stale = said.length ? [`${nm}: CODEOWNERS may be out of date — ${said.join('; ')}`] : [];
    const gates = r.unguarded ? [`${stale.length ? '' : `${nm}: `}no line in ${r.path} that yad can read gives ${unguardedWords(r.unguarded)} an owner whose review ${can[r.platform] || 'the platform'} can require`] : [];
    check(checks, id, 'codeowners', 'warn', [...stale, ...gates].join('; '),
      [...(stale.length ? [`${more} lists each one; fix it in ${nm} through a PR (advisory — CODEOWNERS is a hint, and yad never enforces it)`] : []),
        ...(r.unguarded ? [unguardedHint(r.platform, r.unguarded)] : [])].join('; '),
      { findings });
  }
  // The Product's own gates (#426). Only the gate-file finding: the stale-line facts above are for code repos.
  const productConfig = readJSON(productConfigPath(root), null);
  if (!isPlainObject(productConfig) || !gitHead(root) || seen.has(real(root))) return;
  const platform = ['github', 'gitlab'].includes(productConfig.platform) ? productConfig.platform : null;
  const p = checkCodeowners(root, { platform });
  if (!p.git || p.unknown || p.tooBig || !p.platform) return;
  if (!p.unguarded) {
    // No CODEOWNERS and nothing unguarded means no gate files at all: nothing to say.
    if (!p.none && fs.existsSync(path.join(root, 'checks'))) check(checks, 'codeowners:(the Product)', 'codeowners', 'ok', `the Product: checks/ and the CI files have a code owner in ${p.path}`);
    return;
  }
  check(checks, 'codeowners:(the Product)', 'codeowners', 'warn',
    `the Product: ${p.none ? 'no CODEOWNERS, so ' : `no line in ${p.path} that yad can read gives `}${unguardedWords(p.unguarded)}${p.none ? ' have no code owner' : ` an owner whose review ${can[p.platform] || 'the platform'} can require`}`,
    unguardedHint(p.platform, p.unguarded), { findings: codeownersFindings(p).filter((f) => f.code === 'unguarded') });
}

// #737 S05 — the catch-up record (`.sdlc/catch-up`) on the default branch of each connected repo and of the
// Product. The gates read it from their base and say what is wrong on every pull request; this says it once,
// where a person looks: a record the branch already holds (spent: it covers nothing, remove it), and one the
// gates would ignore. A valid record still waiting for its merge is an `ok` line. No record, no line.
export const CATCH_UP_FILE = '.sdlc/catch-up';
// What the record on `ref` says, read as the gates read it (S01's load_catch_up): `#` comments and blank lines
// dropped, ONE full lowercase hex SHA that git reads back as exactly itself.
export function catchUpState(repoRoot, ref) {
  const git = (...args) => run('git', args, { cwd: repoRoot });
  if (!git('cat-file', '-e', `${ref}:${CATCH_UP_FILE}`).ok) return { state: 'none' };
  // A record is one line; a big file is no record (and would not fit what run() reads).
  const size = git('cat-file', '-s', `${ref}:${CATCH_UP_FILE}`);
  if (!size.ok) return { state: 'unreadable' };
  if (Number(size.stdout) > 64 * 1024) return { state: 'too-big' };
  // The raw bytes, one character each (latin1): run() trims its output, which would drop a leading
  // byte-order mark the gates keep.
  const raw = spawnSync('git', ['cat-file', 'blob', `${ref}:${CATCH_UP_FILE}`], { cwd: repoRoot });
  if (raw.status !== 0 || !raw.stdout) return { state: 'unreadable' };
  const shownRaw = { stdout: raw.stdout.toString('latin1') };
  // ASCII whitespace only, as the gates' `sed [[:space:]]` in the C locale: a byte-order mark or a no-break
  // space is part of the entry there, so it is here too (JS trim() would drop them, and call valid a record
  // every gate ignores).
  const entries = shownRaw.stdout.split('\n').map((l) => l.replace(/#.*/, '').replace(/^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g, '')).filter(Boolean);
  if (!entries.length) return { state: 'empty' };
  if (entries.length > 1) return { state: 'several', count: entries.length };
  const [e] = entries;
  if (/[^0-9a-f]/.test(e)) return { state: 'not-hex', entry: e };
  if (e.length !== 40 && e.length !== 64) return { state: 'short', entry: e };
  const commit = git('rev-parse', '--verify', '--quiet', `${e}^{commit}`);
  if (!commit.ok || commit.stdout !== e) {
    const type = git('cat-file', '-t', e);
    if (type.ok && type.stdout === 'tag') return { state: 'tag', entry: e, commit: commit.ok ? commit.stdout : null };
    return { state: type.ok ? 'not-commit' : 'missing', entry: e };
  }
  const held = git('merge-base', '--is-ancestor', e, ref);
  if (held.ok) return { state: 'spent', tip: e };
  if (held.code !== 1) return { state: 'unreadable' };
  const n = git('rev-list', '--count', `${ref}..${e}`);
  return { state: 'pending', tip: e, count: n.ok ? Number(n.stdout) : null };
}
// The default branch of a repo, as yad reads it elsewhere: the registry's, else origin/HEAD, else main. Read
// from `origin/<branch>` when this clone has it (what CI's base is), else the local branch.
function catchUpRef(repoRoot, branch) {
  const ok = (r) => run('git', ['rev-parse', '--verify', '--quiet', `${r}^{commit}`], { cwd: repoRoot }).ok;
  let b = typeof branch === 'string' && /^\w[\w./-]*$/.test(branch) && !branch.includes('..') ? branch : null;
  if (!b) {
    const h = run('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd: repoRoot });
    b = h.ok && h.stdout ? h.stdout.replace(/^origin\//, '') : 'main';
  }
  if (ok(`refs/remotes/origin/${b}`)) return { ref: `refs/remotes/origin/${b}`, shown: `origin/${b}`, branch: b };
  if (ok(`refs/heads/${b}`)) return { ref: `refs/heads/${b}`, shown: b, branch: b };
  return null;
}
export function catchUpChecks(checks, root) {
  const real = (d) => { try { return fs.realpathSync.native(d); } catch { return d; } };
  const seen = new Set();
  const one = (id, nm, repoRoot, branch) => {
    const at = catchUpRef(repoRoot, branch);
    if (!at) return;
    const s = catchUpState(repoRoot, at.ref);
    const rec = `${CATCH_UP_FILE} on ${at.shown}`;
    const remove = `remove ${CATCH_UP_FILE} from ${at.branch} through a reviewed pull request`;
    const said = {
      spent: () => ['warn', `${nm}: the catch-up record is spent — ${at.shown} already holds ${s.tip.slice(0, 12)}, so ${rec} covers nothing now`, `the old branch has landed: ${remove}`],
      pending: () => ['ok', `${nm}: ${rec} names ${s.tip.slice(0, 12)}${s.count == null ? '' : ` — ${s.count} commit${s.count === 1 ? '' : 's'} behind it that ${at.shown} does not hold yet`}; the gates pass them until the merge lands`, `once the old branch has landed, ${remove}`],
      empty: () => ['warn', `${nm}: ${rec} names no commit — it covers nothing`, `${remove}, or name the old branch's tip in it`],
      several: () => ['warn', `${nm}: ${rec} names ${s.count} commits — it covers nothing (a record names one branch tip)`, 'keep one full SHA: the tip of the one branch you land now; land another branch with a new record afterwards'],
      'not-hex': () => ['warn', `${nm}: ${rec} entry '${forTerminal(s.entry.slice(0, 40))}${s.entry.length > 40 ? '…' : ''}' is not a lowercase hex SHA — it covers nothing`, 'write the commit\'s full SHA, not a branch, tag or HEAD: `git rev-parse origin/<old-branch>`'],
      short: () => ['warn', `${nm}: ${rec} entry '${s.entry}' is not a full SHA (40 characters, or 64 in a SHA-256 repo) — it covers nothing`, `write the whole SHA: \`git rev-parse ${s.entry}\``],
      tag: () => ['warn', `${nm}: ${rec} entry '${s.entry.slice(0, 12)}…' is an annotated tag's SHA, not a commit's — it covers nothing`, `write the commit the tag points at${s.commit ? ` (${s.commit})` : ''}: \`git rev-parse ${s.entry}^{commit}\``],
      'not-commit': () => ['warn', `${nm}: ${rec} entry '${s.entry.slice(0, 12)}…' is not a commit — it covers nothing`, 'write the old branch tip\'s full commit SHA: `git rev-parse origin/<old-branch>`'],
      missing: () => ['warn', `${nm}: ${rec} entry '${s.entry.slice(0, 12)}…' is not a commit in this clone — the gates cover nothing with it unless CI fetches it`, 'fetch the old branch (`git fetch origin <old-branch>`) and check the SHA; CI must check the code out with full history'],
      'too-big': () => ['warn', `${nm}: ${rec} is over 64 KB — it is not a record of one SHA, and the gates cover nothing with it`, `${remove}, or put the one SHA back in it`],
      unreadable: () => ['warn', `${nm}: git could not read ${rec}`, 'run `git status` in that repo, then `yad doctor` again'],
    }[s.state];
    if (!said) return;
    const [status, message, hint] = said();
    check(checks, id, 'catch-up', status, message, hint);
  };
  const registry = readJSON(path.join(root, PROJECT_FILES.reposRegistry), { repos: [] });
  for (const repo of Array.isArray(registry?.repos) ? registry.repos : []) {
    if (!repo || typeof repo.name !== 'string' || typeof repo.path !== 'string' || !repo.path) continue;
    const repoRoot = path.resolve(root, repo.path);
    if (!isCheckout(root, repo) || !gitHead(repoRoot) || seen.has(real(repoRoot))) continue;
    seen.add(real(repoRoot));
    one(`catch-up:${repo.name}`, forTerminal(repo.name), repoRoot, repo.default_branch);
  }
  // The Product runs commit-message and verified-commits too (S02), so its own record counts (once).
  const productConfig = readJSON(productConfigPath(root), null);
  if (!gitHead(root) || seen.has(real(root))) return;
  one('catch-up:(the Product)', 'the Product', root, isPlainObject(productConfig) ? productConfig.default_branch : null);
}

// E70 — what the platform holds on the Product's branch and on each connected repo's: branch
// protection, and whether a rule requires an approval before a merge (cli/protection.mjs). Never quiet
// (rule 6): every repo gets a line, and a read that failed says "not known" and why — never "fine", never
// "unprotected". Advisory, like E69: a warning at most, never a failure — the platform holds a merge, not
// yad. Solo mode prints the facts as `ok` (the user's decision, 2026-09-22), except a required approval,
// which blocks the solo developer's own merge. The branch is the one yad's files name (`default_branch`),
// the branch gates merge into; with none, the platform's own default is read and the line says so.
export function protectionChecks(checks, root, { runner, env } = {}) {
  const productPath = productConfigPath(root);
  const productConfig = readJSON(productPath, null);
  const solo = isSolo(productConfig);
  // One login check per host for this run, and never longer: a login can change between runs.
  const opts = { ...(runner ? { runner } : {}), ...(env ? { env } : {}), authCache: new Map() };
  const origin = (cwd) => run('git', ['remote', 'get-url', 'origin'], { cwd }).stdout || null;
  const emit = (id, name, target) => {
    const r = readProtection(target, opts);
    const line = protectionLine(r, { name, solo });
    check(checks, id, 'protection', line.status, line.message, line.hint || '', { protection: protectionJSON(r), alwaysHint: true });
  };
  if (isPlainObject(productConfig)) {
    // `protection` alone, never `protection:product`: a connected repo may be named `product`.
    emit('protection', 'Product', {
      platform: productConfig.platform || null,
      gitUrl: configuredGitUrl(productConfig.git_url, () => origin(root)) || null,
      branch: typeof productConfig.default_branch === 'string' && productConfig.default_branch ? productConfig.default_branch : null,
    });
  }
  const registry = readJSON(path.join(root, PROJECT_FILES.reposRegistry), { repos: [] });
  const repos = Array.isArray(registry?.repos) ? registry.repos : [];
  for (const [i, repo] of repos.entries()) {
    if (!repo || typeof repo.name !== 'string' || !repo.name) continue;
    const repoRoot = typeof repo.path === 'string' && repo.path ? path.resolve(root, repo.path) : null;
    const onDisk = repoRoot && isCheckout(root, repo) && gitHead(repoRoot);
    // A name with an `@` is hidden in the id too; its place in repos.json keeps the id one word. Nothing
    // validates a repo's name, so a repo literally named `#1` could take the same id — it only labels a line.
    emit(hideAddresses(repo.name) === repo.name ? `protection:${repo.name}` : `protection:#${i + 1}`, forTerminal(repo.name), {
      platform: repo.platform || null,
      gitUrl: configuredGitUrl(repo.git_url, () => (onDisk ? origin(repoRoot) : null)) || null,
      branch: typeof repo.default_branch === 'string' && repo.default_branch ? repo.default_branch : null,
    });
  }
}

// #345 — does each connected code repo's CI get YAD_PRODUCT_TOKEN, the token checks/product-checkout.sh
// clones the Product with? Only when the Product names its git_url (otherwise the record names no Product
// to clone, and the checkout says so itself), and never for a repo that IS the Product's git repo (a
// monorepo reads its Product from the base, with no token). Names only — see cli/product-token.mjs.
export function productTokenChecks(checks, root, { runner, env, today } = {}) {
  const productConfig = readJSON(productConfigPath(root), null);
  if (!isPlainObject(productConfig) || typeof productConfig.git_url !== 'string' || !productConfig.git_url.trim()) return;
  // The Product's address: its git_url when that names a repo, else the clone's origin (#513) — a git_url
  // that names only a host would leave every comparison below, and the expiry read, with no repo.
  const productUrl = configuredGitUrl(productConfig.git_url, () => run('git', ['remote', 'get-url', 'origin'], { cwd: root }).stdout) || productConfig.git_url;
  const opts = { ...(runner ? { runner } : {}), ...(env ? { env } : {}), authCache: new Map() };
  const where = (url) => {
    const host = plainHost(hostFromGitUrl(url || ''));
    const repo = repoPathFromGitUrl(url || '');
    return host && repo ? { host, repo: repo.toLowerCase() } : null;
  };
  const product = where(productUrl);
  const registry = readJSON(path.join(root, PROJECT_FILES.reposRegistry), { repos: [] });
  const repos = (Array.isArray(registry?.repos) ? registry.repos : []).map((repo, i) => ({ repo, i }))
    .filter(({ repo }) => isPlainObject(repo) && typeof repo.name === 'string' && repo.name);
  const urlOf = (repo) => {
    const repoRoot = typeof repo.path === 'string' && repo.path ? path.resolve(root, repo.path) : null;
    return configuredGitUrl(repo.git_url, () => (repoRoot && isCheckout(root, repo) && gitHead(repoRoot) ? run('git', ['remote', 'get-url', 'origin'], { cwd: repoRoot }).stdout : null)) || null;
  };
  const listed = repos.map(({ repo, i }) => ({ repo, i, url: urlOf(repo), at: where(urlOf(repo)) }));
  let checked = 0;
  const topOf = (dir) => {
    const r = run('git', ['rev-parse', '--show-toplevel'], { cwd: dir });
    if (!r.ok || !r.stdout) return null;
    try { return fs.realpathSync(r.stdout.trim()); } catch { return r.stdout.trim(); }
  };
  const rootTop = topOf(root);
  for (const { repo, i, url, at } of listed) {
    // The Product's own repo (a monorepo) needs no token: on disk, the record writer's own test — the same
    // git top as the Product (review 1); else the same host and path.
    const repoRoot = typeof repo.path === 'string' && repo.path ? path.resolve(root, repo.path) : null;
    // git runs only in a checkout the judgement accepts (E125); any other entry is compared by its address.
    const onDisk = repoRoot && isCheckout(root, repo) ? topOf(repoRoot) : null;
    if (onDisk && rootTop && onDisk === rootTop) continue;
    if (!onDisk && at && product && at.host === product.host && at.repo === product.repo) continue;
    // A repo on disk with no product-link record has no checkout that reads the token (review 1): CI only
    // speaks where the record is, and so does this. CI reads it from the default branch, so a record
    // committed there counts though this clone sits on a branch without it (review 2) — as E120's check.
    if (onDisk && !exists(path.join(repoRoot, PRODUCT_LINK))) {
      const branch = typeof repo.default_branch === 'string' && repo.default_branch ? repo.default_branch : 'main';
      const ref = run('git', ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`], { cwd: repoRoot }).ok ? `origin/${branch}` : 'HEAD';
      if (!run('git', ['cat-file', '-e', `${ref}:${PRODUCT_LINK}`], { cwd: repoRoot }).ok) continue;
    }
    const platform = repo.platform || detectPlatform(url || '') || null;
    if (platform !== 'github' && platform !== 'gitlab') continue;
    checked++;
    const others = (group) => listed
      .filter((o) => o.repo !== repo && o.at && at && o.at.host === at.host && o.at.repo.startsWith(`${group.toLowerCase()}/`))
      .map((o) => shown(o.repo.name));
    const line = tokenLine(readTokenPlacement({ platform, gitUrl: url }, opts), { name: forTerminal(repo.name), others });
    const id = hideAddresses(repo.name) === repo.name ? `product-token:${repo.name}` : `product-token:#${i + 1}`;
    check(checks, id, 'product-token', line.status, line.message, line.hint || '');
  }
  const productPlatform = productConfig.platform || detectPlatform(productUrl) || null;
  // Whatever platform the code repos are on (review 2): a GitHub repo can hold a GitLab Product's token.
  if (checked && productPlatform === 'gitlab') {
    const r = readExpiringProductTokens({ gitUrl: productUrl }, { ...opts, ...(today ? { today } : {}) });
    if (!r.known) {
      check(checks, 'product-token-expiry', 'product-token', 'warn', `whether one of the Product's access tokens that can clone it expires soon is not known — ${r.why}`);
    } else {
      for (const [k, t] of r.soon.entries()) {
        const when = t.days < 0 ? `expired on ${t.expires}` : `expires on ${t.expires} (in ${t.days} day(s))`;
        // One id per token (review 1): GitLab's own token id, since two tokens may share a name (a rotation
        // often keeps it, review 2); its place in the list when GitLab gave none.
        check(checks, Number.isInteger(t.id) ? `product-token-expiry:${t.id}` : `product-token-expiry:#${k + 1}`, 'product-token', 'warn',
          `the Product's access token ${shown(t.name)} (${t.scopes.map(shown).join(', ')}) ${when} — if it is the ${TOKEN_NAME} of a code repo, the Product-reading gates there will fail their checkout`,
          t.days < 0
            ? 'make a new token that can read the Product and set it as YAD_PRODUCT_TOKEN on each code repo that used the expired one (yad cannot see which token a variable holds); this line stops 30 days after the expiry date'
            : 'make a new token that can read the Product and set it as YAD_PRODUCT_TOKEN on each code repo that used the old one (yad cannot see which token a variable holds); revoking the old one in the Product\'s Settings → Access tokens once it is replaced clears this line');
      }
    }
  }
}

// Phase 6 — feature-thread integrity. A change-epic must thread to a real parent and its denormalized
// `thread` cache must equal the computed root; an open hotfix reconcile-debt is a warn (the next change
// on that thread is blocked at the gate until it is paid). Pure reporting, like the other sections.
export function threadChecks(checks, root) {
  const epicsDir = path.join(root, 'epics');
  if (!exists(epicsDir)) return;
  for (const e of fs.readdirSync(epicsDir).sort()) {
    if (!fs.statSync(path.join(epicsDir, e)).isDirectory() || !isValidEpicId(e)) continue;
    if (!exists(path.join(epicsDir, e, 'epic.md'))) continue;
    const lin = epicLineage(root, e);
    // A genesis type with no parent has no lineage to check. `chore` joins `feature` here from
    // shape 5 on: upkeep often has no feature to hang off (see isGenesisType).
    if (isGenesisType(lin.type) && !lin.parent) continue;
    const { broken } = resolveThread(root, e);
    if (broken) {
      check(checks, `thread:${e}`, 'threads', 'fail', `${e}: ${broken}`,
        'a change-epic must thread to a real parent; fix `parent:`/`thread:` in epic.md frontmatter');
    } else {
      check(checks, `thread:${e}`, 'threads', 'ok', `${e}: ${lin.type} threaded to ${lin.thread || lin.parent}`);
    }
    for (const d of loadDebt(root, e)) {
      if (d.status === 'open') {
        check(checks, `thread:${e}:debt`, 'threads', 'warn',
          `${e}: open reconcile debt (${d.reason || 'hotfix shipped first'})`,
          'pay it — update the artifacts + add a regression test; the next change on this thread is blocked until then');
      }
    }
  }
}

// E19 — is the Product index (`.sdlc/index.json`) what its work items say today? Its OWN section: the
// golden freezes `epics` and `threads`, and this is the one line that makes the index's correctness
// visible, since nothing else in this release reads it. A warning, never a failure: the index is derived,
// and nothing is lost while it is behind. The hint turns on who may write it — a person on a local
// Product, CI alone on a verified one — so each of the four answers is said both ways.
export function indexChecks(checks, root) {
  if (!exists(productConfigPath(root))) return;
  const fresh = indexFreshness(root);
  if (fresh.state === 'none') return; // no work items and no index: nothing to be behind
  const productConfigNow = readJSON(productConfigPath(root), null);
  const verified = isVerifiedLedger(productConfigNow);
  const hint = verified
    ? 'CI rebuilds it when it records the next merged review; on a verified Product a local write could not be committed'
    : 'run `yad index` on the default branch, then commit it';
  if (fresh.state === 'current') {
    check(checks, 'index', 'index', 'ok', `${INDEX_FILE} is current`);
    return;
  }
  // Off the default branch a difference is EXPECTED: the index is written there only, so a branch that
  // changes a work item always differs from it until the work merges. Saying "behind — run `yad index`"
  // here would point at the one act the rule forbids (E19 review). An unreadable file is still a finding.
  if (fresh.state !== 'unreadable' && exists(path.join(root, '.git'))) {
    const git = productGit(root);
    const head = git('rev-parse', '--abbrev-ref', 'HEAD');
    const main = resolveDefaultBranch(git, productConfigNow);
    if (head.ok && head.stdout && head.stdout !== main) {
      check(checks, 'index', 'index', 'ok', `${INDEX_FILE} ${fresh.state === 'missing' ? 'is not built yet' : 'is not what this yadflow builds from the work items on this branch'} — expected on '${head.stdout}': it is written on '${forTerminal(main)}' only, once this work merges`);
      return;
    }
  }
  const message = fresh.state === 'missing'
    ? `${INDEX_FILE} has not been built yet`
    : fresh.state === 'behind'
      // The fact the read proved, and no cause: `yad epic new`, `yad skip`, a skill that still writes
      // state.json by hand (E17b), a branch merged in, or a yadflow that builds a different summary
      // (`INDEX_FORMAT`, E111 review) all do it — so it never says the work items changed.
      ? `${INDEX_FILE} is behind: it is not what this yadflow builds from the work items on disk`
      : `${INDEX_FILE} cannot be read — ${fresh.why}`;
  check(checks, 'index', 'index', 'warn', message, hint);
}

// Run every check section and return the diagnostic object without printing. The shared core of
// `runDoctor`, and the same shape `--json` prints. Checks carry names and paths, so anything that
// leaves the machine must scrub them — `yad report` does NOT consume this; it builds its own
// allowlisted subset (cli/report.mjs `sanitizeContext`).
export function collectDoctor(root, { headCount = null } = {}) {
  const checks = [];
  envChecks(checks);
  signingChecks(checks, root);
  localSetupChecks(checks, root);
  machineChecks(checks, root);
  projectChecks(checks, root, { headCount });
  riskMapChecks(checks, root);
  codeownersChecks(checks, root);
  catchUpChecks(checks, root);
  protectionChecks(checks, root);
  productTokenChecks(checks, root);
  foundationChecks(checks, root);
  shapeChecks(checks, root);
  indexChecks(checks, root);
  mirrorChecks(checks, root);
  dialChecks(checks, root);
  automationChecks(checks, root);
  legacyModuleChecks(checks, root);
  typeChecks(checks, root);
  themeChecks(checks, root);
  storyFrameChecks(checks, root);
  catalogueChecks(checks, root);
  profileChecks(checks, root);
  skipChecks(checks, root);
  stepStateChecks(checks, root);
  ownerChecks(checks, root);
  memberChecks(checks, root);
  ownerGuardChecks(checks, root);
  renamedChecks(checks, root);
  productProfileChecks(checks, root);
  phaseChecks(checks, root);
  laneChecks(checks, root);
  epicChecks(checks, root);
  threadChecks(checks, root);
  const failed = checks.filter((x) => x.status === 'fail');
  return { version: VERSION, ok: failed.length === 0, checks };
}

export async function runDoctor(root, { json = false, headCount = null } = {}) {
  const { checks } = collectDoctor(root, { headCount });

  const failed = checks.filter((x) => x.status === 'fail');
  const warned = checks.filter((x) => x.status === 'warn');
  if (json) {
    // `alwaysHint` tells the printer below to show a hint on an `ok` line; it is not part of the shape a
    // script reads, so it does not travel in `--json`.
    emitJSON({ ok: failed.length === 0, checks: checks.map((c) => { const out = { ...c }; delete out.alwaysHint; return out; }) });
  } else {
    log(c.bold(`\nyad doctor  ${c.dim('v' + VERSION)}`));
    let section = '';
    // E48: the `protection` section ends with where to read how to set protection up, once, when any of
    // its lines warns. Text only — `--json` keeps its shape.
    const protectionWarns = checks.some((x) => x.section === 'protection' && x.status === 'warn');
    const guide = () => { if (section === 'protection' && protectionWarns) hand(`how to set branch protection up for yad: ${PROTECTION_GUIDE_URL}`); };
    for (const x of checks) {
      if (x.section !== section) { guide(); section = x.section; log(`\n  ${c.bold(section)}`); }
      // Cleaned here, once, for every check (E125): a message or hint can carry text from a Product file
      // (a step id, a reason, a file name), and a committed file must not move the cursor or set the
      // window title. `forTerminal` leaves clean text as it is, so text a check already cleaned is fine.
      // The colour codes are added after, by ok/warn/fail/hand. `--json` above keeps the raw values.
      ({ ok, warn, fail })[x.status](forTerminal(x.message));
      // A check may ask for its hint whatever its level (`alwaysHint`): an E70 `protection` line is `ok` in
      // solo mode even when the platform could not be read, and its hint is the fix ("run `gh auth login` …").
      if (x.hint && (x.status !== 'ok' || x.alwaysHint)) hand(forTerminal(x.hint));
    }
    guide();
    log('');
    if (failed.length) fail(`${failed.length} problem(s) found`);
    else if (warned.length) info(`healthy with ${warned.length} warning(s)`);
    else ok('all clear');
  }
  if (failed.length) process.exitCode = 1;
  return { ok: failed.length === 0, failed: failed.length, warned: warned.length, checks };
}

// Line endings on Windows (E113). With `core.autocrlf=true` — the Git for Windows default — git checks
// every text file out with CRLF. The managed files cope (they are compared line endings aside), but an
// artifact's approval is bound to its exact bytes: a review approved on LF bytes reads as stale in a CRLF
// checkout, and an approval recorded there binds bytes CI never sees. So on Windows it is named, with the
// one setting that avoids it. Silent everywhere else, and when git cannot be asked.
export function lineEndingChecks(root, checks, { platform = process.platform, runner = run } = {}) {
  if (platform !== 'win32') return;
  const r = runner('git', ['-C', root, 'config', '--get', 'core.autocrlf']);
  if (!r.ok || r.stdout.trim().toLowerCase() !== 'true') return;
  check(checks, 'line-endings', 'project', 'warn', 'git checks text out here with CRLF line endings (core.autocrlf=true) — an approval is bound to an artifact\'s exact bytes, so reviews approved elsewhere read as stale here',
    // Three separate commands, not joined with `&&`: Windows PowerShell 5.1, the default shell there, has no `&&`.
    'commit or stash your work first, then run `git config core.autocrlf input`, then `git rm --cached -r . -q`, then `git reset --hard` — the files come back with LF. `git config --global core.autocrlf input` does the same for every future clone');
}

// The capture half of `yad doctor` (E43). Three facts: whether capture is on, whether every IDE target with
// a post-edit protocol runs it, and which of the team's OWN GitHub workflows start on a push to any branch —
// those run on every `yad/wip/*` push. yadflow's own templates exclude the branches; a team's file is theirs,
// so it is named, never edited.
// One IDE settings file, parsed, or null when it is missing or does not parse. Read only as a plain file
// (E125 b): a link or a folder is null too, and `named` says why beside the file's name; so is a file too big
// to read (#215).
const SETTINGS_NOT_PLAIN = 'is a link or not a plain file, so it was not read';
function settingsOf(root, rel) {
  try { return { settings: readPlainJSON(path.join(root, rel)), named: rel }; } catch (e) {
    const why = e?.code === NOT_PLAIN_FILE ? notPlainSaid(e, SETTINGS_NOT_PLAIN) : e?.code === FILE_TOO_BIG ? TOO_BIG_SAID : null;
    return { settings: null, named: why ? `${rel} (${why.replace(/^is /, '')})` : rel };
  }
}
export function captureChecks(root, checks, cfg) {
  if (cfg && cfg.capture === false) {
    check(checks, 'capture', 'project', 'ok', 'wip capture is off (`"capture": false` in the Product config)');
    return;
  }
  const unwired = [];
  for (const w of CAPTURE_WIRING) if (!hookScriptReady(root, w.dest)) unwired.push(w.dest);
  const targets = ideTargetsFor(root);
  const safe = new Set(safeIdeTargetStateFor(root, targets).targets);
  const noProtocol = [];
  for (const ide of targets) {
    if (!safe.has(ide)) continue;
    const adapter = CAPTURE_ADAPTERS[ide];
    if (!adapter) { noProtocol.push(ide); continue; }
    const { settings, named } = settingsOf(root, adapter.settings);
    if (!isPlainObject(settings) || mergeHookSettings(settings, adapter).changed || !hookMatcherFires(settings, adapter)) unwired.push(named);
  }
  const byHand = noProtocol.length ? ` — ${noProtocol.join(', ')} has no post-edit hook yad wires; run \`yad capture\` there by hand` : '';
  if (unwired.length) {
    check(checks, 'capture', 'project', 'warn', `wip capture not wired: ${unwired.join(', ')}${byHand}`,
      'run `yad check --fix` — until then an agent\'s edits are saved only when someone commits them');
  } else if (noProtocol.length === targets.length) {
    // A real and reasonable setup, not a fault: no target has a post-edit hook yad wires. A warning here
    // could never be cleared by doing what it asks, so it is said as a fact.
    check(checks, 'capture', 'project', 'ok', `wip capture is by hand here — no IDE target (${noProtocol.join(', ')}) has a post-edit hook yad wires; run \`yad capture\` after editing`);
  } else {
    check(checks, 'capture', 'project', 'ok', `wip capture wired (${CAPTURE_WIRING.map((w) => w.dest).join(', ')})${byHand}`);
  }
  const noisy = pushOnEveryBranch(root);
  if (noisy.length) {
    check(checks, 'capture', 'project', 'warn', `${noisy.join(', ')} ${noisy.length > 1 ? 'run' : 'runs'} on a push to ANY branch, so every \`yad capture\` push to yad/wip/* starts ${noisy.length > 1 ? 'them' : 'it'}`,
      'add `branches-ignore: ["yad/wip/**"]` under its `push:` trigger (yadflow\'s own workflows already do)');
  }
}

// The brand (E184): which look the pages yad makes wear. No file is fine (yadflow's look); a file that cannot be
// used, or one older than the DESIGN.md it was made from, is said — a page never breaks over it.
export function brandChecks(root, checks) {
  const r = readBrand(root);
  // Every value from the committed file is passed through forTerminal: a teammate's file must never send
  // escape codes to the reader's terminal (review 1).
  const t = (v) => forTerminal(String(v));
  if (r.origin === 'yadflow' && !r.problems.length) { check(checks, 'brand', 'project', 'ok', `no ${BRAND_FILE} — the pages yad makes wear yadflow's look`, 'run `yad brand init` to make them wear the Product\'s own design system'); return; }
  if (r.problems.length) { check(checks, 'brand', 'project', 'warn', `${BRAND_FILE} cannot be used, so pages wear yadflow's look: ${t(r.problems[0])}${r.problems.length > 1 ? ` (and ${r.problems.length - 1} more)` : ''}`, 'see them all with `yad brand check`'); return; }
  // The same staleness `yad brand check` says: the source gone, unreadable, or changed since.
  let stale = null;
  if (r.brand.source) {
    const src = brandPath(root, r.brand.source);
    let text = null;
    // A plain file only (E125 b): a folder, a device or a pipe is "cannot be read", never opened.
    try { text = src ? readPlainFile(src) : null; } catch { /* not a plain file, or unreadable */ }
    if (!src) stale = `its source ${t(r.brand.source)} is not in the Product any more`;
    else if (text === null) stale = `its source ${t(r.brand.source)} cannot be read`;
    else if (r.brand.sourceHash && sourceFingerprint(text) !== r.brand.sourceHash) stale = `${t(r.brand.source)} changed since ${BRAND_FILE} was made`;
  }
  if (stale) { check(checks, 'brand', 'project', 'warn', stale, 'run `yad brand init --force`, or update the brand file by hand'); return; }
  const hard = contrastProblems(r.brand);
  if (hard.length) { check(checks, 'brand', 'project', 'warn', `${BRAND_FILE}: ${hard[0]}`, 'pick a darker text or lighter background; `yad brand check` lists every pair'); return; }
  check(checks, 'brand', 'project', 'ok', `the pages yad makes wear ${t(r.brand.name)}'s brand (${BRAND_FILE})`);
}

// The activity half (E178): off says so; on says whether the Product's own script and entries are wired, and
// where the record is and how big. The code repos' entries are `yad check`'s to report, as the agent guard's are.
export function activityChecks(root, checks, cfg) {
  if (!(cfg && cfg.activity === true)) {
    check(checks, 'activity', 'project', 'ok', 'the live activity record is off — `"activity": true` in the Product config turns it on, for `yad brain view --live`');
    return;
  }
  const unwired = [];
  for (const w of ACTIVITY_WIRING) if (!hookScriptReady(root, w.dest)) unwired.push(w.dest);
  const safe = new Set(safeIdeTargetStateFor(root, ideTargetsFor(root)).targets);
  for (const adapter of ACTIVITY_ADAPTERS) {
    if (!safe.has(adapter.target)) continue;
    const { settings, named } = settingsOf(root, adapter.settings);
    if (!isPlainObject(settings) || mergeHookSettings(settings, adapter).changed || !hookMatcherFires(settings, adapter)) {
      const where = `${named} (${adapter.event})`;
      if (!unwired.includes(where)) unwired.push(where);
    }
  }
  if (unwired.length) {
    check(checks, 'activity', 'project', 'warn', `the live activity record is on but not wired: ${unwired.join(', ')}`,
      'run `yad check --fix` — until then `yad brain view --live` sees nothing the agent does');
    return;
  }
  if (!exists(path.join(root, '.git')) && !tracksHere(root)) {
    check(checks, 'activity', 'project', 'warn', 'the live activity record is wired, but the Product is not committed in a git repo of its own, so the record has nowhere to go',
      'commit the Product (the hook writes into the git folder of the repo that tracks it), then start the agent again');
    return;
  }
  const log = activityLogState(root);
  check(checks, 'activity', 'project', 'ok', `the live activity record is wired${log ? ` — ${log}` : ''}`);
}

// Where this clone's record is, and its size, in words; null when git cannot say.
function activityLogState(root) {
  const r = run('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (!r.ok || !r.stdout) return null;
  const file = path.join(r.stdout, 'yad-activity.jsonl');
  let size;
  try { size = fs.statSync(file).size; } catch { return 'nothing recorded yet in this clone'; }
  return `${file} holds ${size < 1024 ? `${size} bytes` : `${(size / 1024).toFixed(0)} KB`} (never committed: it is inside .git)`;
}

// The first release whose scheduled gate sync does not commit a settled review again (#362).
const SETTLED_SINCE = '4.6.0';
// Is the yadflow the wired gate-sync job runs older than that (#730)? The job takes a pin of its own major
// only, so the major is read from the job's file (3.x wrote no YAD_MAJOR line).
export function gateSyncPinCheck(root, checks) {
  const settings = readJSON(productConfigPath(root), null);
  if (!isVerifiedLedger(settings)) return;
  const text = readPlainText(path.join(root, settings.platform === 'gitlab' ? '.gitlab/ci/yad-gate-sync.yml' : '.github/workflows/yad-gate-sync.yml'));
  if (text === null) return;
  const major = text.match(/^\s*YAD_MAJOR=(\d+)/m)?.[1] ?? '3';
  const pin = ciPin(root, settings, major);
  if (!pin || !olderThan(pin, SETTLED_SINCE)) return;
  const own = settings.gate_sync_version === pin;
  const where = own ? `gate_sync_version in ${path.relative(root, productConfigPath(root)).split(path.sep).join('/')}` : PROJECT_FILES.version;
  check(checks, 'gate-sync-pin', 'project', 'warn',
    `the gate-sync job is pinned to yadflow ${pin} (${where}) — before ${SETTLED_SINCE}, its scheduled run can commit the same gate step again and again`,
    `${own && major !== VERSION.split('.')[0] ? `remove gate_sync_version in ${settingsEditHint(root)}, run \`yad update\`` : own ? `set gate_sync_version to ${VERSION}, or remove it, in ${settingsEditHint(root)}` : 'run `yad update`'}, and commit the change. A YAD_VERSION variable on the platform wins over this pin, and yad cannot see it: check it there too`);
}

// The Pages workflow `yad docs sync --wire` wrote. Nothing else rewrites it, so a Product wired by yadflow
// 4.5.0 or older keeps a script that deploys a site with a page missing when a site fails to build. Only
// that one behaviour is judged — not the whole file, which Dependabot bumps and a team may edit — and only
// in the file `--wire` writes for this Product's platform (it never touches the other one). A file
// without our header is the team's own.
export function docsWorkflowChecks(root, checks) {
  const rel = pagesWorkflowPath(wiredPagesPlatform(readJSON(path.join(root, PROJECT_FILES.docsConfig), null)));
  const text = readPlainText(path.join(root, rel));
  if (text === null) return;
  if (!text.startsWith('# yad-managed — built by `yad docs sync --wire`')) return;
  if (pagesWorkflowFailsOnBuild(text)) check(checks, 'docs-workflow', 'project', 'ok', `${rel} fails the deploy when a site fails to build`);
  else check(checks, 'docs-workflow', 'project', 'warn', `${rel} still deploys when a site fails to build — the site then goes out with a page missing`,
    'run `yad docs sync --wire` and commit the file; it rewrites the whole file, so re-apply any change your team made to it');
}

// The team's own GitHub workflow files that a push to a `yad/wip/*` branch would start. A line reader, not
// a YAML parser, confined to the TOP-LEVEL `on:` block (a job named `push` is not a trigger). It reads the
// usual spellings — `on: push`, `on: [push, …]`, and a `push:` key under `on:` — and decides the way
// GitHub does: no `branches`/`branches-ignore` (and no `tags`) runs on every branch; a `branches` pattern
// that matches a capture branch runs on it (`**` does); a `branches-ignore` that does not name one runs on
// it. A pattern it cannot judge (a `!` negation) counts as filtered, since a false warning costs a team a
// needless edit — and so do two spellings it does not read: `on:` as a YAML list (`- push`), and a `push:`
// whose filter is a one-line map (`push: { branches: ["**"] }`). yadflow's own files (`# yad-managed`) are
// skipped: their filters are ours to keep.
const SAMPLE_WIP_BRANCH = 'yad/wip/someone/EP-x';
// GitHub's filter patterns: `**` any run of characters, `*` any run without `/`, `?` and `+` apply to the
// character before them (zero-or-one, one-or-more) and `[a-z]` is one character from a set — all as in a
// regular expression, so those are left as they are. Everything else is literal. A pattern that is not a
// valid expression is judged not to match.
const globMatches = (glob, ref) => {
  // Split on `**` first, so the single `*` rule never reaches it.
  const body = glob.split('**').map((part) => part.replace(/[.^${}()|\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('.*');
  try { return new RegExp(`^${body}$`).test(ref); } catch { return false; }
};
// A trailing `# comment` is cut by the frontmatter readers' rule (`stripFrontmatterComment`, #618): a `#`
// with a space or tab before it, outside quotes. `inline` is the text right after `key:`, untrimmed, so
// `branches: # note` is empty and its `- item` lines are read instead.
export const yamlList = (inline, childLines) => {
  const v = stripFrontmatterComment(inline || '').replace(/^[ \t]+|[ \t]+$/g, '');
  const items = v.startsWith('[') ? v.replace(/^\[/, '').replace(/\]$/, '').split(',') : v ? [v] : childLines.map((l) => stripFrontmatterComment(l.replace(/^\s*-/, '')));
  return items.map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
};
function pushRunsOnWip(block) {
  // `block` is the lines of the `push:` value, deeper than the `push:` key.
  const keys = {};
  for (let i = 0; i < block.length; i++) {
    const m = block[i].match(/^(\s+)(branches|branches-ignore|tags|tags-ignore):(.*)$/);
    if (!m) continue;
    const children = [];
    for (let j = i + 1; j < block.length; j++) {
      // A blank or comment line inside the list does not end it (E43 review 2).
      if (!block[j].trim() || /^\s*#/.test(block[j])) continue;
      if (!(block[j].match(/^(\s*)/)[1].length > m[1].length || /^\s*-/.test(block[j]))) break;
      if (/^\s*-/.test(block[j])) children.push(block[j]);
    }
    keys[m[2]] = yamlList(m[3], children);
  }
  if (keys.branches) return !keys.branches.some((b) => b.startsWith('!')) && keys.branches.some((b) => globMatches(b, SAMPLE_WIP_BRANCH));
  if (keys['branches-ignore']) return !keys['branches-ignore'].some((b) => globMatches(b, SAMPLE_WIP_BRANCH));
  return !(keys.tags || keys['tags-ignore']);
}
export function pushOnEveryBranch(root) {
  const dir = path.join(root, '.github', 'workflows');
  let names;
  try { names = fs.readdirSync(dir).filter((n) => /\.ya?ml$/.test(n)).sort(); } catch { return []; }
  const out = [];
  for (const n of names) {
    const text = readPlainText(path.join(dir, n));
    if (text === null || /^#\s*yad-managed/m.test(text)) continue;
    const lines = text.split(/\r?\n/);
    const onAt = lines.findIndex((l) => /^(on|"on"|'on'):/.test(l));
    if (onAt < 0) continue;
    const inline = lines[onAt].replace(/^(on|"on"|'on'):\s*/, '').replace(/\s+#.*$/, '').trim();
    let hit = false;
    if (inline) {
      hit = /^push$/.test(inline) || /^\[[^\]]*\bpush\b[^\]]*\]$/.test(inline) || /^\{.*\bpush\s*:\s*(\{\s*\}|null|~)?\s*[,}]/.test(inline);
    } else {
      // The `on:` block: every line below it until the next top-level key.
      const block = [];
      for (let j = onAt + 1; j < lines.length; j++) {
        if (lines[j].trim() && !/^\s/.test(lines[j]) && !/^#/.test(lines[j])) break;
        block.push(lines[j]);
      }
      const childIndent = Math.min(...block.filter((l) => l.trim() && !/^\s*#/.test(l)).map((l) => l.match(/^(\s*)/)[1].length));
      for (let k = 0; k < block.length; k++) {
        const m = block[k].match(/^(\s+)push:\s*(.*)$/);
        if (!m || m[1].length !== childIndent) continue;
        const value = m[2].replace(/\s+#.*$/, '').trim();
        if (value && value !== '{}' && value !== 'null' && value !== '~') break;
        const inner = [];
        for (let j = k + 1; j < block.length; j++) {
          if (block[j].trim() && !/^\s*#/.test(block[j]) && block[j].match(/^(\s*)/)[1].length <= childIndent) break;
          inner.push(block[j]);
        }
        hit = pushRunsOnWip(inner);
        break;
      }
    }
    if (hit) out.push(`.github/workflows/${n}`);
  }
  return out;
}

// The workspace file (E80): lets yad find this Product from its code repos. Only for a Product whose
// registered repos live beside it — per machine, so a teammate who cloned by hand has none.
function workspaceFileCheck(root, checks) {
  if (!hasSiblingRepo(root)) return;
  const st = workspaceFileState(root);
  if (st === 'ok') check(checks, 'workspace-file', 'project', 'ok', `${WORKSPACE_FILE} beside the Product — yad finds it from the code repos`);
  else if (st === 'missing') check(checks, 'workspace-file', 'project', 'warn', `no ${WORKSPACE_FILE} beside the Product — run from a code repo, yad does not find the Product`, 'run `yad check --fix` (it writes the file on this machine only)');
  else check(checks, 'workspace-file', 'project', 'warn', `${WORKSPACE_FILE} not usable: ${st.replace(/^other: /, '')}`, 'run yad from the Product, or pass --dir <the Product>');
}

// The person's half of the ledger guard (E48): this clone's git pre-commit hook. Per clone, because git
// never commits `.git/hooks` — so a teammate who pulled a verified Product has none until their own
// `yad check --fix`, and this line is how they find out.
function gitHookCheck(root, checks) {
  const st = gitHookState(root);
  if (!st.applies) return;
  const where = path.relative(root, st.file).split(path.sep).join('/');
  if (st.state === 'linked') {
    // A hook that is a link, or in a linked hooks folder (#222): yad did not read it, so it cannot say whether it
    // already runs the guard, and writes nothing there.
    const said = linkedHookSaid(st, where);
    check(checks, 'git-hook', 'project', 'warn', `git pre-commit ledger guard not checked: ${said.why}`, said.fix);
  } else if (st.state === 'hooks-path' || st.state === 'foreign') {
    // yad writes neither: a folder core.hooksPath names is usually committed and owned by a tool, and a
    // hook without yad's marker line is the team's. The person adds one line instead.
    const why = st.state === 'hooks-path' ? `core.hooksPath is set (${st.hooksPath}), so hooks are run from there` : `${where} is not yad's, so yad left it alone`;
    const into = st.state === 'hooks-path' ? st.editFile : `${where} (and again if a tool rewrites it)`;
    check(checks, 'git-hook', 'project', 'warn', `git pre-commit ledger guard not installed: ${why}`, `add this line to ${into}: ${st.line}`);
  } else if (st.state === 'missing') {
    check(checks, 'git-hook', 'project', 'warn', 'git pre-commit ledger guard not installed in this clone',
      'run `yad check --fix` — until then a hand `git commit` that changes the CI-owned ledger is refused only by CI, after the push');
  } else if (st.state === 'outdated' && st.why === 'not-executable') {
    check(checks, 'git-hook', 'project', 'warn', `git pre-commit ledger guard installed but not executable (${where}) — git skips it`,
      'run `yad check --fix`, which restores the execute bit');
  } else if (st.state === 'outdated' && st.why === 'earlier') {
    check(checks, 'git-hook', 'project', 'warn', `git pre-commit ledger guard out of date (${where}) — written by an earlier yad version and not edited since`,
      'run `yad check --fix` — it replaces it without saving a copy');
  } else if (st.state === 'outdated') {
    check(checks, 'git-hook', 'project', 'warn', `git pre-commit ledger guard out of date (${where})`,
      'run `yad check --fix` — it saves the current file beside it before replacing it');
  } else {
    check(checks, 'git-hook', 'project', 'ok', `git pre-commit ledger guard installed in this clone (${where})`);
  }
}

// The notice after a pull (E185 part 4): this clone's post-merge and post-rewrite hooks. Per clone, like the
// pre-commit hook, so a teammate's own `yad check --fix` installs them, and this row is how they find out.
export function localSetupNoticeCheck(root, checks) {
  const cfg = readJSON(productConfigPath(root), null);
  if (cfg && cfg.localSetupNotice === false) { check(checks, 'local-setup-hook', 'project', 'ok', 'the local setup notice after a pull is turned off for this Product ("localSetupNotice": false)'); return; }
  const states = localSetupNoticeStates(root).filter((s) => s.applies);
  if (!states.length) return;
  const copy = noticeCopyState(root);
  // Every part that is not right is said, the hooks yad left alone and the ones it would install alike (review 1).
  const blocked = states.filter((s) => s.state === 'foreign' || s.state === 'hooks-path' || s.state === 'linked');
  const todo = states.filter((s) => s.state === 'missing' || s.state === 'outdated').map((s) => s.name);
  if (copy && copy.state !== 'ok') todo.push(`its script in git's folder (${copy.state})`);
  const byHand = states.filter((s) => s.state === 'hand-wired').map((s) => s.name);
  if (!blocked.length && !todo.length) { check(checks, 'local-setup-hook', 'project', 'ok', `the local setup notice after a pull is installed in this clone (post-merge, post-rewrite)${byHand.length ? `; ${byHand.join(' and ')} by the line in your own hook` : ''}`); return; }
  const parts = [];
  if (todo.length) parts.push(`not installed or out of date here: ${todo.join(', ')} — \`yad check --fix\` installs ${todo.length > 1 ? 'them' : 'it'}`);
  if (blocked.length) parts.push(forTerminal(localSetupNoticeAdvice(root) || ''));
  check(checks, 'local-setup-hook', 'project', 'warn', 'the local setup notice after a pull will not show in this clone', parts.join('; '));
}

// The preview address patterns (#359), by the same rule `yad repo preview` writes with. Said only when
// some repo records one: a repo with no pattern is the normal case, and its review says "locally only".
export function previewChecks(checks, repoEntries) {
  const withPreview = repoEntries.filter((r) => PREVIEW_KEY in r && r[PREVIEW_KEY] != null);
  if (!withPreview.length) return;
  const bad = withPreview.map((r) => ({ r, problems: previewPattern(r).problems })).filter((x) => x.problems);
  if (bad.length) {
    check(checks, 'repos:preview', 'project', 'warn',
      `${bad.length} preview address pattern${bad.length > 1 ? 's' : ''} in ${PROJECT_FILES.reposRegistry} cannot be used: ${bad.map((x) => `${forTerminal(x.r.name || '(unnamed)')}: it ${x.problems.join('; ')}`).join(', ')}`,
      `set ${bad.length > 1 ? 'each' : 'it'} again with \`yad repo preview ${bad.length === 1 ? asArg(bad[0].r.name) : '<name>'} <pattern>\` (or --clear) — until then its review checks the page locally only`);
  } else {
    check(checks, 'repos:preview', 'project', 'ok', `${withPreview.length} repo${withPreview.length > 1 ? 's record' : ' records'} a preview address pattern`);
  }
}
