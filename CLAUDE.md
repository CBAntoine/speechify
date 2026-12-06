# speechify

@AGENTS.md

A public repository that holds one website and several separate apps. The website (package name `neon-atlas`, the GTA 6 Secrets Map) lives at the root in `src/`. Every other top-level folder with its own `package.json` or Gradle build is an independent app: it has its own dependencies, tests and README, and nothing is shared between them.

| folder | what it is | checks |
| --- | --- | --- |
| `src/`, `scripts/`, `data/` | the website, its daily news pipeline, its data | `npm run typecheck`, `npm test` (root) |
| `rainmaker/` | agency CRM, Next.js, port 3100 | `npm run typecheck`, `npm test` |
| `clipfactory/` | gameplay VODs into shorts, Next.js, port 3200 | `npm run typecheck`, `npm test` |
| `mainstreet/` | agent crew that sells websites, Node + Vite | `npm run typecheck`, `npm test` (about 2 minutes) |
| `patch/` | home-network voice assistant, Node | `npm test` (about 5 minutes) |
| `pilot/`, `dashcam/` | Android apps, Gradle | no Android SDK in cloud sessions; GitHub Actions builds `pilot/` |

Rules for one app load on their own from `.claude/rules/` when you open its files. `.claude/apps.json` is the list the checks run from.

## Rules that hold everywhere

1. **This repository is public.** Never commit a key, a `.env` file, or anything about a real person or business: names, phone numbers, addresses, client or lead lists, call transcripts. Sample data must be invented. If the work needs real data, keep it out of the repository and say where it went.
2. **Look for newer work before changing an app.** `OPEN-LOOPS.md` lists branches whose commits never reached the default branch. If the app you are about to change has one, start from that branch or land it first (`/land <branch>`). Changing the older copy makes a second version that someone has to merge by hand.
3. **New work goes in this repository, in a folder of its own.** A file left elsewhere in a cloud session is deleted with the session. Use `/new-app` for a new app.
4. **Done means checked.** Run the app's checks, and try what you changed the way a person would use it (run the app, load the page, call the endpoint). A stop hook runs the checks for every app you touched and sends you back if one fails.
5. **Say what was not checked.** Most of these apps run in a demo mode without keys, so a passing test often means "works against a stand-in". End each piece of work with three short lists: what you verified and how, what you could not verify (live keys, a real phone, a real payment), and what the person has to do next, in order.
6. **Keep the site's build separate from the apps.** The root `tsconfig.json` excludes every app folder. A new app folder must be added to that `exclude` list, or the website's deploy fails on the app's files.

## What runs on its own

- `.claude/hooks/verify-gate.mjs` (on stop): the checks above, only for apps the session changed. `CLAUDE_GATE=off` turns it off.
- `.claude/hooks/secret-guard.mjs` (before `git commit` and `git push`): blocks a commit that adds a key or a secrets file.
- `.github/workflows/daily-intel.yml`: commits `data/` to the default branch every morning, so pull before you push there.
- Pushing changes under `patch/` or `pilot/` starts a long Android build, and on the default branch it replaces that app's published APK. Don't touch those folders for anything but a real change to the app.

## Skills

`/loops` refreshes `OPEN-LOOPS.md`. `/land <branch>` brings an unmerged branch onto the default branch. `/ship` checks, commits, pushes and writes the hand-off. `/new-app <name>` sets up a folder so the rules above hold from the first commit. The `verifier` agent tries to prove a piece of work does not do what was claimed.
