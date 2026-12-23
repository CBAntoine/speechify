/**
 * What the free guide knows about 100% completion and the trophies. Same rule as the rest of
 * it (guide-brain.ts): only what's in the site's own data, and "I don't know" beats a guess.
 *
 * Pure on purpose (see find.ts), so Node's test runner can load it.
 */
import { TextIndex, contentWords, normalize, plainText } from "./find.ts";
import { CHECKLIST_PAGE, TROPHY_PAGE, amount, completionOf, doneByItself, goalKey, isDone, midSentence, refsOf, rulesFor, ticked, trophyKey } from "./goal-logic.ts";
import type { Act, GuideContext, Plan } from "./guide-brain";
import type { Goal, GoalsFile, MapLocation, Trophy } from "./types";

const TROPHY = /\b(troph(?:y|ies)|achievements?|gamer ?scores?)\b/g;
/** Also the colour of half the watches and one mullet, so it only means the trophy when nothing else is named. */
const PLATINUM = /\bplatinum\b/g;
const FULL = /\b(?:(?:100|(?:one |a )?hundred) ?(?:percent(?:ing|ed)?|per cent)|completion(?:ist)?)\b/g;
/** Words around a name that don't help to find it. */
const FILLER =
  /\b(how|many|much|get|got|getting|earn(?:ed)?|unlock(?:ed)?|need(?:ed|s)?|required?|requirements?|counts?|counting|towards?|checklist|list|guide|total|full|complete[ds]?|finish(?:ed)?|have|hidden|secret|playstation|ps5|ps6|xbox|in[ -]?game|mark|un ?mark|tick(?:ed)?|un ?tick|check|off|as|done|just|already|finally|give|gives|worth|part|close|far|away|am|left|remaining|missing|still|next|first|progress|for|the)\b/g;

const ASKING = /^(where|how|what|which|when|who|why|can|could|is|are|was|did|do|does|should|would|will|have i|am i|any|tell|show|list)\b/;
const GOT = /^(?:i |we )?(?:have |just |already |finally )*(?:got|have|earned|unlocked|did|done|finished|completed|beat)\b|\b(?:mark|tick|check|cross)\b.*\b(?:off|done)\b/;
const UNDO = /\b(?:un ?mark|un ?tick|un ?check|(?:dont|do not) have|havent (?:got|done|finished|unlocked))\b/;
const MISSABLE = /\bmissables?\b|\b(?:can|could|do|will|did) (?:i|you|we) (?:be )?(?:miss|locked? out)\b|\b(?:possible|easy) to miss\b|\bmiss(?:ed)? (?:any|some|every)(?:thing)?\b/;
const LEFT = /\b(left|remaining|missing|still|next|first|close|far|progress|my|start|easy|easiest|quick(?:est)?)\b/;

/** Questions about a total, and the line of the checklist that has it. */
const COUNTED: [RegExp, string][] = [
  [/^how many (?:gang |enemy )?(?:hide ?outs?|gangs?)(?: are there| can (?:i|you|we) (?:rob|raid|clear))?$/, "gang-operations"],
  [/^how many banks?(?: are there| can (?:i|you|we) (?:rob|hit))?$/, "bank-jobs"],
  [/^how many (?:street )?races?(?: are there| can (?:i|you|we) (?:do|win|enter))?$/, "races"],
  [/^how many (?:stores?|shops?|places) can (?:i|you|we) (?:rob|hold up|stick up)$/, "stick-ups"],
  [/^how many (?:(?:kinds|types|species) of |different |wild )*(?:animals?|species)(?: species)?(?: are there)?$/, "animals"],
];

const join = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));

export interface GoalTalk {
  /** An answer about 100% or the trophies. Null when that's not what was asked. */
  answer(t: string, ctx: GuideContext): Plan | null;
  /** "How many hideouts are there?", for things the game keeps a total of but the map has no single find for. */
  count(t: string, ctx: GuideContext): Plan | null;
  /** The trophy these words name or describe, when nobody said "trophy" ("how do I steal a tank?"). */
  guess(words: string): { plan: (ctx: GuideContext) => Plan; coverage: number; named: boolean } | null;
  /** "Is the Marbelle Hotel missable?" */
  missable(l: MapLocation): Plan;
  /** For "my progress": one line, once something on either list is done. */
  progressLine(ctx: GuideContext): string;
}

export function goalTalk(goals: GoalsFile, locations: readonly MapLocation[]): GoalTalk {
  const byId = new Map(locations.map((l) => [l.id, l]));
  const rules = rulesFor(goals, (id) => byId.get(id)?.points?.length ?? 0);
  const { completion, trophies } = goals;

  /** What the finds a line points to are called: "the UFO trophy" is named after the find, not the trophy. */
  const findWords = (x: Goal | Trophy) =>
    refsOf(x)
      .map((r) => {
        const [id, n] = r.split("/");
        const l = byId.get(id);
        return l ? (n == null ? `${l.name} ${id.replace(/-/g, " ")} ${(l.tags ?? []).join(" ")}` : (l.points?.[Number(n)]?.name ?? "")) : "";
      })
      .join(" ");
  const goalIndex = new TextIndex<Goal>(completion, (g) => [
    { text: g.name, weight: 4, name: true },
    { text: g.how, weight: 1 },
    { text: findWords(g), weight: 0.8 },
  ]);
  const cups = trophies.filter((t) => t.kind !== "all");
  const cupIndex = new TextIndex<Trophy>(cups, (t) => [
    { text: t.name, weight: 4, name: true },
    { text: t.how, weight: 1 },
    { text: findWords(t), weight: 0.9 },
  ]);
  const cupNames = new Map(trophies.map((t) => [plainText(t.name), t]));
  /** Longest first, so "The Lone Rider" isn't cut short by a trophy called "The". */
  const spelledOut = [...cupNames].flatMap(([name, t]): [string, Trophy][] => [[name, t], ...(name.startsWith("the ") ? [[name.slice(4), t] as [string, Trophy]] : [])]).sort((a, b) => b[0].length - a[0].length);
  const byGoal = new Map(completion.map((g) => [g.id, g]));

  // ---------- Where someone stands ----------
  const goalsLeft = (ctx: GuideContext) => completion.filter((g) => !isDone(rules, goalKey(g.id), ctx.found));
  const cupsLeft = (ctx: GuideContext) => trophies.filter((t) => !isDone(rules, trophyKey(t.id), ctx.found));
  const percent = (ctx: GuideContext) => Math.round(completionOf(completion, rules, ctx.found));

  // ---------- One line of a list ----------
  /** The finds on the map that go with a line. */
  function showFinds(x: Goal | Trophy): Act {
    const at = refsOf(x).filter((r) => byId.has(r.split("/")[0]));
    if (at.length === 1) {
      const [id, n] = at[0].split("/");
      return { type: "pin", id, ...(n == null ? {} : { item: Number(n) }) };
    }
    return at.length ? { type: "list", ids: [...new Set(at.map((r) => r.split("/")[0]))] } : { type: "none" };
  }
  const remember = (act: Act): Plan["remember"] =>
    act.type === "pin" ? { pinId: act.id, item: act.item ?? null, spoilerFor: null } : act.type === "list" ? { pinId: null, item: null, list: act.ids, listPos: -1 } : undefined;

  function goalPlan(g: Goal, ctx: GuideContext, lead = "", named = true): Plan {
    const act = showFinds(g);
    const n = ticked(rules[goalKey(g.id)], ctx.found);
    const mine = isDone(rules, goalKey(g.id), ctx.found) ? "You have this one done." : n ? `You've ticked off ${n} on the map.` : "";
    const need = amount(g);
    const facts = [named && `${g.name}${need ? `: ${need}` : ""}.`, g.how, g.opens ? `It opens in ${g.opens}.` : "", mine].filter(Boolean).join(" ");
    return {
      act,
      remember: remember(act),
      reply: { text: `${lead}${facts} It's worth ${g.weight}% of the game.`, speak: `${lead}${facts}`, chips: ["What's left for 100%?", "How many trophies are there?"] },
      link: { href: `${CHECKLIST_PAGE}#${g.id}`, label: "100% checklist" },
    };
  }

  function cupPlan(t: Trophy, ctx: GuideContext): Plan {
    const act = showFinds(t);
    const have = isDone(rules, trophyKey(t.id), ctx.found);
    const text = [`${t.name.replace(/[.…]+$/, "")} (${t.tier}): ${t.how}`, t.opens ? `It opens in ${t.opens}.` : "", have ? "You have this one ticked." : ""].filter(Boolean).join(" ");
    return {
      act,
      remember: remember(act),
      reply: { text, speak: text.replace(/ \((\w+)\): /, ". "), chips: [...(have ? [] : [`I got the ${t.name.replace(/^The /, "")} trophy`]), "What trophies are left?"] },
      link: { href: `${TROPHY_PAGE}#${t.id}`, label: "All trophies" },
    };
  }

  // ---------- The lists as a whole ----------
  const open = (href: string, label: string): Act => ({ type: "link", href, label });

  function fullPlan(ctx: GuideContext): Plan {
    const share = (id: Goal["group"]) => completion.filter((g) => g.group === id).reduce((n, g) => n + g.weight, 0);
    const pct = percent(ctx);
    const text = `The game counts ${completion.length} things. Finishing the story is ${share("story")}%. Jobs, robberies and sales are ${share("jobs")}%, exploring and activities ${share("explore")}%, and things to log ${share("discover")}%. Nothing on it can be missed.${pct ? ` You're at ${pct}%.` : ""}`;
    return {
      act: open(CHECKLIST_PAGE, "Open the 100% checklist"),
      reply: { text, speak: `The game counts ${completion.length} things, and finishing the story is half of it. Nothing can be missed.${pct ? ` You're at ${pct} percent.` : ""}`, chips: ["What's left for 100%?", "How long does 100% take?", "How many trophies are there?"] },
    };
  }

  function goalsLeftPlan(ctx: GuideContext): Plan {
    const left = goalsLeft(ctx);
    if (left.length === completion.length) {
      const p = fullPlan(ctx);
      const say = (what: string) => `Nothing's ticked yet. ${what} Tick things off on the checklist, or tell me, and I'll keep count.`;
      return { ...p, reply: { text: say(p.reply.text), speak: say(p.reply.speak ?? p.reply.text), chips: ["I finished the story", "How long does 100% take?", "How many trophies are there?"] } };
    }
    if (!left.length) return { act: open(CHECKLIST_PAGE, "Open the 100% checklist"), reply: { text: "All of it's done. That's 100%.", chips: ["What trophies are left?"] } };
    // Biggest first; the lists are already in a sensible order.
    const next = [...left].sort((a, b) => b.weight - a.weight).slice(0, 3);
    const text = `You're at ${percent(ctx)}%, with ${left.length} of ${completion.length} left. Next up: ${join(next.map((g) => (amount(g) ? `${midSentence(g.name)} (${amount(g)})` : midSentence(g.name))))}.`;
    return { act: open(CHECKLIST_PAGE, "Open the 100% checklist"), reply: { text, chips: next.map((g) => `${g.name} for 100%`) } };
  }

  function cupsPlan(): Plan {
    const n = (tier: Trophy["tier"]) => trophies.filter((t) => t.tier === tier).length;
    const text = `There are ${trophies.length}: ${n("platinum")} platinum, ${n("gold")} gold, ${n("silver")} silver and ${n("bronze")} bronze. On Xbox that's ${trophies.reduce((s, t) => s + t.g, 0).toLocaleString("en-US")} G. ${trophies.filter((t) => t.kind === "story").length} come with the story, and none can be missed.`;
    return { act: open(TROPHY_PAGE, "Open the trophy list"), reply: { text, chips: ["What trophies are left?", "Which trophy is the hardest?", "What do I need for 100%?"] } };
  }

  function cupsLeftPlan(ctx: GuideContext): Plan {
    const left = cupsLeft(ctx);
    const have = trophies.length - left.length;
    if (!left.length) return { act: open(TROPHY_PAGE, "Open the trophy list"), reply: { text: "You have all of them. Well played.", chips: ["What's left for 100%?"] } };
    // Things you can go and do right now, on your own.
    const quick = left.filter((t) => t.kind === "trip" && !t.opens).slice(0, 3);
    const text = `${have ? `You have ${have} of ${trophies.length}.` : "None ticked yet."}${quick.length ? ` Quick ones to go and get: ${join(quick.map((t) => t.name))}.` : ` ${left.length} to go.`}`;
    return { act: open(TROPHY_PAGE, "Open the trophy list"), reply: { text, chips: quick.map((t) => `${t.name} trophy`) } };
  }

  function missablePlan(): Plan {
    const some = locations.filter((l) => l.missable && !l.spoiler);
    const safe = "Nothing that counts toward 100% or a trophy can be missed: it can all be done after the story.";
    const text = some.length ? `${safe} ${some.length === 1 ? "One thing" : `${some.length} things`} on the map can be, though: ${join([...some.slice(0, 4).map((l) => l.name), ...(some.length > 4 ? [`${some.length - 4} more`] : [])])}.` : safe;
    return some.length
      ? { act: { type: "list", ids: some.map((l) => l.id) }, remember: { pinId: null, item: null, list: some.map((l) => l.id), listPos: -1 }, reply: { text, chips: some.slice(0, 2).map((l) => `Show ${l.name}`) } }
      : { act: { type: "none" }, reply: { text, chips: ["What do I need for 100%?"] } };
  }

  const helpedBy = <T extends Goal | Trophy>(xs: readonly T[], l: MapLocation) => xs.filter((x) => refsOf(x).some((r) => r.split("/")[0] === l.id));

  /** "Does this count toward 100%?" about whatever is open. */
  function aboutPin(l: MapLocation): Plan {
    const g = helpedBy(completion, l);
    const t = helpedBy(trophies, l);
    const text = [
      g.length ? `Yes. For 100%, it goes toward ${join(g.map((x) => (amount(x) ? `${midSentence(x.name)} (${amount(x)})` : midSentence(x.name))))}.` : t.length ? "Not toward 100%." : "No. It isn't needed for 100% or for any trophy.",
      t.length ? `It helps with ${t.length > 1 ? "these trophies:" : "a trophy:"} ${join(t.map((x) => x.name))}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
    return { act: { type: "none" }, reply: { text, chips: [...t.slice(0, 2).map((x) => `${x.name} trophy`), "What's left for 100%?"] } };
  }

  /** "Is this missable?" about whatever is open. */
  function pinMissable(l: MapLocation): Plan {
    const counts = helpedBy(completion, l).length > 0 || helpedBy(trophies, l).length > 0;
    const when = (l.requirements ?? []).find((r) => /\b(before|until|by the end|only during|limited time)\b/i.test(r));
    const text = l.missable
      ? `Yes. ${when ? `${when.replace(/[.]$/, "")}.` : "Do it when you see it."}${counts ? " The part that counts for 100% or a trophy can still be done later, though." : ""}`
      : counts
        ? "No. It counts for 100% or a trophy, and all of that can still be done after the story."
        : "None of my sources say it can be missed.";
    return { act: { type: "pin", id: l.id }, remember: { pinId: l.id, spoilerFor: null }, reply: { text, chips: ["Is anything missable?", "How do I do it?"] } };
  }

  // ---------- Ticking one off by voice ----------
  function mark(x: { key: string; name: string }, on: boolean, ctx: GuideContext, total: (after: ReadonlySet<string>) => string): Plan {
    if (on && isDone(rules, x.key, ctx.found)) return { act: { type: "none" }, reply: { text: `${x.name} is already ticked.`, chips: ["What's left for 100%?", "What trophies are left?"] } };
    if (!on && !ctx.found.has(x.key)) {
      const why = doneByItself(rules, x.key, ctx.found) ? "is ticked because of the others you've done" : "wasn't ticked";
      return { act: { type: "none" }, reply: { text: `${x.name} ${why}.` } };
    }
    const after = new Set(ctx.found);
    if (on) after.add(x.key);
    else after.delete(x.key);
    return { act: { type: "found", ids: [x.key], found: on }, reply: { text: on ? `Nice. ${x.name} is ticked off. ${total(after)}` : `${x.name} is back on your list.`, chips: ["What's left for 100%?", "What trophies are left?"] } };
  }

  function markStory(g: Goal, ctx: GuideContext): Plan {
    const n = trophies.filter((x) => x.kind === "story").length;
    return mark({ key: goalKey(g.id), name: "The story" }, true, ctx, (after) => `You're at ${Math.round(completionOf(completion, rules, after))}% of the game, and the ${n} story trophies are ticked too.`);
  }

  return {
    missable: pinMissable,

    count(t, ctx) {
      const asked = t.replace(/ (?:in (?:the (?:whole |entire )?)?(?:game|map|state|gta6|leonida)|in total|total|altogether|overall)$/, "");
      const g = byGoal.get(COUNTED.find(([re]) => re.test(asked))?.[1] ?? "");
      if (!g?.of) return null;
      const p = goalPlan(g, ctx, `There are ${g.of}${g.need === g.of ? ", and 100% needs them all" : `. You need ${g.need} for 100%`}. `, false);
      // Several finds are worth showing. One fish isn't "the animals".
      return p.act.type === "list" ? p : { ...p, act: { type: "none" }, remember: undefined };
    },

    answer(t, ctx) {
      const platinum = t.search(PLATINUM) >= 0 && (t.search(TROPHY) >= 0 || !contentWords(t.replace(PLATINUM, " ").replace(FILLER, " ").replace(/\b(?:long|takes?|hours?|hard|difficult|easy|time|game|gta ?6?|progress|left|close|far|go|going|trying|want|you|we|i)\b/g, " ")).length);
      const cupTalk = platinum || t.search(TROPHY) >= 0;
      const fullTalk = t.search(FULL) >= 0;
      const pin = ctx.pinId ? byId.get(ctx.pinId) : undefined;

      const aboutThis = /\b(it|this|that|these|them|here)\b/.test(t);
      if (MISSABLE.test(t)) {
        if (pin && aboutThis && !pin.spoiler) return pinMissable(pin);
        if (cupTalk || fullTalk || /\b(any|anything|something|everything|what|which|stuff|things?|list|show)\b/.test(t)) return missablePlan();
      }
      // "I beat the story" is half the game done, whether or not they say 100%.
      const story = byGoal.get("story");
      if (story && /^(?:i |we )?(?:have |just |already |finally )*(?:finished|completed|beat|beaten|done with)(?: with)? (?:the )?(?:main )?(?:story|campaign|game|story mode)\b(?: already| now| today| yesterday)?$/.test(t)) return markStory(story, ctx);
      if (!cupTalk && !fullTalk) return null;
      if (!cupTalk && /\b(sure|certain|true|legit|confirmed|accurate)\b/.test(t)) return null; // "are you 100% sure?"

      if (cupTalk && /\b(bans?|banned|banning|suspend\w*|suspensions?|reported|permaban\w*)\b/.test(t)) {
        return {
          act: open(`${TROPHY_PAGE}#xbox-suspensions`, "What happened, and the setting"),
          reply: {
            text: "Some Xbox players were suspended for two days because a Chapter 2 achievement has a swear word in its name and Xbox shares achievements by itself. Microsoft called it a mistake on December 14 and is lifting them. To be safe, turn off your Activity Feed: Profile & System, Settings, Preferences, Activity Feed.",
            speak: "Some Xbox players were suspended because a Chapter 2 achievement has a swear word in its name. Microsoft called it a mistake and is lifting them. To be safe, turn off your Activity Feed in the Xbox settings.",
            chips: ["How many trophies are there?"],
          },
        };
      }
      if (/\bcheats?|cheating\b/.test(t)) {
        return { act: { type: "none" }, reply: { text: "Yes, they do. Using a cheat switches off trophies, and saving too. Keep cheats for a game you don't mind losing.", chips: ["How many trophies are there?"] } };
      }
      if (/\bhow long\b|\b(how many )?hours\b/.test(t)) {
        const text = cupTalk ? "Around 200 hours for the platinum, going by PowerPyx and GTABase. About 100 of those are the 100% checklist." : "About 100 to 120 hours, story included, going by GTABase. The platinum trophy takes longer: around 200.";
        return { act: cupTalk ? open(TROPHY_PAGE, "Open the trophy list") : open(CHECKLIST_PAGE, "Open the 100% checklist"), reply: { text, chips: ["What's left for 100%?", "Which trophy is the hardest?"] } };
      }
      if (cupTalk && /\b(hard(est)?|difficult|toughest|longest)\b/.test(t)) {
        return { act: open(`${TROPHY_PAGE}#a-long-road`, "See it"), reply: { text: "A Long Road, for 100% completion. It's long more than hard: PowerPyx rates the whole set 4 out of 10.", chips: ["What do I need for 100%?", "What trophies are left?"] } };
      }
      const all = trophies.find((x) => x.kind === "all");
      if (all && platinum && !/\b(progress|left|close|many)\b/.test(t)) {
        const have = trophies.length - cupsLeft(ctx).length;
        return {
          act: open(TROPHY_PAGE, "Open the trophy list"),
          reply: { text: `Get the other ${trophies.length - 1} and it unlocks by itself. Count on around 200 hours, about half of that for 100% completion.${have ? ` You have ${have} so far.` : ""} On Xbox there's a last achievement for it too, worth 0 G.`, speak: `Get the other ${trophies.length - 1} and it unlocks by itself. Count on around 200 hours.${have ? ` You have ${have} so far.` : ""}`, chips: ["What trophies are left?", "Which trophy is the hardest?", "What do I need for 100%?"] },
        };
      }
      const tier = cupTalk ? (["gold", "silver"] as const).find((x) => new RegExp(`\\b${x}\\b`).test(t)) : undefined;
      if (tier) {
        const xs = trophies.filter((x) => x.tier === tier);
        return { act: open(TROPHY_PAGE, "Open the trophy list"), reply: { text: `${xs.length} ${tier} ones: ${join(xs.map((x) => x.name))}.`, chips: xs.filter((x) => x.kind !== "story").slice(0, 3).map((x) => `${x.name} trophy`) } };
      }

      // What's left once the words around a name are gone is the name.
      const words = t.replace(TROPHY, " ").replace(PLATINUM, " ").replace(FULL, " ").replace(FILLER, " ").replace(/\s+/g, " ").trim();
      const exact = cupTalk ? spelledOut.find(([name]) => ` ${t} `.includes(` ${name} `))?.[1] : undefined;
      if (contentWords(words).length || exact) {
        const cup = exact ?? cupIndex.search(words, { limit: 1, minCoverage: 0.55 })[0]?.ref;
        const goal = goalIndex.search(words, { limit: 1, minCoverage: cupTalk ? 0.9 : 0.55 })[0]?.ref;
        const undo = UNDO.test(t);
        if (undo || (GOT.test(t) && !ASKING.test(t))) {
          if (cupTalk && cup) return mark({ key: trophyKey(cup.id), name: cup.name }, !undo, ctx, (after) => `That's ${trophies.filter((x) => isDone(rules, trophyKey(x.id), after)).length} of ${trophies.length}.`);
          if (fullTalk && goal?.id === "story" && !undo) return markStory(goal, ctx);
          if (fullTalk && goal) return mark({ key: goalKey(goal.id), name: goal.name }, !undo, ctx, (after) => `You're at ${Math.round(completionOf(completion, rules, after))}%.`);
        }
        if (cupTalk && cup) return cupPlan(cup, ctx);
        if (goal) return goalPlan(goal, ctx, cupTalk ? "No trophy for that by itself, but it counts toward 100%. " : "");
        if (cup) return cupPlan(cup, ctx);
        if (!LEFT.test(t) && !/\bstory\b/.test(t)) {
          const [href, label, what] = cupTalk ? [TROPHY_PAGE, "Open the trophy list", "a trophy"] : [CHECKLIST_PAGE, "Open the 100% checklist", "anything on the 100% list"];
          return { act: open(href, label), reply: { text: `I don't know ${what} by that name. The whole list is on its own page.`, chips: [cupTalk ? "How many trophies are there?" : "What do I need for 100%?"] } };
        }
      }
      if (pin && aboutThis && !LEFT.test(t.replace(/\bmy\b/, " "))) return aboutPin(pin);
      if (cupTalk && /\bstory\b/.test(t)) {
        const n = trophies.filter((x) => x.kind === "story").length;
        return { act: open(TROPHY_PAGE, "Open the trophy list"), reply: { text: `${n} trophies come with the story, whatever you do. Their names give a little away, so they're folded up on the trophy page.`, chips: ["What trophies are left?"] } };
      }
      if (LEFT.test(t) || /\b(do|have) i (have|got|earned|unlocked)\b/.test(t)) return cupTalk ? cupsLeftPlan(ctx) : goalsLeftPlan(ctx);
      return cupTalk ? cupsPlan() : fullPlan(ctx);
    },

    guess(words) {
      const exact = cupNames.get(words) ?? cupNames.get(words.replace(/^the /, ""));
      if (exact) return { plan: (ctx) => cupPlan(exact, ctx), coverage: 1, named: true };
      if (contentWords(words).length < 2) return null;
      // Story trophies would give a mission away to somebody who only asked about a car.
      const hit = cupIndex.search(words, { limit: 1, minCoverage: 0.9, filter: (x) => x.kind !== "story" })[0];
      return hit ? { plan: (ctx) => cupPlan(hit.ref, ctx), coverage: hit.coverage, named: false } : null;
    },

    progressLine(ctx) {
      const pct = percent(ctx);
      const cupsDone = trophies.length - cupsLeft(ctx).length;
      return [pct ? `Your 100% checklist is at ${pct}%.` : "", cupsDone ? `You have ${cupsDone} of ${trophies.length} trophies.` : ""].filter(Boolean).join(" ");
    },
  };
}
