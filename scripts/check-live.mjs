#!/usr/bin/env node
/**
 * Proves the live site is serving what this checkout says, by comparing
 * SITE_URL/status.json with data/news.json. Waits up to 10 minutes for the deploy.
 * Exits 1 if it never shows up, or if the news itself wasn't refreshed today.
 */
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const site = (process.env.SITE_URL || "").replace(/\/$/, "");
if (!site) {
  console.error("[live] SITE_URL is not set");
  process.exit(1);
}
const waitMs = Number(process.env.LIVE_WAIT_MS ?? 600_000);
const { updatedAt } = JSON.parse(await readFile(resolve(root, "data/news.json"), "utf8"));

const deadline = Date.now() + waitMs;
let seen = "nothing";
for (;;) {
  try {
    const res = await fetch(`${site}/status.json?t=${Date.now()}`, { headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(15_000) });
    seen = res.ok ? ((await res.json()).updatedAt ?? "no date") : `HTTP ${res.status}`;
  } catch (err) {
    seen = err.message;
  }
  if (seen === updatedAt) break;
  if (Date.now() > deadline) {
    console.error(`[live] ${site} still shows ${seen}; expected ${updatedAt}. The deploy probably failed: check the hosting dashboard.`);
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, Math.min(15_000, Math.max(0, deadline - Date.now()) + 50)));
}
console.log(`[live] ${site} is showing ${updatedAt}`);

const ageHours = (Date.now() - Date.parse(updatedAt)) / 3_600_000;
if (ageHours > 24) {
  console.error(`[live] the news is ${Math.round(ageHours)} hours old: today's refresh didn't run. See the "Update news" step.`);
  process.exit(1);
}
