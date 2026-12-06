#!/usr/bin/env node
// Stop hook: before Claude ends a turn, run the checks of every app this session changed.
//
// - Which apps and which checks: .claude/apps.json.
// - A failing check sends Claude back to fix it (exit code 2), up to MAX_BLOCKS times in a
//   row per request. After that the turn ends and the person is told it is unverified.
// - A state that already passed is not checked again, so turns that change nothing cost
//   one `git status`.
// - Turn it off for a session with CLAUDE_GATE=off.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { git, loadApps, loadState, readInput, repoRoot, saveState, defaultRef } from "./lib.mjs";

const MAX_BLOCKS = 3;
const CHECK_TIMEOUT_MS = Number(process.env.CLAUDE_GATE_TIMEOUT_MS || 10 * 60 * 1000);
const TAIL_LINES = 45;
// Changes to these never need a re-check.
const INERT = /\.(md|mdx|txt|png|jpe?g|gif|webp|avif|ico|mp4|mov|webm|mp3|wav|pdf)$/i;

function changedFiles(root, state) {
  const files = new Set();
  const status = git(root, ["status", "--porcelain", "-z", "--untracked-files=all"]) || "";
  const entries = status.split("\0");
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.length < 4) continue;
    files.add(entry.slice(3));
    // A rename is followed by its old path as a separate entry.
    if (entry[0] === "R" || entry[0] === "C") {
      i++;
      if (entries[i]) files.add(entries[i]);
    }
  }
  // What this session already committed. Without a recorded starting point, fall back to
  // everything this branch has that the default branch doesn't.
  let base = state.startHead;
  if (!base || git(root, ["merge-base", "--is-ancestor", base, "HEAD"]) === null) {
    const ref = defaultRef(root);
    const mergeBase = ref && git(root, ["merge-base", "HEAD", ref]);
    base = mergeBase ? mergeBase.trim() : null;
  }
  if (base) {
    const committed = git(root, ["diff", "--name-only", "-z", base, "HEAD"]) || "";
    for (const file of committed.split("\0")) if (file) files.add(file);
  }
  return [...files];
}

function appFor(apps, file) {
  // The longest matching path wins, so "rainmaker/x" belongs to rainmaker, not to the site.
  let best = null;
  let bestLength = -1;
  for (const app of apps) {
    for (const prefix of app.paths) {
      const hit = prefix.endsWith("/") ? file.startsWith(prefix) : file === prefix;
      if (hit && prefix.length > bestLength) {
        best = app;
        bestLength = prefix.length;
      }
    }
  }
  return best;
}

function fingerprint(root, app, files) {
  const hash = crypto.createHash("sha256");
  hash.update(git(root, ["ls-tree", "HEAD", "--", ...app.paths]) || "");
  for (const file of [...files].sort()) {
    hash.update(`\0${file}\0`);
    try {
      hash.update(fs.readFileSync(path.join(root, file)));
    } catch {
      hash.update("(gone)");
    }
  }
  return hash.digest("hex");
}

function run(command, cwd) {
  const started = Date.now();
  const result = spawnSync("sh", ["-c", command], {
    cwd,
    encoding: "utf8",
    timeout: CHECK_TIMEOUT_MS,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
  });
  const timedOut = result.error && result.error.code === "ETIMEDOUT";
  return {
    ok: result.status === 0,
    code: timedOut ? "timeout" : result.status,
    seconds: Math.round((Date.now() - started) / 1000),
    output: `${result.stdout || ""}${result.stderr || ""}`,
  };
}

function tail(text) {
  const lines = text.replace(/\s+$/, "").split("\n");
  return lines.slice(-TAIL_LINES).join("\n");
}

function main() {
  if ((process.env.CLAUDE_GATE || "").toLowerCase() === "off") return 0;
  const input = readInput();
  const root = repoRoot(input);
  if (!root) return 0;
  const apps = loadApps(root);
  if (!apps.length) return 0;

  const sessionId = input.session_id || "no-session";
  const state = loadState(sessionId);
  state.apps = state.apps || {};

  const turn = input.prompt_id || null;
  const touched = new Map();
  for (const file of changedFiles(root, state)) {
    if (INERT.test(file)) continue;
    const app = appFor(apps, file);
    if (!app) continue;
    if (!touched.has(app.name)) touched.set(app.name, { app, files: [] });
    touched.get(app.name).files.push(file);
  }

  const notes = [];
  for (const { app, files } of touched.values()) {
    if (!app.checks.length) continue;
    const record = (state.apps[app.name] = state.apps[app.name] || { blocks: 0 });
    // The limit on sending Claude back is per request from the person, not per session.
    if (record.turn !== turn) {
      record.turn = turn;
      record.blocks = 0;
    }
    const print = fingerprint(root, app, files);
    if (record.passed === print) continue;
    if (record.failed === print && record.blocks >= MAX_BLOCKS) {
      notes.push(`${app.name}: \`${record.failedCommand}\` still fails and nothing has changed since. NOT verified.`);
      continue;
    }

    const cwd = path.join(root, app.dir);
    if (app.install && !fs.existsSync(path.join(cwd, "node_modules"))) {
      const installed = run(app.install, cwd);
      if (!installed.ok) {
        notes.push(`${app.name}: couldn't install its packages (\`${app.install}\`), so its checks did not run. Not verified.`);
        continue;
      }
    }

    let failure = null;
    const ran = [];
    for (const command of app.checks) {
      const result = run(command, cwd);
      ran.push(`${command} (${result.seconds}s)`);
      if (!result.ok) {
        failure = { command, result };
        break;
      }
    }

    if (!failure) {
      record.passed = print;
      record.blocks = 0;
      notes.push(`${app.name}: passed ${ran.join(", ")}`);
      continue;
    }

    record.failed = print;
    record.failedCommand = failure.command;
    const where = app.dir === "." ? "the repo root" : `${app.dir}/`;
    const what = failure.result.code === "timeout" ? "timed out" : `exited ${failure.result.code}`;
    if (record.blocks >= MAX_BLOCKS) {
      notes.push(`${app.name}: \`${failure.command}\` still fails after ${MAX_BLOCKS} attempts to fix it. NOT verified.`);
      continue;
    }
    record.blocks += 1;
    saveState(sessionId, state);
    process.stderr.write(
      [
        `Verify gate: \`${failure.command}\` in ${where} ${what} (attempt ${record.blocks} of ${MAX_BLOCKS}).`,
        "This session changed files in that app, so fix the failure before finishing.",
        "If the failure has nothing to do with your change and was already there, don't paper over it: say so plainly in your reply, with the failing output.",
        "",
        `--- last lines of output ---`,
        tail(failure.result.output),
        "",
      ].join("\n"),
    );
    return 2;
  }

  saveState(sessionId, state);
  if (notes.length) process.stdout.write(JSON.stringify({ systemMessage: `Verify gate. ${notes.join(" · ")}` }));
  return 0;
}

process.exit(main());
