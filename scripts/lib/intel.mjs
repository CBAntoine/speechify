/**
 * Pure helpers for the daily intel job (no network), so they can be unit-tested.
 */
import { XMLParser } from "fast-xml-parser";
import { createHash } from "node:crypto";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  textNodeName: "#text",
  cdataPropName: "#cdata",
  trimValues: true,
});

/** Unmistakably this game. */
const GAME = /\b(gta\s?(vi|6)|grand\s+theft\s+auto\s+(vi|6)|leonida)\b/i;
/** Close enough that it counts if the story itself mentions the game. */
const SERIES = /\b(gta|grand\s+theft\s+auto|rockstar|vice\s+city|lucia\s+caminos|jason\s+duval)\b/i;
const NOT_FOR_US = /\b(nudes?|nudity|naked|nsfw|porn\w*|topless|sex\s+(mods?|scenes?|glitch\w*|toys?|tapes?))\b/i;
/** Another game or gadget is the real subject and GTA VI is the comparison. */
const ELSEWHERE =
  /\b(witcher|zelda|ocarina|bioshock|judas|final\s+fantasy|cyberpunk|cd\s+projekt|epic\s+games|playstation\s+portal|switch\s+2|capcom|(games|mobile\s+games)\s+like\s+gta|game\s+of\s+the\s+year|top\s+\d+\s+\w+\s+games|best\s+games)\b/i;
const GUIDE =
  /\b(guide|tips?|how\s+to|where\s+to|where\s+is|locations?|codes?|walkthrough|cheats?|unlock(able)?|(all|every)\s+[\w\s'’-]*\b(in|for)\s+gta|map|solution)\b/i;
const SECRET = /\b(secrets?|hidden|easter\s+eggs?|myster(y|ies)|ufos?|aliens?|bigfoot|skunk\s+ape|discover(ed|y|s)?|glitch|cheats?|codes?)\b/i;

const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

function text(v) {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (typeof v === "object") return text(v["#cdata"] ?? v["#text"] ?? "");
  return "";
}

export function stripHtml(html) {
  return text(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

/** First sentence, capped, so headlines link out instead of republishing articles. */
export function excerpt(html, max = 160) {
  const plain = stripHtml(html);
  if (!plain) return "";
  const sentence = plain.match(/^.{20,}?[.!?](\s|$)/)?.[0]?.trim() ?? plain;
  return sentence.length > max ? `${sentence.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : sentence;
}

export function normalizeUrl(url) {
  try {
    const u = new URL(url);
    u.hash = "";
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|cmpid|ref$|source$)/i.test(key)) u.searchParams.delete(key);
    }
    u.hostname = u.hostname.replace(/^www\./, "");
    return u.toString().replace(/\/$/, "");
  } catch {
    return url;
  }
}

const normTitle = (t) =>
  t
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Parse RSS 2.0 or Atom into flat items. */
export function parseFeed(xml, sourceName) {
  const doc = parser.parse(xml);
  const items = [];
  for (const it of asArray(doc?.rss?.channel?.item)) {
    items.push({
      title: stripHtml(it.title),
      url: text(it.link) || text(it.guid),
      publishedAt: text(it.pubDate) || text(it["dc:date"]),
      description: text(it.description) || text(it["content:encoded"]),
      source: sourceName,
    });
  }
  for (const it of asArray(doc?.feed?.entry)) {
    const links = asArray(it.link);
    const alt = links.find((l) => !l["@rel"] || l["@rel"] === "alternate") ?? links[0];
    items.push({
      title: stripHtml(it.title),
      url: alt?.["@href"] ?? text(alt),
      publishedAt: text(it.published) || text(it.updated),
      description: text(it.summary) || text(it.content),
      source: sourceName,
    });
  }
  return items.filter((i) => i.title && /^https?:\/\//.test(i.url));
}

/**
 * Is this story about GTA VI? The headline has to say so: a passing mention in the
 * text ("the best game since GTA 6") isn't enough. Works on feed items and saved ones.
 */
export function isRelevant(item) {
  const title = item.title ?? "";
  if (NOT_FOR_US.test(title)) return false;
  if (GAME.test(title)) return true;
  return SERIES.test(title) && GAME.test(stripHtml(item.description ?? item.summary));
}

// Judged on the headline: an excerpt mentions "launch" or "price" in nearly every story.
const TAG_RULES = [
  ["guide", GUIDE],
  ["easter-egg", /\beaster\s+eggs?\b/i],
  ["secrets", SECRET],
  ["patch", /\b(patch(es|ed)?|hotfix|title\s+update|update\s+\d|bug\s+fix(es)?|dlc|expansion)\b/i],
  ["online", /\b(gta\s+online|multiplayer|roleplay|role-playing)\b/i],
  ["pc", /\b(pc\s+(version|port|release)s?|steam|mods?|modding)\b/i],
  ["reviews", /\b(review|metacritic|opencritic)\b/i],
  ["business", /\b(sales|sold|best-selling|take-two|revenue|stock|price|record)\b/i],
];

export function classify(item) {
  const tags = TAG_RULES.filter(([, re]) => re.test(item.title)).map(([t]) => t);
  return tags.length ? tags.slice(0, 3) : ["news"];
}

export const isGuide = (item) => GUIDE.test(item.title) && !ELSEWHERE.test(item.title);

/** How useful a story is to someone playing tonight. Guides and secrets lead, industry chatter trails. */
export function usefulness(item) {
  const t = item.title;
  let score = 0;
  if (ELSEWHERE.test(t)) score -= 6;
  else if (GUIDE.test(t)) score += 5;
  if (SECRET.test(t)) score += 4;
  if (/\b(patch|hotfix|title\s+update|update|dlc|expansion|gta\s+online)\b/i.test(t)) score += 4;
  if (/\brockstar\b/i.test(t)) score += 2;
  if (/\b(sales|sold|best-selling|record|stock|revenue|ceo|exec)\b/i.test(t)) score -= 2;
  if (/\b(unofficial|leak(ed|s)?)\b/i.test(t)) score -= 3;
  return score;
}
export const rankStories = (items) => [...items].sort((a, b) => usefulness(b) - usefulness(a) || b.publishedAt.localeCompare(a.publishedAt));

export function toNewsItem(item, now = new Date()) {
  const date = new Date(item.publishedAt);
  const publishedAt = Number.isNaN(date.getTime()) || date > now ? now.toISOString() : date.toISOString();
  const url = normalizeUrl(item.url);
  return {
    id: createHash("sha1").update(url).digest("hex").slice(0, 16),
    title: item.title.slice(0, 200),
    url: item.url,
    source: item.source,
    publishedAt,
    summary: excerpt(item.description),
    tags: classify(item),
  };
}

/** Merge new items into the existing feed: dedupe by URL and by title, newest first, capped. */
export function mergeNews(existing, incoming, cap = 200) {
  const seenUrl = new Set(existing.map((i) => normalizeUrl(i.url)));
  const seenTitle = new Set(existing.map((i) => normTitle(i.title)));
  const added = [];
  for (const item of incoming) {
    const u = normalizeUrl(item.url);
    const t = normTitle(item.title);
    if (seenUrl.has(u) || seenTitle.has(t)) continue;
    seenUrl.add(u);
    seenTitle.add(t);
    added.push(item);
  }
  const items = [...added, ...existing].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, cap);
  return { items, added };
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Deterministic brief used when no AI key is configured: today's stories, most useful to players first. */
export function fallbackBrief(added, date) {
  const guides = added.filter(isGuide).length;
  const rest = added.length - guides;
  const parts = [guides ? count(guides, "new guide") : "", rest ? count(rest, guides ? "story" : "new story", guides ? "stories" : "new stories") : ""].filter(Boolean);
  return {
    date,
    headline: `${parts.join(" and ")} today`,
    bullets: rankStories(added)
      .slice(0, 5)
      .map((i) => ({ text: i.title, url: i.url })),
    model: "auto",
  };
}

/** Parse the JSON block a curator approves in a GitHub submission issue. */
export function parseSubmission(body) {
  const m = body?.match(/```json\s*([\s\S]*?)```/);
  if (!m) return null;
  try {
    const p = JSON.parse(m[1]);
    if (typeof p.name !== "string" || typeof p.lng !== "number" || typeof p.lat !== "number") return null;
    return p;
  } catch {
    return null;
  }
}

export const slugify = (s) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
