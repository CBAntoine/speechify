import type { Account } from "../../lib/biz.ts";
import { summarizeProfile, type RawProfile } from "../../lib/profiles.ts";
import { igProfile } from "./instagram.ts";
import { publisherReady } from "./publishers.ts";
import { biz, bizLog, mutate } from "./store.ts";
import { tiktokProfile } from "./tiktok.ts";
import { ytChannel, ytDataReady, ytRecent } from "./ytdata.ts";

// Every connected account's numbers, straight from its platform with the
// login Clip Factory already holds: followers, recent posts and their views.
// The autopilot refreshes them every 12 hours (a new account within a
// minute); the dashboard and the MCP server can ask for a refresh now.

export const PROFILE_EVERY_MS = 12 * 3600_000;

async function read(a: Account): Promise<RawProfile> {
  const remoteId = a.id.slice(a.id.indexOf(":") + 1);
  if (a.platform === "tiktok") return tiktokProfile(a.id);
  if (a.platform === "instagram") return igProfile(a.id);
  // YouTube: 3 quota units (channel, uploads playlist, their stats).
  const ch = await ytChannel(remoteId);
  if (!ch) throw new Error("YouTube can't find this channel.");
  const vids = ch.uploads ? await ytRecent(ch.uploads, 12) : [];
  return {
    followers: ch.subscribers,
    totalViews: ch.views,
    posts: ch.videos,
    recent: vids.map((v) => ({
      title: v.title,
      at: Date.parse(v.startedAt ?? v.publishedAt) || undefined,
      views: v.views,
      url: v.durationSec && v.durationSec <= 180 ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`,
    })),
  };
}

const canRead = (a: Account) => publisherReady(a) && (a.platform !== "youtube" || ytDataReady());

// One refresh at a time; a second waits for the first.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Re-read accounts: those whose numbers are over 12 hours old (or missing), or
 * the ones named, or all of them with force. Returns how many were read. A
 * failure keeps the last numbers and says why; it doesn't mark the account
 * as broken for posting.
 */
export function refreshProfiles(opts: { ids?: string[]; force?: boolean } = {}): Promise<number> {
  const run = queue.then(() => refresh(opts));
  queue = run.catch(() => {});
  return run;
}

async function refresh(opts: { ids?: string[]; force?: boolean }): Promise<number> {
  const now = Date.now();
  const due = biz().accounts.filter((a) => (opts.ids?.length ? opts.ids.includes(a.id) : opts.force || !a.profile || now - a.profile.fetchedAt > PROFILE_EVERY_MS) && canRead(a));
  let n = 0;
  for (const a of due) {
    try {
      const p = summarizeProfile(await read(a));
      mutate((d) => {
        const x = d.accounts.find((y) => y.id === a.id);
        if (x) x.profile = p;
      });
      n++;
    } catch (err) {
      const msg = (err as Error).message;
      mutate((d) => {
        const x = d.accounts.find((y) => y.id === a.id);
        if (x) x.profile = { recent: [], terms: [], ...x.profile, fetchedAt: Date.now(), error: msg };
      });
      bizLog(`Couldn't read ${a.name}'s numbers: ${msg}`, "warn");
    }
  }
  return n;
}
