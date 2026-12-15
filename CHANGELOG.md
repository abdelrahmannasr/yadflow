# [4.18.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.17.0...v4.18.0) (2026-12-15)


### Features

* **gate-sync:** let a person run the reconcile job by hand ([#808](https://github.com/abdelrahmannasr/yadflow/issues/808)) ([9f45956](https://github.com/abdelrahmannasr/yadflow/commit/9f4595635c9b105a6a9cc79f1ca2690c8786af8e))

# [4.17.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.16.0...v4.17.0) (2026-12-15)


### Bug Fixes

* **gate-sync:** quote the skip step's echo so GitHub can read the workflow ([#805](https://github.com/abdelrahmannasr/yadflow/issues/805)) ([b47c3a7](https://github.com/abdelrahmannasr/yadflow/commit/b47c3a76034cb23df1dd0904c8a253c95db11aaf))


### Features

* **verified-commits:** accept GitLab's squash commit when GitLab's record and a redone merge prove it ([#791](https://github.com/abdelrahmannasr/yadflow/issues/791)) ([0fcb365](https://github.com/abdelrahmannasr/yadflow/commit/0fcb365b0b469f31ed8f9c35add4a9f4b7497178)), closes [#753](https://github.com/abdelrahmannasr/yadflow/issues/753) [#753](https://github.com/abdelrahmannasr/yadflow/issues/753) [#753](https://github.com/abdelrahmannasr/yadflow/issues/753) [#753](https://github.com/abdelrahmannasr/yadflow/issues/753) [#753](https://github.com/abdelrahmannasr/yadflow/issues/753)

# [4.16.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.15.0...v4.16.0) (2026-12-10)


### Bug Fixes

* a repo reached through a link no longer stops yad check, update and ci check ([#754](https://github.com/abdelrahmannasr/yadflow/issues/754)) ([5262237](https://github.com/abdelrahmannasr/yadflow/commit/5262237703f16db2cbadc2f4008ca24fe6f1e920)), closes [#745](https://github.com/abdelrahmannasr/yadflow/issues/745) [#745](https://github.com/abdelrahmannasr/yadflow/issues/745)
* **backfill:** check src/ for links in the tree the PR makes ([#787](https://github.com/abdelrahmannasr/yadflow/issues/787)) ([f5dd257](https://github.com/abdelrahmannasr/yadflow/commit/f5dd25704bfd7f33582151f1f91b98fbf80ae93c)), closes [#783](https://github.com/abdelrahmannasr/yadflow/issues/783) [#783](https://github.com/abdelrahmannasr/yadflow/issues/783)
* **ci-check:** read a nested folder's includes from its repo's top folder ([#771](https://github.com/abdelrahmannasr/yadflow/issues/771)) ([3d91d93](https://github.com/abdelrahmannasr/yadflow/commit/3d91d93bbb82c3448987996bfba261b2651aff06))
* **doctor:** warn about two registry entries that lead to one clone ([#777](https://github.com/abdelrahmannasr/yadflow/issues/777)) ([e72fbae](https://github.com/abdelrahmannasr/yadflow/commit/e72fbae09c2bc6aa0947f5fefe81b5bd2ccab123))
* keep a story in Build while one of its tasks is unmerged ([#739](https://github.com/abdelrahmannasr/yadflow/issues/739)) ([6a59089](https://github.com/abdelrahmannasr/yadflow/commit/6a590892ab30079fcd8cc67225ea16ee52b8e2bf)), closes [#718](https://github.com/abdelrahmannasr/yadflow/issues/718) [#718](https://github.com/abdelrahmannasr/yadflow/issues/718)
* keep the GitLab docs job out of scheduled pipelines ([#743](https://github.com/abdelrahmannasr/yadflow/issues/743)) ([c523f9d](https://github.com/abdelrahmannasr/yadflow/commit/c523f9d7447d5f9bb2d8c914ada3406d878ef2cf)), closes [#733](https://github.com/abdelrahmannasr/yadflow/issues/733)
* **pr-gates:** let a plain Product PR pay hotfix reconcile debt ([#779](https://github.com/abdelrahmannasr/yadflow/issues/779)) ([f5fc3a9](https://github.com/abdelrahmannasr/yadflow/commit/f5fc3a98b1590c17a7d1b01b5928ef708c15f6ef))
* print a command that opens the update PR/MR ([#741](https://github.com/abdelrahmannasr/yadflow/issues/741)) ([4e164b3](https://github.com/abdelrahmannasr/yadflow/commit/4e164b309542d4788c49d9600f4e1725060caa39)), closes [#729](https://github.com/abdelrahmannasr/yadflow/issues/729)
* read contract-check's links from the merged result ([#740](https://github.com/abdelrahmannasr/yadflow/issues/740)) ([81202d6](https://github.com/abdelrahmannasr/yadflow/commit/81202d6fee415ef2353c5d9d9ee65e07ace4698b)), closes [#714](https://github.com/abdelrahmannasr/yadflow/issues/714)
* **reconcile:** print registry values cleaned in the update report ([#786](https://github.com/abdelrahmannasr/yadflow/issues/786)) ([0db3895](https://github.com/abdelrahmannasr/yadflow/commit/0db389597761268f316982b53c67dd9dd4ab7ae7))
* **repo:** fail a write to a repo when no repos are registered ([#775](https://github.com/abdelrahmannasr/yadflow/issues/775)) ([91abc21](https://github.com/abdelrahmannasr/yadflow/commit/91abc21409b2859f905cb4550a930793d878064a))
* **update-notice:** read the update cache quietly ([#776](https://github.com/abdelrahmannasr/yadflow/issues/776)) ([a7adb0a](https://github.com/abdelrahmannasr/yadflow/commit/a7adb0a0da48090bf2dee1ffc74b52d6b9168626))
* **verified-commits:** say when an unsigned commit may be the platform's squash or rebase ([#773](https://github.com/abdelrahmannasr/yadflow/issues/773)) ([5b8886c](https://github.com/abdelrahmannasr/yadflow/commit/5b8886c76c671cb3eae3340793d8e141cef9e501))


### Features

* **checks:** contract-check reads only what a catch-up merge changes beyond the record's tip ([#769](https://github.com/abdelrahmannasr/yadflow/issues/769)) ([d05f5da](https://github.com/abdelrahmannasr/yadflow/commit/d05f5da9f97a3805e3a19c8a3f8e157c797c4dc1)), closes [#737](https://github.com/abdelrahmannasr/yadflow/issues/737)
* **checks:** read the catch-up record in every per-commit gate ([#763](https://github.com/abdelrahmannasr/yadflow/issues/763)) ([fbec135](https://github.com/abdelrahmannasr/yadflow/commit/fbec135ba7b9f325a35c409fb246bc289b4fc18f)), closes [#737](https://github.com/abdelrahmannasr/yadflow/issues/737)
* **checks:** the four trailer gates pass commits the catch-up record covers ([#768](https://github.com/abdelrahmannasr/yadflow/issues/768)) ([d3558fc](https://github.com/abdelrahmannasr/yadflow/commit/d3558fc9a0a4e563f78f09e5982154f98075e2dc)), closes [#737](https://github.com/abdelrahmannasr/yadflow/issues/737)
* **checks:** verified-commits and commit-message pass what the catch-up record covers ([#764](https://github.com/abdelrahmannasr/yadflow/issues/764)) ([63ceb6d](https://github.com/abdelrahmannasr/yadflow/commit/63ceb6dd54fb321c9f80a77d4a1f09f7ccc500d6)), closes [#737](https://github.com/abdelrahmannasr/yadflow/issues/737)
* **doctor:** warn on a spent or invalid catch-up record, and document the record ([#770](https://github.com/abdelrahmannasr/yadflow/issues/770)) ([5557cf6](https://github.com/abdelrahmannasr/yadflow/commit/5557cf6de5ce5b81e60e29de04f2921504f047db)), closes [#737](https://github.com/abdelrahmannasr/yadflow/issues/737)
* flag self-approved ships beside ships with no review ([#762](https://github.com/abdelrahmannasr/yadflow/issues/762)) ([47c106c](https://github.com/abdelrahmannasr/yadflow/commit/47c106c73d8471d24dae8dda3254243dab13cc91)), closes [#732](https://github.com/abdelrahmannasr/yadflow/issues/732)
* point a failed catch-up merge to what works today ([#744](https://github.com/abdelrahmannasr/yadflow/issues/744)) ([be7c7f1](https://github.com/abdelrahmannasr/yadflow/commit/be7c7f1738a3aa0ffd5ae12ab95f3b8c5159a298)), closes [#737](https://github.com/abdelrahmannasr/yadflow/issues/737) [#737](https://github.com/abdelrahmannasr/yadflow/issues/737) [#737](https://github.com/abdelrahmannasr/yadflow/issues/737)
* the scheduled gate sync skips its per-PR runs when nothing changed ([#756](https://github.com/abdelrahmannasr/yadflow/issues/756)) ([9bb215a](https://github.com/abdelrahmannasr/yadflow/commit/9bb215a485ff5d6e469a667b0e27f08e23099c5e)), closes [#733](https://github.com/abdelrahmannasr/yadflow/issues/733) [#733](https://github.com/abdelrahmannasr/yadflow/issues/733)
* **usage:** count closed Build steps by how they closed ([#761](https://github.com/abdelrahmannasr/yadflow/issues/761)) ([d721423](https://github.com/abdelrahmannasr/yadflow/commit/d721423f9d2d29af2bd16fe4c3bba9f9ab5f0d15)), closes [#735](https://github.com/abdelrahmannasr/yadflow/issues/735)
* warn in doctor about an old gate-sync pin ([#742](https://github.com/abdelrahmannasr/yadflow/issues/742)) ([006245c](https://github.com/abdelrahmannasr/yadflow/commit/006245c0f4508fa17b4905335c92f6fb8008ebe9)), closes [#730](https://github.com/abdelrahmannasr/yadflow/issues/730) [#163](https://github.com/abdelrahmannasr/yadflow/issues/163) [#362](https://github.com/abdelrahmannasr/yadflow/issues/362)
* warn when GitLab's CI file leaves out yad's jobs ([#747](https://github.com/abdelrahmannasr/yadflow/issues/747)) ([3d0793a](https://github.com/abdelrahmannasr/yadflow/commit/3d0793ae10357e5ac46429ef5830b56967877f26)), closes [#731](https://github.com/abdelrahmannasr/yadflow/issues/731) [#731](https://github.com/abdelrahmannasr/yadflow/issues/731) [#731](https://github.com/abdelrahmannasr/yadflow/issues/731)
* warn when the Product is far behind the latest release ([#752](https://github.com/abdelrahmannasr/yadflow/issues/752)) ([8770f02](https://github.com/abdelrahmannasr/yadflow/commit/8770f0233e48fdf00b0bb4012b7c92a3c2c9eb8b)), closes [#734](https://github.com/abdelrahmannasr/yadflow/issues/734) [#734](https://github.com/abdelrahmannasr/yadflow/issues/734)
* **worktree:** make the Product's worktree for an epic not seeded yet ([#774](https://github.com/abdelrahmannasr/yadflow/issues/774)) ([4a274ac](https://github.com/abdelrahmannasr/yadflow/commit/4a274ac515f8dc4b8466686829a9046bbf62eb9f))
* yad repo branch changes a repo's recorded default branch ([#750](https://github.com/abdelrahmannasr/yadflow/issues/750)) ([0a782f6](https://github.com/abdelrahmannasr/yadflow/commit/0a782f6209f325c92dd067ee197f1ff69b306479)), closes [#738](https://github.com/abdelrahmannasr/yadflow/issues/738) [#738](https://github.com/abdelrahmannasr/yadflow/issues/738)

# [4.15.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.14.0...v4.15.0) (2026-11-27)


### Bug Fixes

* **ci:** let Dependabot PRs pass the pr-template gate ([#668](https://github.com/abdelrahmannasr/yadflow/issues/668)) ([72ed9ef](https://github.com/abdelrahmannasr/yadflow/commit/72ed9ef9e5d3267206337b7523548cb9fdb229a5))
* contract-check checks out the PR head commit, not GitHub's merge commit ([#708](https://github.com/abdelrahmannasr/yadflow/issues/708)) ([#712](https://github.com/abdelrahmannasr/yadflow/issues/712)) ([270a2ae](https://github.com/abdelrahmannasr/yadflow/commit/270a2aed4998df1bb81b881a6019caf083c9b14f))
* look for Plannotator from the top of the checkout in yad guide ([#683](https://github.com/abdelrahmannasr/yadflow/issues/683)) ([4816548](https://github.com/abdelrahmannasr/yadflow/commit/48165489b7e82cf860af23b988520c471448dc2c))
* pass the base branch and other values to the GitHub check workflows through env ([#703](https://github.com/abdelrahmannasr/yadflow/issues/703)) ([#709](https://github.com/abdelrahmannasr/yadflow/issues/709)) ([a7238f9](https://github.com/abdelrahmannasr/yadflow/commit/a7238f9afc8427cf86f7fa7fa24eeb095d6de818))
* say which .sdlc/ files a skill step may write, and stamp the contract-lock template ([#695](https://github.com/abdelrahmannasr/yadflow/issues/695)) ([f68696d](https://github.com/abdelrahmannasr/yadflow/commit/f68696d4d1cf06ace14a0f6bbd5fa9832aad50cd))


### Features

* add Plannotator to the toolbox, and inboxReady ([#674](https://github.com/abdelrahmannasr/yadflow/issues/674)) ([f327916](https://github.com/abdelrahmannasr/yadflow/commit/f327916cc6b10ea2b73134b647cf8ccdb7bc30f9))
* carry Build halts to the Plannotator Inbox ([#676](https://github.com/abdelrahmannasr/yadflow/issues/676)) ([2e06b41](https://github.com/abdelrahmannasr/yadflow/commit/2e06b416019e005676ce67fe94a00c9febc41da9))
* carry review prompts to the Plannotator Inbox ([#677](https://github.com/abdelrahmannasr/yadflow/issues/677)) ([7bd405c](https://github.com/abdelrahmannasr/yadflow/commit/7bd405cd45f5378ae9ea27e1d8eec76aee7b858e))
* carry the Plannotator review message on yad open-pr --json from a review branch ([#688](https://github.com/abdelrahmannasr/yadflow/issues/688)) ([7064efe](https://github.com/abdelrahmannasr/yadflow/commit/7064efe0ecd2421684e7aa2fdb5518cf53e1cdb7))
* give each halted task and each review branch its own Plannotator Inbox key ([#686](https://github.com/abdelrahmannasr/yadflow/issues/686)) ([1d5f017](https://github.com/abdelrahmannasr/yadflow/commit/1d5f0177610d931386414683722fd6af1096389f))
* offer line notes in Plannotator during a Shape review ([#678](https://github.com/abdelrahmannasr/yadflow/issues/678)) ([beee2a9](https://github.com/abdelrahmannasr/yadflow/commit/beee2a914d048066ba1203b0e0002ed63feb1be0))
* one worktree per story with yad worktree add --story ([#697](https://github.com/abdelrahmannasr/yadflow/issues/697)) ([5959cf1](https://github.com/abdelrahmannasr/yadflow/commit/5959cf1d3dfe3258bc34fee02f0f2b1af11d94cf))
* pass the story gates on a same-repository promotion merge request ([#693](https://github.com/abdelrahmannasr/yadflow/issues/693)) ([5c6604c](https://github.com/abdelrahmannasr/yadflow/commit/5c6604c2e10a087e5ed9d1886886f5cb680fbb38))
* point the default-branch refusal at a detached HEAD and yad worktree add in a plain git worktree ([#699](https://github.com/abdelrahmannasr/yadflow/issues/699)) ([2403630](https://github.com/abdelrahmannasr/yadflow/commit/24036300c9b83c13bc3022d444504dc20e611a75))
* post yadflow's hand-offs to the Plannotator Inbox ([#675](https://github.com/abdelrahmannasr/yadflow/issues/675)) ([a9c2339](https://github.com/abdelrahmannasr/yadflow/commit/a9c23394038ae6ecbf72200678cf19ecfaa58e9c))
* record a Build step as an agent's work, and correct a closed step's record ([#698](https://github.com/abdelrahmannasr/yadflow/issues/698)) ([9309032](https://github.com/abdelrahmannasr/yadflow/commit/9309032e330800955d0c77ca363813944643c232))
* say brain first in the brain block of the four skills ([#673](https://github.com/abdelrahmannasr/yadflow/issues/673)) ([6fb8590](https://github.com/abdelrahmannasr/yadflow/commit/6fb85902c5805b6ecbc3e9f65f71051a1cf24476))
* skip and unskip an optional step through a PR that CI applies, once CI owns the ledger ([#696](https://github.com/abdelrahmannasr/yadflow/issues/696)) ([fe1a671](https://github.com/abdelrahmannasr/yadflow/commit/fe1a671a9c0f8fd7b64fb4feb5311456d4f0f126))
* tell the agent to ask the project brain first ([#672](https://github.com/abdelrahmannasr/yadflow/issues/672)) ([b079309](https://github.com/abdelrahmannasr/yadflow/commit/b079309489a29d73e35ee9c4c8a578dd5872efe2))
* tell the agent to build the brain after a repo refresh ([#670](https://github.com/abdelrahmannasr/yadflow/issues/670)) ([9729c53](https://github.com/abdelrahmannasr/yadflow/commit/9729c53db53802df5a0cb3645f194611125a285f))
* yad epic new --seed bootstrap|pack marks the Product's setup epic ([#700](https://github.com/abdelrahmannasr/yadflow/issues/700)) ([d667e95](https://github.com/abdelrahmannasr/yadflow/commit/d667e95bdc202b6aebd8697b0c011340183c63e7))
* yad foundation status lists setup epics apart, and publish leaves them out ([#706](https://github.com/abdelrahmannasr/yadflow/issues/706)) ([3bf115b](https://github.com/abdelrahmannasr/yadflow/commit/3bf115ba9df54512bc4c33d2e015b7041dadecc9))
* yad guide and yad next propose the first setup epic once the Foundation has passed ([#702](https://github.com/abdelrahmannasr/yadflow/issues/702)) ([6a5eedf](https://github.com/abdelrahmannasr/yadflow/commit/6a5eedf07ecb3eb10322f9010720a3c12e2a5219))
* yad repo features lists each connected repo's feature boundaries with their size ([#705](https://github.com/abdelrahmannasr/yadflow/issues/705)) ([50cf9c1](https://github.com/abdelrahmannasr/yadflow/commit/50cf9c126a6b505afdcb42b2e7dd76e2daf17492))


### Performance Improvements

* read the range once in epic-open and reconcile-debt-check, and look up each story's Product once ([#690](https://github.com/abdelrahmannasr/yadflow/issues/690)) ([a4d7bc9](https://github.com/abdelrahmannasr/yadflow/commit/a4d7bc9e50e47ccc594d44a7de2b34d32d9d9840))
* read the range once in lineage-check, and look up each story's Product once ([#687](https://github.com/abdelrahmannasr/yadflow/issues/687)) ([2ce3261](https://github.com/abdelrahmannasr/yadflow/commit/2ce326189f3ad5992fea51ca78bdcc5c3c721bce))

# [4.14.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.13.0...v4.14.0) (2026-11-22)


### Bug Fixes

* hold each skill description to 300 characters and count 42 skills ([#651](https://github.com/abdelrahmannasr/yadflow/issues/651)) ([7c79b55](https://github.com/abdelrahmannasr/yadflow/commit/7c79b55008d596b5191d5847f5a55ccfda291629))
* shorten the Build skill descriptions ([#647](https://github.com/abdelrahmannasr/yadflow/issues/647)) ([f140760](https://github.com/abdelrahmannasr/yadflow/commit/f140760570f287a78408c8678133eb04089f8131))
* shorten the connector skill descriptions ([#648](https://github.com/abdelrahmannasr/yadflow/issues/648)) ([9c08e50](https://github.com/abdelrahmannasr/yadflow/commit/9c08e50b20d6a2342654a68491a16d23910be0e2))
* shorten the remaining skill descriptions ([#650](https://github.com/abdelrahmannasr/yadflow/issues/650)) ([e9c9b40](https://github.com/abdelrahmannasr/yadflow/commit/e9c9b40ba206ee1a398a36548327415e55597350))
* shorten the report and docs skill descriptions ([#649](https://github.com/abdelrahmannasr/yadflow/issues/649)) ([fe4db62](https://github.com/abdelrahmannasr/yadflow/commit/fe4db623a63962e7dbb7657779e7221aa8ddd62d))
* shorten the Shape skill descriptions ([#646](https://github.com/abdelrahmannasr/yadflow/issues/646)) ([7cde9e1](https://github.com/abdelrahmannasr/yadflow/commit/7cde9e17f968d86d6b7e56c0b424f1baf7e0c6e1))


### Features

* mark each recommended skill in yad guide installed or not, and show the Build steps' picks ([#644](https://github.com/abdelrahmannasr/yadflow/issues/644)) ([d6fde43](https://github.com/abdelrahmannasr/yadflow/commit/d6fde43fe562861c32c878f5906cd33276562518))
* recommend mattpocock-skills:diagnosing-bugs for the checks step ([#643](https://github.com/abdelrahmannasr/yadflow/issues/643)) ([3e14b5b](https://github.com/abdelrahmannasr/yadflow/commit/3e14b5b19cddefbdc479a2cb7148e529b9f87a4b))
* say in each skill that it needs the yad CLI: the block's source and script ([#244](https://github.com/abdelrahmannasr/yadflow/issues/244)) ([#654](https://github.com/abdelrahmannasr/yadflow/issues/654)) ([fbaee97](https://github.com/abdelrahmannasr/yadflow/commit/fbaee970c9ce05ce0af8d0723cf8127f86e2964a))
* write the failing test first when no TDD skill is bound, and offer only installed picks ([#645](https://github.com/abdelrahmannasr/yadflow/issues/645)) ([e22e83e](https://github.com/abdelrahmannasr/yadflow/commit/e22e83ef382604196c5dbffb590f28dbf6e98989))
* write the yad-cli block into every skill that runs yad, and hold it there ([#244](https://github.com/abdelrahmannasr/yadflow/issues/244)) ([#655](https://github.com/abdelrahmannasr/yadflow/issues/655)) ([38831f1](https://github.com/abdelrahmannasr/yadflow/commit/38831f103b6decf55b140b2e377f1c49cca6882f))

# [4.13.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.12.0...v4.13.0) (2026-11-21)


### Bug Fixes

* check direct pushes to the declared trunk in the update guard ([#609](https://github.com/abdelrahmannasr/yadflow/issues/609)) ([d3f2906](https://github.com/abdelrahmannasr/yadflow/commit/d3f29067d0b119726b4e6a99954edc534314a9e4))
* check every migrate apply read and write from the Product's own folder ([#638](https://github.com/abdelrahmannasr/yadflow/issues/638)) ([d42f7a0](https://github.com/abdelrahmannasr/yadflow/commit/d42f7a04d17be97e5de9ed914b66c41969781d1a))
* check every registered repo folder before running git or writing there ([#588](https://github.com/abdelrahmannasr/yadflow/issues/588)) ([66172ec](https://github.com/abdelrahmannasr/yadflow/commit/66172ecf98e01af44a843029733f44ef1512a101))
* check registered repo folders before yad build and yad worktree run git ([#593](https://github.com/abdelrahmannasr/yadflow/issues/593)) ([c59ee92](https://github.com/abdelrahmannasr/yadflow/commit/c59ee926ed9ccc5b93d3fca105a83931fe9f91f2))
* check the branch before gate reopen, gate repair and repo refresh write ([#639](https://github.com/abdelrahmannasr/yadflow/issues/639)) ([38ab421](https://github.com/abdelrahmannasr/yadflow/commit/38ab4217dca101060c4f70df33867da5fbb64934))
* check what yad's own commits change before pushing them to the trunk ([#631](https://github.com/abdelrahmannasr/yadflow/issues/631)) ([96a3b3a](https://github.com/abdelrahmannasr/yadflow/commit/96a3b3a5a0cb98f57bd749e3f6cd8d199de7f340))
* clean Product-file text before yad prints it ([#591](https://github.com/abdelrahmannasr/yadflow/issues/591)) ([2871508](https://github.com/abdelrahmannasr/yadflow/commit/28715085500a349eeceab26709f552494b03adef))
* **cli:** make yad update --dry-run a preview instead of a real update ([#613](https://github.com/abdelrahmannasr/yadflow/issues/613)) ([c50fd7f](https://github.com/abdelrahmannasr/yadflow/commit/c50fd7f8b5ab8767a4f8aab44809f3e51c20c05e))
* close the gaps left after the default-branch push recheck ([#635](https://github.com/abdelrahmannasr/yadflow/issues/635)) ([13f797f](https://github.com/abdelrahmannasr/yadflow/commit/13f797f5ed657ffa47b63ff9633a88902a99bb3e))
* create missing domain labels before opening the review PR ([#589](https://github.com/abdelrahmannasr/yadflow/issues/589)) ([d5603e5](https://github.com/abdelrahmannasr/yadflow/commit/d5603e5d52e1c577fd5bcdeb30768503addfa2ad))
* **docs:** review round 1 — no write through a link at src, a refresh keeps its own answer (E186) ([fb342fa](https://github.com/abdelrahmannasr/yadflow/commit/fb342fa218663898f20d00859f072be872534d0f))
* **docs:** review round 1 — the dark look as drawn, readable tints, an agent never drops a variable (E186) ([e875f1a](https://github.com/abdelrahmannasr/yadflow/commit/e875f1ac4c9464501a404786cef192d66f60cdcb)), closes [#10b981](https://github.com/abdelrahmannasr/yadflow/issues/10b981) [#f59e0b](https://github.com/abdelrahmannasr/yadflow/issues/f59e0b)
* **docs:** review round 2 — pale labels read again, every text colour goes through readable() (E186) ([2475abf](https://github.com/abdelrahmannasr/yadflow/commit/2475abf27dd2047e3d5ec1dc7d5addf509d75e87)), closes [#e2e8f0](https://github.com/abdelrahmannasr/yadflow/issues/e2e8f0)
* **docs:** review round 2 — the fingerprint's version is tested, clearer refusals and row errors (E186) ([86a20b6](https://github.com/abdelrahmannasr/yadflow/commit/86a20b6ccb02f0adb83d87b99a9f6e83d72783b9))
* **docs:** review round 3 — refusals name the real cause, and each is tested (E186) ([227ef20](https://github.com/abdelrahmannasr/yadflow/commit/227ef200052848061e41e081098dc7eba14d714a))
* **docs:** review round 4 — a refused brand's advice reaches the JSON row (E186) ([2473c72](https://github.com/abdelrahmannasr/yadflow/commit/2473c7263bcf3358ab9dcb6f96eeb2772ef2dca1))
* drop a trailing # comment when yad reads a frontmatter value ([#630](https://github.com/abdelrahmannasr/yadflow/issues/630)) ([1912e85](https://github.com/abdelrahmannasr/yadflow/commit/1912e85cfde53b072486d4a3eadf1e119fc47b06))
* follow a parent's pointer lock when threading a change ([#612](https://github.com/abdelrahmannasr/yadflow/issues/612)) ([b9d77e1](https://github.com/abdelrahmannasr/yadflow/commit/b9d77e16278182f5b580cd9e939b206ddcac53c7))
* have the contract gate follow a pointer lock over every hop ([#629](https://github.com/abdelrahmannasr/yadflow/issues/629)) ([4341a5c](https://github.com/abdelrahmannasr/yadflow/commit/4341a5c064fc229aff7d74592fa9da3e690f130a))
* have the gate sync follow YAD_TRUNK when it is set ([#628](https://github.com/abdelrahmannasr/yadflow/issues/628)) ([f1b8f33](https://github.com/abdelrahmannasr/yadflow/commit/f1b8f33fcaab13cbd6dfd791afb67f6f5ea615f3))
* keep control characters out of the risk-map file and the names setup and init print ([#615](https://github.com/abdelrahmannasr/yadflow/issues/615)) ([044d3b4](https://github.com/abdelrahmannasr/yadflow/commit/044d3b409a88071f840139be448fd660ac60d41e))
* let links, the accent and the progress map follow the brand ([#582](https://github.com/abdelrahmannasr/yadflow/issues/582)) ([96dbd05](https://github.com/abdelrahmannasr/yadflow/commit/96dbd05cc3307f58904957bc827f356e2619feff))
* name the folder and the command when the update's PR/MR does not open ([#580](https://github.com/abdelrahmannasr/yadflow/issues/580)) ([a02a12b](https://github.com/abdelrahmannasr/yadflow/commit/a02a12b317d5c47ddcb0c54a45b92f31e80d77c4))
* read a contract lock in the CI gate the way yad doctor does ([#636](https://github.com/abdelrahmannasr/yadflow/issues/636)) ([4a1c68f](https://github.com/abdelrahmannasr/yadflow/commit/4a1c68ffe824e948320036940a7f31e8c28b0225))
* read committed CI and gate files only as plain files ([#622](https://github.com/abdelrahmannasr/yadflow/issues/622)) ([bc6c37e](https://github.com/abdelrahmannasr/yadflow/commit/bc6c37e6fcbc242eb6c606dcbf1ec54e53099841))
* read migrate, IDE settings and local-setup files only as plain files ([#596](https://github.com/abdelrahmannasr/yadflow/issues/596)) ([2feb83d](https://github.com/abdelrahmannasr/yadflow/commit/2feb83d773ed48d028b7f2b1be0b7e4f3e6a926f))
* read the Product's default branch in local checks when the base has no Product record ([#614](https://github.com/abdelrahmannasr/yadflow/issues/614)) ([710723b](https://github.com/abdelrahmannasr/yadflow/commit/710723b2f73baf9ceebd1c207600311b7c18f69f))
* read the Product's state files only as plain files ([#594](https://github.com/abdelrahmannasr/yadflow/issues/594)) ([85fe2a2](https://github.com/abdelrahmannasr/yadflow/commit/85fe2a2458b96806dc8cc98e317ed1083b805774))
* record every task of a grouped PR in build sync ([#587](https://github.com/abdelrahmannasr/yadflow/issues/587)) ([b51ed71](https://github.com/abdelrahmannasr/yadflow/commit/b51ed71986dead302f8d6845c955dd6e50e9b629))
* record in a later build sync the grouped tasks an earlier one missed ([#616](https://github.com/abdelrahmannasr/yadflow/issues/616)) ([0adc1aa](https://github.com/abdelrahmannasr/yadflow/commit/0adc1aaab2969cb37a117f330a9b9d9890535d74))
* redo an unsigned merge to decide whether it adds its own change ([#611](https://github.com/abdelrahmannasr/yadflow/issues/611)) ([23585ff](https://github.com/abdelrahmannasr/yadflow/commit/23585ffe46d0e7629ff7a69d72b05fc3a0c1c2ca))
* refuse a delete through a linked folder ([#637](https://github.com/abdelrahmannasr/yadflow/issues/637)) ([cf41e71](https://github.com/abdelrahmannasr/yadflow/commit/cf41e71bb2fbf804a55c0ec95a8adc0f62e5a6eb))
* refuse a linked folder in every yad write ([#627](https://github.com/abdelrahmannasr/yadflow/issues/627)) ([e44e061](https://github.com/abdelrahmannasr/yadflow/commit/e44e06153135ef658f94e0b2be7739ec94506898))
* refuse a linked folder in rmTree and count its calls in the delete guard ([#641](https://github.com/abdelrahmannasr/yadflow/issues/641)) ([6945247](https://github.com/abdelrahmannasr/yadflow/commit/6945247e2350615cdf549f0eee214582d5bca7cb))
* refuse a Product file larger than 64 MiB before reading it ([#617](https://github.com/abdelrahmannasr/yadflow/issues/617)) ([e891db6](https://github.com/abdelrahmannasr/yadflow/commit/e891db67f39147d17efdaf7e3a8a13037eff8ce1))
* refuse a Product file under a linked folder ([#620](https://github.com/abdelrahmannasr/yadflow/issues/620)) ([2e519b4](https://github.com/abdelrahmannasr/yadflow/commit/2e519b4a2487631ea152950c1e400be51f65c54d))
* refuse linked Product JSON files and run repomix outside the repo ([#590](https://github.com/abdelrahmannasr/yadflow/issues/590)) ([20739b9](https://github.com/abdelrahmannasr/yadflow/commit/20739b98bf3f50d94ca43b5eefd57e14232feed7))
* run husky's git hooks in a new yad worktree, or say they will not run ([#626](https://github.com/abdelrahmannasr/yadflow/issues/626)) ([4d7249b](https://github.com/abdelrahmannasr/yadflow/commit/4d7249bbd7fd8a14e285abfeaacbb9ab0b46e0ee))
* save Build state from a plain detached Product worktree at the default branch ([#610](https://github.com/abdelrahmannasr/yadflow/issues/610)) ([be24ed6](https://github.com/abdelrahmannasr/yadflow/commit/be24ed61058c825535c5daefb2d67a9333c10834))
* skip the spec-link warning on commit types the gate exempts ([#579](https://github.com/abdelrahmannasr/yadflow/issues/579)) ([d1bb75a](https://github.com/abdelrahmannasr/yadflow/commit/d1bb75a7cc3bbf166eea65906cf8c5fe11bdd371))
* write the code-map pack and brain files through the link-safe helper ([#634](https://github.com/abdelrahmannasr/yadflow/issues/634)) ([dda3f48](https://github.com/abdelrahmannasr/yadflow/commit/dda3f4802563261444414e75f74c89d088be7fb9))


### Features

* add yad backfill promote ([#624](https://github.com/abdelrahmannasr/yadflow/issues/624)) ([b27cda1](https://github.com/abdelrahmannasr/yadflow/commit/b27cda1822f0cabe540a32e2fae98a5206e01169))
* add yad repo pack, and have the skills pack with it ([#595](https://github.com/abdelrahmannasr/yadflow/issues/595)) ([c9840e0](https://github.com/abdelrahmannasr/yadflow/commit/c9840e0f27dd701817af3254aec3c1b64d551dfe))
* add yad story retire ([#640](https://github.com/abdelrahmannasr/yadflow/issues/640)) ([cd4fd05](https://github.com/abdelrahmannasr/yadflow/commit/cd4fd05f024db68b70a498526f0d4999d49590fb))
* **checks:** exempt docs commits from the story-linking gates ([#575](https://github.com/abdelrahmannasr/yadflow/issues/575)) ([081439e](https://github.com/abdelrahmannasr/yadflow/commit/081439e0f702bcf016f68f1ca3bf86f556aadf96))
* describe every commit of a branch in the PR title and summary, and fill the rollback plan ([#586](https://github.com/abdelrahmannasr/yadflow/issues/586)) ([942064a](https://github.com/abdelrahmannasr/yadflow/commit/942064a8cb7de6a7ed36cc7c4c5ba61cabf9a6b2))
* **docs:** doc template 0.0.7 — the light look is tested and the theme map themes both looks (E186) ([b25bbf9](https://github.com/abdelrahmannasr/yadflow/commit/b25bbf9587d4c5eddfd95f8d591bb15e15dc6b4d))
* **docs:** the doc template has a light look, and every colour and font is a variable (E186) ([d79f859](https://github.com/abdelrahmannasr/yadflow/commit/d79f859323a1c0225b9d0018f75eec575409fb05))
* **docs:** the doc template keeps a place for the Product's brand (E186) ([73acc47](https://github.com/abdelrahmannasr/yadflow/commit/73acc47d1d86be9cbdacb963bdfe3cd51c38c6ed))
* **docs:** the doc template's components take their colours from the page, so the light look reaches them (E186) ([005b0ef](https://github.com/abdelrahmannasr/yadflow/commit/005b0efa21bcd98ef0bf10c47a59f4cfb80355db))
* **docs:** yad docs brand — a generated doc site wears the Product's brand (E186) ([2a9c849](https://github.com/abdelrahmannasr/yadflow/commit/2a9c849fefc280058fc39de03000bc814f37801b))
* let a defect or hotfix off a stub take the chore lane ([#623](https://github.com/abdelrahmannasr/yadflow/issues/623)) ([3ddeeda](https://github.com/abdelrahmannasr/yadflow/commit/3ddeedaa35647c1330633293fde5978606a89901))
* suggest missing brand colours from the palette with Impeccable ([#581](https://github.com/abdelrahmannasr/yadflow/issues/581)) ([6bf3f1e](https://github.com/abdelrahmannasr/yadflow/commit/6bf3f1e46d4cb96a7348751939c0af4be1838fa4))

# [4.12.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.11.0...v4.12.0) (2026-11-15)


### Bug Fixes

* **brand:** review round 1 — linear-time reading, a source path inside the Product, safe terminal text (E184, [#553](https://github.com/abdelrahmannasr/yadflow/issues/553)) ([6aff2ea](https://github.com/abdelrahmannasr/yadflow/commit/6aff2eafdf065688067236572f24f34bf630f520))
* **brand:** review round 2 — the dark block read inside itself; primary checked as link text (E184, [#553](https://github.com/abdelrahmannasr/yadflow/issues/553)) ([c67e888](https://github.com/abdelrahmannasr/yadflow/commit/c67e888fcc943b95fa6afef519959db54abafe9e)), closes [#9466f8](https://github.com/abdelrahmannasr/yadflow/issues/9466f8)
* **brand:** review round 3 — DESIGN.md's CSS read as rules in one pass (E184, [#553](https://github.com/abdelrahmannasr/yadflow/issues/553)) ([3a363d9](https://github.com/abdelrahmannasr/yadflow/commit/3a363d9257b1758a56bb0d22f6b7e0d9010dea69))
* **brand:** review round 4 — markdown prose, fences and html.dark read right (E184, [#553](https://github.com/abdelrahmannasr/yadflow/issues/553)) ([cac56be](https://github.com/abdelrahmannasr/yadflow/commit/cac56be6846c70dc34819ecead9d3beab4f22dff))
* **brand:** review round 5 — :not(.dark) is light; a /* in prose is not a comment (E184, [#553](https://github.com/abdelrahmannasr/yadflow/issues/553)) ([034c995](https://github.com/abdelrahmannasr/yadflow/commit/034c995689ad0c40f4d3859b71ba43d4c4aad56f))
* **brand:** review round 6 — a comment after a brace is a comment; nested :not() (E184, [#553](https://github.com/abdelrahmannasr/yadflow/issues/553)) ([a390ddc](https://github.com/abdelrahmannasr/yadflow/commit/a390ddc309554b910045cf09d276b3c9559fbe5b))
* **brand:** review round 7 — a fenced DESIGN.md is read only inside its CSS fences (E184, [#553](https://github.com/abdelrahmannasr/yadflow/issues/553)) ([fb908f8](https://github.com/abdelrahmannasr/yadflow/commit/fb908f8a3a022332b0e6defb567517e83ccbfa66))
* **brand:** review round 8 — fences read as CommonMark does, each on its own (E184, [#553](https://github.com/abdelrahmannasr/yadflow/issues/553)) ([5e5d989](https://github.com/abdelrahmannasr/yadflow/commit/5e5d989a7388d8ebf8a76ac41f0e791bea22b8a0))
* **brand:** review round 9 — the light look is the first :root rule with colours (E184, [#553](https://github.com/abdelrahmannasr/yadflow/issues/553)) ([0ee5f21](https://github.com/abdelrahmannasr/yadflow/commit/0ee5f21dbc01b54a3c2646a3a005e509062a6ad5))
* **local-setup:** CodeQL — refuse `--!>` too, and the version test builds no regex ([1cb4c65](https://github.com/abdelrahmannasr/yadflow/commit/1cb4c65b4de54fb34b76f102d297d360687542bf))
* **local-setup:** review round 1 — nothing hidden, the view as text, add writes only the team list (E185, part 3) ([558b46a](https://github.com/abdelrahmannasr/yadflow/commit/558b46a59a991f609307939c07db4a77b5aecf30))
* **local-setup:** review round 1 — the agent sees every command first, upkeep is not only an update, done and skip start no gh they do not need (E185) ([175ba90](https://github.com/abdelrahmannasr/yadflow/commit/175ba908cd56072b8b767603395d2f0b7593328d))
* **local-setup:** review round 1 — the notice runs yad's own copy in git's folder, never the Product's file (E185, part 4) ([ffaf7f9](https://github.com/abdelrahmannasr/yadflow/commit/ffaf7f90e9901ae9505f85e673c4f1451ebf1212))
* **local-setup:** review round 1 — vetted only by hash, markers refused, commands shown exactly (E185) ([936aeac](https://github.com/abdelrahmannasr/yadflow/commit/936aeac0549602624a294a8bca3ee3307c46930b))
* **local-setup:** review round 2 — a person step's commands are the person's, upkeep hands over person steps, done and skip run no extra checks (E185) ([fc1dea6](https://github.com/abdelrahmannasr/yadflow/commit/fc1dea64db806f9cbbaee073bbfcc6e37f5139fb))
* **local-setup:** review round 2 — nested secrets found, toolbox files read as before, the invite is update's (E185, part 3) ([03b9a1d](https://github.com/abdelrahmannasr/yadflow/commit/03b9a1d45f70a148a2462ae3acb004044fdf7e7d))
* **local-setup:** review round 2 — the notice in a linked worktree, a hand-wired hook, off removes any copy (E185, part 4) ([6d36755](https://github.com/abdelrahmannasr/yadflow/commit/6d367554cb1169c9056fe2a279de644eb5178fdf))
* **local-setup:** review round 2 — version skew, the view's PR rule, invisible characters (E185) ([8f1007f](https://github.com/abdelrahmannasr/yadflow/commit/8f1007f38bda4cb77a159fda3a48dfcd875cbd69))
* **local-setup:** review round 3 — --api-key= found again, every bit of HTML in the view escaped (E185, part 3) ([be6da2f](https://github.com/abdelrahmannasr/yadflow/commit/be6da2f7908b693e95e06323adada50f0ffcc80f))
* **local-setup:** review round 3 — "not vetted" never softened, no lowered CLI version (E185) ([5b724ef](https://github.com/abdelrahmannasr/yadflow/commit/5b724ef1e313512c6deee26ce04b1f296b7d06b3))
* **local-setup:** review round 3 — a husky hook with yad's line is wired; only a real line counts (E185, part 4) ([f1180a9](https://github.com/abdelrahmannasr/yadflow/commit/f1180a9db2d0e730d96364fd4498a81c963aacd7))
* **local-setup:** review round 4 — a hand-wired hook is read where git runs it (E185, part 4) ([0772ec1](https://github.com/abdelrahmannasr/yadflow/commit/0772ec19134c46113099c7c3a1b7d145a4c9e51e))
* **local-setup:** review round 4 — a quoted value is read whole; an empty value is not a secret (E185, part 3) ([47b7ff4](https://github.com/abdelrahmannasr/yadflow/commit/47b7ff4a1a03aa4dd381c850748c6f857950437d))
* **local-setup:** review round 4 — the machine section names unvetted steps, plain spaces only (E185) ([2006cdd](https://github.com/abdelrahmannasr/yadflow/commit/2006cddc402e6f1862e743979307a21c2ed1db5a))
* **local-setup:** review round 5 — a hook file with any carriage return is not wired (E185, part 4) ([9728616](https://github.com/abdelrahmannasr/yadflow/commit/9728616a35132a0f104999bb5e76d46957ded3b7))
* **local-setup:** review round 5 — a prompt's closing quote opens nothing; a quoted & value is a secret (E185, part 3) ([fc38d5e](https://github.com/abdelrahmannasr/yadflow/commit/fc38d5ecfef711506ed7044a3f98e22dcfbc99d2))
* **local-setup:** review round 5 — the unvetted bucket named directly, tested, and in --json (E185) ([3b9f36b](https://github.com/abdelrahmannasr/yadflow/commit/3b9f36bafe01b113a3bad32de36bcd853433b568))
* **local-setup:** review round 6 — a prompt before ; is not a secret, nor a bare query flag (E185, part 3) ([6a32b28](https://github.com/abdelrahmannasr/yadflow/commit/6a32b2878fc495d8000fe46892f1556900dae141))
* **local-setup:** review round 7 — a quoted value that starts with ; is a secret again (E185, part 3) ([b4cecd4](https://github.com/abdelrahmannasr/yadflow/commit/b4cecd4499fc5689e6ae52f9a50e8f3095cb0664))
* **local-setup:** review round 8 — a prompt with no space after ; or && is not a secret (E185, part 3) ([84d4256](https://github.com/abdelrahmannasr/yadflow/commit/84d4256e818eb2787eb42d24e35d50a090fcc970))
* **update:** a shared file the Product gitignores gets no row asking to commit it ([#555](https://github.com/abdelrahmannasr/yadflow/issues/555)) ([7a26f0f](https://github.com/abdelrahmannasr/yadflow/commit/7a26f0f495d47d9c2b876a1c6ce1ab45a02d0fc1))
* **update:** review round 1 — only a committed ignore rule is the team's; each shared file names what was left out ([#555](https://github.com/abdelrahmannasr/yadflow/issues/555)) ([1bc0b7b](https://github.com/abdelrahmannasr/yadflow/commit/1bc0b7b3747b2b348319a3a9cebcbb86de315ea6))
* **update:** review round 2 — the team's rule is a line the committed ignore file holds ([#555](https://github.com/abdelrahmannasr/yadflow/issues/555)) ([38795e9](https://github.com/abdelrahmannasr/yadflow/commit/38795e9c7c4e3a4c04fa2c71f7e8b85f45793624))
* **update:** review round 3 — the committed ignore file is read as git reads it ([#555](https://github.com/abdelrahmannasr/yadflow/issues/555)) ([b315bc0](https://github.com/abdelrahmannasr/yadflow/commit/b315bc00e14ece84700588fae822addf0804bc79))
* **update:** review round 4 — an ignore file's lines read by one helper that trims as git does ([#555](https://github.com/abdelrahmannasr/yadflow/issues/555)) ([989bcd6](https://github.com/abdelrahmannasr/yadflow/commit/989bcd63cedd3d2386ed4550f31d50f7104933b5))


### Features

* **brand:** every page yad makes wears the Product's brand (E184, [#553](https://github.com/abdelrahmannasr/yadflow/issues/553)) ([924dd18](https://github.com/abdelrahmannasr/yadflow/commit/924dd184399e4b6580285e0b61857753048ed643))
* **doctor:** the local setup notice after a pull, in this clone (E185, part 4) ([d9cb264](https://github.com/abdelrahmannasr/yadflow/commit/d9cb264e2cf75087307163f8758e25760d3fa151))
* **doctor:** the local setup steps waiting on this machine, and a record it cannot read (E185, part 2) ([0043520](https://github.com/abdelrahmannasr/yadflow/commit/0043520b8aaef00a56053c13c87ab803996122e0))
* **guide:** local setup steps waiting for this machine ride the upkeep, and the local-setup rule (E185, part 2) ([eef939c](https://github.com/abdelrahmannasr/yadflow/commit/eef939ca18c54a14d66dd524f61cf10576e47712))
* **local-setup:** a one-line notice after a pull brings new local setup steps (E185, part 4) ([84b9860](https://github.com/abdelrahmannasr/yadflow/commit/84b9860b05964ecb4c11a59a0f6c168de3861806))
* **local-setup:** a step stays readable, and text that holds a secret is found (E185, part 3) ([5acc495](https://github.com/abdelrahmannasr/yadflow/commit/5acc4955550dbb23343c363b06fa6fd5cb3a71ea))
* **local-setup:** the agent proposes the project's own steps; the machine section says how to add them (E185, part 3) ([5fd8742](https://github.com/abdelrahmannasr/yadflow/commit/5fd8742682f4e7fa3c1b5f895b9bbfd330906048))
* **local-setup:** the local setup script and yad local-setup list (E185) ([97715bb](https://github.com/abdelrahmannasr/yadflow/commit/97715bbf92653e191b2f408750859ef7b0888eea))
* **local-setup:** this machine's record, and yad local-setup done and skip (E185, part 2) ([ce9226b](https://github.com/abdelrahmannasr/yadflow/commit/ce9226ba056021ac46120f7f21448bcdcae51eca))
* **local-setup:** yad local-setup add and remove, for the team's own steps (E185, part 3) ([c745184](https://github.com/abdelrahmannasr/yadflow/commit/c7451846cfc208da184ed7445e00fe9c2246e3f4))

# [4.11.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.10.0...v4.11.0) (2026-11-14)


### Bug Fixes

* **agent-guard:** a reading stopped by the deadline says it took too long ([#542](https://github.com/abdelrahmannasr/yadflow/issues/542)) ([aac2c5f](https://github.com/abdelrahmannasr/yadflow/commit/aac2c5fd520f772c1920253f226281df1cd8f647)), closes [#492](https://github.com/abdelrahmannasr/yadflow/issues/492) [#535](https://github.com/abdelrahmannasr/yadflow/issues/535) [#535](https://github.com/abdelrahmannasr/yadflow/issues/535)
* **agent-guard:** judge text that reaches a shell: process substitutions, known $(…) output, files written then run ([#498](https://github.com/abdelrahmannasr/yadflow/issues/498), rows 1, 2, 8) ([#519](https://github.com/abdelrahmannasr/yadflow/issues/519)) ([37d9ea3](https://github.com/abdelrahmannasr/yadflow/commit/37d9ea3c6ebd504ff59542e547adf0193c1c6545)), closes [#518](https://github.com/abdelrahmannasr/yadflow/issues/518) [#518](https://github.com/abdelrahmannasr/yadflow/issues/518)
* **agent-guard:** read a line by each shell's $(…) end rule, and bash's brace rule ([#498](https://github.com/abdelrahmannasr/yadflow/issues/498), rows 3–7) ([#517](https://github.com/abdelrahmannasr/yadflow/issues/517)) ([69b2c5b](https://github.com/abdelrahmannasr/yadflow/commit/69b2c5bf2d3dd54e904e6aa1a70b8f134ad71d08)), closes [#516](https://github.com/abdelrahmannasr/yadflow/issues/516)
* **agent-guard:** read text printed with no newline as run on into what is printed next ([#518](https://github.com/abdelrahmannasr/yadflow/issues/518)) ([fa93d0e](https://github.com/abdelrahmannasr/yadflow/commit/fa93d0ef431b6d357deba0f2ed8828e470b7fba8))
* **agent-guard:** read the rarer places bash 3.2 and zsh end a $(…) ([#516](https://github.com/abdelrahmannasr/yadflow/issues/516)) ([35fef40](https://github.com/abdelrahmannasr/yadflow/commit/35fef408947d6445baef19263735e031997d935d))
* **agent-guard:** read the word after >& and <& as bash 3.2 and zsh do, and zsh's >! ([#518](https://github.com/abdelrahmannasr/yadflow/issues/518)) ([f399957](https://github.com/abdelrahmannasr/yadflow/commit/f399957258ab6d521322c7f4f7c53d24f37cf230))
* **agent-guard:** review 1 — a group record never changes main's write list ([#532](https://github.com/abdelrahmannasr/yadflow/issues/532)) ([12f940b](https://github.com/abdelrahmannasr/yadflow/commit/12f940b52ff02a2d6a7d196a22e96a1771ebe89e))
* **agent-guard:** review 1 — main's case-word bound kept; the rarer readings run once per text ([#516](https://github.com/abdelrahmannasr/yadflow/issues/516)) ([4a92879](https://github.com/abdelrahmannasr/yadflow/commit/4a92879f5b7156a3ee4fa12d8d3c80b159c55810))
* **agent-guard:** review 1 — readings with no newline are kept apart from those paired by place; the mark passes through tee, cat and filters ([#518](https://github.com/abdelrahmannasr/yadflow/issues/518)) ([cd899ee](https://github.com/abdelrahmannasr/yadflow/commit/cd899ee9c9cd83676d5c22fb01419fe6729511f5))
* **agent-guard:** review 1 — the output pass reads the twins of each gap ([#532](https://github.com/abdelrahmannasr/yadflow/issues/532)) ([b7d98a3](https://github.com/abdelrahmannasr/yadflow/commit/b7d98a35dc2b0561dfac801c6aebbfddf613c5ea))
* **agent-guard:** review 1 — the output pass refuses no line main allows for its own reasons ([#532](https://github.com/abdelrahmannasr/yadflow/issues/532)) ([db7de77](https://github.com/abdelrahmannasr/yadflow/commit/db7de77f8f68461579d4ae5c23828414a88acb04))
* **agent-guard:** review 1 — the shells' redirect readings are their own dimension, crossed with every $(…) end rule ([#518](https://github.com/abdelrahmannasr/yadflow/issues/518)) ([de0af0a](https://github.com/abdelrahmannasr/yadflow/commit/de0af0abc4685e71f21e6e1413182cf7febd9650))
* **agent-guard:** review 2 — a `#` at the case-word bound ends the loop; the rarer readings keep the `)#` reading ([#516](https://github.com/abdelrahmannasr/yadflow/issues/516)) ([f8af846](https://github.com/abdelrahmannasr/yadflow/commit/f8af84692de032c626bd0b27d53ad0acde1fe432))
* **agent-guard:** review 2 — a word's spellings kept apart stay apart through substituted, printedOf and here-strings ([#518](https://github.com/abdelrahmannasr/yadflow/issues/518)) ([9f3fe37](https://github.com/abdelrahmannasr/yadflow/commit/9f3fe37116e0eac287a7983480b7d3d15df667b3))
* **agent-guard:** review 2 — close the holes the round-1 output fixes opened ([#532](https://github.com/abdelrahmannasr/yadflow/issues/532)) ([21c9b52](https://github.com/abdelrahmannasr/yadflow/commit/21c9b52c711680966bb37dce2062859d390968a7))
* **agent-guard:** review 2 — what a $(…) prints is read by each shell's redirect reading; a nested $(…) keeps its reading's shell ([#518](https://github.com/abdelrahmannasr/yadflow/issues/518)) ([779adad](https://github.com/abdelrahmannasr/yadflow/commit/779adad8e198c65f1163b61499262e21da91f954))
* **agent-guard:** review 3 — a shell passes its stdin on, missed groups keep their output, nests are bounded ([#532](https://github.com/abdelrahmannasr/yadflow/issues/532)) ([e671f95](https://github.com/abdelrahmannasr/yadflow/commit/e671f958e19341539d2fa252b0b60f618b2e66b2))
* **agent-guard:** review 3 — the rarer readings keep the `|#` reading too; a never-ending heredoc's text is kept once ([#516](https://github.com/abdelrahmannasr/yadflow/issues/516)) ([d381d3f](https://github.com/abdelrahmannasr/yadflow/commit/d381d3f43ba7b4819a7a576d0f930cd483ccb097))
* **agent-guard:** review 4 — closed groups are read once, and a one-word `if` in a case may be a block ([#532](https://github.com/abdelrahmannasr/yadflow/issues/532)) ([17e5b81](https://github.com/abdelrahmannasr/yadflow/commit/17e5b81f2049dc557eed6f40afb76cf19a1ce30a))
* **agent-guard:** review 5 — a fold reads back to the group a block overlaps; a pattern stands only straight inside a case ([#532](https://github.com/abdelrahmannasr/yadflow/issues/532)) ([414e147](https://github.com/abdelrahmannasr/yadflow/commit/414e1478fa131a766d709e045bc72a3cb3afa5a4))
* **brain:** CI — the test runner passes git's ENOBUFS; no 'hub' in a comment ([7c47234](https://github.com/abdelrahmannasr/yadflow/commit/7c47234e8e3d86e97fe564caf72775c9b1cfb81b))
* **brain:** CodeQL — cut the served script tags by markers, not an HTML pattern (E177) ([e09137f](https://github.com/abdelrahmannasr/yadflow/commit/e09137f871d946839531c35261ff2e9d830078d2))
* **brain:** E179 review 1 — --repo limits the file; the skills read a moved repo as behind ([efb9cb5](https://github.com/abdelrahmannasr/yadflow/commit/efb9cb51cd1bfca9cbea001f6220fb9fb1dc7a8a))
* **brain:** E179 review 2 — the stories question has a place; the light spec is judged again ([8842784](https://github.com/abdelrahmannasr/yadflow/commit/8842784880c400edf741eae0c1bc0f7868452233))
* **brain:** E179 review 3 — an added file that ends the light spec is asked about first ([f1b6605](https://github.com/abdelrahmannasr/yadflow/commit/f1b6605a92f6ad207c57389bd1dfe9cb9f0647e4))
* **brain:** E179 review 4 — a contract file ends the light spec; a high-risk one is a choice ([b200a09](https://github.com/abdelrahmannasr/yadflow/commit/b200a09a586bb54f7b536af60cc23d9e35966316)), closes [hi#risk](https://github.com/hi/issues/risk) [hi#risk](https://github.com/hi/issues/risk)
* **brain:** E179 review 5 — a contract file never leaves a light spec on record ([0af058b](https://github.com/abdelrahmannasr/yadflow/commit/0af058b9d4a4fd1245414be109cb1a1a43c8b655)), closes [hi#risk](https://github.com/hi/issues/risk)
* **brain:** labels follow the page theme, light on the dark one (E177 view) ([44f000f](https://github.com/abdelrahmannasr/yadflow/commit/44f000f51c703a33572984ab3d6acef06ee89ca9))
* **brain:** review — a held node keeps its heat; at most 60 neighbours named ([36bd6e6](https://github.com/abdelrahmannasr/yadflow/commit/36bd6e6b86981b6c661338b1ed1deed5f682b744))
* **brain:** review — a theme switch keeps the camera, labels stay put on hover ([b06b0cb](https://github.com/abdelrahmannasr/yadflow/commit/b06b0cb4264fdef144e07f79d684a65549bc2055))
* **brain:** review — only the left button drags a node ([5fbff4a](https://github.com/abdelrahmannasr/yadflow/commit/5fbff4a426a69e75b5d69a2ff44ba5fc9b89f6ac))
* **brain:** review 1 — filters, the All-the-code toggle, Windows --open and the --html key placeholder (E177) ([0e3b61a](https://github.com/abdelrahmannasr/yadflow/commit/0e3b61ab2a9769b1a47540ea4af187eb8054442c))
* **brain:** review 1 — removal only of yad's copy and never through a link, real paths, the reader, per-page models (E178) ([7c0d419](https://github.com/abdelrahmannasr/yadflow/commit/7c0d41998ec28b9aeca4899105dba54f5e4cfc1c))
* **brain:** review 2 — --json says when no opener was found; the vendored libraries keep their spelling (E177) ([d7b7011](https://github.com/abdelrahmannasr/yadflow/commit/d7b701178c032d910a8025aabdac23b4e72eabd3))
* **brain:** review 2 — the task follows edits, no unrelated parent repo, the attach order (E178) ([13c7923](https://github.com/abdelrahmannasr/yadflow/commit/13c7923f6684a721ac286523fd30c07cbd277e28))
* **brain:** review 3 — big folders, the doctor's question, a shared file's task, one span for every panel (E178) ([3a18ea5](https://github.com/abdelrahmannasr/yadflow/commit/3a18ea553419a0519d38c363b3936414c951a5ac))
* **brain:** review 4 — no doubles at a rotation during a page's connect; a shared file stays tentative (E178) ([9800485](https://github.com/abdelrahmannasr/yadflow/commit/9800485b16d33f765ef7dfc50acaf397a6bebb21))
* **brain:** review 5 — trust file numbers only when they can tell files apart; read the current log first (E178) ([cb3eb5d](https://github.com/abdelrahmannasr/yadflow/commit/cb3eb5d003167f136b40249246186e4662e727a9))
* **docs:** force minimatch 11 under typescript-eslint in the docs template ([88901fa](https://github.com/abdelrahmannasr/yadflow/commit/88901fab630e5c46708e4838f7a0a5cda9970613)), closes [#199](https://github.com/abdelrahmannasr/yadflow/issues/199)
* **docs:** raise the docs shell version to 0.0.5 for the zod bump ([876a2a5](https://github.com/abdelrahmannasr/yadflow/commit/876a2a516020bf64358dded5cd06a8b4bb15f074))
* **foundation:** a changed Foundation can be reviewed again, in every setup ([cbf2c69](https://github.com/abdelrahmannasr/yadflow/commit/cbf2c69f1796d051f5d299cce987476a24bb8442)), closes [#418](https://github.com/abdelrahmannasr/yadflow/issues/418)
* **foundation:** review round 1 — a failed CI read fails, all readers agree, platforms number apart ([ea51d29](https://github.com/abdelrahmannasr/yadflow/commit/ea51d29d1996298f535b41e1249330b3c3fa6022))
* **foundation:** review round 2 — fail only for a merge still due, name the step's own branch ([ea170a2](https://github.com/abdelrahmannasr/yadflow/commit/ea170a2f232c7217756bad86e4b5498b01a3a4fc))
* **gates:** a PR of issue-links files alone may come from any branch ([#512](https://github.com/abdelrahmannasr/yadflow/issues/512)) ([#520](https://github.com/abdelrahmannasr/yadflow/issues/520)) ([21b66fb](https://github.com/abdelrahmannasr/yadflow/commit/21b66fb233e667238a242775a21c51ffa1201a96)), closes [#426](https://github.com/abdelrahmannasr/yadflow/issues/426)
* **gates:** a Unity project skips build/test/lint with a note ([#496](https://github.com/abdelrahmannasr/yadflow/issues/496)) ([#511](https://github.com/abdelrahmannasr/yadflow/issues/511)) ([08c686a](https://github.com/abdelrahmannasr/yadflow/commit/08c686a499636b7d36b740a4a631b0c947d035bf))
* **gates:** the genesis lineage header yad-change adds keeps an epic's approvals live ([#499](https://github.com/abdelrahmannasr/yadflow/issues/499)) ([#524](https://github.com/abdelrahmannasr/yadflow/issues/524)) ([a3863f3](https://github.com/abdelrahmannasr/yadflow/commit/a3863f3941049ec93be9bb5f9c2c31548547ff27))
* **git:** a push through glab's login helper shows git's real error, not glab's warning ([#526](https://github.com/abdelrahmannasr/yadflow/issues/526)) ([edb1117](https://github.com/abdelrahmannasr/yadflow/commit/edb1117b8bff3fb1f737d107221b64c8cdee5dab)), closes [#509](https://github.com/abdelrahmannasr/yadflow/issues/509)
* **git:** review 1 — every copy of glab's warning is dropped, not only the first ([#526](https://github.com/abdelrahmannasr/yadflow/issues/526)) ([35a6d44](https://github.com/abdelrahmannasr/yadflow/commit/35a6d449c4bcac816f21effe9f308082d656beca))
* **map:** E181 review 1 — --anonymous masks names joined by dots, underscores or nothing; the waited-on person and release authors are on the people list ([93dd003](https://github.com/abdelrahmannasr/yadflow/commit/93dd0038dd03fbf6d4a9f82876b6d1483725fe3b))
* **map:** E181 review 10 — --anonymous never masks the words of the address placeholder; the raw values are masked as before ([5db9324](https://github.com/abdelrahmannasr/yadflow/commit/5db9324fdae7d89533d6f95ae32e96b1e1e4882b))
* **map:** E181 review 10 — an address's names are the union of the word-by-word cut and the unwrapped cut, so no change masks less; names keep combining marks, ' and +; only a space after an @ joins it ([9931101](https://github.com/abdelrahmannasr/yadflow/commit/9931101f2215ca662023fa76c856511b6588c9c9))
* **map:** E181 review 2 — a port names its task by any separator and by number, a story-only port counts for every task; the --html path caveat is back in the agent rules ([2350133](https://github.com/abdelrahmannasr/yadflow/commit/235013334c9af1fcb7f96a05fd0dc3070aa0bace))
* **map:** E181 review 3 — a story-only port has no task id anywhere after the story id; the watch test restores fs.watch whatever happens ([3e65c64](https://github.com/abdelrahmannasr/yadflow/commit/3e65c64801b7c53933cd1cbfa33a22ddbda34870))
* **map:** E181 review 4 — a story-only port is judged from the first place the story id appears ([ddfa496](https://github.com/abdelrahmannasr/yadflow/commit/ddfa4968d91783c3d5b5fe54085558ef0eff53e2))
* **map:** E181 review 6 — any value with an @, even a leading one, is never shown; the test proves no part of the address leaks and every script tag is checked ([69a56bb](https://github.com/abdelrahmannasr/yadflow/commit/69a56bbd22dbfc5890e87ca11eaafb15c3440051))
* **map:** E181 review 7 — --anonymous no longer masks the words of the address placeholder or an address's domain; it masks the part before the @, and a handle without its @ ([3d35f02](https://github.com/abdelrahmannasr/yadflow/commit/3d35f02158e40f1eb9cf295c7eb38a27414c5de3))
* **map:** E181 review 7 — a branch name or member login holding an address never shows it, named or anonymous ([8e0e414](https://github.com/abdelrahmannasr/yadflow/commit/8e0e414824d9dae252d1cb9950ca08e078fd2d47))
* **map:** E181 review 8 — --anonymous cuts each address word on its own, so a name beside an address stays masked, and every part between two @ signs is masked ([cb38509](https://github.com/abdelrahmannasr/yadflow/commit/cb38509d657d2b26e532c2aa2a17d57275f20018))
* **map:** E181 review 8 — masked address parts keep a fingerprint so ids stay apart; the epic is read before masking; the checkout branch and links with an address are masked ([0d81c04](https://github.com/abdelrahmannasr/yadflow/commit/0d81c04edf5ecdd508b1afe56ab203d681aa12ed))
* **map:** E181 review 9 — an anonymous map numbers masked addresses instead of keeping their hash, and masks the checkout branch ([4896a59](https://github.com/abdelrahmannasr/yadflow/commit/4896a5964eb92280f3fa3959704dc46353ef9c89))
* **map:** E181 review 9 — one rule for every way a value holds an address: spaces round the @ closed, any non-name character splits, the words beside an address are masked joined too, and no empty piece is a name ([1017dc5](https://github.com/abdelrahmannasr/yadflow/commit/1017dc5312aeef850bf837dbb3566424dffcf56f))
* **open-pr:** a git worktree of a registered repo is that repo, worked in its own folder ([#515](https://github.com/abdelrahmannasr/yadflow/issues/515)) ([#521](https://github.com/abdelrahmannasr/yadflow/issues/521)) ([df85950](https://github.com/abdelrahmannasr/yadflow/commit/df8595062af4100b29df264931934bc42107b6e5)), closes [#115](https://github.com/abdelrahmannasr/yadflow/issues/115)
* **platform:** a Product git_url that names only a host is no repo — reads use origin, doctor says so, setup repairs it ([#513](https://github.com/abdelrahmannasr/yadflow/issues/513)) ([#523](https://github.com/abdelrahmannasr/yadflow/issues/523)) ([581a709](https://github.com/abdelrahmannasr/yadflow/commit/581a709031683f7e570e69c4cd35c6b4e30b53e1))
* **platform:** glab's two-config warning no longer hides why a glab call failed ([#509](https://github.com/abdelrahmannasr/yadflow/issues/509)) ([#522](https://github.com/abdelrahmannasr/yadflow/issues/522)) ([8ff6079](https://github.com/abdelrahmannasr/yadflow/commit/8ff60798ce0d566b1957d649db14a0bb1ae1c135))
* read shell-bound output in the agent guard ([#532](https://github.com/abdelrahmannasr/yadflow/issues/532)) ([f1d5693](https://github.com/abdelrahmannasr/yadflow/commit/f1d56934e46ef573c86cf0b3d0a42e98cbcbaa15))
* **reports:** E180 review 1 — prune never leaves the folder through a link, says why before deleting, and two runs never lose a report ([ffb66e0](https://github.com/abdelrahmannasr/yadflow/commit/ffb66e0e1a304b5af56311b00e5ef23d747c6efb))
* **reports:** E180 review 2 — a lock is taken by one run and released only by its owner; prune --missing drops gone entries without deleting ([e00a6b3](https://github.com/abdelrahmannasr/yadflow/commit/e00a6b35d1fa4b919475f2f01ec6a3bd055a5850))
* **reports:** E180 review 3 — the catalog lock appears whole, a takeover checks what it moved, and an unreadable lock ends at the deadline ([2d1537c](https://github.com/abdelrahmannasr/yadflow/commit/2d1537cdd366f1bffa741395dbd3610c0a4c4b2a))
* **reports:** E180 review 4 — a disk with no hard links locks with a plain create, and no temp lock file is left on a failed write ([1cc2a05](https://github.com/abdelrahmannasr/yadflow/commit/1cc2a052b774ebd5db803b6acabe2321d009472c))
* **reports:** E180 review 5 — a fresh lock moved by a takeover is put back on a disk with no hard links too ([9e89177](https://github.com/abdelrahmannasr/yadflow/commit/9e891778e004817ad60ffc3ec5183b3855e74bb9))
* **toolbox:** review 1 — pin the AI Game Developer plugin too, and test the reach order (E175) ([7040cab](https://github.com/abdelrahmannasr/yadflow/commit/7040cab9b86d9587f72dca59b477e526bd856559))
* **toolbox:** review 4 — stdio transport, compile by error code, no hidden Unity (E175) ([4bb8784](https://github.com/abdelrahmannasr/yadflow/commit/4bb8784f8234d7a0cb953f1a905710372e8a9c8e))
* **update:** a git add an ignore rule refused names the rule, not a lock ([#508](https://github.com/abdelrahmannasr/yadflow/issues/508)) ([#525](https://github.com/abdelrahmannasr/yadflow/issues/525)) ([8a50f63](https://github.com/abdelrahmannasr/yadflow/commit/8a50f632a055c38fba57bb8e37385ae35e749beb))


### Features

* **brain:** agents consult the brain while planning and building (E179) ([6bc19e0](https://github.com/abdelrahmannasr/yadflow/commit/6bc19e09f757372be00e8236c367630777148239))
* **brain:** drag a node on the live page, its links lit (E178) ([a0d9e3d](https://github.com/abdelrahmannasr/yadflow/commit/a0d9e3d5d44c4437ac353ee2c47aae69636fd87e))
* **brain:** press and hold a node to drag it (E177 view) ([966bf67](https://github.com/abdelrahmannasr/yadflow/commit/966bf67baf74d27ed927edb189702767bf4f2d62))
* **brain:** the live activity record — a hook that notes each agent tool call (E178) ([3c79ee6](https://github.com/abdelrahmannasr/yadflow/commit/3c79ee6fb8d1494f1bcb79027b7f1b2af15b2537))
* **brain:** vendor sigma.js, graphology and graphology-library for the brain viewer (E177) ([6e16dce](https://github.com/abdelrahmannasr/yadflow/commit/6e16dce0516186c8c2679232c2f2daf941ce3a8e))
* **brain:** yad brain — one knowledge graph of the code and the work (E176) ([#541](https://github.com/abdelrahmannasr/yadflow/issues/541)) ([15024d0](https://github.com/abdelrahmannasr/yadflow/commit/15024d0431793a8d036cca90385cd63dac672761))
* **brain:** yad brain view --live — the Observatory (E178) ([8d2974f](https://github.com/abdelrahmannasr/yadflow/commit/8d2974f33d2b4b3d27ba42067a17acb39e460457))
* **brain:** yad brain view — the brain drawn in a browser, served locally or as one file (E177) ([6fa514c](https://github.com/abdelrahmannasr/yadflow/commit/6fa514c67b390c6722f3cda581e9de637cf0f33c))
* **issues:** filter by, show and set any label, not just priority and type ([#514](https://github.com/abdelrahmannasr/yadflow/issues/514)) ([#527](https://github.com/abdelrahmannasr/yadflow/issues/527)) ([5a0ebea](https://github.com/abdelrahmannasr/yadflow/commit/5a0ebea13ce5b1a6366339b52070076d612a23a2))
* **map:** E181 — yad map, the road to Production in the prototype's design, with who owns, built, reviewed and approved each part ([3aa9d70](https://github.com/abdelrahmannasr/yadflow/commit/3aa9d705ec7e38e9826be84c5bd20c66ce647bfd))
* **reports:** E180 — every report is saved on this machine, beside the Product ([32edfe6](https://github.com/abdelrahmannasr/yadflow/commit/32edfe677f9863941e6230b9fb5a0407db245f38))
* the approved roadmap becomes work items in the Product repo (E174) ([#510](https://github.com/abdelrahmannasr/yadflow/issues/510)) ([e0bd082](https://github.com/abdelrahmannasr/yadflow/commit/e0bd082ccb67d00208b66644a6a4eb8e59ce8d0d))
* **toolbox:** add Unity MCP (AI Game Developer) beside MCP for Unity ([c604f6b](https://github.com/abdelrahmannasr/yadflow/commit/c604f6ba48f24cd28d5f2df3e9006183d966a615))
* **toolbox:** AI Game Developer is the default Unity tool; the agent helps install and connect it (E175) ([1a93f96](https://github.com/abdelrahmannasr/yadflow/commit/1a93f96b3e47ee6c32d6fe9af95b4a11c2619099))

# [4.10.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.9.0...v4.10.0) (2026-11-10)


### Bug Fixes

* **agent-guard:** judge the CR-dropping reading at every depth, not only the raw line ([#353](https://github.com/abdelrahmannasr/yadflow/issues/353)) ([5a6d912](https://github.com/abdelrahmannasr/yadflow/commit/5a6d912b5ad9ac9772c7c6c6e904820c6d267ad5))
* **agent-guard:** keep reading a CRLF heredoc's end line as before, and never pre-approve more secret-bearing paths ([#353](https://github.com/abdelrahmannasr/yadflow/issues/353)) ([d8a5a09](https://github.com/abdelrahmannasr/yadflow/commit/d8a5a09a81b068752d14b61e4d76b74ca65eab77))
* **agent-guard:** never pre-approve what the shell expands, shortened git options, -R, jq -f or gh --cache ([#353](https://github.com/abdelrahmannasr/yadflow/issues/353)) ([1d784ac](https://github.com/abdelrahmannasr/yadflow/commit/1d784ac903e47dddf74c360364b89f0b27b208f6))
* **agent-guard:** no comment exception, and only space, tab and newline break words ([#353](https://github.com/abdelrahmannasr/yadflow/issues/353)) ([c5869ef](https://github.com/abdelrahmannasr/yadflow/commit/c5869ef7ed3398289fa25c642a6df7a1ee861f2c))
* **agent-guard:** read \\ + CR + LF and a CR on a heredoc's end line as bash and zsh do ([#353](https://github.com/abdelrahmannasr/yadflow/issues/353)) ([20391d0](https://github.com/abdelrahmannasr/yadflow/commit/20391d0b845392e573378a711aba61cc751528df))
* **agent-guard:** refuse a \\-CRLF line under either reading; decode an API path before testing its parts ([#353](https://github.com/abdelrahmannasr/yadflow/issues/353)) ([561a102](https://github.com/abdelrahmannasr/yadflow/commit/561a10222d3a09686a5e4905f6f8dd105a2c1996))
* **agent-guard:** unquoted text is held to an allow list of characters; git diff paths inside the project ([#353](https://github.com/abdelrahmannasr/yadflow/issues/353)) ([9fec042](https://github.com/abdelrahmannasr/yadflow/commit/9fec042a45f84dcf777f6798db11beeeee8f52e1))
* **ci-check:** review 1 — the merge queue is read through GraphQL, an unreported merge-train setting is not known, and the new rows are listed when nothing can be read ([#433](https://github.com/abdelrahmannasr/yadflow/issues/433)) ([4812250](https://github.com/abdelrahmannasr/yadflow/commit/4812250f4b82ceb8a0ce513e6213ee6bcda75acd))
* **ci-check:** review 2 — the merge-queue query sends the names as plain strings ([#433](https://github.com/abdelrahmannasr/yadflow/issues/433)) ([e599f47](https://github.com/abdelrahmannasr/yadflow/commit/e599f47e53c1534fc8eca620a5626b78cf9be00e))
* **ci-check:** yad ci check warns when the merge queue or merge trains are on, and reports the other merge settings ([#433](https://github.com/abdelrahmannasr/yadflow/issues/433)) ([237da2c](https://github.com/abdelrahmannasr/yadflow/commit/237da2c54167a6dc90e22d78235b8f72abea634f))
* **ci:** an edit of the PR text never re-runs the gate jobs, so a skipped gate cannot turn a failed one green ([#425](https://github.com/abdelrahmannasr/yadflow/issues/425)) ([207c6a1](https://github.com/abdelrahmannasr/yadflow/commit/207c6a1a515848255e20c83bc8a6874b46bc1aa8))
* **ci:** every CI job yad installs, and every job here, stops after a set time ([#424](https://github.com/abdelrahmannasr/yadflow/issues/424)) ([b6d45c7](https://github.com/abdelrahmannasr/yadflow/commit/b6d45c76b5c3b6768d1823e63f0c2ffa37ef5bd5)), closes [#420](https://github.com/abdelrahmannasr/yadflow/issues/420)
* **ci:** every gate job runs the base branch's checks/, never the PR's own, and keeps no token in the checkout ([#426](https://github.com/abdelrahmannasr/yadflow/issues/426)) ([b4c92e6](https://github.com/abdelrahmannasr/yadflow/commit/b4c92e6b6b2ac93c1da548a12b79141bf7fd170f))
* **ci:** GitLab gate-sync checks glab and jq against a pinned SHA-256 before installing them ([#431](https://github.com/abdelrahmannasr/yadflow/issues/431)) ([c521f13](https://github.com/abdelrahmannasr/yadflow/commit/c521f1302a4be6e4e4e70aa2f3bfdef017317ea6)), closes [#327](https://github.com/abdelrahmannasr/yadflow/issues/327)
* **ci:** review 1 — every CI file needs an owner, a code owner guards the merge not the run, GitLab keeps the host's before_script ([#426](https://github.com/abdelrahmannasr/yadflow/issues/426)) ([2838ccb](https://github.com/abdelrahmannasr/yadflow/commit/2838ccb6dc744e30567b9afccdbc9f6d0cbbd00b))
* **ci:** review 1 — tests read the Product's diff lines from yad-product-pr-text.yml; the doctor hint and the gate reference follow the move ([#425](https://github.com/abdelrahmannasr/yadflow/issues/425)) ([f072be7](https://github.com/abdelrahmannasr/yadflow/commit/f072be7452d238e9654cb5b4ad3cc2b277eab748))
* **ci:** review 1 — the chain comment says the install is skipped, not run; the test refuses any download not saved with -o ([#431](https://github.com/abdelrahmannasr/yadflow/issues/431)) ([8077636](https://github.com/abdelrahmannasr/yadflow/commit/8077636f5c29b52d297871a55a892ecf3c0331af))
* **ci:** review 1 — the docs say what yad update does to an edited limit; the test reads this repo's workflows and odd job names ([#424](https://github.com/abdelrahmannasr/yadflow/issues/424)) ([6b46910](https://github.com/abdelrahmannasr/yadflow/commit/6b46910c6c63097b2ae0ea5e201acd5bb215a8c3))
* **ci:** review 1 — the PR-text group names the commit, and the docs say what a cancel can block ([#428](https://github.com/abdelrahmannasr/yadflow/issues/428)) ([49e0cd6](https://github.com/abdelrahmannasr/yadflow/commit/49e0cd65f645990dde5c55ee7f8943a81e3e8622))
* **ci:** review 2 — control characters swapped the same in any locale; the gate-file warning only where yad's gates are installed ([#426](https://github.com/abdelrahmannasr/yadflow/issues/426)) ([0446802](https://github.com/abdelrahmannasr/yadflow/commit/0446802e34832d99873faefc1c99b7ceaad2932b))
* **ci:** review 2 — the docs name which runs each file cancels and how to add the GitLab rule safely; a job's own interruptible: false fails the test ([#428](https://github.com/abdelrahmannasr/yadflow/issues/428)) ([b229fd7](https://github.com/abdelrahmannasr/yadflow/commit/b229fd7e27f8f2d8eb73a1c7fa9dfe7dd535db83))
* **ci:** the CI templates pin the same action versions as the repo — checkout v7.0.1, setup-node v7.1.0, cache v6.1.0 ([#429](https://github.com/abdelrahmannasr/yadflow/issues/429)) ([96cbfe9](https://github.com/abdelrahmannasr/yadflow/commit/96cbfe9688efb1fd062cf007f97c5ca9df8b038d))
* **ci:** the PR gate files cancel their older run; GitLab's merge request jobs are interruptible ([#428](https://github.com/abdelrahmannasr/yadflow/issues/428)) ([e9e255d](https://github.com/abdelrahmannasr/yadflow/commit/e9e255d1f14eb742d716ceadd19ac9778d4a6203))
* **doctor:** review 1 — the rows say what was recorded, the hint covers a signed-out or closed tool, and the connect-tool rule names doctor (E165 follow-up) ([03d433c](https://github.com/abdelrahmannasr/yadflow/commit/03d433c2e76ca3d4b79055bb5c93b39df597ad1a))
* **doctor:** review 2 — the hint asks that the tool can be reached, not that it has an app to open, so it fits a CLI tool too (E165 follow-up) ([3a45a8b](https://github.com/abdelrahmannasr/yadflow/commit/3a45a8be21cbb5ff740e2c9e80d045e3e7064ae8))
* **doctor:** the design, testing and learning refresh hints name the tool and its connect command (E165 follow-up) ([051fd19](https://github.com/abdelrahmannasr/yadflow/commit/051fd192e45bb8997cc5c607c435f946582766c1))
* **frames:** review 1 — with no provider, OpenPencil's check tries the CLI, then the MCP, as its stop text says (E164) ([6888ebd](https://github.com/abdelrahmannasr/yadflow/commit/6888ebd1b2e576fc8a0de0833b21363d101a5043))
* **frames:** review 2 — with no provider, the check falls back to the MCP whenever the CLI does not find the frame (E164) ([786ac04](https://github.com/abdelrahmannasr/yadflow/commit/786ac04feb57f695e4339fc14b1dc2d2d3d52521))
* **gate:** review 1 — the UI design's fingerprint skips junk, links and nested repos, reads LFS pointers, and drops the doc-only pass (E164) ([40d7f81](https://github.com/abdelrahmannasr/yadflow/commit/40d7f817c4d4b641d0790268d2be576dd0ae5d6b))
* **gate:** review 2 — only the exact LFS pointer format counts, the junk list is named, and a nested repo is never folded (E164) ([5f27c3f](https://github.com/abdelrahmannasr/yadflow/commit/5f27c3fbb19b2421c51aa93eba229376e16d8c6f))
* **gate:** review 3 — a git-ignored design file is not counted on disk, and a committed submodule is never folded (E164) ([c06c221](https://github.com/abdelrahmannasr/yadflow/commit/c06c221d298337e09a7f7b9c8891838053285373))
* **gate:** review 4 — the ignore check finds git from the folder, never runs on a commit's scratch copy, and fold sees an uninitialised submodule (E164) ([994a5b8](https://github.com/abdelrahmannasr/yadflow/commit/994a5b86a35e9c644f678ff92f76eef059efb789))
* **gates:** pr-title ignores a GitLab draft marker in the title ([#451](https://github.com/abdelrahmannasr/yadflow/issues/451)) ([6a34f4b](https://github.com/abdelrahmannasr/yadflow/commit/6a34f4b257f2ee2e1137c0e309b86e39900cc8b2)), closes [#426](https://github.com/abdelrahmannasr/yadflow/issues/426)
* **gates:** review 1 — match the draft mark by pattern, not tr; docs say a GitLab title edit starts no pipeline, and why the mark is ignored ([#451](https://github.com/abdelrahmannasr/yadflow/issues/451)) ([17ff8e8](https://github.com/abdelrahmannasr/yadflow/commit/17ff8e81530683659504b04039a3885f8b31db5b))
* **hooks:** read the payload even when the pipe is not ready, and exit only after the verdict is written (macOS) ([5cc3087](https://github.com/abdelrahmannasr/yadflow/commit/5cc30879935528985e260c5c28ee6f85a19563b0))
* **hooks:** review 1 — name the real cause: asking process.stdin.isTTY makes stdin non-blocking; the last write-then-exit goes (macOS) ([82f00eb](https://github.com/abdelrahmannasr/yadflow/commit/82f00ebbef130edbeb884edbedde52237ee9445a)), closes [#459](https://github.com/abdelrahmannasr/yadflow/issues/459) [#460](https://github.com/abdelrahmannasr/yadflow/issues/460)
* **open-pr:** review 1 — only other tasks' commits count, so a teammate's branch is never named; main merged in is still found; a real --via auto test ([#450](https://github.com/abdelrahmannasr/yadflow/issues/450)) ([e1f38fd](https://github.com/abdelrahmannasr/yadflow/commit/e1f38fd0166b205503237b495cb2b6a3d1d64a38))
* **open-pr:** review 2 — a branch holding this task's own commit is a teammate's copy, never named, even when cut from develop ([#450](https://github.com/abdelrahmannasr/yadflow/issues/450)) ([32d76d1](https://github.com/abdelrahmannasr/yadflow/commit/32d76d16a99239adb69eac884088866d2668ea2d))
* **open-pr:** review 3 — name every branch that could be the fork, most likely first, and let the person pick ([#450](https://github.com/abdelrahmannasr/yadflow/issues/450)) ([664a0ab](https://github.com/abdelrahmannasr/yadflow/commit/664a0ab31265ff9a37e9830545b2e25bfce5f422)), closes [#350](https://github.com/abdelrahmannasr/yadflow/issues/350)
* **open-pr:** review 4 — list the possible bases in the form each command's --base takes, so one can be copied as it is ([#450](https://github.com/abdelrahmannasr/yadflow/issues/450)) ([cc94fff](https://github.com/abdelrahmannasr/yadflow/commit/cc94fffb2c03d6f05bcdacf0168a0206ebd2e188))
* **open-pr:** stop before pushing when the branch was cut from another branch and no base was chosen ([#450](https://github.com/abdelrahmannasr/yadflow/issues/450)) ([eba292a](https://github.com/abdelrahmannasr/yadflow/commit/eba292a8052c3e369ddcb3249a6452f48acde474))
* **run-checks:** warn once when the branch was cut from another branch and no base was chosen ([#450](https://github.com/abdelrahmannasr/yadflow/issues/450)) ([7c7c07b](https://github.com/abdelrahmannasr/yadflow/commit/7c7c07bdec5640b7d1df2b8835ed8dac389e5fb7))
* **skills:** review 2 — the first OpenPencil file comes from import, the hand commit has a gate-ready message, and the MCP-only rules name the CLI exception (E164) ([0688503](https://github.com/abdelrahmannasr/yadflow/commit/06885036f31b35c85564a9a1edbc3bcf7ab462cd))
* **toolbox:** review 1 — --verify only after the yes, and --replace to change the team's tool; MCP servers for the user account, cmd /c on Windows (E165) ([92091ae](https://github.com/abdelrahmannasr/yadflow/commit/92091aefdf39e338d48c28fc3a9f29890a886944))
* **toolbox:** review 1 — offer only a missing tool, refresh the connection after a connect, no hosted recipe for Figma's desktop server (E165) ([af28e07](https://github.com/abdelrahmannasr/yadflow/commit/af28e07bdc83e6ce49b180309bef67253a8aa741))
* **toolbox:** review 1 — OpenPencil's MCP needs its desktop app; yad-ui writes through the CLI first, into the epic's design/ folder (E164) ([8c64c3f](https://github.com/abdelrahmannasr/yadflow/commit/8c64c3f55f001eb73b53e76ef10a691bdec693ab))
* **toolbox:** review 1 — the node-ID script reads frames the skills' way, runs npm without a shell, and cleans up on every exit (E164) ([9fdcdd7](https://github.com/abdelrahmannasr/yadflow/commit/9fdcdd7a2e5977b042887befc68ce18ab3a51417))
* **toolbox:** review 2 — a server just added is seen after the agent restarts: say so, never record it unavailable (E165) ([338bdb3](https://github.com/abdelrahmannasr/yadflow/commit/338bdb333e8f194a8955acbc7d21d39e1f4f806f))
* **toolbox:** review 2 — the node-ID script takes only npm-cli.js, says "stopped" on Ctrl-C, and words what it withholds exactly (E164) ([ecdd606](https://github.com/abdelrahmannasr/yadflow/commit/ecdd6068d87fbc2539edb79fa2c66fbd2d0ecbc0))
* **toolbox:** review 2 — the person block's verify carries --replace too, and a tool name in other letters is not a replacement (E165) ([c5e4d80](https://github.com/abdelrahmannasr/yadflow/commit/c5e4d80abecb5d22cf4f44d85387ade68ea9ca1e))
* **toolbox:** review 3 — check the tool is reachable before the refresh; the CLI path and the connect skills too (E165) ([173241d](https://github.com/abdelrahmannasr/yadflow/commit/173241dc852807eaea7403dc8cdd8d4af524203d))
* **toolbox:** review 3 — the node-ID script says "stopped" on Ctrl-C during an openpencil run too (E164) ([8ec6d59](https://github.com/abdelrahmannasr/yadflow/commit/8ec6d59d75add1c316af5ad8bb20cc2fcb87de49))
* **toolbox:** review 4 — the restart branch writes nothing and skips Step 2; after a restart, refresh first (E165) ([1d88aa0](https://github.com/abdelrahmannasr/yadflow/commit/1d88aa072da0399e7c25e35add9a71a3d281c51d))
* **toolbox:** review 5 — the connect skills record what they find when the tool is reachable; the report fits the restart case (E165) ([adf1841](https://github.com/abdelrahmannasr/yadflow/commit/adf1841c484161f82b6a79746412c3d88242d34f))
* **toolbox:** review 6 — every refresh after a connect names the same tool, so it never checks the default one (E165) ([671fe0e](https://github.com/abdelrahmannasr/yadflow/commit/671fe0e99f555be427dc3fb8e585796ede47d564))
* **toolbox:** the node-ID script hands OpenPencil fixed code, nothing pasted in — CodeQL js/bad-code-sanitization (E164) ([f1f1ab0](https://github.com/abdelrahmannasr/yadflow/commit/f1f1ab00cc6ae7761c245b5db77cd742c0fe3803))


### Features

* **agent-guard:** pre-approve read-only command lines — API GETs, git reads, jq, unchanged read gates ([#353](https://github.com/abdelrahmannasr/yadflow/issues/353)) ([a41880f](https://github.com/abdelrahmannasr/yadflow/commit/a41880f66086db3faf0e1bc609201f44ff8c5ca8))
* **agent:** the connect-tool rule — ask once with the command's own question, run only its agent steps, hand over the rest, then verify (E165) ([093213a](https://github.com/abdelrahmannasr/yadflow/commit/093213a4d9f397c41ee09157491aa59c013e161d))
* **agent:** the connect-tool rule names where an offer comes from — a toolbox finding's or a preflight's `connect`, or a skill; one tool, one question (E165) ([cdee8f5](https://github.com/abdelrahmannasr/yadflow/commit/cdee8f5ab5b882c7252b24df42ebe7a26bda8a13))
* an issue or work item seeds and links an epic (E170) ([#502](https://github.com/abdelrahmannasr/yadflow/issues/502)) ([fd169a1](https://github.com/abdelrahmannasr/yadflow/commit/fd169a18a77955936b4f92d71acb42fd754692a9)), closes [#501](https://github.com/abdelrahmannasr/yadflow/issues/501)
* **codeowners:** warn when checks/ and yad's CI files have no code owner whose review can be required ([#426](https://github.com/abdelrahmannasr/yadflow/issues/426)) ([e83699d](https://github.com/abdelrahmannasr/yadflow/commit/e83699d9857407fd864b17cec5f057cbc9fd4890))
* every implementation is scanned, and the findings are filed (E172) ([#504](https://github.com/abdelrahmannasr/yadflow/issues/504)) ([7bd2bfe](https://github.com/abdelrahmannasr/yadflow/commit/7bd2bfe27417237f84578acd6f981b472adb0513))
* **frames:** the design preflight checks OpenPencil — its CLI needs no app and no sign-in (E164) ([e226b7c](https://github.com/abdelrahmannasr/yadflow/commit/e226b7cfcc973c3cfa03ac76b7d22fc9907fa8dd)), closes [#358](https://github.com/abdelrahmannasr/yadflow/issues/358)
* **frames:** the design preflight names the connect command — for a tool not on this machine at all (E165) ([54f595a](https://github.com/abdelrahmannasr/yadflow/commit/54f595aa2594f2f219f6f167a87718b488c23ee6))
* **gate:** the UI review covers the epic's design/ folder — fold commits it, a change revokes (E164) ([8cd9f3a](https://github.com/abdelrahmannasr/yadflow/commit/8cd9f3a671094b8ccc617c46b4604ff6789bec66))
* linked items follow their epics, standup lists them, agents know them (E171) ([#503](https://github.com/abdelrahmannasr/yadflow/issues/503)) ([2428727](https://github.com/abdelrahmannasr/yadflow/commit/24287278c4d964975d96c8300717b2e17bf7f21b))
* read GitHub issues and GitLab work items, with an HTML report (E169) ([#501](https://github.com/abdelrahmannasr/yadflow/issues/501)) ([6849016](https://github.com/abdelrahmannasr/yadflow/commit/6849016594387356e3c44d43decac9dd59d0eaad))
* **setup:** show what the agent guard pre-approves, and give it to agents in yad guide ([#353](https://github.com/abdelrahmannasr/yadflow/issues/353)) ([81d41f9](https://github.com/abdelrahmannasr/yadflow/commit/81d41f9a1a33f87b91af9190a0fece469d6c229a))
* the agent acts on issues and work items when an engineer asks (E173) ([#506](https://github.com/abdelrahmannasr/yadflow/issues/506)) ([2324502](https://github.com/abdelrahmannasr/yadflow/commit/2324502bebfb4da8358428c5a7e4a40759dfa048))
* **toolbox:** OpenPencil as a third design tool — vetted, MCP and CLI pinned to 0.16.0 (E164) ([9a3453a](https://github.com/abdelrahmannasr/yadflow/commit/9a3453a37f0448ac290e882c55980d4b75108235)), closes [#358](https://github.com/abdelrahmannasr/yadflow/issues/358)
* **toolbox:** setup, check, update and join offer to connect a tool — `connect` on each finding (E165) ([9756639](https://github.com/abdelrahmannasr/yadflow/commit/97566399d653e0cd4f27fc410bc21742da93f80a))
* **toolbox:** yad toolbox connect — what the agent may run to connect a tool, after one yes; --verify records the team's choice (E165) ([bd6fd10](https://github.com/abdelrahmannasr/yadflow/commit/bd6fd10793569b4de66f69dc752d6af6edb5a0a9))


### Performance Improvements

* **fold:** review 5 — the index's gitlinks are read once per fold, not once per design file; a literal-pathspec setting cannot hide them (E164) ([ce2a894](https://github.com/abdelrahmannasr/yadflow/commit/ce2a894a9a4e3f8b1b8cdf5d78b6035d987b095a))

# [4.9.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.8.0...v4.9.0) (2026-11-04)


### Bug Fixes

* **doctor:** [#352](https://github.com/abdelrahmannasr/yadflow/issues/352) review 1 — '>22' and '>= 22' read as npm reads them, glab duplicates only where glab looks, repo text cleaned, one Node row per folder ([5474a05](https://github.com/abdelrahmannasr/yadflow/commit/5474a052012a1bf7e2322d53e998654e171bb90f))
* **doctor:** [#352](https://github.com/abdelrahmannasr/yadflow/issues/352) review 2 — look for glab's config only where glab is known to look on Windows ([35b9d67](https://github.com/abdelrahmannasr/yadflow/commit/35b9d67a93f5b7639f07492ac7bd63f503265134))
* **preview:** review 1 — a {branch} pattern never fills from the wrong branch, one hard time budget, no false 'none recorded' ([#359](https://github.com/abdelrahmannasr/yadflow/issues/359)) ([d1688b0](https://github.com/abdelrahmannasr/yadflow/commit/d1688b0d23d9b88f6709b7a9921091e760b49f86))
* **preview:** review 2 — the Preview line is set before the summary, GitLab environments asked for their state, the default branch is no PR's ([#359](https://github.com/abdelrahmannasr/yadflow/issues/359)) ([aa8b8b7](https://github.com/abdelrahmannasr/yadflow/commit/aa8b8b7b56222a2f9047691a3f7019ad30e44d94))
* **preview:** review 3 — one next step in the why, GitLab merge-request pipeline deployments count ([#359](https://github.com/abdelrahmannasr/yadflow/issues/359)) ([98089df](https://github.com/abdelrahmannasr/yadflow/commit/98089dfeebc7ca590b71c883208f4bace61d178d))
* **preview:** review 4 — GitLab without --pr and a non-number --pr both say pass --pr; the MR ref counts with no source branch ([#359](https://github.com/abdelrahmannasr/yadflow/issues/359)) ([86d65ae](https://github.com/abdelrahmannasr/yadflow/commit/86d65aea2a8b47d7f4a6fa3a2b3b3ec35534b8d2))
* **preview:** review 5 — a broken pattern is named before --pr on GitLab, and --pr is never offered for a GitLab that cannot be asked ([#359](https://github.com/abdelrahmannasr/yadflow/issues/359)) ([04c4379](https://github.com/abdelrahmannasr/yadflow/commit/04c43798e2d6b4e97f7c6e4b5f27047fa654f55d))
* **preview:** review 6 — the GitLab MR-pipeline step reads a flag, not the wording ([#359](https://github.com/abdelrahmannasr/yadflow/issues/359)) ([42fa00d](https://github.com/abdelrahmannasr/yadflow/commit/42fa00d8779f655eaeada77082c60ca02d3d25bd))
* **story:** review 1 — the preflight never stops a person for the wrong reason ([#358](https://github.com/abdelrahmannasr/yadflow/issues/358)) ([5dcd98b](https://github.com/abdelrahmannasr/yadflow/commit/5dcd98b3244309b7ce2bb4a72c6504c357cf91eb))
* **story:** review 1 — Windows line endings, misspelled keys and odd story files never read as "no frames" ([#354](https://github.com/abdelrahmannasr/yadflow/issues/354)) ([b130a56](https://github.com/abdelrahmannasr/yadflow/commit/b130a56c397d2ee6851ff9264bb93e950633eb2c))
* **story:** review 2 — doctor follows symlinks like the command; a second, misspelled key is said ([#354](https://github.com/abdelrahmannasr/yadflow/issues/354)) ([c4a0570](https://github.com/abdelrahmannasr/yadflow/commit/c4a0570db90c28ec59d8d931fb81555ac450615c))
* **story:** review 2 — frames of another tool, unknown MCP ids and a missing design-links.json never stop a person wrongly ([#358](https://github.com/abdelrahmannasr/yadflow/issues/358)) ([041c368](https://github.com/abdelrahmannasr/yadflow/commit/041c36867198a62843f4daf643b366f910e632d1))
* **story:** review 3 — provider and tool names compared on their letters and digits ([#358](https://github.com/abdelrahmannasr/yadflow/issues/358)) ([edd1145](https://github.com/abdelrahmannasr/yadflow/commit/edd1145833792700a787b5c0795ddf441364321b))


### Features

* **doctor:** [#352](https://github.com/abdelrahmannasr/yadflow/issues/352) — check the machine: the Node each repo pins, Docker where a repo asks for it, duplicate glab config files ([fdabafc](https://github.com/abdelrahmannasr/yadflow/commit/fdabafc166d8fce0216023c885650b6362ca1de6))
* **repo:** a preview address per PR/MR for live design checks ([#359](https://github.com/abdelrahmannasr/yadflow/issues/359)) ([225b646](https://github.com/abdelrahmannasr/yadflow/commit/225b646bbed8fd1422368279e2c03e1c348a95c5))
* **story:** yad story frames reads a story's design frames; doctor warns on any it cannot read ([#354](https://github.com/abdelrahmannasr/yadflow/issues/354)) ([fda0a46](https://github.com/abdelrahmannasr/yadflow/commit/fda0a468b9c7213b308ad60bcabd653fd5bf231d))
* **story:** yad story frames says how to check the design tool can be reached ([#358](https://github.com/abdelrahmannasr/yadflow/issues/358)) ([dd9bd94](https://github.com/abdelrahmannasr/yadflow/commit/dd9bd94c0a35b62e62416c9b5999c966de4bccb6))

# [4.8.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.7.0...v4.8.0) (2026-11-02)


### Bug Fixes

* **agents:** E158 review 1 — the guard reads the line as yad does, PR approvals are the person's ([86b4150](https://github.com/abdelrahmannasr/yadflow/commit/86b4150c70d5080264c04fdba2a6d2e6935b38bb))
* **agents:** E158 review 10 — skipping the git hooks is the person's; API merges; node and wrapper options ([5c31021](https://github.com/abdelrahmannasr/yadflow/commit/5c3102159266bbca02c1cc544a232a1b723cd519))
* **agents:** E158 review 11 — API merges only as writes; core.hooksPath in git config; the hook door is the person's ([9e820d8](https://github.com/abdelrahmannasr/yadflow/commit/9e820d8f294bdfb989ee2ce464f0ced5b9a84434))
* **agents:** E158 review 12 — xargs switches; field= approvals; the pointer block's hook rule; the pre-commit hook's skip is a person's ([815660d](https://github.com/abdelrahmannasr/yadflow/commit/815660d0ecd492b0745456ca38475ae229a70c07))
* **agents:** E158 review 13 — doctor on an earlier hook text; BSD xargs; the ledger hook's person-only rows ([e8346ac](https://github.com/abdelrahmannasr/yadflow/commit/e8346ac21bc65c00513d49ce1e2d788073305b6b))
* **agents:** E158 review 14 — short options with =; the shipped guard header; commit --manual is the person's in migrate and ship ([78ea0a8](https://github.com/abdelrahmannasr/yadflow/commit/78ea0a83f416962dd10a6fb8fcaa540d7644619e))
* **agents:** E158 review 15 — pin the person-only wording in tests; doc nits ([70704a0](https://github.com/abdelrahmannasr/yadflow/commit/70704a0cf183f525a2603504b0d14f4794074299))
* **agents:** E158 review 2 — the guard reads here-strings, comments and more prefixes; closed annotations; push hand-offs in skill references ([26c00e8](https://github.com/abdelrahmannasr/yadflow/commit/26c00e816f6be3fde654a37fb5cb5881096212b7))
* **agents:** E158 review 3 — substitutions and package runners in the guard, no block added to an unwired repo ([1a915e5](https://github.com/abdelrahmannasr/yadflow/commit/1a915e55346f77907c60912dc200ae870d4f1a83))
* **agents:** E158 review 4 — only files the run writes ride update --open-pr; the person's acts in more skills ([3d8ba6f](https://github.com/abdelrahmannasr/yadflow/commit/3d8ba6f5eeb0befc09ae4904af5ace690035117e))
* **agents:** E158 review 5 — a runner's -c line is judged; the guard and allow list are the Product folder's ([6b6d456](https://github.com/abdelrahmannasr/yadflow/commit/6b6d456ec36f878c0bfc525510b6f4f507786e6b))
* **agents:** E158 review 6 — one reader for package runners; a real read confirms each GitLab setting ([b28ac7f](https://github.com/abdelrahmannasr/yadflow/commit/b28ac7f3975e94c6ab360bced158762e2e36107b))
* **agents:** E158 review 7 — npm -w in the guard; approvals confirmed on the PR/MR ([016b699](https://github.com/abdelrahmannasr/yadflow/commit/016b69923ef3251c48b47905b9764b1414b41112))
* **agents:** E158 review 8 — bun options before run; confirming an approval per mode ([7c22a89](https://github.com/abdelrahmannasr/yadflow/commit/7c22a89cbdfab7d42a52cfc212ab17b2f8274360))
* **agents:** E158 review 9 — bun options that take a value; the stories review branch ([073c48a](https://github.com/abdelrahmannasr/yadflow/commit/073c48a39c99707602e6106520b8bfdc8c4ab6e7))
* **agents:** E158b review 1 — never remove entries through a linked tool folder; cases 8 and 10 through yad itself; doc twins ([736992b](https://github.com/abdelrahmannasr/yadflow/commit/736992bf54b202746d388ec2086421734bd634ef))
* **agents:** E158b review 2 — a linked .cursor too; the code repo block names all four kinds ([569c682](https://github.com/abdelrahmannasr/yadflow/commit/569c68213b748df7a36bf341f017d8e640175cf6))
* **agents:** E159 review 1 — init's found repos need --connect; team size and AI tools checked before any write; doc twins ([6bba7c2](https://github.com/abdelrahmannasr/yadflow/commit/6bba7c2c2327bdbee29c32e64cf4fbb9b852ff5b))
* **agents:** E159 review 2 — an --add-repo that is not a git repo is refused before any write ([0a30394](https://github.com/abdelrahmannasr/yadflow/commit/0a3039471ed162ab1802e5ac3a65ded1adf7c90c))
* **agents:** E160a review 1 — no false ok: an unread account, another account's no-reply address, a GPG key matched by part of an email or unable to sign ([5f6591f](https://github.com/abdelrahmannasr/yadflow/commit/5f6591f27790ae45264e3588906125f9bd94adca))
* **agents:** E160a review 10 — a pin gpg does not have asks first about a typo; the test uses gpg's real failure ([8195108](https://github.com/abdelrahmannasr/yadflow/commit/8195108cebeefd7ef8fb380d5e546af744bf984b))
* **agents:** E160a review 11 — a named key gpg does not have asks about a typo first, with or without "!" ([ef9452b](https://github.com/abdelrahmannasr/yadflow/commit/ef9452b5c2ddf50cafe4e3dd7f2fb9c9165dfa23))
* **agents:** E160a review 12 — an email lookup keeps the usual steps (tested); the GPG steps name the "!" pin ([76fb607](https://github.com/abdelrahmannasr/yadflow/commit/76fb607ee3d9ced3bfc0495eee43bfec79da3690))
* **agents:** E160a review 2 — a GPG stub cannot sign here; only usable keys count; no login is unknown ([ef4e552](https://github.com/abdelrahmannasr/yadflow/commit/ef4e552e59be4ebe0cba77792bee1b9ccfbd100a))
* **agents:** E160a review 3 — an offline primary with a signing subkey is ok; only signing keys count; disabled, smartcard and stub keys named; no id is unknown ([019eac9](https://github.com/abdelrahmannasr/yadflow/commit/019eac946cdd7ca5b7b1b56aff933092e1fe1519))
* **agents:** E160a review 4 — a primary that cannot be used takes its subkeys with it; an orphan subkey is skipped; smartcard only when every signing part is on one ([a191d37](https://github.com/abdelrahmannasr/yadflow/commit/a191d37ef302f5b51c70563d1107021b6cbafbf6))
* **agents:** E160a review 5 — an expired or revoked copy on the account is a gap; any signing part on a card names the card ([17dbfcf](https://github.com/abdelrahmannasr/yadflow/commit/17dbfcf80ead0efa352da47d2ec9e3aa58586f70))
* **agents:** E160a review 6 — the part gpg signs with must be on the account and in force; an unreadable expiry is unknown ([3d2a915](https://github.com/abdelrahmannasr/yadflow/commit/3d2a915e30264eb0bfe3255bed7d7861fc8019bf))
* **agents:** E160a review 7 — a pinned part that cannot sign is a gap; a tie goes to the first subkey; the hint reads every id ([1dbe2da](https://github.com/abdelrahmannasr/yadflow/commit/1dbe2da78601813c0c3469d7ac098c163c0ff202))
* **agents:** E160a review 8 — the hint reads only the signing key; a fingerprint pin matches a long id; the card follows the part gpg signs with ([1bcc32d](https://github.com/abdelrahmannasr/yadflow/commit/1bcc32d0d458c179edc94fb2852eee759b504483))
* **agents:** E160a review 9 — tests for a short id two keys share; a pin gpg does not have says so ([ec854d5](https://github.com/abdelrahmannasr/yadflow/commit/ec854d54e1a379617b563ce40983b744432dda99))
* **agents:** E160b review 1 — GitLab's root pipeline must include yad's jobs; no ok from disagreeing or group-hidden answers; direct push; the gate bot's steps ([02edead](https://github.com/abdelrahmannasr/yadflow/commit/02edead8d58289dcdcf60264872e3b0bdf8d5a57))
* **agents:** E160b review 10 — flow style anywhere in the include is unknown; the unknown sentences read whole ([8dac984](https://github.com/abdelrahmannasr/yadflow/commit/8dac98493a905e6dfa2f48d27afc0b6420836556))
* **agents:** E160b review 11 — a list item whose dash stands alone is read from its next line ([91fc195](https://github.com/abdelrahmannasr/yadflow/commit/91fc1953152d24f5b613352554bd034e65877162))
* **agents:** E160b review 2 — no platform is never a quiet ok; the CI file GitLab reads; a full page or disagreeing rules are unknown ([4401ac0](https://github.com/abdelrahmannasr/yadflow/commit/4401ac0a65e0c01dc4f347586b760f1a4f5957b8))
* **agents:** E160b review 3 — an unread CI file setting is unknown; an include is a line of its own; a verified Product with no platform; admins on classic protection ([1b8290a](https://github.com/abdelrahmannasr/yadflow/commit/1b8290ad79d3eff7630a0bf571e2db748b5051e7))
* **agents:** E160b review 4 — only the CI file's top-level include counts; an include with its own rules is unknown ([4ec942f](https://github.com/abdelrahmannasr/yadflow/commit/4ec942f9d51709cc170c6c96dd28eda45304c794))
* **agents:** E160b review 5 — two top-level include keys are unknown; a list item needs a space after its dash; the fix line keeps the list's indent ([652c103](https://github.com/abdelrahmannasr/yadflow/commit/652c10373d9b4ab4134b0cca54342f1b0b67ebe0))
* **agents:** E160b review 6 — each fix line is pure YAML and the map form is named; a repo with no platform anywhere is not a files ok ([35afa07](https://github.com/abdelrahmannasr/yadflow/commit/35afa0709d9f85df27ec327825b8982434dbdde9))
* **agents:** E160b review 7 — an include that is not a list yet keeps its own kind; a plainer no-platform message ([b412f3b](https://github.com/abdelrahmannasr/yadflow/commit/b412f3b7620b656b003672af82bf53c8a0a7dc8d))
* **agents:** E160b review 8 — an include that is not a list yet moves exactly as written into the first list item ([7aaf84d](https://github.com/abdelrahmannasr/yadflow/commit/7aaf84dd666161b84f4797bc06bbd3a6c3677d89))
* **agents:** E160b review 9 — an include written on one line in [ ] or { } is unknown, with no rewrite step ([4b74817](https://github.com/abdelrahmannasr/yadflow/commit/4b7481719a0155f1caa1b6dd95ff2ea304e056b7))
* **agents:** E163 review 1 — ask right before a default-branch push (a request made earlier is not the yes); the acceptance run isolates the agents and checks the disk ([4c3ba9f](https://github.com/abdelrahmannasr/yadflow/commit/4c3ba9f893dac4f0bb574ad13140422799711bc2))
* **guide:** E157 review 1 — the review hand-off is reached, and a broken ledger is never a new epic ([66d6029](https://github.com/abdelrahmannasr/yadflow/commit/66d6029c3fc735882563ec72fce67f6afc718e29))
* **guide:** E157 review 1 — the rules' classes match what each command does ([0b026bd](https://github.com/abdelrahmannasr/yadflow/commit/0b026bd10638eed84915086ad5a858fb0361dd74)), closes [#356](https://github.com/abdelrahmannasr/yadflow/issues/356)
* **guide:** E157 review 2 — re-opened reviews, a skip CI would refuse, and an unknown epic ([f1eb97c](https://github.com/abdelrahmannasr/yadflow/commit/f1eb97c00d43eeffdc28e1ad63040988714b0a87))
* **guide:** E157 review 3 — the printed skip when CI owns the ledger, and one rule for blocked steps ([b86d485](https://github.com/abdelrahmannasr/yadflow/commit/b86d485cfa25885c55c3f4baf44eb646cfb22291))
* **guide:** E157 review 4 — commit --manual is the person's, and the fetch caution ([ec91eef](https://github.com/abdelrahmannasr/yadflow/commit/ec91eef7b6b072b2413758e38ca9e13e71544ce7))
* **guide:** E157 review 5 — a trust verdict is recorded on request, --force is asked, and a bare command takes its default ([3e33d03](https://github.com/abdelrahmannasr/yadflow/commit/3e33d0336dbea9c672ae2c5c9a2d90125888a18d))
* **guide:** E157 review 6 — --solo/--team on setup switch the mode, and a person's word is recorded on request ([371aacd](https://github.com/abdelrahmannasr/yadflow/commit/371aacdd045c1207b4c2c6103c6e4c31d038bdc2))
* **guide:** E157 review 7 — setup is the person's until E159, and a push is always asked ([c505f05](https://github.com/abdelrahmannasr/yadflow/commit/c505f053db9db798f9bde2de674bf26079ba4c97))
* **guide:** E157 review 8 — the halt reason from the build-state, and on-request kept under a push ([8bcfa12](https://github.com/abdelrahmannasr/yadflow/commit/8bcfa12b7b94ff13ccd87d34161fa4e431eae716))
* **guide:** E157 review 9 — reaches() never raises CI's or removed commands, and onRequest is tested ([87b7005](https://github.com/abdelrahmannasr/yadflow/commit/87b7005f6592b7359618ce65faef4e41fdc1a1e8))
* **lifecycle:** E157 review 1 — descriptions true with no platform and in plain words ([ba94afc](https://github.com/abdelrahmannasr/yadflow/commit/ba94afc1c5dfeab842098bc92addb2d2638240ce))
* **node:** E161 review 1 — the running-Node test fits the 18/20 legs; a failed move removes only what it made; folder modes kept; docs on Node 22 as the deploy ([b123c12](https://github.com/abdelrahmannasr/yadflow/commit/b123c12711450bbe1a5fab916464255ba731bdd3))
* **node:** E161 review 2 — a read-only folder is filled before its mode is set, and every removal in the move opens folders first ([7897118](https://github.com/abdelrahmannasr/yadflow/commit/789711890723afcb08d67a0327bbbedbe391f0ee))
* **release:** the release check passes on Node 24 — coverage prints TAP, and a missing summary never stops the check ([37980aa](https://github.com/abdelrahmannasr/yadflow/commit/37980aa10b33e1d30f2aeaf8945a201c48eaa07e))
* **update:** E157 update review 1 — every repo checked before it is written, and upkeep never loops ([1f3bd17](https://github.com/abdelrahmannasr/yadflow/commit/1f3bd17461e037f5ae10959145c022a41b40eb58))
* **update:** E157 update review 11 — the hook script and the entry that runs it land together ([ffaeec2](https://github.com/abdelrahmannasr/yadflow/commit/ffaeec2fa7cacf982bd8561f2464508c96dd7448))
* **update:** E157 update review 12 — no settings row when yad's entries are already committed ([87a504a](https://github.com/abdelrahmannasr/yadflow/commit/87a504adb57214ae8e341816958cc16b068a59ff))
* **update:** E157 update review 2 — all or nothing, and upkeep read per repo ([f555cb4](https://github.com/abdelrahmannasr/yadflow/commit/f555cb447e6f40d537a8359b8df98e8c35976846))
* **update:** E157 update review 3 — one list of repos for the run and the guide ([c01f6df](https://github.com/abdelrahmannasr/yadflow/commit/c01f6df28424facff4c3c5e6b3376af962e505ef))
* **update:** E157 update review 4 — no upkeep for an unwired repo, and no run while any repo would stop it ([86ad9b1](https://github.com/abdelrahmannasr/yadflow/commit/86ad9b1d4dec4284475802622632e0c3f6905de0))
* **update:** E157 update review 6 — a reason and hint for every held or half-done repo ([a69cbd7](https://github.com/abdelrahmannasr/yadflow/commit/a69cbd77cbcc5ff640aac4777c63096d797a0c6e))
* **update:** E157 update review 7 — never held forever, never a downgrade, a person's files kept ([92bdacb](https://github.com/abdelrahmannasr/yadflow/commit/92bdacb0036f2897293eda0811cef535ed6db72c))
* **update:** E157 update review 8 — no part lists, no crash on a reshaped skill, a true hint after a failed push ([7eba6c0](https://github.com/abdelrahmannasr/yadflow/commit/7eba6c084b546433c63bb8f4fed5a8421dce8386))
* **update:** E157 update review 9 — the kept count names only files back in place ([e95afa8](https://github.com/abdelrahmannasr/yadflow/commit/e95afa8427ade0712de6ab356e9a2307479722a5))


### Features

* **agents:** E158 — the agent guard, pre-approved reads, and reports from the agent ([204b327](https://github.com/abdelrahmannasr/yadflow/commit/204b327331b7531a044f615784a745b65698a70d))
* **agents:** E158 — the yadflow rules block in AGENTS.md and CLAUDE.md ([0ab3563](https://github.com/abdelrahmannasr/yadflow/commit/0ab356372e4569305d74a46fa927791c83b381a7))
* **agents:** E158b — the agent guard and the read-only allow list in every connected code repo ([777d9c9](https://github.com/abdelrahmannasr/yadflow/commit/777d9c9071ff8bf92b7142cacaa08fba574820c3))
* **agents:** E159 — every setup question has a flag; a --json run missing one is refused before any write, with the questions ([9d42e0e](https://github.com/abdelrahmannasr/yadflow/commit/9d42e0e64da014c04da4c26b3bcc88adf5500d65))
* **agents:** E160a — yad signing check reads whether commits will be signed and Verified; the doctor line; closes [#432](https://github.com/abdelrahmannasr/yadflow/issues/432) ([eaf8647](https://github.com/abdelrahmannasr/yadflow/commit/eaf8647830d80f5cd640e6eec08f9b0a6205fd6b))
* **agents:** E160b — yad ci check reads whether yad's checks will hold a merge, for the Product and each repo ([50b44b1](https://github.com/abdelrahmannasr/yadflow/commit/50b44b1b473c7b612140a7eff1bab9332d6974d1))
* **guide:** E157 upkeep — the guide puts the update first when the install is behind ([68ada64](https://github.com/abdelrahmannasr/yadflow/commit/68ada6475ecc91410bf830947fb5a86384cd4e7d))
* **guide:** E157 yad guide — the step brief an AI agent reads before each step ([86bfff4](https://github.com/abdelrahmannasr/yadflow/commit/86bfff42083e393146596093f6cdc04a2b54b35f))
* **lifecycle:** E157 default 2 — what each step is for and who does it ([ad4f301](https://github.com/abdelrahmannasr/yadflow/commit/ad4f301702107e9a6b98911e12bf6dcafb325769))
* **node:** E161 — Node 22 is the supported line; 18 and 20 warn, and leave in yadflow 5 ([6bedc41](https://github.com/abdelrahmannasr/yadflow/commit/6bedc4112e0a1f191e2271aeef2600ebe0af7463))
* **skills:** E158 — the yad-guide skill ([144d963](https://github.com/abdelrahmannasr/yadflow/commit/144d9635477503b8393bc7ae2daba1392255a256))
* **update:** E157 yad update --open-pr — the update on its own branch, with a PR/MR per repo ([db4d8eb](https://github.com/abdelrahmannasr/yadflow/commit/db4d8eb4bbbba9ef6245bd697e073179331174d8))

# [4.7.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.6.0...v4.7.0) (2026-10-27)


### Bug Fixes

* **backfill:** [#384](https://github.com/abdelrahmannasr/yadflow/issues/384) review 1 — say "again, fresh" where a tree is unreadable, and name the old-git messages ([12adb7a](https://github.com/abdelrahmannasr/yadflow/commit/12adb7a2df7b5e45712fb3926c6e7c1bca670fdc))
* **backfill:** [#384](https://github.com/abdelrahmannasr/yadflow/issues/384) review 2 — every git step gives one fix, a fresh full checkout ([0f77fa3](https://github.com/abdelrahmannasr/yadflow/commit/0f77fa3e523034264dd6bdd1bba142f34dced67e))
* **backfill:** the git-plumbing failure messages say what to change ([#384](https://github.com/abdelrahmannasr/yadflow/issues/384)) ([537e620](https://github.com/abdelrahmannasr/yadflow/commit/537e620f40a58ce3551724ab5e09d661b5f8d8e3))
* **build:** [#348](https://github.com/abdelrahmannasr/yadflow/issues/348) review 1 — pin on the tasks step too, and never through a linked .specify ([a197746](https://github.com/abdelrahmannasr/yadflow/commit/a19774604be348e0f7401d8ac5d8414db1fe4605))
* **checks:** [#351](https://github.com/abdelrahmannasr/yadflow/issues/351) review 1 — gh errors read from the exit status, advice true on every path, page matches the scripts ([bde1aa8](https://github.com/abdelrahmannasr/yadflow/commit/bde1aa83c0b5092854abc1e290dac10a657c0fc1))
* **checks:** [#351](https://github.com/abdelrahmannasr/yadflow/issues/351) review 2 — the Product-path fix names the file that was read, and when it counts ([a48753c](https://github.com/abdelrahmannasr/yadflow/commit/a48753cbaa7ed53a9ae9e126f3a0850c5b3bb581))
* **checks:** [#351](https://github.com/abdelrahmannasr/yadflow/issues/351) review 3 — the tracked-link texts name the file that was read too ([3001fca](https://github.com/abdelrahmannasr/yadflow/commit/3001fca053363c9096a452c6dfe92d7eac3b89d7))
* **checks:** [#351](https://github.com/abdelrahmannasr/yadflow/issues/351) review 4 — the record named as the source in every Product-path text; an empty script fails ([b77fe34](https://github.com/abdelrahmannasr/yadflow/commit/b77fe34a1506cb126270e85a03ae8abf9b1a737b))
* **checks:** [#351](https://github.com/abdelrahmannasr/yadflow/issues/351) review 5 — a kept Product the gate fell back to is not blamed on the record ([1724615](https://github.com/abdelrahmannasr/yadflow/commit/1724615dcebfe20975910c264be2f4cf520f5667))
* **checks:** [#368](https://github.com/abdelrahmannasr/yadflow/issues/368) review 1 — member-check reads the member files as the merge holds them ([3493d19](https://github.com/abdelrahmannasr/yadflow/commit/3493d19d19a69d961d52252d46ccb78def470106))
* **checks:** [#368](https://github.com/abdelrahmannasr/yadflow/issues/368) review 2 — on an older git, member changes fail closed once the base has moved on ([b9fc98a](https://github.com/abdelrahmannasr/yadflow/commit/b9fc98afb734ea22613ad8820859dfc9d89de42a))
* **checks:** [#368](https://github.com/abdelrahmannasr/yadflow/issues/368) review 3 — on an older git, a folder the base moved into the members folder fails closed when the branch adds to it ([a648551](https://github.com/abdelrahmannasr/yadflow/commit/a64855180d0455a6e92e8b85bb00ddbb667f8d73))
* **checks:** [#368](https://github.com/abdelrahmannasr/yadflow/issues/368) review 4 — the folder-move rule follows git: every gone parent folder, never one still there ([c6000cb](https://github.com/abdelrahmannasr/yadflow/commit/c6000cb34b8c0b88714b13e1e25c9447966de1f9))
* **checks:** [#382](https://github.com/abdelrahmannasr/yadflow/issues/382) review — the fixes name where --fix --push reaches, and a path the gate cannot read says to change it ([dda1e07](https://github.com/abdelrahmannasr/yadflow/commit/dda1e0772a52110bfd1d56b9bf395306d0ae9d95))
* **checks:** [#382](https://github.com/abdelrahmannasr/yadflow/issues/382) review 2 — the gate and yad run checks refuse the same paths, and the untrack command can be pasted ([e151aaa](https://github.com/abdelrahmannasr/yadflow/commit/e151aaaf61bf7b048d56f173def433bde3ee1ac7))
* **checks:** [#382](https://github.com/abdelrahmannasr/yadflow/issues/382) review 3 — yad run checks reads path and git_url as the gate does ([6de0bb1](https://github.com/abdelrahmannasr/yadflow/commit/6de0bb1c1142e50d4b279aea67e081b39eb953bb))
* **checks:** [#382](https://github.com/abdelrahmannasr/yadflow/issues/382) review 4 — yad run checks reads the record only as the gate does, and an escaped git_url says the fix that works ([e90e905](https://github.com/abdelrahmannasr/yadflow/commit/e90e905bb090ebe3aaba422e523846101d3a2b37))
* **checks:** [#382](https://github.com/abdelrahmannasr/yadflow/issues/382) review 5 — one reader of the record in yad run checks, and the escaped git_url note comes before the token ([e1ab3a7](https://github.com/abdelrahmannasr/yadflow/commit/e1ab3a760ecccbbdb33c47b47e638d2e73acb277))
* **checks:** [#382](https://github.com/abdelrahmannasr/yadflow/issues/382) review 6 — yad run checks counts only ASCII spaces and reads past a NUL, as the gate does ([7c171e8](https://github.com/abdelrahmannasr/yadflow/commit/7c171e8a0e3b9fa2376e3feb9d55ec89098da8af))
* **checks:** [#385](https://github.com/abdelrahmannasr/yadflow/issues/385) review — the message gives an example branch, and the docs say one branch per artifact ([137d8e5](https://github.com/abdelrahmannasr/yadflow/commit/137d8e5979d47e9d3c8efe88186c178a7793388b))
* **checks:** [#385](https://github.com/abdelrahmannasr/yadflow/issues/385) review 2 — test the pr-template Foundation text, and the docs name what ledger-guard still refuses ([1ad2e4c](https://github.com/abdelrahmannasr/yadflow/commit/1ad2e4c5ee68507a90b552016ff8ab12af9d6daf))
* **checks:** a gate-exempt entry counts only when git reads it back as itself ([#410](https://github.com/abdelrahmannasr/yadflow/issues/410)) ([72b3b5b](https://github.com/abdelrahmannasr/yadflow/commit/72b3b5bc87ab667f05637414cfc903c11d7dcfcf))
* **checks:** commit-message says how to reword a failing commit, then force-push ([#386](https://github.com/abdelrahmannasr/yadflow/issues/386)) ([89a20f2](https://github.com/abdelrahmannasr/yadflow/commit/89a20f247be07bb8b21b52e504b3dd255b6b180c))
* **checks:** contract-check names yad commit --contract-change for the trailer ([#386](https://github.com/abdelrahmannasr/yadflow/issues/386)) ([a7fe040](https://github.com/abdelrahmannasr/yadflow/commit/a7fe040466d92f02cba4d43b9db7bce4ea3f1028))
* **checks:** failure messages say what to change ([#351](https://github.com/abdelrahmannasr/yadflow/issues/351)) ([3912554](https://github.com/abdelrahmannasr/yadflow/commit/3912554291f95d1779a9c94292393e457f420f72))
* **checks:** gate-exempt accepts a full 64-character SHA in a SHA-256 repo ([#410](https://github.com/abdelrahmannasr/yadflow/issues/410)) ([72d4f61](https://github.com/abdelrahmannasr/yadflow/commit/72d4f61f1afb7631b58b33f6d2339bcbba639b56))
* **checks:** gate-exempt says the list changed only when git diff says so ([#410](https://github.com/abdelrahmannasr/yadflow/issues/410)) ([ca8670e](https://github.com/abdelrahmannasr/yadflow/commit/ca8670e5ffb07b3b6a5673cf330b04149cc6047a))
* **checks:** gate-exempt takes full SHAs only — a tag named like a short one stood in for another commit ([#410](https://github.com/abdelrahmannasr/yadflow/issues/410)) ([713b81c](https://github.com/abdelrahmannasr/yadflow/commit/713b81c69c7f65f7b89f9cbbaf2ae718a8fdf5af))
* **checks:** member-check reads the change as the merge into the base makes it ([#368](https://github.com/abdelrahmannasr/yadflow/issues/368)) ([9da6d3a](https://github.com/abdelrahmannasr/yadflow/commit/9da6d3aae25b5b209eda22943dc7b1dc8cf09256)), closes [#363](https://github.com/abdelrahmannasr/yadflow/issues/363)
* **checks:** one SHA exemption shared by spec-link, lineage-check, epic-open and reconcile-debt ([#410](https://github.com/abdelrahmannasr/yadflow/issues/410)) ([74b27fc](https://github.com/abdelrahmannasr/yadflow/commit/74b27fc481ea39fc4be51aad6abe76efe718eea1))
* **checks:** package-manager names where package.json is broken, and a line break as a line break ([7b21e27](https://github.com/abdelrahmannasr/yadflow/commit/7b21e27c94ea96b4c267c54945d55aeac6944b52)), closes [#383](https://github.com/abdelrahmannasr/yadflow/issues/383)
* **checks:** package-manager review 1 — text after the closing brace is placed too, and a message with no place says so ([98be360](https://github.com/abdelrahmannasr/yadflow/commit/98be36086340bdc36bb281fd24ffd2c66691759a))
* **checks:** package-manager review 2 — the place is read only at the end of the parser message, and a control character in packageManager is refused ([5e968eb](https://github.com/abdelrahmannasr/yadflow/commit/5e968eb6765761f789d138e4994d359f5d16c811))
* **checks:** package-manager review 3 — zero-width and text-direction characters are refused too, and the docs explain the words ([72d5ec8](https://github.com/abdelrahmannasr/yadflow/commit/72d5ec803fe0a498a73db57281122b6a3b604984))
* **checks:** package-manager review 4 — one list of unsafe characters for the parser message and the packageManager value ([b8741f0](https://github.com/abdelrahmannasr/yadflow/commit/b8741f025aeabc6544653650595058ea5cef7eb4))
* **checks:** package-manager review 5 — an unreadable package.json says so, and the tests try every end of the unsafe list ([1804aa0](https://github.com/abdelrahmannasr/yadflow/commit/1804aa085b6aee84f1b2cc76d6f257700b39499a))
* **checks:** pr-template — a 404 names the merge request's project, not "this" one ([#343](https://github.com/abdelrahmannasr/yadflow/issues/343) review 5) ([4f26927](https://github.com/abdelrahmannasr/yadflow/commit/4f26927b3a1b5d254e43477867907c57b6483925))
* **checks:** pr-template full read — a refused variable is told to fix it, a branch pipeline is not a fork, no temp folder is a reason ([#343](https://github.com/abdelrahmannasr/yadflow/issues/343) review 2) ([36999a4](https://github.com/abdelrahmannasr/yadflow/commit/36999a4e7e79dbf3bd64970c1f49af4f924f9930))
* **checks:** pr-template full read — advice only where a token change helps, per answer; no temp folder is a FAIL that says so ([#343](https://github.com/abdelrahmannasr/yadflow/issues/343) review 3) ([8d78d46](https://github.com/abdelrahmannasr/yadflow/commit/8d78d469e43ad28dea87190c23baa65d48d06381))
* **checks:** pr-template full read — GitLab's own cut flag, the trap at once, fork and no-description notes; tests ([#343](https://github.com/abdelrahmannasr/yadflow/issues/343) review 1) ([5b3b341](https://github.com/abdelrahmannasr/yadflow/commit/5b3b341bf522941dd78b29b420daeb15191a4347))
* **checks:** pr-template full read — the fork note only for a refusal, a 401 not over-explained ([#343](https://github.com/abdelrahmannasr/yadflow/issues/343) review 4) ([9b8d554](https://github.com/abdelrahmannasr/yadflow/commit/9b8d554ede79dbf269bed1320ff860fbe693fe3e))
* **checks:** pr-template reads the whole GitLab MR description ([#343](https://github.com/abdelrahmannasr/yadflow/issues/343)) ([3004675](https://github.com/abdelrahmannasr/yadflow/commit/3004675700e040fef61a8798555533c98c057bb8))
* **checks:** product-checkout failures say what to change ([518cbb7](https://github.com/abdelrahmannasr/yadflow/commit/518cbb727b7e3a12d8bb960b4f9a71c98149a4dc)), closes [#382](https://github.com/abdelrahmannasr/yadflow/issues/382)
* **checks:** reconcile-debt names each ledger's full path and yad reconcile check ([#386](https://github.com/abdelrahmannasr/yadflow/issues/386)) ([2996835](https://github.com/abdelrahmannasr/yadflow/commit/2996835a0f18a38aaf3e7811616feae0cbae30b7))
* **checks:** reconcile-debt's hint says each file listed above, not that file ([#386](https://github.com/abdelrahmannasr/yadflow/issues/386)) ([a6b146c](https://github.com/abdelrahmannasr/yadflow/commit/a6b146cc735e7f0baa7daa8a980d6154ebc50377))
* **checks:** the gate-exempt note says an entry is not the full SHA of a commit here ([#410](https://github.com/abdelrahmannasr/yadflow/issues/410)) ([c064cad](https://github.com/abdelrahmannasr/yadflow/commit/c064cad1bd20d491be0ce6d4b3f8a56087dffe49))
* **checks:** the product-settings message names yad migrate --apply --keep product ([#386](https://github.com/abdelrahmannasr/yadflow/issues/386)) ([9c29e93](https://github.com/abdelrahmannasr/yadflow/commit/9c29e93c3dc47e5e170892b6d3e56ff2c822f004))
* **checks:** the Shape-artifact branch failure says how to move the change ([0a28818](https://github.com/abdelrahmannasr/yadflow/commit/0a28818ed3f2b829aea0224c09fa12515f6eb89f)), closes [#385](https://github.com/abdelrahmannasr/yadflow/issues/385)
* **ci:** GitLab jobs take their Node line from YAD_NODE_VERSION ([#364](https://github.com/abdelrahmannasr/yadflow/issues/364)) ([6a7fdb8](https://github.com/abdelrahmannasr/yadflow/commit/6a7fdb827da70cbc9ace481ebec0993335d07759))
* **cli:** [#349](https://github.com/abdelrahmannasr/yadflow/issues/349) follow-ups — yad status reads a worktree as its repo, and yad next skips a step that is not one ([eea0b93](https://github.com/abdelrahmannasr/yadflow/commit/eea0b93c968581a07a08a2d704bca4704f21f2c4))
* **cli:** [#349](https://github.com/abdelrahmannasr/yadflow/issues/349) follow-ups review 1 — a lane that is not an object reads as not started, never a crash ([b34ea3a](https://github.com/abdelrahmannasr/yadflow/commit/b34ea3aa973d0f320af5434c06dc1101e2302efe))
* **cli:** [#349](https://github.com/abdelrahmannasr/yadflow/issues/349) review 1 — finished is the engine's shipped rule, bad lanes never crash, and every line is plain text ([0c5cd40](https://github.com/abdelrahmannasr/yadflow/commit/0c5cd40cbe25977b87fcbcba7a3fe7e2a259b6ab))
* **cli:** [#349](https://github.com/abdelrahmannasr/yadflow/issues/349) review 2 — a re-opened step keeps a shipped epic listed, and an unreadable registry is unknown, not none ([c31518c](https://github.com/abdelrahmannasr/yadflow/commit/c31518c6a33c676ef99f4d00cf961feb57903cdf))
* **cli:** [#349](https://github.com/abdelrahmannasr/yadflow/issues/349) review 3 — here names the bound skill, and an open Shape step keeps an epic listed ([d5e2fa4](https://github.com/abdelrahmannasr/yadflow/commit/d5e2fa4a2157ae95359e4edba11befa34f228498))
* **cli:** [#349](https://github.com/abdelrahmannasr/yadflow/issues/349) review 4 — a shipped epic held open by a Shape step names that step ([3c2e94b](https://github.com/abdelrahmannasr/yadflow/commit/3c2e94b1f21f3690f768b7077e1d09b4ed76d0c0))
* **cli:** [#349](https://github.com/abdelrahmannasr/yadflow/issues/349) review 5 — the review of an author step already named is not listed as open ([dc38925](https://github.com/abdelrahmannasr/yadflow/commit/dc38925ebb184698a18647393a7727228cf3c8a1))
* **cli:** follow-ups review 1 — a follow-up name counts only after the task ships ([36b84c1](https://github.com/abdelrahmannasr/yadflow/commit/36b84c15db4497d9f7ea2fe7cf5394e10a8f5fe3)), closes [#350](https://github.com/abdelrahmannasr/yadflow/issues/350)
* **cli:** follow-ups review 2 — one own-PR rule for merged and ship ([dc06fcf](https://github.com/abdelrahmannasr/yadflow/commit/dc06fcf713a100fc3b63c38bcb5d611ac283cd70)), closes [#350](https://github.com/abdelrahmannasr/yadflow/issues/350)
* **cli:** follow-ups review 3 — the PR asked about always counts in the own-PR rule ([693d944](https://github.com/abdelrahmannasr/yadflow/commit/693d94449277ec05e8344a0584aac9a744eea2b6)), closes [#350](https://github.com/abdelrahmannasr/yadflow/issues/350)
* **cli:** follow-ups review 4 — the own-PR rule runs however yad build merged chose the PR ([231b341](https://github.com/abdelrahmannasr/yadflow/commit/231b341b42ff973b5ba8bc24b0f437b23db7e5bc)), closes [#350](https://github.com/abdelrahmannasr/yadflow/issues/350)
* **cli:** grouped PRs — a git failure reading trailers says to check git, not to log in ([76f4264](https://github.com/abdelrahmannasr/yadflow/commit/76f4264041722fc95431cb9835d92f32b17be601)), closes [#350](https://github.com/abdelrahmannasr/yadflow/issues/350)
* **cli:** grouped PRs review 1 — Task: trailers read as git and spec-link read them ([ce4f408](https://github.com/abdelrahmannasr/yadflow/commit/ce4f40843ae9f0833b0950cc2eb65c6ea98b139e)), closes [#350](https://github.com/abdelrahmannasr/yadflow/issues/350)
* **cli:** grouped PRs review 2 — platform commit messages read by git's own trailer parser ([3a85d71](https://github.com/abdelrahmannasr/yadflow/commit/3a85d71ee19063f5a892471c04f604b1e58bc4f0)), closes [#350](https://github.com/abdelrahmannasr/yadflow/issues/350)
* **cli:** grouped PRs review 3 — whole GitHub commit messages; trailers read in the repo; a git failure is a failed read ([f43fb93](https://github.com/abdelrahmannasr/yadflow/commit/f43fb938712490a33b1c587bde21a59e0f3c888a)), closes [#350](https://github.com/abdelrahmannasr/yadflow/issues/350)
* **cli:** yad build — a repo with no lane is refused by done; trust collision; --pr required; help text ([a4cb65f](https://github.com/abdelrahmannasr/yadflow/commit/a4cb65f0447e60865645726d0aa83e4ca84c030a))
* **cli:** yad build — an automatic close names the run that earned it ([19f0b9f](https://github.com/abdelrahmannasr/yadflow/commit/19f0b9fe7e60820c0fd21a43347658e69dab1894))
* **cli:** yad build final review — what a PR merged is checked; the commit's own date; the dial in force ([745e0b0](https://github.com/abdelrahmannasr/yadflow/commit/745e0b028674b8aa1fdf08c016a2ba209e583f93))
* **cli:** yad build merged review 1 — merged only when build ship would accept it ([c8db347](https://github.com/abdelrahmannasr/yadflow/commit/c8db34787aa13869621e5e0f9d1879b0b0af3d65)), closes [#355](https://github.com/abdelrahmannasr/yadflow/issues/355)
* **cli:** yad build merged review 2 — the site entry names its readers; a read never says recorded ([86c791e](https://github.com/abdelrahmannasr/yadflow/commit/86c791e9bda622f7d70d09f7d50f36ed19431664)), closes [#355](https://github.com/abdelrahmannasr/yadflow/issues/355)
* **cli:** yad build merged review 3 — the ship-file rule is shared; --pr --ship warns once ([4e1a770](https://github.com/abdelrahmannasr/yadflow/commit/4e1a770cdcaa51443be1b3c506c5034d599fba7b)), closes [#355](https://github.com/abdelrahmannasr/yadflow/issues/355)
* **cli:** yad build merged review 4 — the no-task branch warning is kept for an open or closed PR ([0cb2b5f](https://github.com/abdelrahmannasr/yadflow/commit/0cb2b5f46aeaa15a983269886e50d4870068d6a5)), closes [#355](https://github.com/abdelrahmannasr/yadflow/issues/355)
* **cli:** yad build review 1 — done refuses what would leave the readers disagreeing; ship never reads the Product's PR ([7f4e38f](https://github.com/abdelrahmannasr/yadflow/commit/7f4e38fdaf515fee398aa49be6ed18e20871ec53)), closes [#n](https://github.com/abdelrahmannasr/yadflow/issues/n)
* **cli:** yad build review 2 — the status line as every reader reads it; one story file named for its id; done only in Build ([aa7e6c4](https://github.com/abdelrahmannasr/yadflow/commit/aa7e6c41b14b4c1769ef61036c2d5cf327c12ce0))
* **cli:** yad build review 3 — an empty lane is not shipped; tasks read from a branch as yad-implement names it; clones matched by repo path ([78b4f95](https://github.com/abdelrahmannasr/yadflow/commit/78b4f9501db8cf8b75999fac341fd77233ac6a0d))
* **cli:** yad build review 4 — the expected task matched first; a failed status write puts the lanes back ([53de4a8](https://github.com/abdelrahmannasr/yadflow/commit/53de4a8fa0260328068be7345ba426bf1d038582))
* **cli:** yad build review 5 — a no-PR ship names its task by the reconcile rules; reopen starts at implement and remembers its task ([645420c](https://github.com/abdelrahmannasr/yadflow/commit/645420cac8ef66cd559169be0fad5a0a0ffa4594)), closes [#N](https://github.com/abdelrahmannasr/yadflow/issues/N) [#N](https://github.com/abdelrahmannasr/yadflow/issues/N)
* **cli:** yad build review 6 — a PR merge is told from an issue citation; the by-hand ship is checked too; a run closes one step once ([bfd82bf](https://github.com/abdelrahmannasr/yadflow/commit/bfd82bf57f50eb07c2ff855137d36b3c0c6511c1)), closes [#N](https://github.com/abdelrahmannasr/yadflow/issues/N) [#N](https://github.com/abdelrahmannasr/yadflow/issues/N)
* **cli:** yad build review 7 — no-PR ships ask the platform which PR merged the commit; a repeated close is idempotent ([9688309](https://github.com/abdelrahmannasr/yadflow/commit/96883093d259d111ddf443267f65ab27acda269f)), closes [#N](https://github.com/abdelrahmannasr/yadflow/issues/N)
* **cli:** yad build sync — a build-state of the wrong shape is build ship's to refuse, not "no lane" ([9ebd1b5](https://github.com/abdelrahmannasr/yadflow/commit/9ebd1b5cbac217c72842c97e395ff2d3eaff8c77)), closes [#365](https://github.com/abdelrahmannasr/yadflow/issues/365)
* **cli:** yad build sync review 1 — only tracked stories; what was not read is never an all-clear ([cc99467](https://github.com/abdelrahmannasr/yadflow/commit/cc994671664142767242d8c803cedb5a63dc3df0)), closes [#365](https://github.com/abdelrahmannasr/yadflow/issues/365)
* **cli:** yad build sync review 2 — a skipped lane or an unreadable build-state gets its own refusal ([0d6029d](https://github.com/abdelrahmannasr/yadflow/commit/0d6029dbfc9323f531036dfc0fddae3ca202b70d)), closes [#365](https://github.com/abdelrahmannasr/yadflow/issues/365)
* **cli:** yad open-pr --via auto review 1 — only the current checks close for this task counts ([d6bf266](https://github.com/abdelrahmannasr/yadflow/commit/d6bf2668f49224c705faf81641e8cb82f05211dc)), closes [#356](https://github.com/abdelrahmannasr/yadflow/issues/356)
* **cli:** yad open-pr --via auto review 2 — the branch's task is read in any case and folder ([22667f3](https://github.com/abdelrahmannasr/yadflow/commit/22667f3a9c7c88a88210c929597b369b0e5d355f)), closes [#356](https://github.com/abdelrahmannasr/yadflow/issues/356)
* **cli:** yad open-pr --via auto review 3 — the longest task id a branch carries; the body names it ([323e3b6](https://github.com/abdelrahmannasr/yadflow/commit/323e3b65a449f0f57fb638cece568ed198042000)), closes [#356](https://github.com/abdelrahmannasr/yadflow/issues/356)
* **cli:** yad open-pr --via auto review 4 — every reading of the branch name, kept when the story exists ([13611ed](https://github.com/abdelrahmannasr/yadflow/commit/13611ed09c371245b6934c121b6dbee9c56f5bf6)), closes [#356](https://github.com/abdelrahmannasr/yadflow/issues/356)
* **cli:** yad open-pr --via auto review 5 — the branch must carry the task; --task only confirms it ([c6e4ec1](https://github.com/abdelrahmannasr/yadflow/commit/c6e4ec11a0efb8b5c6b41a1e6e24ef053fd3f85c)), closes [#356](https://github.com/abdelrahmannasr/yadflow/issues/356)
* **cli:** yad run checks review 1 — safe branch names, a real stop, SSH signatures, CI's path rules, Product copy only for its gates ([cb4150b](https://github.com/abdelrahmannasr/yadflow/commit/cb4150b11b8de16ab4db9a377b95c934747fc0dd))
* **cli:** yad run checks review 2 — a stop is a signal yad got, the Product copy only for its gates, the clone's default branch ([aec4b74](https://github.com/abdelrahmannasr/yadflow/commit/aec4b7429d291a9fff1ecad8b51524192ffb12e3))
* **cli:** yad run checks review 3 — a reused process id is not a live run; the killed run's folder goes with its copy ([3b2bb37](https://github.com/abdelrahmannasr/yadflow/commit/3b2bb37e7f221f24b5c424d7c4c999e43b9d16d8))
* **cli:** yad run checks review 4 — the run's record lives in the git folder; renames in the uncommitted list ([90d2345](https://github.com/abdelrahmannasr/yadflow/commit/90d2345012f5b93195494259e677132251cb5d0b))
* **cli:** yad run checks review 5 — a run removes only what it wrote ([e0a0228](https://github.com/abdelrahmannasr/yadflow/commit/e0a02282f8973e12ee528dd377434d3d3bb7eb12))
* **cli:** yad run checks review 6 — making the folder is the claim; parents removed on Windows too ([98eea10](https://github.com/abdelrahmannasr/yadflow/commit/98eea10c8b7b4e6c9d5dd0f050d8c2cc1a7282bf))
* **cli:** yad run checks review 7 — what mkdir made is what is removed; a copy removed mid-read is named ([a638e0b](https://github.com/abdelrahmannasr/yadflow/commit/a638e0b36037f2a1f79d2c76acb6c3af6861b0e5))
* **cli:** yad run checks review 8 — mkdir's Windows long path read as path.join writes it ([4ceeb3f](https://github.com/abdelrahmannasr/yadflow/commit/4ceeb3f3846a3be38eb1f6672d521e0641507af7))
* **contract-check:** [#380](https://github.com/abdelrahmannasr/yadflow/issues/380) review 1 — a deletion the reasons advise needs the trailer, and inheritedFrom is an epic ID ([917cb7b](https://github.com/abdelrahmannasr/yadflow/commit/917cb7be564230f2bb21f140ef324d3eeee1c13e))
* **contract-check:** [#380](https://github.com/abdelrahmannasr/yadflow/issues/380) review 2 — a move needs the trailer too, and the first spec cannot be declared past ([410c319](https://github.com/abdelrahmannasr/yadflow/commit/410c3196433b2ff235a4afbec83d2a1d04275e5e))
* **contract-check:** the git messages and every quote reason say what to change ([#380](https://github.com/abdelrahmannasr/yadflow/issues/380)) ([412554b](https://github.com/abdelrahmannasr/yadflow/commit/412554b20bb58962d6ca72acf7e566adf38c6b74))
* **docs:** raise the docs shell version to 0.0.4 for the vite bump ([1989345](https://github.com/abdelrahmannasr/yadflow/commit/1989345c93343bc830a10aa859dbdf24bd3c0db7))
* **doctor,checks:** YAD_PRODUCT_TOKEN review 1 ([#345](https://github.com/abdelrahmannasr/yadflow/issues/345)) ([1dfb8de](https://github.com/abdelrahmannasr/yadflow/commit/1dfb8deb093d51429c24a718867a33f929d45061))
* **doctor,checks:** YAD_PRODUCT_TOKEN review 2 ([#345](https://github.com/abdelrahmannasr/yadflow/issues/345)) ([5e4b843](https://github.com/abdelrahmannasr/yadflow/commit/5e4b843f64f07ac5b93d7e3dd1cfaffda0975049))
* **doctor:** an expired Product token is said for 30 days, not forever; tests for the default-branch record and the clone user ([#345](https://github.com/abdelrahmannasr/yadflow/issues/345) review 3) ([600c6ee](https://github.com/abdelrahmannasr/yadflow/commit/600c6eecba67fcb2234f03516186f726bad2b977))
* **doctor:** name --overwrite-local for an edited fragment, warn once per shared file; runner docs ([#364](https://github.com/abdelrahmannasr/yadflow/issues/364) review 1) ([f742382](https://github.com/abdelrahmannasr/yadflow/commit/f742382489bdabc92bf152b4ca54f755a333b347))
* **fold:** the fold commit's scope is the epic ID in lowercase, so it passes commit-message ([#413](https://github.com/abdelrahmannasr/yadflow/issues/413)) ([2ad0eef](https://github.com/abdelrahmannasr/yadflow/commit/2ad0eefe90954bafa10582b42721fc001d8d1846))
* **gate:** [#115](https://github.com/abdelrahmannasr/yadflow/issues/115) review 3 — in an epic worktree, gate ci never skips its check for want of a default branch ([d994e01](https://github.com/abdelrahmannasr/yadflow/commit/d994e01e88602f391c29ff1a05cff63d158e8db6))
* **gate:** [#322](https://github.com/abdelrahmannasr/yadflow/issues/322) review 1 — later review PRs are retired too, the gates pass again in order, and a seeded lane counts as Build ([a4c15f6](https://github.com/abdelrahmannasr/yadflow/commit/a4c15f6840a9f670c03208de8e72eeee36786a07))
* **gate:** [#322](https://github.com/abdelrahmannasr/yadflow/issues/322) review 2 — every review PR up to the platform's newest is retired, a held review is not read, and the suite is green ([36d2e1e](https://github.com/abdelrahmannasr/yadflow/commit/36d2e1ece02cd108cae14d7bb18e31d8e81bd10e))
* **gate:** [#322](https://github.com/abdelrahmannasr/yadflow/issues/322) review 3 — once the reopened step passes again, every later review opened before is retired ([73408da](https://github.com/abdelrahmannasr/yadflow/commit/73408dad7795654915ea9d1d1e7beb5c142954d2))
* **gate:** [#322](https://github.com/abdelrahmannasr/yadflow/issues/322) review 4 — on a reopened epic every earlier step must pass, and each walked-back review that passes retires the later reviews opened before ([0372482](https://github.com/abdelrahmannasr/yadflow/commit/0372482845a0b74a34552de5a2e66a30005907ab))
* **gate:** [#322](https://github.com/abdelrahmannasr/yadflow/issues/322) review 5 — every review after the reopened step retires the reviews it held, walked back or not ([2eaaaf3](https://github.com/abdelrahmannasr/yadflow/commit/2eaaaf34cff377568b5772068e5ddb4070347d74))
* **gate:** [#322](https://github.com/abdelrahmannasr/yadflow/issues/322) review 6 — every review after the reopened step stamps when it passes, kept ones too ([fb1f08a](https://github.com/abdelrahmannasr/yadflow/commit/fb1f08a644ccec1e79275e576db21024aef64d13))
* **gate:** [#322](https://github.com/abdelrahmannasr/yadflow/issues/322) review 7 — a step resumed late beside finished work retires nothing when its review passes ([83e9c82](https://github.com/abdelrahmannasr/yadflow/commit/83e9c8278e302c1c6368851416cd4a12a610f11b))
* **gate:** [#366](https://github.com/abdelrahmannasr/yadflow/issues/366) review 1 — line-ending filters, a fingerprint-less default branch, old bindings, and a fix the gate can name ([b3970d2](https://github.com/abdelrahmannasr/yadflow/commit/b3970d202f9b57d43595ce203ccf5564feb7f8a6)), closes [#362](https://github.com/abdelrahmannasr/yadflow/issues/362) [#362](https://github.com/abdelrahmannasr/yadflow/issues/362)
* **gate:** [#366](https://github.com/abdelrahmannasr/yadflow/issues/366) review 2 — the moved Product level, done steps left alone, and a fresh-review hint that works ([cb3789a](https://github.com/abdelrahmannasr/yadflow/commit/cb3789a9f7d62e006d4e02f87e2b5e0d07c86845))
* **gate:** [#366](https://github.com/abdelrahmannasr/yadflow/issues/366) review 3 — re-bind only merged reviews, prune before the forced push, and two narrower fallbacks ([fa6dafc](https://github.com/abdelrahmannasr/yadflow/commit/fa6dafcf3cd7a14f53e8ccddb68b19140a973b30))
* **gate:** [#366](https://github.com/abdelrahmannasr/yadflow/issues/366) review 4 — a done step's unreadable head says a later sweep tries again; tests ([db6d37a](https://github.com/abdelrahmannasr/yadflow/commit/db6d37a034c44ce4d7ac4db06b07608500380c4f))
* **gate:** [#418](https://github.com/abdelrahmannasr/yadflow/issues/418) review 1 — status and next print the full fresh-review steps, never crash on a hand-edited step, and stay quiet in solo mode ([72a7f91](https://github.com/abdelrahmannasr/yadflow/commit/72a7f9188afad43b109d1ffb7e8a3028aff8f7ad))
* **gate:** [#418](https://github.com/abdelrahmannasr/yadflow/issues/418) review 2 — the fresh-review steps take names only as plain paths, and every print of them is terminal-safe ([674bdb0](https://github.com/abdelrahmannasr/yadflow/commit/674bdb0acae4b53b99af586809f35048fb3d7e1b))
* **gate:** [#418](https://github.com/abdelrahmannasr/yadflow/issues/418) review 3 — the gate's warning and doctor's two done-step lines are terminal-safe ([70dad78](https://github.com/abdelrahmannasr/yadflow/commit/70dad78d5829ae5ff4f542394caf11e5f2219e86))
* **gate:** a review's approvals pass only the content at its head ([#366](https://github.com/abdelrahmannasr/yadflow/issues/366)) ([36eb02a](https://github.com/abdelrahmannasr/yadflow/commit/36eb02ab791dbe7022a2aad41213a6c5f9d79e18)), closes [#362](https://github.com/abdelrahmannasr/yadflow/issues/362)
* **member-check:** [#381](https://github.com/abdelrahmannasr/yadflow/issues/381) review 1 — the account clash names the misnamed file, and each fix is the one that works ([e4d57e3](https://github.com/abdelrahmannasr/yadflow/commit/e4d57e30108afc2ee67af388afef29fc045f7c54))
* **member-check:** [#381](https://github.com/abdelrahmannasr/yadflow/issues/381) review 2 — the owner message's fix covers a misnamed file, and the tests hold one ' — ' per message ([086e631](https://github.com/abdelrahmannasr/yadflow/commit/086e631aec1fd4af71283ed5f761fd7ee88edaf0))
* **member-check:** [#381](https://github.com/abdelrahmannasr/yadflow/issues/381) review 3 — a misnamed file this PR adds is dropped from it, not removed in another PR ([7383200](https://github.com/abdelrahmannasr/yadflow/commit/738320023e0c3e42e4b3ccece3597dd678aa7327))
* **member-check:** [#381](https://github.com/abdelrahmannasr/yadflow/issues/381) review 4 — one rule for taking a member file out, used by every message ([325284d](https://github.com/abdelrahmannasr/yadflow/commit/325284d0145906bc995d497a1d349614f1915c1c))
* **member-check:** [#381](https://github.com/abdelrahmannasr/yadflow/issues/381) review 5 — one kept file per group of twins, no rename, and paths quoted ([503fcaf](https://github.com/abdelrahmannasr/yadflow/commit/503fcaf6a7d10b7891be35420d98cd6da52a7be8))
* **member-check:** [#381](https://github.com/abdelrahmannasr/yadflow/issues/381) review 6 — undo a change to a teammate's file, never delete it; keep a plain twin over a base link ([3220a33](https://github.com/abdelrahmannasr/yadflow/commit/3220a3317a91696e25048ee0a71fa82f4b12b14b))
* **member-check:** [#381](https://github.com/abdelrahmannasr/yadflow/issues/381) review 7 — a link over a teammate's file is undone, and 'the base' is where the branch split off ([407d3fe](https://github.com/abdelrahmannasr/yadflow/commit/407d3fe81b32652da2a992235df5267d9f1653b2))
* **member-check:** every failure message says what to change ([#381](https://github.com/abdelrahmannasr/yadflow/issues/381)) ([60efdb5](https://github.com/abdelrahmannasr/yadflow/commit/60efdb5ea36fa8dbd7640dd5610d785224982a55))
* **skills:** [#357](https://github.com/abdelrahmannasr/yadflow/issues/357) review 1 — every stop to ask is one halt with no trust entry, and the answers reach the commit ([f6a0958](https://github.com/abdelrahmannasr/yadflow/commit/f6a0958a627699580d523864b10db48a7e8c7562))
* **skills:** [#357](https://github.com/abdelrahmannasr/yadflow/issues/357) review 2 — Step 6 never opens the PR, a contract item keeps its own halt, and CLI.md lists --body ([073dc80](https://github.com/abdelrahmannasr/yadflow/commit/073dc80ed28a5afca7d2cbcb2a87fa9e80d87738))
* **spec:** [#348](https://github.com/abdelrahmannasr/yadflow/issues/348) follow-ups — one record line, the risk map as the default branch has it, no empty contracts/ ([912741d](https://github.com/abdelrahmannasr/yadflow/commit/912741dc3dc6d2eb80b8d6e742a66289e34dc7fc))
* **spec:** [#348](https://github.com/abdelrahmannasr/yadflow/issues/348) follow-ups review — read the risk map the way yad does, and one record sentence in the docs ([0071842](https://github.com/abdelrahmannasr/yadflow/commit/007184284c3a401fad33397988ca955d28e1a6ee))
* **spec:** [#348](https://github.com/abdelrahmannasr/yadflow/issues/348) review 1 — read the real high-risk signals; tasks.md wins, tested ([d8583d7](https://github.com/abdelrahmannasr/yadflow/commit/d8583d71206a49f53e3657337bb0d440db5d507a)), closes [hi#risk](https://github.com/hi/issues/risk) [hi#risk](https://github.com/hi/issues/risk)
* **spec:** [#348](https://github.com/abdelrahmannasr/yadflow/issues/348) review 2 — ask the light question before any Spec Kit command; read the risk map as it works ([f3432eb](https://github.com/abdelrahmannasr/yadflow/commit/f3432eb1995cd18f7066dcb91ee52b257a4f7a7b))
* **spec:** [#348](https://github.com/abdelrahmannasr/yadflow/issues/348) review 3 — a hand draft for the light question still goes through specify on resume ([acfd8a5](https://github.com/abdelrahmannasr/yadflow/commit/acfd8a564ede20cb970680d16af1561bb997d347))
* **spec:** [#348](https://github.com/abdelrahmannasr/yadflow/issues/348) review 4 — spec-handoff asks the light question before Spec Kit too ([0dab557](https://github.com/abdelrahmannasr/yadflow/commit/0dab55760e331b3aead9598ff1592f3c2c795209))
* **toolbox:** [#361](https://github.com/abdelrahmannasr/yadflow/issues/361) review 1 — the vetting note is true about the release, and the manual link is tested ([f6cbf55](https://github.com/abdelrahmannasr/yadflow/commit/f6cbf55452237c09a7606543fc7fdb8e0aaaf327))
* **toolbox:** [#361](https://github.com/abdelrahmannasr/yadflow/issues/361) the docker-mcp note says 'an access token', keeping E124's no-stray-hub rule ([1674e1c](https://github.com/abdelrahmannasr/yadflow/commit/1674e1c5ecde287d78132eaf20217b8631fca76b))
* **worktree:** [#115](https://github.com/abdelrahmannasr/yadflow/issues/115) follow-ups — no fetch on an index refresh, exclude lines tidied, recovery paths tested ([898edd1](https://github.com/abdelrahmannasr/yadflow/commit/898edd18cfebfea25c5a0566314ccc3b7e051145))
* **worktree:** [#115](https://github.com/abdelrahmannasr/yadflow/issues/115) follow-ups review 1 — the add rollback takes back every planned link and its exclude pair, now tested ([3d4ce54](https://github.com/abdelrahmannasr/yadflow/commit/3d4ce5457bb618ef6f9b1c7b026d2c71349a9916))
* **worktree:** [#115](https://github.com/abdelrahmannasr/yadflow/issues/115) follow-ups review 2 — the add rollback unlinks only the links yad made ([b7f73c4](https://github.com/abdelrahmannasr/yadflow/commit/b7f73c48be1758d26582ae2ab5d0fb5e04ad5b7b))
* **worktree:** [#115](https://github.com/abdelrahmannasr/yadflow/issues/115) review 1 — the link is never staged, yad's own commits never strand a worktree, add makes all or nothing ([2d3f76b](https://github.com/abdelrahmannasr/yadflow/commit/2d3f76b1f2e6fe61ed04de2cd4c3e056748c5af0))
* **worktree:** [#115](https://github.com/abdelrahmannasr/yadflow/issues/115) review 2 — nested repos compared on disk, gate ci's index step, yad's own commit by its exact subject ([416579e](https://github.com/abdelrahmannasr/yadflow/commit/416579e05c44e91f5a9a72445a5169cf07838842))


### Features

* **build:** pin Spec Kit's feature folder when a story's spec step starts ([#348](https://github.com/abdelrahmannasr/yadflow/issues/348)) ([b67222b](https://github.com/abdelrahmannasr/yadflow/commit/b67222bc38197edae924e8d634ee54cc35ab6bc7))
* **checks:** product-checkout warns on a missing or expiring YAD_PRODUCT_TOKEN ([#345](https://github.com/abdelrahmannasr/yadflow/issues/345)) ([f8b2f95](https://github.com/abdelrahmannasr/yadflow/commit/f8b2f9532423e8a6f40e6550b98f3e3ba81aef01))
* **cli:** follow-ups to a shipped task — added to its ship, never a second one ([a2cefb3](https://github.com/abdelrahmannasr/yadflow/commit/a2cefb314d53ccfa0993fdd98f5a8be0708cc2b9)), closes [#350](https://github.com/abdelrahmannasr/yadflow/issues/350)
* **cli:** grouped PRs — several small tasks of one story, each shipped from the PR ([a9cde44](https://github.com/abdelrahmannasr/yadflow/commit/a9cde44ae79182d876488b8605605a2a4c448ce4)), closes [#350](https://github.com/abdelrahmannasr/yadflow/issues/350)
* **cli:** yad build — each task reopens implement and checks; a task merged with no PR ships from its commit ([#346](https://github.com/abdelrahmannasr/yadflow/issues/346)) ([de0c352](https://github.com/abdelrahmannasr/yadflow/commit/de0c35229a8cd7cc73daecb4ce6a5b252fd639f3))
* **cli:** yad build merged — ask the platform whether a task's PR/MR merged ([49da928](https://github.com/abdelrahmannasr/yadflow/commit/49da928be4383b21bfad21554529bee94a7df9e0)), closes [#355](https://github.com/abdelrahmannasr/yadflow/issues/355)
* **cli:** yad build start|step|trust|ship|done — one command per Build record ([#346](https://github.com/abdelrahmannasr/yadflow/issues/346)) ([4ef63b2](https://github.com/abdelrahmannasr/yadflow/commit/4ef63b29e93cafbfdd4e2bf236c49f69e9738b2c))
* **cli:** yad build sync — record the ships the code repos already show ([5f2a5d2](https://github.com/abdelrahmannasr/yadflow/commit/5f2a5d2ebc4ab767dbec4addb5014c0e4d7fc71b)), closes [#365](https://github.com/abdelrahmannasr/yadflow/issues/365)
* **cli:** yad dial open-pr — a standing approval to open a task's PR/MR once its checks pass ([489e339](https://github.com/abdelrahmannasr/yadflow/commit/489e339d592e3acf960bb398df9472cb9463da9c)), closes [#356](https://github.com/abdelrahmannasr/yadflow/issues/356)
* **cli:** yad run checks — every PR/MR gate on this machine before the push ([#347](https://github.com/abdelrahmannasr/yadflow/issues/347)) ([d29cfe2](https://github.com/abdelrahmannasr/yadflow/commit/d29cfe245296caf468e36b2cd071fbeca63f83a8))
* **cli:** yad status --brief — where the work stands in about 20 lines ([#349](https://github.com/abdelrahmannasr/yadflow/issues/349)) ([c74fee8](https://github.com/abdelrahmannasr/yadflow/commit/c74fee88ac6675ac9563d63c5ed87db9255aa4d6))
* **doctor:** report where each code repo's CI gets YAD_PRODUCT_TOKEN ([#345](https://github.com/abdelrahmannasr/yadflow/issues/345)) ([b4dfd95](https://github.com/abdelrahmannasr/yadflow/commit/b4dfd95a529cd7108e373049f2e8421cb258e1fe))
* **gate:** say loudly when a done step's artifact changed after it was approved ([#418](https://github.com/abdelrahmannasr/yadflow/issues/418)) ([1b1fb1e](https://github.com/abdelrahmannasr/yadflow/commit/1b1fb1e1d80d5c321b5c4bb4a7b6051786ca87ca)), closes [#366](https://github.com/abdelrahmannasr/yadflow/issues/366)
* **gate:** yad gate reopen — reopen an approved Shape step before Build starts ([#322](https://github.com/abdelrahmannasr/yadflow/issues/322)) ([4bdcd39](https://github.com/abdelrahmannasr/yadflow/commit/4bdcd397576d7dc77023fdb6707988e495e1ab45))
* **skills:** spec and implement ask the human-only questions first, in one batch ([#357](https://github.com/abdelrahmannasr/yadflow/issues/357)) ([06d0b56](https://github.com/abdelrahmannasr/yadflow/commit/06d0b5679cfcf45c0513960e8f944e7d579b1a2c))
* **spec:** light spec mode for small stories with no contract surface ([#348](https://github.com/abdelrahmannasr/yadflow/issues/348)) ([dc710f9](https://github.com/abdelrahmannasr/yadflow/commit/dc710f9279bb3a6d6c829dcbf74692112f16eef7))
* **toolbox:** Docker MCP Toolkit as a recommended tool ([#361](https://github.com/abdelrahmannasr/yadflow/issues/361)) ([2a88d52](https://github.com/abdelrahmannasr/yadflow/commit/2a88d52ddc963bf367172d034db98a7514ebd9e0))
* **worktree:** yad worktree add|list|remove — one git worktree per epic for parallel agents ([#115](https://github.com/abdelrahmannasr/yadflow/issues/115)) ([2128528](https://github.com/abdelrahmannasr/yadflow/commit/2128528e506442fbf0094de98140c133e119b88b))

# [4.6.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.5.2...v4.6.0) (2026-10-19)


### Bug Fixes

* **checks:** a quote is checked whole, in order, from the commit ([#344](https://github.com/abdelrahmannasr/yadflow/issues/344), [#363](https://github.com/abdelrahmannasr/yadflow/issues/363) review 1) ([b7156ba](https://github.com/abdelrahmannasr/yadflow/commit/b7156ba03c9ae8a2d9890a6b27a2ae00888a6650))
* **checks:** a quote proof under rebase-merge needs a rebased branch ([#344](https://github.com/abdelrahmannasr/yadflow/issues/344), [#363](https://github.com/abdelrahmannasr/yadflow/issues/363) review 6) ([ba09ee4](https://github.com/abdelrahmannasr/yadflow/commit/ba09ee4e096882e34dc1fc3f6c019ae11ffe8ca4)), closes [#363-style](https://github.com/abdelrahmannasr/yadflow/issues/363-style)
* **checks:** contract-check reads the change from the merge base, and passes an exact quote ([#363](https://github.com/abdelrahmannasr/yadflow/issues/363), [#344](https://github.com/abdelrahmannasr/yadflow/issues/344)) ([d255fd6](https://github.com/abdelrahmannasr/yadflow/commit/d255fd681b54dfe82fbc3ec9b51f775f2f806900))
* **checks:** one quote block per file under a fixed title ([#344](https://github.com/abdelrahmannasr/yadflow/issues/344), [#363](https://github.com/abdelrahmannasr/yadflow/issues/363) review 2) ([d3345e3](https://github.com/abdelrahmannasr/yadflow/commit/d3345e3820595bed3e532340b51506241a1b7aae))
* **checks:** own slice commits count, and the old-git guard has no rename limit ([#344](https://github.com/abdelrahmannasr/yadflow/issues/344), [#363](https://github.com/abdelrahmannasr/yadflow/issues/363) review 5) ([f9ed54c](https://github.com/abdelrahmannasr/yadflow/commit/f9ed54cfde47f45003ca608f0b8c3a1c29399735))
* **checks:** read every change as the merge into the base ([#363](https://github.com/abdelrahmannasr/yadflow/issues/363) review 4) ([c2858b5](https://github.com/abdelrahmannasr/yadflow/commit/c2858b5fbbf6977ed0f8fc905e5d682eaa1f3438))
* **checks:** read several merge bases as the merge into the base ([#363](https://github.com/abdelrahmannasr/yadflow/issues/363) review 3) ([260f41b](https://github.com/abdelrahmannasr/yadflow/commit/260f41b1eec8d177407a434ccd3341f61cfe8a69))
* **gate:** a quiet, honest trial read and a fresh pointer on a new number ([#362](https://github.com/abdelrahmannasr/yadflow/issues/362) review 2) ([70f13aa](https://github.com/abdelrahmannasr/yadflow/commit/70f13aa78db1475201c9547cea02f0cbb79f636b))
* **gate:** let an older approved review advance past a held newer one ([#362](https://github.com/abdelrahmannasr/yadflow/issues/362) review 1) ([a558ccc](https://github.com/abdelrahmannasr/yadflow/commit/a558ccc2dfe991c6fec3d71fd1df7150d18cf213)), closes [#9](https://github.com/abdelrahmannasr/yadflow/issues/9) [#7](https://github.com/abdelrahmannasr/yadflow/issues/7)
* **gate:** stop the merge sweep re-committing a settled review ([#362](https://github.com/abdelrahmannasr/yadflow/issues/362)) ([57666d3](https://github.com/abdelrahmannasr/yadflow/commit/57666d3984bfb53b05a946ba6ed7e5a7f9517603)), closes [#156](https://github.com/abdelrahmannasr/yadflow/issues/156)
* **gate:** warn on an unconfirmed --pr; keep the check on ([#362](https://github.com/abdelrahmannasr/yadflow/issues/362) review 3) ([f1078c6](https://github.com/abdelrahmannasr/yadflow/commit/f1078c66da786f99326e47f5f358bf0618bbf8e9)), closes [#N](https://github.com/abdelrahmannasr/yadflow/issues/N)
* **lifecycle:** a newer yadflow step is unusable under every file rule (E134 review 6) ([3617a08](https://github.com/abdelrahmannasr/yadflow/commit/3617a08b48a7ae031b7811f3ce93e15b0b228753))
* **lifecycle:** claim a set's member files; ".sdlc" is the ledger too (E134 review 4) ([0a1ca78](https://github.com/abdelrahmannasr/yadflow/commit/0a1ca78e49fdb66d8a0352fdbb33224821a221b9))
* **lifecycle:** close the validator gaps review round 1 found (E134) ([23dc3d9](https://github.com/abdelrahmannasr/yadflow/commit/23dc3d918e340db18265da37816523dea2f77555))
* **lifecycle:** close the validator gaps review round 2 found (E134) ([d2e6f4c](https://github.com/abdelrahmannasr/yadflow/commit/d2e6f4c4a0cbef291fb77eede39028991741ed51))
* **lifecycle:** empty names, same-step twins, folder levels (E134 review 5) ([7484fd1](https://github.com/abdelrahmannasr/yadflow/commit/7484fd10f6db97186978fab405c4018cde6ec73b))
* **lifecycle:** one data-driven claims rule for yadflow's files (E134 review 3) ([1b8b972](https://github.com/abdelrahmannasr/yadflow/commit/1b8b9724f76e8d4fb350814b9c1a9b3eadb4a71e))
* **lifecycle:** the ledger exception is the exact shipped path (E134 review 7) ([b34a115](https://github.com/abdelrahmannasr/yadflow/commit/b34a115ed823b7196572f701590696ea106e0387))
* **reconcile:** git's "Merge commit/tag ... into" subjects are not read for a task ([#365](https://github.com/abdelrahmannasr/yadflow/issues/365) review 6) ([6dfdb57](https://github.com/abdelrahmannasr/yadflow/commit/6dfdb57cea872f21065b72c96a87dc180e391fd1))
* **reconcile:** guard the repos read, and no all-clear over what was not read ([#365](https://github.com/abdelrahmannasr/yadflow/issues/365) review 1) ([0a3f37d](https://github.com/abdelrahmannasr/yadflow/commit/0a3f37d5c16639d9252d179e854d6b77e5a82660))
* **reconcile:** judge each monorepo merge by what its side changed ([#365](https://github.com/abdelrahmannasr/yadflow/issues/365) review 4) ([6a3e5d6](https://github.com/abdelrahmannasr/yadflow/commit/6a3e5d64d28be4dc6b39f04939cbb8e77d9d2ddc))
* **reconcile:** monorepo folders read their own commits only; shallow clones are not read ([#365](https://github.com/abdelrahmannasr/yadflow/issues/365) review 5) ([30c4f15](https://github.com/abdelrahmannasr/yadflow/commit/30c4f155dba2761cadfcb4c24e94fec9a4b1044a))
* **reconcile:** monorepo merges, branch names and stories with no repo ([#365](https://github.com/abdelrahmannasr/yadflow/issues/365) review 3) ([d88ef4f](https://github.com/abdelrahmannasr/yadflow/commit/d88ef4f69ef88773b1a8b9f6f6c1c8c41fb52493))
* **reconcile:** no all-clear over a registry, repo or commit not read in full ([#365](https://github.com/abdelrahmannasr/yadflow/issues/365) review 2) ([32e0ad1](https://github.com/abdelrahmannasr/yadflow/commit/32e0ad1090de188671c69054375ec6df53715056))


### Features

* **lifecycle:** ship the lifecycle as a versioned JSON default (E134) ([9b86025](https://github.com/abdelrahmannasr/yadflow/commit/9b86025e5ab21ae2e89a4e346db99f94ff53ff1e))
* **reconcile:** report merged work the build ledger does not record ([#365](https://github.com/abdelrahmannasr/yadflow/issues/365)) ([b8173ec](https://github.com/abdelrahmannasr/yadflow/commit/b8173ec26acfe97f12b0fb3ca2fd858464910d67)), closes [#346](https://github.com/abdelrahmannasr/yadflow/issues/346)

## [4.5.2](https://github.com/abdelrahmannasr/yadflow/compare/v4.5.1...v4.5.2) (2026-10-16)


### Bug Fixes

* **docs:** raise the docs shell version to 0.0.3 for the source-map-js bump ([e235b6f](https://github.com/abdelrahmannasr/yadflow/commit/e235b6fdaf1eb21bfc640b2394289806b5b26138))

## [4.5.1](https://github.com/abdelrahmannasr/yadflow/compare/v4.5.0...v4.5.1) (2026-10-06)


### Bug Fixes

* **docs:** a failed site build fails the Pages deploy ([32dd88f](https://github.com/abdelrahmannasr/yadflow/commit/32dd88f69dc1140977e1a2c126f94078aaa5f2ea))
* **docs:** doctor judges only the failure handling, on the wired platform (review 2) ([987a753](https://github.com/abdelrahmannasr/yadflow/commit/987a7532951f61aec530550e2a9cab9aa4e0795f))
* **docs:** escape the apostrophe that broke the overview site build ([fe7dcc8](https://github.com/abdelrahmannasr/yadflow/commit/fe7dcc81b2772dc577659e4afd2b85bec2bff81a))
* **docs:** name every failed site, quote GitLab lines as YAML, doctor warns on an old wired workflow (review 1) ([d525e87](https://github.com/abdelrahmannasr/yadflow/commit/d525e87961413a10ba16122dfc3811ac3d5361a7))
* **gitlab:** check the git-lfs download against its SHA-256 ([#327](https://github.com/abdelrahmannasr/yadflow/issues/327) review 1) ([01763a2](https://github.com/abdelrahmannasr/yadflow/commit/01763a25fdc47eea298592f3ab453341c2c14196))
* **gitlab:** install git-lfs in yad-gate-sync when the Product uses LFS ([#327](https://github.com/abdelrahmannasr/yadflow/issues/327)) ([fcb55fb](https://github.com/abdelrahmannasr/yadflow/commit/fcb55fb6a3c2d96be067cb7c027644424784181d))
* **windows:** leave the npm launcher name unquoted so npx finds itself ([#326](https://github.com/abdelrahmannasr/yadflow/issues/326)) ([b042848](https://github.com/abdelrahmannasr/yadflow/commit/b0428484f371a03cc5e722158481faf51004b519))

# [4.5.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.4.0...v4.5.0) (2026-10-06)


### Bug Fixes

* **member:** E131 review 1 — links, twins, proof and pushes ([1179a97](https://github.com/abdelrahmannasr/yadflow/commit/1179a9731e4ff9f8d6b80f5aed82d5809bde5ed2))
* **member:** E131 review 2 — gate-live trust, account ids, clean-ups ([74d41f6](https://github.com/abdelrahmannasr/yadflow/commit/74d41f65a585fdf06639be87688f69353eb61916))
* **member:** E131 review 3 — trust only files the gate judged ([2f9af14](https://github.com/abdelrahmannasr/yadflow/commit/2f9af141e524ca7daacbce8c2799f56c72c6d75e))
* **member:** E131 review 4 — trust is read from origin's default branch ([43af9c4](https://github.com/abdelrahmannasr/yadflow/commit/43af9c4565c3bbfae7042d7765df62150fa64447))
* **member:** E131 review 5 — every change re-proves every email ([041937c](https://github.com/abdelrahmannasr/yadflow/commit/041937c936f5d9f29683ef6f9d4cc6fb93ad83bd))
* **member:** E131 review 6 — re-runs, origin/HEAD, partial lists ([e9bad00](https://github.com/abdelrahmannasr/yadflow/commit/e9bad002eff766705d193b1515baa3d39ae0c360))
* **standup:** E132 review 1 — gate rule, malformed ledgers, terminal safety ([a0e7d47](https://github.com/abdelrahmannasr/yadflow/commit/a0e7d4750e7b485582cded4b55dfcc212013a101))
* **standup:** E132 review 2 — missed twins of round 1 ([ba1ce61](https://github.com/abdelrahmannasr/yadflow/commit/ba1ce61b961decbea46298b714fd33f811fb264a))
* **standup:** E132 review 3 — paths, disputed accounts, left members ([add86cc](https://github.com/abdelrahmannasr/yadflow/commit/add86cca821ab29afa79838734a3b83621dd2330))
* **standup:** E132 review 4 — Windows paths, a name is plain text ([435225f](https://github.com/abdelrahmannasr/yadflow/commit/435225f48a21fe8a850ba65c0c7f1315df6bbb1e))
* **standup:** E132 review 5 — path names in square brackets ([7ac3cb2](https://github.com/abdelrahmannasr/yadflow/commit/7ac3cb265c309f0e707e6dae32076796a5e2c240))


### Features

* **join:** E131 join ends with yad member add ([3295429](https://github.com/abdelrahmannasr/yadflow/commit/3295429092b549707a03eecacddc50d15d1df77a))
* **member:** E131 team member files, proven by the platform ([3e60bb6](https://github.com/abdelrahmannasr/yadflow/commit/3e60bb62bb2edb467be4d5f8562b9fe1bac6ca0a))
* **standup:** yad standup — a daily status per team member (E132) ([00f32ce](https://github.com/abdelrahmannasr/yadflow/commit/00f32ce742166e8b82e796b3eef85b379edd4cee))

# [4.4.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.3.0...v4.4.0) (2026-10-03)


### Bug Fixes

* **skill:** E51 review 1 — read the route the epic records, never a guess ([cefdb21](https://github.com/abdelrahmannasr/yadflow/commit/cefdb216139e4608961b83a5ec61f1ca6cb318c7))
* **skill:** E51 review 2 — say an epic's route is unknown; simplify the change-epic seed ([c5e6f0e](https://github.com/abdelrahmannasr/yadflow/commit/c5e6f0e12e56a768196088aff10d2eebd3f70293))
* **skill:** E52 flag a pick bound in place of yadflow's skill; list prints the catalogue's age ([a0b76f3](https://github.com/abdelrahmannasr/yadflow/commit/a0b76f30fd1d9fb3123977532ab0ef055daf89bf))
* **skill:** E52 review 1 — yadflow's skill must run last, plugin names, route view in list ([fcf675a](https://github.com/abdelrahmannasr/yadflow/commit/fcf675a6fe64788f3d0b2c12f8f7aad14eb6448c))
* **skill:** E52 review 2 — a bare bound name never matches a plugin-qualified pick ([4199fd3](https://github.com/abdelrahmannasr/yadflow/commit/4199fd332f36eb532f9aa4bd2a4f05a77bfa6cec))
* **skill:** E52 review 3 — a marketplace-spelled binding is the same pick ([04d7aaa](https://github.com/abdelrahmannasr/yadflow/commit/04d7aaafe640253dd0ecc48e922c993e0d7b3860))
* **toolbox:** E87 review 1 — CRLF, unseen tools, no Product, honest Repomix fallback ([dc3bd75](https://github.com/abdelrahmannasr/yadflow/commit/dc3bd7577271c5fb71fe5522e8a6d1f2c1fff575))
* **toolbox:** E87 review 10 — unclosed fence refused, frontmatter skipped ([577786c](https://github.com/abdelrahmannasr/yadflow/commit/577786c2ff939be1bf7565c9bc4f3b72d9569cd7))
* **toolbox:** E87 review 11 notes — frontmatter hides nothing, exact round trip ([b8bb924](https://github.com/abdelrahmannasr/yadflow/commit/b8bb924c5320f3fdf531f03fa968f77dc970f8c8))
* **toolbox:** E87 review 12 — a section can never cross the frontmatter ([cb1c111](https://github.com/abdelrahmannasr/yadflow/commit/cb1c11184fd2caea1e2f6b4c7082b65e5de462f3))
* **toolbox:** E87 review 13 notes — frontmatter closes at '--- ' or '...' ([df6c644](https://github.com/abdelrahmannasr/yadflow/commit/df6c644f639eaeef04b36eb1da2116b472452f39))
* **toolbox:** E87 review 14 — frontmatter needs a YAML key; no write leaves two copies ([20f3c75](https://github.com/abdelrahmannasr/yadflow/commit/20f3c75a231461d42566474d8be972e08edc59df))
* **toolbox:** E87 review 15 — check names the two-copy refusal too ([88757ac](https://github.com/abdelrahmannasr/yadflow/commit/88757acf9015dc8a8b2adae7137fdf1b8a151959))
* **toolbox:** E87 review 2 — connector-only sections, safer section finder ([00127ec](https://github.com/abdelrahmannasr/yadflow/commit/00127ecd4ae61c10cc5b34beaf32d42512d8ea05))
* **toolbox:** E87 review 3 — a removal works, a misread is refused by content ([a42bc78](https://github.com/abdelrahmannasr/yadflow/commit/a42bc78bc5a53ba1e9c17073615f9313bab3b66e))
* **toolbox:** E87 review 4 — one heading rule, a guard that quotes its line ([768b43a](https://github.com/abdelrahmannasr/yadflow/commit/768b43a7f8df84aeb1ca1d53818a421a1dca5ba2)), closes [#s](https://github.com/abdelrahmannasr/yadflow/issues/s)
* **toolbox:** E87 review 5 notes — fence-aware copy count, dividers, linear heading read ([d9eb679](https://github.com/abdelrahmannasr/yadflow/commit/d9eb6793ead27dfa9f76f60bc301a45df727a832)), closes [#s](https://github.com/abdelrahmannasr/yadflow/issues/s)
* **toolbox:** E87 review 6 — truly linear heading read, underline guard reads real headings ([83d0885](https://github.com/abdelrahmannasr/yadflow/commit/83d0885c9f8c6c216a35e740b365c6eebaca6b54)), closes [#s](https://github.com/abdelrahmannasr/yadflow/issues/s) [#hashtag](https://github.com/abdelrahmannasr/yadflow/issues/hashtag)
* **toolbox:** E87 review 7 — no slow pattern left in the section readers ([7201076](https://github.com/abdelrahmannasr/yadflow/commit/72010765951c569ea0c0cbc52b67c13f96c9f248))
* **toolbox:** E87 review 8 — a divider ends the block; the guard is checked against marked ([750187c](https://github.com/abdelrahmannasr/yadflow/commit/750187cecd34e8ff49c39e141424656781def287)), closes [#tag](https://github.com/abdelrahmannasr/yadflow/issues/tag)
* **toolbox:** E88 review 1 — refuse future and impossible vetting dates; pin every Repomix line ([20048b5](https://github.com/abdelrahmannasr/yadflow/commit/20048b562129a3860a521dc8a159cc8641dc3d9a))
* **toolbox:** E88 review 2 — install-line test fails closed; pin test covers npm install ([e955cbd](https://github.com/abdelrahmannasr/yadflow/commit/e955cbddc5d1d596c833dfb596b1536516b4d489))
* **toolbox:** E88 review 3 — a terms page that says license is not a licence file ([34edaf8](https://github.com/abdelrahmannasr/yadflow/commit/34edaf84f0a4a3d7338de1aae61964f975c6e2e3))
* **toolbox:** E88 review 4 — tell a licence file by where it lives, not its letter case ([4e9dbc0](https://github.com/abdelrahmannasr/yadflow/commit/4e9dbc0850ca9cba27ceba00e8b9dea777c1d1e6))
* **toolbox:** E88 review 5 — a repository's front page is not a licence file ([3f9fe15](https://github.com/abdelrahmannasr/yadflow/commit/3f9fe15a54a259c7c784a18b4e52e69ce50a7104))


### Features

* **skill:** E51 bind a skill for one route only ([654488c](https://github.com/abdelrahmannasr/yadflow/commit/654488c7e7d876fbe29122959f2befe1122ebffe))
* **skill:** E52 recommendation catalogue and yad skill recommend ([2b4fba0](https://github.com/abdelrahmannasr/yadflow/commit/2b4fba05a6e27af978dcaeb25fe61a0dc61c36b6))
* **toolbox:** E88 vet every toolbox tool, and pin Repomix to the vetted version ([e4026f3](https://github.com/abdelrahmannasr/yadflow/commit/e4026f3140428a6b80c1842e410c8174f5ecb205))
* **toolbox:** every skill that uses a tool declares its fallback (E87) ([8d4963e](https://github.com/abdelrahmannasr/yadflow/commit/8d4963e603e92be0fcbc616e98a5ea5939befbc4))

# [4.3.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.2.0...v4.3.0) (2026-10-01)


### Bug Fixes

* **toolbox:** E85 review 1 — hint order, the folder check looks in, team-wide remove advice ([c7f6592](https://github.com/abdelrahmannasr/yadflow/commit/c7f65922cdad49e9816c4cbe81190283392c1df6))
* **toolbox:** E85 review 2 — look for tools at the top of the repo, read --dir's Product ([82fb5ed](https://github.com/abdelrahmannasr/yadflow/commit/82fb5ed6a1afcf364a9844d3faf2676bd4a84274))
* **toolbox:** E85 review 3 — a worktree is its own checkout; look at the deepest top ([4926799](https://github.com/abdelrahmannasr/yadflow/commit/4926799f6db758c7abb59029bd8e71923550c227))
* **toolbox:** E85 review 4 — find the checkout top under both spellings of a linked folder ([9728384](https://github.com/abdelrahmannasr/yadflow/commit/9728384c140178d55608d2ab2b67037a2f80140d))


### Features

* **toolbox:** offer the missing tools in setup, check, update and join (E85) ([53e06c6](https://github.com/abdelrahmannasr/yadflow/commit/53e06c6da8bf585ced68435b052d01ba4ca5e6fa))

# [4.2.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.1.0...v4.2.0) (2026-10-01)


### Bug Fixes

* **toolbox:** a turned-off plugin is disabled, and ranges read only full versions (E84 review 1) ([56a9864](https://github.com/abdelrahmannasr/yadflow/commit/56a9864bf91b764b736c6da12b2d30cc1d1fd861))
* **toolbox:** add and remove report a shipped-tool edit through one function (E86 review 4) ([161ece4](https://github.com/abdelrahmannasr/yadflow/commit/161ece48cffd879fe0106747ae10698f7b5e67cf))
* **toolbox:** clearer remove and dead-copy wording (E86 review 5 notes) ([33ba0b7](https://github.com/abdelrahmannasr/yadflow/commit/33ba0b7bae11462d9b81a739df302fe20bbd2a7c))
* **toolbox:** npx before a turned-off plugin, Claude Code switches only, Windows PATH rules (E84 review 2) ([f052979](https://github.com/abdelrahmannasr/yadflow/commit/f052979a3018790c1d7c94fe5b761ce32bf15e55))
* **toolbox:** offer an undo only when the tool's use changed (E86 review 3) ([32e5105](https://github.com/abdelrahmannasr/yadflow/commit/32e5105bb83f856b9b37b8bc0e96e7bf15e396e1))
* **toolbox:** one remove clears everything under an id; add agrees with the list (E86 review 2) ([da75777](https://github.com/abdelrahmannasr/yadflow/commit/da75777496e4c705e52423c77c553f35e5c99002))
* **toolbox:** truthful edit messages, remove clears dead lines, --dir is the Product (E86 review 1) ([2159543](https://github.com/abdelrahmannasr/yadflow/commit/21595432d611e190c93d97fc707f27c432ba936f))


### Features

* **toolbox:** yad toolbox add, remove and check (E86) ([715cd4c](https://github.com/abdelrahmannasr/yadflow/commit/715cd4c6cc63ffdcfdc33c97a9d2df8078965b64))
* **toolbox:** yad toolbox list and the shipped toolbox of external tools (E84) ([3f5374b](https://github.com/abdelrahmannasr/yadflow/commit/3f5374b830c83782b884f48a7e760943bc2349d4))

# [4.1.0](https://github.com/abdelrahmannasr/yadflow/compare/v4.0.1...v4.1.0) (2026-10-01)


### Bug Fixes

* **detect:** a non-object mcpServers is a problem in every file (E50 review 3) ([d917c72](https://github.com/abdelrahmannasr/yadflow/commit/d917c7229f98c61b5904659b82ece3cf13612ce9))
* **detect:** read Codex TOML keys only, keep plugins inside their folder (E50 review 1) ([be11fd2](https://github.com/abdelrahmannasr/yadflow/commit/be11fd2fcad238f994a2a68db609ddd8db2a0c8b))
* **detect:** report plugin MCP paths that leave or miss, keep lines in order (E50 review 4) ([84c0a6a](https://github.com/abdelrahmannasr/yadflow/commit/84c0a6ae44458ba78cbc4c418b1c307090150a8e))
* **detect:** report unreadable settings and a non-object mcpServers (E50 review 2) ([a4f7f20](https://github.com/abdelrahmannasr/yadflow/commit/a4f7f20ba5728bcd33ed4a2498026ab3ef6baa43))
* **detect:** zero-width names, and a plugin that names .mcp.json itself (E50 review 5) ([6704c9d](https://github.com/abdelrahmannasr/yadflow/commit/6704c9db3ea5a03db968445ec9eb5b36922c4c55))


### Features

* **detect:** yad detect lists installed skills, agents, MCP servers and plugins (E50) ([ccd7142](https://github.com/abdelrahmannasr/yadflow/commit/ccd71428ac6e64624160b9b2cb867c4ec2522653))

## [4.0.1](https://github.com/abdelrahmannasr/yadflow/compare/v4.0.0...v4.0.1) (2026-09-30)


### Bug Fixes

* **cli:** point the error-code hint at the real error-code table ([76ee3d0](https://github.com/abdelrahmannasr/yadflow/commit/76ee3d071efc76a5029c2fc234c05eaefe31cd0b))

# [4.0.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.18.1...v4.0.0) (2026-09-30)


* feat!: print Product, not hub, in output, --json and commit subjects (E124) ([b982530](https://github.com/abdelrahmannasr/yadflow/commit/b982530402dde171575407e82e72b8a2c405639a))
* feat!: read product.json first, and refuse two names that disagree (E122) ([2252296](https://github.com/abdelrahmannasr/yadflow/commit/22522969823c8a3525fa255c62a7a08c444b7450))
* feat!: rename the installed hub names to product, and name what is left (E123) ([91c62b6](https://github.com/abdelrahmannasr/yadflow/commit/91c62b6467d220a13b88970fd16b7bd42d740ffc))
* feat(checks)!: risk-route and hub-route print the approval count, not roles (E62) ([8754585](https://github.com/abdelrahmannasr/yadflow/commit/875458576c6800356980b302dd3366d0b7a5e02a))
* feat(checks)!: verified-commits checks signatures only; the author allowlist is gone (E62) ([67c0161](https://github.com/abdelrahmannasr/yadflow/commit/67c01612372f74e6c70b5af24636eae034fe34c7))
* feat(cli)!: every command answers --json in one envelope (E1) ([7862dfb](https://github.com/abdelrahmannasr/yadflow/commit/7862dfb7d496171bc5f8fa20e533ffc688c57f0e))
* feat(epic)!: shape 5 — the work-item type, and a chore may stand alone ([5eb24fb](https://github.com/abdelrahmannasr/yadflow/commit/5eb24fb04e5d6c686d92b69e4d1b8dd1ea41d46b))
* feat(gate)!: a team gate needs one approver, and approvals name the platform login (E62) ([3730b9c](https://github.com/abdelrahmannasr/yadflow/commit/3730b9cc4f58acede87f9a020ac1ded0b7cf1fdd))
* feat(gate)!: review and task PRs request no reviewers (E62) ([d9f3d76](https://github.com/abdelrahmannasr/yadflow/commit/d9f3d765cced1b50868197bf8622e891a2af0f3a))
* feat(gate)!: shape 9 — an approval's fingerprint leaves out the frontmatter status line ([226f9ec](https://github.com/abdelrahmannasr/yadflow/commit/226f9ec4b9c19bdd055a1f9094b5c95badd69864))
* feat(migrate)!: shape 8 — `yad migrate` moves the product level into foundation/ (E75) ([88e726f](https://github.com/abdelrahmannasr/yadflow/commit/88e726fe9b24737d02e2b7f32e167a60f09e6961))
* feat(setup)!: remove yad roster and stop collecting people in setup (E62) ([5eb6914](https://github.com/abdelrahmannasr/yadflow/commit/5eb69147c84aa6b83ddda2c3e394b4f183caca6a))
* feat(state)!: finish the hub to Product rename ([92a9750](https://github.com/abdelrahmannasr/yadflow/commit/92a9750e708ab130000872e09fd15ff68c4a3c00))
* feat(state)!: yad undefer re-opens a deferred step behind finished work (E41) ([518b7cc](https://github.com/abdelrahmannasr/yadflow/commit/518b7cc7c339f20cf417712b5e8da0e560312f29))
* feat(usage)!: yad usage lists people from activity, not from the roster (E62) ([0664996](https://github.com/abdelrahmannasr/yadflow/commit/0664996f4dae2f190fcd304cb259759054251a80))
* fix(docs)!: a failed docs build exits 1 and says which site failed ([381a000](https://github.com/abdelrahmannasr/yadflow/commit/381a0000754ff4eb9fec4856692d4627369d6420))


### Bug Fixes

* a broken shared registry never stops a join, and the .git check reads names as Windows does (E79 review 4) ([160ec83](https://github.com/abdelrahmannasr/yadflow/commit/160ec83512df1f6f50245f0f0f2714e7c3588230))
* a copyable hint never prints a registry name that starts with - (E81 review 10) ([8caa29d](https://github.com/abdelrahmannasr/yadflow/commit/8caa29d752d843f0ec16c1a79a030e532076cb73))
* a monorepo subfolder is present, refresh keeps to code-context, null entries are named (E81 review 1) ([f899a0d](https://github.com/abdelrahmannasr/yadflow/commit/f899a0dcb37f4f71851802c700ba02f9d2ed39c4))
* a workspace file sends only the Product's own registered repos to it, and stops the walk when it is not used (E80 review 1) ([2a01287](https://github.com/abdelrahmannasr/yadflow/commit/2a01287bb7fc30f4d2dc604273691ba20aec97e7))
* a worktree or nested repo inside a registered repo is its own checkout, never swapped for the repo's (E80 review 3) ([de05ebd](https://github.com/abdelrahmannasr/yadflow/commit/de05ebd33b5a21fe0c0d689fd9190ab99f4293c7))
* **agents:** answer Cursor in the protocol it actually reads ([d6d6175](https://github.com/abdelrahmannasr/yadflow/commit/d6d6175e71447e6ae735979631dd74802d3f0f13))
* **agents:** close the fifteen defects the deep review found ([cc42177](https://github.com/abdelrahmannasr/yadflow/commit/cc421772bceee0513a3ca30f382cdbb606de39d6))
* **agents:** close the five defects the E11 review found ([c4ca25f](https://github.com/abdelrahmannasr/yadflow/commit/c4ca25fd66d497157d2ee37707984b02f1c500b0))
* **agents:** close the four the audit had left open ([0e5dcd8](https://github.com/abdelrahmannasr/yadflow/commit/0e5dcd80a752f263a45865b3188edf57421818eb))
* **agents:** close the last three, and stop a comment claiming something false ([292a7b1](https://github.com/abdelrahmannasr/yadflow/commit/292a7b1c2b45457f230c39fc19f3db1535beb50d))
* **agents:** let the doctor see the script Cursor actually invokes ([a070911](https://github.com/abdelrahmannasr/yadflow/commit/a0709113dfca4b94608c0519157f0157060d3999))
* allow % in a URL's user and password for https only (E81 review 7) ([b1f05e4](https://github.com/abdelrahmannasr/yadflow/commit/b1f05e42453da655b0644032503fc4b6bec59db2))
* allow the file transport per URL, not per run (E81 review 4) ([fd88947](https://github.com/abdelrahmannasr/yadflow/commit/fd889479c6c99b3dbd6ac20ad0cfbdf592ec641d))
* an unreadable record is its own gate state, and the advice reads as steps (E124 review 5) ([8608e8e](https://github.com/abdelrahmannasr/yadflow/commit/8608e8ea6994607f3da8fef65b355823da257738))
* **artifact-status:** a "$" in a frontmatter value no longer corrupts the status flip ([545123a](https://github.com/abdelrahmannasr/yadflow/commit/545123a5889cf48910507872ba45607592650cd9))
* **capture:** continue origin's branch when there is no local one; name a refused push (E43 review 2) ([8e2c07d](https://github.com/abdelrahmannasr/yadflow/commit/8e2c07d32d1b6882c7b543b9b3c65f96ca67e919))
* **capture:** every git call takes the environment runCapture was given (E43) ([c347c94](https://github.com/abdelrahmannasr/yadflow/commit/c347c9460154e6b30472a3a1aae2869354a6fce4))
* **capture:** prune deleted capture branches; read [a-z] and list brackets as GitHub does (E43 review 3) ([2322dcb](https://github.com/abdelrahmannasr/yadflow/commit/2322dcb0321ff02f0ebf22ecfe61b2979236944d))
* **capture:** subfolder Products, staged-then-deleted files, a plain push, and a truer workflow scan (E43 review) ([14f0eeb](https://github.com/abdelrahmannasr/yadflow/commit/14f0eeb6e5fe9ce21bdfe5fb168ace88a41d7ad6))
* **capture:** take design-links.json and test-links.json with the artifacts (E44) ([ad4f2cf](https://github.com/abdelrahmannasr/yadflow/commit/ad4f2cfc1f134c3b17616348081795a09939049a))
* **checks:** a C-quoted path is an artifact change; warn on a rename-blind workflow (E47 review 4) ([e6af8df](https://github.com/abdelrahmannasr/yadflow/commit/e6af8df0f4dafd3ec593da44114b07c45b67f54a))
* **checks:** a claimed Contract-Change with no lock at all now FAILS ([2008eea](https://github.com/abdelrahmannasr/yadflow/commit/2008eea518b4e20052fb277301140d33a9793182))
* **checks:** a kept Product is read only when product-repo reaches nothing (E117) ([434f0c0](https://github.com/abdelrahmannasr/yadflow/commit/434f0c03d0ade65ec90f375e95cc129b59f97571))
* **checks:** a link.md's epic must be its story's own (E118) ([4f09325](https://github.com/abdelrahmannasr/yadflow/commit/4f09325f6e168db74ccc222ba0d8fc7feea30381))
* **checks:** a Product path starting with - is still walked twice (E117) ([a823dd5](https://github.com/abdelrahmannasr/yadflow/commit/a823dd56e8c13a7d94fb6874a21539fa286d97ec))
* **checks:** accept every integrity algorithm Corepack accepts in packageManager ([367947d](https://github.com/abdelrahmannasr/yadflow/commit/367947d8d9856138b531061e4b686057ee9f715f))
* **checks:** backfill-check folds every character a Mac folds into ASCII (E116) ([e913baa](https://github.com/abdelrahmannasr/yadflow/commit/e913baaf6c68e171e2e06f139c6b25bac9732b79))
* **checks:** backfill-check folds the Kelvin sign into k (E116) ([c5152c3](https://github.com/abdelrahmannasr/yadflow/commit/c5152c350ab1dd89e6906eac9433316be5ecf261))
* **checks:** backfill-check lists go through the stream, not the environment (E116) ([f2366f0](https://github.com/abdelrahmannasr/yadflow/commit/f2366f0c1433a05bae614956b66326223f2e51ab))
* **checks:** backfill-check pairs raw records, frees twins, checks links when specs are hidden (E116) ([6544926](https://github.com/abdelrahmannasr/yadflow/commit/654492634f9f65dbe702701ddaf8af038ba2beae))
* **checks:** backfill-check reads each spec by its object id (E116) ([6e44ae5](https://github.com/abdelrahmannasr/yadflow/commit/6e44ae576d547333bc1a256a1a3e473f8ddc5e1f))
* **checks:** backfill-check reads every spelling of the verified key (E116) ([81588e6](https://github.com/abdelrahmannasr/yadflow/commit/81588e62d71c60174fe678a8756d1a0806388554))
* **checks:** backfill-check reads the last verified: key, as YAML does (E116) ([36cb5cd](https://github.com/abdelrahmannasr/yadflow/commit/36cb5cda6a817b6a4d3504052058fa26c6eefb9d))
* **checks:** backfill-check reads the spec from the base and refuses links (E116) ([b63f5ac](https://github.com/abdelrahmannasr/yadflow/commit/b63f5ac706cd6155b5db63ffaf258dcd11d4269d))
* **checks:** cache the Corepack home alongside the dependency cache ([23d92bc](https://github.com/abdelrahmannasr/yadflow/commit/23d92bc8204063bbd7754bfd038585eeb6f705bb))
* **checks:** close configurable CI review findings ([6d90018](https://github.com/abdelrahmannasr/yadflow/commit/6d900183bbee5785f4ff0d5c868a6a55ce01a9b7))
* **checks:** close the gaps review 1 found in the Product and epic reads (E117, E118) ([a8d8178](https://github.com/abdelrahmannasr/yadflow/commit/a8d81780c35a651e30e51e5dcc0e30252ac50205))
* **checks:** close the gaps review 2 found in the Product reads (E117, E118) ([dcc5ea5](https://github.com/abdelrahmannasr/yadflow/commit/dcc5ea5667be4c52676656aef5723813edce4857))
* **checks:** close the gaps review 3 found in the Product reads (E117) ([fbb0768](https://github.com/abdelrahmannasr/yadflow/commit/fbb076848e5c1ba7f67ad34ff5d7b5b7d5d094e7))
* **checks:** compare the git folder as a folder, not a spelling (E117) ([2a824a8](https://github.com/abdelrahmannasr/yadflow/commit/2a824a83b4f8eb0129b1275ec8b45832d5f22d87))
* **checks:** contract-check fails a first spec whose product-repo reaches nothing (E119) ([a4738fc](https://github.com/abdelrahmannasr/yadflow/commit/a4738fce11d4b2e87ef6d03bcea865d22feb52dc))
* **checks:** contract-check folds every character a Mac folds into ASCII (E121) ([8422e70](https://github.com/abdelrahmannasr/yadflow/commit/8422e70e192f15c26053a94ccbf2ecb8c658d720))
* **checks:** E114 review 1 — one odd name per test, split lines, full hint ([df9f4dc](https://github.com/abdelrahmannasr/yadflow/commit/df9f4dcaf5736bfbd93a49c017ffae257e2b4ef6))
* **checks:** fail with guidance when corepack is missing for a declared packageManager ([3a9f576](https://github.com/abdelrahmannasr/yadflow/commit/3a9f5760bcca050d87008e414b856d5b307f30b8))
* **checks:** fold the long s into specs; say a file is a file (E115 review 2) ([373ba16](https://github.com/abdelrahmannasr/yadflow/commit/373ba16c81bc3c0eb5c56bb7adae48441b4f07a8))
* **checks:** give the same guidance when Corepack is present but stale ([0cdf4d1](https://github.com/abdelrahmannasr/yadflow/commit/0cdf4d157946d9185bfcc286ebddcdfb5d65a6aa))
* **checks:** hub-route reads whole risk tags; route output stops claiming an author check ([53bda97](https://github.com/abdelrahmannasr/yadflow/commit/53bda9717e75367940abab8ab033f3429c274e22))
* **checks:** keep a yarn/bun-declared repo with an npm lockfile on the npm path ([713e707](https://github.com/abdelrahmannasr/yadflow/commit/713e7074b6813de0e0fd6e12e970e8372a1309eb))
* **checks:** keep the gate jobs' variables off the host GitLab pipeline ([7cb2c35](https://github.com/abdelrahmannasr/yadflow/commit/7cb2c35a3011dbd8bf8d048f7aa02578ac54a1db))
* **checks:** keep the npm path when a repo carries both lockfiles ([67fbdb4](https://github.com/abdelrahmannasr/yadflow/commit/67fbdb4e2c82188b37b1d175260b48da17d5e051))
* **checks:** let a PR of step owner files alone through on a Product (E47 review 2) ([f7ff5b0](https://github.com/abdelrahmannasr/yadflow/commit/f7ff5b062a51b455a18190a31ccbd5488fe5785f))
* **checks:** list a rename by both paths in contract-check and backfill-check (E114) ([09bb4de](https://github.com/abdelrahmannasr/yadflow/commit/09bb4de3f36e0fec0eb247565fc2364a46b482b8))
* **checks:** list renames and unquoted paths in the hub-checks diff (E47 review 3) ([bc270e0](https://github.com/abdelrahmannasr/yadflow/commit/bc270e0583a7583ffccea94b9ecaa1a11498ec46))
* **checks:** make build-test-lint fail closed on a rejected package.json ([83241ee](https://github.com/abdelrahmannasr/yadflow/commit/83241eed61e4306853151e6105c0b7c8bdd06d55))
* **checks:** pass the worker cap to jest/vitest under pnpm without npm's `--` ([55db7ee](https://github.com/abdelrahmannasr/yadflow/commit/55db7eed85173472a17e7591636d7fc830a5a5b6))
* **checks:** read every NUL list with a newline in a name as ? (E121) ([2659211](https://github.com/abdelrahmannasr/yadflow/commit/2659211c94a28d52c7a25a956d8c75bab1dd61ec))
* **checks:** read package.json the way npm does before judging it ([8021c78](https://github.com/abdelrahmannasr/yadflow/commit/8021c7850d4f7d0887923165adc585fc27da260a))
* **checks:** read specs/ without case; name a failed tree read (E115 review 1) ([a9fb725](https://github.com/abdelrahmannasr/yadflow/commit/a9fb72599a5980e9f2e8307cb87eca9ae31f17ca))
* **checks:** read the changed list as bytes; check each workflow line (E47 review 5) ([edc850b](https://github.com/abdelrahmannasr/yadflow/commit/edc850b20495a13d376b6f01dc02db61658d4e27))
* **checks:** refuse a Product path inside the repo's own .git (E117) ([b726032](https://github.com/abdelrahmannasr/yadflow/commit/b7260323e1aebab247ad6367ea2bd1c6a6d4756d))
* **checks:** refuse a second spelling of contracts/ or a story folder (E115 review 3) ([debc7b6](https://github.com/abdelrahmannasr/yadflow/commit/debc7b68f8bbddf5634322228f633327aba8c50a))
* **checks:** refuse a symlink or submodule under specs/ in contract-check (E115) ([e93387a](https://github.com/abdelrahmannasr/yadflow/commit/e93387aa036cc40b9d6741291a1ef518a0d03e1b))
* **checks:** removing a contract slice under a lockless epic is allowed ([9d0b66a](https://github.com/abdelrahmannasr/yadflow/commit/9d0b66a412d19c6b222f9e3a24dbcac1a8bde4ad))
* **checks:** require lowercase Corepack digests ([4750b8b](https://github.com/abdelrahmannasr/yadflow/commit/4750b8b597bfdd4d7d2739a0525f91a2002e41a3))
* **checks:** restore dependency caching in the GitHub quality job, for pnpm too ([21c92f0](https://github.com/abdelrahmannasr/yadflow/commit/21c92f026aa590ec464eec7152af27ad2be9a49d))
* **checks:** risk-route reads an older risk-map check as "not counted", never as "nothing is high" ([a486d7b](https://github.com/abdelrahmannasr/yadflow/commit/a486d7b7b46ae95df03f3a372b72f72cc61c0e6a))
* **checks:** run the gate's lint/build/test through the pinned npm too ([8404da3](https://github.com/abdelrahmannasr/yadflow/commit/8404da326f8a19ae807c58808b6203572aadb9b4))
* **checks:** run the risk-map awk in the C locale so every awk reads bytes ([4d0d748](https://github.com/abdelrahmannasr/yadflow/commit/4d0d748e0ce575178cfa2d1a9f42df82a40caf16))
* **checks:** say what the story-spelling rule does not catch (E115 review 4) ([3d36c93](https://github.com/abdelrahmannasr/yadflow/commit/3d36c934406b148c3601c5a6bfdacd40abccbad3))
* **checks:** support configurable CI toolchains ([30557e4](https://github.com/abdelrahmannasr/yadflow/commit/30557e419a9fec5adca06a3ecb8ca09469b2a58a))
* **checks:** the first-spec FAIL fires only when the Product is not reached (E119) ([322ffe3](https://github.com/abdelrahmannasr/yadflow/commit/322ffe39fd2654aae5022898db3d3f71bd1d4f11))
* **checks:** the PR no longer chooses where the Product is read from (E117) ([68db03b](https://github.com/abdelrahmannasr/yadflow/commit/68db03b61269346a9c540f7fa39d4b37648f627b))
* **checks:** validate Corepack integrity metadata ([a6c3fd3](https://github.com/abdelrahmannasr/yadflow/commit/a6c3fd3d84a370f81477ed9b551bc29f5765296f))
* **checks:** walk the Product path again from where it really lands (E117) ([1b0726d](https://github.com/abdelrahmannasr/yadflow/commit/1b0726d04a83544beef2bdfd3aac32f395d373bd))
* **ci:** Pages write scopes move to the job; one pin per action major (review 1) ([92a51fe](https://github.com/abdelrahmannasr/yadflow/commit/92a51febd1146c7f90528855d67cfa8d1be81255))
* **ci:** pin every workflow action by commit SHA and make the default token read-only ([43254bb](https://github.com/abdelrahmannasr/yadflow/commit/43254bba2c5606831ba7328896326c83c3dd4a3e))
* **claims:** find the first capture's base in one git call, with no cap (E46 review 2) ([e4a6fcf](https://github.com/abdelrahmannasr/yadflow/commit/e4a6fcf2a33acba0c4b76b5ba54e99d740dcd1d7))
* **claims:** keep the once-an-hour memory across a push; own edits only; over-report a missing base (E46 review 1) ([7ab038d](https://github.com/abdelrahmannasr/yadflow/commit/7ab038d436fc9d46009fd31139bd7327083ebac3))
* **claims:** pin the first-capture search against the person's git config (E46 review 3) ([80db192](https://github.com/abdelrahmannasr/yadflow/commit/80db1926695f60884a47b6a72b5a79f634ac5519))
* **claims:** read the Yad-Base trailer with a pinned separator (E46 review 4) ([c026fef](https://github.com/abdelrahmannasr/yadflow/commit/c026fef2454f6a5799b6e0f8fe5a04ee6cbbad62))
* clean every printed path, one wording for the quote, and the door works from a Product subfolder (E49 review 2) ([85ea6a4](https://github.com/abdelrahmannasr/yadflow/commit/85ea6a4f5e99942aba7dd28fdd05605319cc241c))
* **cli:** a JSON refusal keeps what was done; every warning is collected (E1 review 1) ([41fce95](https://github.com/abdelrahmannasr/yadflow/commit/41fce957954e75bb64fb0ab4271270935e7dc2fc))
* **cli:** a later failure keeps its hint; every commit row has the same keys (E1 review 3) ([188b2de](https://github.com/abdelrahmannasr/yadflow/commit/188b2dec55ce8b25a9fa8fe8e471864141c1def4))
* **cli:** answer in JSON only when the running command is history (PR review 3) ([cdc8250](https://github.com/abdelrahmannasr/yadflow/commit/cdc8250b340693b5e80d8d49a26044305ec52a4a))
* **cli:** every line that names a skill asks the project, not the catalogue ([c085218](https://github.com/abdelrahmannasr/yadflow/commit/c08521818e951faddb04c4e26fe5639a70cc0f1b))
* **cli:** every sweep failure reaches the JSON; a refusal says what was committed (E1 review 2) ([dd7ef3e](https://github.com/abdelrahmannasr/yadflow/commit/dd7ef3e00713bdeba43b0870e70ac90ee4246bf7))
* **cli:** the history JSON error is exactly the documented refusal shape ([d20c9a3](https://github.com/abdelrahmannasr/yadflow/commit/d20c9a3ab7f83ed73139c62f4eb2622d8a44440d))
* **cli:** the review round — a write that ate a user's bindings, and five more ([3c63059](https://github.com/abdelrahmannasr/yadflow/commit/3c63059686c467c5a8b29367d1e7712472835b9b))
* **cli:** two more prototype holes, and yad-run reads the binding without a lane ([3a0a114](https://github.com/abdelrahmannasr/yadflow/commit/3a0a1146e2b50154a294cd8ae0e30dc0e4a2ee58))
* clone a registered repo only from a network address (E81 review 3) ([1582784](https://github.com/abdelrahmannasr/yadflow/commit/15827845f14329d1d592a01d68b8f3a9b122e19c))
* close the last one-key product.json hints, and refuse before touching .gitignore (E122 review 3) ([2b10f5b](https://github.com/abdelrahmannasr/yadflow/commit/2b10f5bd7568c5121adf72d5ab1f6e832c1029f9))
* **codeowners:** a GitLab heading's unreadable default owners are reported (E68 review 3) ([cd9a1f1](https://github.com/abdelrahmannasr/yadflow/commit/cd9a1f1c6628040ccf3c35efad0c49185039e73e))
* **codeowners:** a path typed in another case is still the top folder; a refusal is JSON under --json (E69 review 5) ([397ccaf](https://github.com/abdelrahmannasr/yadflow/commit/397ccaf9efdf8b6807a04721a2bd726b49398863))
* **codeowners:** a pattern crosses a folder name holding a line break; no set copy per rule (E69 review 3) ([7341d79](https://github.com/abdelrahmannasr/yadflow/commit/7341d79080cc0d5558929869afbbfb812f84853e))
* **codeowners:** an exclusion's extra words are not an owner problem; describe the GitLab defaults rule ([4f50303](https://github.com/abdelrahmannasr/yadflow/commit/4f50303ac1fa9d50ad830a1c3ff7813f2a39bfc5))
* **codeowners:** exact dead-line answer for escaped characters; fast for every common shape; refuse --write= (E69 review 2) ([c52b17d](https://github.com/abdelrahmannasr/yadflow/commit/c52b17db4ba7829bd59497cd60a8e00eb52c839f))
* **codeowners:** no address in a not-read reason; fast dead-line check; exact file name; top folder only (E69 review 1) ([036f907](https://github.com/abdelrahmannasr/yadflow/commit/036f9078f09f220a45de5f10a44bb9998a3c8a9d))
* **codeowners:** read the file list only when a CODEOWNERS exists; a list git cannot produce is not known ([a2f0cc8](https://github.com/abdelrahmannasr/yadflow/commit/a2f0cc8a626be7720aaf3b7c99118a93a34ff002))
* **dial:** close the holes the E34 review found ([2038d19](https://github.com/abdelrahmannasr/yadflow/commit/2038d19bf596ae958e3b51fb2b0bc3b2fbbd4860))
* **docs:** a new yad release no longer marks every docs site stale ([bdbbff1](https://github.com/abdelrahmannasr/yadflow/commit/bdbbff1eaaf7d89e7582d43dbbc11df52de84bd4))
* **docs:** only a deploy where every site built ends on a tick (review 2) ([68251be](https://github.com/abdelrahmannasr/yadflow/commit/68251beb3d9208011481e77587ba4ffc46d923cf))
* **docs:** raise the docs shell version to 0.0.2 for the brace-expansion bump ([74498a5](https://github.com/abdelrahmannasr/yadflow/commit/74498a545b96923b5096b7adf06631e96ae7e616))
* **docs:** the review round — right site folder, a real test, no green tick after a failed deploy ([9f868d8](https://github.com/abdelrahmannasr/yadflow/commit/9f868d8332679ab437c49b8e07fc3a5d15534faf))
* **doctor:** "on every change" also when a scoped rule could not be read (E70 review 6) ([36e52ff](https://github.com/abdelrahmannasr/yadflow/commit/36e52ffd80b74a43404924f1b8aab9a0133ec8b6))
* **doctor:** a 404 on a list never means "they do not exist" (E70 review 27) ([8bdf98f](https://github.com/abdelrahmannasr/yadflow/commit/8bdf98f64dbb1924768d161d8019813e4aecf7f4))
* **doctor:** a 404 on the rules is a host without rulesets, not a permission (E70 review 28) ([f80f92d](https://github.com/abdelrahmannasr/yadflow/commit/f80f92d4c468195730ef1a9c28089fb07dfbcf28))
* **doctor:** a belief from a 404 may remove an offer, never add certainty (E70 review 30) ([a3f653d](https://github.com/abdelrahmannasr/yadflow/commit/a3f653d15514a7842cadefcd16772235df7dfee9)), closes [#7386](https://github.com/abdelrahmannasr/yadflow/issues/7386) [#29576](https://github.com/abdelrahmannasr/yadflow/issues/29576)
* **doctor:** a branch yad cannot read settles nothing (E70 review 24) ([8d9a46a](https://github.com/abdelrahmannasr/yadflow/commit/8d9a46a1a2826b09634fcfdbce4e820e94882392))
* **doctor:** a colon, not a second dash, in the GitLab sentence (E70 review 11) ([9d8c835](https://github.com/abdelrahmannasr/yadflow/commit/9d8c83525a69945753250f9acbedbe469dcc609a))
* **doctor:** a floor counts rules, not labels (E70 review 23) ([3f7d124](https://github.com/abdelrahmannasr/yadflow/commit/3f7d124d6698973d599da54bf64724f4fb8bf23a))
* **doctor:** a GitLab rule with no name reads as "an approval rule" (E70 review 12) ([5ada04a](https://github.com/abdelrahmannasr/yadflow/commit/5ada04abb6356099a81280a910bc181a09b37dae))
* **doctor:** a hint hedges wherever its own message does (E70 review 31) ([e256f06](https://github.com/abdelrahmannasr/yadflow/commit/e256f06c50db96cfbab79dda4e91a63fcf91c456))
* **doctor:** a pointer only where something was unread, and numbers that agree (E70 review 16) ([2ff23f5](https://github.com/abdelrahmannasr/yadflow/commit/2ff23f53b12d0fa3f5d5d00766a90c4333d6dd80))
* **doctor:** a protection line states only what the platform answered (E70 review 3) ([453f646](https://github.com/abdelrahmannasr/yadflow/commit/453f6463040578c297c46f4cd22ba0521860c27f))
* **doctor:** a read that answered nothing says so, and one source is named once (E70 review 22) ([25eabe8](https://github.com/abdelrahmannasr/yadflow/commit/25eabe8d02778514bafdbf25b3698caac6a4b2f5))
* **doctor:** a rule keyed on a wording must say when it stops firing (E70 review 32b) ([6beeb6f](https://github.com/abdelrahmannasr/yadflow/commit/6beeb6f8c3c1f72f30c869559b763f6e3a6097e0))
* **doctor:** a sentence for a count read beside a protection that was not (E70 review 8) ([8421b00](https://github.com/abdelrahmannasr/yadflow/commit/8421b0060e54308632bbfacaf89149eabb9da98c))
* **doctor:** an id reads as an id, and no sentence pairs two dashes (E70 review 13) ([8a07f2b](https://github.com/abdelrahmannasr/yadflow/commit/8a07f2bd8b99785ed3bcdf192269113c7ac038c4))
* **doctor:** apply round 16's fixes to their twins as well (E70 review 17) ([f99db88](https://github.com/abdelrahmannasr/yadflow/commit/f99db8823e34dce8eb84c3bde8f87c04385d0f7f))
* **doctor:** ask for --overwrite-local only when a plain --fix would not do (E120 review 8) ([5950b89](https://github.com/abdelrahmannasr/yadflow/commit/5950b89def883390bafc0c3922ce4ad65d2f3131))
* **doctor:** compare artifacts the way every reader of the field does ([75688d9](https://github.com/abdelrahmannasr/yadflow/commit/75688d9208608c1626cbfdbcb274b0e2f3960979))
* **doctor:** decide the record's ahead/behind state by git, in one table (E120 review 5) ([1739cc5](https://github.com/abdelrahmannasr/yadflow/commit/1739cc5afff34d638376215c6da90d58aaf191bb))
* **doctor:** give the missing-default hint E109's two repository actions, from one string (E110) ([2e751a9](https://github.com/abdelrahmannasr/yadflow/commit/2e751a984e18a1faa007caee0488b11454292c33))
* **doctor:** judge an off-branch clone's record as it will be after the switch (E120 review 9) ([39025bd](https://github.com/abdelrahmannasr/yadflow/commit/39025bd09c92870aacdcacca38cb3906c29da502))
* **doctor:** name `gate repair --push` for a stranded step on a verified Product (E48 review 3) ([29f0340](https://github.com/abdelrahmannasr/yadflow/commit/29f0340be0d0bef0f5e3d40a18d0da645e352b80))
* **doctor:** name a product-link record committed but never pushed (E120 review 3) ([4db532a](https://github.com/abdelrahmannasr/yadflow/commit/4db532a2712670e63f6caba85aeffd108ee63030))
* **doctor:** name folders under epics/ that are not valid epic ids ([1e0e4ac](https://github.com/abdelrahmannasr/yadflow/commit/1e0e4ac6357f03def0362ef5201e39e352b3a40b))
* **doctor:** never read a count or "not protected" the platform did not prove (E70 review 1) ([4800bff](https://github.com/abdelrahmannasr/yadflow/commit/4800bffbbeb8bebdf8a20f228992c82d88a98028))
* **doctor:** never rule a cause out and then offer it again (E70 review 29) ([aeef14b](https://github.com/abdelrahmannasr/yadflow/commit/aeef14b152e6941e7681901ce633e87339b1435a))
* **doctor:** no silence over a broken record, and hints that work off the default branch (E120 review 6) ([97c714b](https://github.com/abdelrahmannasr/yadflow/commit/97c714b66429f3a9731fd0d853ab20fcaaff75f4))
* **doctor:** one clear step per repo in the product-link hint (E120 review 7) ([c117c3d](https://github.com/abdelrahmannasr/yadflow/commit/c117c3d2aa737df27c2a3167e2001dd8454654aa))
* **doctor:** point the legacy BMAD hints at what still works (E3) ([60df2dc](https://github.com/abdelrahmannasr/yadflow/commit/60df2dc168751f27bd6a892698f211550abd18b6))
* **doctor:** read a gate one bash command at a time (E114 review 2) ([06d3f69](https://github.com/abdelrahmannasr/yadflow/commit/06d3f69113e3b19f3b9cee1cf77a637999372775))
* **doctor:** read the GitLab branch itself; a rule on an unprotected branch is no hold (E70 review 2) ([90d8df9](https://github.com/abdelrahmannasr/yadflow/commit/90d8df9581ba9c7f21b528fc119a4fb00e75a774))
* **doctor:** restore a guard I wrongly called unreachable (E70 review 18) ([dabd9a1](https://github.com/abdelrahmannasr/yadflow/commit/dabd9a1042da5db52e51c48ba5671e833269ed87))
* **doctor:** satisfy eslint — split on ** instead of a NUL placeholder; no useless assignment (E43) ([aad5822](https://github.com/abdelrahmannasr/yadflow/commit/aad582240fa0b8f4a279b0221100fba967ced20d))
* **doctor:** say GitHub's flag the same way everywhere; fill the level table (E70 review 9) ([dca372b](https://github.com/abdelrahmannasr/yadflow/commit/dca372bd289461235cab097b08e87561f5f3c0c6))
* **doctor:** say only what this read leaves possible (E70 review 15) ([328cf0a](https://github.com/abdelrahmannasr/yadflow/commit/328cf0a6a32de5805b60f6f33ff159ba1c8c5d90))
* **doctor:** say the GitLab repository could not be read, not that your login cannot (E109) ([3a8ffa5](https://github.com/abdelrahmannasr/yadflow/commit/3a8ffa583d6ac7f15270a9c217c77be5700b585c))
* **doctor:** see a step that carries ONLY the new dial name ([8ad471f](https://github.com/abdelrahmannasr/yadflow/commit/8ad471f2d90ef4d90df6016b92b4064ce867631b))
* **doctor:** stop the theme checks reporting correct files ([c6c3a0c](https://github.com/abdelrahmannasr/yadflow/commit/c6c3a0c278ccad2734061e1bd04fbb8b578431f6))
* **doctor:** tell the two reach gaps apart, and check every partly read line (E70 review 25) ([31dcf1d](https://github.com/abdelrahmannasr/yadflow/commit/31dcf1d5fd0a6e7f55dc4ee249b9c9f277b00500))
* **doctor:** tell unpushed, on another branch and behind apart (E120 review 4) ([9356748](https://github.com/abdelrahmannasr/yadflow/commit/935674881340e9c47aaba04b77196b343368cd64))
* **doctor:** test the GitLab repository 404 on the shape GitLab really sends (E109) ([81f4001](https://github.com/abdelrahmannasr/yadflow/commit/81f4001f518ea9cd65f31bb93f265176244408a9))
* **doctor:** the banner needs no rule at all, and lint is green again (E70 review 5) ([7830496](https://github.com/abdelrahmannasr/yadflow/commit/783049648722440999cde7ca079f6d61f0cff536))
* **doctor:** the clause binds to the rule, not to the branch it names (E70 review 26) ([4ea1403](https://github.com/abdelrahmannasr/yadflow/commit/4ea140368d7d71451204f49304b71fba52c4bbf7))
* **doctor:** the joined GitLab phrase reads as a sentence (E70 review 10) ([f81a423](https://github.com/abdelrahmannasr/yadflow/commit/f81a423bf0b5a672e0441ebfa04f2ac3e7fd18d3))
* **doctor:** the last paired dashes, and a limit narrower than the code (E70 review 14) ([d67ae31](https://github.com/abdelrahmannasr/yadflow/commit/d67ae3144e6735db23e73b9a9daa54e29e99a0a4))
* **doctor:** the review round — a finding whose only remedy always failed ([2783186](https://github.com/abdelrahmannasr/yadflow/commit/27831861756450ed0067271a80f08062e3c35b44))
* **doctor:** the solo line carries the same facts; hedge what is not read (E70 review 4) ([7019585](https://github.com/abdelrahmannasr/yadflow/commit/7019585ec60deaa28f4217f52a531c8e2943e8fa))
* **doctor:** the split turns on what the read proved, not where the name came from (E70 review 32) ([3930636](https://github.com/abdelrahmannasr/yadflow/commit/3930636ea87f92275c19fa6751c4a5be1ba074c5))
* **doctor:** the tier framing belongs to a refusal, and the grid reaches every branch (E70 review 21) ([c2377ef](https://github.com/abdelrahmannasr/yadflow/commit/c2377ef37fd0ae9e11f9b6d7b4454c3db23c8e4c))
* **doctor:** two answers that disagree are not known; a rule elsewhere is not "no rules" (E70 review 7) ([b002fd8](https://github.com/abdelrahmannasr/yadflow/commit/b002fd89fe9d95b402cb422e7491093b89510b4d))
* drop the exact registry path from the warning, and clean C1 control characters too (E79 review 7) ([c70911c](https://github.com/abdelrahmannasr/yadflow/commit/c70911c5e199b2433325e3a4996b3fe240be42ad))
* **e120:** a record is ok only when committed as it stands (review 2) ([f2fc7de](https://github.com/abdelrahmannasr/yadflow/commit/f2fc7dec1435d009ead6966c831d4aa409871306))
* **e120:** a record right on disk reads ok, and --push still commits it (CI) ([a5cd7f5](https://github.com/abdelrahmannasr/yadflow/commit/a5cd7f541283a6715cc012bd57194f0684e2cdc8))
* **e120:** commit the record for sure, keep secrets out, keep local runs checking ([e96ed5d](https://github.com/abdelrahmannasr/yadflow/commit/e96ed5dc8b87938097fb35270d4b677c456377e3))
* **engine:** drop the profile field nothing read, and fix the test seam ([07af526](https://github.com/abdelrahmannasr/yadflow/commit/07af526629684ee5b5c53438b13e2983ccb82bfc))
* **epic:** close the holes the E42 review found ([574870f](https://github.com/abdelrahmannasr/yadflow/commit/574870f0d6ebfe1d0c5501daa74a7927662fc13e))
* **epic:** protect the reserved front-zero id, and stop a false type clash ([871f763](https://github.com/abdelrahmannasr/yadflow/commit/871f763bbf0df4ca92f4991b1456db00bb2aecec))
* every doctor command to copy takes registry text as one plain word (E81 review 11) ([e2d147a](https://github.com/abdelrahmannasr/yadflow/commit/e2d147addb163f5397b054f1e84b506b1732668c))
* **fold:** fold a staged deletion; refuse mid-merge and on a detached HEAD (E44 review 1) ([4391b1b](https://github.com/abdelrahmannasr/yadflow/commit/4391b1b1eb6d22990b672a0d3f64b5fb5e77c5ec))
* **fold:** name a case-only rename only when git shows the new spelling (E44 review 4) ([2a6395c](https://github.com/abdelrahmannasr/yadflow/commit/2a6395c7f9ae7c7d9ee8bf1877e4cb770b2197c0))
* **fold:** never run git add with an empty list; refuse a git rm --cached path (E44 review 2) ([cfbaefc](https://github.com/abdelrahmannasr/yadflow/commit/cfbaefc9d8334a20ddbd585b9c2c25a0d31992f7))
* **fold:** tell a case-only rename from git rm --cached (E44 review 3) ([a374fc3](https://github.com/abdelrahmannasr/yadflow/commit/a374fc314f266354cdf96200b54dfa631423d4c2))
* **fold:** the Product level is seeded under either spelling; truer words (E44 review 6) ([c711326](https://github.com/abdelrahmannasr/yadflow/commit/c71132643b8c3ca1fb1d0b5c3a4739d0b18209dd))
* **fold:** the verified seed rule asks ledger-guard's own question; a change-epic's seed rides along (E44) ([f0ee36d](https://github.com/abdelrahmannasr/yadflow/commit/f0ee36d60bad06ac0920b64d97bf16e9f19a7a06))
* **foundation:** close the holes the roadmap-status review found ([69392d4](https://github.com/abdelrahmannasr/yadflow/commit/69392d441b4212448e0e3092eb74dc313e1f19b2))
* **foundation:** skills that hand-apply the gate know the Foundation, and the preview lists every moved file ([8e20897](https://github.com/abdelrahmannasr/yadflow/commit/8e20897d56c4c047d207fffdd7a644ebb81ae149))
* **foundation:** the review round — one product level in the guard, and a move that cannot strand ([5bca4ba](https://github.com/abdelrahmannasr/yadflow/commit/5bca4baded95a108018a780fd0c6ec06f1b3c62b))
* **gate:** `gate status` counts approvals the way the gate counts them ([eda7429](https://github.com/abdelrahmannasr/yadflow/commit/eda7429d6454f93c3ce034456ab61ab6b5afa3a7))
* **gate:** `gate status` prints the shortfall, and honours a skip only where the gate does ([95c9c2a](https://github.com/abdelrahmannasr/yadflow/commit/95c9c2a49adfcea6f4e8daf13932d386d4c5a75a))
* **gate:** a hand-edited cap below 1 is not printed; the inherited test says what it checks (E72) ([49dcef7](https://github.com/abdelrahmannasr/yadflow/commit/49dcef760aa00a46ec157cba2f78b90f9103b77f))
* **gate:** a malformed record in the merged review's own epic no longer stops the merge ([24eec39](https://github.com/abdelrahmannasr/yadflow/commit/24eec393e6b8ddbdefe71944c0045bbccda2dc16))
* **gate:** a round keeps the fingerprint it opened with; one spelling across approvals and comments (E112 review 2) ([d7dbe57](https://github.com/abdelrahmannasr/yadflow/commit/d7dbe57d507f5c798236715e55b70ef42f273dbe))
* **gate:** a shared roster name is never matched by name; gate open stamps the old PR (E62) ([a2b15eb](https://github.com/abdelrahmannasr/yadflow/commit/a2b15eb0d4519a05abe77ebb2ff64b6039ce9ea9))
* **gate:** a short-lane review PR does not ask for a contract re-lock it cannot do ([4855f3a](https://github.com/abdelrahmannasr/yadflow/commit/4855f3afaf90a885d3e1ae1c4d1d133857d6d142))
* **gate:** an exact submission time beats the roster name table; usage and doctor follow the simulation ([4d2c55c](https://github.com/abdelrahmannasr/yadflow/commit/4d2c55c45c7409942287a1b8834f2c58da756e5d))
* **gate:** an exact submission time continues only that review's records, never the whole name ([beaa5e3](https://github.com/abdelrahmannasr/yadflow/commit/beaa5e35a3aa77e85207b00d271885bddbd69e39))
* **gate:** approve keeps the review record; one spelling per person; a round is one version (E112 review) ([6f44c18](https://github.com/abdelrahmannasr/yadflow/commit/6f44c1887ae2c846bdcd1c14cf276624a2be91b6))
* **gate:** claim and keep older records per review, so a closed step never deletes the other person's history ([1ed2070](https://github.com/abdelrahmannasr/yadflow/commit/1ed2070779055ccf610c0ad0012978183c7b08d0))
* **gate:** close the gaps the E18 review found ([69aa2cf](https://github.com/abdelrahmannasr/yadflow/commit/69aa2cfcf88db681dfb08cc89a200ef58a23a88a))
* **gate:** close the holes the E76 review found ([e460fb2](https://github.com/abdelrahmannasr/yadflow/commit/e460fb21f8efd9eb34ef1569361973a8297f3321))
* **gate:** eighth review round — "after the cap", one dead branch, two comments (E73) ([62e47c3](https://github.com/abdelrahmannasr/yadflow/commit/62e47c3181908e49bc69407775b51ad49951f083))
* **gate:** fifth review round — an approval anywhere is evidence, and every what-if line is conditional (E73) ([5b78858](https://github.com/abdelrahmannasr/yadflow/commit/5b788587187cdce397d36bb9efdbd772cadaaefc))
* **gate:** fourth review round — the floor wording on every surface, and a cap only ever lowers (E72) ([81dc0d8](https://github.com/abdelrahmannasr/yadflow/commit/81dc0d866118b167ca18d40531abf3ba53a856e8))
* **gate:** fourth review round — two kinds of line, each said once, and the GitLab gate bot is not a person (E73) ([622c6d6](https://github.com/abdelrahmannasr/yadflow/commit/622c6d66d35df22fde619e09cd69c0dc6de97e3d))
* **gate:** keep people under a shared roster name apart; read the PR number from its own segment ([b30ba90](https://github.com/abdelrahmannasr/yadflow/commit/b30ba9051a8a4d291b70bad18f47807ac4fee21b)), closes [#2048](https://github.com/abdelrahmannasr/yadflow/issues/2048)
* **gate:** old approvals stay with their person in every platform order (E62 review) ([8379656](https://github.com/abdelrahmannasr/yadflow/commit/83796566ca4f35452e717b63b9f08c7caf081d4f))
* **gate:** recognise old approvals exactly, and never pass one that is stale (E62 review) ([58fe6d2](https://github.com/abdelrahmannasr/yadflow/commit/58fe6d295dbfaa795f771c79e1be1f6f0a052800))
* **gate:** review round — the names check needs a login, and sees a team of one that reads as two (E73) ([65512d0](https://github.com/abdelrahmannasr/yadflow/commit/65512d0decc079c0a76867b8b05065fe3baef37f))
* **gate:** round-2 review — singular in open-pr's cap, and doc/test wording that still read as enforced (E72) ([64323b0](https://github.com/abdelrahmannasr/yadflow/commit/64323b0695792c7c9e6dc6ccc97fb56f516ff76a))
* **gate:** second review round — the silent-path test compares ledgers; doc conditions stated whole (E73) ([5580624](https://github.com/abdelrahmannasr/yadflow/commit/5580624d87dcf685eba6cdb2403ffce112b28974))
* **gate:** seventh review round — the smallest team is the larger of the logins and the names (E73) ([bcbdb32](https://github.com/abdelrahmannasr/yadflow/commit/bcbdb32d3a1d8646999e183aed3b67a481a3ad7d))
* **gate:** show the capacity cap and hold on the base alone until E73 (E72) ([3da8498](https://github.com/abdelrahmannasr/yadflow/commit/3da849895011ff19d1368499d825a2b9723a5583))
* **gate:** sixth review round — "no approval" names the window, and a name is "not matched to a login" (E73) ([d592818](https://github.com/abdelrahmannasr/yadflow/commit/d592818b24d4e78d9bf3563398a45fef87447d92))
* **gate:** the login stamp merges only proven reviews and never stops a merge ([5c80ce9](https://github.com/abdelrahmannasr/yadflow/commit/5c80ce95a0852fcb2d593c0edf7aac80d54f50fd))
* **gate:** the product-level move waits for its review, a clean checkout, and the default branch ([91193be](https://github.com/abdelrahmannasr/yadflow/commit/91193be19f652db23f6229026db9d81df0f5db4b))
* **gate:** the review-PR body is the one surface where the count LASTS, so the line dates itself ([6b378fc](https://github.com/abdelrahmannasr/yadflow/commit/6b378fc28a23543da2b67bc1bf27f07f29bded46))
* **gate:** third review round — no cap on a shortcut pass, one copy of the cap's words (E72) ([81d86c8](https://github.com/abdelrahmannasr/yadflow/commit/81d86c86cea311a66c6658ac951371cc82b9e405))
* **gate:** third review round — the silent-path test compares the PR records too; one prefix on every site (E73) ([7b3d874](https://github.com/abdelrahmannasr/yadflow/commit/7b3d874c207f103479dc5df84a398cec1ca9fbf4))
* **history:** a printed [@word](https://github.com/word) is always a real login; GitLab defaults only for an ownerless entry (E68 review 4) ([cadd82b](https://github.com/abdelrahmannasr/yadflow/commit/cadd82bf43c8adecde2aa5aab1dc156f7b7bf708))
* **history:** count as the gate counts; keep a thread's root; print every field safely (E20 review 2) ([a539bfc](https://github.com/abdelrahmannasr/yadflow/commit/a539bfc595d22bd5e574e04b02d7f1fbcd2efae6))
* **history:** follow the real thread, print only safe text, judge approvals as gate status does (E20 review) ([2654480](https://github.com/abdelrahmannasr/yadflow/commit/265448010a526656ef818f710ed2e7e63e7f682c))
* **history:** name an approver by the gate's test; refuse every flag it does not take (PR review 2) ([406dce6](https://github.com/abdelrahmannasr/yadflow/commit/406dce685068993e7e187dbd76e107c6897f0468))
* **history:** second-review findings for E68, and E67's address-shaped name ([86e34c0](https://github.com/abdelrahmannasr/yadflow/commit/86e34c025dd37e397f16e22fac35485cf52ccaa6))
* **history:** the whole-PR review — strict settings, JSON refusals, shape done, exact search (E20) ([e9e13ed](https://github.com/abdelrahmannasr/yadflow/commit/e9e13ed4202c723fe3563be4cd254981ecdeb14c))
* **history:** waive a step by the gate's own test, not its final state (E20 review 3) ([dd5665e](https://github.com/abdelrahmannasr/yadflow/commit/dd5665ede9f4fec14a2b20425e5a59e12cf78009))
* **hook:** fail open under sh -e, follow no GIT_DIR, and name the repair that commits (E48 review 1) ([2991086](https://github.com/abdelrahmannasr/yadflow/commit/29910861d1c76763f765b2483ea412e8eba5d899))
* **hooks:** advice for a stuck old entry that is true in every case (E113 review 7) ([6d7fff1](https://github.com/abdelrahmannasr/yadflow/commit/6d7fff14a4a3d5bd1cb99b5bd0484cd292a0f109))
* **hooks:** give a local-ledger guard entry advice that works at apply too (E113 review 6) ([d26b241](https://github.com/abdelrahmannasr/yadflow/commit/d26b241af186961a40ca50dac289e3d6e230e1f8))
* **hooks:** judge an old hook script against the files as this run leaves them (E113 review 2) ([9a5df22](https://github.com/abdelrahmannasr/yadflow/commit/9a5df224c6e7322a6aebcc9a78b57afee1a2f59a))
* **hooks:** keep an old hook script until its new entry is committed (E113 review 1) ([c4fb5b3](https://github.com/abdelrahmannasr/yadflow/commit/c4fb5b37e3171604be7376e793cebd0eb194f14b))
* **hooks:** name what keeps an old hook script, and read HEAD once (E113 review 3) ([f1b95fc](https://github.com/abdelrahmannasr/yadflow/commit/f1b95fc2f135c5f4572d9e21b32e614a1ef77565))
* **hooks:** one sentence of advice for a stuck old hook entry, at plan and apply (E113 review 5) ([ab22b93](https://github.com/abdelrahmannasr/yadflow/commit/ab22b9348b659130fc1237786a4d6766919a580f))
* **hooks:** tell a capture-off Product to remove a stuck capture entry (E113 review 8) ([353053a](https://github.com/abdelrahmannasr/yadflow/commit/353053a017c5a0dad46c881abead93d65a9a704b))
* **hooks:** tell a local-ledger Product to remove a stuck guard entry (E113 review 4) ([0e1eaa5](https://github.com/abdelrahmannasr/yadflow/commit/0e1eaa5009f8cd06c39832faa9642ece7881e17b))
* **hook:** the agent's refusal gets the same fixes, and doctor names a hook git skips (E48 review 2) ([9551b1a](https://github.com/abdelrahmannasr/yadflow/commit/9551b1a4166bd4174a6a35f6655bbf5e805d3b90))
* **hub-bridge:** the gate-sync fragments ship the major their release publishes ([01ac858](https://github.com/abdelrahmannasr/yadflow/commit/01ac8587d5affc4e0f87c27f935b18f1342683c5))
* **index:** clean a title before unquoting it; drop bidi controls (E111 review 4) ([5ff9755](https://github.com/abdelrahmannasr/yadflow/commit/5ff97552f2af139c9634e2d398f79089ecc271a0))
* **index:** commit the index only when git holds exactly what it read (E19 review) ([1b354bc](https://github.com/abdelrahmannasr/yadflow/commit/1b354bcf4a5881aa9c74cdc028dec2562bc8418e))
* **index:** drop control characters from a title (E111 review 3) ([65ac5f7](https://github.com/abdelrahmannasr/yadflow/commit/65ac5f7c567c041c2cb027676440698ddf9e1078))
* **index:** read a double-quoted title with JSON's escapes; pin every title rule (E111 review 2) ([0a6b820](https://github.com/abdelrahmannasr/yadflow/commit/0a6b82081d63f26953c54a67af14b31ccf164674))
* **index:** read a YAML-quoted title as YAML does, keep it one line (E111 review) ([972920f](https://github.com/abdelrahmannasr/yadflow/commit/972920ffa7e462da8d79ec747060fa57d9d82b83))
* join stays inside the workspace on disk, one bad entry fails alone, and init never takes over a code repo (E79 review 1) ([56f14ae](https://github.com/abdelrahmannasr/yadflow/commit/56f14ae7f90f4eddd6618bcf6a6f7e23947e850e))
* keep every URL form's host and user to safe characters (E81 review 6) ([61370c2](https://github.com/abdelrahmannasr/yadflow/commit/61370c28a911f4d39223a6eee2df6affc27415d7))
* keep the rename's own error when writeJSON's cleanup fails (E81 review 20) ([d5b860f](https://github.com/abdelrahmannasr/yadflow/commit/d5b860f66fce3e0c99739327e8662af49ba2fed7))
* keep writeJSON's own error when the temp cleanup fails (E81 review 19) ([b8d7640](https://github.com/abdelrahmannasr/yadflow/commit/b8d7640abc5b6fde91ef0c45a05e976c134912b4))
* ledger-guard reads a missing settings file quietly, and the roster hints name the file (E122 review 5) ([d00a117](https://github.com/abdelrahmannasr/yadflow/commit/d00a117d6cd535255b44b0ec3e61a38aa1774169))
* **ledger:** the lock loop could never give up — two `continue`s skipped the cap and the sleep ([e66eab6](https://github.com/abdelrahmannasr/yadflow/commit/e66eab61910eb3b4bd7c3f9ba50f9fa9c39b5fa9))
* **lifecycle:** place an epic in Build, and keep the discovery epic off the ladder ([1c01e0c](https://github.com/abdelrahmannasr/yadflow/commit/1c01e0c8cf7aa2410b12969e43e5e45b5402edf2))
* **migrate:** name every file the apply writes, and repair a half-made pair ([a3211e3](https://github.com/abdelrahmannasr/yadflow/commit/a3211e3dfc246bbe89ef3bc322fa6be29bd735bb))
* **migrate:** the --json preview names the product config's mirror partner ([1eb4738](https://github.com/abdelrahmannasr/yadflow/commit/1eb4738c64899db78fad46036603e2fc7b71f99c))
* **mode:** close the gaps the E10 review found ([afbeca4](https://github.com/abdelrahmannasr/yadflow/commit/afbeca4599f379e0e815a3bb48e253461f9d931a))
* **mode:** only a login's approval proves a second person; one wiring for the suggestion (E74) ([0bd132f](https://github.com/abdelrahmannasr/yadflow/commit/0bd132f7664645f56dcb182c29721f7a94713245))
* name a repos.json that does not parse instead of joining with no repos (E79 review 5) ([4a952e2](https://github.com/abdelrahmannasr/yadflow/commit/4a952e2dd80ea36b33aaa37c051da1f702980585))
* name the file in the last settings hints, refuse a pair that changed, and silence a missing settings file (E122 review 4) ([5aed634](https://github.com/abdelrahmannasr/yadflow/commit/5aed63409178e36954240e37ee11e53b1ab95e04))
* name the Product from the workspace folder instead of offering a second one, and match paths as the disk stores them (E80 review 2) ([71369b3](https://github.com/abdelrahmannasr/yadflow/commit/71369b3565d273ad6a2f6eb3bd3caa8f685e75f5))
* name the settings file a person should edit, and settle all pairs or none (E122 review 2) ([ccb8de4](https://github.com/abdelrahmannasr/yadflow/commit/ccb8de49a48397c14446faebf8c3d7ef1222abd5))
* name the settings file actually read, and keep risk-map advisory (E122 review 1) ([ab4fddc](https://github.com/abdelrahmannasr/yadflow/commit/ab4fddc495433cff0d013742f02086bea94b00a9))
* name the settings file on disk, and restore the old-name fallback (E124 review 1) ([cf24871](https://github.com/abdelrahmannasr/yadflow/commit/cf248716935eaebc9961ae8e9f8d8b27a123a9d0))
* never build a login command from a host that is not a plain host name (E81 review 13) ([0a09dc1](https://github.com/abdelrahmannasr/yadflow/commit/0a09dc11e047e483ea046720a9e505078e815ae5))
* never clone or register a repo path through a .git folder, and say what --dir is for each workspace verb (E79 review 2) ([6be43a2](https://github.com/abdelrahmannasr/yadflow/commit/6be43a274b392c405454d1a09d4f49143257d100))
* never write over an edited new name, keep one workflow running, and name a gate that rejects product (E123 review 1) ([d7dc72b](https://github.com/abdelrahmannasr/yadflow/commit/d7dc72bf0857ceda09db081be1b95647a20334c2))
* **next:** an off-route step is not an unknown one, and a phase is not a passed one ([7f08da2](https://github.com/abdelrahmannasr/yadflow/commit/7f08da218463caa7f630a464ba0423bba145c746))
* one plainHost test for every login command doctor prints (E81 review 14) ([8a25d94](https://github.com/abdelrahmannasr/yadflow/commit/8a25d947353538ce7b0ffe0f399d08082e791bab))
* one samePath for a git path against a Node path, and survive a missing .git/hooks (E48 review 5) ([156ec1e](https://github.com/abdelrahmannasr/yadflow/commit/156ec1e4d9d19e5cd22e454432b1eece6fac6ced))
* one terminal cleaner for every module that prints registry text (E81 review 12) ([805a4fd](https://github.com/abdelrahmannasr/yadflow/commit/805a4fd200c2465f9a491f44e81b60ed50605946))
* only the ledger door runs from a subfolder, and the sha — not an indent — keeps :: off a line (E49 review 3) ([9878423](https://github.com/abdelrahmannasr/yadflow/commit/987842384792905cbc15db429d5d3e3da76033e4))
* **open-pr:** no address, no cross-platform join, no quiet "nobody" (E68 review) ([0d7814e](https://github.com/abdelrahmannasr/yadflow/commit/0d7814e1021dfc73845e65e7403a6ea66d2f9b6d))
* **owners:** never fold an owner file; name off-chain files in doctor (E47 review 1) ([f23f606](https://github.com/abdelrahmannasr/yadflow/commit/f23f606f220aef583500c6f2a632ee8927307b6c))
* **people:** a mistyped future approval is not proof even beside a current commit (E74) ([c1b9d7c](https://github.com/abdelrahmannasr/yadflow/commit/c1b9d7c18963133fca92e2eaaa4fdcd76676986e))
* **people:** ask git for an absolute date, so the count really does read no clock (E71) ([e065734](https://github.com/abdelrahmannasr/yadflow/commit/e0657347462310ef315068a3e9f3ba52d08b2b0a))
* **people:** close the identity question — `source: 'bridge'` is the proof, and the keyspace is namespaced ([9e055d7](https://github.com/abdelrahmannasr/yadflow/commit/9e055d711a70c2a6b6798dc5f87ec8a53be45158))
* **people:** the review round — eleven ways a partial read still became a number ([edf858e](https://github.com/abdelrahmannasr/yadflow/commit/edf858e6d3b2f5bd29877fe04517d8bcd5c4cdc8))
* **people:** validate the date git hands back — a formatter is not a validator ([dc1249a](https://github.com/abdelrahmannasr/yadflow/commit/dc1249aeae31e107eec359494b95e2230a16a4eb))
* read any spelling of the profile mapping and branch, and never a comment (E123 review 3) ([67c3a55](https://github.com/abdelrahmannasr/yadflow/commit/67c3a559ae95dae1abae8f4561d5e04b073eca02))
* record the new name a kept rename installs, and say a profile gap only when it bites (E123 review 2) ([9c99014](https://github.com/abdelrahmannasr/yadflow/commit/9c990145a68596dddfa4c2534afae18f3615efda))
* refresh never writes through a .gitignore the Product commits as a link (E81 review 16) ([5d9a982](https://github.com/abdelrahmannasr/yadflow/commit/5d9a9822d73376c5f83a6fe880dd52adf075e67a))
* refresh stops at a linked .sdlc, --push included (E81 review 18) ([e79d64c](https://github.com/abdelrahmannasr/yadflow/commit/e79d64c503d3d96e8f1005b1560d4e815ecf2820))
* refuse a clone target with a link on its way, so a committed link cannot reach .git (E79 review 3) ([667d696](https://github.com/abdelrahmannasr/yadflow/commit/667d6964e9ceed75ce0ea1fb82b03d6cf7c324ea))
* refuse a control character anywhere in a registered git_url (E81 review 8) ([6edf593](https://github.com/abdelrahmannasr/yadflow/commit/6edf5937a094a827faf02454fa2f54803b0f2cd4))
* refuse any folder holding HEAD on the way to a registered subfolder (E81 review 2) ([0471334](https://github.com/abdelrahmannasr/yadflow/commit/04713341b8b3ea5ee55d59da82b9f818d6bfe2df))
* refuse encoded C1 and bidi characters; clean the last raw registry text (E81 review 9) ([7f7721b](https://github.com/abdelrahmannasr/yadflow/commit/7f7721b636fc19ed4736c6962ae3cd67726c3007))
* **release:** install an exact npm version, not npm@latest ([0bf8981](https://github.com/abdelrahmannasr/yadflow/commit/0bf89817da64f43f91fc281d42f76883c0f1a1ef))
* **release:** let a pre-release publish past its own test suite ([70286ce](https://github.com/abdelrahmannasr/yadflow/commit/70286ce833b300d02d2781ac589d727481f5e7eb))
* **release:** refuse to ship a file-shape change as anything but a major ([173dc9a](https://github.com/abdelrahmannasr/yadflow/commit/173dc9a76453b0e5e0ec2341ad05458b71d9a085))
* **release:** the release checks ask semantic-release what a commit releases ([c5de745](https://github.com/abdelrahmannasr/yadflow/commit/c5de7453ed41bb5a6bac514652a857b6db5d7f8a))
* **risk-map:** close ten review findings in the map, its check and its command ([aafc578](https://github.com/abdelrahmannasr/yadflow/commit/aafc578c43cc2282e5aa837f3f88768cd7e5e30d))
* **risk-map:** doctor's section sat under threadChecks' comment; stale comments and help alignment ([5258b54](https://github.com/abdelrahmannasr/yadflow/commit/5258b54f352ba1d0276bec098d766e233beee77a))
* **risk-map:** every pathspec is :(literal) — a map name describes a directory, it never tells git what to do ([6a4ef28](https://github.com/abdelrahmannasr/yadflow/commit/6a4ef28bb105b3129445cef925d420863b7f271b))
* **risk-map:** first-review findings — a quoted path, a move out, an older check, and a name's own spacing ([016ad87](https://github.com/abdelrahmannasr/yadflow/commit/016ad87d050b611d69b6fb7d48a850dfac17a2a7))
* **risk-map:** first-review findings — read the base map from any subfolder, and never exit 1 on a trailing comma ([e6ac49f](https://github.com/abdelrahmannasr/yadflow/commit/e6ac49f32f5944d2beddbe3adc0b1b4ee2ca3ed7))
* **risk-map:** four second-review findings in the PR check and the file list ([c5eb332](https://github.com/abdelrahmannasr/yadflow/commit/c5eb33293b9dde0bfc0509dbcba45e94116646b0))
* **risk-map:** second-review findings — a failing git step is "not counted", and the check runs from the repo root ([c51a882](https://github.com/abdelrahmannasr/yadflow/commit/c51a882bcac73561b216e936ff495158d050782a))
* **risk-map:** second-review findings — a newline in a file name, and a merge that hid a real author ([845a341](https://github.com/abdelrahmannasr/yadflow/commit/845a341e08495cfc81dc24998e7bd80190587a62))
* **risk-map:** third-review finding — a failing git ls-tree is "not counted", not "no map" ([efeffc0](https://github.com/abdelrahmannasr/yadflow/commit/efeffc0e4bf5edfadbcc2a67fbc6b6397e1a63c5))
* **risk-map:** third-review findings — bytes for every tool in the check, and only the map itself counts as deleted ([ac4569e](https://github.com/abdelrahmannasr/yadflow/commit/ac4569ec8dba85ea39a7659e8b6038e7a1025d89))
* **setup:** compare hook folders by their long name on Windows (E48) ([8f1ac56](https://github.com/abdelrahmannasr/yadflow/commit/8f1ac5617cf50b89ca8626e5d15ec645b2ff64a5))
* **setup:** keep a team's edit to .sdlc/config.yaml through yad update (E3) ([86b2034](https://github.com/abdelrahmannasr/yadflow/commit/86b20348a08bb0a82ce5de03bad0ec5347cbc15e))
* **setup:** read a core.hooksPath typed in another case as the default folder where the disk ignores case (E48 review 6) ([997f77d](https://github.com/abdelrahmannasr/yadflow/commit/997f77d39d76c49a7e5b63845c867484fb180437))
* **skills:** teach the skill layer that `ledger` is the switch ([d4622ab](https://github.com/abdelrahmannasr/yadflow/commit/d4622ab2293cfe49a36791f6cf51472b4d5701ad)), closes [#186](https://github.com/abdelrahmannasr/yadflow/issues/186)
* **skills:** the epic.md templates were unreadable by the gates they feed ([96922de](https://github.com/abdelrahmannasr/yadflow/commit/96922de4ae3e08efe8faee2cbff5abe6c468eabc))
* **skills:** the review gate must open the gate with the engine, not by hand ([f453509](https://github.com/abdelrahmannasr/yadflow/commit/f453509cbcdd0ec7fa9156af9324eb940846efb4))
* **skills:** yad-connect-repos frontmatter parses; two descriptions fit 1024 ([d6eaf55](https://github.com/abdelrahmannasr/yadflow/commit/d6eaf558d8296dbedacab3c70f9075d497222d56))
* **skip:** close the holes the E39 review found ([33eb17a](https://github.com/abdelrahmannasr/yadflow/commit/33eb17a85f982456549b225603db04747cd27d94))
* **skip:** close the holes the verified-skip review found ([311e1ca](https://github.com/abdelrahmannasr/yadflow/commit/311e1cab3f439fc3a4752d997bdb2260ac42bf47))
* **skip:** refuse a skip on a ledger CI owns on a verified Product ([b9b2d1a](https://github.com/abdelrahmannasr/yadflow/commit/b9b2d1a54f7a31deaf75746581beb3e217611555)), closes [#162](https://github.com/abdelrahmannasr/yadflow/issues/162)
* **state:** a corrupt ledger gets an error with a hint, not a stack trace ([2cda22d](https://github.com/abdelrahmannasr/yadflow/commit/2cda22d76328e373dfc46b072385b02715529b95))
* **state:** a gate write moves the recorded shape, not just the fields ([6906c57](https://github.com/abdelrahmannasr/yadflow/commit/6906c577251d96ddf583e5fb83dfb265eb985a86))
* **state:** a short lane has no optional steps, and that is not a broken chain ([136eec8](https://github.com/abdelrahmannasr/yadflow/commit/136eec83888d5915facdf80c9dd073ff56d95513))
* **state:** close the holes the E41 review found in re-open and debt ([9b8565e](https://github.com/abdelrahmannasr/yadflow/commit/9b8565e165869f5a6b10f5c46c887bc422ce78d2))
* **state:** keep the product-level role under BOTH spellings, and report drift ([1b9ac44](https://github.com/abdelrahmannasr/yadflow/commit/1b9ac441a6055f2b17422f11c0aee0a025c7b3ba))
* **state:** make the two names one file, in both directions ([0a842c7](https://github.com/abdelrahmannasr/yadflow/commit/0a842c74560d96c47064009b3ab4714f0f00ab7f))
* **state:** one rule for "this epic's route never had that step" ([b687048](https://github.com/abdelrahmannasr/yadflow/commit/b687048e49c7bcfa4f512c7e92de31e6dce8f0d7))
* **state:** read an unstamped file as shape 1, not as the engine's shape ([6d8c608](https://github.com/abdelrahmannasr/yadflow/commit/6d8c608215175fac98933ffee6f714471454a8d9))
* **state:** shape 6 stamps against the routes that existed when it landed ([939c862](https://github.com/abdelrahmannasr/yadflow/commit/939c86228b20540ad22c621c19b63e4859899647))
* **state:** the count reports, it does not hold a gate — yet (E7 review round) ([10bc3ff](https://github.com/abdelrahmannasr/yadflow/commit/10bc3ff06816ff6430bc47b8382363d57c6b9380))
* **state:** the review round — a live writer of `blocked` this change said did not exist ([7136b93](https://github.com/abdelrahmannasr/yadflow/commit/7136b930b10bba4e8ffe03d217e706409bd5153e))
* **state:** write the work-item type at the top of state.json, not the bottom ([195c03a](https://github.com/abdelrahmannasr/yadflow/commit/195c03aa96f5c12526b22d54c4db9ad9d4a4ef63))
* **test:** strip the publisher's git identity from the whole test process ([8660f56](https://github.com/abdelrahmannasr/yadflow/commit/8660f5611f1c9f24a67eeead4302c4acca260ba3))
* the --profile hub advice names every gate in the way, in every state (E124 review 4) ([5d125ec](https://github.com/abdelrahmannasr/yadflow/commit/5d125ece69967c3c76d923da2c05decd1c500140))
* the --profile hub advice reads each gate's real state (E124 review 3) ([f00c51e](https://github.com/abdelrahmannasr/yadflow/commit/f00c51e7a4ec54bb6c126797478088c06365d746))
* the --profile hub advice waits for a gate that refuses product, and a repo named product is shown by its path (E124 review 2) ([80518c5](https://github.com/abdelrahmannasr/yadflow/commit/80518c5cbd3af2209882167bb381731190d2336a))
* the clone sets GIT_ALLOW_PROTOCOL; a local source must exist (E81 review 5) ([7963220](https://github.com/abdelrahmannasr/yadflow/commit/796322023a6bc90b541f66b3c383e34b1957c791))
* the drift advice names yad migrate --apply, and one drift lookup serves all (review 1) ([f158fa1](https://github.com/abdelrahmannasr/yadflow/commit/f158fa1f8311a71e5346dbd51ee6627a231b3dae))
* the ledger override claims only what it can see, and no control character reaches the CI log (E49 review 1) ([da7a6d9](https://github.com/abdelrahmannasr/yadflow/commit/da7a6d96cf762e7d23f5f4ae3c44c5c2e9dc195d))
* the solo people count judges each registered path before git runs (E81 review 15) ([993698a](https://github.com/abdelrahmannasr/yadflow/commit/993698a17f2496985da6b8c6160c2e9eeba83449))
* the unreadable-registry warning gives the real reason, and a null registry is named too (E79 review 6) ([9f426eb](https://github.com/abdelrahmannasr/yadflow/commit/9f426eb3697e473bde80468e0be5946de4041404))
* the unreadable-settings cell says only what is true (E124 review 6) ([5d43189](https://github.com/abdelrahmannasr/yadflow/commit/5d431894e377065ca1d26316973fd6cfabc7d3c9))
* **thread:** an epic never owns an artifact its route has no step for ([6725c5a](https://github.com/abdelrahmannasr/yadflow/commit/6725c5ae9dde8e226f34ae1e1d5888fa86811641))
* **update:** install templates newly added to a wired repo on `yad update` ([8e8d92f](https://github.com/abdelrahmannasr/yadflow/commit/8e8d92f1265e2ed375bf0a53307270a25d8c33f3))
* **update:** take only yad's own wiring as proof a repo is wired ([3c90134](https://github.com/abdelrahmannasr/yadflow/commit/3c90134985eebb3b7faa91be2c45387d54851324))
* when a file's two names disagree, the gate advice says yad migrate first (E124 follow-up) ([75d2184](https://github.com/abdelrahmannasr/yadflow/commit/75d2184480acc0d285d7718533ab9bf9d65cf723))
* writeJSON's temp file is random and exclusive (E81 review 17) ([b5cbcd9](https://github.com/abdelrahmannasr/yadflow/commit/b5cbcd935a81534b5f749eeba13c36711fb7a471))


### Documentation

* the guides, sites and diagram say Product, and a guide to the hand changes (E124) ([883cd6f](https://github.com/abdelrahmannasr/yadflow/commit/883cd6f56378dc58bbbd1a9ebdba0048a1e35c9a))


### Features

* .yad-workspace.json — yad finds the Product from any repo in the workspace (E80) ([27a7579](https://github.com/abdelrahmannasr/yadflow/commit/27a75793c558d597840d01c9f7986e25e7a5c42a))
* **agents:** support agents beyond Claude Code, and guard Cursor too (E11) ([8481398](https://github.com/abdelrahmannasr/yadflow/commit/848139856c5d23cdf52b601d02f7155d5756d9b4))
* **capture:** yad capture snapshots Shape artifacts onto private yad/wip branches (E43) ([58b0181](https://github.com/abdelrahmannasr/yadflow/commit/58b0181f72fd88e97d391e0e52a46e8b5cdf1183))
* **checks:** check the Product out in CI where the record says (E120) ([b288326](https://github.com/abdelrahmannasr/yadflow/commit/b288326da2a72c3475d0cfafd2f8bc9540d0670d))
* **checks:** guard the Foundation ledger in foundation/ (E75) ([0608e41](https://github.com/abdelrahmannasr/yadflow/commit/0608e41f8a203a633b4ef2e3449711de9201890c)), closes [#162](https://github.com/abdelrahmannasr/yadflow/issues/162)
* **checks:** guard the Product index as CI-owned on a verified Product (E19) ([5396827](https://github.com/abdelrahmannasr/yadflow/commit/5396827650597341cd98e935c595c73899b4a61f))
* **checks:** read where the Product lives from .sdlc/product-link.json on the base (E120) ([6b9e7b1](https://github.com/abdelrahmannasr/yadflow/commit/6b9e7b1f293183b89fda9d1aa9b748bcd62bb7f6))
* **checks:** risk-map-check.sh warns on every PR where the risk map went stale ([bc2ada8](https://github.com/abdelrahmannasr/yadflow/commit/bc2ada8707a9499d5ef8afcb1e4259be02980eef))
* **claims:** yad claims — who else is editing which artifact, read from the capture branches (E46) ([6668441](https://github.com/abdelrahmannasr/yadflow/commit/66684416b5d3c1a2a04b069cd35b0d7f13e55ddb))
* **cli:** add `yad skill` to bind, list and unbind a step's skill ([7b4c9c6](https://github.com/abdelrahmannasr/yadflow/commit/7b4c9c6cdc2e5734a5f670b805003782d877674f))
* **cli:** the project chooses which skill runs a step (E6) ([a07746e](https://github.com/abdelrahmannasr/yadflow/commit/a07746e327056448f1c3566490cf7d17aa13122d))
* **cli:** warn before any command reads a project on a newer file shape ([f5695da](https://github.com/abdelrahmannasr/yadflow/commit/f5695da00299169f3bdb34913aa7c90448501510))
* **cli:** yad epic new — the engine writes an epic's lifecycle (E17) ([92e67d6](https://github.com/abdelrahmannasr/yadflow/commit/92e67d635efddcadbd8f4399dac27b0c56402cbe))
* **codeowners:** warn when CODEOWNERS is stale (E69) ([6c35d6a](https://github.com/abdelrahmannasr/yadflow/commit/6c35d6a2d854e089561b708c6441616117816cf6))
* **commit:** yad commit --manual --reason, the door past the ledger hook (E49) ([5b4081a](https://github.com/abdelrahmannasr/yadflow/commit/5b4081a5bea4423c90b41a5ad676e0c5987bf0d9))
* **defer:** yad defer --debt marks a deferral owed back, reminded until paid (E41) ([b20d57d](https://github.com/abdelrahmannasr/yadflow/commit/b20d57dc85abbb8509a6298bb5c98bff66cd827c))
* **defer:** yad defer and yad undefer set an optional step aside (E37) ([b6f2391](https://github.com/abdelrahmannasr/yadflow/commit/b6f2391df9feb0f9a0b9cf5af74eb928de138767))
* **dial:** yad dial, yad kill and yad unkill — the advance dial set freely (E34) ([56e8300](https://github.com/abdelrahmannasr/yadflow/commit/56e8300c37839f6a688d821f52ceee9ea682f219))
* **doctor:** keep the access cause open when GitLab names no default branch (E110) ([ddb8159](https://github.com/abdelrahmannasr/yadflow/commit/ddb8159c792e5bddb42fa135b68e25ab5774a073))
* **doctor:** name a leftover _bmad/sdlc/ folder (E3) ([5d7b1ab](https://github.com/abdelrahmannasr/yadflow/commit/5d7b1ab4632b5712226057a7d41a796070512bae))
* **doctor:** name the cause behind a GitLab branch 404 from its body (E109) ([64865d7](https://github.com/abdelrahmannasr/yadflow/commit/64865d71a8449453e05942f0dac69ec413b5e4c0))
* **doctor:** people:roster-unused says when the roster can go ([eb0c012](https://github.com/abdelrahmannasr/yadflow/commit/eb0c012963af43a15b62dc3c229cd32f7c791a3a))
* **doctor:** say whether each repo's branch requires an approval (E70) ([e93dd3b](https://github.com/abdelrahmannasr/yadflow/commit/e93dd3b7cbe4ed52fc1d9a9a7b91613c2bfe0cf8))
* **doctor:** warn checks:backfill-blind for an older backfill-check (E116) ([bfb82cf](https://github.com/abdelrahmannasr/yadflow/commit/bfb82cf2e0d956165c179a92a0e09fb46e8e97f9))
* **doctor:** warn when a step owner file does nothing (E47) ([b189abd](https://github.com/abdelrahmannasr/yadflow/commit/b189abdbc94aa0a36041d501b9cd09c5577d5a62))
* **engine:** lifecycle profiles, with today's chains written down (E5) ([44564d4](https://github.com/abdelrahmannasr/yadflow/commit/44564d44d826265138d6fdc1f5feee5ab5760988))
* **engine:** the step catalogue, validated in code (E4) ([c3823bf](https://github.com/abdelrahmannasr/yadflow/commit/c3823bf4bed067a91496fe79c8cd490088c9e71c))
* **epic:** `yad foundation new` — the engine seeds the Product level (E75) ([2cf2241](https://github.com/abdelrahmannasr/yadflow/commit/2cf2241556d8bfef4e6682460c51ab86319024e7))
* **epic:** the grouping theme tag (E31) ([bf8a31c](https://github.com/abdelrahmannasr/yadflow/commit/bf8a31c880c445dedd1b4abb78f6314971c1cacb))
* **epic:** yad epic new --parent seeds a threaded change-epic (E42) ([3786ae2](https://github.com/abdelrahmannasr/yadflow/commit/3786ae246ec9b5759de590c72a928e33e2ad7d96))
* **fold:** yad fold <epic> <step> — one clean commit per authoring step (E44) ([a4a5285](https://github.com/abdelrahmannasr/yadflow/commit/a4a52857c2536b83d954e6a313863ecb16ecf01d))
* **foundation:** yad foundation status reads roadmap features from the epic ledgers ([e6a4a85](https://github.com/abdelrahmannasr/yadflow/commit/e6a4a853b2f31204ed687b16f0bdba3dd68c245c))
* **gate:** approvals record the platform's evidence; GitLab's approval time is read ([0e16728](https://github.com/abdelrahmannasr/yadflow/commit/0e167282349f832128757caeda10200617b0a2d7)), closes [#156](https://github.com/abdelrahmannasr/yadflow/issues/156)
* **gate:** cap the approval count at the active people less one, and record every cap (E72) ([f99e77d](https://github.com/abdelrahmannasr/yadflow/commit/f99e77da98484623d6ed1cb270dcc1dea3a08c1f))
* **gate:** every surface that reports a gate prints the arithmetic ([0ac5617](https://github.com/abdelrahmannasr/yadflow/commit/0ac56179cd49ab3d66ee2e8642500cd3f420e27c))
* **gate:** print how many people there are to ask, on every surface a gate reports itself (E71) ([cfabed9](https://github.com/abdelrahmannasr/yadflow/commit/cfabed9521d431b043ab356b46f9f54ec306a005))
* **gate:** record how a step closed (E18) ([a1c9050](https://github.com/abdelrahmannasr/yadflow/commit/a1c905037061437ecdf6183df26f246cb8cb049b))
* **gate:** record the platform login on older records while the roster exists ([cc7b02f](https://github.com/abdelrahmannasr/yadflow/commit/cc7b02f36658c5517fcc49b3f464ca1cfeeff048))
* **gate:** rename the PR ledger too, and guard both names ([c0b8b00](https://github.com/abdelrahmannasr/yadflow/commit/c0b8b00bdf77203346127984f67cce95206ba054))
* **gate:** say on the closing record when solo mode waived the approvals (E10) ([f733e5e](https://github.com/abdelrahmannasr/yadflow/commit/f733e5e10a9b8ae3c6255e4e724122e9346ac64b))
* **gate:** say when a gate may not be met — reported, never enforced (E73) ([444b67c](https://github.com/abdelrahmannasr/yadflow/commit/444b67c0e77087d286fab60bd853e1f3272320c0))
* **gate:** the gate bot converts a verified Product's product level to foundation/ ([ad3bc94](https://github.com/abdelrahmannasr/yadflow/commit/ad3bc94b0a373bd131bb1609afd6cac610aeeef8))
* **gate:** warn when a Foundation section still holds only its template (E76) ([8a5be38](https://github.com/abdelrahmannasr/yadflow/commit/8a5be38404bcb022cf9e98b10d529815d6bc4ad4))
* **gate:** yad gate approve, comment and advance for a Product with no platform (E112) ([50f7618](https://github.com/abdelrahmannasr/yadflow/commit/50f7618aae85fb269578055e5e12d33e58643fab))
* **history:** yad history — list, show, search, all with --json (E20) ([c37c9fe](https://github.com/abdelrahmannasr/yadflow/commit/c37c9fe8c346855c3a04d6921438ccaade336d3f))
* **hook:** refuse a hand commit to the CI-owned ledger with a git pre-commit hook (E48) ([e2258b1](https://github.com/abdelrahmannasr/yadflow/commit/e2258b14f9c35af5057e109713c6407fae50b068))
* **hooks:** run the agent hooks as Node scripts, so Windows works without WSL (E113) ([887ceea](https://github.com/abdelrahmannasr/yadflow/commit/887ceeadabdb4f20482c3f3a5d29963c5fe74cc8))
* **index:** `yad index` rebuilds the front door on the default branch (E19) ([5b6dfd6](https://github.com/abdelrahmannasr/yadflow/commit/5b6dfd6f3ae01a5f9409fb63e59f32dad5ab429d))
* **index:** a title for every work item, carried by the Product index (E111) ([7ab7833](https://github.com/abdelrahmannasr/yadflow/commit/7ab78334eab64153e5d5e7a31939416ff4224f19))
* **index:** build the Product index from every work item's own files (E19) ([5024d61](https://github.com/abdelrahmannasr/yadflow/commit/5024d61807a4354c6969dedf1d0d87aa01e318c2))
* **index:** the gate, CI and migrate keep the index; doctor says when it is behind (E19) ([97aba2b](https://github.com/abdelrahmannasr/yadflow/commit/97aba2be1d3c934548c195a5d8b6b1647ba8910b))
* **lifecycle:** name the six phases, derived from the step ([1b77249](https://github.com/abdelrahmannasr/yadflow/commit/1b77249c197ca70df7f95270004ca94a6b930d6a))
* **mode:** suggest team mode when the count disagrees with solo (E74) ([4756ef9](https://github.com/abdelrahmannasr/yadflow/commit/4756ef92ecedfe0dda0e5bfa3f2785a10ac6424a))
* **mode:** yad mode solo|team sets who must approve, and records the change (E10) ([ce4077c](https://github.com/abdelrahmannasr/yadflow/commit/ce4077c5055812f61736924c2f76c903acd6db66))
* **open-pr:** suggest reviewers from history and CODEOWNERS (E68) ([9214ed9](https://github.com/abdelrahmannasr/yadflow/commit/9214ed90123d55ea1fed59541df9148b0b322ed9))
* **owners:** assign an authoring step to one person (E47) ([f9f9bda](https://github.com/abdelrahmannasr/yadflow/commit/f9f9bdaf31206d8ac4c7d46b4d512f23b1e816d2))
* **people:** count active people live, three windows, unknown is never a small number (E71) ([1b186a0](https://github.com/abdelrahmannasr/yadflow/commit/1b186a0125f3b5a1ece5edc85521e0b58596fd59))
* **platform:** a record names the login gh/glab reports, not the roster's (E62) ([6c2ef4e](https://github.com/abdelrahmannasr/yadflow/commit/6c2ef4ee4df6da9e8f9000055e1aa32359ded0bc))
* **repos:** write each code repo's product-link record, and warn when it is missing (E120) ([54f1fe3](https://github.com/abdelrahmannasr/yadflow/commit/54f1fe382d884aa2e72bb56c26197dd3e8e3c5c0))
* **risk-map:** a directory to risk-level map per code repo, with yad risk-map check|draft and a doctor section ([f3d8115](https://github.com/abdelrahmannasr/yadflow/commit/f3d811547360381409560583cce2e601f1e73cc4))
* **risk-map:** a high directory asks for an approver who has worked there lately (E67) ([28f4e58](https://github.com/abdelrahmannasr/yadflow/commit/28f4e58903432d4bb1cfa7e45529ad65f840c9b6))
* **risk-map:** a high directory on the base branch's map adds the high step (E66) ([ad6fcac](https://github.com/abdelrahmannasr/yadflow/commit/ad6fcaca496c7dbc377268a9771bdf18b3737e91))
* **setup:** install the module config into .sdlc/, not _bmad/sdlc/ (E3) ([da18dac](https://github.com/abdelrahmannasr/yadflow/commit/da18dacc1b02c9dba9f1079aeb26c89286805137))
* **setup:** let a scripted setup choose its agent directories ([8c13a06](https://github.com/abdelrahmannasr/yadflow/commit/8c13a0672a231b70646501a8b780da85bf503ff6))
* **skills:** the epic and change templates carry a theme ([8b0c71d](https://github.com/abdelrahmannasr/yadflow/commit/8b0c71ddeaec9ea189e663644f7353a1a3c8246a))
* **skills:** the skills call the engine instead of writing state.json (E17b) ([f0e0d77](https://github.com/abdelrahmannasr/yadflow/commit/f0e0d77eb97ae20a929f04d5bb4d947546c3d4bc))
* **skip:** yad skip <epic> <story> --repo skips a whole Build lane (E39) ([261e73e](https://github.com/abdelrahmannasr/yadflow/commit/261e73e360bb31cc35272d7c4f6a06394b713515))
* **skip:** yad skip and yad unskip name no step (E36) ([abbb4e0](https://github.com/abdelrahmannasr/yadflow/commit/abbb4e080fc2c21c61776f555a5b1c66e2359b53))
* **state:** a chore lane and a spike lane (E40) ([f521c22](https://github.com/abdelrahmannasr/yadflow/commit/f521c22487e5ad44b029e977ae6716925f4ec731))
* **state:** a Shape author step is not a gate because it is locked (E34) ([298546e](https://github.com/abdelrahmannasr/yadflow/commit/298546ef6ef67ea1c42cf01178aecc494bd938ef))
* **state:** a step is optional because the epic's ROUTE says so (E35) ([1641b46](https://github.com/abdelrahmannasr/yadflow/commit/1641b46e6fd3b57526862ce4448c4506ccdce4ec))
* **state:** a step's gate says how many people it needs (E7) ([314e709](https://github.com/abdelrahmannasr/yadflow/commit/314e70982a0b61927c0a379516d4233c08260b99))
* **state:** every ledger walker finds the Foundation (E75) ([bf86753](https://github.com/abdelrahmannasr/yadflow/commit/bf867537d17150633faa5a9014df2c4b1e59238c))
* **state:** give the product settings their new name, keeping the old one beside it ([8d0cf1b](https://github.com/abdelrahmannasr/yadflow/commit/8d0cf1b500a6a15fcbb5e53b7806966bf1457a90))
* **state:** record who writes the ledger as `ledger: verified | local` ([6623199](https://github.com/abdelrahmannasr/yadflow/commit/66231997156bb1ffa446ebb5edd28d8ebf8def91)), closes [#186](https://github.com/abdelrahmannasr/yadflow/issues/186)
* **state:** the Product level — Foundation in the model (E75) ([676bbd1](https://github.com/abdelrahmannasr/yadflow/commit/676bbd1ae4557e0c4eb744f62f75ada74969b36b))
* **state:** the step-state model, and shape 7 writes it (E38) ([4064067](https://github.com/abdelrahmannasr/yadflow/commit/40640673adae5f2065041d92d431fdda522b6b32))
* tell a repo named product apart, and name --profile hub in the team's workflows (E124 review 1) ([98fc15d](https://github.com/abdelrahmannasr/yadflow/commit/98fc15d345354c0df83ceae7d7aa4db5765c02b2))
* **unblock:** yad unblock clears a recorded blocker (E37) ([5ba73f5](https://github.com/abdelrahmannasr/yadflow/commit/5ba73f560923fcf297ab460a82cca26ee2c1feeb))
* **update:** name an edited gate-sync fragment left on another major ([b33f9e6](https://github.com/abdelrahmannasr/yadflow/commit/b33f9e61c51101f2e5ebb9756e185ece3ce7de74)), closes [#164](https://github.com/abdelrahmannasr/yadflow/issues/164)
* yad new, yad init and yad join — the three ways into a workspace (E79) ([dcccf67](https://github.com/abdelrahmannasr/yadflow/commit/dcccf670ffb4cb376aba6af26e602140328c00ea))
* yad repo clone fetches registered repos missing on this machine (E81) ([8a20504](https://github.com/abdelrahmannasr/yadflow/commit/8a20504f816ec556e55ec5db41b8f4350973e283))


### BREAKING CHANGES

* after `yad update` renames the installed CI names, a
team's own files that name the old ones must be changed by hand — GitLab
`needs:` / `dependencies:` / `extends:` / `!reference` naming a
`yad-hub-*` job, GitHub `workflow_run:` triggers naming `yad-hub-checks`,
status badges, CODEOWNERS lines, and scripts that read `--json` names or
`SDLC_HUB_CONFIG` / `.sdlc/hub.json`. Every case, with a before and
after: docs/migrations/hub-to-product.md.
* `--json` names that said `hub` now say `product`, and
`jsonVersion` is 2. `yad doctor` check ids `hub`, `hub-git-url` and
`ci-tags:hub` are `product`, `product-git-url` and `ci-tags:product`;
`yad open-pr` answers `baseSource: "product"` and `stage:
"product-shape" | "product-tooling"`; `yad check` / `yad update` answer
`items[].scope: "product"` and `commits[].label: "product"`; and
`yad history show` answers `productConfigWhy` where it answered
`hubWhy`. The audit commits are `chore(product): …`. See the
"What moved in jsonVersion 2" table in docs/CLI.md.
* `yad update` renames the Product's
.github/workflows/yad-hub-checks.yml and .gitlab/ci/yad-hub-checks.yml to
yad-product-checks.yml, the GitLab jobs yad-hub-* to yad-product-*, and
the yad-hub-bridge skill to yad-product-bridge. GitHub job names (the
required checks) do not change. Your own CI that names an old name — a
GitLab needs:/dependencies:/extends:/!reference, a GitHub workflow_run:
trigger on yad-hub-checks, a status badge, a CODEOWNERS line — must be
changed by hand; `yad doctor` lists each by file and line (renamed-ref:).
* yadflow 4 reads .sdlc/product.json (and each epic's
product-prs.json) first; .sdlc/hub.json and hub-prs.json are read only when the
new name is absent, are still written until 5.0, and are deleted in 5.0. This
corrects docs/migrations/shape-3.md and the 4.0.0-next.1 notes, which said the
old names stay the ones read for another major. When both names exist and say
different things, every command refuses (YAD-STATE-008) and the gates fail;
run `yad migrate` to see the difference and `yad migrate --apply` (or
`--apply --keep product|hub`) to choose. Edit settings by hand in
.sdlc/product.json, then run `yad migrate --apply --keep product`. Gates now
honour SDLC_PRODUCT_CONFIG before SDLC_HUB_CONFIG.
* `yad docs build`, `yad docs deploy` and
`yad docs sync --refresh` now exit 1 when a site's npm install or build
fails, or when a site named with --epic/--overview was never generated;
`yad docs build` also exits 1 when npm is not on PATH. Under --json these
are refusals (`ok: false`) naming the site. A script that ran them and
ignored build failures will now stop.
* every `--json` answer is now the E1 envelope. `yad
history --json` carries `jsonVersion` instead of `schemaVersion`; `yad
thread --json` and the review bundles gain `ok`; `yad usage --json`
wraps the model (`--format json` still prints the bare model); a refusal
always has `error`, `code` and `hint`; `warnings` is always present. The
full list is in docs/CLI.md, "--json on every command".
* the ROUTE line of risk-route.sh and hub-route.sh
changed; anything parsing it must be updated.
* in a repo whose refreshed gate has landed, a Verified
commit from an email nobody listed now passes CI.
* `yad roster` is removed, and `yad setup` no longer
collects reviewers or repo owners.
* `yad usage --json` members carry no `role` or `rostered`,
and the `dormant` and `reviewer-not-reviewing` flags are no longer raised.
* review and task PRs no longer request reviewers
automatically.
* the owner/reviewer/domain-owner rule no longer holds a
team gate; one approver does. `defaultReviewers` and the roster shape
check are gone.
* file shape 10. An older yadflow reading a chain with a
re-opened step names that step the blocker of the work after it, and
re-opens that work when its review passes. See docs/migrations/shape-10.md.
* file shape 9. An older yadflow fingerprints the whole
file, so it reads every approval this release records on a file with a
`status:` line as stale. On a local ledger with mixed versions, that
holds an open gate for the teammate on the older release. Upgrade
everyone on the project together. A verified project runs
`yad migrate --apply` and commits the result; CI brings each state.json
to shape 9 at its next write.
* file shape 8. A migrated project keeps its product level
in `foundation/`, which a 3.x yadflow does not read. Upgrade everyone on
the project together. On a verified Product, run `yad update` so the
committed checks guard `foundation/`.
* **state:** shape 7 is the first file shape that changes a value in place
rather than adding a key beside an old one, so a 3.x CLI cannot read a migrated
project: it sees `todo` as an unknown status and reads `skipped` / `satisfied` as
"not done", which makes a UI-less epic or a change-epic look stuck. This release
reads every pre-shape-7 project correctly; run `yad migrate --preview` first and
upgrade everyone on the project. See docs/migrations/shape-7.md.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
* file shape 5. Run `yad migrate` to preview, then
`yad migrate --apply`. See docs/migrations/shape-5.md.
* project files change shape twice in this release, and both are
handled by one command. Shape 2 records who writes the ledger as
`"ledger": "verified" | "local"` in the product settings; shape 3 renames those
settings from `.sdlc/hub.json` to `.sdlc/product.json`, renames each epic's
`hub-prs.json` to `product-prs.json`, and gives every reviewer's product-level
role a second spelling. Nothing is taken away: every old name is still written
and is still the one read, so a check gate committed in your repository keeps
working whether or not you have run `yad update`. Run `npx yadflow@<version>
migrate` to preview — it writes nothing — then `yad migrate --apply`, which backs
up every file it rewrites. docs/migrations/shape-2.md and shape-3.md explain both.

Shape 2 shipped earlier as 3.19.0-next without declaring a break, which meant the
"run yad migrate first" banner never fired for it. This footer covers both.

# [4.0.0-next.4](https://github.com/abdelrahmannasr/yadflow/compare/v4.0.0-next.3...v4.0.0-next.4) (2026-09-30)


* feat!: print Product, not hub, in output, --json and commit subjects (E124) ([b982530](https://github.com/abdelrahmannasr/yadflow/commit/b982530402dde171575407e82e72b8a2c405639a))
* feat!: read product.json first, and refuse two names that disagree (E122) ([2252296](https://github.com/abdelrahmannasr/yadflow/commit/22522969823c8a3525fa255c62a7a08c444b7450))
* feat!: rename the installed hub names to product, and name what is left (E123) ([91c62b6](https://github.com/abdelrahmannasr/yadflow/commit/91c62b6467d220a13b88970fd16b7bd42d740ffc))


### Bug Fixes

* a broken shared registry never stops a join, and the .git check reads names as Windows does (E79 review 4) ([160ec83](https://github.com/abdelrahmannasr/yadflow/commit/160ec83512df1f6f50245f0f0f2714e7c3588230))
* a copyable hint never prints a registry name that starts with - (E81 review 10) ([8caa29d](https://github.com/abdelrahmannasr/yadflow/commit/8caa29d752d843f0ec16c1a79a030e532076cb73))
* a monorepo subfolder is present, refresh keeps to code-context, null entries are named (E81 review 1) ([f899a0d](https://github.com/abdelrahmannasr/yadflow/commit/f899a0dcb37f4f71851802c700ba02f9d2ed39c4))
* a workspace file sends only the Product's own registered repos to it, and stops the walk when it is not used (E80 review 1) ([2a01287](https://github.com/abdelrahmannasr/yadflow/commit/2a01287bb7fc30f4d2dc604273691ba20aec97e7))
* a worktree or nested repo inside a registered repo is its own checkout, never swapped for the repo's (E80 review 3) ([de05ebd](https://github.com/abdelrahmannasr/yadflow/commit/de05ebd33b5a21fe0c0d689fd9190ab99f4293c7))
* allow % in a URL's user and password for https only (E81 review 7) ([b1f05e4](https://github.com/abdelrahmannasr/yadflow/commit/b1f05e42453da655b0644032503fc4b6bec59db2))
* allow the file transport per URL, not per run (E81 review 4) ([fd88947](https://github.com/abdelrahmannasr/yadflow/commit/fd889479c6c99b3dbd6ac20ad0cfbdf592ec641d))
* an unreadable record is its own gate state, and the advice reads as steps (E124 review 5) ([8608e8e](https://github.com/abdelrahmannasr/yadflow/commit/8608e8ea6994607f3da8fef65b355823da257738))
* **checks:** a kept Product is read only when product-repo reaches nothing (E117) ([434f0c0](https://github.com/abdelrahmannasr/yadflow/commit/434f0c03d0ade65ec90f375e95cc129b59f97571))
* **checks:** a link.md's epic must be its story's own (E118) ([4f09325](https://github.com/abdelrahmannasr/yadflow/commit/4f09325f6e168db74ccc222ba0d8fc7feea30381))
* **checks:** a Product path starting with - is still walked twice (E117) ([a823dd5](https://github.com/abdelrahmannasr/yadflow/commit/a823dd56e8c13a7d94fb6874a21539fa286d97ec))
* **checks:** backfill-check folds every character a Mac folds into ASCII (E116) ([e913baa](https://github.com/abdelrahmannasr/yadflow/commit/e913baaf6c68e171e2e06f139c6b25bac9732b79))
* **checks:** backfill-check folds the Kelvin sign into k (E116) ([c5152c3](https://github.com/abdelrahmannasr/yadflow/commit/c5152c350ab1dd89e6906eac9433316be5ecf261))
* **checks:** backfill-check lists go through the stream, not the environment (E116) ([f2366f0](https://github.com/abdelrahmannasr/yadflow/commit/f2366f0c1433a05bae614956b66326223f2e51ab))
* **checks:** backfill-check pairs raw records, frees twins, checks links when specs are hidden (E116) ([6544926](https://github.com/abdelrahmannasr/yadflow/commit/654492634f9f65dbe702701ddaf8af038ba2beae))
* **checks:** backfill-check reads each spec by its object id (E116) ([6e44ae5](https://github.com/abdelrahmannasr/yadflow/commit/6e44ae576d547333bc1a256a1a3e473f8ddc5e1f))
* **checks:** backfill-check reads every spelling of the verified key (E116) ([81588e6](https://github.com/abdelrahmannasr/yadflow/commit/81588e62d71c60174fe678a8756d1a0806388554))
* **checks:** backfill-check reads the last verified: key, as YAML does (E116) ([36cb5cd](https://github.com/abdelrahmannasr/yadflow/commit/36cb5cda6a817b6a4d3504052058fa26c6eefb9d))
* **checks:** backfill-check reads the spec from the base and refuses links (E116) ([b63f5ac](https://github.com/abdelrahmannasr/yadflow/commit/b63f5ac706cd6155b5db63ffaf258dcd11d4269d))
* **checks:** close the gaps review 1 found in the Product and epic reads (E117, E118) ([a8d8178](https://github.com/abdelrahmannasr/yadflow/commit/a8d81780c35a651e30e51e5dcc0e30252ac50205))
* **checks:** close the gaps review 2 found in the Product reads (E117, E118) ([dcc5ea5](https://github.com/abdelrahmannasr/yadflow/commit/dcc5ea5667be4c52676656aef5723813edce4857))
* **checks:** close the gaps review 3 found in the Product reads (E117) ([fbb0768](https://github.com/abdelrahmannasr/yadflow/commit/fbb076848e5c1ba7f67ad34ff5d7b5b7d5d094e7))
* **checks:** compare the git folder as a folder, not a spelling (E117) ([2a824a8](https://github.com/abdelrahmannasr/yadflow/commit/2a824a83b4f8eb0129b1275ec8b45832d5f22d87))
* **checks:** contract-check fails a first spec whose product-repo reaches nothing (E119) ([a4738fc](https://github.com/abdelrahmannasr/yadflow/commit/a4738fce11d4b2e87ef6d03bcea865d22feb52dc))
* **checks:** contract-check folds every character a Mac folds into ASCII (E121) ([8422e70](https://github.com/abdelrahmannasr/yadflow/commit/8422e70e192f15c26053a94ccbf2ecb8c658d720))
* **checks:** read every NUL list with a newline in a name as ? (E121) ([2659211](https://github.com/abdelrahmannasr/yadflow/commit/2659211c94a28d52c7a25a956d8c75bab1dd61ec))
* **checks:** refuse a Product path inside the repo's own .git (E117) ([b726032](https://github.com/abdelrahmannasr/yadflow/commit/b7260323e1aebab247ad6367ea2bd1c6a6d4756d))
* **checks:** the first-spec FAIL fires only when the Product is not reached (E119) ([322ffe3](https://github.com/abdelrahmannasr/yadflow/commit/322ffe39fd2654aae5022898db3d3f71bd1d4f11))
* **checks:** the PR no longer chooses where the Product is read from (E117) ([68db03b](https://github.com/abdelrahmannasr/yadflow/commit/68db03b61269346a9c540f7fa39d4b37648f627b))
* **checks:** walk the Product path again from where it really lands (E117) ([1b0726d](https://github.com/abdelrahmannasr/yadflow/commit/1b0726d04a83544beef2bdfd3aac32f395d373bd))
* **ci:** Pages write scopes move to the job; one pin per action major (review 1) ([92a51fe](https://github.com/abdelrahmannasr/yadflow/commit/92a51febd1146c7f90528855d67cfa8d1be81255))
* **ci:** pin every workflow action by commit SHA and make the default token read-only ([43254bb](https://github.com/abdelrahmannasr/yadflow/commit/43254bba2c5606831ba7328896326c83c3dd4a3e))
* clean every printed path, one wording for the quote, and the door works from a Product subfolder (E49 review 2) ([85ea6a4](https://github.com/abdelrahmannasr/yadflow/commit/85ea6a4f5e99942aba7dd28fdd05605319cc241c))
* clone a registered repo only from a network address (E81 review 3) ([1582784](https://github.com/abdelrahmannasr/yadflow/commit/15827845f14329d1d592a01d68b8f3a9b122e19c))
* close the last one-key product.json hints, and refuse before touching .gitignore (E122 review 3) ([2b10f5b](https://github.com/abdelrahmannasr/yadflow/commit/2b10f5bd7568c5121adf72d5ab1f6e832c1029f9))
* **docs:** raise the docs shell version to 0.0.2 for the brace-expansion bump ([74498a5](https://github.com/abdelrahmannasr/yadflow/commit/74498a545b96923b5096b7adf06631e96ae7e616))
* **doctor:** ask for --overwrite-local only when a plain --fix would not do (E120 review 8) ([5950b89](https://github.com/abdelrahmannasr/yadflow/commit/5950b89def883390bafc0c3922ce4ad65d2f3131))
* **doctor:** decide the record's ahead/behind state by git, in one table (E120 review 5) ([1739cc5](https://github.com/abdelrahmannasr/yadflow/commit/1739cc5afff34d638376215c6da90d58aaf191bb))
* **doctor:** judge an off-branch clone's record as it will be after the switch (E120 review 9) ([39025bd](https://github.com/abdelrahmannasr/yadflow/commit/39025bd09c92870aacdcacca38cb3906c29da502))
* **doctor:** name `gate repair --push` for a stranded step on a verified Product (E48 review 3) ([29f0340](https://github.com/abdelrahmannasr/yadflow/commit/29f0340be0d0bef0f5e3d40a18d0da645e352b80))
* **doctor:** name a product-link record committed but never pushed (E120 review 3) ([4db532a](https://github.com/abdelrahmannasr/yadflow/commit/4db532a2712670e63f6caba85aeffd108ee63030))
* **doctor:** no silence over a broken record, and hints that work off the default branch (E120 review 6) ([97c714b](https://github.com/abdelrahmannasr/yadflow/commit/97c714b66429f3a9731fd0d853ab20fcaaff75f4))
* **doctor:** one clear step per repo in the product-link hint (E120 review 7) ([c117c3d](https://github.com/abdelrahmannasr/yadflow/commit/c117c3d2aa737df27c2a3167e2001dd8454654aa))
* **doctor:** tell unpushed, on another branch and behind apart (E120 review 4) ([9356748](https://github.com/abdelrahmannasr/yadflow/commit/935674881340e9c47aaba04b77196b343368cd64))
* drop the exact registry path from the warning, and clean C1 control characters too (E79 review 7) ([c70911c](https://github.com/abdelrahmannasr/yadflow/commit/c70911c5e199b2433325e3a4996b3fe240be42ad))
* **e120:** a record is ok only when committed as it stands (review 2) ([f2fc7de](https://github.com/abdelrahmannasr/yadflow/commit/f2fc7dec1435d009ead6966c831d4aa409871306))
* **e120:** a record right on disk reads ok, and --push still commits it (CI) ([a5cd7f5](https://github.com/abdelrahmannasr/yadflow/commit/a5cd7f541283a6715cc012bd57194f0684e2cdc8))
* **e120:** commit the record for sure, keep secrets out, keep local runs checking ([e96ed5d](https://github.com/abdelrahmannasr/yadflow/commit/e96ed5dc8b87938097fb35270d4b677c456377e3))
* every doctor command to copy takes registry text as one plain word (E81 review 11) ([e2d147a](https://github.com/abdelrahmannasr/yadflow/commit/e2d147addb163f5397b054f1e84b506b1732668c))
* **hook:** fail open under sh -e, follow no GIT_DIR, and name the repair that commits (E48 review 1) ([2991086](https://github.com/abdelrahmannasr/yadflow/commit/29910861d1c76763f765b2483ea412e8eba5d899))
* **hooks:** advice for a stuck old entry that is true in every case (E113 review 7) ([6d7fff1](https://github.com/abdelrahmannasr/yadflow/commit/6d7fff14a4a3d5bd1cb99b5bd0484cd292a0f109))
* **hooks:** give a local-ledger guard entry advice that works at apply too (E113 review 6) ([d26b241](https://github.com/abdelrahmannasr/yadflow/commit/d26b241af186961a40ca50dac289e3d6e230e1f8))
* **hooks:** judge an old hook script against the files as this run leaves them (E113 review 2) ([9a5df22](https://github.com/abdelrahmannasr/yadflow/commit/9a5df224c6e7322a6aebcc9a78b57afee1a2f59a))
* **hooks:** keep an old hook script until its new entry is committed (E113 review 1) ([c4fb5b3](https://github.com/abdelrahmannasr/yadflow/commit/c4fb5b37e3171604be7376e793cebd0eb194f14b))
* **hooks:** name what keeps an old hook script, and read HEAD once (E113 review 3) ([f1b95fc](https://github.com/abdelrahmannasr/yadflow/commit/f1b95fc2f135c5f4572d9e21b32e614a1ef77565))
* **hooks:** one sentence of advice for a stuck old hook entry, at plan and apply (E113 review 5) ([ab22b93](https://github.com/abdelrahmannasr/yadflow/commit/ab22b9348b659130fc1237786a4d6766919a580f))
* **hooks:** tell a capture-off Product to remove a stuck capture entry (E113 review 8) ([353053a](https://github.com/abdelrahmannasr/yadflow/commit/353053a017c5a0dad46c881abead93d65a9a704b))
* **hooks:** tell a local-ledger Product to remove a stuck guard entry (E113 review 4) ([0e1eaa5](https://github.com/abdelrahmannasr/yadflow/commit/0e1eaa5009f8cd06c39832faa9642ece7881e17b))
* **hook:** the agent's refusal gets the same fixes, and doctor names a hook git skips (E48 review 2) ([9551b1a](https://github.com/abdelrahmannasr/yadflow/commit/9551b1a4166bd4174a6a35f6655bbf5e805d3b90))
* join stays inside the workspace on disk, one bad entry fails alone, and init never takes over a code repo (E79 review 1) ([56f14ae](https://github.com/abdelrahmannasr/yadflow/commit/56f14ae7f90f4eddd6618bcf6a6f7e23947e850e))
* keep every URL form's host and user to safe characters (E81 review 6) ([61370c2](https://github.com/abdelrahmannasr/yadflow/commit/61370c28a911f4d39223a6eee2df6affc27415d7))
* keep the rename's own error when writeJSON's cleanup fails (E81 review 20) ([d5b860f](https://github.com/abdelrahmannasr/yadflow/commit/d5b860f66fce3e0c99739327e8662af49ba2fed7))
* keep writeJSON's own error when the temp cleanup fails (E81 review 19) ([b8d7640](https://github.com/abdelrahmannasr/yadflow/commit/b8d7640abc5b6fde91ef0c45a05e976c134912b4))
* ledger-guard reads a missing settings file quietly, and the roster hints name the file (E122 review 5) ([d00a117](https://github.com/abdelrahmannasr/yadflow/commit/d00a117d6cd535255b44b0ec3e61a38aa1774169))
* name a repos.json that does not parse instead of joining with no repos (E79 review 5) ([4a952e2](https://github.com/abdelrahmannasr/yadflow/commit/4a952e2dd80ea36b33aaa37c051da1f702980585))
* name the file in the last settings hints, refuse a pair that changed, and silence a missing settings file (E122 review 4) ([5aed634](https://github.com/abdelrahmannasr/yadflow/commit/5aed63409178e36954240e37ee11e53b1ab95e04))
* name the Product from the workspace folder instead of offering a second one, and match paths as the disk stores them (E80 review 2) ([71369b3](https://github.com/abdelrahmannasr/yadflow/commit/71369b3565d273ad6a2f6eb3bd3caa8f685e75f5))
* name the settings file a person should edit, and settle all pairs or none (E122 review 2) ([ccb8de4](https://github.com/abdelrahmannasr/yadflow/commit/ccb8de49a48397c14446faebf8c3d7ef1222abd5))
* name the settings file actually read, and keep risk-map advisory (E122 review 1) ([ab4fddc](https://github.com/abdelrahmannasr/yadflow/commit/ab4fddc495433cff0d013742f02086bea94b00a9))
* name the settings file on disk, and restore the old-name fallback (E124 review 1) ([cf24871](https://github.com/abdelrahmannasr/yadflow/commit/cf248716935eaebc9961ae8e9f8d8b27a123a9d0))
* never build a login command from a host that is not a plain host name (E81 review 13) ([0a09dc1](https://github.com/abdelrahmannasr/yadflow/commit/0a09dc11e047e483ea046720a9e505078e815ae5))
* never clone or register a repo path through a .git folder, and say what --dir is for each workspace verb (E79 review 2) ([6be43a2](https://github.com/abdelrahmannasr/yadflow/commit/6be43a274b392c405454d1a09d4f49143257d100))
* never write over an edited new name, keep one workflow running, and name a gate that rejects product (E123 review 1) ([d7dc72b](https://github.com/abdelrahmannasr/yadflow/commit/d7dc72bf0857ceda09db081be1b95647a20334c2))
* one plainHost test for every login command doctor prints (E81 review 14) ([8a25d94](https://github.com/abdelrahmannasr/yadflow/commit/8a25d947353538ce7b0ffe0f399d08082e791bab))
* one samePath for a git path against a Node path, and survive a missing .git/hooks (E48 review 5) ([156ec1e](https://github.com/abdelrahmannasr/yadflow/commit/156ec1e4d9d19e5cd22e454432b1eece6fac6ced))
* one terminal cleaner for every module that prints registry text (E81 review 12) ([805a4fd](https://github.com/abdelrahmannasr/yadflow/commit/805a4fd200c2465f9a491f44e81b60ed50605946))
* only the ledger door runs from a subfolder, and the sha — not an indent — keeps :: off a line (E49 review 3) ([9878423](https://github.com/abdelrahmannasr/yadflow/commit/987842384792905cbc15db429d5d3e3da76033e4))
* read any spelling of the profile mapping and branch, and never a comment (E123 review 3) ([67c3a55](https://github.com/abdelrahmannasr/yadflow/commit/67c3a559ae95dae1abae8f4561d5e04b073eca02))
* record the new name a kept rename installs, and say a profile gap only when it bites (E123 review 2) ([9c99014](https://github.com/abdelrahmannasr/yadflow/commit/9c990145a68596dddfa4c2534afae18f3615efda))
* refresh never writes through a .gitignore the Product commits as a link (E81 review 16) ([5d9a982](https://github.com/abdelrahmannasr/yadflow/commit/5d9a9822d73376c5f83a6fe880dd52adf075e67a))
* refresh stops at a linked .sdlc, --push included (E81 review 18) ([e79d64c](https://github.com/abdelrahmannasr/yadflow/commit/e79d64c503d3d96e8f1005b1560d4e815ecf2820))
* refuse a clone target with a link on its way, so a committed link cannot reach .git (E79 review 3) ([667d696](https://github.com/abdelrahmannasr/yadflow/commit/667d6964e9ceed75ce0ea1fb82b03d6cf7c324ea))
* refuse a control character anywhere in a registered git_url (E81 review 8) ([6edf593](https://github.com/abdelrahmannasr/yadflow/commit/6edf5937a094a827faf02454fa2f54803b0f2cd4))
* refuse any folder holding HEAD on the way to a registered subfolder (E81 review 2) ([0471334](https://github.com/abdelrahmannasr/yadflow/commit/04713341b8b3ea5ee55d59da82b9f818d6bfe2df))
* refuse encoded C1 and bidi characters; clean the last raw registry text (E81 review 9) ([7f7721b](https://github.com/abdelrahmannasr/yadflow/commit/7f7721b636fc19ed4736c6962ae3cd67726c3007))
* **release:** install an exact npm version, not npm@latest ([0bf8981](https://github.com/abdelrahmannasr/yadflow/commit/0bf89817da64f43f91fc281d42f76883c0f1a1ef))
* **setup:** compare hook folders by their long name on Windows (E48) ([8f1ac56](https://github.com/abdelrahmannasr/yadflow/commit/8f1ac5617cf50b89ca8626e5d15ec645b2ff64a5))
* **setup:** read a core.hooksPath typed in another case as the default folder where the disk ignores case (E48 review 6) ([997f77d](https://github.com/abdelrahmannasr/yadflow/commit/997f77d39d76c49a7e5b63845c867484fb180437))
* **skills:** yad-connect-repos frontmatter parses; two descriptions fit 1024 ([d6eaf55](https://github.com/abdelrahmannasr/yadflow/commit/d6eaf558d8296dbedacab3c70f9075d497222d56))
* the --profile hub advice names every gate in the way, in every state (E124 review 4) ([5d125ec](https://github.com/abdelrahmannasr/yadflow/commit/5d125ece69967c3c76d923da2c05decd1c500140))
* the --profile hub advice reads each gate's real state (E124 review 3) ([f00c51e](https://github.com/abdelrahmannasr/yadflow/commit/f00c51e7a4ec54bb6c126797478088c06365d746))
* the --profile hub advice waits for a gate that refuses product, and a repo named product is shown by its path (E124 review 2) ([80518c5](https://github.com/abdelrahmannasr/yadflow/commit/80518c5cbd3af2209882167bb381731190d2336a))
* the clone sets GIT_ALLOW_PROTOCOL; a local source must exist (E81 review 5) ([7963220](https://github.com/abdelrahmannasr/yadflow/commit/796322023a6bc90b541f66b3c383e34b1957c791))
* the drift advice names yad migrate --apply, and one drift lookup serves all (review 1) ([f158fa1](https://github.com/abdelrahmannasr/yadflow/commit/f158fa1f8311a71e5346dbd51ee6627a231b3dae))
* the ledger override claims only what it can see, and no control character reaches the CI log (E49 review 1) ([da7a6d9](https://github.com/abdelrahmannasr/yadflow/commit/da7a6d96cf762e7d23f5f4ae3c44c5c2e9dc195d))
* the solo people count judges each registered path before git runs (E81 review 15) ([993698a](https://github.com/abdelrahmannasr/yadflow/commit/993698a17f2496985da6b8c6160c2e9eeba83449))
* the unreadable-registry warning gives the real reason, and a null registry is named too (E79 review 6) ([9f426eb](https://github.com/abdelrahmannasr/yadflow/commit/9f426eb3697e473bde80468e0be5946de4041404))
* the unreadable-settings cell says only what is true (E124 review 6) ([5d43189](https://github.com/abdelrahmannasr/yadflow/commit/5d431894e377065ca1d26316973fd6cfabc7d3c9))
* when a file's two names disagree, the gate advice says yad migrate first (E124 follow-up) ([75d2184](https://github.com/abdelrahmannasr/yadflow/commit/75d2184480acc0d285d7718533ab9bf9d65cf723))
* writeJSON's temp file is random and exclusive (E81 review 17) ([b5cbcd9](https://github.com/abdelrahmannasr/yadflow/commit/b5cbcd935a81534b5f749eeba13c36711fb7a471))


### Documentation

* the guides, sites and diagram say Product, and a guide to the hand changes (E124) ([883cd6f](https://github.com/abdelrahmannasr/yadflow/commit/883cd6f56378dc58bbbd1a9ebdba0048a1e35c9a))


### Features

* .yad-workspace.json — yad finds the Product from any repo in the workspace (E80) ([27a7579](https://github.com/abdelrahmannasr/yadflow/commit/27a75793c558d597840d01c9f7986e25e7a5c42a))
* **checks:** check the Product out in CI where the record says (E120) ([b288326](https://github.com/abdelrahmannasr/yadflow/commit/b288326da2a72c3475d0cfafd2f8bc9540d0670d))
* **checks:** read where the Product lives from .sdlc/product-link.json on the base (E120) ([6b9e7b1](https://github.com/abdelrahmannasr/yadflow/commit/6b9e7b1f293183b89fda9d1aa9b748bcd62bb7f6))
* **commit:** yad commit --manual --reason, the door past the ledger hook (E49) ([5b4081a](https://github.com/abdelrahmannasr/yadflow/commit/5b4081a5bea4423c90b41a5ad676e0c5987bf0d9))
* **doctor:** warn checks:backfill-blind for an older backfill-check (E116) ([bfb82cf](https://github.com/abdelrahmannasr/yadflow/commit/bfb82cf2e0d956165c179a92a0e09fb46e8e97f9))
* **hook:** refuse a hand commit to the CI-owned ledger with a git pre-commit hook (E48) ([e2258b1](https://github.com/abdelrahmannasr/yadflow/commit/e2258b14f9c35af5057e109713c6407fae50b068))
* **hooks:** run the agent hooks as Node scripts, so Windows works without WSL (E113) ([887ceea](https://github.com/abdelrahmannasr/yadflow/commit/887ceeadabdb4f20482c3f3a5d29963c5fe74cc8))
* **repos:** write each code repo's product-link record, and warn when it is missing (E120) ([54f1fe3](https://github.com/abdelrahmannasr/yadflow/commit/54f1fe382d884aa2e72bb56c26197dd3e8e3c5c0))
* tell a repo named product apart, and name --profile hub in the team's workflows (E124 review 1) ([98fc15d](https://github.com/abdelrahmannasr/yadflow/commit/98fc15d345354c0df83ceae7d7aa4db5765c02b2))
* yad new, yad init and yad join — the three ways into a workspace (E79) ([dcccf67](https://github.com/abdelrahmannasr/yadflow/commit/dcccf670ffb4cb376aba6af26e602140328c00ea))
* yad repo clone fetches registered repos missing on this machine (E81) ([8a20504](https://github.com/abdelrahmannasr/yadflow/commit/8a20504f816ec556e55ec5db41b8f4350973e283))


### BREAKING CHANGES

* after `yad update` renames the installed CI names, a
team's own files that name the old ones must be changed by hand — GitLab
`needs:` / `dependencies:` / `extends:` / `!reference` naming a
`yad-hub-*` job, GitHub `workflow_run:` triggers naming `yad-hub-checks`,
status badges, CODEOWNERS lines, and scripts that read `--json` names or
`SDLC_HUB_CONFIG` / `.sdlc/hub.json`. Every case, with a before and
after: docs/migrations/hub-to-product.md.
* `--json` names that said `hub` now say `product`, and
`jsonVersion` is 2. `yad doctor` check ids `hub`, `hub-git-url` and
`ci-tags:hub` are `product`, `product-git-url` and `ci-tags:product`;
`yad open-pr` answers `baseSource: "product"` and `stage:
"product-shape" | "product-tooling"`; `yad check` / `yad update` answer
`items[].scope: "product"` and `commits[].label: "product"`; and
`yad history show` answers `productConfigWhy` where it answered
`hubWhy`. The audit commits are `chore(product): …`. See the
"What moved in jsonVersion 2" table in docs/CLI.md.
* `yad update` renames the Product's
.github/workflows/yad-hub-checks.yml and .gitlab/ci/yad-hub-checks.yml to
yad-product-checks.yml, the GitLab jobs yad-hub-* to yad-product-*, and
the yad-hub-bridge skill to yad-product-bridge. GitHub job names (the
required checks) do not change. Your own CI that names an old name — a
GitLab needs:/dependencies:/extends:/!reference, a GitHub workflow_run:
trigger on yad-hub-checks, a status badge, a CODEOWNERS line — must be
changed by hand; `yad doctor` lists each by file and line (renamed-ref:).
* yadflow 4 reads .sdlc/product.json (and each epic's
product-prs.json) first; .sdlc/hub.json and hub-prs.json are read only when the
new name is absent, are still written until 5.0, and are deleted in 5.0. This
corrects docs/migrations/shape-3.md and the 4.0.0-next.1 notes, which said the
old names stay the ones read for another major. When both names exist and say
different things, every command refuses (YAD-STATE-008) and the gates fail;
run `yad migrate` to see the difference and `yad migrate --apply` (or
`--apply --keep product|hub`) to choose. Edit settings by hand in
.sdlc/product.json, then run `yad migrate --apply --keep product`. Gates now
honour SDLC_PRODUCT_CONFIG before SDLC_HUB_CONFIG.

# [4.0.0-next.3](https://github.com/abdelrahmannasr/yadflow/compare/v4.0.0-next.2...v4.0.0-next.3) (2026-09-26)


### Bug Fixes

* **test:** strip the publisher's git identity from the whole test process ([8660f56](https://github.com/abdelrahmannasr/yadflow/commit/8660f5611f1c9f24a67eeead4302c4acca260ba3))

# [4.0.0-next.2](https://github.com/abdelrahmannasr/yadflow/compare/v4.0.0-next.1...v4.0.0-next.2) (2026-09-26)


### Bug Fixes

* **capture:** continue origin's branch when there is no local one; name a refused push (E43 review 2) ([8e2c07d](https://github.com/abdelrahmannasr/yadflow/commit/8e2c07d32d1b6882c7b543b9b3c65f96ca67e919))
* **capture:** every git call takes the environment runCapture was given (E43) ([c347c94](https://github.com/abdelrahmannasr/yadflow/commit/c347c9460154e6b30472a3a1aae2869354a6fce4))
* **capture:** prune deleted capture branches; read [a-z] and list brackets as GitHub does (E43 review 3) ([2322dcb](https://github.com/abdelrahmannasr/yadflow/commit/2322dcb0321ff02f0ebf22ecfe61b2979236944d))
* **capture:** subfolder Products, staged-then-deleted files, a plain push, and a truer workflow scan (E43 review) ([14f0eeb](https://github.com/abdelrahmannasr/yadflow/commit/14f0eeb6e5fe9ce21bdfe5fb168ace88a41d7ad6))
* **capture:** take design-links.json and test-links.json with the artifacts (E44) ([ad4f2cf](https://github.com/abdelrahmannasr/yadflow/commit/ad4f2cfc1f134c3b17616348081795a09939049a))
* **checks:** a C-quoted path is an artifact change; warn on a rename-blind workflow (E47 review 4) ([e6af8df](https://github.com/abdelrahmannasr/yadflow/commit/e6af8df0f4dafd3ec593da44114b07c45b67f54a))
* **checks:** E114 review 1 — one odd name per test, split lines, full hint ([df9f4dc](https://github.com/abdelrahmannasr/yadflow/commit/df9f4dcaf5736bfbd93a49c017ffae257e2b4ef6))
* **checks:** fold the long s into specs; say a file is a file (E115 review 2) ([373ba16](https://github.com/abdelrahmannasr/yadflow/commit/373ba16c81bc3c0eb5c56bb7adae48441b4f07a8))
* **checks:** let a PR of step owner files alone through on a Product (E47 review 2) ([f7ff5b0](https://github.com/abdelrahmannasr/yadflow/commit/f7ff5b062a51b455a18190a31ccbd5488fe5785f))
* **checks:** list a rename by both paths in contract-check and backfill-check (E114) ([09bb4de](https://github.com/abdelrahmannasr/yadflow/commit/09bb4de3f36e0fec0eb247565fc2364a46b482b8))
* **checks:** list renames and unquoted paths in the hub-checks diff (E47 review 3) ([bc270e0](https://github.com/abdelrahmannasr/yadflow/commit/bc270e0583a7583ffccea94b9ecaa1a11498ec46))
* **checks:** read specs/ without case; name a failed tree read (E115 review 1) ([a9fb725](https://github.com/abdelrahmannasr/yadflow/commit/a9fb72599a5980e9f2e8307cb87eca9ae31f17ca))
* **checks:** read the changed list as bytes; check each workflow line (E47 review 5) ([edc850b](https://github.com/abdelrahmannasr/yadflow/commit/edc850b20495a13d376b6f01dc02db61658d4e27))
* **checks:** refuse a second spelling of contracts/ or a story folder (E115 review 3) ([debc7b6](https://github.com/abdelrahmannasr/yadflow/commit/debc7b68f8bbddf5634322228f633327aba8c50a))
* **checks:** refuse a symlink or submodule under specs/ in contract-check (E115) ([e93387a](https://github.com/abdelrahmannasr/yadflow/commit/e93387aa036cc40b9d6741291a1ef518a0d03e1b))
* **checks:** say what the story-spelling rule does not catch (E115 review 4) ([3d36c93](https://github.com/abdelrahmannasr/yadflow/commit/3d36c934406b148c3601c5a6bfdacd40abccbad3))
* **claims:** find the first capture's base in one git call, with no cap (E46 review 2) ([e4a6fcf](https://github.com/abdelrahmannasr/yadflow/commit/e4a6fcf2a33acba0c4b76b5ba54e99d740dcd1d7))
* **claims:** keep the once-an-hour memory across a push; own edits only; over-report a missing base (E46 review 1) ([7ab038d](https://github.com/abdelrahmannasr/yadflow/commit/7ab038d436fc9d46009fd31139bd7327083ebac3))
* **claims:** pin the first-capture search against the person's git config (E46 review 3) ([80db192](https://github.com/abdelrahmannasr/yadflow/commit/80db1926695f60884a47b6a72b5a79f634ac5519))
* **claims:** read the Yad-Base trailer with a pinned separator (E46 review 4) ([c026fef](https://github.com/abdelrahmannasr/yadflow/commit/c026fef2454f6a5799b6e0f8fe5a04ee6cbbad62))
* **doctor:** read a gate one bash command at a time (E114 review 2) ([06d3f69](https://github.com/abdelrahmannasr/yadflow/commit/06d3f69113e3b19f3b9cee1cf77a637999372775))
* **doctor:** satisfy eslint — split on ** instead of a NUL placeholder; no useless assignment (E43) ([aad5822](https://github.com/abdelrahmannasr/yadflow/commit/aad582240fa0b8f4a279b0221100fba967ced20d))
* **fold:** fold a staged deletion; refuse mid-merge and on a detached HEAD (E44 review 1) ([4391b1b](https://github.com/abdelrahmannasr/yadflow/commit/4391b1b1eb6d22990b672a0d3f64b5fb5e77c5ec))
* **fold:** name a case-only rename only when git shows the new spelling (E44 review 4) ([2a6395c](https://github.com/abdelrahmannasr/yadflow/commit/2a6395c7f9ae7c7d9ee8bf1877e4cb770b2197c0))
* **fold:** never run git add with an empty list; refuse a git rm --cached path (E44 review 2) ([cfbaefc](https://github.com/abdelrahmannasr/yadflow/commit/cfbaefc9d8334a20ddbd585b9c2c25a0d31992f7))
* **fold:** tell a case-only rename from git rm --cached (E44 review 3) ([a374fc3](https://github.com/abdelrahmannasr/yadflow/commit/a374fc314f266354cdf96200b54dfa631423d4c2))
* **fold:** the Product level is seeded under either spelling; truer words (E44 review 6) ([c711326](https://github.com/abdelrahmannasr/yadflow/commit/c71132643b8c3ca1fb1d0b5c3a4739d0b18209dd))
* **fold:** the verified seed rule asks ledger-guard's own question; a change-epic's seed rides along (E44) ([f0ee36d](https://github.com/abdelrahmannasr/yadflow/commit/f0ee36d60bad06ac0920b64d97bf16e9f19a7a06))
* **gate:** a round keeps the fingerprint it opened with; one spelling across approvals and comments (E112 review 2) ([d7dbe57](https://github.com/abdelrahmannasr/yadflow/commit/d7dbe57d507f5c798236715e55b70ef42f273dbe))
* **gate:** approve keeps the review record; one spelling per person; a round is one version (E112 review) ([6f44c18](https://github.com/abdelrahmannasr/yadflow/commit/6f44c1887ae2c846bdcd1c14cf276624a2be91b6))
* **owners:** never fold an owner file; name off-chain files in doctor (E47 review 1) ([f23f606](https://github.com/abdelrahmannasr/yadflow/commit/f23f606f220aef583500c6f2a632ee8927307b6c))


### Features

* **capture:** yad capture snapshots Shape artifacts onto private yad/wip branches (E43) ([58b0181](https://github.com/abdelrahmannasr/yadflow/commit/58b0181f72fd88e97d391e0e52a46e8b5cdf1183))
* **claims:** yad claims — who else is editing which artifact, read from the capture branches (E46) ([6668441](https://github.com/abdelrahmannasr/yadflow/commit/66684416b5d3c1a2a04b069cd35b0d7f13e55ddb))
* **doctor:** warn when a step owner file does nothing (E47) ([b189abd](https://github.com/abdelrahmannasr/yadflow/commit/b189abdbc94aa0a36041d501b9cd09c5577d5a62))
* **fold:** yad fold <epic> <step> — one clean commit per authoring step (E44) ([a4a5285](https://github.com/abdelrahmannasr/yadflow/commit/a4a52857c2536b83d954e6a313863ecb16ecf01d))
* **gate:** yad gate approve, comment and advance for a Product with no platform (E112) ([50f7618](https://github.com/abdelrahmannasr/yadflow/commit/50f7618aae85fb269578055e5e12d33e58643fab))
* **owners:** assign an authoring step to one person (E47) ([f9f9bda](https://github.com/abdelrahmannasr/yadflow/commit/f9f9bdaf31206d8ac4c7d46b4d512f23b1e816d2))

# [4.0.0-next.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.19.0-next.2...v4.0.0-next.1) (2026-09-24)


* feat(checks)!: risk-route and hub-route print the approval count, not roles (E62) ([8754585](https://github.com/abdelrahmannasr/yadflow/commit/875458576c6800356980b302dd3366d0b7a5e02a))
* feat(checks)!: verified-commits checks signatures only; the author allowlist is gone (E62) ([67c0161](https://github.com/abdelrahmannasr/yadflow/commit/67c01612372f74e6c70b5af24636eae034fe34c7))
* feat(cli)!: every command answers --json in one envelope (E1) ([7862dfb](https://github.com/abdelrahmannasr/yadflow/commit/7862dfb7d496171bc5f8fa20e533ffc688c57f0e))
* feat(epic)!: shape 5 — the work-item type, and a chore may stand alone ([5eb24fb](https://github.com/abdelrahmannasr/yadflow/commit/5eb24fb04e5d6c686d92b69e4d1b8dd1ea41d46b))
* feat(gate)!: a team gate needs one approver, and approvals name the platform login (E62) ([3730b9c](https://github.com/abdelrahmannasr/yadflow/commit/3730b9cc4f58acede87f9a020ac1ded0b7cf1fdd))
* feat(gate)!: review and task PRs request no reviewers (E62) ([d9f3d76](https://github.com/abdelrahmannasr/yadflow/commit/d9f3d765cced1b50868197bf8622e891a2af0f3a))
* feat(gate)!: shape 9 — an approval's fingerprint leaves out the frontmatter status line ([226f9ec](https://github.com/abdelrahmannasr/yadflow/commit/226f9ec4b9c19bdd055a1f9094b5c95badd69864))
* feat(migrate)!: shape 8 — `yad migrate` moves the product level into foundation/ (E75) ([88e726f](https://github.com/abdelrahmannasr/yadflow/commit/88e726fe9b24737d02e2b7f32e167a60f09e6961))
* feat(setup)!: remove yad roster and stop collecting people in setup (E62) ([5eb6914](https://github.com/abdelrahmannasr/yadflow/commit/5eb69147c84aa6b83ddda2c3e394b4f183caca6a))
* feat(state)!: finish the hub to Product rename ([92a9750](https://github.com/abdelrahmannasr/yadflow/commit/92a9750e708ab130000872e09fd15ff68c4a3c00))
* feat(state)!: yad undefer re-opens a deferred step behind finished work (E41) ([518b7cc](https://github.com/abdelrahmannasr/yadflow/commit/518b7cc7c339f20cf417712b5e8da0e560312f29))
* feat(usage)!: yad usage lists people from activity, not from the roster (E62) ([0664996](https://github.com/abdelrahmannasr/yadflow/commit/0664996f4dae2f190fcd304cb259759054251a80))
* fix(docs)!: a failed docs build exits 1 and says which site failed ([381a000](https://github.com/abdelrahmannasr/yadflow/commit/381a0000754ff4eb9fec4856692d4627369d6420))


### Bug Fixes

* **agents:** answer Cursor in the protocol it actually reads ([d6d6175](https://github.com/abdelrahmannasr/yadflow/commit/d6d6175e71447e6ae735979631dd74802d3f0f13))
* **agents:** close the fifteen defects the deep review found ([cc42177](https://github.com/abdelrahmannasr/yadflow/commit/cc421772bceee0513a3ca30f382cdbb606de39d6))
* **agents:** close the five defects the E11 review found ([c4ca25f](https://github.com/abdelrahmannasr/yadflow/commit/c4ca25fd66d497157d2ee37707984b02f1c500b0))
* **agents:** close the four the audit had left open ([0e5dcd8](https://github.com/abdelrahmannasr/yadflow/commit/0e5dcd80a752f263a45865b3188edf57421818eb))
* **agents:** close the last three, and stop a comment claiming something false ([292a7b1](https://github.com/abdelrahmannasr/yadflow/commit/292a7b1c2b45457f230c39fc19f3db1535beb50d))
* **agents:** let the doctor see the script Cursor actually invokes ([a070911](https://github.com/abdelrahmannasr/yadflow/commit/a0709113dfca4b94608c0519157f0157060d3999))
* **artifact-status:** a "$" in a frontmatter value no longer corrupts the status flip ([545123a](https://github.com/abdelrahmannasr/yadflow/commit/545123a5889cf48910507872ba45607592650cd9))
* **checks:** a claimed Contract-Change with no lock at all now FAILS ([2008eea](https://github.com/abdelrahmannasr/yadflow/commit/2008eea518b4e20052fb277301140d33a9793182))
* **checks:** hub-route reads whole risk tags; route output stops claiming an author check ([53bda97](https://github.com/abdelrahmannasr/yadflow/commit/53bda9717e75367940abab8ab033f3429c274e22))
* **checks:** removing a contract slice under a lockless epic is allowed ([9d0b66a](https://github.com/abdelrahmannasr/yadflow/commit/9d0b66a412d19c6b222f9e3a24dbcac1a8bde4ad))
* **checks:** risk-route reads an older risk-map check as "not counted", never as "nothing is high" ([a486d7b](https://github.com/abdelrahmannasr/yadflow/commit/a486d7b7b46ae95df03f3a372b72f72cc61c0e6a))
* **checks:** run the risk-map awk in the C locale so every awk reads bytes ([4d0d748](https://github.com/abdelrahmannasr/yadflow/commit/4d0d748e0ce575178cfa2d1a9f42df82a40caf16))
* **cli:** a JSON refusal keeps what was done; every warning is collected (E1 review 1) ([41fce95](https://github.com/abdelrahmannasr/yadflow/commit/41fce957954e75bb64fb0ab4271270935e7dc2fc))
* **cli:** a later failure keeps its hint; every commit row has the same keys (E1 review 3) ([188b2de](https://github.com/abdelrahmannasr/yadflow/commit/188b2dec55ce8b25a9fa8fe8e471864141c1def4))
* **cli:** answer in JSON only when the running command is history (PR review 3) ([cdc8250](https://github.com/abdelrahmannasr/yadflow/commit/cdc8250b340693b5e80d8d49a26044305ec52a4a))
* **cli:** every line that names a skill asks the project, not the catalogue ([c085218](https://github.com/abdelrahmannasr/yadflow/commit/c08521818e951faddb04c4e26fe5639a70cc0f1b))
* **cli:** every sweep failure reaches the JSON; a refusal says what was committed (E1 review 2) ([dd7ef3e](https://github.com/abdelrahmannasr/yadflow/commit/dd7ef3e00713bdeba43b0870e70ac90ee4246bf7))
* **cli:** the history JSON error is exactly the documented refusal shape ([d20c9a3](https://github.com/abdelrahmannasr/yadflow/commit/d20c9a3ab7f83ed73139c62f4eb2622d8a44440d))
* **cli:** the review round — a write that ate a user's bindings, and five more ([3c63059](https://github.com/abdelrahmannasr/yadflow/commit/3c63059686c467c5a8b29367d1e7712472835b9b))
* **cli:** two more prototype holes, and yad-run reads the binding without a lane ([3a0a114](https://github.com/abdelrahmannasr/yadflow/commit/3a0a1146e2b50154a294cd8ae0e30dc0e4a2ee58))
* **codeowners:** a GitLab heading's unreadable default owners are reported (E68 review 3) ([cd9a1f1](https://github.com/abdelrahmannasr/yadflow/commit/cd9a1f1c6628040ccf3c35efad0c49185039e73e))
* **codeowners:** a path typed in another case is still the top folder; a refusal is JSON under --json (E69 review 5) ([397ccaf](https://github.com/abdelrahmannasr/yadflow/commit/397ccaf9efdf8b6807a04721a2bd726b49398863))
* **codeowners:** a pattern crosses a folder name holding a line break; no set copy per rule (E69 review 3) ([7341d79](https://github.com/abdelrahmannasr/yadflow/commit/7341d79080cc0d5558929869afbbfb812f84853e))
* **codeowners:** an exclusion's extra words are not an owner problem; describe the GitLab defaults rule ([4f50303](https://github.com/abdelrahmannasr/yadflow/commit/4f50303ac1fa9d50ad830a1c3ff7813f2a39bfc5))
* **codeowners:** exact dead-line answer for escaped characters; fast for every common shape; refuse --write= (E69 review 2) ([c52b17d](https://github.com/abdelrahmannasr/yadflow/commit/c52b17db4ba7829bd59497cd60a8e00eb52c839f))
* **codeowners:** no address in a not-read reason; fast dead-line check; exact file name; top folder only (E69 review 1) ([036f907](https://github.com/abdelrahmannasr/yadflow/commit/036f9078f09f220a45de5f10a44bb9998a3c8a9d))
* **codeowners:** read the file list only when a CODEOWNERS exists; a list git cannot produce is not known ([a2f0cc8](https://github.com/abdelrahmannasr/yadflow/commit/a2f0cc8a626be7720aaf3b7c99118a93a34ff002))
* **dial:** close the holes the E34 review found ([2038d19](https://github.com/abdelrahmannasr/yadflow/commit/2038d19bf596ae958e3b51fb2b0bc3b2fbbd4860))
* **docs:** a new yad release no longer marks every docs site stale ([bdbbff1](https://github.com/abdelrahmannasr/yadflow/commit/bdbbff1eaaf7d89e7582d43dbbc11df52de84bd4))
* **docs:** only a deploy where every site built ends on a tick (review 2) ([68251be](https://github.com/abdelrahmannasr/yadflow/commit/68251beb3d9208011481e77587ba4ffc46d923cf))
* **docs:** the review round — right site folder, a real test, no green tick after a failed deploy ([9f868d8](https://github.com/abdelrahmannasr/yadflow/commit/9f868d8332679ab437c49b8e07fc3a5d15534faf))
* **doctor:** "on every change" also when a scoped rule could not be read (E70 review 6) ([36e52ff](https://github.com/abdelrahmannasr/yadflow/commit/36e52ffd80b74a43404924f1b8aab9a0133ec8b6))
* **doctor:** a 404 on a list never means "they do not exist" (E70 review 27) ([8bdf98f](https://github.com/abdelrahmannasr/yadflow/commit/8bdf98f64dbb1924768d161d8019813e4aecf7f4))
* **doctor:** a 404 on the rules is a host without rulesets, not a permission (E70 review 28) ([f80f92d](https://github.com/abdelrahmannasr/yadflow/commit/f80f92d4c468195730ef1a9c28089fb07dfbcf28))
* **doctor:** a belief from a 404 may remove an offer, never add certainty (E70 review 30) ([a3f653d](https://github.com/abdelrahmannasr/yadflow/commit/a3f653d15514a7842cadefcd16772235df7dfee9)), closes [#7386](https://github.com/abdelrahmannasr/yadflow/issues/7386) [#29576](https://github.com/abdelrahmannasr/yadflow/issues/29576)
* **doctor:** a branch yad cannot read settles nothing (E70 review 24) ([8d9a46a](https://github.com/abdelrahmannasr/yadflow/commit/8d9a46a1a2826b09634fcfdbce4e820e94882392))
* **doctor:** a colon, not a second dash, in the GitLab sentence (E70 review 11) ([9d8c835](https://github.com/abdelrahmannasr/yadflow/commit/9d8c83525a69945753250f9acbedbe469dcc609a))
* **doctor:** a floor counts rules, not labels (E70 review 23) ([3f7d124](https://github.com/abdelrahmannasr/yadflow/commit/3f7d124d6698973d599da54bf64724f4fb8bf23a))
* **doctor:** a GitLab rule with no name reads as "an approval rule" (E70 review 12) ([5ada04a](https://github.com/abdelrahmannasr/yadflow/commit/5ada04abb6356099a81280a910bc181a09b37dae))
* **doctor:** a hint hedges wherever its own message does (E70 review 31) ([e256f06](https://github.com/abdelrahmannasr/yadflow/commit/e256f06c50db96cfbab79dda4e91a63fcf91c456))
* **doctor:** a pointer only where something was unread, and numbers that agree (E70 review 16) ([2ff23f5](https://github.com/abdelrahmannasr/yadflow/commit/2ff23f53b12d0fa3f5d5d00766a90c4333d6dd80))
* **doctor:** a protection line states only what the platform answered (E70 review 3) ([453f646](https://github.com/abdelrahmannasr/yadflow/commit/453f6463040578c297c46f4cd22ba0521860c27f))
* **doctor:** a read that answered nothing says so, and one source is named once (E70 review 22) ([25eabe8](https://github.com/abdelrahmannasr/yadflow/commit/25eabe8d02778514bafdbf25b3698caac6a4b2f5))
* **doctor:** a rule keyed on a wording must say when it stops firing (E70 review 32b) ([6beeb6f](https://github.com/abdelrahmannasr/yadflow/commit/6beeb6f8c3c1f72f30c869559b763f6e3a6097e0))
* **doctor:** a sentence for a count read beside a protection that was not (E70 review 8) ([8421b00](https://github.com/abdelrahmannasr/yadflow/commit/8421b0060e54308632bbfacaf89149eabb9da98c))
* **doctor:** an id reads as an id, and no sentence pairs two dashes (E70 review 13) ([8a07f2b](https://github.com/abdelrahmannasr/yadflow/commit/8a07f2bd8b99785ed3bcdf192269113c7ac038c4))
* **doctor:** apply round 16's fixes to their twins as well (E70 review 17) ([f99db88](https://github.com/abdelrahmannasr/yadflow/commit/f99db8823e34dce8eb84c3bde8f87c04385d0f7f))
* **doctor:** compare artifacts the way every reader of the field does ([75688d9](https://github.com/abdelrahmannasr/yadflow/commit/75688d9208608c1626cbfdbcb274b0e2f3960979))
* **doctor:** give the missing-default hint E109's two repository actions, from one string (E110) ([2e751a9](https://github.com/abdelrahmannasr/yadflow/commit/2e751a984e18a1faa007caee0488b11454292c33))
* **doctor:** name folders under epics/ that are not valid epic ids ([1e0e4ac](https://github.com/abdelrahmannasr/yadflow/commit/1e0e4ac6357f03def0362ef5201e39e352b3a40b))
* **doctor:** never read a count or "not protected" the platform did not prove (E70 review 1) ([4800bff](https://github.com/abdelrahmannasr/yadflow/commit/4800bffbbeb8bebdf8a20f228992c82d88a98028))
* **doctor:** never rule a cause out and then offer it again (E70 review 29) ([aeef14b](https://github.com/abdelrahmannasr/yadflow/commit/aeef14b152e6941e7681901ce633e87339b1435a))
* **doctor:** point the legacy BMAD hints at what still works (E3) ([60df2dc](https://github.com/abdelrahmannasr/yadflow/commit/60df2dc168751f27bd6a892698f211550abd18b6))
* **doctor:** read the GitLab branch itself; a rule on an unprotected branch is no hold (E70 review 2) ([90d8df9](https://github.com/abdelrahmannasr/yadflow/commit/90d8df9581ba9c7f21b528fc119a4fb00e75a774))
* **doctor:** restore a guard I wrongly called unreachable (E70 review 18) ([dabd9a1](https://github.com/abdelrahmannasr/yadflow/commit/dabd9a1042da5db52e51c48ba5671e833269ed87))
* **doctor:** say GitHub's flag the same way everywhere; fill the level table (E70 review 9) ([dca372b](https://github.com/abdelrahmannasr/yadflow/commit/dca372bd289461235cab097b08e87561f5f3c0c6))
* **doctor:** say only what this read leaves possible (E70 review 15) ([328cf0a](https://github.com/abdelrahmannasr/yadflow/commit/328cf0a6a32de5805b60f6f33ff159ba1c8c5d90))
* **doctor:** say the GitLab repository could not be read, not that your login cannot (E109) ([3a8ffa5](https://github.com/abdelrahmannasr/yadflow/commit/3a8ffa583d6ac7f15270a9c217c77be5700b585c))
* **doctor:** see a step that carries ONLY the new dial name ([8ad471f](https://github.com/abdelrahmannasr/yadflow/commit/8ad471f2d90ef4d90df6016b92b4064ce867631b))
* **doctor:** stop the theme checks reporting correct files ([c6c3a0c](https://github.com/abdelrahmannasr/yadflow/commit/c6c3a0c278ccad2734061e1bd04fbb8b578431f6))
* **doctor:** tell the two reach gaps apart, and check every partly read line (E70 review 25) ([31dcf1d](https://github.com/abdelrahmannasr/yadflow/commit/31dcf1d5fd0a6e7f55dc4ee249b9c9f277b00500))
* **doctor:** test the GitLab repository 404 on the shape GitLab really sends (E109) ([81f4001](https://github.com/abdelrahmannasr/yadflow/commit/81f4001f518ea9cd65f31bb93f265176244408a9))
* **doctor:** the banner needs no rule at all, and lint is green again (E70 review 5) ([7830496](https://github.com/abdelrahmannasr/yadflow/commit/783049648722440999cde7ca079f6d61f0cff536))
* **doctor:** the clause binds to the rule, not to the branch it names (E70 review 26) ([4ea1403](https://github.com/abdelrahmannasr/yadflow/commit/4ea140368d7d71451204f49304b71fba52c4bbf7))
* **doctor:** the joined GitLab phrase reads as a sentence (E70 review 10) ([f81a423](https://github.com/abdelrahmannasr/yadflow/commit/f81a423bf0b5a672e0441ebfa04f2ac3e7fd18d3))
* **doctor:** the last paired dashes, and a limit narrower than the code (E70 review 14) ([d67ae31](https://github.com/abdelrahmannasr/yadflow/commit/d67ae3144e6735db23e73b9a9daa54e29e99a0a4))
* **doctor:** the review round — a finding whose only remedy always failed ([2783186](https://github.com/abdelrahmannasr/yadflow/commit/27831861756450ed0067271a80f08062e3c35b44))
* **doctor:** the solo line carries the same facts; hedge what is not read (E70 review 4) ([7019585](https://github.com/abdelrahmannasr/yadflow/commit/7019585ec60deaa28f4217f52a531c8e2943e8fa))
* **doctor:** the split turns on what the read proved, not where the name came from (E70 review 32) ([3930636](https://github.com/abdelrahmannasr/yadflow/commit/3930636ea87f92275c19fa6751c4a5be1ba074c5))
* **doctor:** the tier framing belongs to a refusal, and the grid reaches every branch (E70 review 21) ([c2377ef](https://github.com/abdelrahmannasr/yadflow/commit/c2377ef37fd0ae9e11f9b6d7b4454c3db23c8e4c))
* **doctor:** two answers that disagree are not known; a rule elsewhere is not "no rules" (E70 review 7) ([b002fd8](https://github.com/abdelrahmannasr/yadflow/commit/b002fd89fe9d95b402cb422e7491093b89510b4d))
* **engine:** drop the profile field nothing read, and fix the test seam ([07af526](https://github.com/abdelrahmannasr/yadflow/commit/07af526629684ee5b5c53438b13e2983ccb82bfc))
* **epic:** close the holes the E42 review found ([574870f](https://github.com/abdelrahmannasr/yadflow/commit/574870f0d6ebfe1d0c5501daa74a7927662fc13e))
* **epic:** protect the reserved front-zero id, and stop a false type clash ([871f763](https://github.com/abdelrahmannasr/yadflow/commit/871f763bbf0df4ca92f4991b1456db00bb2aecec))
* **foundation:** close the holes the roadmap-status review found ([69392d4](https://github.com/abdelrahmannasr/yadflow/commit/69392d441b4212448e0e3092eb74dc313e1f19b2))
* **foundation:** skills that hand-apply the gate know the Foundation, and the preview lists every moved file ([8e20897](https://github.com/abdelrahmannasr/yadflow/commit/8e20897d56c4c047d207fffdd7a644ebb81ae149))
* **foundation:** the review round — one product level in the guard, and a move that cannot strand ([5bca4ba](https://github.com/abdelrahmannasr/yadflow/commit/5bca4baded95a108018a780fd0c6ec06f1b3c62b))
* **gate:** `gate status` counts approvals the way the gate counts them ([eda7429](https://github.com/abdelrahmannasr/yadflow/commit/eda7429d6454f93c3ce034456ab61ab6b5afa3a7))
* **gate:** `gate status` prints the shortfall, and honours a skip only where the gate does ([95c9c2a](https://github.com/abdelrahmannasr/yadflow/commit/95c9c2a49adfcea6f4e8daf13932d386d4c5a75a))
* **gate:** a hand-edited cap below 1 is not printed; the inherited test says what it checks (E72) ([49dcef7](https://github.com/abdelrahmannasr/yadflow/commit/49dcef760aa00a46ec157cba2f78b90f9103b77f))
* **gate:** a malformed record in the merged review's own epic no longer stops the merge ([24eec39](https://github.com/abdelrahmannasr/yadflow/commit/24eec393e6b8ddbdefe71944c0045bbccda2dc16))
* **gate:** a shared roster name is never matched by name; gate open stamps the old PR (E62) ([a2b15eb](https://github.com/abdelrahmannasr/yadflow/commit/a2b15eb0d4519a05abe77ebb2ff64b6039ce9ea9))
* **gate:** a short-lane review PR does not ask for a contract re-lock it cannot do ([4855f3a](https://github.com/abdelrahmannasr/yadflow/commit/4855f3afaf90a885d3e1ae1c4d1d133857d6d142))
* **gate:** an exact submission time beats the roster name table; usage and doctor follow the simulation ([4d2c55c](https://github.com/abdelrahmannasr/yadflow/commit/4d2c55c45c7409942287a1b8834f2c58da756e5d))
* **gate:** an exact submission time continues only that review's records, never the whole name ([beaa5e3](https://github.com/abdelrahmannasr/yadflow/commit/beaa5e35a3aa77e85207b00d271885bddbd69e39))
* **gate:** claim and keep older records per review, so a closed step never deletes the other person's history ([1ed2070](https://github.com/abdelrahmannasr/yadflow/commit/1ed2070779055ccf610c0ad0012978183c7b08d0))
* **gate:** close the gaps the E18 review found ([69aa2cf](https://github.com/abdelrahmannasr/yadflow/commit/69aa2cfcf88db681dfb08cc89a200ef58a23a88a))
* **gate:** close the holes the E76 review found ([e460fb2](https://github.com/abdelrahmannasr/yadflow/commit/e460fb21f8efd9eb34ef1569361973a8297f3321))
* **gate:** eighth review round — "after the cap", one dead branch, two comments (E73) ([62e47c3](https://github.com/abdelrahmannasr/yadflow/commit/62e47c3181908e49bc69407775b51ad49951f083))
* **gate:** fifth review round — an approval anywhere is evidence, and every what-if line is conditional (E73) ([5b78858](https://github.com/abdelrahmannasr/yadflow/commit/5b788587187cdce397d36bb9efdbd772cadaaefc))
* **gate:** fourth review round — the floor wording on every surface, and a cap only ever lowers (E72) ([81dc0d8](https://github.com/abdelrahmannasr/yadflow/commit/81dc0d866118b167ca18d40531abf3ba53a856e8))
* **gate:** fourth review round — two kinds of line, each said once, and the GitLab gate bot is not a person (E73) ([622c6d6](https://github.com/abdelrahmannasr/yadflow/commit/622c6d66d35df22fde619e09cd69c0dc6de97e3d))
* **gate:** keep people under a shared roster name apart; read the PR number from its own segment ([b30ba90](https://github.com/abdelrahmannasr/yadflow/commit/b30ba9051a8a4d291b70bad18f47807ac4fee21b)), closes [#2048](https://github.com/abdelrahmannasr/yadflow/issues/2048)
* **gate:** old approvals stay with their person in every platform order (E62 review) ([8379656](https://github.com/abdelrahmannasr/yadflow/commit/83796566ca4f35452e717b63b9f08c7caf081d4f))
* **gate:** recognise old approvals exactly, and never pass one that is stale (E62 review) ([58fe6d2](https://github.com/abdelrahmannasr/yadflow/commit/58fe6d295dbfaa795f771c79e1be1f6f0a052800))
* **gate:** review round — the names check needs a login, and sees a team of one that reads as two (E73) ([65512d0](https://github.com/abdelrahmannasr/yadflow/commit/65512d0decc079c0a76867b8b05065fe3baef37f))
* **gate:** round-2 review — singular in open-pr's cap, and doc/test wording that still read as enforced (E72) ([64323b0](https://github.com/abdelrahmannasr/yadflow/commit/64323b0695792c7c9e6dc6ccc97fb56f516ff76a))
* **gate:** second review round — the silent-path test compares ledgers; doc conditions stated whole (E73) ([5580624](https://github.com/abdelrahmannasr/yadflow/commit/5580624d87dcf685eba6cdb2403ffce112b28974))
* **gate:** seventh review round — the smallest team is the larger of the logins and the names (E73) ([bcbdb32](https://github.com/abdelrahmannasr/yadflow/commit/bcbdb32d3a1d8646999e183aed3b67a481a3ad7d))
* **gate:** show the capacity cap and hold on the base alone until E73 (E72) ([3da8498](https://github.com/abdelrahmannasr/yadflow/commit/3da849895011ff19d1368499d825a2b9723a5583))
* **gate:** sixth review round — "no approval" names the window, and a name is "not matched to a login" (E73) ([d592818](https://github.com/abdelrahmannasr/yadflow/commit/d592818b24d4e78d9bf3563398a45fef87447d92))
* **gate:** the login stamp merges only proven reviews and never stops a merge ([5c80ce9](https://github.com/abdelrahmannasr/yadflow/commit/5c80ce95a0852fcb2d593c0edf7aac80d54f50fd))
* **gate:** the product-level move waits for its review, a clean checkout, and the default branch ([91193be](https://github.com/abdelrahmannasr/yadflow/commit/91193be19f652db23f6229026db9d81df0f5db4b))
* **gate:** the review-PR body is the one surface where the count LASTS, so the line dates itself ([6b378fc](https://github.com/abdelrahmannasr/yadflow/commit/6b378fc28a23543da2b67bc1bf27f07f29bded46))
* **gate:** third review round — no cap on a shortcut pass, one copy of the cap's words (E72) ([81d86c8](https://github.com/abdelrahmannasr/yadflow/commit/81d86c86cea311a66c6658ac951371cc82b9e405))
* **gate:** third review round — the silent-path test compares the PR records too; one prefix on every site (E73) ([7b3d874](https://github.com/abdelrahmannasr/yadflow/commit/7b3d874c207f103479dc5df84a398cec1ca9fbf4))
* **history:** a printed [@word](https://github.com/word) is always a real login; GitLab defaults only for an ownerless entry (E68 review 4) ([cadd82b](https://github.com/abdelrahmannasr/yadflow/commit/cadd82bf43c8adecde2aa5aab1dc156f7b7bf708))
* **history:** count as the gate counts; keep a thread's root; print every field safely (E20 review 2) ([a539bfc](https://github.com/abdelrahmannasr/yadflow/commit/a539bfc595d22bd5e574e04b02d7f1fbcd2efae6))
* **history:** follow the real thread, print only safe text, judge approvals as gate status does (E20 review) ([2654480](https://github.com/abdelrahmannasr/yadflow/commit/265448010a526656ef818f710ed2e7e63e7f682c))
* **history:** name an approver by the gate's test; refuse every flag it does not take (PR review 2) ([406dce6](https://github.com/abdelrahmannasr/yadflow/commit/406dce685068993e7e187dbd76e107c6897f0468))
* **history:** second-review findings for E68, and E67's address-shaped name ([86e34c0](https://github.com/abdelrahmannasr/yadflow/commit/86e34c025dd37e397f16e22fac35485cf52ccaa6))
* **history:** the whole-PR review — strict settings, JSON refusals, shape done, exact search (E20) ([e9e13ed](https://github.com/abdelrahmannasr/yadflow/commit/e9e13ed4202c723fe3563be4cd254981ecdeb14c))
* **history:** waive a step by the gate's own test, not its final state (E20 review 3) ([dd5665e](https://github.com/abdelrahmannasr/yadflow/commit/dd5665ede9f4fec14a2b20425e5a59e12cf78009))
* **hub-bridge:** the gate-sync fragments ship the major their release publishes ([01ac858](https://github.com/abdelrahmannasr/yadflow/commit/01ac8587d5affc4e0f87c27f935b18f1342683c5))
* **index:** clean a title before unquoting it; drop bidi controls (E111 review 4) ([5ff9755](https://github.com/abdelrahmannasr/yadflow/commit/5ff97552f2af139c9634e2d398f79089ecc271a0))
* **index:** commit the index only when git holds exactly what it read (E19 review) ([1b354bc](https://github.com/abdelrahmannasr/yadflow/commit/1b354bcf4a5881aa9c74cdc028dec2562bc8418e))
* **index:** drop control characters from a title (E111 review 3) ([65ac5f7](https://github.com/abdelrahmannasr/yadflow/commit/65ac5f7c567c041c2cb027676440698ddf9e1078))
* **index:** read a double-quoted title with JSON's escapes; pin every title rule (E111 review 2) ([0a6b820](https://github.com/abdelrahmannasr/yadflow/commit/0a6b82081d63f26953c54a67af14b31ccf164674))
* **index:** read a YAML-quoted title as YAML does, keep it one line (E111 review) ([972920f](https://github.com/abdelrahmannasr/yadflow/commit/972920ffa7e462da8d79ec747060fa57d9d82b83))
* **ledger:** the lock loop could never give up — two `continue`s skipped the cap and the sleep ([e66eab6](https://github.com/abdelrahmannasr/yadflow/commit/e66eab61910eb3b4bd7c3f9ba50f9fa9c39b5fa9))
* **lifecycle:** place an epic in Build, and keep the discovery epic off the ladder ([1c01e0c](https://github.com/abdelrahmannasr/yadflow/commit/1c01e0c8cf7aa2410b12969e43e5e45b5402edf2))
* **migrate:** name every file the apply writes, and repair a half-made pair ([a3211e3](https://github.com/abdelrahmannasr/yadflow/commit/a3211e3dfc246bbe89ef3bc322fa6be29bd735bb))
* **migrate:** the --json preview names the product config's mirror partner ([1eb4738](https://github.com/abdelrahmannasr/yadflow/commit/1eb4738c64899db78fad46036603e2fc7b71f99c))
* **mode:** close the gaps the E10 review found ([afbeca4](https://github.com/abdelrahmannasr/yadflow/commit/afbeca4599f379e0e815a3bb48e253461f9d931a))
* **mode:** only a login's approval proves a second person; one wiring for the suggestion (E74) ([0bd132f](https://github.com/abdelrahmannasr/yadflow/commit/0bd132f7664645f56dcb182c29721f7a94713245))
* **next:** an off-route step is not an unknown one, and a phase is not a passed one ([7f08da2](https://github.com/abdelrahmannasr/yadflow/commit/7f08da218463caa7f630a464ba0423bba145c746))
* **open-pr:** no address, no cross-platform join, no quiet "nobody" (E68 review) ([0d7814e](https://github.com/abdelrahmannasr/yadflow/commit/0d7814e1021dfc73845e65e7403a6ea66d2f9b6d))
* **people:** a mistyped future approval is not proof even beside a current commit (E74) ([c1b9d7c](https://github.com/abdelrahmannasr/yadflow/commit/c1b9d7c18963133fca92e2eaaa4fdcd76676986e))
* **people:** ask git for an absolute date, so the count really does read no clock (E71) ([e065734](https://github.com/abdelrahmannasr/yadflow/commit/e0657347462310ef315068a3e9f3ba52d08b2b0a))
* **people:** close the identity question — `source: 'bridge'` is the proof, and the keyspace is namespaced ([9e055d7](https://github.com/abdelrahmannasr/yadflow/commit/9e055d711a70c2a6b6798dc5f87ec8a53be45158))
* **people:** the review round — eleven ways a partial read still became a number ([edf858e](https://github.com/abdelrahmannasr/yadflow/commit/edf858e6d3b2f5bd29877fe04517d8bcd5c4cdc8))
* **people:** validate the date git hands back — a formatter is not a validator ([dc1249a](https://github.com/abdelrahmannasr/yadflow/commit/dc1249aeae31e107eec359494b95e2230a16a4eb))
* **release:** refuse to ship a file-shape change as anything but a major ([173dc9a](https://github.com/abdelrahmannasr/yadflow/commit/173dc9a76453b0e5e0ec2341ad05458b71d9a085))
* **release:** the release checks ask semantic-release what a commit releases ([c5de745](https://github.com/abdelrahmannasr/yadflow/commit/c5de7453ed41bb5a6bac514652a857b6db5d7f8a))
* **risk-map:** close ten review findings in the map, its check and its command ([aafc578](https://github.com/abdelrahmannasr/yadflow/commit/aafc578c43cc2282e5aa837f3f88768cd7e5e30d))
* **risk-map:** doctor's section sat under threadChecks' comment; stale comments and help alignment ([5258b54](https://github.com/abdelrahmannasr/yadflow/commit/5258b54f352ba1d0276bec098d766e233beee77a))
* **risk-map:** every pathspec is :(literal) — a map name describes a directory, it never tells git what to do ([6a4ef28](https://github.com/abdelrahmannasr/yadflow/commit/6a4ef28bb105b3129445cef925d420863b7f271b))
* **risk-map:** first-review findings — a quoted path, a move out, an older check, and a name's own spacing ([016ad87](https://github.com/abdelrahmannasr/yadflow/commit/016ad87d050b611d69b6fb7d48a850dfac17a2a7))
* **risk-map:** first-review findings — read the base map from any subfolder, and never exit 1 on a trailing comma ([e6ac49f](https://github.com/abdelrahmannasr/yadflow/commit/e6ac49f32f5944d2beddbe3adc0b1b4ee2ca3ed7))
* **risk-map:** four second-review findings in the PR check and the file list ([c5eb332](https://github.com/abdelrahmannasr/yadflow/commit/c5eb33293b9dde0bfc0509dbcba45e94116646b0))
* **risk-map:** second-review findings — a failing git step is "not counted", and the check runs from the repo root ([c51a882](https://github.com/abdelrahmannasr/yadflow/commit/c51a882bcac73561b216e936ff495158d050782a))
* **risk-map:** second-review findings — a newline in a file name, and a merge that hid a real author ([845a341](https://github.com/abdelrahmannasr/yadflow/commit/845a341e08495cfc81dc24998e7bd80190587a62))
* **risk-map:** third-review finding — a failing git ls-tree is "not counted", not "no map" ([efeffc0](https://github.com/abdelrahmannasr/yadflow/commit/efeffc0e4bf5edfadbcc2a67fbc6b6397e1a63c5))
* **risk-map:** third-review findings — bytes for every tool in the check, and only the map itself counts as deleted ([ac4569e](https://github.com/abdelrahmannasr/yadflow/commit/ac4569ec8dba85ea39a7659e8b6038e7a1025d89))
* **setup:** keep a team's edit to .sdlc/config.yaml through yad update (E3) ([86b2034](https://github.com/abdelrahmannasr/yadflow/commit/86b20348a08bb0a82ce5de03bad0ec5347cbc15e))
* **skills:** the epic.md templates were unreadable by the gates they feed ([96922de](https://github.com/abdelrahmannasr/yadflow/commit/96922de4ae3e08efe8faee2cbff5abe6c468eabc))
* **skills:** the review gate must open the gate with the engine, not by hand ([f453509](https://github.com/abdelrahmannasr/yadflow/commit/f453509cbcdd0ec7fa9156af9324eb940846efb4))
* **skip:** close the holes the E39 review found ([33eb17a](https://github.com/abdelrahmannasr/yadflow/commit/33eb17a85f982456549b225603db04747cd27d94))
* **skip:** close the holes the verified-skip review found ([311e1ca](https://github.com/abdelrahmannasr/yadflow/commit/311e1cab3f439fc3a4752d997bdb2260ac42bf47))
* **skip:** refuse a skip on a ledger CI owns on a verified Product ([b9b2d1a](https://github.com/abdelrahmannasr/yadflow/commit/b9b2d1a54f7a31deaf75746581beb3e217611555)), closes [#162](https://github.com/abdelrahmannasr/yadflow/issues/162)
* **state:** a corrupt ledger gets an error with a hint, not a stack trace ([2cda22d](https://github.com/abdelrahmannasr/yadflow/commit/2cda22d76328e373dfc46b072385b02715529b95))
* **state:** a gate write moves the recorded shape, not just the fields ([6906c57](https://github.com/abdelrahmannasr/yadflow/commit/6906c577251d96ddf583e5fb83dfb265eb985a86))
* **state:** a short lane has no optional steps, and that is not a broken chain ([136eec8](https://github.com/abdelrahmannasr/yadflow/commit/136eec83888d5915facdf80c9dd073ff56d95513))
* **state:** close the holes the E41 review found in re-open and debt ([9b8565e](https://github.com/abdelrahmannasr/yadflow/commit/9b8565e165869f5a6b10f5c46c887bc422ce78d2))
* **state:** keep the product-level role under BOTH spellings, and report drift ([1b9ac44](https://github.com/abdelrahmannasr/yadflow/commit/1b9ac441a6055f2b17422f11c0aee0a025c7b3ba))
* **state:** make the two names one file, in both directions ([0a842c7](https://github.com/abdelrahmannasr/yadflow/commit/0a842c74560d96c47064009b3ab4714f0f00ab7f))
* **state:** one rule for "this epic's route never had that step" ([b687048](https://github.com/abdelrahmannasr/yadflow/commit/b687048e49c7bcfa4f512c7e92de31e6dce8f0d7))
* **state:** shape 6 stamps against the routes that existed when it landed ([939c862](https://github.com/abdelrahmannasr/yadflow/commit/939c86228b20540ad22c621c19b63e4859899647))
* **state:** the count reports, it does not hold a gate — yet (E7 review round) ([10bc3ff](https://github.com/abdelrahmannasr/yadflow/commit/10bc3ff06816ff6430bc47b8382363d57c6b9380))
* **state:** the review round — a live writer of `blocked` this change said did not exist ([7136b93](https://github.com/abdelrahmannasr/yadflow/commit/7136b930b10bba4e8ffe03d217e706409bd5153e))
* **state:** write the work-item type at the top of state.json, not the bottom ([195c03a](https://github.com/abdelrahmannasr/yadflow/commit/195c03aa96f5c12526b22d54c4db9ad9d4a4ef63))
* **thread:** an epic never owns an artifact its route has no step for ([6725c5a](https://github.com/abdelrahmannasr/yadflow/commit/6725c5ae9dde8e226f34ae1e1d5888fa86811641))


### Features

* **agents:** support agents beyond Claude Code, and guard Cursor too (E11) ([8481398](https://github.com/abdelrahmannasr/yadflow/commit/848139856c5d23cdf52b601d02f7155d5756d9b4))
* **checks:** guard the Foundation ledger in foundation/ (E75) ([0608e41](https://github.com/abdelrahmannasr/yadflow/commit/0608e41f8a203a633b4ef2e3449711de9201890c)), closes [#162](https://github.com/abdelrahmannasr/yadflow/issues/162)
* **checks:** guard the Product index as CI-owned on a verified Product (E19) ([5396827](https://github.com/abdelrahmannasr/yadflow/commit/5396827650597341cd98e935c595c73899b4a61f))
* **checks:** risk-map-check.sh warns on every PR where the risk map went stale ([bc2ada8](https://github.com/abdelrahmannasr/yadflow/commit/bc2ada8707a9499d5ef8afcb1e4259be02980eef))
* **cli:** add `yad skill` to bind, list and unbind a step's skill ([7b4c9c6](https://github.com/abdelrahmannasr/yadflow/commit/7b4c9c6cdc2e5734a5f670b805003782d877674f))
* **cli:** the project chooses which skill runs a step (E6) ([a07746e](https://github.com/abdelrahmannasr/yadflow/commit/a07746e327056448f1c3566490cf7d17aa13122d))
* **cli:** warn before any command reads a project on a newer file shape ([f5695da](https://github.com/abdelrahmannasr/yadflow/commit/f5695da00299169f3bdb34913aa7c90448501510))
* **cli:** yad epic new — the engine writes an epic's lifecycle (E17) ([92e67d6](https://github.com/abdelrahmannasr/yadflow/commit/92e67d635efddcadbd8f4399dac27b0c56402cbe))
* **codeowners:** warn when CODEOWNERS is stale (E69) ([6c35d6a](https://github.com/abdelrahmannasr/yadflow/commit/6c35d6a2d854e089561b708c6441616117816cf6))
* **defer:** yad defer --debt marks a deferral owed back, reminded until paid (E41) ([b20d57d](https://github.com/abdelrahmannasr/yadflow/commit/b20d57dc85abbb8509a6298bb5c98bff66cd827c))
* **defer:** yad defer and yad undefer set an optional step aside (E37) ([b6f2391](https://github.com/abdelrahmannasr/yadflow/commit/b6f2391df9feb0f9a0b9cf5af74eb928de138767))
* **dial:** yad dial, yad kill and yad unkill — the advance dial set freely (E34) ([56e8300](https://github.com/abdelrahmannasr/yadflow/commit/56e8300c37839f6a688d821f52ceee9ea682f219))
* **doctor:** keep the access cause open when GitLab names no default branch (E110) ([ddb8159](https://github.com/abdelrahmannasr/yadflow/commit/ddb8159c792e5bddb42fa135b68e25ab5774a073))
* **doctor:** name a leftover _bmad/sdlc/ folder (E3) ([5d7b1ab](https://github.com/abdelrahmannasr/yadflow/commit/5d7b1ab4632b5712226057a7d41a796070512bae))
* **doctor:** name the cause behind a GitLab branch 404 from its body (E109) ([64865d7](https://github.com/abdelrahmannasr/yadflow/commit/64865d71a8449453e05942f0dac69ec413b5e4c0))
* **doctor:** people:roster-unused says when the roster can go ([eb0c012](https://github.com/abdelrahmannasr/yadflow/commit/eb0c012963af43a15b62dc3c229cd32f7c791a3a))
* **doctor:** say whether each repo's branch requires an approval (E70) ([e93dd3b](https://github.com/abdelrahmannasr/yadflow/commit/e93dd3b7cbe4ed52fc1d9a9a7b91613c2bfe0cf8))
* **engine:** lifecycle profiles, with today's chains written down (E5) ([44564d4](https://github.com/abdelrahmannasr/yadflow/commit/44564d44d826265138d6fdc1f5feee5ab5760988))
* **engine:** the step catalogue, validated in code (E4) ([c3823bf](https://github.com/abdelrahmannasr/yadflow/commit/c3823bf4bed067a91496fe79c8cd490088c9e71c))
* **epic:** `yad foundation new` — the engine seeds the Product level (E75) ([2cf2241](https://github.com/abdelrahmannasr/yadflow/commit/2cf2241556d8bfef4e6682460c51ab86319024e7))
* **epic:** the grouping theme tag (E31) ([bf8a31c](https://github.com/abdelrahmannasr/yadflow/commit/bf8a31c880c445dedd1b4abb78f6314971c1cacb))
* **epic:** yad epic new --parent seeds a threaded change-epic (E42) ([3786ae2](https://github.com/abdelrahmannasr/yadflow/commit/3786ae246ec9b5759de590c72a928e33e2ad7d96))
* **foundation:** yad foundation status reads roadmap features from the epic ledgers ([e6a4a85](https://github.com/abdelrahmannasr/yadflow/commit/e6a4a853b2f31204ed687b16f0bdba3dd68c245c))
* **gate:** approvals record the platform's evidence; GitLab's approval time is read ([0e16728](https://github.com/abdelrahmannasr/yadflow/commit/0e167282349f832128757caeda10200617b0a2d7)), closes [#156](https://github.com/abdelrahmannasr/yadflow/issues/156)
* **gate:** cap the approval count at the active people less one, and record every cap (E72) ([f99e77d](https://github.com/abdelrahmannasr/yadflow/commit/f99e77da98484623d6ed1cb270dcc1dea3a08c1f))
* **gate:** every surface that reports a gate prints the arithmetic ([0ac5617](https://github.com/abdelrahmannasr/yadflow/commit/0ac56179cd49ab3d66ee2e8642500cd3f420e27c))
* **gate:** print how many people there are to ask, on every surface a gate reports itself (E71) ([cfabed9](https://github.com/abdelrahmannasr/yadflow/commit/cfabed9521d431b043ab356b46f9f54ec306a005))
* **gate:** record how a step closed (E18) ([a1c9050](https://github.com/abdelrahmannasr/yadflow/commit/a1c905037061437ecdf6183df26f246cb8cb049b))
* **gate:** record the platform login on older records while the roster exists ([cc7b02f](https://github.com/abdelrahmannasr/yadflow/commit/cc7b02f36658c5517fcc49b3f464ca1cfeeff048))
* **gate:** rename the PR ledger too, and guard both names ([c0b8b00](https://github.com/abdelrahmannasr/yadflow/commit/c0b8b00bdf77203346127984f67cce95206ba054))
* **gate:** say on the closing record when solo mode waived the approvals (E10) ([f733e5e](https://github.com/abdelrahmannasr/yadflow/commit/f733e5e10a9b8ae3c6255e4e724122e9346ac64b))
* **gate:** say when a gate may not be met — reported, never enforced (E73) ([444b67c](https://github.com/abdelrahmannasr/yadflow/commit/444b67c0e77087d286fab60bd853e1f3272320c0))
* **gate:** the gate bot converts a verified Product's product level to foundation/ ([ad3bc94](https://github.com/abdelrahmannasr/yadflow/commit/ad3bc94b0a373bd131bb1609afd6cac610aeeef8))
* **gate:** warn when a Foundation section still holds only its template (E76) ([8a5be38](https://github.com/abdelrahmannasr/yadflow/commit/8a5be38404bcb022cf9e98b10d529815d6bc4ad4))
* **history:** yad history — list, show, search, all with --json (E20) ([c37c9fe](https://github.com/abdelrahmannasr/yadflow/commit/c37c9fe8c346855c3a04d6921438ccaade336d3f))
* **index:** `yad index` rebuilds the front door on the default branch (E19) ([5b6dfd6](https://github.com/abdelrahmannasr/yadflow/commit/5b6dfd6f3ae01a5f9409fb63e59f32dad5ab429d))
* **index:** a title for every work item, carried by the Product index (E111) ([7ab7833](https://github.com/abdelrahmannasr/yadflow/commit/7ab78334eab64153e5d5e7a31939416ff4224f19))
* **index:** build the Product index from every work item's own files (E19) ([5024d61](https://github.com/abdelrahmannasr/yadflow/commit/5024d61807a4354c6969dedf1d0d87aa01e318c2))
* **index:** the gate, CI and migrate keep the index; doctor says when it is behind (E19) ([97aba2b](https://github.com/abdelrahmannasr/yadflow/commit/97aba2be1d3c934548c195a5d8b6b1647ba8910b))
* **lifecycle:** name the six phases, derived from the step ([1b77249](https://github.com/abdelrahmannasr/yadflow/commit/1b77249c197ca70df7f95270004ca94a6b930d6a))
* **mode:** suggest team mode when the count disagrees with solo (E74) ([4756ef9](https://github.com/abdelrahmannasr/yadflow/commit/4756ef92ecedfe0dda0e5bfa3f2785a10ac6424a))
* **mode:** yad mode solo|team sets who must approve, and records the change (E10) ([ce4077c](https://github.com/abdelrahmannasr/yadflow/commit/ce4077c5055812f61736924c2f76c903acd6db66))
* **open-pr:** suggest reviewers from history and CODEOWNERS (E68) ([9214ed9](https://github.com/abdelrahmannasr/yadflow/commit/9214ed90123d55ea1fed59541df9148b0b322ed9))
* **people:** count active people live, three windows, unknown is never a small number (E71) ([1b186a0](https://github.com/abdelrahmannasr/yadflow/commit/1b186a0125f3b5a1ece5edc85521e0b58596fd59))
* **platform:** a record names the login gh/glab reports, not the roster's (E62) ([6c2ef4e](https://github.com/abdelrahmannasr/yadflow/commit/6c2ef4ee4df6da9e8f9000055e1aa32359ded0bc))
* **risk-map:** a directory to risk-level map per code repo, with yad risk-map check|draft and a doctor section ([f3d8115](https://github.com/abdelrahmannasr/yadflow/commit/f3d811547360381409560583cce2e601f1e73cc4))
* **risk-map:** a high directory asks for an approver who has worked there lately (E67) ([28f4e58](https://github.com/abdelrahmannasr/yadflow/commit/28f4e58903432d4bb1cfa7e45529ad65f840c9b6))
* **risk-map:** a high directory on the base branch's map adds the high step (E66) ([ad6fcac](https://github.com/abdelrahmannasr/yadflow/commit/ad6fcaca496c7dbc377268a9771bdf18b3737e91))
* **setup:** install the module config into .sdlc/, not _bmad/sdlc/ (E3) ([da18dac](https://github.com/abdelrahmannasr/yadflow/commit/da18dacc1b02c9dba9f1079aeb26c89286805137))
* **setup:** let a scripted setup choose its agent directories ([8c13a06](https://github.com/abdelrahmannasr/yadflow/commit/8c13a0672a231b70646501a8b780da85bf503ff6))
* **skills:** the epic and change templates carry a theme ([8b0c71d](https://github.com/abdelrahmannasr/yadflow/commit/8b0c71ddeaec9ea189e663644f7353a1a3c8246a))
* **skills:** the skills call the engine instead of writing state.json (E17b) ([f0e0d77](https://github.com/abdelrahmannasr/yadflow/commit/f0e0d77eb97ae20a929f04d5bb4d947546c3d4bc))
* **skip:** yad skip <epic> <story> --repo skips a whole Build lane (E39) ([261e73e](https://github.com/abdelrahmannasr/yadflow/commit/261e73e360bb31cc35272d7c4f6a06394b713515))
* **skip:** yad skip and yad unskip name no step (E36) ([abbb4e0](https://github.com/abdelrahmannasr/yadflow/commit/abbb4e080fc2c21c61776f555a5b1c66e2359b53))
* **state:** a chore lane and a spike lane (E40) ([f521c22](https://github.com/abdelrahmannasr/yadflow/commit/f521c22487e5ad44b029e977ae6716925f4ec731))
* **state:** a Shape author step is not a gate because it is locked (E34) ([298546e](https://github.com/abdelrahmannasr/yadflow/commit/298546ef6ef67ea1c42cf01178aecc494bd938ef))
* **state:** a step is optional because the epic's ROUTE says so (E35) ([1641b46](https://github.com/abdelrahmannasr/yadflow/commit/1641b46e6fd3b57526862ce4448c4506ccdce4ec))
* **state:** a step's gate says how many people it needs (E7) ([314e709](https://github.com/abdelrahmannasr/yadflow/commit/314e70982a0b61927c0a379516d4233c08260b99))
* **state:** every ledger walker finds the Foundation (E75) ([bf86753](https://github.com/abdelrahmannasr/yadflow/commit/bf867537d17150633faa5a9014df2c4b1e59238c))
* **state:** give the product settings their new name, keeping the old one beside it ([8d0cf1b](https://github.com/abdelrahmannasr/yadflow/commit/8d0cf1b500a6a15fcbb5e53b7806966bf1457a90))
* **state:** the Product level — Foundation in the model (E75) ([676bbd1](https://github.com/abdelrahmannasr/yadflow/commit/676bbd1ae4557e0c4eb744f62f75ada74969b36b))
* **state:** the step-state model, and shape 7 writes it (E38) ([4064067](https://github.com/abdelrahmannasr/yadflow/commit/40640673adae5f2065041d92d431fdda522b6b32))
* **unblock:** yad unblock clears a recorded blocker (E37) ([5ba73f5](https://github.com/abdelrahmannasr/yadflow/commit/5ba73f560923fcf297ab460a82cca26ee2c1feeb))
* **update:** name an edited gate-sync fragment left on another major ([b33f9e6](https://github.com/abdelrahmannasr/yadflow/commit/b33f9e61c51101f2e5ebb9756e185ece3ce7de74)), closes [#164](https://github.com/abdelrahmannasr/yadflow/issues/164)


### BREAKING CHANGES

* `yad docs build`, `yad docs deploy` and
`yad docs sync --refresh` now exit 1 when a site's npm install or build
fails, or when a site named with --epic/--overview was never generated;
`yad docs build` also exits 1 when npm is not on PATH. Under --json these
are refusals (`ok: false`) naming the site. A script that ran them and
ignored build failures will now stop.
* every `--json` answer is now the E1 envelope. `yad
history --json` carries `jsonVersion` instead of `schemaVersion`; `yad
thread --json` and the review bundles gain `ok`; `yad usage --json`
wraps the model (`--format json` still prints the bare model); a refusal
always has `error`, `code` and `hint`; `warnings` is always present. The
full list is in docs/CLI.md, "--json on every command".
* the ROUTE line of risk-route.sh and hub-route.sh
changed; anything parsing it must be updated.
* in a repo whose refreshed gate has landed, a Verified
commit from an email nobody listed now passes CI.
* `yad roster` is removed, and `yad setup` no longer
collects reviewers or repo owners.
* `yad usage --json` members carry no `role` or `rostered`,
and the `dormant` and `reviewer-not-reviewing` flags are no longer raised.
* review and task PRs no longer request reviewers
automatically.
* the owner/reviewer/domain-owner rule no longer holds a
team gate; one approver does. `defaultReviewers` and the roster shape
check are gone.
* file shape 10. An older yadflow reading a chain with a
re-opened step names that step the blocker of the work after it, and
re-opens that work when its review passes. See docs/migrations/shape-10.md.
* file shape 9. An older yadflow fingerprints the whole
file, so it reads every approval this release records on a file with a
`status:` line as stale. On a local ledger with mixed versions, that
holds an open gate for the teammate on the older release. Upgrade
everyone on the project together. A verified project runs
`yad migrate --apply` and commits the result; CI brings each state.json
to shape 9 at its next write.
* file shape 8. A migrated project keeps its product level
in `foundation/`, which a 3.x yadflow does not read. Upgrade everyone on
the project together. On a verified Product, run `yad update` so the
committed checks guard `foundation/`.
* **state:** shape 7 is the first file shape that changes a value in place
rather than adding a key beside an old one, so a 3.x CLI cannot read a migrated
project: it sees `todo` as an unknown status and reads `skipped` / `satisfied` as
"not done", which makes a UI-less epic or a change-epic look stuck. This release
reads every pre-shape-7 project correctly; run `yad migrate --preview` first and
upgrade everyone on the project. See docs/migrations/shape-7.md.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
* file shape 5. Run `yad migrate` to preview, then
`yad migrate --apply`. See docs/migrations/shape-5.md.
* project files change shape twice in this release, and both are
handled by one command. Shape 2 records who writes the ledger as
`"ledger": "verified" | "local"` in the product settings; shape 3 renames those
settings from `.sdlc/hub.json` to `.sdlc/product.json`, renames each epic's
`hub-prs.json` to `product-prs.json`, and gives every reviewer's product-level
role a second spelling. Nothing is taken away: every old name is still written
and is still the one read, so a check gate committed in your repository keeps
working whether or not you have run `yad update`. Run `npx yadflow@<version>
migrate` to preview — it writes nothing — then `yad migrate --apply`, which backs
up every file it rewrites. docs/migrations/shape-2.md and shape-3.md explain both.

Shape 2 shipped earlier as 3.19.0-next without declaring a break, which meant the
"run yad migrate first" banner never fired for it. This footer covers both.

# [3.19.0-next.2](https://github.com/abdelrahmannasr/yadflow/compare/v3.19.0-next.1...v3.19.0-next.2) (2026-09-07)


### Bug Fixes

* **release:** let a pre-release publish past its own test suite ([70286ce](https://github.com/abdelrahmannasr/yadflow/commit/70286ce833b300d02d2781ac589d727481f5e7eb))

# [3.19.0-next.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.18.1...v3.19.0-next.1) (2026-09-07)


### Bug Fixes

* **checks:** accept every integrity algorithm Corepack accepts in packageManager ([367947d](https://github.com/abdelrahmannasr/yadflow/commit/367947d8d9856138b531061e4b686057ee9f715f))
* **checks:** cache the Corepack home alongside the dependency cache ([23d92bc](https://github.com/abdelrahmannasr/yadflow/commit/23d92bc8204063bbd7754bfd038585eeb6f705bb))
* **checks:** close configurable CI review findings ([6d90018](https://github.com/abdelrahmannasr/yadflow/commit/6d900183bbee5785f4ff0d5c868a6a55ce01a9b7))
* **checks:** fail with guidance when corepack is missing for a declared packageManager ([3a9f576](https://github.com/abdelrahmannasr/yadflow/commit/3a9f5760bcca050d87008e414b856d5b307f30b8))
* **checks:** give the same guidance when Corepack is present but stale ([0cdf4d1](https://github.com/abdelrahmannasr/yadflow/commit/0cdf4d157946d9185bfcc286ebddcdfb5d65a6aa))
* **checks:** keep a yarn/bun-declared repo with an npm lockfile on the npm path ([713e707](https://github.com/abdelrahmannasr/yadflow/commit/713e7074b6813de0e0fd6e12e970e8372a1309eb))
* **checks:** keep the gate jobs' variables off the host GitLab pipeline ([7cb2c35](https://github.com/abdelrahmannasr/yadflow/commit/7cb2c35a3011dbd8bf8d048f7aa02578ac54a1db))
* **checks:** keep the npm path when a repo carries both lockfiles ([67fbdb4](https://github.com/abdelrahmannasr/yadflow/commit/67fbdb4e2c82188b37b1d175260b48da17d5e051))
* **checks:** make build-test-lint fail closed on a rejected package.json ([83241ee](https://github.com/abdelrahmannasr/yadflow/commit/83241eed61e4306853151e6105c0b7c8bdd06d55))
* **checks:** pass the worker cap to jest/vitest under pnpm without npm's `--` ([55db7ee](https://github.com/abdelrahmannasr/yadflow/commit/55db7eed85173472a17e7591636d7fc830a5a5b6))
* **checks:** read package.json the way npm does before judging it ([8021c78](https://github.com/abdelrahmannasr/yadflow/commit/8021c7850d4f7d0887923165adc585fc27da260a))
* **checks:** require lowercase Corepack digests ([4750b8b](https://github.com/abdelrahmannasr/yadflow/commit/4750b8b597bfdd4d7d2739a0525f91a2002e41a3))
* **checks:** restore dependency caching in the GitHub quality job, for pnpm too ([21c92f0](https://github.com/abdelrahmannasr/yadflow/commit/21c92f026aa590ec464eec7152af27ad2be9a49d))
* **checks:** run the gate's lint/build/test through the pinned npm too ([8404da3](https://github.com/abdelrahmannasr/yadflow/commit/8404da326f8a19ae807c58808b6203572aadb9b4))
* **checks:** support configurable CI toolchains ([30557e4](https://github.com/abdelrahmannasr/yadflow/commit/30557e419a9fec5adca06a3ecb8ca09469b2a58a))
* **checks:** validate Corepack integrity metadata ([a6c3fd3](https://github.com/abdelrahmannasr/yadflow/commit/a6c3fd3d84a370f81477ed9b551bc29f5765296f))
* **skills:** teach the skill layer that `ledger` is the switch ([d4622ab](https://github.com/abdelrahmannasr/yadflow/commit/d4622ab2293cfe49a36791f6cf51472b4d5701ad)), closes [#186](https://github.com/abdelrahmannasr/yadflow/issues/186)
* **state:** read an unstamped file as shape 1, not as the engine's shape ([6d8c608](https://github.com/abdelrahmannasr/yadflow/commit/6d8c608215175fac98933ffee6f714471454a8d9))
* **update:** install templates newly added to a wired repo on `yad update` ([8e8d92f](https://github.com/abdelrahmannasr/yadflow/commit/8e8d92f1265e2ed375bf0a53307270a25d8c33f3))
* **update:** take only yad's own wiring as proof a repo is wired ([3c90134](https://github.com/abdelrahmannasr/yadflow/commit/3c90134985eebb3b7faa91be2c45387d54851324))


### Features

* **state:** record who writes the ledger as `ledger: verified | local` ([6623199](https://github.com/abdelrahmannasr/yadflow/commit/66231997156bb1ffa446ebb5edd28d8ebf8def91)), closes [#186](https://github.com/abdelrahmannasr/yadflow/issues/186)

## [3.18.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.18.0...v3.18.1) (2026-09-05)


### Bug Fixes

* **docs:** raise the template's react-router-dom floor to the patched version ([ca510d4](https://github.com/abdelrahmannasr/yadflow/commit/ca510d40d42600254aa39821de99ae5990698605))
* **docs:** ship the docs template with a patched react-router-dom ([28b6ff7](https://github.com/abdelrahmannasr/yadflow/commit/28b6ff768fb6b11799ab28e4e4d780aa6bfca5bc)), closes [hi#severity](https://github.com/hi/issues/severity)

# [3.18.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.17.3...v3.18.0) (2026-09-05)


### Features

* **cli:** add yad migrate with preview, backup and report ([39dde87](https://github.com/abdelrahmannasr/yadflow/commit/39dde87b9f38936b05b6cd6243a67b9a2aea7fb9))
* **doctor:** report shape drift against the engine ([f2dc377](https://github.com/abdelrahmannasr/yadflow/commit/f2dc377815a1135b4015cff9f46f3384dc08ee56))
* **release:** publish majors to a next channel and warn before upgrading ([70d2334](https://github.com/abdelrahmannasr/yadflow/commit/70d23347021a3635e8d71f6465d516bd6e72322d))
* **state:** stamp schemaVersion 1 on every engine-written file ([872dde6](https://github.com/abdelrahmannasr/yadflow/commit/872dde61975b942e95670c60f329621802256ab8)), closes [#163](https://github.com/abdelrahmannasr/yadflow/issues/163)

## [3.17.3](https://github.com/abdelrahmannasr/yadflow/compare/v3.17.2...v3.17.3) (2026-09-03)

## [3.17.2](https://github.com/abdelrahmannasr/yadflow/compare/v3.17.1...v3.17.2) (2026-09-03)

## [3.17.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.17.0...v3.17.1) (2026-09-02)

# [3.17.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.16.3...v3.17.0) (2026-08-12)


### Bug Fixes

* **check:** leave an already-wired settings.json byte-identical ([1d50ed4](https://github.com/abdelrahmannasr/yadflow/commit/1d50ed4b173f7de2350344fc5facb1de19bd9c61))
* **check:** stop the hook wiring from damaging a file the team owns ([a348c99](https://github.com/abdelrahmannasr/yadflow/commit/a348c997ba3b87406addef4e5868bdd14406fa49))
* **doctor:** give an unparseable settings file its own advice ([0862875](https://github.com/abdelrahmannasr/yadflow/commit/08628750a3c8e8642075db0fc0712d217dacdeb4))
* **doctor:** report the ledger guard against what actually arms it ([a1ec4ba](https://github.com/abdelrahmannasr/yadflow/commit/a1ec4bafec8441b6bf8c0515bf4f1bd68cb00ef7))
* **hook:** read the seeded set the way the CI gate reads it ([38cd206](https://github.com/abdelrahmannasr/yadflow/commit/38cd206fc94256782a074a309fe6dbc2ae3ce135)), closes [#171](https://github.com/abdelrahmannasr/yadflow/issues/171)
* **hook:** resolve the command before suppressing the update notice ([44d8768](https://github.com/abdelrahmannasr/yadflow/commit/44d87683abbc8acff02b011b6ce47d140e8075d3))
* **hook:** survive an empty command array on bash 3.2 ([7fd6984](https://github.com/abdelrahmannasr/yadflow/commit/7fd698412d8229f312f62c2a21f299dad445700b))


### Features

* **check:** install and report the agent ledger guardrail ([8251d9f](https://github.com/abdelrahmannasr/yadflow/commit/8251d9f92740690ca7b3e27a0280f999593793f3))
* **hook:** refuse an agent the CI-owned ledger write, at the edit ([15291ce](https://github.com/abdelrahmannasr/yadflow/commit/15291ce2d73167cebeb5aba52920bdb078d6d0aa))

## [3.16.3](https://github.com/abdelrahmannasr/yadflow/compare/v3.16.2...v3.16.3) (2026-08-12)


### Bug Fixes

* **open-pr:** base the task PR on the repo default branch, not main ([63da011](https://github.com/abdelrahmannasr/yadflow/commit/63da011fd2c4b6e81940c646879cc692b634a877)), closes [#168](https://github.com/abdelrahmannasr/yadflow/issues/168)


### Performance Improvements

* **review:** stop probing the platform for an already-configured base ([0fc3de3](https://github.com/abdelrahmannasr/yadflow/commit/0fc3de34c7a522ec3463953778787f247ab28071)), closes [#191](https://github.com/abdelrahmannasr/yadflow/issues/191)

## [3.16.2](https://github.com/abdelrahmannasr/yadflow/compare/v3.16.1...v3.16.2) (2026-08-12)


### Bug Fixes

* **checkpoint:** make a --retro-ship dry run honest and side-effect free ([b03704f](https://github.com/abdelrahmannasr/yadflow/commit/b03704fb0564b1510dca121a24853758431f9374)), closes [112/#142](https://github.com/abdelrahmannasr/yadflow/issues/142) [#167](https://github.com/abdelrahmannasr/yadflow/issues/167)
* **checkpoint:** name the shard path and the fold step after --retro-ship ([64c33b3](https://github.com/abdelrahmannasr/yadflow/commit/64c33b37171ee1cebf540b7a66c35ee56cdc61a7)), closes [#167](https://github.com/abdelrahmannasr/yadflow/issues/167) [#167](https://github.com/abdelrahmannasr/yadflow/issues/167)
* **skills:** read build-log as the folded + shard union ([4302de2](https://github.com/abdelrahmannasr/yadflow/commit/4302de2e5f569989e8fc51c0a165aaae5abe1625)), closes [#167](https://github.com/abdelrahmannasr/yadflow/issues/167)

## [3.16.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.16.0...v3.16.1) (2026-08-12)


### Bug Fixes

* **checkpoint:** guard --retro-ship per repo so a multi-repo story can be fully recorded ([d6d2fae](https://github.com/abdelrahmannasr/yadflow/commit/d6d2faeea91c0d59a00a532c0605f76c5b77eace)), closes [#166](https://github.com/abdelrahmannasr/yadflow/issues/166)
* **checkpoint:** validate the retro-ship repo instead of relying on the duplicate guard ([f1e085e](https://github.com/abdelrahmannasr/yadflow/commit/f1e085e89e4eb10fbf853647ab10c1912237daf8)), closes [#166](https://github.com/abdelrahmannasr/yadflow/issues/166) [#166](https://github.com/abdelrahmannasr/yadflow/issues/166) [#166](https://github.com/abdelrahmannasr/yadflow/issues/166)
* **ledger:** hold an exclusive lock across a ledger read-modify-write ([45b849a](https://github.com/abdelrahmannasr/yadflow/commit/45b849a7755a5bc58bc646e627218170a54b31bc)), closes [#166](https://github.com/abdelrahmannasr/yadflow/issues/166)

# [3.16.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.15.5...v3.16.0) (2026-08-12)


### Bug Fixes

* **pr-template:** name GitLab's 2700-character description truncation ([475e2b7](https://github.com/abdelrahmannasr/yadflow/commit/475e2b7db8f0d24909ce5c874122f18dc6508985)), closes [#164](https://github.com/abdelrahmannasr/yadflow/issues/164)
* **update:** reject an unusable provenance record instead of ignoring it ([5107381](https://github.com/abdelrahmannasr/yadflow/commit/5107381ae2c08b261fddda76433cfc2a3fe3ea46)), closes [#188](https://github.com/abdelrahmannasr/yadflow/issues/188) [#164](https://github.com/abdelrahmannasr/yadflow/issues/164)


### Features

* **update:** never silently overwrite a locally modified managed file ([28d6ee4](https://github.com/abdelrahmannasr/yadflow/commit/28d6ee4c1af250415c3ad50d999a263ebe91cd83)), closes [#164](https://github.com/abdelrahmannasr/yadflow/issues/164)

## [3.15.5](https://github.com/abdelrahmannasr/yadflow/compare/v3.15.4...v3.15.5) (2026-08-12)


### Bug Fixes

* **bridge:** resolve the wired gate-sync pin from the repo, not a floating major ([8489bf5](https://github.com/abdelrahmannasr/yadflow/commit/8489bf5298f529868dc65085068882b59e89bbb5)), closes [#163](https://github.com/abdelrahmannasr/yadflow/issues/163) [#163](https://github.com/abdelrahmannasr/yadflow/issues/163)
* **checks:** require a platform for the ledger-guard bridge gate ([297d13a](https://github.com/abdelrahmannasr/yadflow/commit/297d13a0ebf26bec995ce64e0aacfa022b228e18)), closes [#185](https://github.com/abdelrahmannasr/yadflow/issues/185) [#186](https://github.com/abdelrahmannasr/yadflow/issues/186)
* **checks:** scope the ledger-guard bridge read to root-level keys ([4fb83a9](https://github.com/abdelrahmannasr/yadflow/commit/4fb83a968d4537e89a9367d72418aede9cf305f0)), closes [#186](https://github.com/abdelrahmannasr/yadflow/issues/186) [#186](https://github.com/abdelrahmannasr/yadflow/issues/186)

## [3.15.4](https://github.com/abdelrahmannasr/yadflow/compare/v3.15.3...v3.15.4) (2026-08-12)

## [3.15.3](https://github.com/abdelrahmannasr/yadflow/compare/v3.15.2...v3.15.3) (2026-08-11)


### Bug Fixes

* **bridge:** pass the PR head ref through env, not into the run script ([306f49f](https://github.com/abdelrahmannasr/yadflow/commit/306f49f569c5398bbfb36ce9aa3fb38d8341336c))
* **gate:** make the reconcile sweep converge instead of committing forever ([6bcb8fd](https://github.com/abdelrahmannasr/yadflow/commit/6bcb8fd8cd296b669bcf11226013fcd2e107f650)), closes [#163](https://github.com/abdelrahmannasr/yadflow/issues/163)
* **gate:** stage the merge commit from an allowlist, not the whole epic dir ([8142ddc](https://github.com/abdelrahmannasr/yadflow/commit/8142ddcce0f889505a29558c6664e42548d9d671))

## [3.15.2](https://github.com/abdelrahmannasr/yadflow/compare/v3.15.1...v3.15.2) (2026-08-11)


### Bug Fixes

* **checks:** exempt a new epic's ledger seed from ledger-guard ([ba923c2](https://github.com/abdelrahmannasr/yadflow/commit/ba923c2a3823e8bf17b2fc59b41f0160a3a11a19)), closes [#162](https://github.com/abdelrahmannasr/yadflow/issues/162)

## [3.15.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.15.0...v3.15.1) (2026-08-11)


### Bug Fixes

* **checks:** close the silent-PASS holes the [#161](https://github.com/abdelrahmannasr/yadflow/issues/161) fix left open ([0f180ab](https://github.com/abdelrahmannasr/yadflow/commit/0f180abc72618fcd793ef6717fe1e128aa5ccfa5))
* **checks:** pin every changed contract slice, not just the first ([a79a946](https://github.com/abdelrahmannasr/yadflow/commit/a79a946aa37c08615741082bc638d006f7e80b76)), closes [#161](https://github.com/abdelrahmannasr/yadflow/issues/161)
* **checks:** read hub.json and the contract lock across line breaks ([43a618d](https://github.com/abdelrahmannasr/yadflow/commit/43a618d0822ed8576b9a164889bc53a52bbdf713)), closes [#161](https://github.com/abdelrahmannasr/yadflow/issues/161)

# [3.15.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.14.0...v3.15.0) (2026-08-10)


### Features

* **testing:** add maestro as a testing-tool adapter ([7718b50](https://github.com/abdelrahmannasr/yadflow/commit/7718b502814ee8e0eb46f5e6f20342fc2471dbd7))

# [3.14.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.13.2...v3.14.0) (2026-08-10)


### Features

* **next:** emit the action object with --json ([40d34dd](https://github.com/abdelrahmannasr/yadflow/commit/40d34ddba2492821700c7a877de28938faa74f3e))

## [3.13.2](https://github.com/abdelrahmannasr/yadflow/compare/v3.13.1...v3.13.2) (2026-08-10)


### Bug Fixes

* **doctor:** fail a done review gate that holds no approval ([b1b23df](https://github.com/abdelrahmannasr/yadflow/commit/b1b23df5426e8523cdb1d95221cb2291200c6249))

## [3.13.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.13.0...v3.13.1) (2026-07-29)


### Bug Fixes

* **checks:** apply the Task-trailer rule to the thread gates too ([18aed8d](https://github.com/abdelrahmannasr/yadflow/commit/18aed8df958718483fe929cea84275ca86ae67be)), closes [#157](https://github.com/abdelrahmannasr/yadflow/issues/157)
* **checks:** do not build a /-rooted lock path when product-repo is absent ([0d2a214](https://github.com/abdelrahmannasr/yadflow/commit/0d2a214a30c7fc31ad087fa127277b50637a00de))
* **checks:** keep product-repo resolution backward-compatible and loud ([4c00c92](https://github.com/abdelrahmannasr/yadflow/commit/4c00c928642fbab4517805be14a1c6926f41b84c)), closes [#149](https://github.com/abdelrahmannasr/yadflow/issues/149) [#149](https://github.com/abdelrahmannasr/yadflow/issues/149)
* **checks:** resolve link.md product-repo the same way in every gate ([47c9b30](https://github.com/abdelrahmannasr/yadflow/commit/47c9b30548153ef5be607cf760c3e9ec9e73699f)), closes [#149](https://github.com/abdelrahmannasr/yadflow/issues/149)
* **checks:** spec-link resolves a Task trailer even on a maintenance commit ([d24dd83](https://github.com/abdelrahmannasr/yadflow/commit/d24dd83abadc63bb00e8c8d6d7c6008e32344db8)), closes [#157](https://github.com/abdelrahmannasr/yadflow/issues/157)
* **doctor:** refuse a decorative contract lock, and report a gate that went stale ([1ee3296](https://github.com/abdelrahmannasr/yadflow/commit/1ee3296dbddfdd308949b8013b3bf678f638fc80)), closes [#156](https://github.com/abdelrahmannasr/yadflow/issues/156)
* **gate:** bound the review-branch probe so it can never hang gate open ([afa5416](https://github.com/abdelrahmannasr/yadflow/commit/afa54167efd5879537c4bc19ab29531fe08ed31b))
* **gate:** hash the contract surface exactly as the documented recipe does ([f29e781](https://github.com/abdelrahmannasr/yadflow/commit/f29e78183b92c7baf33b46dbdfa7a4776aa06e4e)), closes [#156](https://github.com/abdelrahmannasr/yadflow/issues/156)
* **gate:** keep the recorded PR entry when --pr names that same PR ([b1febe1](https://github.com/abdelrahmannasr/yadflow/commit/b1febe184278109f0bafc2968648da362d68483a))
* **gate:** make a merged review PR reachable by hand ([4ccbd17](https://github.com/abdelrahmannasr/yadflow/commit/4ccbd1736640935175d63bac15a01a94e381b44e)), closes [#158](https://github.com/abdelrahmannasr/yadflow/issues/158)
* **gate:** never drop a done step's approval record on re-sync ([1a5e434](https://github.com/abdelrahmannasr/yadflow/commit/1a5e4348d00edd4e775a735a49fc0a86a3f0e391)), closes [#156](https://github.com/abdelrahmannasr/yadflow/issues/156)
* **gate:** re-bind approvals recorded before PR provenance existed ([6b7e816](https://github.com/abdelrahmannasr/yadflow/commit/6b7e816638a329d9365c6e727b2c12debdbd24aa)), closes [#156](https://github.com/abdelrahmannasr/yadflow/issues/156) [#156](https://github.com/abdelrahmannasr/yadflow/issues/156)
* **gate:** re-sync a re-opened review so its approvals re-bind ([28eabd2](https://github.com/abdelrahmannasr/yadflow/commit/28eabd222214ad2af7d18ef20c56795c9eb171d1)), closes [#156](https://github.com/abdelrahmannasr/yadflow/issues/156)
* **gate:** require the review branch on origin, and check before writing state ([27f0d92](https://github.com/abdelrahmannasr/yadflow/commit/27f0d92ce680c26df6ea7ff6510879a11f05d00f)), closes [#158](https://github.com/abdelrahmannasr/yadflow/issues/158)
* **gate:** stop a done-step re-sync from churning the ledger ([68462a6](https://github.com/abdelrahmannasr/yadflow/commit/68462a622753c0d30b458d22d9e1ad890ad8e61f)), closes [#156](https://github.com/abdelrahmannasr/yadflow/issues/156)
* **gate:** validate --pr and confirm it names this artifact's review ([f5d7773](https://github.com/abdelrahmannasr/yadflow/commit/f5d7773da474784a43cc3e24298da94c8f38bbdb)), closes [#7](https://github.com/abdelrahmannasr/yadflow/issues/7) [#158](https://github.com/abdelrahmannasr/yadflow/issues/158)
* **hub-bridge:** serialize the GitLab gate-sync job ([4294979](https://github.com/abdelrahmannasr/yadflow/commit/4294979f80cb4491d074fe27e74f9af454a2f62a)), closes [#156](https://github.com/abdelrahmannasr/yadflow/issues/156)

# [3.13.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.12.2...v3.13.0) (2026-07-14)


### Features

* **checkpoint:** add --retro-ship to reconcile pre-tracking shipped stories ([#142](https://github.com/abdelrahmannasr/yadflow/issues/142)) ([d7988a3](https://github.com/abdelrahmannasr/yadflow/commit/d7988a335da7d675dd7b53456c12610c3f442d97)), closes [#112](https://github.com/abdelrahmannasr/yadflow/issues/112) [#112](https://github.com/abdelrahmannasr/yadflow/issues/112)

## [3.12.2](https://github.com/abdelrahmannasr/yadflow/compare/v3.12.1...v3.12.2) (2026-07-14)


### Bug Fixes

* **checks:** waive verified-commits signature for content-free merge commits ([1e73837](https://github.com/abdelrahmannasr/yadflow/commit/1e738372f821e93020069b565d40315cd7be2591)), closes [#138](https://github.com/abdelrahmannasr/yadflow/issues/138)

## [3.12.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.12.0...v3.12.1) (2026-07-14)


### Bug Fixes

* **cli:** reject unsafe detected IDE targets and opencode write destinations ([792a40b](https://github.com/abdelrahmannasr/yadflow/commit/792a40b399b92f8db9d560e314110c432b98d93e)), closes [#134](https://github.com/abdelrahmannasr/yadflow/issues/134)
* **cli:** repair and validate persisted IDE targets ([81242ed](https://github.com/abdelrahmannasr/yadflow/commit/81242ed9a075ea067acb2f4497a745ee40e540a6))

# [3.12.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.11.1...v3.12.0) (2026-07-11)


### Features

* render an epic's kind as its noun in next/thread/status ([42e80e1](https://github.com/abdelrahmannasr/yadflow/commit/42e80e19e20e129a2a3941c85db6777a66ab00cc))

## [3.11.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.11.0...v3.11.1) (2026-07-11)


### Bug Fixes

* **gate:** close the authoring step when its review gate advances ([8baaed9](https://github.com/abdelrahmannasr/yadflow/commit/8baaed9416a063013b5e6acf1ae36c5a1b3c920b))
* **setup:** contain repo paths to the workspace so sibling repos connect ([265a7ae](https://github.com/abdelrahmannasr/yadflow/commit/265a7ae543fccf8697ff89726ecb1a6aadde62ce))

# [3.11.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.10.1...v3.11.0) (2026-07-09)


### Features

* notify when a newer yadflow is published ([9b7a5bf](https://github.com/abdelrahmannasr/yadflow/commit/9b7a5bfca4f27ab08ce4e3e48f2ba331c3e8bfd5))

## [3.10.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.10.0...v3.10.1) (2026-07-08)


### Bug Fixes

* re-run pr-template gate on an edited PR body ([17ad94a](https://github.com/abdelrahmannasr/yadflow/commit/17ad94a4881610b4b653700be50a4eddd7036c5d))
* stop yad repo refresh --push stranding the regenerated pack.md ([f0b5f4c](https://github.com/abdelrahmannasr/yadflow/commit/f0b5f4ce9f22afcd6078aae3ea1dd5a64885be35))

# [3.10.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.9.4...v3.10.0) (2026-07-08)


### Bug Fixes

* **sdlc:** satisfy lint gate and cover the yad skip CLI ([838eabc](https://github.com/abdelrahmannasr/yadflow/commit/838eabc0ba597eaeac3e9249c514e3d479de4830))


### Features

* **sdlc:** make the ui-design step optional (skippable N/A) ([2bc5583](https://github.com/abdelrahmannasr/yadflow/commit/2bc5583b58626ee0cf8f8cc993a8566e4b206221))

## [3.9.4](https://github.com/abdelrahmannasr/yadflow/compare/v3.9.3...v3.9.4) (2026-07-07)

## [3.9.3](https://github.com/abdelrahmannasr/yadflow/compare/v3.9.2...v3.9.3) (2026-07-07)


_Maintenance release — CHANGELOG backfill and dependency-audit fixes (`chore`/`docs` commits carry no user-facing changes)._



## [3.9.2](https://github.com/abdelrahmannasr/yadflow/compare/v3.9.1...v3.9.2) (2026-07-06)


### Bug Fixes

* validate explicit `--task` id format in `yad commit` ([#116](https://github.com/abdelrahmannasr/yadflow/issues/116)) ([e3b0527](https://github.com/abdelrahmannasr/yadflow/commit/e3b05276b951dbeab6ce6bcb135e8228f73ede9d))



## [3.9.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.9.0...v3.9.1) (2026-07-06)


### Bug Fixes

* carry ship-backed story status flip in `yad checkpoint` ([#114](https://github.com/abdelrahmannasr/yadflow/issues/114)) ([478230c](https://github.com/abdelrahmannasr/yadflow/commit/478230cdfccafbcc80913dd3b0a69262a45cbea6))


### Continuous Integration

* bump `github/codeql-action/upload-sarif` from 4.36.2 to 4.36.3 ([#111](https://github.com/abdelrahmannasr/yadflow/issues/111)) ([f384d67](https://github.com/abdelrahmannasr/yadflow/commit/f384d6715da3dbe2d5f9f785920df4fe06c666b8))



# [3.9.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.8.1...v3.9.0) (2026-07-05)


### Features

* **cli:** add `yad repo refresh --push` to publish code-map refresh to the hub ([#110](https://github.com/abdelrahmannasr/yadflow/issues/110)) ([0e3697d](https://github.com/abdelrahmannasr/yadflow/commit/0e3697d0be4ec5d11c300be9b02e04468f07ba8c))


### Bug Fixes

* **cli:** retry the publish push when the index is unchanged; note the registry in docs ([55209c0](https://github.com/abdelrahmannasr/yadflow/commit/55209c01e50e3a635e7311acd1ad10e8c61c5534))



## [3.8.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.8.0...v3.8.1) (2026-07-05)


### Bug Fixes

* **hub-bridge:** filter `glab api` output with jq in gate-sync ([#109](https://github.com/abdelrahmannasr/yadflow/issues/109)) ([352c681](https://github.com/abdelrahmannasr/yadflow/commit/352c681f9e5c6d43688410cfc5092c2382ec881e))


### Tests

* **hub-bridge:** discover gitlab templates dynamically in `--jq` guard ([78d526a](https://github.com/abdelrahmannasr/yadflow/commit/78d526adf2133cd94e6a6396ac7ec5ef3ce2551e))



# [3.8.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.7.1...v3.8.0) (2026-07-05)


### Features

* **cli:** commit + push applied updates to the default branch (`yad update --push`) ([#107](https://github.com/abdelrahmannasr/yadflow/issues/107)) ([fa851c8](https://github.com/abdelrahmannasr/yadflow/commit/fa851c8784765d78df2fef153424ff9d46363731))


### Bug Fixes

* **cli:** address CodeRabbit review on `yad update --push` ([1b1b2f5](https://github.com/abdelrahmannasr/yadflow/commit/1b1b2f59ebda541acd8775a5af3f1c8044efcb57))


### Documentation

* document `yad update --push` and the `yad-update-guard` gate ([35df498](https://github.com/abdelrahmannasr/yadflow/commit/35df498f4a4d7da4d58e81052b6fce73ab438846))



## [3.7.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.7.0...v3.7.1) (2026-07-04)


### Bug Fixes

* **ledger:** sanitize shard-name components against path traversal ([#106](https://github.com/abdelrahmannasr/yadflow/issues/106)) ([5d85286](https://github.com/abdelrahmannasr/yadflow/commit/5d85286591cc9e6c78e449551c82d87683accba5))


### Documentation

* name the trust-log shard and the half-applied-tidy skip rule ([2f594e0](https://github.com/abdelrahmannasr/yadflow/commit/2f594e030c35fe1025d0521de7b022e8f93b958a))



# [3.7.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.6.1...v3.7.0) (2026-07-04)


### Features

* **cli:** wire `yad checkpoint` and `yad tidy up` into the CLI ([#105](https://github.com/abdelrahmannasr/yadflow/issues/105)) ([fe4770d](https://github.com/abdelrahmannasr/yadflow/commit/fe4770de87ebec394c3a29c78077a0baf7a924cc))
* **cli:** add `yad tidy up` to fold finished ledger shards ([59727f3](https://github.com/abdelrahmannasr/yadflow/commit/59727f32a7b5e3274c8fd96b8b39134b3acf6705))
* **cli:** add `yad checkpoint` to commit machine-written back-half state ([c09089c](https://github.com/abdelrahmannasr/yadflow/commit/c09089c698884ad39fc8cf66a7e28d8d44321668))
* **cli:** shard-then-fold storage for the back-half ledgers ([6182598](https://github.com/abdelrahmannasr/yadflow/commit/618259847e3dbdee5f00bce4fa2a5d64df0364a3))
* **cli:** add shared hub-commit default-branch guard helpers ([44290f6](https://github.com/abdelrahmannasr/yadflow/commit/44290f6109c806f077609fec352904efe801f830))


### Bug Fixes

* **cli:** read build-log through the shard union reader ([e7adbc3](https://github.com/abdelrahmannasr/yadflow/commit/e7adbc3a7dd942f2ba6dcc53f868a8f4c6f6969d))


### Refactors

* **cli:** extract `pushWithRebase` helper into lib, reuse in gate ([0cb4e26](https://github.com/abdelrahmannasr/yadflow/commit/0cb4e26c96b125accb67783a37c12a24e2b71ba2))


### Tests

* **cli:** cover checkpoint, sharded ledgers, tidy up, and concurrency ([131d46d](https://github.com/abdelrahmannasr/yadflow/commit/131d46d827ce8b61f5af584098b1dfeee0919d15))
* **cli:** point the concurrency test's bare remote HEAD at main for CI ([663ebac](https://github.com/abdelrahmannasr/yadflow/commit/663ebac306cd03f31f5bee01c38a7487171dcabe))


### Documentation

* document `yad checkpoint`, `yad tidy up`, and sharded ledgers ([322f90a](https://github.com/abdelrahmannasr/yadflow/commit/322f90af6dcf55b475bca80a31219f5a1cdade7b))
* **skills:** shard-then-fold writers/readers and checkpoint/tidy wiring ([b99c359](https://github.com/abdelrahmannasr/yadflow/commit/b99c3595013df8c90a8235d565fb693f2ca95fec))



## [3.6.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.6.0...v3.6.1) (2026-07-04)


### Bug Fixes

* **gate:** include the Checklist section in the hub review-PR body ([#104](https://github.com/abdelrahmannasr/yadflow/issues/104)) ([3134f89](https://github.com/abdelrahmannasr/yadflow/commit/3134f89658a172a3a346cf0945f62e6fa63bac74))



# [3.6.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.5.3...v3.6.0) (2026-07-03)


### Features

* **yad-stub:** mint stub genesis epics for brownfield defect intake ([#102](https://github.com/abdelrahmannasr/yadflow/issues/102)) ([7e6c4cd](https://github.com/abdelrahmannasr/yadflow/commit/7e6c4cd74f5a6e7f886115f7b9e5c0a571c2e408))
* wire stub anchors into change/backfill/reconcile flows ([54d20f1](https://github.com/abdelrahmannasr/yadflow/commit/54d20f10340831bca503f4246606b0181c74a2b0))


### Refactors

* **yad-stub:** centralize stub/anchor detection in one classifier ([5cc76b0](https://github.com/abdelrahmannasr/yadflow/commit/5cc76b08650e3d7fa03d2626ac0c36bdf9de730e))


### Chores

* **yad-stub:** register the skill (manifest, installer, config, count) ([1b63523](https://github.com/abdelrahmannasr/yadflow/commit/1b63523996bba43eb44c72d1b8a0cf5953e4e2d8))


### Documentation

* **yad-stub:** correct promote edge in the overview diagram ([fb3552e](https://github.com/abdelrahmannasr/yadflow/commit/fb3552e1f6ade7e3ec721932e6b69d8287517281))
* **yad-stub:** document the brownfield stub-epic flow ([f5b0730](https://github.com/abdelrahmannasr/yadflow/commit/f5b073029330e69b99a2e15fee6f53c1d94726f5))



## [3.5.3](https://github.com/abdelrahmannasr/yadflow/compare/v3.5.2...v3.5.3) (2026-07-03)


### Bug Fixes

* fill the PR spec dir and summary from the task and commit ([#101](https://github.com/abdelrahmannasr/yadflow/issues/101)) ([a402a54](https://github.com/abdelrahmannasr/yadflow/commit/a402a545715eeea8aef2dde5426eb7f2538687a0))



## [3.5.2](https://github.com/abdelrahmannasr/yadflow/compare/v3.5.1...v3.5.2) (2026-07-02)


### Documentation

* **readme:** sharpen positioning, compatibility, and onboarding ([#100](https://github.com/abdelrahmannasr/yadflow/issues/100)) ([62267ec](https://github.com/abdelrahmannasr/yadflow/commit/62267ec9b87389574acce9f18198c98db88fcfce))
* **readme:** add real setup-wizard GIF and wire it in ([488a2e4](https://github.com/abdelrahmannasr/yadflow/commit/488a2e48845a99a0890542919624d06198aeef15))
* **readme:** soften absolute approval claim, note solo exception ([eb8cab5](https://github.com/abdelrahmannasr/yadflow/commit/eb8cab58625185e079e761378ee5af1debd5f710))



## [3.5.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.5.0...v3.5.1) (2026-07-02)


### Bug Fixes

* preserve roster and verified_authors on hub reconfigure ([#99](https://github.com/abdelrahmannasr/yadflow/issues/99)) ([84bd0af](https://github.com/abdelrahmannasr/yadflow/commit/84bd0affed378e9b6ed60fa2471816f7a585c9c7))



# [3.5.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.4.2...v3.5.0) (2026-07-02)


### Features

* **usage:** add derived team-member usage & behavior report ([#98](https://github.com/abdelrahmannasr/yadflow/issues/98)) ([1813026](https://github.com/abdelrahmannasr/yadflow/commit/181302613b6585b696fbf3ee132a236543c7fd63))


### Bug Fixes

* **usage:** address CodeRabbit review on PR #98 ([e5e64fa](https://github.com/abdelrahmannasr/yadflow/commit/e5e64fa1c19de53b553a8679e76e8304c2001073))


### Documentation

* **usage:** document yad usage across CLI, team guide, README, phase-5 ([2fd262c](https://github.com/abdelrahmannasr/yadflow/commit/2fd262cc1f21a1e97549b41f0179af043272f21f))
* **usage:** document yad usage in the reference site and walkthrough ([dd58f89](https://github.com/abdelrahmannasr/yadflow/commit/dd58f89efb7cd73e5eb133af1ec67d92a1d12214))



## [3.4.2](https://github.com/abdelrahmannasr/yadflow/compare/v3.4.1...v3.4.2) (2026-07-02)


### Bug Fixes

* **doctor:** warn YAD-CFG-005 on hub.json missing git_url; stop misleading YAD-ENV-002 ([#96](https://github.com/abdelrahmannasr/yadflow/issues/96)) ([3f588af](https://github.com/abdelrahmannasr/yadflow/commit/3f588af2e01e117e661b08b5f5b8e069e41e887f))
* **setup:** write and backfill hub.json git_url from the origin remote ([c809358](https://github.com/abdelrahmannasr/yadflow/commit/c8093581319dcb9700b3dd0ebe930dbf784348ff))


### Documentation

* add YAD-CFG-005 to the CLI troubleshooting table + reference site ([4bb1bef](https://github.com/abdelrahmannasr/yadflow/commit/4bb1bef2fa27d6212d9ebc5aa7c11016ad8f38c2))



## [3.4.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.4.0...v3.4.1) (2026-07-01)


### Documentation

* document the self issue reporter + correct skill count to 37 ([#95](https://github.com/abdelrahmannasr/yadflow/issues/95)) ([cc60190](https://github.com/abdelrahmannasr/yadflow/commit/cc60190b0e8b8ecc786203cd20caca186cc91890))



# [3.4.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.3.1...v3.4.0) (2026-07-01)


### Features

* **report:** add self issue reporter with auto-scrubbed diagnostics ([#94](https://github.com/abdelrahmannasr/yadflow/issues/94)) ([cd70965](https://github.com/abdelrahmannasr/yadflow/commit/cd7096568995d52501a2e9b57a7ac091a22620f1))



## [3.3.1](https://github.com/abdelrahmannasr/yadflow/compare/v3.3.0...v3.3.1) (2026-07-01)


### Bug Fixes

* restore npm ci in github checks template ([#93](https://github.com/abdelrahmannasr/yadflow/issues/93)) ([c3079c2](https://github.com/abdelrahmannasr/yadflow/commit/c3079c246692188b5256550a74c6fa14d214c7a7))



# [3.3.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.2.0...v3.3.0) (2026-07-01)


### Features

* **next:** surface build-half sub-steps in yad next ([#91](https://github.com/abdelrahmannasr/yadflow/issues/91)) ([603b129](https://github.com/abdelrahmannasr/yadflow/commit/603b1294194e436c35de842bc687ccb4f51c2075))


### Documentation

* **next:** include the tasks step in the build-chain blurbs ([362e6e8](https://github.com/abdelrahmannasr/yadflow/commit/362e6e8f873f33b23703ef9cca5e60723942afe3))



# [3.2.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.1.0...v3.2.0) (2026-07-01)


### Features

* **review:** add yad-pair-review — guided two-way teaching walkthrough ([#90](https://github.com/abdelrahmannasr/yadflow/issues/90)) ([337cf9a](https://github.com/abdelrahmannasr/yadflow/commit/337cf9a0814f79f411db13a59af9afbdb64cf57d))


### Bug Fixes

* **review:** keep walkthrough STDOUT pure JSON (diagnostics to stderr) ([0d46455](https://github.com/abdelrahmannasr/yadflow/commit/0d46455919997ebcaa9b1f9929f5265023d05c5a))



# [3.1.0](https://github.com/abdelrahmannasr/yadflow/compare/v3.0.0...v3.1.0) (2026-06-30)


### Features

* **review:** add the Review Companion (front half) ([#89](https://github.com/abdelrahmannasr/yadflow/issues/89)) ([d45bf23](https://github.com/abdelrahmannasr/yadflow/commit/d45bf239fa27a7b84cba409a7fdc23f64f99753d))
* **review:** extend the companion + bridge to the back half (code PRs) ([1711ca9](https://github.com/abdelrahmannasr/yadflow/commit/1711ca9753f5eb67fad3fa5c828733e45ca9686f))
* **review:** config switch, pr-template tolerance, and docs for the companion ([13aafcd](https://github.com/abdelrahmannasr/yadflow/commit/13aafcd6f359d6a0c7c39c53f01fd75357ba6aeb))
* **cli:** install newly-added skills on `yad update` ([872b92c](https://github.com/abdelrahmannasr/yadflow/commit/872b92ce1ce2ff5e8154add48b6ebdfef0d87cd4))


### Bug Fixes

* **bridge:** harden reviewer routing on GitHub + GitLab ([8d9cf24](https://github.com/abdelrahmannasr/yadflow/commit/8d9cf24c10adf1403959fa44a30fd13f7b362fb9))
* **review:** address PR #89 code review (bridge/companion robustness) ([4864fae](https://github.com/abdelrahmannasr/yadflow/commit/4864fae0cb7131948509dc6786eae9eb18c80497))


### Tests

* **review:** cover reviewNudge bare-vs-engaged approval branch ([f350f6f](https://github.com/abdelrahmannasr/yadflow/commit/f350f6f8ac27755b584d4e4271e51a724d99d795))
* **e2e:** match the reconcile summary's new `0 new` field ([ca7df77](https://github.com/abdelrahmannasr/yadflow/commit/ca7df77aac5847c9d9c9ebb941d0e6bdc4ed1a67))



# [3.0.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.18.1...v3.0.0) (2026-06-29)


### Features

* remove unused yad-review-comments skill ([#88](https://github.com/abdelrahmannasr/yadflow/issues/88)) ([da6ad60](https://github.com/abdelrahmannasr/yadflow/commit/da6ad608bedf86a58ad09c2aefbf5e6367a41ae4))
* **cli:** purge removed skills from existing installs ([8887d6d](https://github.com/abdelrahmannasr/yadflow/commit/8887d6d5598775986729c77f1500ac6773e4591e))


### Continuous Integration

* **release:** trigger a patch release on docs: commits ([#86](https://github.com/abdelrahmannasr/yadflow/issues/86)) ([df50181](https://github.com/abdelrahmannasr/yadflow/commit/df5018156f20baa6ebab5e0612e7ed86b2a5707c))


### Chores

* **deps:** Bump eslint from 10.5.0 to 10.6.0 ([#87](https://github.com/abdelrahmannasr/yadflow/issues/87)) ([204d807](https://github.com/abdelrahmannasr/yadflow/commit/204d8070a4a9327f90b66be2ce3365b88a66b114))



## [2.18.1](https://github.com/abdelrahmannasr/yadflow/compare/v2.18.0...v2.18.1) (2026-06-28)


### Bug Fixes

* publish updated README and tutorial site to npm ([a7cd251](https://github.com/abdelrahmannasr/yadflow/commit/a7cd251203819565bbde76dd47959ff92b12900c))


### Documentation

* sync overview site + generator spec with phase 6 (feature threads) + discovery ([#84](https://github.com/abdelrahmannasr/yadflow/issues/84)) ([661bc1a](https://github.com/abdelrahmannasr/yadflow/commit/661bc1a6d9f14dde781ee748bd088ed32bc4fb02))
* governance-first README + reference split + guided tutorial site ([#85](https://github.com/abdelrahmannasr/yadflow/issues/85)) ([eb59d7e](https://github.com/abdelrahmannasr/yadflow/commit/eb59d7e365a8434ee44dc6a8313ff31b3dd65a5f))



# [2.18.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.17.0...v2.18.0) (2026-06-26)


### Features

* **change:** post-lock change management via feature threads (Phase 6) ([#83](https://github.com/abdelrahmannasr/yadflow/issues/83)) ([f8024d5](https://github.com/abdelrahmannasr/yadflow/commit/f8024d5808070656d1c3039905ada39096fe7d3b))



# [2.17.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.16.1...v2.17.0) (2026-06-26)


### Features

* **discovery:** add yad-discovery project front-zero phase ([#82](https://github.com/abdelrahmannasr/yadflow/issues/82)) ([4bb2a92](https://github.com/abdelrahmannasr/yadflow/commit/4bb2a928ea37cbd7d7b21f7c28a96a20492f527e))



## [2.16.1](https://github.com/abdelrahmannasr/yadflow/compare/v2.16.0...v2.16.1) (2026-06-25)


### Bug Fixes

* **open-pr:** make build helpers stage-aware on the hub (closes #80) ([#81](https://github.com/abdelrahmannasr/yadflow/issues/81)) ([8d74e3d](https://github.com/abdelrahmannasr/yadflow/commit/8d74e3d267d4c056992d3bc6f5a2a7a15a66b431))



# [2.16.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.15.0...v2.16.0) (2026-06-25)


### Features

* make hub pr-title/pr-template gates branch-aware so tooling PRs pass ([#79](https://github.com/abdelrahmannasr/yadflow/issues/79)) ([68050e0](https://github.com/abdelrahmannasr/yadflow/commit/68050e000010b4d98f304a7e5e1f6a39bc0c229c))



# [2.15.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.14.0...v2.15.0) (2026-06-24)


### Features

* merge-driven review gate (Path B) — CI never pushes the review branch ([#78](https://github.com/abdelrahmannasr/yadflow/issues/78)) ([d4d983a](https://github.com/abdelrahmannasr/yadflow/commit/d4d983ab4efddb4e6ec259bb940b393e9237f9cf))


### Documentation

* **diagram:** label the bridge node merge-time to match Path B ([#77](https://github.com/abdelrahmannasr/yadflow/issues/77)) ([2d558f1](https://github.com/abdelrahmannasr/yadflow/commit/2d558f193e7fb6f2c9e98ca3efaf2d35c1482181))


### Chores

* **ci:** Bump actions/checkout from 4 to 7 ([#73](https://github.com/abdelrahmannasr/yadflow/issues/73)) ([1182bca](https://github.com/abdelrahmannasr/yadflow/commit/1182bca35a3d874c897bac10009a4531f04ea13c))
* **ci:** Bump ossf/scorecard-action from 2.4.2 to 2.4.3 ([#74](https://github.com/abdelrahmannasr/yadflow/issues/74)) ([acff68c](https://github.com/abdelrahmannasr/yadflow/commit/acff68c572e7f5db6067e2411ae781dbd4c59796))
* **ci:** Bump actions/upload-pages-artifact from 3 to 5 ([#75](https://github.com/abdelrahmannasr/yadflow/issues/75)) ([9e44647](https://github.com/abdelrahmannasr/yadflow/commit/9e44647b3345d18b08fb01e643f821946a964f88))
* Redesign review gate: CI owns the ledger (branch-during-review, main-at-merge) ([#76](https://github.com/abdelrahmannasr/yadflow/issues/76)) ([80dd65e](https://github.com/abdelrahmannasr/yadflow/commit/80dd65e2f6e064bda966c5d303768cdc809997df))



# [2.14.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.13.0...v2.14.0) (2026-06-21)


### Features

* yad next driver, precondition guards, solo mode, and guided setup interview ([#72](https://github.com/abdelrahmannasr/yadflow/issues/72)) ([7125c9d](https://github.com/abdelrahmannasr/yadflow/commit/7125c9d80043cb282a7be4f08dfaa95ddf94594a))



# [2.13.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.12.0...v2.13.0) (2026-06-16)


### Features

* **docs:** make the report the main documentation, mount the SPA under /app/ ([#71](https://github.com/abdelrahmannasr/yadflow/issues/71)) ([1993e4d](https://github.com/abdelrahmannasr/yadflow/commit/1993e4dc282df281474ca1923acd52dbd1262dcb))



# [2.12.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.11.1...v2.12.0) (2026-06-16)


### Features

* **docs:** pipeline-shaped overview canvas + collapsible panels + content refresh ([#70](https://github.com/abdelrahmannasr/yadflow/issues/70)) ([da47b80](https://github.com/abdelrahmannasr/yadflow/commit/da47b8050ccd7aa1919bf4b364298a90cdd56012))


### Bug Fixes

* **checks:** harden spec-link + gitlab gate templates ([#69](https://github.com/abdelrahmannasr/yadflow/issues/69)) ([42f3949](https://github.com/abdelrahmannasr/yadflow/commit/42f3949841095624db03cb17f85db3138be8b93b))



## [2.11.1](https://github.com/abdelrahmannasr/yadflow/compare/v2.11.0...v2.11.1) (2026-06-16)


### Bug Fixes

* **doctor:** scope platform-CLI auth probe to the hub host ([#68](https://github.com/abdelrahmannasr/yadflow/issues/68)) ([3cb2801](https://github.com/abdelrahmannasr/yadflow/commit/3cb28011c80645e0ff42e544a9b3d933231daeb3))



# [2.11.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.10.0...v2.11.0) (2026-06-15)


### Features

* add yad-sync-repos — switch every connected repo to its default branch + ff pull ([#67](https://github.com/abdelrahmannasr/yadflow/issues/67)) ([0abdcdf](https://github.com/abdelrahmannasr/yadflow/commit/0abdcdf80c8a0a6bfd8c94129fde90f1d35ec365))



# [2.10.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.9.0...v2.10.0) (2026-06-15)


### Features

* **checks:** cap jest/vitest test workers in connected-repo CI gates ([#66](https://github.com/abdelrahmannasr/yadflow/issues/66)) ([7a16d51](https://github.com/abdelrahmannasr/yadflow/commit/7a16d51eb135c3240d3e94012f844c8b74210bd9))



# [2.9.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.8.0...v2.9.0) (2026-06-15)


### Features

* **docs:** enhance interactive docs — clearer diagram, brand icon, dimmed stubs ([#65](https://github.com/abdelrahmannasr/yadflow/issues/65)) ([969a20d](https://github.com/abdelrahmannasr/yadflow/commit/969a20dc1e9778e1ffd0962e557f3e2c28dfd6ef))


### Chores

* **deps:** Bump eslint from 9.39.4 to 10.5.0 ([#63](https://github.com/abdelrahmannasr/yadflow/issues/63)) ([fc9512e](https://github.com/abdelrahmannasr/yadflow/commit/fc9512e286a51d1d910f873b472de5e014ea7373))



# [2.8.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.7.0...v2.8.0) (2026-06-15)


### Features

* add `yad roster` command to manage the reviewer roster any time ([#64](https://github.com/abdelrahmannasr/yadflow/issues/64)) ([4d78225](https://github.com/abdelrahmannasr/yadflow/commit/4d78225ec25579b50d24d917f217212f4820728f))


### Documentation

* fold the legacy report into the overview site as report.html ([#55](https://github.com/abdelrahmannasr/yadflow/issues/55)) ([c7e4b65](https://github.com/abdelrahmannasr/yadflow/commit/c7e4b652a8abb6c114b901600a5376245d1eb653))


### Chores

* **ci:** Bump github/codeql-action from 3.36.2 to 4.36.2 ([#56](https://github.com/abdelrahmannasr/yadflow/issues/56)) ([78d6616](https://github.com/abdelrahmannasr/yadflow/commit/78d661642c1d1ead28ecb98eed0d84e9f573b846))
* **ci:** Bump actions/deploy-pages from 4 to 5 ([#57](https://github.com/abdelrahmannasr/yadflow/issues/57)) ([59b9d63](https://github.com/abdelrahmannasr/yadflow/commit/59b9d633f0c623be100623ce95bfa232781287c4))
* **ci:** Bump actions/setup-node from 4 to 6 ([#58](https://github.com/abdelrahmannasr/yadflow/issues/58)) ([420d454](https://github.com/abdelrahmannasr/yadflow/commit/420d454ccf08430b45e88938bbb8326224add2b7))
* **ci:** Bump actions/upload-artifact from 4.6.2 to 7.0.1 ([#60](https://github.com/abdelrahmannasr/yadflow/issues/60)) ([de00223](https://github.com/abdelrahmannasr/yadflow/commit/de0022307854e6b5970d710aab5be1a747447e28))
* **ci:** Bump actions/configure-pages from 5 to 6 ([#61](https://github.com/abdelrahmannasr/yadflow/issues/61)) ([335349a](https://github.com/abdelrahmannasr/yadflow/commit/335349a9b0693bb76a08a2b843c67ed0e796c0ae))
* **deps:** Bump semantic-release from 25.0.3 to 25.0.5 ([#59](https://github.com/abdelrahmannasr/yadflow/issues/59)) ([666d9fa](https://github.com/abdelrahmannasr/yadflow/commit/666d9fa3f6cd1f01c992fef700ea7430b4eaf27e))
* **deps:** Bump @eslint/js from 9.39.4 to 10.0.1 ([#62](https://github.com/abdelrahmannasr/yadflow/issues/62)) ([846afa8](https://github.com/abdelrahmannasr/yadflow/commit/846afa80745a8e9801de20f35e282f4fe9055ed4))



# [2.7.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.6.0...v2.7.0) (2026-06-15)


### Features

* add interactive documentation skills + yad docs CLI ([#54](https://github.com/abdelrahmannasr/yadflow/issues/54)) ([4bf7a25](https://github.com/abdelrahmannasr/yadflow/commit/4bf7a25c38e28ef47704a8e2f5acec2f724e4e29))


### Bug Fixes

* publish per-epic docs sites in CI + check shell-version staleness ([9862646](https://github.com/abdelrahmannasr/yadflow/commit/9862646fbe910de8ad8248a5f1bb586a5604b18f))
* drop unused today param from runDocs (lint) ([1c255f1](https://github.com/abdelrahmannasr/yadflow/commit/1c255f1c848b9571502e29b142a07366612d638c))


### Refactors

* rename booking-derived identifiers in the overview site ([2e85892](https://github.com/abdelrahmannasr/yadflow/commit/2e8589213f39dedb8bebb9b8f86917f4389261a2))


### Continuous Integration

* wire the GitHub Pages workflow for the docs sites ([475f329](https://github.com/abdelrahmannasr/yadflow/commit/475f329641ff3ed215389d9e1f6f79338d9ef571))


### Documentation

* generate the yadflow SDLC-overview site ([67cf8de](https://github.com/abdelrahmannasr/yadflow/commit/67cf8de5a88f18660bb8c56721e2403832ad03b5))



# [2.6.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.5.0...v2.6.0) (2026-06-15)


### Features

* add `yad ship` CLI to commit and open a PR/MR in one step ([#53](https://github.com/abdelrahmannasr/yadflow/issues/53)) ([c493e93](https://github.com/abdelrahmannasr/yadflow/commit/c493e93e5626eee590cd061c9e7dbc8047e78718))
* add yad-commit/yad-open-pr/yad-ship skills; rename Step E to yad-engineer-review ([c566567](https://github.com/abdelrahmannasr/yadflow/commit/c5665679e45f24ea53c682aca3a78eb52c9f984f))
* add commit-message/pr-title/pr-template pattern gates (code + hub) ([6658837](https://github.com/abdelrahmannasr/yadflow/commit/6658837d7685b826884b665a5e7661fd6ae99828))


### Bug Fixes

* allow scoped/breaking commit subjects + titles; parse only the trailer block ([63444c0](https://github.com/abdelrahmannasr/yadflow/commit/63444c08c1e33b4151c7389eb5e87f6ae682aee6))
* harden pattern-gate CI — pass PR title via env, write body to mktemp ([2415397](https://github.com/abdelrahmannasr/yadflow/commit/2415397f81280f459785b8fa9ca29007b473561b))
* let `yad ship` derive the PR title from the committed subject ([a5adba3](https://github.com/abdelrahmannasr/yadflow/commit/a5adba3212b236ffc5a2470b9ea50bf97c6c4138))


### Tests

* cover `yad ship` orchestration and the three pattern gates ([23190a3](https://github.com/abdelrahmannasr/yadflow/commit/23190a3c5fb4d48bc5f8f7c5ccb049e42ec9ca80))


### Builds

* register the new skills and wire the pattern-gate scripts ([7c5039e](https://github.com/abdelrahmannasr/yadflow/commit/7c5039ebbb5166cfc6d251ee7fc7f57674ce186d))


### Documentation

* document the commit/PR skills + pattern gates; bump skill count to 25 ([6a8aa71](https://github.com/abdelrahmannasr/yadflow/commit/6a8aa7120cf3c91156bb8367ae19c8cc37b82408))
* address CodeRabbit review on PR #53 ([71eaf6a](https://github.com/abdelrahmannasr/yadflow/commit/71eaf6a07f6c5da8f73285ec6cf8ba280a6a29d6))



# [2.5.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.4.2...v2.5.0) (2026-06-14)


### Features

* per-scope roster roles + auto assignee/reviewer on PRs ([#52](https://github.com/abdelrahmannasr/yadflow/issues/52)) ([5ff066b](https://github.com/abdelrahmannasr/yadflow/commit/5ff066b2a83f63ddf25353ddaf0a088b91a6adb0))



## [2.4.2](https://github.com/abdelrahmannasr/yadflow/compare/v2.4.1...v2.4.2) (2026-06-14)


### Bug Fixes

* route GitLab CI gate jobs to tag-locked runners via $YAD_RUNNER_TAGS ([#51](https://github.com/abdelrahmannasr/yadflow/issues/51)) ([a0311c5](https://github.com/abdelrahmannasr/yadflow/commit/a0311c5af647f63968f3f34e8e6e6fa48b7423d8))



## [2.4.1](https://github.com/abdelrahmannasr/yadflow/compare/v2.4.0...v2.4.1) (2026-06-14)


### Bug Fixes

* migrate pre-2.0 sdlc-* skills during `yad setup` ([#49](https://github.com/abdelrahmannasr/yadflow/issues/49)) ([5b53e40](https://github.com/abdelrahmannasr/yadflow/commit/5b53e40480b3049d4efc596792f2630597d837fd))



# [2.4.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.3.0...v2.4.0) (2026-06-14)


### Features

* add DeepTutor learning layer across all SDLC stages ([#48](https://github.com/abdelrahmannasr/yadflow/issues/48)) ([bd8d4ea](https://github.com/abdelrahmannasr/yadflow/commit/bd8d4eaaa0258242a62ed1b131f7e3f74506af64))
* make learning-layer output local-only (never committed or pushed) ([aa8f74e](https://github.com/abdelrahmannasr/yadflow/commit/aa8f74eb61855d3a663810a0c68cf8e37fbedd66))


### Bug Fixes

* address CodeRabbit review on PR #48 ([2f182f7](https://github.com/abdelrahmannasr/yadflow/commit/2f182f72b68e226196b6190802771b0e12b585f9))


### Continuous Integration

* wire the hub's gate-sync + verified-commits CI and stamp the CLI version ([#46](https://github.com/abdelrahmannasr/yadflow/issues/46)) ([c856398](https://github.com/abdelrahmannasr/yadflow/commit/c856398a213b17aebea9c46204dbf955b92ea9cf))


### Documentation

* changelog entries for #45 and #46 ([8e589aa](https://github.com/abdelrahmannasr/yadflow/commit/8e589aaaa56eaa9bdc6e1863994400a76cc5f6d8))
* document the learning layer and bump skill counts to 22 ([668cdb9](https://github.com/abdelrahmannasr/yadflow/commit/668cdb98feb31c4343c2c865d07c4d9665d0126c))



# [2.3.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.2.0...v2.3.0) (2026-06-14)


### Features

* add parallel test-cases step with pluggable testing-tool connection ([#45](https://github.com/abdelrahmannasr/yadflow/issues/45)) ([19c282f](https://github.com/abdelrahmannasr/yadflow/commit/19c282f6bd737364bca122179b05de8ea94493a9))



# [2.2.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.1.0...v2.2.0) (2026-06-14)


### Features

* add parallel test-cases step with pluggable testing-tool connection ([#45](https://github.com/abdelrahmannasr/yadflow/issues/45)) ([19c282f](https://github.com/abdelrahmannasr/yadflow/commit/19c282f6bd737364bca122179b05de8ea94493a9))


### Continuous Integration

* wire the hub's gate-sync + verified-commits CI and stamp the CLI version ([#46](https://github.com/abdelrahmannasr/yadflow/issues/46)) ([c856398](https://github.com/abdelrahmannasr/yadflow/commit/c856398a213b17aebea9c46204dbf955b92ea9cf))

# [2.1.0](https://github.com/abdelrahmannasr/yadflow/compare/v2.0.1...v2.1.0) (2026-06-13)


### Features

* yad doctor + structured YAD-* error codes with recovery hints ([#43](https://github.com/abdelrahmannasr/yadflow/issues/43)) ([94f9e9f](https://github.com/abdelrahmannasr/yadflow/commit/94f9e9f6ff6d6d3c83ed29f1cfcc97e32678615c))


### Bug Fixes

* address CodeRabbit review on the hardening PR ([7dbe9e3](https://github.com/abdelrahmannasr/yadflow/commit/7dbe9e358e731d69ecead6ecac9faa8377c37023))
* drop useless backtick escapes in a single-quoted doctor hint (lint) ([c0cf1a2](https://github.com/abdelrahmannasr/yadflow/commit/c0cf1a26c15fccc91df15013d6bac83892f2af25))


### Tests

* execute the spec-link, contract-check, build-test-lint, and risk-route gates directly ([7b217d0](https://github.com/abdelrahmannasr/yadflow/commit/7b217d0f01938f66fa4ea6a0fc6d7f0a04a3f9ff))
* e2e harness driving the installed tarball through a full gate cycle ([9a9dbde](https://github.com/abdelrahmannasr/yadflow/commit/9a9dbde8607d6890995217d76438a123bf4b2c22))


### Continuous Integration

* security signal bundle — SECURITY.md, audit gates, Scorecard, pinned actions ([2be8ba2](https://github.com/abdelrahmannasr/yadflow/commit/2be8ba207c8b50ae0c7cd559299867316801118c))
* coverage gate at 70% lines / 70% branches on the Node 22 leg ([742aa96](https://github.com/abdelrahmannasr/yadflow/commit/742aa96ecf80e409c0f465604803b65087b09bd7))
* add a macOS test leg; document platform support (Linux/macOS; Windows via WSL) ([952c624](https://github.com/abdelrahmannasr/yadflow/commit/952c624e3dc9529fd6a637454d4c568da5cd8170))
* add ESLint as a bug net (no formatter); remove the dead code it found ([3db66eb](https://github.com/abdelrahmannasr/yadflow/commit/3db66eb0e1812951bc44cc0e41b8d7d7122b95ea))


### Documentation

* GitHub community files — PR template (dogfooded), issue forms, code of conduct ([02e17b0](https://github.com/abdelrahmannasr/yadflow/commit/02e17b06c5c0d0d2fcb0eb40672400abc2eb4fd7))



## [2.0.1](https://github.com/abdelrahmannasr/yadflow/compare/v2.0.0...v2.0.1) (2026-06-13)


### Bug Fixes

* publish README with pre-rendered SVG diagrams so they display on npm ([05382f6](https://github.com/abdelrahmannasr/yadflow/commit/05382f6bfe27bb0604165692ca6fe1cdb74b9a35))


### Documentation

* pre-render README mermaid diagrams to SVG so they show on npm ([be3bce9](https://github.com/abdelrahmannasr/yadflow/commit/be3bce9e2c20949153984102149ac22a868ac9f9))



# [2.0.0](https://github.com/abdelrahmannasr/yadflow/compare/v1.4.0...v2.0.0) (2026-06-13)


### Features

* rename sdlc-* skills to yad-* and the CLI to yad; feature the report ([#42](https://github.com/abdelrahmannasr/yadflow/issues/42)) ([ea05f17](https://github.com/abdelrahmannasr/yadflow/commit/ea05f17085f992343fc9d1f25bde24c87815be1a))
* migrate pre-2.0 sdlc-* installs in place via yad update ([f85433f](https://github.com/abdelrahmannasr/yadflow/commit/f85433ff8fb4f54ce0c455abb2d72974f82fd507))


### Bug Fixes

* rewrite the root .gitlab-ci.yml include when migrating gitlab fragments ([75eeb3a](https://github.com/abdelrahmannasr/yadflow/commit/75eeb3acf4f2c77b43af4577fe5d1d3cc4285258))



# [1.4.0](https://github.com/abdelrahmannasr/yadflow/compare/v1.3.2...v1.4.0) (2026-06-12)


### Features

* rename npm package to yadflow ([#41](https://github.com/abdelrahmannasr/yadflow/issues/41)) ([1dd55e4](https://github.com/abdelrahmannasr/yadflow/commit/1dd55e4d403deeec344bb75b937ff24ccdaad64a))


### Chores

* update repo URLs after rename to abdelrahmannasr/yadflow ([297bb38](https://github.com/abdelrahmannasr/yadflow/commit/297bb38d5027a16f8ab635fda171419f65ac64f2))
* bump version to 1.0.2 ([ed03560](https://github.com/abdelrahmannasr/yadflow/commit/ed0356009923e3b9e226b43faee5ef7282ad2136))



## [1.3.2](https://github.com/abdelrahmannasr/yadflow/compare/v1.3.1...v1.3.2) (2026-06-11)


### Bug Fixes

* harden the ledger — atomic writes, fail-fast validation, CRLF-safe hashing, traversal guards ([#39](https://github.com/abdelrahmannasr/yadflow/issues/39)) ([71d1773](https://github.com/abdelrahmannasr/yadflow/commit/71d17735400b056ac666bbc75b55b13551032114))



## [1.3.1](https://github.com/abdelrahmannasr/yadflow/compare/v1.3.0...v1.3.1) (2026-06-10)


### Bug Fixes

* make test git commits immune to ambient GIT_AUTHOR/GIT_COMMITTER env ([#38](https://github.com/abdelrahmannasr/yadflow/issues/38)) ([ad92e52](https://github.com/abdelrahmannasr/yadflow/commit/ad92e525c1539a191cd3caffb12c4dc97e80b861))



# [1.3.0](https://github.com/abdelrahmannasr/yadflow/compare/v1.2.0...v1.3.0) (2026-06-10)


### Features

* **checks:** verified-commits gate — reject unverified commits from unverified users (hub + all repos) ([#37](https://github.com/abdelrahmannasr/yadflow/issues/37)) ([986bf28](https://github.com/abdelrahmannasr/yadflow/commit/986bf28e41b09478f99bff3de0ed40fe062d0cc0))



# [1.2.0](https://github.com/abdelrahmannasr/yadflow/compare/v1.1.1...v1.2.0) (2026-06-10)


### Features

* **gate:** event-driven gate sync — platform approve/request-changes/merge drives the ledger via hub CI ([#35](https://github.com/abdelrahmannasr/yadflow/issues/35)) ([e0adbd5](https://github.com/abdelrahmannasr/yadflow/commit/e0adbd512a016af5688c828702af73b20d953087))



## [1.1.1](https://github.com/abdelrahmannasr/yadflow/compare/v1.1.0...v1.1.1) (2026-06-09)


### Bug Fixes

* abort `sdlc open-pr` when the branch push fails ([#34](https://github.com/abdelrahmannasr/yadflow/issues/34)) ([2d32862](https://github.com/abdelrahmannasr/yadflow/commit/2d328628612dc906dcd28d78afa2183813cc1bc8))


### Documentation

* align the walkthroughs with the PR-driven gate and human repo refresh ([#31](https://github.com/abdelrahmannasr/yadflow/issues/31)) ([4e03ec1](https://github.com/abdelrahmannasr/yadflow/commit/4e03ec13ad291d64c5c5df7515d591b90b0b14de))
* backfill CHANGELOG for the 1.0.2–1.1.0 releases ([#32](https://github.com/abdelrahmannasr/yadflow/issues/32)) ([36c5f9d](https://github.com/abdelrahmannasr/yadflow/commit/36c5f9d027d3c25089a770ce28b170a9bb0c3a12))
* update package description to reflect the full workflow + CLI ([#33](https://github.com/abdelrahmannasr/yadflow/issues/33)) ([f461439](https://github.com/abdelrahmannasr/yadflow/commit/f4614393af195dad6d79bb1f21f6557994c7f5ba))



# [1.1.0](https://github.com/abdelrahmannasr/sdlc-workflow/compare/v1.0.3...v1.1.0) (2026-06-09)


### Features

* PR-driven review gate + build-helper CLI commands ([#30](https://github.com/abdelrahmannasr/sdlc-workflow/issues/30)) ([cc43319](https://github.com/abdelrahmannasr/sdlc-workflow/commit/cc4331903b2052b9835b0a6e3f21e148c809914c))

## [1.0.3](https://github.com/abdelrahmannasr/sdlc-workflow/compare/v1.0.2...v1.0.3) (2026-06-08)


### Bug Fixes

* install the missing analysis skill, and document the CLI + all 17 skills ([#29](https://github.com/abdelrahmannasr/sdlc-workflow/issues/29)) ([b968cbe](https://github.com/abdelrahmannasr/sdlc-workflow/commit/b968cbe0be0259746a332a10c5b79ffaf08a87be))

## [1.0.2](https://github.com/abdelrahmannasr/sdlc-workflow/compare/v1.0.1...v1.0.2) (2026-06-08)


### Bug Fixes

* drop @semantic-release/git so release works under branch protection ([#28](https://github.com/abdelrahmannasr/sdlc-workflow/issues/28)) ([4911773](https://github.com/abdelrahmannasr/sdlc-workflow/commit/491177359e6d2af291375884be3f86b3ac359f97))
* normalize package.json repository url ([#27](https://github.com/abdelrahmannasr/sdlc-workflow/issues/27)) ([1e8d93d](https://github.com/abdelrahmannasr/sdlc-workflow/commit/1e8d93d3c9cd5b89d3fa37f53cbfbe7f04126edb))

## [1.0.1](https://github.com/abdelrahmannasr/sdlc-workflow/compare/v1.0.0...v1.0.1) (2026-06-08)


### Bug Fixes

* read CLI version from package.json, not a hardcoded constant ([#26](https://github.com/abdelrahmannasr/sdlc-workflow/issues/26)) ([79a1e28](https://github.com/abdelrahmannasr/sdlc-workflow/commit/79a1e28d50d54e8b275d5f137ba456c7f4fcf76a))

# 1.0.0 (2026-06-08)


### Features

* add optional analysis front step and per-step authoring branches ([#19](https://github.com/abdelrahmannasr/sdlc-workflow/issues/19)) ([5821506](https://github.com/abdelrahmannasr/sdlc-workflow/commit/5821506db6a51ae4dfa6fc30c89670d037c109b1))
* add PR/MR templates, commit/check conventions, and a PR/MR review bridge ([#18](https://github.com/abdelrahmannasr/sdlc-workflow/issues/18)) ([e2d4747](https://github.com/abdelrahmannasr/sdlc-workflow/commit/e2d4747752bfb6dd58a16862f719596504e8ebcb))
* add sdlc gated-SDLC BMAD module with team review gate ([12367bc](https://github.com/abdelrahmannasr/sdlc-workflow/commit/12367bc0a67d5f8b252f9fd40f4c973dba85bf55))
* add sdlc setup/update/check CLI ([884b506](https://github.com/abdelrahmannasr/sdlc-workflow/commit/884b506e9bef8d47017ccb8e0e89f61eaecb6bf9))
* add sdlc setup/update/check CLI ([#21](https://github.com/abdelrahmannasr/sdlc-workflow/issues/21)) ([7d83224](https://github.com/abdelrahmannasr/sdlc-workflow/commit/7d8322478757047c2c34e244deb149d6c5ada852))
* add sdlc-backfill — Phase 3 Step G (existing-code specs) + README build half ([add5db7](https://github.com/abdelrahmannasr/sdlc-workflow/commit/add5db77d158bfa83b9eb8c8370ab888db429ca1))
* add sdlc-checks — Phase 3 Step C check gates ([f603ee5](https://github.com/abdelrahmannasr/sdlc-workflow/commit/f603ee5f2089ba5b698381303484404aff39322c))
* add sdlc-implement — Phase 3 Step B dev/implement step ([6605540](https://github.com/abdelrahmannasr/sdlc-workflow/commit/6605540fa196de075b12088922f8394c2c67fced)), closes [#1](https://github.com/abdelrahmannasr/sdlc-workflow/issues/1)
* add sdlc-pr-template — Phase 3 Step D PR/MR templates + risk routing ([f3c16cc](https://github.com/abdelrahmannasr/sdlc-workflow/commit/f3c16ccfca1cd9bc48e6fd2e10fa35bd20c65599)), closes [hi#risk](https://github.com/hi/issues/risk)
* add sdlc-run — Phase 4a (make the automation dial real, trust log, earn checks) ([d2c1a09](https://github.com/abdelrahmannasr/sdlc-workflow/commit/d2c1a09974ebbcac0be4cb6693c658c7a5fff775))
* add sdlc-ship — Phase 3 Step E AI review, engineer review, ship ([2f4fa42](https://github.com/abdelrahmannasr/sdlc-workflow/commit/2f4fa4258bbe9e04b554f2384fec3515603e6304))
* add sdlc-spec — Phase 3 Step A Spec Kit handoff ([69d1ef7](https://github.com/abdelrahmannasr/sdlc-workflow/commit/69d1ef7072912577b285b970ebff906252d0cd3c))
* complete gated-SDLC front half (Phase 2) ([76a2678](https://github.com/abdelrahmannasr/sdlc-workflow/commit/76a26781d79f322eb2a02313a4a74d6a3316192f))
* connect code repos to the hub and make the front phases code-aware ([#17](https://github.com/abdelrahmannasr/sdlc-workflow/issues/17)) ([0d4e033](https://github.com/abdelrahmannasr/sdlc-workflow/commit/0d4e03347ae7a48abf45016b7d0c21909ea28408))
* Phase 4b Step D — earn the implement→check hand-off + spec/tasks trust hooks ([e0ef03e](https://github.com/abdelrahmannasr/sdlc-workflow/commit/e0ef03e8772184c7db2d2fb52ce8c053ab5b7823))
* Phase 5 instrumentation — nudge-cost + fleet roll-up in sdlc-status ([68e417a](https://github.com/abdelrahmannasr/sdlc-workflow/commit/68e417a8340f04205ef856e83925ce1357c7bdbe))
