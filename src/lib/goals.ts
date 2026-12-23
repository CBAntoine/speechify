/** The 100% checklist and the trophies, joined up with the finds on the map. */
import goalsJson from "@data/goals.json";
import { locationById } from "./data";
import { refsOf, rulesFor } from "./goal-logic.ts";
import { itemTitle } from "./set-items.ts";
import type { Goal, GoalsFile, Trophy } from "./types";

export { CHECKLIST_PAGE, TROPHY_PAGE } from "./goal-logic.ts";

export const GOALS = goalsJson as GoalsFile;
/** What counts as done without a tick of its own. */
export const RULES = rulesFor(GOALS, (id) => locationById(id)?.points?.length ?? 0);

export const GOAL_GROUPS: { id: Goal["group"]; name: string; about: string; color: string }[] = [
  { id: "story", name: "The story", about: "Half of it, in one go.", color: "#ff4f9a" },
  { id: "jobs", name: "Jobs, robberies and sales", about: "Nearly all of these pay, so do them first.", color: "#ffb347" },
  { id: "explore", name: "Exploring and activities", about: "One percent each. Pick them up as you pass by.", color: "#25e2d0" },
  { id: "discover", name: "Things to log", about: "Start on day one and they fill up while you play.", color: "#4db2ff" },
];

export const TROPHY_GROUPS: { id: Trophy["kind"]; name: string; about: string; color: string }[] = [
  { id: "story", name: "These come with the story", about: "Nothing to plan for. They're all hidden in the game, so the list stays shut until you open it.", color: "#ff4f9a" },
  { id: "complete", name: "On the way to 100%", about: "Work through the 100% checklist and these turn up.", color: "#25e2d0" },
  { id: "people", name: "Somebody's story to finish", about: "Most of these jobs start with a text message. See them through.", color: "#b18cff" },
  { id: "trip", name: "These need a special trip", about: "You won't get them by accident. Most take a few minutes.", color: "#ffb347" },
  { id: "all", name: "When you have the rest", about: "", color: "#b9d4ff" },
];

export const TIERS: Record<Trophy["tier"], { name: string; color: string }> = {
  platinum: { name: "Platinum", color: "#b9d4ff" },
  gold: { name: "Gold", color: "#ffd166" },
  silver: { name: "Silver", color: "#cdd5e6" },
  bronze: { name: "Bronze", color: "#e0935a" },
};

/** A link from a line to a find: its guide, or the map when it's one item of a set. */
export interface Ref {
  ref: string;
  href: string;
  name: string;
}
export const refs = (x: Pick<Goal | Trophy, "pins" | "counts">): Ref[] =>
  refsOf(x).flatMap((ref) => {
    const [id, n] = ref.split("/");
    const loc = locationById(id);
    if (!loc) return [];
    const point = n == null ? undefined : loc.points?.[Number(n)];
    if (!point) return [{ ref, href: `/locations/${id}`, name: loc.name }];
    return [{ ref, href: point.lng == null ? `/locations/${id}` : `/?loc=${id}&spot=${n}#map`, name: itemTitle({ loc, point }) }];
  });

/** What finding this helps with. */
export function countsToward(id: string): { goals: Goal[]; trophies: Trophy[] } {
  const helps = (x: Goal | Trophy) => refsOf(x).some((r) => r.split("/")[0] === id);
  return { goals: GOALS.completion.filter(helps), trophies: GOALS.trophies.filter(helps) };
}
