---
name: new-app
description: Set up a new app as its own folder in this repository so it is saved, checked and visible to later sessions from its first commit. Use when the person asks to build a new app, tool, bot or product that isn't a change to an existing folder here.
argument-hint: <name> [what it is]
---

# New app

Name and idea: `$ARGUMENTS`

Work built outside the repository is lost when a cloud session ends, and work that never gets registered here is invisible to the next session. Do these before writing the app itself.

1. **Check it isn't already here.** Look at the table in `CLAUDE.md` and at `OPEN-LOOPS.md` ("Apps that exist only on a branch"). If something with this purpose exists, tell the person and ask whether to continue that one instead.
2. **Decide whether it belongs in a public repository.** If it will hold real customers, leads, call recordings, trading keys or anything about real people, it needs a private repository instead. Say so and ask before going on.
3. **Make the folder** `<name>/` (lowercase, hyphens) with its own `package.json` or build file, a `README.md` that says what it is and how to run it, and at least one test that runs with no keys and no network.
4. **Register it:**
   - `.claude/apps.json`: name, folder, install command, check commands. Use commands you have run and seen pass.
   - root `tsconfig.json`: add the folder to `exclude`, then run the root `npm run typecheck` and `npm run build`. The website's deploy fails if an app's TypeScript leaks into it.
   - `CLAUDE.md`: one row in the table.
   - `.claude/rules/<name>.md` with a `paths:` line for the folder: how to run it, its checks, how long they take, and what it can do to the outside world (send, post, pay, control a device).
   - root `README.md`: a short "Also in this repo" section.
5. **Give it a mode that works with no keys**, on invented data, and make the tests use it. Everything else here works that way, and it is what lets a cloud session check its own work.
6. **Build it, then finish with `/ship`.**
