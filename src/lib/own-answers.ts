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
    "take accept offer provide have welcome people visitor guest customer somebody someone everyone anyone anybody still during while when where time cant cannot dont isnt arent wont"
  ).split(" "),
);
/** Different words for the same thing. The first one stands for the rest. */
const ALIKE = (
  "dog puppy pet animal|bag backpack rucksack purse handbag luggage suitcase|wifi internet|price cost fee charge pay payment|rain raining weather wet storm|" +
  "kid child children toddler baby|photo picture camera selfie|toilet restroom bathroom washroom|phone call|refund refunded refundable|" +
  "cancel cancellation canceled cancelled|start begin|end finish finished|duration last|age old|license licence|wheelchair accessible accessibility disabled disability|" +
  "stroller pram pushchair|parking park|tip gratuity|smoke smoking vape vaping|meet meeting|food lunch dinner breakfast snack meal eat|card credit debit|" +
  "tour trip experience excursion outing|festival fair event weekend"
).split("|");
const ONE_WORD = new Map(ALIKE.flatMap((group) => group.split(" ").map((w, _, all) => [w, all[0]] as const)));
/** Words for the whole thing. On their own they don't say what a question is about. */
export const WHOLE: ReadonlySet<string> = new Set("tour festival stop place map guide day today tomorrow tonight morning afternoon evening monday tuesday wednesday thursday friday saturday sunday".split(" "));
/** Things every place has its own answer to: "how much is it?" can't be answered with the price of parking. */
export const EACH: ReadonlySet<string> = new Set("price free ticket open close start end duration hour".split(" "));
/** "How much are tickets for students?" is still just the price. */
const FOR_WHOM = new Set("ticket entry admission kid adult student senior pensioner group person family couple each".split(" "));

/** What a question is about, in as few words as possible: "Is it OK to bring a dog?" and "Are pets allowed?" are both just "dog". */
export function askWords(s: string): string[] {
  const t = ` ${normalize(s)} `
    .replace(/ wi fi /g, " wifi ")
    .replace(/ money back /g, " refund ")
    .replace(/ get(ting)? around /g, " transport ")
    .replace(/ (whats?|which things) (is |are )?(cant|cannot|isnt allowed|arent allowed|not allowed|not to|prohibited|forbidden)\b/g, " banned")
    .replace(/ (bring|take|wear|pack) (anything|something) /g, " packing ")
    .replace(/ what (else )?(to|((should|do|can|must|would|could) (i|we|you|people|guests|visitors)( need to| have to)?)) (bring|take|wear|pack) /g, " packing ")
    .replace(/ how (long|much (longer|time)|many (hours|minutes)) /g, " duration ")
    .replace(/ how much /g, " price ")
    .replace(/ what (hour|day|date) /g, " ");
  return [...new Set(contentWords(t).map((w) => ONE_WORD.get(w) ?? w).filter((w) => !ASKING.has(w)))];
}

/** "Where does it start?" and "when does it start?" want different answers. Just "parking" goes with either. */
type Sort = "search" | "where" | "when" | "" | "any";
const sortOf = (s: string): Sort => {
  const t = normalize(s);
  if (/\b(somewhere|anywhere|something|places?|nearest|closest|near|nearby)\b/.test(t)) return "search";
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

/** Finds the owner's answer to a question, or two if it asked two things. `leave` can turn one down, given what it's about, and whether the question asked for more or said less than that. */
export function ownAnswers(list: readonly OwnAnswer[]) {
  const known = list.flatMap((answer) => answer.ask.map((q) => ({ answer, text: normalize(q), words: askWords(q), sort: sortOf(q) })));
  const same = (a: string, b: string) => a === b || (Math.min(a.length, b.length) > 5 && editDistance(a, b, 1) < 2);
  return function find(question: string, leave: (about: string[], more: boolean, less: boolean) => boolean = () => false): string | null {
    const exact = known.find((k) => k.text === normalize(question));
    if (exact) return exact.answer.say;
    const words = askWords(question);
    if (!words.length || COMMAND.test(normalize(question))) return null;
    const sort = sortOf(question);
    let best: { answer: OwnAnswer; whole: boolean }[] = [];
    let top = 0;
    for (const k of known) {
      const said = k.words.includes("price") ? words.filter((w) => !FOR_WHOM.has(w) || k.words.includes(w)) : words;
      const rest = said.filter((w) => !k.words.some((x) => same(x, w)));
      const missing = k.words.filter((x) => !said.some((w) => same(x, w)));
      const equal = !rest.length && !missing.length;
      if (!fits(k.sort, sort, equal)) continue;
      if (rest.length && (missing.length || k.words.every((w) => WHOLE.has(w)))) continue;
      // "Dogs?" is enough for "Can dogs come on the bus?", but "how much is it?" isn't enough for the price of parking.
      if (missing.some((w) => !WHOLE.has(w)) && said.every((w) => WHOLE.has(w) || EACH.has(w))) continue;
      if (!equal && said.every((w) => WHOLE.has(w))) continue;
      if (leave(k.words, rest.some((w) => !WHOLE.has(w)), missing.some((w) => !WHOLE.has(w)))) continue;
      const score = (2 * (said.length - rest.length)) / (said.length + k.words.length);
      if (score > top) best = [];
      if (score >= top && !best.some((b) => b.answer === k.answer)) best.push({ answer: k.answer, whole: !missing.length });
      top = Math.max(top, score);
    }
    // "How much is it, and is food included?" gets both. Otherwise two that fit equally well means it isn't clear.
    if (best.length) return best.length === 1 || top === 1 ? best[0].answer.say : best.length === 2 && best.every((b) => b.whole) ? best.map((b) => b.answer.say).join(" ") : null;
    // "Is it free?" has its answer in the price.
    return /^(is|are)\b/.test(normalize(question)) && words.includes("free") && words.every((w) => w === "free" || WHOLE.has(w)) ? find(question.replace(/\bfree\b/i, "price"), leave) : null;
  };
}
