# Open loops

Generated 2026-12-06 by `node .claude/tools/loops.mjs` for CBAntoine/speechify. The /loops skill refreshes it; don't edit it by hand.

Summary: 17 branches hold 77 commits that are not on the default branch; 10 app folders exist only on a branch; 1 pull request is open; 3 checks are failing on the default branch.

The default branch is `ccr-e923554b-5tyguk`, a branch one session made. Scheduled workflows and deploys follow the default branch, so it works, but renaming it to `main` (GitHub: Settings → Branches) makes it harder to delete by accident. Check each deploy's production branch setting before renaming.

## Failing on the default branch

| check | detail |
| --- | --- |
| Vercel – neon-atlas | Deployment has failed — run this Vercel CLI command: npx vercel inspect dpl_7Kwht7nyPV5E8Ki7SM6ZSigSKMmL --logs |
| Vercel – rainmaker | Deployment has failed — run this Vercel CLI command: npx vercel inspect dpl_FKCjbNCYSMxVnmAAqERPbMvHcxjJ --logs |
| GitHub Actions: Pilot for Android | run 46329412745 on 2026-11-30 |

## Newer work for apps that are already here

Each of these branches has commits the default branch doesn't. Start from the branch, or land it first with `/land <branch>`, before changing that app. Otherwise the two copies drift further apart.

| app | branch | not landed | behind | last commit | pull request |
| --- | --- | --- | --- | --- | --- |
| rainmaker | `ccr-461324e6-fulfni` | 24 commits | 25 | 2026-12-06: Post videos to YouTube from the app, and a daily video that waits for a one-tap OK | none |
| pilot | `ccr-0d14b373-seeleo` | 2 commits | 7 | 2026-11-30: Pilot: wait for an opened app to come to the front; clearer CI failures | none |
| mainstreet | `ccr-968d2953-u69o36` | 1 commit | 13 | 2026-11-28: Fix issues found running the Mainstreet demo end to end | none |
| dashcam | `ccr-68266f64-41686d` | 4 commits | 73 | 2026-11-24: Fix the crash at every start in release builds | none |
| clipfactory | `ccr-561a527c-v3j58p` | 3 commits | 23 | 2026-11-24: Clip Factory: run a clipping business on autopilot | none |
| patch | `ccr-61b282c9-yrog50` | 2 commits | 54 | 2026-11-23: Look closer at any device on the Wi-Fi, and talk to it | none |
| rainmaker | `ccr-7c1ce828-1fib70` | 1 commit | 75 | 2026-11-22: Deliver done-for-you outcomes: Clients and the seven services, across North America | none |

## Apps that exist only on a branch

These folders are not on the default branch at all, so a new session can't see them.

| folder | branch | not landed | behind | last commit | pull request |
| --- | --- | --- | --- | --- | --- |
| diorama | `ccr-c6cfad20-qlb7rw` | 1 commit | 3 | 2026-12-04: Add Diorama Phase 0: scaffold, schema and RLS, magic-link auth, verticals | none |
| bloodline | `ccr-410ff669-w29acb` | 6 commits | 6 | 2026-11-30: Bloodline scorecard: does bloodline add anything the fake check doesn't? | none |
| evals | `ccr-d7d06ec0-pjwipv` | 1 commit | 25 | 2026-11-23: Add a self-improving generator: three agents, an answer key, and a loop with enforced rule | none |
| kestrel | `ccr-92044b36-dtamnm` | 1 commit | 25 | 2026-11-23: Add Kestrel: a self-adapting trading bot with an ElevenLabs voice co-pilot | none |
| engineer | `ccr-70b20110-i7abis` | 2 commits | 74 | 2026-11-23: Add Engineer: a voice agent that does the firewall review and change work | none |
| bulwark | `ccr-06225c78-49x3qy` | 5 commits | 75 | 2026-11-22: Keep Bulwark out of the site's TypeScript build | #4 |
| business-in-a-box | `claude/business-in-a-box-xy5ew0` | 15 commits | 100 | 2026-11-21: Add call-sheet sync script | none |
| neon-clips | `ccr-b04f4245-srjwxs` | 3 commits | 96 | 2026-11-21: Neon Clips: keep the downloader current and working in the release build | none |
| microsites | `ccr-e1f292d6-o71007` | 2 commits | 101 | 2026-11-20: Move the microsite pilot to Ontario: Mississauga backwater valves | none |
| shuttle | `ccr-3ade748e-26ztx1` | 4 commits | 100 | 2026-11-20: Fetch Maven Central from repo1 in the Android build | none |

## Branches with nothing left to land

Everything on these is already on the default branch, so they can be deleted: `ccr-1339edef-a0joj9`.
