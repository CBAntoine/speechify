// What each connected account looks like from the outside: followers, how
// often it posts, how its recent posts do and what they're about. The server
// reads these from each platform's own API with the login Clip Factory
// already holds (no third-party service in between); the audit uses them to
// spot quiet accounts and accounts posting outside their workspace's niche.

import { median, type Creator } from "./biz.ts";

export interface ProfilePost {
  title: string;
  /** When it went up (ms). */
  at?: number;
  views?: number;
  url?: string;
}

export interface AccountProfile {
  fetchedAt: number;
  followers?: number;
  /** Lifetime views (YouTube). */
  totalViews?: number;
  /** Lifetime likes (TikTok). */
  likes?: number;
  /** Posts on the account. */
  posts?: number;
  /** Newest first, up to 12. */
  recent: ProfilePost[];
  /** Median views of its posts from the last 28 days (else of the recent ones). */
  medianViews?: number;
  postsPerWeek?: number;
  lastPostAt?: number;
  /** Words its recent posts keep using. */
  terms: string[];
  /** A number it couldn't read, and how to get it. */
  note?: string;
  /** Why the last refresh failed (the numbers are from the one before). */
  error?: string;
}

/** What a platform reader returns; summarizeProfile works out the rest. */
export type RawProfile = Pick<AccountProfile, "followers" | "totalViews" | "likes" | "posts" | "note"> & { recent: ProfilePost[] };

const WEEK = 7 * 86400_000;
export const RECENT_MAX = 12;

export function summarizeProfile(raw: RawProfile, now = Date.now()): AccountProfile {
  const recent = raw.recent
    .filter((p) => p.title || p.views !== undefined)
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    .slice(0, RECENT_MAX)
    .map((p) => ({ ...p, title: p.title.replace(/\s+/g, " ").trim().slice(0, 150) }));
  const month = recent.filter((p) => p.at !== undefined && now - p.at <= 4 * WEEK);
  const views = (month.length ? month : recent).map((p) => p.views).filter((v): v is number => v !== undefined);
  // With all of the newest posts inside 28 days the list is cut short: rate it over the time they span.
  const saturated = recent.length >= RECENT_MAX && month.length === recent.length;
  const weeks = saturated ? Math.max((now - month[month.length - 1].at!) / WEEK, 1 / 7) : 4;
  return {
    fetchedAt: now,
    followers: raw.followers,
    totalViews: raw.totalViews,
    likes: raw.likes,
    posts: raw.posts,
    note: raw.note,
    recent,
    postsPerWeek: recent.some((p) => p.at !== undefined) ? Math.round((month.length / weeks) * 10) / 10 : undefined,
    lastPostAt: recent.find((p) => p.at !== undefined)?.at,
    medianViews: views.length ? Math.round(median(views)) : undefined,
    terms: topTerms(recent.map((p) => p.title)),
  };
}

const STOP = new Set(
  "the and for you your yours this that these those with what when where how why who whom whose are was were his her hers she him they them their theirs our ours out not but all any can could get got gets just like from have has had its into over after before then than there here more most very really only even still ever every been being did does doing done made make makes will would should about off too also much many some such each other another same own both few one two new now day days time way back down first last next going gonna wanna let lets yes yeah whos whats hes shes theyre were youre its im ive dont cant wont didnt isnt arent wasnt".split(
    " ",
  ),
);
// Words every clip page uses, which say nothing about its niche.
const FILLER = new Set("shorts short video videos clip clips fyp foryou foryoupage viral trending reels reel explore tiktok youtube subscribe follow part full episode live stream funny moment moments best watch wait".split(" "));

const words = (s: string) => [...s.toLowerCase().matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu)].map((m) => m[0].replace(/['’]s$/, "").replace(/['’]/g, ""));
const useful = (w: string) => w.length >= 3 && !/^\d+$/.test(w) && !STOP.has(w) && !FILLER.has(w);

/** The words most of these titles share (hashtags count as words), most common first. */
export function topTerms(titles: string[], n = 6): string[] {
  const count = new Map<string, number>();
  for (const t of titles) for (const w of new Set(words(t).filter(useful))) count.set(w, (count.get(w) ?? 0) + 1);
  const min = titles.length >= 4 ? 2 : 1;
  return [...count]
    .filter(([, c]) => c >= min)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([w]) => w);
}

/** Words that mark a post as the workspace's: its creators' names and handles, and its niche. */
export function nicheKeys(w: { niche: string; creatorIds: string[] }, creators: Creator[]): string[] {
  const keys = new Set<string>();
  for (const id of w.creatorIds) {
    const c = creators.find((x) => x.id === id);
    for (const s of [c?.name, c?.handle, id.slice(id.indexOf(":") + 1)]) {
      const k = s?.toLowerCase().replace(/^@/, "").trim();
      if (k && k.length >= 3 && !/^uc[\w-]{22}$/.test(k)) keys.add(k);
    }
  }
  for (const word of words(w.niche)) {
    const k = word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word;
    if (useful(k)) keys.add(k);
  }
  return [...keys];
}

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * How many of an account's recent posts are about a workspace (name its
 * creators or its niche), of how many; undefined with fewer than 5 to go on.
 */
export function nicheMatch(p: AccountProfile | undefined, w: { niche: string; creatorIds: string[] }, creators: Creator[]): { hits: number; of: number } | undefined {
  const titles = (p?.recent ?? []).map((r) => r.title).filter(Boolean);
  if (titles.length < 5) return undefined;
  const keys = nicheKeys(w, creators).map(squash).filter((k) => k.length >= 3);
  if (!keys.length) return undefined;
  return { hits: titles.filter((t) => keys.some((k) => squash(t).includes(k))).length, of: titles.length };
}
