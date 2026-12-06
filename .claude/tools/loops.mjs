#!/usr/bin/env node
// Writes OPEN-LOOPS.md: work that exists in this repository but hasn't landed on the default
// branch, and checks that are failing there. Run it with `node .claude/tools/loops.mjs`
// (the /loops skill does). It reads GitHub through the `gh` command and changes nothing
// except that one file. `--print` writes the report to the terminal instead.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
// Files many branches touch that don't say which app a branch is about.
const SHARED = new Set(["README.md", ".gitignore", "tsconfig.json", "package.json", "package-lock.json", ".github", ".claude", "AGENTS.md", "CLAUDE.md", "OPEN-LOOPS.md"]);

function gh(endpoint) {
  const out = execFileSync("gh", ["api", endpoint], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  return JSON.parse(out);
}

function ghAll(endpoint) {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const batch = gh(`${endpoint}${endpoint.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all;
}

function slug() {
  const url = execFileSync("git", ["remote", "get-url", "origin"], { cwd: root, encoding: "utf8" }).trim();
  const match = /([^/:]+)\/([^/]+?)(?:\.git)?$/.exec(url);
  if (!match) throw new Error(`Can't tell the GitHub repository from the remote "${url}".`);
  return `${match[1]}/${match[2]}`;
}

const cell = (text) => String(text ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function build({ repo, defaultBranch, defaultTop, branches, pulls, statuses, runs, today }) {
  const prFor = new Map(pulls.map((pr) => [pr.head, pr]));
  const live = branches.filter((b) => b.ahead > 0);
  const empty = branches.filter((b) => b.ahead === 0);
  const here = [];
  const only = [];
  for (const b of live) {
    const named = b.tops.filter((top) => !SHARED.has(top));
    const newFolders = named.filter((top) => !defaultTop.has(top));
    const existing = named.filter((top) => defaultTop.has(top));
    const row = { ...b, pr: prFor.get(b.name), what: (named.length ? named : b.tops).join(", ") };
    if (newFolders.length) only.push({ ...row, what: newFolders.join(", ") });
    if (existing.length || !newFolders.length) here.push({ ...row, what: (existing.length ? existing : b.tops).join(", ") });
  }
  const byDate = (a, b) => (a.last < b.last ? 1 : -1);
  here.sort(byDate);
  only.sort(byDate);

  const failing = [
    ...statuses.filter((s) => s.state === "failure" || s.state === "error").map((s) => ({ name: s.context, detail: s.description })),
    ...runs.filter((r) => r.conclusion === "failure" || r.conclusion === "timed_out").map((r) => ({ name: `GitHub Actions: ${r.name}`, detail: `run ${r.id} on ${r.date}` })),
  ];

  const commits = live.reduce((sum, b) => sum + b.ahead, 0);
  const onlyFolders = new Set(only.flatMap((b) => b.what.split(", ")));
  const summary = [
    live.length ? `${plural(live.length, "branch", "branches")} hold${live.length === 1 ? "s" : ""} ${plural(commits, "commit")} that ${commits === 1 ? "is" : "are"} not on the default branch` : "every branch is landed",
    onlyFolders.size ? `${plural(onlyFolders.size, "app folder")} exist${onlyFolders.size === 1 ? "s" : ""} only on a branch` : null,
    pulls.length ? `${plural(pulls.length, "pull request")} ${pulls.length === 1 ? "is" : "are"} open` : null,
    failing.length ? `${plural(failing.length, "check")} ${failing.length === 1 ? "is" : "are"} failing on the default branch` : "nothing is failing on the default branch",
  ]
    .filter(Boolean)
    .join("; ");

  const out = [];
  out.push("# Open loops", "");
  out.push(`Generated ${today} by \`node .claude/tools/loops.mjs\` for ${repo}. The /loops skill refreshes it; don't edit it by hand.`, "");
  out.push(`Summary: ${summary.charAt(0).toUpperCase()}${summary.slice(1)}.`, "");
  if (/^(ccr-|claude\/)/.test(defaultBranch)) {
    out.push(`The default branch is \`${defaultBranch}\`, a branch one session made. Scheduled workflows and deploys follow the default branch, so it works, but renaming it to \`main\` (GitHub: Settings → Branches) makes it harder to delete by accident. Check each deploy's production branch setting before renaming.`, "");
  }

  out.push(`## Failing on the default branch`, "");
  if (failing.length) {
    out.push("| check | detail |", "| --- | --- |");
    for (const f of failing) out.push(`| ${cell(f.name)} | ${cell(f.detail)} |`);
  } else {
    out.push("Nothing.");
  }
  out.push("");

  const table = (rows, first) => {
    out.push(`| ${first} | branch | not landed | behind | last commit | pull request |`, "| --- | --- | --- | --- | --- | --- |");
    for (const b of rows) {
      out.push(`| ${cell(b.what)} | \`${b.name}\` | ${plural(b.ahead, "commit")} | ${b.behind} | ${b.last}: ${cell(b.message)} | ${b.pr ? `#${b.pr.number}` : "none"} |`);
    }
    out.push("");
  };

  out.push("## Newer work for apps that are already here", "");
  if (here.length) {
    out.push("Each of these branches has commits the default branch doesn't. Start from the branch, or land it first with `/land <branch>`, before changing that app. Otherwise the two copies drift further apart.", "");
    table(here, "app");
  } else {
    out.push("None.", "");
  }

  out.push("## Apps that exist only on a branch", "");
  if (only.length) {
    out.push("These folders are not on the default branch at all, so a new session can't see them.", "");
    table(only, "folder");
  } else {
    out.push("None.", "");
  }

  out.push("## Branches with nothing left to land", "");
  out.push(empty.length ? `Everything on these is already on the default branch, so they can be deleted: ${empty.map((b) => `\`${b.name}\``).join(", ")}.` : "None.", "");
  return `${out.join("\n")}`;
}

function collect() {
  const repo = slug();
  const defaultBranch = gh(`repos/${repo}`).default_branch;
  const defaultTop = new Set(gh(`repos/${repo}/contents?ref=${encodeURIComponent(defaultBranch)}`).map((entry) => entry.name));
  const pulls = ghAll(`repos/${repo}/pulls?state=open`).map((pr) => ({ number: pr.number, head: pr.head.ref, title: pr.title }));
  const branches = [];
  for (const { name } of ghAll(`repos/${repo}/branches`)) {
    if (name === defaultBranch) continue;
    const cmp = gh(`repos/${repo}/compare/${encodeURIComponent(defaultBranch)}...${encodeURIComponent(name)}`);
    const lastCommit = cmp.commits[cmp.commits.length - 1];
    branches.push({
      name,
      ahead: cmp.ahead_by,
      behind: cmp.behind_by,
      tops: [...new Set((cmp.files || []).map((file) => file.filename.split("/")[0]))],
      last: lastCommit ? lastCommit.commit.committer.date.slice(0, 10) : "",
      message: lastCommit ? lastCommit.commit.message.split("\n")[0].slice(0, 90) : "",
    });
  }
  const statuses = gh(`repos/${repo}/commits/${encodeURIComponent(defaultBranch)}/status`).statuses || [];
  const seen = new Set();
  const runs = [];
  for (const run of gh(`repos/${repo}/actions/runs?branch=${encodeURIComponent(defaultBranch)}&per_page=50`).workflow_runs || []) {
    if (seen.has(run.name) || run.status !== "completed") continue;
    seen.add(run.name);
    runs.push({ name: run.name, conclusion: run.conclusion, id: run.id, date: run.created_at.slice(0, 10) });
  }
  return { repo, defaultBranch, defaultTop, branches, pulls, statuses, runs, today: new Date().toISOString().slice(0, 10) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let report;
  try {
    report = build(collect());
  } catch (error) {
    const detail = (error.stderr && String(error.stderr).trim()) || error.message;
    console.error(`Couldn't read GitHub, so OPEN-LOOPS.md was left as it is.\n${detail}`);
    process.exit(1);
  }
  if (process.argv.includes("--print")) {
    process.stdout.write(report);
  } else {
    fs.writeFileSync(path.join(root, "OPEN-LOOPS.md"), report);
    console.log(/^Summary: .+$/m.exec(report)[0]);
  }
}
