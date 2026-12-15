// Every command module, behind ONE dynamic import (E11 review).
//
// `yad hook ledger-guard` runs on EVERY file-editing tool call an agent makes, inside its tool
// loop. It needs `cli/hook.mjs` and nothing else, but a static import list in `bin/yad.mjs` is
// hoisted and evaluated before any code runs — so the hook was loading all 29 modules of the CLI,
// measured at ~30ms against ~14ms for what it actually uses, on every single edit.
//
// Re-exporting through one module keeps that mechanical: `bin/yad.mjs` awaits this once, after it
// has already handled `hook`, and every command reads off the result. Nothing here is lazy in
// itself — importing this file still loads everything, which is exactly right for a command that
// is about to do real work.

export { runSetup } from '../cli/setup.mjs';
export { runNew, runInit, runJoin } from '../cli/workspace.mjs';
export { findProduct, hasProduct, workspaceProduct, registryEntryFor, registeredCheckoutFor, toolsFolder, WORKSPACE_FILE } from '../cli/find-product.mjs';
export { reconcile } from '../cli/reconcile.mjs';
export { gateOpen, gateSync, gateComments, gateStatus, gateCi, gateReview, gateTrailer, gateWalkthrough, gateRepair, gateReopen } from '../cli/gate.mjs';
export { gateApprove, gateComment, gateAdvance } from '../cli/gate-local.mjs';
export { isValidEpicId, productDriftError, seedableProfiles } from '../cli/epic-state.mjs';
export { runEpicNew, runFoundationNew, runFoundationStatus, seedFlagRefusal, SEED_CODE } from '../cli/epic.mjs';
export { runStatus } from '../cli/status.mjs';
export { runGuide } from '../cli/guide.mjs';
export { runSkillBind, runSkillList, runSkillRecommend, runSkillUnbind } from '../cli/skill.mjs';
export { runCommit } from '../cli/commit.mjs';
export { runOpenPr } from '../cli/openpr.mjs';
export { runChecks } from '../cli/run-checks.mjs';
export { buildStart, buildStep, buildAmend, buildTrust, buildShip, buildMerged, buildDone, buildSync } from '../cli/build.mjs';
export { reviewTrailer, reviewContext, reviewNudge, reviewReconcile, reviewWalkthrough } from '../cli/review.mjs';
export { runShip } from '../cli/ship.mjs';
export { runCheckpoint } from '../cli/checkpoint.mjs';
export { runTidy } from '../cli/tidy.mjs';
export { runCapture } from '../cli/capture.mjs';
export { runFold } from '../cli/fold.mjs';
export { runClaims } from '../cli/claims.mjs';
export { runAssign, runUnassign, runOwners } from '../cli/owners.mjs';
export { runMemberAdd, runMemberList, runMemberRemove } from '../cli/members.mjs';
export { runWorktreeAdd, runWorktreeList, runWorktreeRemove } from '../cli/worktree.mjs';
export { runStandup, foreignFlags as standupForeignFlags } from '../cli/standup.mjs';
export { runReports } from '../cli/reports.mjs';
export { runBrand, BRAND_USAGE } from '../cli/brand-cmd.mjs';
export { runAuto, autoHelpText } from '../cli/auto.mjs';
export { lockState } from '../cli/auto/lock.mjs';
export { runMap, MAP_USAGE } from '../cli/map-view.mjs';
export { runIssuesNew, runIssuesAssign, runIssuesLabel, runIssuesEdit, runIssuesComment, runIssuesClose, runIssuesReopen, ACT_ACTIONS, actForeignFlags } from '../cli/issues-act.mjs';
export { runFoundationPublish } from '../cli/foundation-publish.mjs';
export { runScanFile } from '../cli/scan.mjs';
export { runIssuesSync, syncAfterGate } from '../cli/issues-write.mjs';
export { runIssuesShow, runIssuesLink, runIssuesUnlink, runEpicNewFromIssue, seedForeignFlags as seedForeign } from '../cli/issues-write.mjs';
export { runIssuesList, runIssuesLabels, foreignFlags as issuesForeignFlags } from '../cli/issues.mjs';
export { runIndex } from '../cli/index-command.mjs';
export { runHistory, HISTORY_FLAGS } from '../cli/history.mjs';
export { runBrain, BRAIN_USAGE, BRAIN_FLAGS } from '../cli/brain.mjs';
export { runRepo } from '../cli/repo.mjs';
export { runRiskMap } from '../cli/riskmap-command.mjs';
export { runCodeowners } from '../cli/codeowners-command.mjs';
export { runStory } from '../cli/story-frames.mjs';
export { runDocs } from '../cli/docs.mjs';
export { runDocsBrand } from '../cli/docs-brand.mjs';
export { runDetect } from '../cli/detect.mjs';
export { runToolboxAdd, runToolboxCheck, runToolboxList, runToolboxRemove } from '../cli/toolbox.mjs';
export { runToolboxConnect } from '../cli/toolbox-connect.mjs';
export { runLocalSetupList, runLocalSetupDone, runLocalSetupSkip, runLocalSetupAdd, runLocalSetupRemove } from '../cli/local-setup.mjs';
export { runDoctor } from '../cli/doctor.mjs';
export { runSigningCheck } from '../cli/signing.mjs';
export { runCiCheck } from '../cli/ci-check.mjs';
export { runMigrate, warnIfProjectAhead } from '../cli/migrate.mjs';
export { runNext } from '../cli/next.mjs';
export { runSkip, runDefer, runUnblock, runLaneSkip } from '../cli/skip.mjs';
export { runDial, runKill } from '../cli/dial.mjs';
export { runMode } from '../cli/mode.mjs';
export { syncStatuses } from '../cli/artifact-status.mjs';
export { runThread, runReconcile } from '../cli/thread.mjs';
export { runReport, REPORT_KINDS } from '../cli/report.mjs';
export { runUsage } from '../cli/usage.mjs';
export { maybeNotifyUpdate } from '../cli/update-notice.mjs';
