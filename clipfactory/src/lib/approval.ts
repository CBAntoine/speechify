import { PLATFORM_NAME, type Account, type Campaign, type PostRecord } from "./biz.ts";
import type { JobOptions, Short } from "./types.ts";

// "Will it pass?": a campaign post checked against the campaign's rules before
// it goes out, the way a campaign reviewer checks a submission. A post that
// would be rejected costs an upload slot and earns nothing, so the autopilot
// holds it back and says why; warnings are shown but don't stop it.
// Pure: the server, the dashboard and the MCP tool all use this.

export type CheckLevel = "fail" | "warn";

export interface Problem {
  level: CheckLevel;
  /** Which rule: "open", "platform", "length", "caption", "disclosure", "watermark", "creator", "reuse", "duplicate", "account", "render", "qa", "window". */
  rule: string;
  text: string;
}

export interface Verdict {
  /** No problem that gets a submission rejected. */
  pass: boolean;
  problems: Problem[];
}

export interface CheckInput {
  post: Pick<PostRecord, "id" | "platform" | "accountId" | "caption" | "jobId" | "shortId" | "creatorId" | "campaignId" | "status" | "at">;
  campaign?: Campaign;
  /** The short as it is now (missing: deleted). */
  short?: Pick<Short, "duration" | "status" | "file" | "qa" | "error">;
  /** The job's on-screen extras. */
  options?: Pick<JobOptions, "watermark" | "disclosure">;
  account?: Pick<Account, "name" | "error">;
  accountReady?: boolean;
  /** Every post, to catch the same short sent twice, or to two campaigns. */
  posts: Pick<PostRecord, "id" | "jobId" | "shortId" | "campaignId" | "platform" | "status">[];
  now: number;
}

const has = (text: string, needle: string) => text.toLowerCase().includes(needle.trim().toLowerCase());
const tag = (h: string) => `#${h.replace(/^#+/, "")}`;
const at = (h: string) => (h.startsWith("@") ? h : `@${h}`);
/** Lengths are measured from the rendered file; allow for a frame or two. */
const SLACK = 0.25;

export function checkPost(i: CheckInput): Verdict {
  const k = i.campaign;
  const out: Problem[] = [];
  const fail = (rule: string, text: string) => out.push({ level: "fail", rule, text });
  const warn = (rule: string, text: string) => out.push({ level: "warn", rule, text });
  const p = i.post;

  // The account and the file: without these nothing goes out, campaign or not.
  if (!i.account) fail("account", "The account was removed");
  else if (i.account.error) fail("account", `${i.account.name}: ${i.account.error}`);
  else if (i.accountReady === false) fail("account", `${i.account.name} isn't connected`);
  if (!i.short) fail("render", "The short was deleted");
  else if (i.short.status === "failed") fail("render", `The short didn't render${i.short.error ? `: ${i.short.error}` : ""}`);
  else if (i.short.status === "queued" || i.short.status === "rendering") warn("render", "Rendering again after an edit; it goes out once that's done");
  else if (!i.short.file) fail("render", "The short has no video file");
  if (i.short?.qa && !i.short.qa.ok) warn("qa", `Quality check: ${i.short.qa.notes.join("; ")}`);

  if (!k) {
    if (p.campaignId) fail("open", "Its campaign was removed");
    return verdict(out);
  }
  const r = k.rules;

  // The campaign has to be running, joined and paying.
  if (k.joined === false) fail("open", `You haven't joined ${k.name} yet`);
  if (k.status !== "active") fail("open", `${k.name} is ${k.status}`);
  if (k.budgetLeft !== undefined && k.budgetLeft <= 0) fail("open", `${k.name}'s budget is used up`);
  else if (k.budgetLeft !== undefined && k.budgetLeft < Math.max(25, k.ratePer1k * 10)) warn("open", `Only $${Math.round(k.budgetLeft)} left in ${k.name}'s budget; it can run out before this pays`);
  const ends = k.endsAt ? Date.parse(k.endsAt) : NaN;
  const goesOut = Date.parse(p.at);
  if (Number.isFinite(ends)) {
    const when = Number.isFinite(goesOut) ? Math.max(goesOut, i.now) : i.now;
    if (ends <= when) fail("open", `${k.name} ends before this goes out`);
    else if (ends - when < 48 * 3600_000) warn("open", `${k.name} ends within ${Math.max(1, Math.round((ends - when) / 3600_000))} h of posting: little time to collect views`);
  }

  // Where and how long.
  if (r.platforms?.length && !r.platforms.includes(p.platform)) fail("platform", `${k.name} doesn't pay for ${PLATFORM_NAME[p.platform]} (only ${r.platforms.map((x) => PLATFORM_NAME[x]).join(", ")})`);
  const len = i.short?.duration;
  if (len !== undefined) {
    if (r.minSec !== undefined && len < r.minSec - SLACK) fail("length", `${len.toFixed(1)} s: ${k.name} wants at least ${r.minSec} s`);
    if (r.maxSec !== undefined && len > r.maxSec + SLACK) fail("length", `${len.toFixed(1)} s: ${k.name} wants at most ${r.maxSec} s`);
  }

  // What the caption has to say.
  const cap = p.caption ?? "";
  if (r.requiredText?.trim() && !has(cap, r.requiredText)) fail("caption", `The caption is missing "${r.requiredText.trim()}"`);
  const mentions = (r.mentions ?? []).filter((m) => m.trim()).map(at);
  const missingAt = mentions.filter((m) => !has(cap, m));
  if (missingAt.length) fail("caption", `The caption doesn't tag ${missingAt.join(" ")}`);
  const missingTags = (r.hashtags ?? []).filter((h) => h.trim()).map(tag).filter((h) => !new RegExp(`${h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "iu").test(cap));
  if (missingTags.length) fail("caption", `The caption is missing ${missingTags.join(" ")}`);

  // What has to be in the video itself.
  const o = i.options ?? {};
  if (r.disclosure?.trim() && !(o.disclosure && has(o.disclosure, r.disclosure))) fail("disclosure", `The video doesn't show "${r.disclosure.trim()}" on screen; ${k.name} asks for it in the video`);
  if (r.watermark?.trim() && !(o.watermark && has(o.watermark, r.watermark))) fail("watermark", `The video doesn't carry the watermark "${r.watermark.trim()}"`);

  // Whose clip it is.
  if (k.creatorIds.length) {
    if (!p.creatorId) warn("creator", `Not linked to a creator: check ${k.name} pays for whoever is in it`);
    else if (!k.creatorIds.includes(p.creatorId)) fail("creator", `${k.name} doesn't pay for this creator`);
  }

  // The same clip twice: campaigns reject duplicates and reused clips.
  const live = (x: CheckInput["posts"][number]) => x.id !== p.id && x.jobId === p.jobId && x.shortId === p.shortId && x.status !== "failed";
  if (i.posts.some((x) => live(x) && x.campaignId === p.campaignId && x.platform === p.platform)) fail("duplicate", `This short is already on ${PLATFORM_NAME[p.platform]} for ${k.name}; a second copy is a duplicate`);
  const other = i.posts.find((x) => live(x) && x.campaignId && x.campaignId !== p.campaignId);
  if (other) warn("reuse", "The same short is also posted for another campaign; most campaigns want clips made for them");

  if (k.submitWithinMin) warn("window", `Submit its link within ${k.submitWithinMin} min of posting${Number.isFinite(goesOut) && goesOut > i.now ? ` (it goes out ${new Date(goesOut).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })})` : ""}`);

  return verdict(out);
}

function verdict(problems: Problem[]): Verdict {
  return { pass: !problems.some((x) => x.level === "fail"), problems };
}

/** The first reason it would be rejected, in a line. */
export function rejection(v: Verdict): string | undefined {
  const f = v.problems.filter((x) => x.level === "fail");
  if (!f.length) return undefined;
  return `Would be rejected: ${f[0].text}${f.length > 1 ? ` (+${f.length - 1} more)` : ""}`;
}
