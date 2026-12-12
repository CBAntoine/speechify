import fs from "node:fs";
import path from "node:path";
import { cleanFixes, tokens } from "../lib/transcript.ts";
import type { WordFix } from "../lib/types.ts";
import { jobDir, WORKSPACE } from "./paths.ts";

// Words you taught it. A fix you make in one short (a misheard name, a game,
// slang) is remembered in workspace/words.json and applied to every
// transcript from then on, so the same mistake never needs fixing twice.
// Fixes made for one job only live in that job's fixes.json.

export interface LearnedFix extends WordFix {
  /** When you taught it. */
  at: number;
}

const file = () => path.join(WORKSPACE, "words.json");
const key = (from: string) => tokens(from).join(" ");

function write(target: string, data: unknown) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, target);
}

export function learnedFixes(): LearnedFix[] {
  try {
    const data = JSON.parse(fs.readFileSync(file(), "utf8")) as { fixes?: LearnedFix[] };
    return Array.isArray(data.fixes) ? data.fixes.filter((f) => f && typeof f.from === "string" && typeof f.to === "string") : [];
  } catch {
    return [];
  }
}

/** Remember fixes for every transcript from now on. A new fix for the same words replaces the old one. */
export function learnFixes(fixes: WordFix[]): LearnedFix[] {
  const clean = cleanFixes(fixes);
  if (!clean.length) return learnedFixes();
  const now = Date.now();
  const byKey = new Map(learnedFixes().map((f) => [key(f.from), f]));
  for (const f of clean) byKey.set(key(f.from), { ...f, at: now });
  const all = [...byKey.values()].sort((a, b) => b.at - a.at).slice(0, 500);
  write(file(), { fixes: all });
  return all;
}

export function forgetFix(from: string): boolean {
  const all = learnedFixes();
  const left = all.filter((f) => key(f.from) !== key(from));
  if (left.length === all.length) return false;
  write(file(), { fixes: left });
  return true;
}

/** Fixes made in one job, whether or not you asked to remember them. */
export function jobFixes(jobId: string): WordFix[] {
  try {
    return cleanFixes(JSON.parse(fs.readFileSync(path.join(jobDir(jobId), "fixes.json"), "utf8")));
  } catch {
    return [];
  }
}

export function addJobFixes(jobId: string, fixes: WordFix[]): WordFix[] {
  const byKey = new Map(jobFixes(jobId).map((f) => [key(f.from), f]));
  for (const f of cleanFixes(fixes)) byKey.set(key(f.from), f);
  const all = [...byKey.values()];
  write(path.join(jobDir(jobId), "fixes.json"), all);
  return all;
}

/** Everything to apply to a job's transcript: its own fixes first (they win), then what you taught it. */
export function fixesFor(jobId: string): WordFix[] {
  return [...jobFixes(jobId), ...learnedFixes()];
}
