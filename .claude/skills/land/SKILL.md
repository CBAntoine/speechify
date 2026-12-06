---
name: land
description: Bring an unmerged branch onto the default branch as a pull request, after merging, fixing conflicts and running the checks. Use only when the person asks to land, merge or rescue a named branch.
argument-hint: <branch>
disable-model-invocation: true
---

# Land a branch

Branch to land: `$ARGUMENTS`. If that is empty, run the `loops` skill, show the branches and ask which one.

The goal is one pull request against the default branch that contains the branch's work, passes its checks, and that the person can merge with one tap.

1. **Look first.** `git fetch origin $ARGUMENTS` and the default branch. Read `git log --oneline <default>..origin/$ARGUMENTS` and the list of changed files. Say in two lines what the branch adds.
2. **Merge it into your working branch**, not the other way round: `git merge --no-ff origin/$ARGUMENTS`. In a cloud session you can only push to the session's own branch, so the pull request comes from there. Never force-push and never rewrite the branch you are landing.
3. **Resolve conflicts by keeping both sides' work.** The usual ones:
   - `README.md`: both branches added an "Also in this repo" section. Keep every section.
   - `tsconfig.json`: keep every folder in `exclude`, and add the landed app's folder if it is new.
   - `.gitignore`, `package.json` at the root: union of both.
   - A real conflict inside an app's code means two sessions changed the same thing. Stop and show the person both versions unless one is plainly a later fix of the other.
4. **Register a new app.** If the branch adds a top-level folder: add it to `.claude/apps.json` with its real check commands, to the root `tsconfig.json` `exclude` list, to the table in `CLAUDE.md`, and write `.claude/rules/<app>.md` from its README (how to run it, its checks, what it does to the outside world).
5. **Check it.** Run the landed app's checks and the root `npm run typecheck`, `npm test` and `npm run build`. The stop hook will run them again; fix failures now. Run the secret guard's view of it too: the branch was written before the guard existed, so read the diff for keys and for real people's details (rule 1 in `CLAUDE.md`). If you find a key, stop and tell the person: it is already public in the branch and has to be replaced.
6. **Commit, push, and open the pull request** against the default branch. Asking for this skill is asking for the pull request. In the description: what the branch adds, what you resolved, what you checked, and what was never checked live.
7. **Refresh the list** with `node .claude/tools/loops.mjs` and include `OPEN-LOOPS.md` in the commit.

Land one branch per pull request. If two branches change the same app (Rainmaker has had this), land the older one first.
