/**
 * The 100% checklist and the trophies: what counts as done, and how far along someone is.
 *
 * Ticks live with the map's "found it" progress, so one link carries both to another device.
 * Pure on purpose (see find.ts), so Node's test runner can load it.
 */
import { pointKey } from "./point-key.ts";
import type { Goal, GoalsFile, Trophy } from "./types";

type Found = ReadonlySet<string>;

export const CHECKLIST_PAGE = "/gta-6-100-percent-checklist";
export const TROPHY_PAGE = "/gta-6-trophies";

export const goalKey = (id: string) => `goal:${id}`;
export const trophyKey = (id: string) => `trophy:${id}`;
/** Everything on both lists that can be ticked. */
export const goalKeys = (g: GoalsFile): string[] => [...g.completion.map((x) => goalKey(x.id)), ...g.trophies.map((x) => trophyKey(x.id))];

/** "39 of 39", "100", "$250,000". Nothing for the story: it's finished or it isn't. */
export function amount(g: Goal): string {
  if (g.money) return `$${g.need.toLocaleString("en-US")}`;
  if (g.of) return `${g.need} of ${g.of}`;
  return g.need > 1 ? String(g.need) : "";
}

/** "bank jobs", but "Bret's target decks" and "WAiNK spots scanned": a name in the middle of a sentence. */
export const midSentence = (name: string) => (/^(\w+['’]s\b|\w*[A-Z]\w*[A-Z])/.test(name) ? name : name[0].toLowerCase() + name.slice(1));

/** A set on the map, and how many items it has. */
export interface Counted {
  id: string;
  items: number;
}
/** What makes a line done by itself, besides being ticked. */
export interface Rule {
  /** Ticking this many of `counts` on the map does it. */
  need?: number;
  counts?: Counted[];
  /** Each of `counts` is one, however many spots it has. */
  whole?: boolean;
  /** Having all of these does it. */
  after?: string[];
}
export type Rules = Record<string, Rule>;

/** How many of a line's things are ticked off on the map. Null when the map doesn't hold them one for one. */
export function ticked(r: Rule | undefined, found: Found): number | null {
  if (!r?.counts?.length) return null;
  const inSet = (s: Counted) => {
    if (r.whole || !s.items) return Number(found.has(s.id));
    let n = 0;
    for (let i = 0; i < s.items; i++) if (found.has(pointKey(s.id, i))) n++;
    return n;
  };
  return r.counts.reduce((n, s) => n + inSet(s), 0);
}

/** Done without a tick of its own: enough ticked on the map, or everything it follows from is done. */
export function doneByItself(rules: Rules, key: string, found: Found): boolean {
  const r = rules[key];
  if (!r) return false;
  if (r.counts?.length && ticked(r, found)! >= (r.need ?? Infinity)) return true;
  return !!r.after?.length && r.after.every((k) => isDone(rules, k, found));
}
export const isDone = (rules: Rules, key: string, found: Found): boolean => found.has(key) || doneByItself(rules, key, found);

/** `items` says how many items a set on the map has. */
export function rulesFor(g: GoalsFile, items: (id: string) => number): Rules {
  const sets = (ids: string[]): Counted[] => ids.map((id) => ({ id, items: items(id) }));
  const rules: Rules = {};
  for (const x of g.completion) {
    if (x.counts) rules[goalKey(x.id)] = { need: x.need, counts: sets(x.counts), ...(x.whole ? { whole: true } : {}) };
  }
  const story = g.completion.filter((x) => x.group === "story").map((x) => goalKey(x.id));
  for (const t of g.trophies) {
    const key = trophyKey(t.id);
    if (t.kind === "all") rules[key] = { after: g.trophies.filter((x) => x !== t).map((x) => trophyKey(x.id)) };
    else if (t.kind === "story") rules[key] = { after: story };
    else if (t.goal === "all") rules[key] = { after: g.completion.map((x) => goalKey(x.id)) };
    else if (t.goal) rules[key] = { after: [goalKey(t.goal)] };
    else if (t.counts) {
      const counts = sets(t.counts);
      rules[key] = { need: counts.reduce((n, s) => n + s.items, 0), counts };
    }
  }
  return rules;
}

/** Percent of the game, weighed the way the game does it. */
export const completionOf = (goals: readonly Pick<Goal, "id" | "weight">[], rules: Rules, found: Found): number =>
  goals.reduce((n, g) => n + (isDone(rules, goalKey(g.id), found) ? g.weight : 0), 0);

/** The finds a line sends you to, sets that count toward it first. "<id>/<n>" is one item of a set. */
export const refsOf = (x: Pick<Goal | Trophy, "pins" | "counts">): string[] => [...new Set([...(x.counts ?? []), ...(x.pins ?? [])])];
