import type { CampaignRules, CampaignSource, Platform } from "../../lib/biz.ts";
import { claudeBrief, claudeEnabled, describeError, type BriefFields } from "../pipeline/claude.ts";

// A campaign from its brief: paste what the campaign page says (Vyro, Content
// Rewards…) and get its terms as a campaign to review. Claude reads it when
// there's a key; otherwise simple patterns pick out the usual numbers.

export interface BriefDraft {
  name: string;
  source: CampaignSource;
  url?: string;
  ratePer1k?: number;
  budget?: number;
  budgetLeft?: number;
  maxPerPost?: number;
  minViews?: number;
  endsAt?: string;
  niche?: string;
  sourceLinks: string[];
  rules: CampaignRules;
  submitWithinMin?: number;
  feePct?: number;
  /** Platforms it pays for that Clip Factory can't post to (X…). */
  otherPlatforms: string[];
}

export function sourceOf(text: string, url?: string): CampaignSource {
  const s = `${url ?? ""} ${text.slice(0, 4000)}`.toLowerCase();
  if (/vyro/.test(s)) return "vyro";
  if (/content ?rewards|contentrewards/.test(s)) return "contentrewards";
  if (/whop\.com/.test(s)) return "whop";
  return "other";
}

/** "$2.5k" → 2500. */
function money(n: string, unit?: string): number {
  const v = Number(n.replace(/,/g, ""));
  const u = (unit ?? "").toLowerCase();
  return u === "k" ? v * 1000 : u === "m" ? v * 1_000_000 : v;
}

const PLATFORM_WORDS: [RegExp, Platform][] = [
  [/\btik ?tok\b/i, "tiktok"],
  [/\b(instagram|reels?|\big\b)/i, "instagram"],
  [/\b(youtube|yt shorts|shorts)\b/i, "youtube"],
];

const CREATOR_LINK = /^https?:\/\/(www\.)?(youtube\.com\/(@|channel\/|c\/)|twitch\.tv\/|kick\.com\/)/i;

/** The usual numbers by pattern, for when Claude isn't available. */
export function briefByRules(text: string, url?: string): BriefDraft {
  const t = text.replace(/ /g, " ");
  const source = sourceOf(t, url);
  const firstLine = t.split(/\n/).map((l) => l.trim()).find((l) => l.length > 2 && !/^https?:/.test(l)) ?? "New campaign";
  const draft: BriefDraft = { name: firstLine.replace(/^#+\s*/, "").slice(0, 100), source, url, sourceLinks: [], rules: {}, otherPlatforms: [] };

  const per1k = /\$\s?(\d+(?:\.\d+)?)\s*(?:\/|per|a|for every)\s*(?:1,?000|1\s?k|k|thousand)\b/i.exec(t) ?? /\$\s?(\d+(?:\.\d+)?)\s*cpm\b/i.exec(t) ?? /\bcpm\D{0,12}\$\s?(\d+(?:\.\d+)?)/i.exec(t);
  const per1m = /\$\s?(\d+(?:\.\d+)?)\s*(?:\/|per|a|for every)\s*(?:1,?000,?000|1\s?m|million)\b/i.exec(t);
  if (per1k) draft.ratePer1k = Number(per1k[1]);
  else if (per1m) draft.ratePer1k = Number(per1m[1]) / 1000;

  const budget = /(?:budget|prize pool|total pool|pool|total rewards?)\D{0,24}\$\s?([\d,]+(?:\.\d+)?)\s*(k|m)?\b/i.exec(t);
  if (budget) draft.budget = money(budget[1], budget[2]);
  const left = /\$\s?([\d,]+(?:\.\d+)?)\s*(k|m)?\s*(?:left|remaining)\b/i.exec(t) ?? /(?:remaining|left)\D{0,20}\$\s?([\d,]+(?:\.\d+)?)\s*(k|m)?\b/i.exec(t);
  if (left) draft.budgetLeft = money(left[1], left[2]);
  const paid = /\$\s?([\d,]+(?:\.\d+)?)\s*(k|m)?\s*(?:of|\/)\s*\$\s?([\d,]+(?:\.\d+)?)\s*(k|m)?\s*(?:paid|used|spent)/i.exec(t);
  if (paid && draft.budgetLeft === undefined) {
    draft.budget ??= money(paid[3], paid[4]);
    draft.budgetLeft = Math.max(0, money(paid[3], paid[4]) - money(paid[1], paid[2]));
  }
  const used = /(\d+(?:\.\d+)?)\s*%\s*(?:of (?:the )?budget )?(?:used|paid out|spent|claimed)/i.exec(t);
  if (used && draft.budget !== undefined && draft.budgetLeft === undefined) draft.budgetLeft = Math.round(draft.budget * (1 - Number(used[1]) / 100));

  // "max $1,000 per clip", or the label first: "Max payout per clip: $500", "Per-clip cap: $1k".
  const cap =
    /(?:max(?:imum)?|cap(?:ped)?(?: at)?|up to)\D{0,20}\$\s?([\d,]+(?:\.\d+)?)\s*(k)?\s*(?:per|\/|a|each)\s*(?:clip|post|video|submission)/i.exec(t) ??
    /(?:max(?:imum)?|cap)\s*(?:payout|earnings?|pay)?\s*(?:per|\/|a|each)\s*(?:clip|post|video|submission)\D{0,12}\$\s?([\d,]+(?:\.\d+)?)\s*(k)?/i.exec(t) ??
    /per[- ](?:clip|post|video|submission)\s*(?:cap|max(?:imum)?|limit)\D{0,12}\$\s?([\d,]+(?:\.\d+)?)\s*(k)?/i.exec(t);
  if (cap) draft.maxPerPost = money(cap[1], cap[2]);
  const minViews = /(?:min(?:imum)?|at least|after)\D{0,12}([\d,.]+)\s*(k|m)?\s*views/i.exec(t);
  if (minViews) draft.minViews = money(minViews[1], minViews[2]);

  const ends = /(?:ends?|deadline|until|through)\D{0,12}(\d{4}-\d{2}-\d{2})/i.exec(t);
  if (ends) draft.endsAt = ends[1];

  const platforms = PLATFORM_WORDS.filter(([re]) => re.test(t)).map(([, p]) => p);
  if (platforms.length) draft.rules.platforms = platforms;
  // X: "Twitter", x.com, or a capital X listed next to other platforms.
  const listsX = t.split(/\n/).some((line) => /\b(tik ?tok|instagram|reels|youtube|shorts)\b/i.test(line) && /(^|[\s,/(:])X(?=$|[\s,./)])/.test(line));
  if (listsX || /\btwitter\b|x\.com\//i.test(t)) draft.otherPlatforms.push("X");

  const range = /(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})\s*(?:s|sec|secs|seconds)\b/i.exec(t);
  if (range) {
    draft.rules.minSec = Number(range[1]);
    draft.rules.maxSec = Number(range[2]);
  } else {
    const under = /(?:under|max(?:imum)?|no longer than|up to)\s*(\d{1,3})\s*(?:s|sec|secs|seconds)\b/i.exec(t);
    if (under) draft.rules.maxSec = Number(under[1]);
  }

  const tags = [...t.matchAll(/(?:^|\s)#([a-z][\w]{1,39})/gi)].map((m) => m[1]);
  const disclosure = tags.find((h) => /^(ad|sponsored|partner)$/i.test(h));
  if (disclosure || /paid partnership|disclos/i.test(t)) draft.rules.disclosure = `#${disclosure ?? "ad"}`;
  const hashtags = [...new Set(tags.filter((h) => h.toLowerCase() !== (disclosure ?? "").toLowerCase()))];
  if (hashtags.length) draft.rules.hashtags = hashtags.slice(0, 15);
  const mentions = [...new Set([...t.matchAll(/(?:^|[\s(])@([a-z0-9_.]{2,30})/gi)].map((m) => `@${m[1].replace(/\.$/, "")}`))];
  if (mentions.length) draft.rules.mentions = mentions.slice(0, 10);

  const within = /submit\w*[^.\n]{0,40}within\s+(\d+)\s*(min|minutes|h|hours?)\b/i.exec(t);
  if (within) draft.submitWithinMin = Number(within[1]) * (/^h/i.test(within[2]) ? 60 : 1);

  draft.sourceLinks = [...new Set([...t.matchAll(/https?:\/\/[^\s)"'<>]+/g)].map((m) => m[0].replace(/[.,;]+$/, "")).filter((u) => CREATOR_LINK.test(u) || /youtube\.com\/watch|youtu\.be\//i.test(u)))].slice(0, 20);
  if (source === "contentrewards") {
    draft.feePct = 10;
    draft.submitWithinMin ??= 30;
  }
  return draft;
}

function fromClaude(b: BriefFields, text: string, url?: string): BriefDraft {
  const pos = (n: number | null) => (n !== null && Number.isFinite(n) && n >= 0 ? n : undefined);
  const platforms = b.platforms.filter((p): p is Platform => p === "youtube" || p === "tiktok" || p === "instagram");
  const source = sourceOf(text, url);
  const draft: BriefDraft = {
    name: b.name.trim().slice(0, 100) || "New campaign",
    source,
    url,
    ratePer1k: pos(b.ratePer1k),
    budget: pos(b.budget),
    budgetLeft: pos(b.budgetLeft),
    maxPerPost: pos(b.maxPerPost),
    minViews: pos(b.minViews),
    endsAt: b.endsAt && /^\d{4}-\d{2}-\d{2}$/.test(b.endsAt) ? b.endsAt : undefined,
    niche: b.niche?.trim().slice(0, 60) || undefined,
    sourceLinks: b.sourceLinks.filter((u) => /^https?:\/\//.test(u)).slice(0, 20),
    rules: {
      platforms: platforms.length ? platforms : undefined,
      requiredText: b.requiredText?.trim() || undefined,
      hashtags: b.hashtags.length ? b.hashtags.map((h) => h.replace(/^#/, "")).slice(0, 15) : undefined,
      mentions: b.mentions.length ? b.mentions.map((m) => (m.startsWith("@") ? m : `@${m}`)).slice(0, 10) : undefined,
      minSec: pos(b.minSec),
      maxSec: pos(b.maxSec),
      disclosure: b.disclosure?.trim() || undefined,
      notes: b.notes.trim().slice(0, 500) || undefined,
    },
    submitWithinMin: pos(b.submitWithinMin),
    otherPlatforms: b.platforms.includes("x") ? ["X"] : [],
  };
  if (source === "contentrewards") {
    draft.feePct = 10;
    draft.submitWithinMin ??= 30;
  }
  return draft;
}

/** Read a pasted brief. Claude when available, patterns otherwise (and when Claude fails). */
export async function readBrief(text: string, url?: string): Promise<{ draft: BriefDraft; engine: "claude" | "rules"; note?: string }> {
  if (claudeEnabled()) {
    try {
      const { brief } = await claudeBrief(text);
      const draft = fromClaude(brief, text, url);
      // Links Claude missed are still links.
      const byRules = briefByRules(text, url);
      draft.sourceLinks = [...new Set([...draft.sourceLinks, ...byRules.sourceLinks])].slice(0, 20);
      return { draft, engine: "claude" };
    } catch (err) {
      return { draft: briefByRules(text, url), engine: "rules", note: `Claude couldn't read it (${describeError(err)}), so simple patterns did.` };
    }
  }
  return { draft: briefByRules(text, url), engine: "rules" };
}
