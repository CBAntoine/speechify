// Shared helpers for the hooks in this folder. No dependencies.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** The hook's JSON input, or {} when there is none (run by hand). */
export function readInput() {
  try {
    if (process.stdin.isTTY) return {};
    const text = fs.readFileSync(0, "utf8");
    return text.trim() ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

/** Runs git and returns stdout, or null when the command fails. */
export function git(cwd, args, opts = {}) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024,
      ...opts,
    });
  } catch {
    return null;
  }
}

export function repoRoot(input = {}) {
  const from = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const top = git(from, ["rev-parse", "--show-toplevel"]);
  return top ? top.trim() : null;
}

/** Where a session's hook state lives. Outside the repo, so it is never committed. */
export function stateFile(sessionId) {
  const base = process.env.CLAUDE_GATE_STATE_DIR || path.join(os.tmpdir(), "claude-gate");
  const safe = String(sessionId || "no-session").replace(/[^A-Za-z0-9_-]/g, "_");
  return path.join(base, `${safe}.json`);
}

export function loadState(sessionId) {
  try {
    return JSON.parse(fs.readFileSync(stateFile(sessionId), "utf8"));
  } catch {
    return {};
  }
}

export function saveState(sessionId, state) {
  const file = stateFile(sessionId);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state));
  } catch {
    // A hook that cannot save its state still does its job this once.
  }
}

/** The remote's default branch as "origin/<name>", or null when it can't be told. */
export function defaultRef(root) {
  const head = git(root, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
  if (head && head.trim()) return head.trim();
  for (const name of ["origin/main", "origin/master"]) {
    if (git(root, ["rev-parse", "--verify", "--quiet", name])) return name;
  }
  return null;
}

export function loadApps(root) {
  try {
    const { apps } = JSON.parse(fs.readFileSync(path.join(root, ".claude", "apps.json"), "utf8"));
    return (apps || []).map((app) => ({
      ...app,
      paths: app.paths && app.paths.length ? app.paths : [`${app.dir.replace(/\/+$/, "")}/`],
      checks: app.checks || [],
    }));
  } catch {
    return [];
  }
}
