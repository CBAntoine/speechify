/**
 * Hears a question about what's close to something they name: "the nearest gun store to Ocean Drive", "bars near the Clevelander".
 * Only the wording is judged here. Whether the two halves mean something on this map is up to the caller.
 */
import { NOWHERE } from "./trip-ask.ts";

export interface NearAsk {
  /** What they're after, in their own words: "where is the nearest gun store", "bars". Just "what is" for "what's near the arena?" */
  what: string;
  /** What it has to be close to: "ocean drive". */
  near: string;
  /** They want the closest one, not to see what there is. */
  nearest: boolean;
  /** "Hotels by price" and "bars around midnight" are worded like this too. Those aren't worth a street search. */
  sure: boolean;
}

const MOST = /\b(?:nearest|closest)\b/;
/** The middle of the map, or whatever is open on it. The guide has its own answers for those. */
const HERE = /^(?:(?:right |over |around )?(?:here|there)|me|us|it|this|that|them|town|where i am|(?:my|this|that) .+|(?:whole |entire )?(?:city|map|state|world|game))$/;

/** "The nearest place to stay", "… to park my car": something to do there, not somewhere to be close to. "Park Avenue" is. */
const TO_DO = /^(?:stay|sleep|buy|get|eat|fix|repair|sell|change|find|steal|rob|spend|gamble|dance|(?:park|fish|hunt|land|rest|save|play|shop|drink|watch|hide|see|work|go|swim|rent|store|train)(?:$| (?:a|an|the|my|for|in|at|some|out|it)\b))/;

/** Every way to read it like that, in the order they come up. `t` is plain text, as plainText() leaves it. */
export function nearIn(t: string): NearAsk[] {
  const out: NearAsk[] = [];
  const add = (at: number, words: string, nearest: boolean, sure = true) => {
    const near = t
      .slice(at + words.length)
      .replace(/ (?:please|now|on the map|in (?:the )?(?:game|gta6?|leonida))$/, "")
      .replace(/^ *(?:the |an? )?/, "")
      .trim();
    if (near && !HERE.test(near) && !TO_DO.test(near)) out.push({ what: t.slice(0, at).trim(), near, nearest, sure: sure && !NOWHERE.test(near) });
  };
  for (const m of t.matchAll(/\b(?:near(?: to)?|nearby|around|close to|closest to|nearest to|next to|beside|by)\b/g)) {
    // "The gun store closest to Ocean Drive" is one. "What's closest to Ocean Drive?" could be anything.
    const most = MOST.test(m[0]) && !/^(?:(?:what|which|who|show me|the|is|are|ones?|things?|places?|stuff) ?)*$/.test(t.slice(0, m.index));
    add(m.index, m[0], most || MOST.test(t.slice(0, m.index)), !/^(?:by|around)$/.test(m[0]));
  }
  // "To" and "from" mean this only after "nearest". "Take me to the airport" is something else.
  for (const m of t.matchAll(/\b(?:to|from)\b/g)) {
    const what = t.slice(0, m.index).trim();
    if (MOST.test(what) && !/\b(?:nearest|closest)$/.test(what)) add(m.index, m[0], true);
  }
  return out;
}
