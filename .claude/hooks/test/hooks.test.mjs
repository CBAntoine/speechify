// Tests for the hooks. Run with: node --test .claude/hooks/test/*.test.mjs
// Each test builds a throwaway git repository and runs the real hook script against it.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { isSecretFile, looksFake, scanDiff, scanLine } from "../secret-guard.mjs";
import { build } from "../../tools/loops.mjs";

const hooks = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const random = (n) => crypto.randomBytes(n).toString("hex");
// Built at run time so this file never holds anything shaped like a real key.
const anthropicKey = () => ["sk", "ant", "api03", random(24)].join("-");
const elevenKey = () => `sk_${random(24)}`;

function makeRepo(apps) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hooks-test-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  git("config", "commit.gpgsign", "false");
  fs.mkdirSync(path.join(dir, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".claude", "apps.json"), JSON.stringify({ apps }));
  fs.mkdirSync(path.join(dir, "app"));
  fs.writeFileSync(path.join(dir, "app", "ok.txt"), "yes\n");
  fs.writeFileSync(path.join(dir, "app", "index.js"), "// v1\n");
  git("add", "-A");
  git("commit", "-q", "-m", "start");
  return { dir, git, write: (file, text) => fs.writeFileSync(path.join(dir, file), text) };
}

function runHook(script, repo, input, env = {}) {
  const stateDir = path.join(repo.dir, "..", `${path.basename(repo.dir)}-state`);
  const result = spawnSync("node", [path.join(hooks, script)], {
    cwd: repo.dir,
    input: JSON.stringify({ cwd: repo.dir, session_id: "s1", ...input }),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: repo.dir, CLAUDE_GATE_STATE_DIR: stateDir, ...env },
  });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

// The check passes only while app/ok.txt says "yes".
const APPS = [{ name: "app", dir: "app", checks: ["grep -q yes ok.txt"] }];

test("gate: a turn that changed nothing passes without running anything", () => {
  const repo = makeRepo(APPS);
  runHook("session-start.mjs", repo, {});
  const result = runHook("verify-gate.mjs", repo, { prompt_id: "p1" });
  assert.equal(result.code, 0);
  assert.equal(result.out, "");
});

test("gate: a failing check sends Claude back, a fix passes, and a passed state isn't re-run", () => {
  const repo = makeRepo(APPS);
  runHook("session-start.mjs", repo, {});
  repo.write("app/index.js", "// v2\n");
  repo.write("app/ok.txt", "no\n");
  const failed = runHook("verify-gate.mjs", repo, { prompt_id: "p1" });
  assert.equal(failed.code, 2);
  assert.match(failed.err, /grep -q yes ok\.txt/);
  assert.match(failed.err, /attempt 1 of 3/);

  repo.write("app/ok.txt", "yes\n");
  const passed = runHook("verify-gate.mjs", repo, { prompt_id: "p1" });
  assert.equal(passed.code, 0);
  assert.match(JSON.parse(passed.out).systemMessage, /app: passed/);

  const again = runHook("verify-gate.mjs", repo, { prompt_id: "p1" });
  assert.equal(again.code, 0);
  assert.equal(again.out, "");
});

test("gate: it stops sending Claude back after three attempts and says the work is unverified", () => {
  const repo = makeRepo(APPS);
  runHook("session-start.mjs", repo, {});
  repo.write("app/ok.txt", "no\n");
  repo.write("app/index.js", "// broken\n");
  for (let attempt = 1; attempt <= 3; attempt++) {
    assert.equal(runHook("verify-gate.mjs", repo, { prompt_id: "p1" }).code, 2, `attempt ${attempt}`);
  }
  const fourth = runHook("verify-gate.mjs", repo, { prompt_id: "p1" });
  assert.equal(fourth.code, 0);
  assert.match(JSON.parse(fourth.out).systemMessage, /NOT verified/);

  // A new request from the person gets its own three attempts.
  assert.equal(runHook("verify-gate.mjs", repo, { prompt_id: "p2" }).code, 2);
});

test("gate: work the session already committed is still checked", () => {
  const repo = makeRepo(APPS);
  runHook("session-start.mjs", repo, {});
  repo.write("app/ok.txt", "no\n");
  repo.write("app/index.js", "// v2\n");
  repo.git("add", "-A");
  repo.git("commit", "-q", "-m", "break it");
  assert.equal(runHook("verify-gate.mjs", repo, { prompt_id: "p1" }).code, 2);
});

test("gate: documentation changes and files outside every app run nothing", () => {
  const repo = makeRepo(APPS);
  runHook("session-start.mjs", repo, {});
  repo.write("app/ok.txt", "no\n"); // .txt is inert, so this alone must not trigger the check
  repo.write("app/README.md", "# notes\n");
  repo.write("elsewhere.js", "1\n");
  const result = runHook("verify-gate.mjs", repo, { prompt_id: "p1" });
  assert.equal(result.code, 0);
  assert.equal(result.out, "");
});

test("gate: CLAUDE_GATE=off skips it", () => {
  const repo = makeRepo(APPS);
  repo.write("app/ok.txt", "no\n");
  repo.write("app/index.js", "// v2\n");
  assert.equal(runHook("verify-gate.mjs", repo, {}, { CLAUDE_GATE: "off" }).code, 0);
});

test("gate: a nested app's files belong to it, not to the app at the root", () => {
  const repo = makeRepo([
    { name: "site", dir: ".", paths: ["src/", "package.json"], checks: ["exit 1"] },
    { name: "app", dir: "app", checks: ["grep -q yes ok.txt"] },
  ]);
  runHook("session-start.mjs", repo, {});
  repo.write("app/index.js", "// v2\n");
  const result = runHook("verify-gate.mjs", repo, { prompt_id: "p1" });
  assert.equal(result.code, 0);
  assert.match(JSON.parse(result.out).systemMessage, /app: passed/);
});

test("guard: finds real-looking keys and ignores stand-ins", () => {
  assert.equal(scanLine(`const key = "${anthropicKey()}";`)[0].kind, "Anthropic API key");
  assert.equal(scanLine(`ELEVENLABS_API_KEY=${elevenKey()}`)[0].kind, "ElevenLabs API key");
  assert.equal(scanLine(["-----BEGIN", "OPENSSH", "PRIVATE", "KEY-----"].join(" "))[0].kind, "Private key");
  assert.deepEqual(scanLine("ANTHROPIC_API_KEY=sk-ant-your-key-here-your-key-here-xx"), []);
  assert.deepEqual(scanLine(`const fake = "${anthropicKey()}"; // secret-guard:allow`), []);
  assert.deepEqual(scanLine("const sk_user_profile_settings_default_value = 1;"), []);
  assert.ok(looksFake("sk-ant-aaaaaaaaaaaaaaaaaaaaaaaaaaaa"));
});

test("guard: never prints the secret itself", () => {
  const key = anthropicKey();
  const [finding] = scanLine(`x = "${key}"`);
  assert.ok(!finding.shown.includes(key.slice(10)));
});

test("guard: reads only added lines of a diff and reports where they are", () => {
  const key = anthropicKey();
  const diff = ["diff --git a/src/a.ts b/src/a.ts", "--- a/src/a.ts", "+++ b/src/a.ts", "@@ -3,0 +4,2 @@", "+const fine = 1;", `+const key = "${key}";`, `-const old = "${anthropicKey()}";`].join("\n");
  const findings = scanDiff(diff);
  assert.equal(findings.length, 1);
  assert.deepEqual([findings[0].file, findings[0].line], ["src/a.ts", 5]);
});

test("guard: knows a secrets file from an example file", () => {
  assert.ok(isSecretFile(".env"));
  assert.ok(isSecretFile("rainmaker/.env.local"));
  assert.ok(isSecretFile("pilot/release.keystore"));
  assert.ok(!isSecretFile(".env.example"));
  assert.ok(!isSecretFile("src/env.ts"));
});

test("guard: blocks a commit that would publish a key, and lets a clean one through", () => {
  const repo = makeRepo(APPS);
  const commit = { tool_name: "Bash", tool_input: { command: 'git add -A && git commit -m "x"' } };
  repo.write("app/index.js", "// harmless\n");
  assert.equal(runHook("secret-guard.mjs", repo, commit).code, 0);

  repo.write("app/config.js", `export const key = "${anthropicKey()}";\n`);
  const blocked = runHook("secret-guard.mjs", repo, commit);
  assert.equal(blocked.code, 2);
  assert.match(blocked.err, /app\/config\.js:1\s+Anthropic API key/);
});

test("guard: blocks a new .env file, and ignores commands that aren't a commit or push", () => {
  const repo = makeRepo(APPS);
  repo.write(".env", "PORT=3000\n");
  const commit = runHook("secret-guard.mjs", repo, { tool_input: { command: "git commit -am wip" } });
  assert.equal(commit.code, 2);
  assert.match(commit.err, /\.env\s+a secrets file/);
  assert.equal(runHook("secret-guard.mjs", repo, { tool_input: { command: "npm test" } }).code, 0);
  assert.equal(runHook("secret-guard.mjs", repo, { tool_input: { command: "git status" } }).code, 0);
});

test("session start: records where the session began and reports the branch", () => {
  const repo = makeRepo(APPS);
  repo.write("OPEN-LOOPS.md", "# Open loops\n\nGenerated 2026-01-02 by x.\n\nSummary: 2 branches hold 5 commits.\n");
  const result = runHook("session-start.mjs", repo, {});
  assert.equal(result.code, 0);
  assert.match(result.out, /On branch main/);
  assert.match(result.out, /Open loops as of 2026-01-02: 2 branches hold 5 commits\./);
});

test("loops: sorts branches into newer work, branch-only apps and finished branches", () => {
  const report = build({
    repo: "me/repo",
    defaultBranch: "main",
    defaultTop: new Set(["rainmaker", "README.md"]),
    today: "2026-01-02",
    pulls: [{ number: 4, head: "b-new", title: "Add Bulwark" }],
    statuses: [{ context: "Vercel – site", state: "failure", description: "Deployment has failed" }],
    runs: [{ name: "Android", conclusion: "success", id: 1, date: "2026-01-01" }],
    branches: [
      { name: "b-rain", ahead: 3, behind: 1, tops: ["rainmaker", "README.md"], last: "2026-01-01", message: "More rain" },
      { name: "b-new", ahead: 2, behind: 9, tops: ["bulwark", "README.md"], last: "2025-12-01", message: "Add Bulwark" },
      { name: "b-done", ahead: 0, behind: 4, tops: [], last: "", message: "" },
    ],
  });
  assert.match(report, /Summary: 2 branches hold 5 commits that are not on the default branch; 1 app folder exists only on a branch; 1 pull request is open; 1 check is failing/);
  assert.match(report, /\| rainmaker \| `b-rain` \| 3 commits \| 1 \|/);
  assert.match(report, /\| bulwark \| `b-new` \| 2 commits \| 9 \| .* \| #4 \|/);
  assert.match(report, /can be deleted: `b-done`/);
  assert.doesNotMatch(report, /\| bulwark \| `b-rain`/);
});
