#!/usr/bin/env node
// PreToolUse hook for Bash: this repository is public, so stop a `git commit` or `git push`
// that would publish a key or a secrets file.
//
// It reads only what is about to go out: lines added since HEAD plus new files (for a
// commit), or lines added since the default branch (for a push). A finding blocks the
// command (exit code 2) and tells Claude where it is, without printing the secret.
//
// A line that is a deliberate fake (a test fixture) can carry the comment
// `secret-guard:allow` to pass.
import fs from "node:fs";
import path from "node:path";
import { git, readInput, defaultRef } from "./lib.mjs";

const MAX_SCAN_BYTES = 8 * 1024 * 1024;

export const PATTERNS = [
  ["Anthropic API key", /sk-ant-[A-Za-z0-9_-]{24,}/g],
  ["OpenAI API key", /\bsk-(?!ant-)(?:proj-|svcacct-)?[A-Za-z0-9_-]{40,}/g],
  ["Stripe live key", /(?:sk|rk)_live_[A-Za-z0-9]{16,}/g],
  ["Stripe webhook secret", /whsec_[A-Za-z0-9]{24,}/g],
  ["ElevenLabs API key", /\bsk_[a-f0-9]{40,}\b/g],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/g],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ["Resend API key", /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}\b/g],
  ["xAI API key", /\bxai-[A-Za-z0-9]{40,}\b/g],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{16,}/g],
  ["AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ["Twilio auth key", /\bSK[0-9a-f]{32}\b/g],
  ["Private key", /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g],
];

const SECRET_FILES = [
  /(^|\/)\.env(\.[^/]*)?$/,
  /\.(pem|p12|pfx|jks|keystore)$/i,
  /(^|\/)id_(rsa|ed25519|ecdsa)$/,
  /(^|\/)service-account[^/]*\.json$/i,
];
const SECRET_FILE_OK = /(^|\/)\.env\.(example|sample|template|defaults)$/;
const SKIP_CONTENT = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$|\.(min\.js|map|png|jpe?g|gif|webp|ico|mp4|mp3|wav|woff2?|pbf|apk|zip)$/i;

/** True when a match is plainly a stand-in rather than a real credential. */
export function looksFake(value) {
  if (/(example|placeholder|your[_-]?(api[_-]?)?key|redacted|dummy|fake|sample|xxxx|0000|1234|abcd)/i.test(value)) return true;
  const body = value.replace(/^[A-Za-z]+[-_]/, "");
  return new Set(body).size < 8;
}

/** Findings in one line of text: [{ kind, shown }]. */
export function scanLine(line) {
  if (line.includes("secret-guard:allow")) return [];
  const found = [];
  for (const [kind, pattern] of PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of line.matchAll(pattern)) {
      if (kind !== "Private key" && looksFake(match[0])) continue;
      found.push({ kind, shown: `${match[0].slice(0, 7)}…` });
    }
  }
  return found;
}

export function isSecretFile(file) {
  return !SECRET_FILE_OK.test(file) && SECRET_FILES.some((pattern) => pattern.test(file));
}

/** Findings in a unified diff's added lines: [{ file, line, kind, shown }]. */
export function scanDiff(diff) {
  const findings = [];
  let file = null;
  let lineNumber = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) {
      file = line.startsWith("+++ b/") ? line.slice(6) : null;
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(line);
    if (hunk) {
      lineNumber = Number(hunk[1]);
      continue;
    }
    if (!file || !line.startsWith("+")) {
      if (line.startsWith(" ")) lineNumber++;
      continue;
    }
    if (!SKIP_CONTENT.test(file)) {
      for (const finding of scanLine(line.slice(1))) findings.push({ file, line: lineNumber, ...finding });
    }
    lineNumber++;
  }
  return findings;
}

/** Where a `cd <dir> &&` or `git -C <dir>` at the start of the command points. */
function commandDir(command, cwd) {
  const cd = /^\s*cd\s+("([^"]+)"|'([^']+)'|(\S+))\s*(?:&&|;)/.exec(command);
  const dashC = /\bgit\s+-C\s+("([^"]+)"|'([^']+)'|(\S+))/.exec(command);
  const hit = cd || dashC;
  if (!hit) return cwd;
  const dir = hit[2] || hit[3] || hit[4];
  return path.resolve(cwd, dir.replace(/^~(?=\/|$)/, process.env.HOME || "~"));
}

function main() {
  const input = readInput();
  const command = (input.tool_input && input.tool_input.command) || "";
  const commits = /\bgit\b[^\n;|&]*\bcommit\b/.test(command);
  const pushes = /\bgit\b[^\n;|&]*\bpush\b/.test(command);
  if (!commits && !pushes) return 0;

  const cwd = commandDir(command, input.cwd || process.cwd());
  const top = git(cwd, ["rev-parse", "--show-toplevel"]);
  if (!top) return 0;
  const root = top.trim();

  const findings = [];
  const badFiles = new Set();

  if (commits) {
    const diff = git(root, ["diff", "HEAD", "--unified=0", "--no-color", "--no-ext-diff"]) || "";
    if (diff.length <= MAX_SCAN_BYTES) findings.push(...scanDiff(diff));
    const added = git(root, ["diff", "HEAD", "--name-only", "--diff-filter=A", "-z"]) || "";
    const untracked = git(root, ["ls-files", "--others", "--exclude-standard", "-z"]) || "";
    for (const file of added.split("\0")) if (file && isSecretFile(file)) badFiles.add(file);
    for (const file of untracked.split("\0")) {
      if (!file) continue;
      if (isSecretFile(file)) badFiles.add(file);
      if (SKIP_CONTENT.test(file)) continue;
      try {
        const full = path.join(root, file);
        if (fs.statSync(full).size > MAX_SCAN_BYTES) continue;
        const lines = fs.readFileSync(full, "utf8").split("\n");
        lines.forEach((text, index) => {
          for (const finding of scanLine(text)) findings.push({ file, line: index + 1, ...finding });
        });
      } catch {
        // Unreadable or gone: nothing to scan.
      }
    }
  }

  if (pushes) {
    const ref = defaultRef(root);
    const base = ref && git(root, ["merge-base", "HEAD", ref]);
    if (base) {
      const range = [base.trim(), "HEAD"];
      const diff = git(root, ["diff", ...range, "--unified=0", "--no-color", "--no-ext-diff"]) || "";
      if (diff.length <= MAX_SCAN_BYTES) findings.push(...scanDiff(diff));
      const added = git(root, ["diff", ...range, "--name-only", "--diff-filter=A", "-z"]) || "";
      for (const file of added.split("\0")) if (file && isSecretFile(file)) badFiles.add(file);
    }
  }

  if (!findings.length && !badFiles.size) return 0;

  const seen = new Set();
  const lines = [];
  for (const finding of findings) {
    const key = `${finding.file}:${finding.line}:${finding.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(`  ${finding.file}:${finding.line}  ${finding.kind} (${finding.shown})`);
  }
  for (const file of badFiles) lines.push(`  ${file}  a secrets file`);
  process.stderr.write(
    [
      "Secret guard: this would publish a credential, so the command was stopped.",
      ...lines.slice(0, 20),
      lines.length > 20 ? `  …and ${lines.length - 20} more` : null,
      "",
      "Take the value out of the code (read it from an environment variable, keep the file in .gitignore) and tell the person which key it was, because a key that was ever written to a file here should be replaced.",
      "If it is already in a pushed commit, say so: removing it from the files does not remove it from history.",
      "A deliberate fake in a test can carry the comment `secret-guard:allow` on its line.",
      "",
    ]
      .filter((line) => line !== null)
      .join("\n"),
  );
  return 2;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(main());
