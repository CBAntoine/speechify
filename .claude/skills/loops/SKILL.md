---
name: loops
description: Refresh and read OPEN-LOOPS.md, the list of work in this repository that never reached the default branch (unmerged branches, apps that exist only on a branch) and of checks failing on the default branch. Use when the person asks what is unfinished, unmerged, stranded or failing, asks where an app's latest version is, or before starting work on an app that may have a newer branch.
allowed-tools: Bash(node .claude/tools/loops.mjs *), Bash(node .claude/tools/loops.mjs), Read
---

# Open loops

1. Run `node .claude/tools/loops.mjs` from the repository root. It reads GitHub through `gh`, rewrites `OPEN-LOOPS.md` and prints the summary line. If it says it couldn't read GitHub, report that and use the existing file, giving its "Generated" date.
2. Read `OPEN-LOOPS.md`.
3. Tell the person what matters, shortest first:
   - anything failing on the default branch, since that is live right now;
   - for an app they asked about, which branch has its newest work and how far ahead it is;
   - otherwise the three or four loops most worth closing: the most commits, the most recent, or the ones with an open pull request.
4. Offer the next step for each in a few words: `/land <branch>` to bring it in, or deleting a branch that has nothing left to land. Don't delete a branch or merge anything from this skill.

If `OPEN-LOOPS.md` changed, leave it in the working tree for the next commit; it is not worth a commit of its own.
