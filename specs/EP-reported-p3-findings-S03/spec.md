# Spec — EP-reported-p3-findings-S03: read the update cache quietly (#751)

## Problem

`readCache` in `cli/update-notice.mjs` reads the per-user cache `update-check.json` with the shared `readJSON`.
When that path is a link or a folder, `readJSON` prints "is not a plain file … replace it with the real file
(from git)". The cache is outside any repo, so that advice cannot be followed. `yad doctor` reads the cache too.

## Requirements

- **R1.** A cache path that is a link, a folder, a device, too big, or not JSON reads as no cache (`null`), and
  nothing is printed.
- **R2.** A plain cache file is read as today; a missing one is `null`, as today.
- **R3.** The shared `readJSON` does not change.

## Tests (`cli/test.mjs`)

`readCache` on a folder, a link to a valid file, a file that does not parse, and a missing file: each `null`, with
nothing printed (fails today: the refusal is printed). A plain file reads as before.

<!-- yad:tasks -->
- [ ] T01: read the update cache quietly (`cli/update-notice.mjs`, `cli/test.mjs`, `docs/CLI.md`)
<!-- /yad:tasks -->
