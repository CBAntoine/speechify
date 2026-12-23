export type Confidence = "confirmed" | "reported" | "theory";
export type Placement = "exact" | "approximate" | "unplaced";
export type CategoryId =
  | "secret"
  | "easter-egg"
  | "safe"
  | "collectible"
  | "wildlife"
  | "vehicle"
  | "mission"
  | "money"
  | "activity"
  | "story"
  | "service"
  | "tip";
export type RegionId =
  | "vice-city"
  | "leonida-keys"
  | "grassrivers"
  | "port-gellhorn"
  | "ambrosia"
  | "leonard-county"
  | "mount-kalaga";
export type TipTopic = "money" | "police" | "combat" | "exploration" | "vehicles" | "settings" | "story";

export interface Source {
  label: string;
  url: string;
  date?: string;
}

export interface Region {
  id: RegionId;
  name: string;
  /** With its other big places, for headings: "Port Gellhorn and Kelly County". */
  full: string;
  short: string;
  /** Small caption under the name on the map. */
  tag?: string;
  tagline: string;
  description: string[];
  color: string;
  /** Label position as [lng, lat]. */
  label: [number, number];
  labelAnchor: "start" | "middle" | "end";
  confidence: Confidence;
  sources: Source[];
}

/** A keypad, safe or door code. */
export interface SecretCode {
  label: string;
  code: string;
  note?: string;
  /** For a set: which of its `points` this opens, from 0. Left out when it opens something that isn't in the list. */
  spot?: number;
}

/** One item of a set (a mural, a magazine, an animal). Tracked on its own. */
export interface SetPoint {
  name: string;
  /** In-game place name; matches data/places.json when we know where it is. */
  place?: string;
  area?: string;
  /** The find that says more about this one, when it has an entry of its own. */
  see?: string;
  lng?: number;
  lat?: number;
}

export interface MapLocation {
  id: string;
  name: string;
  category: CategoryId;
  region: RegionId | null;
  /** In-game place name, e.g. "Crosstown" (see data/places.json). */
  place?: string;
  confidence: Confidence;
  placement: Placement;
  /** Position on the real-world stand-in map (WGS84). */
  lng?: number;
  lat?: number;
  /** Search-zone radius in kilometres, for approximate placements. */
  radiusKm?: number;
  area?: string;
  summary: string;
  details: string[];
  steps?: string[];
  requirements?: string[];
  rewards?: string[];
  codes?: SecretCode[];
  points?: SetPoint[];
  /** Story chapter it opens in, when a source says so. */
  chapter?: number;
  missable?: boolean;
  tags?: string[];
  spoiler?: boolean;
  sources: Source[];
  addedAt: string;
  updatedAt?: string;
}

/**
 * An in-game place and its stand-in point on the real-world map. In-game
 * geography comes from written descriptions, never from Rockstar's map image.
 * Sources, and how each point was picked, are in data/place-notes.json.
 */
export interface GamePlace {
  id: string;
  name: string;
  aliases?: string[];
  type: "region" | "county" | "city" | "town" | "neighborhood" | "street" | "island" | "lake" | "river" | "park" | "landmark";
  parent?: string;
  region: RegionId | null;
  about?: string;
  lng: number;
  lat: number;
  radiusKm: number;
}

/** Something you can lose for good, and what to do about it (data/missables.json). */
export interface Missable {
  id: string;
  kind: "gun" | "money" | "item" | "job" | "car";
  name: string;
  how: string;
  /** The last moment: "Before \"Tourist Trap\"", "During \"Safe Word\"". */
  until: string;
  /** The find it is on the map, as "<find id>" or "<find id>/<n>". */
  pin?: string;
  /** Other finds that go with it. */
  also?: string[];
  /** Instead of a pin: the find that says more. It's a bigger set, so a tick here isn't a tick there. */
  see?: string;
  /** The same thing as an order, for the guide: "open Vanessa's garage with the laptop". */
  short: string;
  confidence: Confidence;
  sources: Source[];
}

/** A chapter, and the mission that closes it for good. */
export interface MissableChapter {
  n: number;
  mission: string;
  /** The home you have in it, in the middle of a sentence. The easiest way to tell which chapter you're in. */
  lives: string;
  /** When that mission starts, and how you recognize it. */
  opens: string;
  goes: string[];
  stays: string[];
  note?: string;
  /** What goes and what stays, the way the guide says it. */
  said: string;
  /** The same for one thing at a time: "do I keep my car?" */
  asks: { money: string; guns: string; cars: string; home: string; clothes?: string };
  sources: Source[];
  items: Missable[];
}

export interface MissablesFile {
  updatedAt: string;
  chapters: MissableChapter[];
  /** The last chapter, which closes nothing. */
  after: { said: string; text: string };
}

/** One thing the game counts toward 100% completion (data/goals.json). */
export interface Goal {
  id: string;
  group: "story" | "jobs" | "explore" | "discover";
  name: string;
  /** How many the game asks for, and how many there are. */
  need: number;
  of?: number;
  /** `need` is an amount of dollars. */
  money?: boolean;
  /** What it's worth, in percent of the whole game. */
  weight: number;
  how: string;
  /** When it becomes possible, if not from the start. */
  opens?: string;
  /** Where the game shows your count. */
  menu?: string;
  /** Finds that help, as "<find id>" or "<find id>/<n>". */
  pins?: string[];
  /** Sets on our map that hold these one for one: ticking items off there counts here. */
  counts?: string[];
  /** Each of `counts` is one, however many spots it has. */
  whole?: boolean;
}

/** A PlayStation trophy, which is an achievement on Xbox. */
export interface Trophy {
  id: string;
  name: string;
  tier: "platinum" | "gold" | "silver" | "bronze";
  /** Gamerscore on Xbox. */
  g: number;
  /** all: for having the others. story: comes with the story. complete: comes along on the way to 100%. people: somebody's story to finish. trip: needs doing on purpose. */
  kind: "all" | "story" | "complete" | "people" | "trip";
  how: string;
  /** The game keeps it hidden until you have it. */
  hidden?: boolean;
  opens?: string;
  /** The 100% goal that brings it along for certain, or "all" for every one of them. */
  goal?: string;
  pins?: string[];
  counts?: string[];
}

export interface GoalsFile {
  updatedAt: string;
  sources: Source[];
  completion: Goal[];
  trophies: Trophy[];
}

/** A question everyone asks about the game itself, and its answer in our own words. */
export interface Basic {
  id: string;
  /** Its part of the page (an id in `groups`). */
  group: string;
  q: string;
  /** The question for a button in the guide, where the game goes without saying. */
  short: string;
  /** What the guide says. Has to make sense without `more`. */
  a: string;
  /** What the page adds. */
  more?: string;
  /** Finds the guide opens while it answers: "jasons-house", or "airports-and-airstrips/1" for one item of a set. */
  pins?: string[];
  /** What it offers to ask next, before the other questions in this part of the page. */
  followUps?: string[];
  confidence: Confidence;
  sources: Source[];
}

export interface BasicsFile {
  updatedAt: string;
  groups: { id: string; name: string }[];
  items: Basic[];
}

/** A real place in Florida that the game borrows, with its own coordinates (not a stand-in). */
export interface RealPlace {
  id: string;
  /** What it's called in real life. */
  real: string;
  /** Other things people call it. */
  says?: string[];
  /** What the game calls it. */
  inGame: string;
  /** One of the talking map's kinds of place: "stay", "sight", "outdoors"… */
  kind: string;
  city: string;
  /** The part of Florida it's listed under: "Miami Beach", "The Keys"… */
  area: string;
  address?: string;
  /** What to look up on Google Maps, where the name and address would find something else. */
  maps?: string;
  lng: number;
  lat: number;
  /** What the two have in common. */
  match: string;
  about: string;
  /** Worth knowing before you go. */
  visit?: string;
  confidence: Confidence;
  sources: Source[];
}

export interface Tip {
  id: string;
  title: string;
  body: string;
  topic: TipTopic;
  confidence: Confidence;
  locationId?: string;
  sources: Source[];
  addedAt: string;
}

export interface NewsItem {
  id: string;
  title: string;
  url: string;
  source: string;
  publishedAt: string;
  summary?: string;
  tags: string[];
}

export interface DailyBrief {
  date: string;
  headline: string;
  bullets: { text: string; url?: string }[];
  model?: string;
}

export interface NewsFile {
  updatedAt: string;
  brief?: DailyBrief;
  items: NewsItem[];
}

export interface GearItem {
  id: string;
  name: string;
  blurb: string;
  query: string;
  /** Amazon unless it says otherwise. */
  store?: "amazon" | "ebay";
  badge?: string;
}
