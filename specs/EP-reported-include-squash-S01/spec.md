# Spec — EP-reported-include-squash-S01: the GitLab include check for a folder inside another repo (#746)

## Problem

`missingIncludes` in `cli/ci-check.mjs` reads the CI file at the top of the git checkout that holds the
registered folder. For a folder inside another repo (`apps/web`), that is the outer repo's `.gitlab-ci.yml`,
whose `local:` includes are paths from the outer repo's top folder (`apps/web/.gitlab/ci/yad-checks.yml`).
yad compares them with paths from the folder (`.gitlab/ci/yad-checks.yml`), so a correct include never matches,
and the line it prints to add points at the wrong file. `yad ci check` reaches this; `yad doctor` and `yad check`
skip such a folder before it.

## Requirements

- **R1.** Each fragment is compared as `<prefix>/<fragment>`, where the prefix is the folder's path from the
  checkout's top folder, both resolved through links. A folder at the top has no prefix: today's answer, word for
  word.
- **R2.** The `- local: '…'` lines printed for a missing include carry the prefixed path, and so do the names in
  the message.
- **R3.** For a folder inside another repo, the message and the steps say the CI file is the one at the top of the
  repo that holds the folder.
- **R4.** A folder reached through a link gives the same answer as the real folder.
- **R5.** `yad doctor` and `yad check` keep skipping such a folder.

## Tests (`cli/test-ci-check.mjs`)

Through `includeFinding`, exported for the test: an outer repo with the folder `apps/web`. Full-path includes → no
finding (fails today). One left out → its full-path line. The folder reached through a link → the same. A
top-level repo → unchanged. The existing nested-folder test still shows the skip.

<!-- yad:tasks -->
- [ ] T01: compare and print the include paths from the checkout's top folder (`cli/ci-check.mjs`, `cli/test-ci-check.mjs`)
<!-- /yad:tasks -->
