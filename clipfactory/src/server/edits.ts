import { cleanFixes } from "../lib/transcript.ts";
import type { Short, WordFix } from "../lib/types.ts";
import { dropPosts, refreshPosts, teachCreator } from "./biz/autopilot.ts";
import { bizLog } from "./biz/store.ts";
import { getJob } from "./jobs.ts";
import { deleteShort, editShort, fixWords, type FixResult, type ShortPatch } from "./shorts.ts";

// The short editor and the posting queue together: a scheduled post follows
// the edits to its short (new title, new caption), a deleted short takes its
// waiting posts with it, and a name you fix is taught to that creator's
// captions for their next VODs.

type PostText = Pick<Short, "title" | "description" | "hashtags">;

const textOf = (s: Short): PostText => ({ title: s.title, description: s.description, hashtags: [...s.hashtags] });

/** editShort, and the short's waiting posts get its new title and caption. */
export function editShortAndPosts(id: string, shortId: string, patch: ShortPatch): { short: Short; rerender: boolean; posts: number } {
  const was = getJob(id)?.shorts.find((s) => s.id === shortId);
  const before = was ? textOf(was) : undefined;
  const out = editShort(id, shortId, patch);
  const posts = before ? refreshPosts(getJob(id)!, before, shortId) : 0;
  if (posts) bizLog(`Updated ${posts} waiting post${posts === 1 ? "" : "s"} of ${shortId} with its new text`);
  return { ...out, posts };
}

/** deleteShort, and its posts that haven't gone out are dropped. */
export function deleteShortAndPosts(id: string, shortId: string): { removed: string[]; posts: number } {
  const out = deleteShort(id, shortId);
  const posts = dropPosts(id, shortId);
  if (posts) bizLog(`Dropped ${posts} waiting post${posts === 1 ? "" : "s"} of the deleted ${shortId}`);
  return { ...out, posts };
}

/** fixWords, then waiting posts get the fixed text and the creator learns the spelling. */
export function fixWordsAndPosts(id: string, fixes: WordFix[], opts: { remember?: boolean; render?: boolean } = {}): FixResult & { posts: number; creator?: string } {
  const before = new Map((getJob(id)?.shorts ?? []).map((s) => [s.id, textOf(s)]));
  const out = fixWords(id, fixes, opts);
  const job = getJob(id)!;
  let posts = 0;
  for (const s of job.shorts) {
    const b = before.get(s.id);
    if (b) posts += refreshPosts(job, b, s.id);
  }
  // Names and terms (they have a capital or a digit) go into the creator's vocabulary, which primes Whisper.
  const terms = cleanFixes(fixes)
    .map((f) => f.to)
    .filter((v) => /[\p{Lu}\d]/u.test(v));
  const creator = out.learned && terms.length ? teachCreator(id, terms) : undefined;
  return { ...out, posts, ...(creator ? { creator } : {}) };
}
