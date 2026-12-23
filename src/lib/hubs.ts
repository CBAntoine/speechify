import { CATEGORIES, LOCATIONS } from "./data";
import type { CategoryId, MapLocation } from "./types";

/** One guide page per kind of find, at the address people search for. */
export interface Hub {
  slug: string;
  category: CategoryId;
  /** Short name for menus. */
  nav: string;
  title: string;
  metaTitle: string;
  /** Says what the page has; {n} becomes the count. */
  lede: string;
  /** The question a searcher arrives with, answered first. */
  answer: string[];
}

export const HUBS: Hub[] = [
  {
    slug: "gta-6-safe-codes",
    category: "safe",
    nav: "Safe codes",
    title: "GTA 6 safe codes",
    metaTitle: "GTA 6 Safe Codes: Every Combination and Location",
    lede: "{n} safes and locked rooms, with the code, where it is and how to get in.",
    answer: [
      "Codes are the same for everyone, so you can walk up to a safe and type one in without finding the note first. A few safes have no fixed code; those are marked.",
    ],
  },
  {
    slug: "gta-6-secret-missions",
    category: "secret",
    nav: "Secret missions",
    title: "GTA 6 secret missions and mysteries",
    metaTitle: "GTA 6 Secret Missions: How to Start Every Hidden Quest",
    lede: "{n} hidden quests and unsolved mysteries: where they start, what to bring and what you get.",
    answer: ["The game never marks these on your map. Each one below lists the exact way to trigger it."],
  },
  {
    slug: "gta-6-easter-eggs",
    category: "easter-egg",
    nav: "Easter eggs",
    title: "GTA 6 Easter eggs",
    metaTitle: "GTA 6 Easter Eggs: Every One Found So Far",
    lede: "{n} Easter eggs, references and nods to older games, and where to see each one.",
    answer: ["Everything here has been seen in the game by an outlet or by players. Anything we couldn't check is labelled Reported."],
  },
  {
    slug: "gta-6-collectibles",
    category: "collectible",
    nav: "Collectibles",
    title: "GTA 6 collectibles and hidden loot",
    metaTitle: "GTA 6 Collectibles: All Locations and Rewards",
    lede: "{n} sets and one-off finds, with what you get for finishing each.",
    answer: ["Sets have a checklist: open one and tick items off as you go. Your progress saves in this browser."],
  },
  {
    slug: "gta-6-animals",
    category: "wildlife",
    nav: "Animals",
    title: "GTA 6 animals and fishing",
    metaTitle: "GTA 6 Animal Locations: Rare Wildlife and Legendary Fish",
    lede: "{n} rare animals and fish, where they live and how to find them.",
    answer: ["Animals roam, so each pin marks the area to search rather than one exact spot."],
  },
  {
    slug: "gta-6-car-locations",
    category: "vehicle",
    nav: "Rare cars",
    title: "GTA 6 rare car locations",
    metaTitle: "GTA 6 Rare Car Locations: Supercars, Classics, Boats and Planes",
    lede: "{n} places to find special cars, boats and aircraft.",
    answer: ["Rare vehicles come back after a while. If a spot is empty, drive off and return later."],
  },
  {
    slug: "gta-6-strangers-and-freaks",
    category: "mission",
    nav: "Side missions",
    title: "GTA 6 Strangers and Freaks",
    metaTitle: "GTA 6 Strangers and Freaks: All Side Missions and Locations",
    lede: "{n} side missions: where each one starts, when it opens and what it pays.",
    answer: ["Side missions open up as the story moves on. If one won't start, check the chapter it needs."],
  },
  {
    slug: "gta-6-money",
    category: "money",
    nav: "Money",
    title: "How to make money in GTA 6",
    metaTitle: "GTA 6 Money Guide: Best Robberies and Cash Spots",
    lede: "{n} robberies and cash spots worth your time.",
    answer: ["Mark the ones you've done and the map hides them, so you always know what's left to hit."],
  },
  {
    slug: "gta-6-activities",
    category: "activity",
    nav: "Things to do",
    title: "Things to do in GTA 6",
    metaTitle: "GTA 6 Activities: Every Sport, Race and Minigame, with Locations",
    lede: "{n} sports, races, minigames and days out, where to find them and what you get.",
    answer: ["Between jobs, Leonida is full of things to try. Each one below says where it is, how it works and what it's good for."],
  },
];

export const hubFinds = (h: Hub): MapLocation[] => LOCATIONS.filter((l) => l.category === h.category);
/** Hubs with something in them. */
export const liveHubs = () => HUBS.filter((h) => hubFinds(h).length > 0);
export const hubFor = (c: CategoryId): Hub | undefined => HUBS.find((h) => h.category === c && hubFinds(h).length > 0);
export const hubLede = (h: Hub) => h.lede.replace("{n}", String(hubFinds(h).length));
export const hubColor = (h: Hub) => CATEGORIES[h.category].color;
