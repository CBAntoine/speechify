/**
 * What the free guide knows about losing things for good: which story mission closes a chapter,
 * what goes with it and what to do first. The facts are in data/missables.json.
 *
 * Pure on purpose (see find.ts), so Node's test runner can load it.
 */
import { asStems, contentWords } from "./find.ts";
import type { GuideContext, Plan } from "./guide-brain";
import type { Missable, MissableChapter, MissablesFile } from "./types";

export const MISSABLES_PAGE = "/gta-6-missables";

/** What ticks one off. With a pin it's the pin's own tick, so the page and the map always agree. */
export const missKey = (x: Pick<Missable, "id" | "pin">): string => x.pin ?? `miss:${x.id}`;
/** The ones that need a key of their own. */
export const missKeys = (f: MissablesFile): string[] => f.chapters.flatMap((c) => c.items.filter((x) => !x.pin).map(missKey));

/** The chapter and the line for a find, or for one item of a set. A set with several lines gives none for the set itself. */
export function missOf(f: MissablesFile, ref: string): { chapter: MissableChapter; item: Missable } | null {
  for (const chapter of f.chapters) {
    const item = chapter.items.find((x) => x.pin === ref);
    if (item) return { chapter, item };
  }
  return null;
}

const NUMBER: Record<string, number> = { "1": 1, one: 1, first: 1, "2": 2, two: 2, second: 2, "3": 3, three: 3, third: 3, "4": 4, four: 4, fourth: 4, "5": 5, five: 5, fifth: 5, last: 5, final: 5 };
const N = "(1|2|3|4|5|one|two|three|four|five)";
const NTH = "(first|second|third|fourth|fifth|last|final)";
/** Final Chapter is also a biker gang. */
const CHAPTER = new RegExp(`\\bchapter ${N}\\b|\\b${NTH} chapter\\b(?! (?:bikers?|gang|hideouts?|mc|motorcycle|club|clubhouse|members?)\\b)`);
/** "Before chapter 4", "into chapter 2", "when chapter 3 starts": the chapter that's ending is the one before. */
const NEXT_ONE = new RegExp(
  `\\b(?:before|until|till|to|into|enter(?:ing)?|reach(?:ing)?|start(?:ing)?|begin(?:ning)?)(?: (?:i|you|we|my|the|start|starting|begin|beginning|beginning of|start of|get to|getting to|go to|going to|move to|reach|enter))* chapter ${N}\\b(?! (?:ends?|is over|is done|finishes))|\\bchapter ${N} (?:starts|begins)\\b`,
);

/** The mission that ends each chapter. "Checking out this map" is somebody checking out this map. */
const MISSIONS: [RegExp, number][] = [
  [/\btourist trap\b/, 1],
  [/\bchecking out\b(?! (?:the|this|that|these|those|your|my|our|some|a|an|all|every|what|how|where)\b)|\bmov(?:e|ing) to vice city\b/, 2],
  [/\bcartel heist\b/, 3],
  [/\bsunset\b(?! \w*(?:harbou?r|house|strip|drive|avenue|beach|lounge)\b)/, 4],
];
/** The home that goes with each chapter. */
const HOMES: [RegExp, number][] = [
  [/\b(?:starlet )?motel\b/, 2],
  [/\b(?:bayside )?apartment\b/, 3],
  [/\by hotel\b/, 4],
  [/\bjason house\b|\bjasons house\b|\b(?:key lento|first) house\b|\bhouse in key lento\b/, 1],
];

/** "I'm in chapter 2", "just started chapter three", or only "chapter 2": where somebody is. */
const IM = "(?:(?:i|we)(?: am| are| have)? )?(?:(?:still|only|just|already|now|almost|about|probably) )*";
const IN = new RegExp(`^${IM}(?:(?:in|on|at|into|playing|doing|reached|started|starting|entered|hit|got to|up to) )?(?:(?:the )?(?:very )?(?:start|beginning|end|middle|half ?way) (?:of|through) )?(?:the )?(?:chapter ${N}|${NTH} chapter)$`);
/** "I finished chapter 1" is somebody in the next one. */
const PAST = new RegExp(`^${IM}(?:finished|completed|beat|beaten|done|did|through|past)(?: with| playing)? (?:the )?(?:chapter ${N}|${NTH} chapter)$`);
/** Replies to "which chapter are you in?", and only then: a number, a home, or no idea. "Chapter too" and "chapter for" are how a phone hears 2 and 4. */
const ONLY_NUMBER = new RegExp(`^${IM}(?:(?:in|on|at) )?(?:the |number )?(?:${N}|${NTH})(?: one)?$`);
const HEARD: Record<string, number> = { "chapter to": 2, "chapter too": 2, "chapter for": 4, "chapter won": 1 };
const JUST_STARTED = /\bprologue\b|\bhavent (?:even )?(?:started|played|begun)\b|^(?:i |we )?(?:am |have )?(?:(?:only|just) )*(?:started|starting|began|begun|beginning)(?: (?:the game|it|playing|out|yesterday|today))*$|^(?:at )?the (?:very )?(?:start|beginning)$/;
const ALL_DONE = /\b(?:finished|beat|beaten|completed|done with|after|past) (?:the )?(?:main )?(?:story|game|campaign|it|everything|ending|end)\b|\bpost ?game\b/;
const LIVING: [RegExp, number][] = [
  [/\bmotel\b/, 2],
  [/\bapartment\b/, 3],
  [/\bhotel\b/, 4],
  [/\bhouse\b|\bkey lento\b/, 1],
];
/** Nothing but the home itself: "is Jason's house missable", "do I lose the motel room". */
const JUST_HOME = /^(?:(?:is|are|can|could|will|do|does|did|i|we|you|the|my|our|jasons?|lucia|key lento|starlet|bayside|y|house|home|motel|hotel|apartment|room|missable|miss|missed|lose|lost|keep|kept|gone|permanently|for good|forever) ?)+$/;
const UNSURE = /\b(?:dont|do not|didnt|cant|cannot) (?:really |even )?(?:know|remember|tell)\b|\bnot (?:so |really |quite )?sure\b|\bno (?:idea|clue)\b|\bidk\b|\bwho knows\b/;
/** What people say around it. */
const AROUND = /^(?:(?:ok|okay|well|so|um|uh|hey|hi|sol|yeah|yes|right|now|currently|maybe|i think|i guess|it is|that is) )+|(?: (?:now|right now|currently|at the moment|i think|i guess|still|please|already))+$/g;

const LOSS = /\b(?:los(?:e|es|ing|t)|ke(?:ep|eps|pt)|carr(?:y|ies|ied)|transfers?|transferred|gone|disappears?|disappeared|vanish(?:es|ed)?|wiped|resets?|goes away|taken away|take away)\b/;
const MISS = /\bmiss(?:able|ables|ed|ing)?\b/;
const NO_RETURN = /\bpoints? of no return\b|\bno (?:going|turning|way) back\b|\block(?:ed|s)? (?:me |you |us )?out\b/;
const BEFORE = /\bbefore\b|\bby the end of\b|\b(?:first|beforehand)$/;
const WANTS = /\b(?:what|anything|something|things?|stuff|should|need|must|have to|got to|do|get|grab|finish|complete|checklist|to ?do)\b/;
const STARTS = /^(?:what|which) chapter (?:is|does)\b|^(?:when|how|where)\b.*\b(?:starts?|begins?|opens?|unlocks?|triggers?|appears?|get to|play)\b/;
const COSTS = /\bhow much (?:money |cash )?(?:do|does|should|will|is)\b.*\b(?:need|cost|have|take)\b|\b15000\b|\b15 000\b/;
const GO_AHEAD = /^(?:should|can|could) (?:i|we) (?:just |already |now )?(?:start|do|play|begin|go ahead|go on)\b|^what happens (?:if|when|after|in|during)\b|^is it (?:safe|ok|okay|fine|too early)\b/;
/** Asked for in general, with no chapter named. */
const GENERAL = /^(?:(?:gta ?6 |the |a |full |complete )*missables?(?: list| guide| checklist)?|(?:is|are) (?:there )?(?:any|some|every)?(?:thing|things|stuff|items?|content)?(?: \w+){0,2} missable|(?:what|which)(?: (?:things?|stuff|items?|content|parts?))? (?:is|are|can be|could be) (?:easily |permanently )?(?:missable|missed|lost)(?: for good| forever)?|(?:what|which)(?: things| stuff| items)? (?:can|could|will|might|do) (?:i|you|we) (?:permanently )?(?:miss|lose)(?: out on)?(?: for good| forever| permanently)?|(?:can|could|will) (?:i|you|we) (?:permanently )?(?:miss|lose) (?:any|some|every)?(?:thing|stuff|things)(?: for good| forever| permanently)?|(?:show|list|tell)(?: me)?(?: all)?(?: about)?(?: the)? missables?)(?: in (?:the |this )?(?:game|gta ?6|story))?$/;
/** "Can I miss a trophy?", "is 100% missable?" */
const FOR_GOOD = /^(?:is|are|can|could|do|does|will|which|what)\b.*\b(?:troph(?:y|ies)|achievements?|(?:100|hundred)(?= percent\b| missable\b)|for 100$|completion|platinum)\b/;
/** The same for one kind of thing. */
const KINDS: [RegExp, Missable["kind"], string][] = [
  [/\b(?:guns?|weapons?|pistols?|rifles?|shotguns?)\b/, "gun", "one-off guns"],
  [/\b(?:cars?|vehicles?)\b/, "car", "cars"],
  [/\b(?:side ?)?(?:jobs?|missions?|quests?)\b|\bstrangers?\b/, "job", "side jobs"],
  [/\b(?:items?|collectibles?|magazines?|clothes|clothing)\b/, "item", "small things"],
];
/** What somebody can ask to keep, one thing at a time. */
const ASKS: [RegExp, keyof MissableChapter["asks"]][] = [
  [/\b(?:money|cash|savings|bank|buckme|balance)\b/, "money"],
  [/\b(?:guns?|weapons?|pistols?|rifles?|shotguns?|loadout)\b/, "guns"],
  [/\b(?:cars?|vehicles?|bikes?|rides?|boats?)\b/, "cars"],
  [/\b(?:clothes|clothing|outfits?|wardrobe)\b/, "clothes"],
  [/\b(?:house|home|motel|apartment|hotel|safe ?house|room)\b/, "home"],
];
/** Every word of a question about one kind: "which side missions are missable", "missable guns". */
const KIND_ONLY = /^(?:(?:what|which|are|is|there|any|all|a|an|my|the|some|show|me|list|tell|about|of|can|could|will|i|you|we|be|side|unique|special|one|off|gta|6|gta6|in|game|story|missables?|miss|missed|lose|lost|permanently|forever|for|good|guns?|weapons?|pistols?|rifles?|shotguns?|cars?|vehicles?|jobs?|missions?|quests?|strangers?|items?|collectibles?|magazines?|clothes|clothing) ?)+$/;
/** "Where did all my money go?" */
const BROKE =
  /\b(?:where did|what happened to|why did i lose|why did (?:it|they|the game) take|i (?:have |just )*lost)\b.*\b(?:all )?(?:of )?(?:my|the) (?:money|cash)\b|\b(?:my|the) (?:money|cash) (?:is |are |has |just )*(?:all )?(?:gone|disappeared|vanished)\b/;

/** "Is Pilot Pete's rifle missable?", with the words that only do the asking. */
const ABOUT_ONE = /^(?:is|are|was|can|could|do|does|did|will)\b.*\bmiss(?:able|ed)?\b/;
const ASKING = /^(?:miss|missable|missed|missing|permanently|forever|good|later|still|end|possible|thi|gta6)$/;

/** Words in those names that don't say which one is meant. "Are cards missable?" is about all 480. */
const BROAD = /^(?:put|get|family|drink|favor|house|ready|lucia|card|magazine|motel|rent|engine|police|garage|free|pistol|rifle|shotgun|revolver|race|stolen|apartment|call|prison|rooftop|party|pitch|two|three|five|\d+)$/;

/** "a, b and c", or "a; b; c" when one of them has an "and" or a comma of its own. */
const join = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : xs.some((x) => /,| and /.test(x)) ? xs.join("; ") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
/** A name in the middle of a sentence: "The Capri police shotgun" loses its capital, "Vanessa's Growler" keeps it. */
const inside = (name: string) => name.replace(/^(?:The|A|An|Two|Three|Four|Five|Six|Get|Put)\b/, (w) => w.toLowerCase());
const upper = (s: string) => s[0].toUpperCase() + s.slice(1);
const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
const count = (n: number) => ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"][n] ?? String(n);

/** "Yes. Get it during \"Safe Word\"." "Yes. Do it as soon as it appears." Maybe, when guides disagree. */
const deadline = (x: Missable) => {
  const verb = x.kind !== "gun" && x.kind !== "item" ? "Do it" : /^(?:Two|Three|Four|Five|Six)\b|s$/.test(x.name) ? "Get them" : "Get it";
  return `${x.confidence === "confirmed" && !/to be safe$/.test(x.until) ? "Yes" : "Maybe"}. ${verb} ${lower(x.until)}.`;
};

export interface MissTalk {
  /** An answer about losing things for good. Null when that's not what was asked. */
  answer(t: string, ctx: GuideContext): Plan | null;
  /** "Is Monty's pistol missable?", for a find or one item of a set. Null when the list doesn't have it. */
  about(id: string, item: number | null): Plan | null;
  /** "Can you miss the safes?", when nothing on the map goes by that name. */
  general(): Plan;
}

export function missTalk(file: MissablesFile): MissTalk {
  const { chapters } = file;
  const last = Math.max(...chapters.map((c) => c.n)) + 1;
  const page = (c?: MissableChapter) => ({ href: `${MISSABLES_PAGE}${c ? `#chapter-${c.n}` : ""}`, label: c ? `Chapter ${c.n}, one by one` : "Everything you can miss" });
  const pins = (xs: Missable[]) => [...new Set(xs.flatMap((x) => x.pin ?? x.see ?? []))];

  /** The finds in question on the map, with the page underneath. */
  function shown(xs: Missable[], c?: MissableChapter): Pick<Plan, "act" | "remember" | "link"> {
    const each = pins(xs);
    if (each.length < 2) return { act: { type: "link", ...page(c) } };
    // The map lists whole finds. "Next one" goes through them item by item.
    const ids = [...new Set(each.map((p) => p.split("/")[0]))];
    return { act: { type: "list", ids }, remember: { pinId: null, item: null, list: each, listPos: -1 }, link: page(c) };
  }

  const nextChip = (c: MissableChapter) => (c.n + 1 < last ? `What can I miss in Chapter ${c.n + 1}?` : "What can I miss in Chapter 1?");

  /** "What should I do before Tourist Trap?" */
  function before(c: MissableChapter, ctx: GuideContext): Plan {
    const left = c.items.filter((x) => !ctx.found.has(missKey(x)));
    const done = c.items.length - left.length;
    const chips = [`What do I lose after Chapter ${c.n}?`, `When does ${c.mission} start?`, nextChip(c)];
    if (!left.length) return { act: { type: "link", ...page(c) }, reply: { text: `You've ticked off everything for Chapter ${c.n}. Make a manual save, then start "${c.mission}".`, chips } };
    const lead = `${done ? `${done} of ${c.items.length} done. Still to do before` : "Before"} "${c.mission}", which ends Chapter ${c.n}:`;
    const head = left.slice(0, 4).map((x) => x.short);
    const rest = left.length - head.length;
    return {
      ...shown(left, c),
      reply: {
        text: `${lead} ${join(left.map((x) => x.short))}. Make a manual save first.`,
        speak: rest ? `${lead} ${head.join(", ")}. The other ${rest === 1 ? "one is" : `${rest} are`} on your screen.` : `${lead} ${join(head)}.`,
        chips,
      },
    };
  }

  /** "What do I lose when I start Checking Out?", and "do I keep my guns?" about one thing. */
  function loses(c: MissableChapter, t: string): Plan {
    const thing = ASKS.find(([re]) => re.test(t))?.[1];
    return {
      act: { type: "link", ...page(c) },
      reply: { text: (thing && c.asks[thing]) ?? c.said, chips: [`What should I do before ${c.mission}?`, `When does ${c.mission} start?`] },
    };
  }
  const starts = (c: MissableChapter): Plan => ({
    act: { type: "link", ...page(c) },
    reply: { text: c.opens, chips: [`What should I do before ${c.mission}?`, `What do I lose after Chapter ${c.n}?`] },
  });
  const nothingLeft = (): Plan => ({
    act: { type: "link", href: `${MISSABLES_PAGE}#chapter-${last}`, label: `Chapter ${last}` },
    reply: { text: file.after.said, chips: ["Can you keep playing after the story?", `What can I miss in Chapter ${last - 1}?`] },
  });

  function general(): Plan {
    const list = shown(chapters.flatMap((c) => c.items));
    return {
      ...list,
      remember: { ...list.remember, asks: "chapter" },
      reply: {
        text: `Nothing that counts toward 100% or a trophy. But ${chapters.length === 1 ? "one story mission closes" : `${count(chapters.length).toLowerCase()} story missions close`} things for good: ${join(chapters.map((c) => `"${c.mission}"`))}, each at the end of a chapter. Which chapter are you in?`,
        speak: `Nothing that counts toward 100% or a trophy. But ${count(chapters.length).toLowerCase()} story missions close things for good, one at the end of each chapter. Which chapter are you in?`,
        chips: chapters.map((c) => `Chapter ${c.n} missables`),
      },
    };
  }

  /** Sol asked which chapter they're in and they can't say. */
  const howToTell = (): Plan => ({
    act: { type: "link", ...page() },
    remember: { asks: "chapter" },
    reply: {
      text: `Go by where you live. ${upper(chapters.map((c) => `${c.lives} is Chapter ${c.n}`).join(", "))}. The pause menu has it too, under Progress and then Story Recap.`,
      chips: chapters.map((c) => `Chapter ${c.n} missables`),
    },
  });

  /** The chapter somebody says they're in. `asked`: Sol just asked, so a bare "two" or "the motel" will do. */
  function whereabouts(t: string, asked: boolean): number | null {
    const s = t.replace(AROUND, "");
    const m = !asked && /^(?:the )?final chapter$/.test(s) ? null : s.match(IN);
    if (m) return NUMBER[m[1] ?? m[2]];
    const past = s.match(PAST);
    if (past) return Math.min(NUMBER[past[1] ?? past[2]] + 1, last);
    if (!asked) return null; // From here on, only replies.
    const bare = s.match(ONLY_NUMBER);
    if (bare) return NUMBER[bare[1] ?? bare[2]];
    if (HEARD[s]) return HEARD[s];
    if (JUST_STARTED.test(s)) return 1;
    if (ALL_DONE.test(s)) return last;
    // "Still at the motel." A question about it is something else.
    return s.split(" ").length <= 8 && !/^(?:where|what|how|when|who|which|can|is|do|does|show|take|route)\b/.test(s) ? (LIVING.find(([re]) => re.test(s))?.[1] ?? null) : null;
  }

  const noReturn = (): Plan => ({
    act: { type: "link", ...page() },
    reply: {
      text: `There ${chapters.length === 1 ? "is one" : `are ${count(chapters.length).toLowerCase()}`}: ${join(chapters.map((c) => `"${c.mission}" ends Chapter ${c.n}`))}. Make a manual save before each, because no mission can be replayed.`,
      chips: chapters.map((c) => `What do I lose after Chapter ${c.n}?`),
    },
  });

  function ofKind(kind: Missable["kind"], name: string): Plan | null {
    const by = chapters.map((c) => ({ c, xs: c.items.filter((x) => x.kind === kind) })).filter((x) => x.xs.length);
    const all = by.flatMap((x) => x.xs);
    if (!all.length) return null;
    const head = `${count(all.length)} ${all.length === 1 ? name.replace(/s$/, "") : name} you can miss.`;
    return {
      ...shown(all),
      reply: {
        text: `${head} ${by.map(({ c, xs }) => `Chapter ${c.n}: ${join(xs.map((x) => inside(x.name)))}.`).join(" ")}`,
        speak: `${head} ${all.length > 4 ? "They're all on your screen, chapter by chapter." : `${upper(join(all.map((x) => inside(x.name))))}.`}`,
        chips: ["Is anything else missable?", "Is there a point of no return?"],
      },
    };
  }

  /** "Is it missable?" for one line of the list. */
  function one(c: MissableChapter, x: Missable): Plan {
    const [pin, n] = (x.pin ?? x.see ?? "").split("/");
    const item = n === undefined ? null : Number(n);
    return {
      ...(pin
        ? { act: { type: "pin", id: pin, ...(item !== null && { item }) }, remember: { pinId: pin, item, spoilerFor: null }, link: page(c) }
        : { act: { type: "link", href: `${MISSABLES_PAGE}#${x.id}`, label: x.name } }),
      reply: { text: `${deadline(x)} ${x.how}`, speak: deadline(x), chips: [`What else can I miss in Chapter ${c.n}?`, "Is there a point of no return?"] },
    };
  }
  const lines = chapters.flatMap((c) => c.items.map((x) => ({ c, x, name: asStems(x.name), says: asStems(`${x.name} ${x.short} ${x.how}`) })));
  /** The one line that has every word of the question. One word alone has to be in its name. */
  function named(t: string) {
    const words = contentWords(t).filter((w) => !ASKING.test(w));
    if (!words.length || (words.length === 1 && BROAD.test(words[0]))) return null;
    const hits = lines.filter((l) => words.every((w) => (words.length > 1 ? l.says : l.name).includes(` ${w} `)));
    return hits.length === 1 ? hits[0] : null;
  }

  /** The chapter a question is about: by its number, by the mission that ends it, or by the home you leave. */
  function chapterIn(t: string): { n: number; mission: boolean } | null {
    const mission = MISSIONS.find(([re]) => re.test(t));
    if (mission) return { n: mission[1], mission: true };
    const next = t.match(NEXT_ONE);
    if (next) return { n: NUMBER[next[1] ?? next[2]] - 1, mission: false };
    const m = t.match(CHAPTER);
    return m ? { n: NUMBER[m[1] ?? m[2]], mission: false } : null;
  }

  return {
    general,
    about(id, item) {
      const hit = (item != null ? missOf(file, `${id}/${item}`) : null) ?? missOf(file, id);
      return hit && one(hit.chapter, hit.item);
    },

    answer(t, ctx) {
      if (BROKE.test(t)) {
        const c = chapters[0];
        return {
          act: { type: "link", ...page(c) },
          reply: {
            text: `If Chapter 1 just ended, it's part of the story: your cash and Jason's BuckMe balance go, and up to $5,000 in Family Savings stays. Otherwise you died or got arrested, which costs you the cash you carry.`,
            chips: ["How do I make money fast?", "What do I lose after Chapter 1?"],
          },
        };
      }
      const asked = ctx.asks === "chapter";
      const at = whereabouts(t, asked);
      if (at) {
        const there = chapters.find((x) => x.n === at);
        return there ? before(there, ctx) : nothingLeft();
      }
      if (asked && UNSURE.test(t)) return howToTell();
      const said = chapterIn(t);
      const c = said && chapters.find((x) => x.n === said.n);
      // "Is this missable?" is about whatever is open.
      const pinned = !!ctx.pinId && /\b(?:it|this|that|these|them|here)\b/.test(t);
      const story = !!said && !said.mission && /^what (?:happens|goes on|is going on) (?:in|during)\b/.test(t);
      if (story) {
        const told = c ? loses(c, "") : nothingLeft();
        return { ...told, reply: { ...told.reply, text: `No story spoilers from me. ${told.reply.text}` } };
      }
      if (said && !c) return said.n === last && (MISS.test(t) || NO_RETURN.test(t) || LOSS.test(t)) ? nothingLeft() : null;
      if (c) {
        if (said.mission && (STARTS.test(t) || COSTS.test(t))) return starts(c);
        if (LOSS.test(t) && !/\bmiss/.test(t)) return loses(c, t);
        if (MISS.test(t) || (BEFORE.test(t) && WANTS.test(t)) || new RegExp(`^(?:what (?:should|can|could|must|do|to) (?:i |you |we )?(?:do |get )?|(?:things|stuff|everything) to do |checklist )(?:first )?(?:in|during|for) (?:the )?chapter ${N}$|^(?:gta ?6 )?chapter ${N} (?:checklist|to ?do(?: list)?)$`).test(t)) return before(c, ctx);
        if (NO_RETURN.test(t) || (said.mission && GO_AHEAD.test(t)) || (said.mission && /^(?:the )?(?:tourist trap|checking out|cartel heist)(?: mission)?$/.test(t))) return loses(c, t);
        return null;
      }
      const home = /^(?:can|could|is it possible|am i able|will i be able)\b.*\bback\b/.test(t) || ((MISS.test(t) || LOSS.test(t)) && JUST_HOME.test(t)) ? HOMES.find(([re]) => re.test(t))?.[1] : undefined;
      if (home) return loses(chapters.find((x) => x.n === home)!, t);
      if (pinned) return MISS.test(t) ? this.about(ctx.pinId!, ctx.item ?? null) : null;
      if (/^(?:is|are) (?:it|this|that|these|those|they)(?: \w+)? missable$/.test(t)) return general();
      if (NO_RETURN.test(t)) return noReturn();
      if (GENERAL.test(t) || (MISS.test(t) && FOR_GOOD.test(t))) return general();
      if (/\bmiss(?:able|ables|ed)?\b/.test(t) && KIND_ONLY.test(t)) {
        const kind = KINDS.find(([re]) => re.test(t));
        if (kind) return ofKind(kind[1], kind[2]);
      }
      const line = ABOUT_ONE.test(t) ? named(t) : null;
      if (line) return one(line.c, line.x);
      return null;
    },
  };
}
