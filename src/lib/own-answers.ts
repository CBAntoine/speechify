/**
 * The owner's own answers on a talking map: pets, refunds, what to bring. Finds the one a
 * question is after, however it's put, and says nothing when it isn't sure.
 *
 * Pure on purpose (no aliases, no browser APIs) so Node's test runner can load it.
 */
import { contentWords, editDistance, normalize } from "./find.ts";

export interface OwnAnswer {
  /** Ways to ask it, or just the words that matter: "Can I bring my dog?", "leash". */
  ask: string[];
  say: string;
}

/** Words that say how something is asked, not what about: "Are we allowed to bring our dog?" */
const ASKING = new Set(
  (
    "allow allowed permit permitted permission bring use ok okay fine possible able policy policie rule happen happens if then also there out up work get got " +
    "take accept offer provide come join along have welcome people visitor guest customer somebody someone everyone anyone anybody still during while when where time cant cannot dont isnt arent wont no not us too also well bought"
  ).split(" "),
);
/** Different words for the same thing. The first one stands for the rest. */
const ALIKE = (
  "dog puppy pet animal|bag backpack rucksack purse handbag luggage suitcase|wifi internet|price cost fee charge pay payment|rain raining weather wet storm|" +
  "kid child children toddler baby son daughter teen teenager minor|friend wife husband girlfriend boyfriend partner spouse buddy|photo picture camera selfie|toilet restroom bathroom washroom|phone call|refund refunded refundable|" +
  "cancel cancellation canceled cancelled|start begin|end finish finished|duration last|age old|license licence|wheelchair accessible accessibility disabled disability|" +
  "stroller pram pushchair|parking park|tip gratuity|smoke smoking vape vaping|meet meeting|food lunch dinner breakfast snack meal eat|card credit debit|" +
  "tour trip experience excursion outing|festival fair event weekend|problem wrong issue trouble mistake"
).split("|");
const ONE_WORD = new Map(ALIKE.flatMap((group) => group.split(" ").map((w, _, all) => [w, all[0]] as const)));
/** "Is it open on Monday?" is still about when it's open. */
const DAYS = "day today tomorrow tonight morning afternoon evening monday tuesday wednesday thursday friday saturday sunday".split(" ");
/** What people call the whole thing: "how much is the tour?" */
export const THING: ReadonlySet<string> = new Set("tour festival stop place map guide".split(" "));
/** On their own, neither says what a question is about. */
export const WHOLE: ReadonlySet<string> = new Set([...THING, ...DAYS]);
/** Things every place has its own answer to: "how much is it?" can't be answered with the price of parking. */
export const EACH: ReadonlySet<string> = new Set("price free ticket open close start end duration hour".split(" "));
/** "How much are tickets for students?" is still just the price. */
const FOR_WHOM = new Set("ticket entry admission kid adult student senior pensioner group person family couple each".split(" "));

/** What a question is about, in as few words as possible: "Is it OK to bring a dog?" and "Are pets allowed?" are both just "dog". */
export function askWords(s: string): string[] {
  const t = ` ${normalize(s)} `
    .replace(/ wi fi /g, " wifi ")
    .replace(/ money back /g, " refund ")
    .replace(/ (pick|picks|picked|collect|collects) (us |me |you |people |guests |everyone )?up /g, " pickup ")
    .replace(/ (drop|drops|dropped) (us |me |you |people |guests |everyone )?off /g, " dropoff ")
    .replace(/ (break|breaks|broke|broken) down /g, " breakdown ")
    // "Do I need to know the game?", for a tour about a game
    .replace(/ (know|knows|play|plays|played|playing|like|love|fans? of|familiar with) (anything )?(about |of )?(the |this |that |your )?(video )?(games?|gta( 6| vi)?|grand theft auto)\b/g, " gamer")
    .replace(/ (when|what time) should (i|we|you) (go|visit|come|ride|walk|drive|do (it|this)) $| (the )?best (time|day|hour)( (to|for) (go|visit|visiting|come|ride|riding|walk|drive|do (it|this)|it|this|photos))? /g, " goodtime ")
    .replace(/ get(ting)? around /g, " transport ")
    // The beer they have is a drink. "Where can I get a beer?" is after a bar.
    .replace(/ (my|our) (beers?|wines?|cocktails?|pints?) /g, " drink ")
    .replace(/ (bring|take|carry|pack) (\w+ )?(beers?|wines?|liquor|booze|cocktails?|spirits) /g, " alcohol ")
    // "How do I get there?", for the whole festival
    .replace(/ (how (do|can|could|should|would) (i|we|you|people|visitors|guests) (best )?|(the )?(best |easiest |quickest )way (for us |for me )?to )(get|drive|come|travel)( by \w+)?( there| here| to (it|this|you|the (festival|fair|event|show)))?( by \w+| from \w+( \w+)?)? $/g, " directions ")
    .replace(/ (whats?|which things) (is |are )?(cant|cannot|isnt allowed|arent allowed|not allowed|not to|prohibited|forbidden)\b/g, " banned")
    .replace(/ (bring|take|wear|pack) (anything|something) /g, " packing ")
    .replace(/ what (else )?(to|((should|do|can|must|would|could) (i|we|you|people|guests|visitors)( need to| have to)?)) (bring|take|wear|pack) /g, " packing ")
    .replace(/ how (long|much (longer|time)|many (hours|minutes)) /g, " duration ")
    .replace(/ how much /g, " price ")
    .replace(/ what (hour|day|date) /g, " ")
    // "Where does the tour go?", "what did we see?", "what are the stops?"
    .replace(/ (where|what( all)?|(what|which) (places|stops|sights|parts of town)) (does|do|did|will|would|are) (it|we|you|they|((the|this|your|our) )?(tour|tours|bus|van|boat|trip|ride|walk|route)) (go|going|visit|visiting|see|seeing|cover|make|stop|take us|get to see)( (to|at|on|in|during|along))?( ((the|this|your|our) )?(tour|trip|ride|walk|route))? $/g, " itinerary ")
    .replace(/ (what|which)( is| are|s)? (the |your |our )?(stops|route|itinerary)( are| is)?( (on|of|for|along) (the |this |your |our )?(tour|trip|ride|walk|route))? $/g, " itinerary ")
    // "What time does it leave?", but not "where can I leave my bags?"
    .replace(/ (it|we|you|they|tours?|trips?|bus|buses|van|boat|boats|ride|walk|group) (leaves?|departs?|set off|sets off)(?! (my|our|a|the|some|something|early) )/g, " tour start")
    .replace(/ departures?( times?)? /g, " start ")
    .replace(/ (whats?|what (is|are|do you|does (it|this|that|(the|your) \w+))) (all )?(included?|covered)( (in|with|for) (it|this|that|(the|this|that|your) \w+))? /g, " inclusions ")
    .replace(/ what (else )?(comes with (it|this|that|(the|this|your) \w+)|(do|will) (i|we|you) get( for (it|this|that|(the|this|that|my|our) \w+))?) $/g, " inclusions ");
  return [...new Set(contentWords(t).map((w) => ONE_WORD.get(w) ?? w).filter((w) => !ASKING.has(w)))];
}

/** "Where does it start?" and "when does it start?" want different answers. Just "parking" goes with either. */
type Sort = "search" | "where" | "when" | "" | "any";
const sortOf = (s: string): Sort => {
  const t = normalize(s);
  if (/\b(somewhere|anywhere|something|places?|nearest|closest|near|nearby)\b|\b(anything|whats|what is|which \w+( is| are)?) (still )?open\b/.test(t)) return "search";
  if (/\bwhat (if|happens)\b/.test(t)) return "";
  if (/\bwhere\b/.test(t)) return "where";
  if (/\b(when|what (time|hour|day|date)|times?)\b/.test(t) && !/\bhow much time\b/.test(t)) return "when";
  return /^(can|could|may|is|are|am|do|does|did|will|would|should|must|have|has|what|whats|which|who|whos|how|why)\b/.test(t) ? "" : "any";
};

/** Whether an answer to one way of asking fits another. `equal`: they're about exactly the same thing. */
const fits = (ask: Sort, asked: Sort, equal: boolean) =>
  ask === asked || ask === "any" || (asked === "search" ? ask === "where" : asked === "any" || ask === "search" || (equal && (!ask || !asked)));

/** Telling the map what to do isn't asking about the tour. */
const COMMAND = /^(next|previous|skip|(start|begin)(?! times?\b)|resume|continue|carry on|repeat|hands free|turn (on|off)|plan|(take|walk|drive|lead|guide) (me|us))\b/;

interface Match {
  /** What the answer is about. */
  about: string[];
  /** The question asked for more than that, or said less. */
  more: boolean;
  less: boolean;
  /** It was written for another sort of question: "where can I take the kids?" against "are kids allowed?" */
  turned: boolean;
  /** Word for word what the owner wrote. */
  exact: boolean;
}
/** The same word, give or take a slip in a long one. */
export const same = (a: string, b: string) => a === b || (Math.min(a.length, b.length) > 5 && editDistance(a, b, 1) < 2);

/** Finds the owner's answer to a question, or two if it asked two things. `leave` can turn one down. When several fit equally well, `which` holds their questions. */
export function ownAnswers(list: readonly OwnAnswer[]) {
  const known = list.flatMap((answer) => answer.ask.map((q) => ({ answer, text: normalize(q), words: askWords(q), sort: sortOf(q) })));
  return function find(question: string, leave: (m: Match) => boolean = () => false): { say: string; which?: string[] } | null {
    const exact = known.find((k) => k.text === normalize(question));
    if (exact && !leave({ about: exact.words, more: false, less: false, turned: false, exact: true })) return { say: exact.answer.say };
    const words = askWords(question);
    if (COMMAND.test(normalize(question))) return null;
    const sort = sortOf(question);
    // "When is it?"
    if (!words.length) {
      const k = /^(when|where) (is|was|will) (it|this|that)( be)?\b/.test(normalize(question)) ? known.find((x) => x.sort === sort && x.words.length === 1 && THING.has(x.words[0])) : null;
      return k ? { say: k.answer.say } : null;
    }
    const wholeThing = /\b(it|this|that|you|everything)\b/.test(normalize(question)) || words.some((w) => THING.has(w));
    let best: { answer: OwnAnswer; whole: boolean }[] = [];
    let top = 0;
    for (const k of known) {
      const said = k.words.includes("price") ? words.filter((w) => !FOR_WHOM.has(w) || k.words.includes(w)) : words;
      const rest = said.filter((w) => !k.words.some((x) => same(x, w)));
      const missing = k.words.filter((x) => !said.some((w) => same(x, w)));
      const other = rest.filter((w) => !WHOLE.has(w));
      // "Is it open on Monday?" is the same question as "When is the festival open?"
      const equal = (!rest.length && !missing.length) || (wholeThing && !other.length && missing.every((w) => WHOLE.has(w)) && !k.words.every((w) => WHOLE.has(w)));
      if (!fits(k.sort, sort, equal)) continue;
      // "What's on this weekend?" isn't "Where is the festival?"
      if (k.words.every((w) => WHOLE.has(w)) && k.sort !== sort && k.sort !== "any") continue;
      if (rest.length && !equal && (missing.length || k.words.every((w) => WHOLE.has(w)))) continue;
      // "Dogs?" is enough for "Can dogs come on the bus?", but "how much is it?" isn't enough for the price of parking.
      if (missing.some((w) => !WHOLE.has(w)) && said.every((w) => WHOLE.has(w) || EACH.has(w))) continue;
      if (!equal && said.every((w) => WHOLE.has(w))) continue;
      if (leave({ about: k.words, more: rest.some((w) => !WHOLE.has(w)), less: missing.some((w) => !WHOLE.has(w)), turned: k.sort !== "any" && k.sort !== sort, exact: false })) continue;
      const score = (2 * (said.length - rest.length)) / (said.length + k.words.length);
      if (score > top) best = [];
      if (score >= top && !best.some((b) => b.answer === k.answer)) best.push({ answer: k.answer, whole: !missing.length });
      top = Math.max(top, score);
    }
    // "How much is it, and is food included?" gets both. Otherwise two that fit equally well means it isn't clear.
    if (best.length === 1 || (best.length && top === 1)) return { say: best[0].answer.say };
    if (best.length === 2 && best.every((b) => b.whole)) return { say: best.map((b) => b.answer.say).join(" ") };
    const which = best.flatMap((b) => b.answer.ask.find((q) => /\?$/.test(q)) ?? []);
    if (which.length) return which.length === best.length && which.length < 4 ? { say: `Do you mean ${which.map((q) => `"${q}"`).join(which.length > 2 ? ", or " : " or ")}`, which } : null;
    // "Is it free?" has its answer in the price.
    return /^(is|are)\b/.test(normalize(question)) && words.includes("free") && words.every((w) => w === "free" || WHOLE.has(w)) ? find(question.replace(/\bfree\b/i, "price"), leave) : null;
  };
}
