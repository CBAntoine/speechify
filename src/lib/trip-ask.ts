/**
 * Hears a question about a trip: "take me there from the airport", "how far is Ocean Beach from Key Lento".
 * Only the wording is judged here. Whether the two ends are places on this map is up to the caller.
 */
import { contentWords } from "./find.ts";
import type { TravelMode } from "./geo-utils.ts";

export interface TripAsk {
  /** Null is "there": whatever is open on the map. */
  to: string | null;
  /** Left out when they didn't say. */
  from?: string;
  mode: TravelMode;
  /**
   * "Get to the vault from the back door" is worded like a trip too, so both ends have to be on the map before it counts as one.
   * "names": just "Vice City to Key Lento", so both have to be the name of a town, a street or a building.
   */
  maybe: boolean | "names";
  /** "How do I get there", with no place to start from. A find may have steps for that. */
  how: boolean;
  /** "Take me to a hospital from the bank", not "get the money to the garage from the bank": it's them who's going. */
  them?: boolean;
  /** "How far is …": about a distance, so whatever they name is a place. */
  far?: boolean;
}

const ASK = "(?:(?:can|could|would|will) (?:you|i|we) |please |just |ok(?:ay)? |now |so |and |then |no |not |actually |let us |i (?:want|need) to |i would like to )*";
const WHO = "(?: me| us)?";
const NICE = "(?: the| a| my)?(?: best| quickest| quick| fastest| shortest| easiest)?";
const WAY = "(?:way|route|path|directions?)";
const MOVE = "(?:take|bring|get|go|going|head|drive|walk|bike|cycle|ride|fly|lead|guide|route|navigate|travel|run|direct|send|start|starting)";
/** "It" needs "to" before it: "take me to it", but "get it from the lawyer" is about a thing. */
const THERE = "(?: (?:right |over |back |out )?there| to (?:it|this|that|there|here)(?: place| spot| one)?)";
const TAKES = "how (?:far|long)";

const re = (s: string) => new RegExp(`^${ASK}${s}$`);
/** Everything that says "there" and nothing more. */
const GO_THERE = [re(`${MOVE}${WHO}${THERE}`), re(`(?:(?:show|give|get|tell|plot|plan|draw|find|take|need)${WHO})?${NICE} ?${WAY}(?:${THERE})?`), re(`(?:i need )?${WAY}(?:${THERE})?`)];
const HOW_THERE = [re(`how (?:do|can|could|would|should|to)(?: (?:i|you|we))?(?: best)? (?:get|go|drive|walk|travel|make it)${THERE}`), re(`(?:what|which) is${NICE} ${WAY}(?:${THERE})?`)];
const HOW_GO = re(`how (?:do|can|could|would|should|to)(?: (?:i|you|we))?(?: best)? (?:get|go|drive|walk|travel)`);
/** What can stand before "from the airport". */
const BEFORE_FROM = [
  ...GO_THERE,
  ...HOW_THERE,
  re(`${MOVE}${WHO}`),
  re(`${TAKES}(?: away)? (?:is|does|would|will)(?: it| this| that)(?: away)?(?: take)?(?: (?:me|us))?(?: to (?:get|go|drive|walk|travel)(?:${THERE})?)?`),
  re(`(?:what is )?(?:the )?distance`),
  re(`${TAKES} is the (?:drive|walk|ride|trip|way)(?: there)?`),
];
/** "Route me", "directions", "drive": a trip whatever the two ends are. */
const SURE = /\b(route|directions?|navigate|navigation|plot|drive|driving|walk|walking|bike|biking|cycle|cycling)\b/;
const GO = /\b(get|go|going|take|bring|lead|guide|head|travel|trip|journey|way|path|how far|how long|distance|ride|riding|fly|flying)\b/;
/** "How long does it take to walk from one side of the map to the other" has no place in it. */
export const NOWHERE = /\b(side|end|edge|top|bottom|start|finish|beginning|chapter|mission|map|scratch|zero|other)\b/;

const matches = (list: RegExp[], s: string) => list.some((r) => r.test(s));
const thing = /^(?:(?:right |over |back )?there|it|this|that|here|(?:this|that|the) (?:one|place|spot|pin))$/;

export function modeOf(t: string): TravelMode {
  return /\b(walk|walking|on foot|by foot)\b/.test(t) ? "walking" : /\b(cycle|cycling|bike|biking|bicycle)\b/.test(t) ? "cycling" : "driving";
}

/** The question without how they travel and other words that don't say where. */
export const bareTrip = (t: string): string =>
  t
    .replace(/\b(by|on|in|with|via) (a |an |my |the )?(car|foot|bike|bicycle|motorbike|motorcycle|truck|boat|jet ?ski|plane|helicopter|train|metro|taxi|cab)\b/g, " ")
    .replace(/\b(please|quickest|fastest|shortest|best|now)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The trip in a question, or null. `t` is plain text, as plainText() leaves it. `drawn`: there's a route on the map, so "from the airport" moves its start. */
export function tripIn(t: string, drawn = false): TripAsk | null {
  const mode = modeOf(t);
  const bare = bareTrip(t);
  const sure = SURE.test(bare);
  const about = sure || GO.test(bare);
  const trip = (to: string, from?: string, before?: string): TripAsk | null => {
    const goal = to.replace(/^to /, "").trim();
    const start = from?.replace(/^from /, "").trim();
    if (from != null && !contentWords(start!).length && !thing.test(start!) && !/^(where i am|my )/.test(start!)) return null;
    const them = before != null && (!before.trim() || matches([...BEFORE_FROM, HOW_GO], before.trim()));
    return { to: !goal || thing.test(goal) ? null : goal, from: start, mode, maybe: !sure || NOWHERE.test(`${goal} ${start ?? ""}`), how: false, them, far: /\bhow far\b|\bdistance\b/.test(bare) };
  };

  let m = bare.match(/^(.*?\b)?from (.+?) to (.+)$/);
  if (m && (about || /^from /.test(bare))) return trip(m[3], m[2], m[1] ?? "");
  if (/\b(distance|far|long|route|directions|way|drive)\b/.test(bare) && (m = bare.match(/\bbetween (.+?) and (.+)$/))) return trip(m[2], m[1]);

  // No name for where they're going: "take me there from the airport", "directions from the airport".
  if ((m = bare.match(/^(.+?) from (.+)$/)) && matches(BEFORE_FROM, m[1])) return trip("", m[2]);
  if (drawn && (m = bare.match(new RegExp(`^${ASK}from (.+)$`)))) return trip("", m[1]);
  if (matches(GO_THERE, bare)) return { to: null, from: undefined, mode, maybe: false, how: false };
  if (matches(HOW_THERE, bare)) return { to: null, from: undefined, mode, maybe: false, how: true };

  if (about && (m = bare.match(/^(.*?)\bto (.+?) from (.+)$/))) return trip(m[2], m[3], m[1]);
  if ((m = bare.match(new RegExp(`^${ASK}${TAKES}(?: away)? (?:is|are)(?: the (?:drive|walk|ride|trip|way))? (?:to )?(.+?)(?: away)? from (.+)$`)))) return trip(m[1], m[2], "");
  if ((m = bare.match(new RegExp(`^${ASK}how far(?: away)? (?:is|are) (.+?)(?: away)?$`)))) return trip(m[1], undefined, "");
  // "How long to get to Port Gellhorn?"
  if ((m = bare.match(new RegExp(`^${ASK}${TAKES}(?: (?:does|would|will) it take)?${WHO} to (?:(?:get|go|make it|drive|walk|travel|ride|fly) to|reach) (.+)$`)))) return trip(m[1], undefined, "");
  // "Vice City to Key Lento", and nothing else.
  const both = !about && (m = bare.match(/^(.+?) to (.+)$/)) ? trip(m[2], m[1]) : null;
  return both?.to ? { ...both, maybe: "names" } : null;
}
