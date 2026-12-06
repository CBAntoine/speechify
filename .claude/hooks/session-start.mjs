#!/usr/bin/env node
// SessionStart hook. Two jobs:
// 1. Remember the commit the session started on, so the verify gate knows what this
//    session changed.
// 2. Tell Claude, in two or three lines, where it is and whether unmerged work is waiting.
import fs from "node:fs";
import path from "node:path";
import { git, loadState, readInput, repoRoot, saveState, defaultRef } from "./lib.mjs";

const input = readInput();
const root = repoRoot(input);
if (!root) process.exit(0);

const sessionId = input.session_id || "no-session";
const state = loadState(sessionId);
if (!state.startHead) {
  const head = git(root, ["rev-parse", "HEAD"]);
  if (head) {
    state.startHead = head.trim();
    saveState(sessionId, state);
  }
}

const lines = [];
const branch = (git(root, ["rev-parse", "--abbrev-ref", "HEAD"]) || "").trim();
const ref = defaultRef(root);
if (branch) {
  let position = "";
  if (ref) {
    const counts = git(root, ["rev-list", "--left-right", "--count", `${ref}...HEAD`]);
    if (counts) {
      const [behind, ahead] = counts.trim().split(/\s+/).map(Number);
      position = ` (${ahead} ahead of, ${behind} behind ${ref.replace(/^origin\//, "")})`;
    }
  }
  lines.push(`On branch ${branch}${position}.`);
}

try {
  const loops = fs.readFileSync(path.join(root, "OPEN-LOOPS.md"), "utf8");
  const summary = /^Summary: (.+)$/m.exec(loops);
  const generated = /^Generated (\d{4}-\d{2}-\d{2})/m.exec(loops);
  if (summary) {
    lines.push(
      `Open loops${generated ? ` as of ${generated[1]}` : ""}: ${summary[1]} Before changing an app, check OPEN-LOOPS.md for a newer unmerged branch of it; /loops refreshes the list.`,
    );
  }
} catch {
  // No list yet: /loops writes one.
}

if (lines.length) process.stdout.write(`${lines.join("\n")}\n`);
