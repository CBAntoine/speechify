/**
 * The free, on-device version of Sol. Turns a question into a map action and an
 * answer, using only the site's own data: no AI service, no key, no cost per
 * question, and nothing it can make up.
 *
 * Pure on purpose (no aliases, no browser APIs) so Node's test runner can load it.
 * src/components/voice/instant-guide.ts carries the plans out on the map.
 */
import { basicTalk } from "./basics.ts";
import { gameNames, TextIndex, asStems, contentWords, nameInText, normalize, phraseOf, plainText, type Hit } from "./find.ts";
import { formatDistance } from "./geo-utils.ts";
import { goalTalk } from "./goal-answers.ts";
import { orderStops } from "./hunt.ts";
import { missTalk } from "./missables.ts";
import { shortName, subtitle } from "./names.ts";
import { STREETS_PAGE } from "./place-paths.ts";
import { nearIn, type NearAsk } from "./near-ask.ts";
import { placeTalk, type Beside, type PlaceTalk } from "./place-talk.ts";
import { REAL_NAMES } from "./real-names.ts";
import { NOWHERE, bareTrip, modeOf, tripIn, type TripAsk } from "./trip-ask.ts";
import { codesOf, itemFinder, itemKey, itemTitle, itemsOf, namedAfterPlace, setNoun, spreadKm, walkFrom, type ItemMatch, type SetItem } from "./set-items.ts";
import type { Gazetteer } from "./gazetteer.ts";
import type { TravelMode } from "./geo-utils";
import type { BasicsFile, CategoryId, Confidence, GamePlace, GoalsFile, MapLocation, MissablesFile, NewsFile, RealPlace, Region, RegionId, SecretCode, Tip, TipTopic } from "./types";

export interface GuideData {
  name: string;
  locations: readonly MapLocation[];
  tips: readonly Tip[];
  news: NewsFile;
  regions: readonly Region[];
  places: readonly GamePlace[];
  categories: Record<CategoryId, { label: string; plural: string }>;
  /** Real places in Florida that the game borrows. */
  real?: readonly RealPlace[];
  /** The 100% checklist and the trophies. */
  goals?: GoalsFile;
  /** What everyone asks about the game itself. */
  basics?: BasicsFile;
  /** What each chapter closes for good. */
  missables?: MissablesFile;
  /** The shops, bars, buildings and streets with a name in the game, once they're loaded. */
  named?: () => Gazetteer | null;
}

export interface GuideContext {
  /** The pin on screen, or the last one talked about. */
  pinId?: string | null;
  /** The open item, when that pin is a set (its number in the set). */
  item?: number | null;
  /** The shop, bar or building on screen (its number in the gazetteer). */
  namedI?: number | null;
  regionId?: RegionId | null;
  /** The last list read out, so "next" and "the second one" work. Finds by id, items of sets as "<id>/<n>", shops and buildings as "@<n>". */
  list?: string[];
  listPos?: number;
  /** A story spoiler was held back and Sol asked before telling it. */
  spoilerFor?: string | null;
  /** Sol asked where a route should start; this is where it ends. */
  routeTo?: string | null;
  /** Sol asked which chapter somebody is in, so "two" or "still at the motel" is the answer. */
  asks?: "chapter" | null;
  /** A district, a street, an address or a region that's open on the map, in words a route can end at. */
  placeOpen?: string | null;
  found: ReadonlySet<string>;
  /** Middle of the map, for "what's near here?". */
  center?: [number, number];
  zoom?: number;
  /** Most stops this visitor can put in one hunt. */
  maxStops?: number;
  /** What's drawn on the map: a hunt (its number of stops) or a drive (measured on real roads). */
  trip?: { stops: number } | { to: string; distance: string; time: string | null } | null;
}

export interface Reply {
  text: string;
  /** Shorter or more speakable version. Defaults to `text`. */
  speak?: string;
  /** Follow-up questions to offer as buttons. */
  chips?: string[];
}

export type Act =
  | { type: "none" }
  | { type: "hush" }
  /** `item` is one item of a set. null means the whole set, even if an item is open. */
  | { type: "pin"; id: string; item?: number | null }
  | { type: "list"; ids: string[]; category?: CategoryId; region?: RegionId }
  | { type: "region"; id: RegionId }
  | { type: "gameplace"; id: string }
  | { type: "place"; query: string }
  | { type: "route"; to: string; from?: string; mode: TravelMode }
  /** Close to a spot only the street search knows: "gas stations near Lincoln Road". Once that's found, nearSpot() has the answer. */
  | { type: "around"; ask: NearAsk }
  | { type: "map"; cmd: "reset" | "in" | "out" | "tilt" | "clear-route" }
  | { type: "found"; ids: string[]; found: boolean }
  | { type: "hunt"; ids: string[] }
  /** A real place behind the game's. null: all of them. */
  | { type: "real"; id: string | null }
  /** One shop, bar or building, by its number in the gazetteer. */
  | { type: "named"; i: number }
  /** Several of those, or all on one street (its key). */
  | { type: "nameds"; title: string; ids: number[]; street?: string }
  | { type: "link"; href: string; label: string };

export interface Plan {
  act: Act;
  reply: Reply;
  /** A page that says more, when the act is something else. */
  link?: { href: string; label: string };
  /** What to remember for the next question. */
  remember?: Partial<Omit<GuideContext, "found" | "center" | "zoom" | "maxStops">>;
}

type Placed = MapLocation & { lng: number; lat: number };
/** A match, whether the find says it in just those words, side by side, and its score before that counted. */
type Heard = Hit<MapLocation> & { together?: boolean; plain?: number };
type Aspect = "summary" | "steps" | "codes" | "rewards" | "needs" | "proof" | "more";

const isPlaced = (l: MapLocation): l is Placed => l.placement !== "unplaced" && typeof l.lng === "number" && typeof l.lat === "number";

// ---------- Words ----------

const CATEGORY_WORDS: [CategoryId, RegExp][] = [
  ["easter-egg", /\b(easter ?eggs?|references?|cameos?)\b/g],
  ["safe", /\b(safe codes?|safes?(?! ?house)|vaults?|keypads?|door codes?|locked (rooms?|doors?)|combinations?)\b/g],
  ["wildlife", /\b(snapmatic animals?|unique animals?|legendary animals?|animals?|wildlife|creatures?|critters?|beasts?)\b/g],
  ["mission", /\b(side ?missions?|side ?quests?|strangers?( and)? freaks?|stranger missions?|strangers|missions?|quests?)\b/g],
  ["money", /\b(robber(y|ies)|places? to rob|stores? to rob|money spots?|cash spots?)\b/g],
  ["vehicle", /\b(rare cars?|fast(est)? cars?|supercars?|cars?|vehicles?)\b/g],
  ["collectible", /\b(collectibles?|loot|treasures?|stash(es)?)\b/g],
  ["service", /\b(shops?|services?)\b/g],
  ["activity", /\b((side )?activit(y|ies)|(things?|stuff|something|anything|much|whats? (is )?(there )?) ?(else )?(there )?to do|what (else )?(can|could) (i|you|we) do|mini ?games?|sports?|hobb(y|ies)|pastimes?|(some|any)thing fun|for fun|fun (things?|stuff|spots?|places?))\b/g],
  ["story", /\b(safe ?houses?|story (spots?|places?|locations?))\b/g],
];
/** "Secrets" on its own means everything hidden, not one category. */
const ANY_SECRET = /\b(secrets?|hidden (things?|stuff|places?|spots?|missions?)|myster(y|ies)|finds?|pins?|spots?|discover(y|ies))\b/g;
/** "Anything to do besides missions?" isn't a question about missions. */
const BESIDES = /\b(besides|apart from|aside from|other than|except( for)?|instead of|outside( of)?|(in ?)?between|without( doing)?)( (the|all|doing|main|side|story|playing))* (missions?|story|quests?|campaign)\b/g;
/** "How many stunt jumps are there?" asks for the stunt jumps: the entry says how many. */
const HOW_MANY = /\bhow many\b|\b(in total|altogether)\b/g;
/** A yes-or-no question about the game. "Can you show me…" is a request. */
const CAN_I =
  /^(?:can|could) (?:i|you|we|they|he|she|jason|lucia) (?:(?:actually|really|still|even|also|just|only|ever) )*(?!(?:show|tell|take|bring|give|help|find|look|search|explain|repeat|read|open|zoom|route|plan|list|name|mark|add|remove|describe|recommend|suggest|point|guide|lead|navigate|say|speak|hear|talk|check|do|be|have|please)\b)/;
const CREEPY = /\b(creepy|scary|spooky|weird|paranormal|haunted|horror|supernatural|strange|strangest|weirdest|creepiest|scariest)\b/;

const TOPIC_WORDS: [TipTopic, RegExp][] = [
  ["money", /\b(money|cash|rich|broke|earn|afford|dollars?)\b/],
  ["police", /\b(police|cops?|wanted|heat|stars?|feds?|arrest(ed)?|escape the)\b/],
  ["combat", /\b(combat|fight(ing)?|shoot(ing)?|aim(ing)?|focus|weapons?|guns?)\b/],
  ["vehicles", /\b(driv(e|ing)|mechanic|garage|parking|fuel|gas)\b/],
  ["settings", /\b(settings?|controls?|camera|graphics|performance|fps|audio|hdr|subtitles?)\b/],
  ["story", /\b(saves?|saving|save file|story|chapters?)\b/],
  ["exploration", /\b(explor(e|ing|ation)|fast travel|get around)\b/],
];

/** "How do I make money?": words that ask for a topic's tips and nothing narrower. Things you can go to (guns, cars) aren't here. */
const TOPIC_ONLY: [TipTopic, RegExp][] = [
  ["money", /^(money|cash|rich|dollar|millionaire)$/],
  ["police", /^(police|cop|wanted|level|heat|star|fed)$/],
  ["combat", /^(combat|fight|fighting|shoot|shooting|aim|aiming)$/],
  ["vehicles", /^(drive|driving|driver)$/],
  ["story", /^(save|saving)$/],
];
const TOPIC_FILLER = /^(make|get|earn|become|win|have|start|use|lose|escape|evade|avoid|shake|outrun|away|rid|off|fast|faster|quick|quickly|easy|easily|better|good|best|lot|early|properly|well|way|help|get|time|manually)$/;

const ORDINALS: Record<string, number> = {
  first: 0, "1st": 0, one: 0, "1": 0,
  second: 1, "2nd": 1, two: 1, "2": 1,
  third: 2, "3rd": 2, three: 2, "3": 2,
  fourth: 3, "4th": 3, four: 3, "4": 3,
  fifth: 4, "5th": 4, five: 4, "5": 4,
};

const STEPS_Q =
  /\bhow (do|can|could|would|should|to)( (i|you|we|one))?( even| actually)? (do|get|find|reach|unlock|start|beat|open|finish|complete|solve|trigger|enter|catch|kill|defeat|access|crack|begin|activate|play|see|make it|go)\b|\bhow to\b|\b(steps?|walk ?through|walk me through|instructions?|guide me)\b/;
const REWARD_Q = /\b(rewards?|prizes?|payout|what (do|will|would|can) (i|you|we) (get|win|earn)|worth (it|doing)|what is in it)\b/;
const NEEDS_Q =
  /\b(what (do|will|would) (i|you) need|do i need|requirements?|required|when (can|does|do|is|will)|what (chapter|time)|which chapter|how early|how soon|missable|miss it)\b/;
/** The question is about something locked, so an entry that only lists a code is what they're after. */
/** Words that could be anywhere, so they name nowhere. */
const EVERYDAY = /^(beach|beaches|water|coast|ocean|shore|lake|swamp|swamps|river|woods|forest|border|street|streets|roads?|highway|corner|house|houses|hideout|safehouse|mission|missions|start|spawn|there|where|anywhere|somewhere|everything|people|police|cops|night|midnight|noon|death|completion|finish|perfect|impossible)$/;
/** Asks for the way there, and not only for the place. */
const ROUTE_Q = /\b(route|directions?|navigate|navigation|plot|drive me|walk me|drive to|walk to|bike to|cycle to|the way to|path to)\b/;
/** "Anything good near the arena?" asks for whatever there is. */
const ANYTHING = /^(any|anything|something|everything|stuff|thing|good|cool|fun|interesting|worth|see|seeing|visit|visiting|check|nice|best|popular|famous|else|list|map|all|explore|do|go|tell|about|exactly|located|close)$/;
const LOCKED = /\b(codes?|safes?|doors?|bunkers?|garages?|vaults?|keypads?|lockup|shed|hatch|combinations?)\b/;
/** Shooting game, not a tour of secrets. ("Hunt animals in Crosstown" still plans one with the animals there.) */
const GAME_HUNT = /\b(where|what) (can|could|do|should) (i|we|you) (go )?hunt\b|\bhunt (for |down )?(the |an? |some )?(deer|gators?|alligators?|crocodiles?|boars?|bears?|fox(es)?|panthers?|coyotes?|birds?|ducks?)\b/;
const MISS_Q = /\bmiss(able|ables|ed)?\b/;
const PROOF_Q = /\b(is (it|this|that|he|she) (real|true|legit|fake|confirmed)|confirmed|proof|sources?|says who|how do you know|are you (100 percent |really |absolutely )?(sure|certain)|legit|for real)\b/;
const MORE_Q = /\b(tell me more|more (info|information|details?|about)|details?|explain|elaborate|go on)\b/;
/** "What's the Rusty Anchor in real life?" */
const REAL_Q = /\b(in real life|real life|irl|in reality|(in the )?real world|real (places?|locations?|spots?|versions?|counterparts?)|(places?|locations?|spots?) (are|is) (actually |really )?real)\b/g;
/** Could be about the real place, or about a film, a legend or a car. */
const MAYBE_REAL_Q = /\b(real (florida|miami|name|one|thing)|(really|actually) exists?|based on|inspired by|model+ed (on|after)|look ?alike|counterpart)\b/g;
const CODE_Q = /\b(codes?|combos?|combinations?|passcodes?|passwords?|pin number|key ?codes?)\b/;

const list = (xs: string[], max = 3) => {
  const head = xs.slice(0, max);
  const extra = xs.length - head.length;
  if (extra > 0) return `${head.join(", ")} and ${extra} more`;
  return head.length > 1 ? `${head.slice(0, -1).join(", ")} and ${head[head.length - 1]}` : (head[0] ?? "");
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dot = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const spellCode = (c: string) => (/^[\d-]+$/.test(c) ? c.replace(/\D/g, "").split("").join(" ") : c);
const KM = (a: readonly [number, number], b: readonly [number, number]) => {
  const x = (b[0] - a[0]) * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180) * 111.32;
  const y = (b[1] - a[1]) * 110.574;
  return Math.hypot(x, y);
};
/** Same question, same wording; different questions get a little variety. */
const vary = <T,>(seed: string, options: readonly T[]): T => {
  let h = 7;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return options[h % options.length];
};

const RANK: Record<Confidence, number> = { confirmed: 0, reported: 1, theory: 2 };

/** The middle of Vice City, to see whether a question makes sense before the street search is asked where it is. */
const NOT_YET: Beside = { name: "there", lng: -80.19, lat: 25.775 };

export function createBrain(data: GuideData) {
  const { locations, tips, regions, places, categories, news } = data;
  const byId = new Map(locations.map((l) => [l.id, l]));
  const regionById = new Map(regions.map((r) => [r.id, r]));
  const placed = locations.filter(isPlaced);
  const items = itemFinder(locations);
  const goals = data.goals && goalTalk(data.goals, locations);
  const basics = data.basics && basicTalk(data.basics);
  const misses = data.missables && missTalk(data.missables);
  let now: GuideContext = { found: new Set() };
  let talkOf: Gazetteer | null = null;
  let talked: PlaceTalk | null = null;
  /** Null until the list of shops, bars and buildings is there. */
  const talk = (): PlaceTalk | null => {
    const g = data.named?.() ?? null;
    if (g !== talkOf) {
      talkOf = g;
      talked =
        g &&
        placeTalk(g, {
          place: (id) => {
            const p = places.find((x) => x.id === id);
            return p ? placePlan(p, now) : null;
          },
          find: (id) => byId.get(id),
          setChip: (id) => {
            const l = byId.get(id);
            return l ? showChip(l) : null;
          },
          spot: (x, lead) => {
            if ("loc" in x) return itemPlan(x, now, "summary", lead);
            return ledBy(lead, pinPlan(x, now));
          },
          says: (id, words) => {
            const l = byId.get(id);
            return l ? sentenceFor(l, words) : null;
          },
          whole: (id, said) => zoomIn(byId.get(id)!, said, now),
        });
    }
    return talked;
  };

  const pins = new TextIndex<MapLocation>(locations, (l) => [
    { text: shortName(l.name), weight: 4, name: true },
    { text: subtitle(l.name), weight: 2 },
    { text: l.id.replace(/-/g, " "), weight: 2.4 },
    { text: (l.tags ?? []).join(" "), weight: 2.4 },
    { text: `${l.place ?? ""} ${l.area ?? ""}`, weight: 1.5 },
    { text: (l.points ?? []).map((p) => `${p.name} ${p.place ?? ""}`).join(" "), weight: 1.1 },
    { text: (l.codes ?? []).map((c) => c.label).join(" "), weight: 1.1 },
    { text: l.summary, weight: 1.3 },
    { text: [...(l.rewards ?? []), ...l.details, ...(l.steps ?? [])].join(" "), weight: 0.6 },
    { text: categories[l.category]?.label, weight: 0.7 },
    { text: regionById.get(l.region as RegionId)?.name, weight: 0.5 },
  ]);
  /** The same without the small print: what a find is about. */
  const fronts = new TextIndex<MapLocation>(locations, (l) => [
    { text: l.name, weight: 4, name: true },
    { text: [l.id.replace(/-/g, " "), ...(l.tags ?? [])].join(" "), weight: 2.4 },
    { text: `${l.place ?? ""} ${l.area ?? ""}`, weight: 1.5 },
    { text: l.summary, weight: 1.3 },
  ]);
  /** What a find says, as plain stems: its name, then what it's about, then the rest. */
  const texts = new Map<string, string[]>();
  const textOf = (l: MapLocation): string[] => {
    const known = texts.get(l.id);
    if (known) return known;
    const all = [
      [l.name],
      [l.id.replace(/-/g, " "), ...(l.tags ?? []), l.summary, l.area ?? ""],
      [...l.details, ...(l.steps ?? []), ...(l.rewards ?? []), ...(l.requirements ?? []), ...(l.points ?? []).map((p) => p.name)],
    ].map((xs) => xs.map(asStems).join("|"));
    texts.set(l.id, all);
    return all;
  };
  const tipIndex = new TextIndex<Tip>(tips, (t) => [
    { text: t.title, weight: 3, name: true },
    { text: t.body, weight: 1.2 },
    { text: t.topic, weight: 1 },
  ]);
  const placeIndex = new TextIndex<GamePlace>(places, (p) => [
    { text: p.name, weight: 4, name: true },
    { text: (p.aliases ?? []).join(" "), weight: 3 },
  ]);

  const real = data.real ?? [];
  const realIndex = new TextIndex<RealPlace>(real, (p) => [
    { text: `${p.inGame} ${p.real} ${(p.says ?? []).join(" ")}`, weight: 4, name: true },
    { text: `${p.city} ${p.about}`, weight: 1 },
  ]);

  const regionNames = regions.map((r) => {
    const names = [r.name, r.name.replace(/national park/i, ""), r.name.replace(/^leonida /i, ""), r.name.replace(/^mount /i, "")];
    return { r, names: [...new Set(names.map(normalize).filter((n) => n.length > 3))].sort((a, b) => b.length - a.length) };
  });

  /** Finds by exact name. Names shared with a place or a region stay with the place. */
  const byPlaceName = new Set(places.flatMap((p) => [p.name, ...(p.aliases ?? [])]).map((n) => normalize(n).replace(/^the /, "")));
  const byName = new Map<string, MapLocation>();
  for (const l of locations) {
    for (const n of [normalize(l.name), normalize(shortName(l.name))]) if (n.length > 3 && !byName.has(n)) byName.set(n, l);
  }
  const pinNames = new Map(byName);
  for (const p of [...places, ...regions]) byName.delete(normalize(p.name));

  /** "Shayna's call from prison", "Nods to Michael …": these words don't say where a trip starts or ends when they're in a find's name. */
  const titles = [...pinNames.keys()].filter((n) => /\b(to|from|near|by|around|beside|between|and)\b/.test(n)).sort((a, b) => b.length - a.length);
  const ONE = "thatfind";
  /** The question with such a name as one word, and the way back. */
  const oneWord = (t: string) => {
    const n = titles.find((x) => ` ${t} `.includes(` ${x} `));
    return n ? { t: ` ${t} `.replace(` ${n} `, ` ${ONE} `).trim(), back: (w: string) => w.replace(ONE, n) } : { t, back: (w: string) => w };
  };

  const regionOf = (l: MapLocation) => (l.region ? regionById.get(l.region) : undefined);
  const where = (l: MapLocation) => l.area ?? [l.place, regionOf(l)?.name].filter(Boolean).join(", ");
  const shortWhere = (l: MapLocation) => {
    const region = regionOf(l)?.name;
    if (l.place && region && normalize(l.place) !== normalize(region)) return `${l.place}, ${region}`;
    return l.place ?? region ?? "Leonida";
  };

  // ---------- Finding what was said ----------

  /** A region named outright in the sentence ("in Vice City", "the Keys"). Returns the words it used up. */
  function regionIn(t: string): { region: Region; said: string } | null {
    for (const { r, names } of regionNames) {
      for (const n of names) if (new RegExp(`\\b${n}\\b`).test(t)) return { region: r, said: n };
    }
    // Mangled by speech recognition ("port gel horn", "mount calaga").
    let best: { region: Region; said: string; slips: number } | null = null;
    for (const { r, names } of regionNames) {
      for (const n of names) {
        const hit = nameInText(t, n);
        if (hit && (!best || hit.slips < best.slips)) best = { region: r, ...hit };
      }
    }
    return best;
  }

  /** "Saloon" and "power plant" say what kind of place it is. */
  const justKind = (words: string) => data.named?.()?.kindIn(words)?.said === words;

  function placeIn(t: string): { place: GamePlace; said: string } | null {
    let best: { place: GamePlace; said: string; weight: number } | null = null;
    for (const p of places) {
      if (p.type === "region") continue;
      for (const n of [p.name, ...(p.aliases ?? [])].map(normalize)) {
        if (n.length <= 3 || !new RegExp(`\\b${n}\\b`).test(t)) continue;
        // "A power station in Ocean Beach" is about Ocean Beach, though there's only one power station.
        const weight = justKind(n) ? 1 : n.length;
        if (weight > (best?.weight ?? 0)) best = { place: p, said: n, weight };
      }
    }
    if (best) return best;
    let near: { place: GamePlace; said: string; slips: number } | null = null;
    for (const p of places) {
      if (p.type === "region") continue;
      const hit = nameInText(t, p.name);
      // The nearest saloon isn't Salton.
      if (hit && hit.slips > 0 && (!near || hit.slips < near.slips) && !justKind(hit.said)) near = { place: p, ...hit };
    }
    return near;
  }

  /** Pins in a place: filed under it, under something inside it (Casa Guardia is in Little Cuba), or within its bounds. */
  const pinsAt = (p: GamePlace) => {
    const names = new Set([p, ...places.filter((x) => x.parent === p.name)].map((x) => normalize(x.name)));
    const filed = locations.filter((l) => l.place && names.has(normalize(l.place)));
    const km = filed.length ? p.radiusKm * 1.1 : Math.max(1.5, p.radiusKm * 1.2);
    const seen = new Set(filed.map((l) => l.id));
    return [...filed, ...placed.filter((l) => !seen.has(l.id) && KM([p.lng, p.lat], [l.lng, l.lat]) <= km)];
  };

  /** A door or safe with a known code. Two pins for the same safe count once. */
  interface CodeRow {
    loc: MapLocation;
    item?: SetItem;
    label: string;
    code: string;
  }

  /** Every code in a place or region: pins of their own first, then the ones that belong to an item of a set. */
  function codesIn(here: (at: { place?: string; name: string; region: RegionId | null | undefined }) => boolean): CodeRow[] {
    const out: (CodeRow & { at: readonly [number, number] | null })[] = [];
    const add = (row: CodeRow, at: { lng?: number; lat?: number }) => {
      const spot = at.lng != null && at.lat != null ? ([at.lng, at.lat] as const) : null;
      if (!out.some((o) => o.code === row.code && (!o.at || !spot || KM(o.at, spot) < 5))) out.push({ ...row, at: spot });
    };
    const open = locations.filter((l) => l.codes?.length && !l.spoiler);
    for (const l of open) {
      if (l.points?.length || !here({ place: l.place, name: l.name, region: l.region })) continue;
      const name = shortName(l.name);
      const known = contentWords(name);
      for (const c of l.codes!) {
        const label = l.codes!.length === 1 ? name : contentWords(c.label).some((w) => known.includes(w)) ? c.label : `${name}, ${c.label.toLowerCase()}`;
        add({ loc: l, label, code: c.code }, l);
      }
    }
    for (const l of open) {
      for (const x of itemsOf(l)) {
        const codes = codesOf(x);
        if (!codes.length || !here({ place: x.point.place, name: x.point.name, region: regionOfPlace.get(normalize(x.point.place ?? "")) ?? l.region })) continue;
        for (const c of codes) add({ loc: l, item: x, label: codes.length > 1 ? c.label : itemTitle(x), code: c.code }, x.point);
      }
    }
    return out;
  }
  const regionOfPlace = new Map(places.map((p) => [normalize(p.name), p.region]));

  function codesPlan(rows: CodeRow[], title: string, ctx: GuideContext, opts: { category?: CategoryId; region?: RegionId } = {}): Plan {
    if (rows.length === 1) return rows[0].item ? itemPlan(ctx.item === rows[0].item.i && ctx.pinId === rows[0].loc.id ? rows[0].item : { ...rows[0].item, alike: [] }, ctx, "codes") : pinPlan(rows[0].loc, ctx, "codes", true);
    const p = listPlan([...new Set(rows.map((r) => r.loc))], ctx, title, { ...opts, inOrder: true });
    return {
      ...p,
      reply: {
        ...p.reply,
        text: `${rows.length} ${title}:\n${rows.map((r) => `• ${r.label}: ${r.code}`).join("\n")}`,
        speak: `I have ${rows.length} ${title}. ${rows.slice(0, 3).map((r) => `${r.label}, ${spellCode(r.code)}`).join(". ")}.${rows.length > 3 ? " The rest are on screen." : ""}`,
      },
    };
  }

  const near = (c: readonly [number, number], n: number, skip: ReadonlySet<string> = new Set(), category?: CategoryId) =>
    placed
      .filter((l) => !skip.has(l.id) && (!category || l.category === category) && !isSpread(l))
      .map((l) => ({ l, d: KM(c, [l.lng, l.lat]) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, n)
      .map((x) => x.l);

  /** Every spot a find has: all of a set's, or its own. */
  const spotsOf = (l: MapLocation): { lng: number; lat: number }[] => {
    const own = itemsOf(l).map((x) => x.point);
    return own.length ? own : isPlaced(l) ? [l] : [];
  };
  /** Closest first by nearest spot, so a chain of cinemas counts wherever it has one. */
  const byNearestSpot = (c: readonly [number, number], xs: readonly MapLocation[]) =>
    xs
      .map((l) => ({ l, d: Math.min(...spotsOf(l).map((p) => KM(c, [p.lng, p.lat]))) }))
      .filter((x) => Number.isFinite(x.d))
      .sort((a, b) => a.d - b.d);

  /** Unfound first, then best evidence, then newest. */
  const best = (xs: readonly MapLocation[], found: ReadonlySet<string>) =>
    [...xs].sort(
      (a, b) =>
        Number(found.has(a.id)) - Number(found.has(b.id)) ||
        RANK[a.confidence] - RANK[b.confidence] ||
        Number(isPlaced(b)) - Number(isPlaced(a)) ||
        b.addedAt.localeCompare(a.addedAt),
    );

  // ---------- Whose name is it? ----------

  const wordsOf = (s: string) => contentWords(asStems(s)).filter((w) => !/^(find|get|do|tell|show|nearest|closest|see)$/.test(w));
  let names: string[][] | null = null;
  /** Whether a find or an item of a set has just this name, or these words in its name. */
  function goesBy(words: string): "exact" | "part" | null {
    names ??= locations.flatMap((l) => [l.name, shortName(l.name), ...(l.points ?? []).map((p) => p.name)]).map(wordsOf);
    const asked = wordsOf(words);
    if (!asked.length) return null;
    let part = false;
    for (const n of names) {
      if (!asked.every((w) => n.includes(w))) continue;
      if (new Set(n).size === new Set(asked).size) return "exact";
      part = true;
    }
    return part ? "part" : null;
  }
  let tags: Set<string> | null = null;
  /** The finds are tagged by hand with what people call them: a fence is somebody who buys stolen goods, not the hotel of that name. */
  const isTag = (words: string) => (tags ??= new Set(locations.flatMap((l) => (l.tags ?? []).map((x) => wordsOf(x).join(" "))))).has(wordsOf(words).join(" "));
  let plain: Set<string> | null = null;
  /** Everyday words, as the finds and tips use them. Shops are called This, Health and Moon, and nobody who says so means the shop. */
  function isPlain(words: string): boolean {
    plain ??= new Set(
      [...locations.flatMap((l) => [l.summary, ...l.details, ...(l.steps ?? [])]), ...tips.flatMap((x) => [x.title, ...(Object.values(x).filter((v) => typeof v === "string") as string[])])]
        .flatMap((s) => s.match(/(?<![.!?“"]\s?)\b[a-z][a-z']+\b/g) ?? [])
        .flatMap((w) => contentWords(asStems(w))),
    );
    return wordsOf(words).every((w) => plain!.has(w));
  }

  // ---------- Saying it ----------

  function chipsFor(l: MapLocation, ctx: GuideContext, not?: Aspect): string[] {
    const c: string[] = [];
    if (l.codes?.length && not !== "codes") c.push("What's the code?");
    if (l.steps?.length && not !== "steps") c.push("How do I do it?");
    if (l.rewards?.length && not !== "rewards") c.push("What do I get?");
    if (isPlaced(l)) c.push("Route me there");
    if (!ctx.found.has(l.id)) c.push("Mark it found");
    c.push(isPlaced(l) ? "What's nearby?" : "Surprise me");
    return c.slice(0, 4);
  }

  function caveat(l: MapLocation): string {
    if (l.confidence === "reported") return " Players report this one; it isn't fully verified yet.";
    if (l.confidence === "theory") return " Nobody has cracked this one yet, so treat it as a theory.";
    return "";
  }

  /** A set can hold nine codes. When the question names one ("the Donovan Banks code"), that's the one to read out. */
  function codesFor(l: MapLocation, asked: string) {
    const codes = l.codes ?? [];
    const words = contentWords(asked).filter((w) => !contentWords(l.name).includes(w));
    if (codes.length < 2 || !words.length) return codes;
    const hits = codes.map((c) => contentWords(c.label).filter((w) => words.includes(w)).length);
    const most = Math.max(...hits);
    return most ? codes.filter((_, i) => hits[i] === most) : codes;
  }

  /** The same answer with something said before it. */
  const ledBy = (lead: string, p: Plan): Plan => ({ ...p, reply: { ...p.reply, text: `${lead}${p.reply.text}`, speak: `${lead}${p.reply.speak ?? p.reply.text}` } });

  function pinPlan(l: MapLocation, ctx: GuideContext, aspect: Aspect = "summary", revealed = false, asked = ""): Plan {
    const remember = { pinId: l.id, item: null as number | null, regionId: l.region, spoilerFor: null as string | null };
    const act: Act = { type: "pin", id: l.id };

    if (l.spoiler && !revealed && aspect !== "proof") {
      return {
        act,
        remember: { ...remember, spoilerFor: l.id },
        reply: {
          text: `${shortName(l.name)}: ${shortWhere(l)}. This one gives away part of the story, so I'm holding the rest back. Want it spoiled?`,
          chips: ["Yes, spoil it", "No thanks", "Surprise me"],
        },
      };
    }

    if (aspect === "codes") {
      if (l.codes?.length) {
        const codes = codesFor(l, asked);
        const many = l.codes.length > 1;
        const say = codes.map((c) => `${many ? `${c.label}: ` : ""}${c.code}${c.note ? ` (${c.note})` : ""}`).join("; ");
        const speak = codes.map((c) => `${many ? `${c.label}, ` : ""}${spellCode(c.code)}`).join(". ");
        return {
          act,
          remember,
          reply: {
            text:
              codes.length > 1
                ? `Codes for ${shortName(l.name)}:\n${codes.map((c) => `• ${c.label}: ${c.code}${c.note ? ` (${c.note})` : ""}`).join("\n")}`
                : many
                  ? `${say}. From "${l.name}".`
                  : `The code for ${shortName(l.name)} is ${say}. ${dot(where(l))}`,
            speak: `${vary(l.id, ["Got it.", "Here you go.", "Write this down."])} ${speak}.${many ? "" : ` That's for ${shortName(l.name)}, in ${shortWhere(l)}.`}`,
            chips: chipsFor(l, ctx, "codes"),
          },
        };
      }
      return {
        act,
        remember,
        reply: {
          text: `I don't have a fixed code for ${shortName(l.name)}. ${l.steps?.length ? "The way in is in the steps." : dot(l.summary)}`,
          chips: chipsFor(l, ctx, "codes"),
        },
      };
    }

    if (aspect === "steps" && l.steps?.length) {
      const all = l.steps.map((s, i) => `${i + 1}. ${s}`).join("\n");
      const first = l.steps.slice(0, 3).map(dot).join(" Then: ");
      return {
        act,
        remember,
        reply: {
          text: `${l.name}, step by step:\n${all}`,
          speak: `${first}${l.steps.length > 3 ? ` The other ${l.steps.length - 3 === 1 ? "step is" : `${l.steps.length - 3} steps are`} on your screen.` : ""}`,
          chips: chipsFor(l, ctx, "steps"),
        },
      };
    }

    if (aspect === "rewards") {
      return {
        act,
        remember,
        reply: {
          text: l.rewards?.length ? `${l.name} gets you: ${list(l.rewards, 6)}.` : `None of my sources mention a reward for ${l.name}. ${dot(l.summary)}`,
          chips: chipsFor(l, ctx, "rewards"),
        },
      };
    }

    if (aspect === "needs") {
      const needs = [
        ...(l.requirements ?? []),
        ...(l.chapter && !(l.requirements ?? []).some((r) => /chapter/i.test(r)) ? [`Chapter ${l.chapter} or later`] : []),
        ...(l.missable ? ["You can miss it, so do it when you see it"] : []),
      ];
      return {
        act,
        remember,
        reply: {
          text: needs.length ? `For ${l.name} you need: ${needs.join("; ")}.` : `Nothing special listed for ${l.name}. ${dot(where(l))}`,
          chips: chipsFor(l, ctx, "needs"),
        },
      };
    }

    if (aspect === "proof") {
      const src = l.sources.map((s) => s.label.split(/[:—-]/)[0].trim()).filter(Boolean);
      const label =
        l.confidence === "confirmed"
          ? "That one's confirmed: someone reputable did it in-game and published how."
          : l.confidence === "reported"
            ? "It's reported. Players or guides say so, but it isn't independently verified."
            : "It's a theory. It tells you where to look, not what's there.";
      return {
        act,
        remember,
        reply: { text: `${label}${src.length ? ` Sources: ${list([...new Set(src)], 4)}.` : ""}`, chips: chipsFor(l, ctx) },
      };
    }

    if (aspect === "more") {
      const extra = l.details.slice(0, 2).join(" ");
      return {
        act,
        remember,
        reply: { text: extra || `${dot(l.summary)}${caveat(l)}`, speak: l.details[0] ?? l.summary, chips: chipsFor(l, ctx, "more") },
      };
    }

    const some = itemsOf(l).filter((x) => ctx.found.has(itemKey(x))).length;
    const foundIt = ctx.found.has(l.id) ? " You've already ticked this one off." : some ? ` You've found ${some} of ${l.points!.length}.` : "";
    const code = l.codes?.length === 1 ? ` The code is ${l.codes[0].code}.` : "";
    const codeSpoken = l.codes?.length === 1 ? ` The code is ${spellCode(l.codes[0].code)}.` : "";
    const spot = where(l);
    const off = isPlaced(l) ? "" : " I can't put it on the map yet.";
    return {
      act,
      remember,
      reply: {
        text: `${l.name}. ${dot(l.summary)}${code}${spot ? ` Where: ${dot(spot)}` : ""}${off}${caveat(l)}${foundIt}`,
        speak: `${l.name}. ${dot(l.summary)}${codeSpoken}${off}${caveat(l)}${foundIt}`,
        chips: chipsFor(l, ctx),
      },
    };
  }

  /** One item of a set: where to look, and what it's part of. "Next" walks on from here. */
  function itemPlan(m: SetItem & Partial<ItemMatch>, ctx: GuideContext, aspect: Aspect = "summary", lead = ""): Plan {
    const { loc: l, i, point: p } = m;
    const key = itemKey(m);
    const title = itemTitle(m);
    const alike = m.alike ?? [];
    // Keep a walk that's already under way. Otherwise: the other matches, or the rest of the set by distance.
    const walk = ctx.list?.includes(key) ? ctx.list : (alike.length > 1 && alike.length < 60 ? alike : walkFrom(m)).map(itemKey);
    const remember = { pinId: l.id, item: i, regionId: l.region, spoilerFor: null as string | null, list: walk, listPos: walk.indexOf(key) };
    const act: Act = { type: "pin", id: l.id, item: i };
    const place = p.place && !normalize(`${title} ${p.area ?? ""}`).includes(normalize(p.place)) ? `, ${p.place}` : "";
    const have = ctx.found.has(key);
    const codes = codesOf(m);
    const one = codes.length === 1;
    const note = (c: SecretCode) => (c.note ? ` (${c.note})` : "");
    const chips = ["Next one", "Route me there", have ? null : "Mark it found", l.steps?.length && aspect !== "steps" ? "How do I do it?" : null, "Show the whole set"].filter((c): c is string => !!c).slice(0, 4);
    const spot = `${title}${place}.${p.area ? ` ${dot(p.area)}` : ""}`;

    if (aspect === "codes" || aspect === "steps" || aspect === "rewards" || aspect === "needs" || aspect === "proof") {
      const base = pinPlan(l, ctx, aspect === "steps" && !l.steps?.length ? "more" : aspect, false, p.name);
      if (aspect === "codes" && codes.length) {
        return {
          act,
          remember,
          reply: {
            text: one
              ? `${title}: ${codes[0].code}${note(codes[0])}. ${p.area ? dot(p.area) : ""}`.trim()
              : `Codes for ${title}:\n${codes.map((c) => `• ${c.label}: ${c.code}${note(c)}`).join("\n")}`,
            speak: one ? `${spellCode(codes[0].code)}. That's for ${title}.` : codes.map((c) => `${c.label}, ${spellCode(c.code)}`).join(". "),
            chips,
          },
        };
      }
      // Never read out a neighbour's code as if it were this one's. A code with no spot is the whole set's.
      if (aspect === "codes" && !(l.codes ?? []).some((c) => c.spot == null)) {
        return { act, remember, reply: { text: `I don't have a code for ${title}. ${p.area ? dot(p.area) : ""}`.trim(), chips: ["Next one", "Show the whole set", "List the safe codes"] } };
      }
      return { act, remember, reply: { text: `${spot}\n${base.reply.text}`, speak: base.reply.speak ?? base.reply.text, chips } };
    }
    const codeText = !codes.length ? "" : one ? ` The code is ${codes[0].code}.` : ` ${codes.map((c) => `${c.label}: ${c.code}`).join(". ")}.`;
    const codeSpoken = !codes.length ? "" : one ? ` The code is ${spellCode(codes[0].code)}.` : ` ${codes.map((c) => `${c.label}, ${spellCode(c.code)}`).join(". ")}.`;
    const several = alike.length > 1 && !lead ? ` ${plural(alike.length, "spot")} fit that. Say "next" for another.` : "";
    return {
      act,
      remember,
      reply: {
        text: `${lead}${spot}${codeText}${have ? " You've already ticked this one off." : ""}${several} It's one of ${l.points!.length} in "${l.name}".`,
        speak: `${lead}${spot}${codeSpoken}${have ? " You've already ticked this one off." : ""}${several ? " Say next for another." : ""}`,
        chips,
      },
    };
  }

  /** "The nearest one" with nowhere to measure from: the whole set. */
  function zoomIn(l: MapLocation, what: string, ctx: GuideContext): Plan {
    return {
      ...pinPlan(l, ctx),
      reply: {
        // "All eight garages you can buy" says how many there are.
        text: `${/\d|\b(two|three|four|five|six|seven|eight|nine|ten)\b/i.test(l.name) ? l.name : `${l.name}: ${itemsOf(l).length} on the map`}. Zoom in to where you are, or name a place, and I'll pick the closest.`,
        chips: ["Vice City", "Key Lento", "Port Gellhorn"].map((c) => `Closest ${what} to ${c}`),
      },
    };
  }

  /** A set whose items are far apart, so it isn't "in" any one place. */
  const isSpread = (l: MapLocation, km = 12) => spreadKm(l) > km;

  /** A "Show …" button, with the short name when that still finds the same thing. */
  const showChips = new Map<string, string>();
  function showChip(l: MapLocation): string {
    let c = showChips.get(l.id);
    if (!c) {
      const short = shortName(l.name);
      const hit = short === l.name ? undefined : pins.search(short, { limit: 1 })[0];
      c = `Show ${hit?.ref === l && !items.named(short, { rival: hit }) ? short : l.name}`;
      showChips.set(l.id, c);
    }
    return c;
  }

  /** What a remembered list entry opens: a find, or one item of a set. */
  function entryPlan(key: string | undefined, ctx: GuideContext): Plan | null {
    if (!key) return null;
    if (key.startsWith("@")) return talk()?.entry(key, ctx) ?? null;
    const one = items.byKey(key);
    if (one) return itemPlan(one, ctx);
    const l = byId.get(key);
    return l ? pinPlan(l, ctx) : null;
  }

  /** Where the player is looking: the open item or pin, else the middle of the map once it's zoomed in on something. */
  function hereOf(ctx: GuideContext): [number, number] | undefined {
    const pin = ctx.pinId ? byId.get(ctx.pinId) : undefined;
    const open = pin && ctx.item != null ? items.byKey(`${pin.id}/${ctx.item}`) : null;
    if (open) return [open.point.lng, open.point.lat];
    if (pin && isPlaced(pin) && !(pin.points && pin.points.length > 1)) return [pin.lng, pin.lat];
    return ctx.zoom == null || ctx.zoom >= 8 ? ctx.center : undefined;
  }

  function listPlan(xs: MapLocation[], ctx: GuideContext, title: string, opts: { category?: CategoryId; region?: RegionId; inOrder?: boolean } = {}): Plan {
    const { inOrder, ...filters } = opts;
    const sorted = inOrder ? xs : best(xs, ctx.found);
    if (!sorted.length) {
      return {
        act: { type: "none" },
        reply: {
          text: `I don't have any ${title} charted yet. New finds land every day.`,
          chips: ["What's new?", "Surprise me", "List the safe codes"],
        },
      };
    }
    // A list of one is just that find.
    if (sorted.length === 1) return pinPlan(sorted[0], ctx);
    const have = sorted.filter((l) => ctx.found.has(l.id)).length;
    const names = sorted.map((l) => shortName(l.name));
    return {
      act: { type: "list", ids: sorted.map((l) => l.id), ...filters },
      remember: { list: sorted.map((l) => l.id), listPos: -1, regionId: opts.region ?? null, pinId: null, item: null },
      reply: {
        text: `${sorted.length} ${title}: ${dot(list(names, 6))}${have ? ` You've found ${have} of them.` : ""}`,
        speak: `I've got ${sorted.length} ${title}. ${sorted.length > 1 ? `Start with ${dot(list(names.slice(0, 3)))}` : dot(names[0])}${have ? ` You've found ${have} of them.` : ""}`,
        chips: [...sorted.slice(0, 3).map(showChip), sorted.length > 1 ? "Next one" : "Route me there"],
      },
    };
  }

  const kindName = (c: CategoryId | undefined, n: number) =>
    c ? (n === 1 ? categories[c].label.toLowerCase() : { "easter-egg": "Easter eggs", secret: "secrets", safe: "safes and codes", collectible: "collectibles", wildlife: "animals", vehicle: "vehicles", mission: "side missions", money: "money spots", activity: "things to do", story: "story places", service: "useful places", tip: "tips" }[c]) : n === 1 ? "secret" : "secrets";

  function regionPlan(r: Region, ctx: GuideContext): Plan {
    const here = best(locations.filter((l) => l.region === r.id), ctx.found);
    const left = here.filter((l) => !ctx.found.has(l.id));
    const top = left.slice(0, 3).map((l) => shortName(l.name));
    return {
      act: { type: "region", id: r.id },
      remember: { regionId: r.id, pinId: null, item: null, list: here.map((l) => l.id), listPos: -1 },
      reply: {
        text: `${r.name}. ${dot(r.tagline)} ${here.length ? `${plural(here.length, "pin")} here${left.length !== here.length ? `, ${left.length} still to find` : ""}.` : "Nothing charted here yet."}${top.length ? ` Start with ${dot(list(top))}` : ""}`,
        chips: [...left.slice(0, 2).map(showChip), `Plan a hunt in ${r.name}`, "What's new?"],
      },
    };
  }

  /** "Cocaine flamingos (4) and Collectible cards (2)": what the big sets have in one place. */
  function fromSets(xs: SetItem[], skip: ReadonlySet<string>, lead: string): string {
    const count = new Map<MapLocation, number>();
    for (const x of xs) if (!skip.has(x.loc.id)) count.set(x.loc, (count.get(x.loc) ?? 0) + 1);
    const rows = [...count].sort((a, b) => b[1] - a[1]);
    return rows.length ? ` ${lead}: ${list(rows.map(([l, n]) => `${setNoun(l)}${n > 1 ? ` (${n})` : ""}`), 3)}.` : "";
  }

  function placePlan(p: GamePlace, ctx: GuideContext): Plan {
    const itself = normalize(p.name);
    const here = best(pinsAt(p), ctx.found).filter((l) => !isSpread(l, Math.max(6, p.radiusKm * 3)) || normalize(l.name).startsWith(itself));
    const top = here.slice(0, 3).map((l) => shortName(l.name));
    const sets = fromSets(items.at(p.name), new Set(here.map((l) => l.id)), here.length ? "Also there" : "There");
    return {
      act: { type: "gameplace", id: p.id },
      remember: { regionId: p.region, pinId: null, item: null, list: here.map((l) => l.id), listPos: -1 },
      reply: {
        text: `${p.name}. ${p.about ? dot(p.about) : p.parent ? `It's in ${p.parent}.` : ""} ${here.length ? `${plural(here.length, "secret")} around there: ${dot(list(top))}` : sets ? "" : "Nothing charted there yet."}${sets}`.replace(/\s+/g, " "),
        speak: `${p.name}. ${here.length ? `${plural(here.length, "secret")} around there. ${top.length > 1 ? `Start with ${dot(top[0])}` : dot(top[0])}` : sets ? sets.trim() : "Nothing charted there yet."}`,
        chips: [...here.slice(0, 3).map(showChip), "What's nearby?"].slice(0, 4),
      },
    };
  }

  function tipPlan(hits: Tip[], ctx: GuideContext): Plan {
    const [t, ...rest] = hits;
    return {
      act: t.locationId && byId.has(t.locationId) ? { type: "pin", id: t.locationId } : { type: "none" },
      remember: t.locationId ? { pinId: t.locationId } : {},
      reply: {
        text: `${dot(t.title)} ${dot(t.body)}${t.confidence === "confirmed" ? "" : " (Reported, not verified.)"}`,
        speak: `${dot(t.title)} ${dot(t.body)}`,
        chips: [...rest.slice(0, 2).map((x) => x.title), "Another tip", "Surprise me"].filter((c) => c.length <= 60),
      },
    };
  }

  function newsPlan(topic: string[]): Plan {
    const items = [...news.items].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    if (topic.length) {
      const idx = new TextIndex(items, (i) => [{ text: i.title, weight: 3, name: true }, { text: `${i.summary ?? ""} ${i.tags.join(" ")}`, weight: 1 }]);
      const hits = idx.search(topic.join(" "), { limit: 4, minCoverage: 0.6 }).map((h) => h.ref);
      if (hits.length) {
        return {
          act: { type: "none" },
          reply: {
            text: `Latest on that:\n${hits.map((i) => `• ${i.title} (${i.source})`).join("\n")}`,
            speak: `Latest on that. ${dot(hits[0].title)} That's from ${hits[0].source}.${hits.length > 1 ? " There's more on your screen." : ""}`,
            chips: ["What's new today?", "Newest secrets"],
          },
        };
      }
    }
    const b = news.brief;
    const lines = b?.bullets.length ? b.bullets.map((x) => x.text) : items.slice(0, 4).map((i) => i.title);
    return {
      act: { type: "none" },
      reply: {
        text: `${b ? `${dot(b.headline)}\n` : ""}${lines.slice(0, 4).map((x) => `• ${x}`).join("\n")}`,
        speak: `${b ? dot(b.headline) : "Here's today's news."} ${lines.slice(0, 2).map(dot).join(" ")}`,
        chips: ["Newest secrets", "Give me a tip", "Surprise me"],
      },
    };
  }

  function progressPlan(ctx: GuideContext): Plan {
    const all = locations.length;
    const have = locations.filter((l) => ctx.found.has(l.id)).length;
    const lists = goals?.progressLine(ctx) ?? "";
    if (!have) {
      return {
        act: { type: "none" },
        reply: {
          text: `${lists ? `${lists} On the map, you` : "You"} haven't ticked anything off yet, out of ${all}. Open a secret and hit "Found it", or just tell me when you find one.`,
          chips: ["Where should I start?", ...(goals ? ["What do I need for 100%?"] : []), "Surprise me"],
        },
      };
    }
    const rows = regions
      .map((r) => {
        const here = locations.filter((l) => l.region === r.id);
        return { r, n: here.filter((l) => ctx.found.has(l.id)).length, of: here.length };
      })
      .filter((x) => x.of);
    const pct = Math.max(1, Math.round((have / all) * 100));
    return {
      act: { type: "none" },
      reply: {
        text: `You've found ${have} of ${all}, that's ${pct}%.\n${rows.map((x) => `• ${x.r.name}: ${x.n} of ${x.of}`).join("\n")}${lists ? `\n${lists}` : ""}`,
        speak: `You've found ${have} of ${all}. That's ${pct} percent.${lists ? ` ${lists}` : ""}`,
        chips: ["What should I do next?", ...(goals ? ["What's left for 100%?"] : []), "Surprise me"],
      },
    };
  }

  const titled = (words: string) => words.replace(/\b[a-z]/g, (c) => c.toUpperCase());

  /** A set of separate things to collect, as opposed to one secret with several spots. */
  const isCollection = (l: MapLocation) => {
    const n = itemsOf(l).length;
    return n > 1 && (/^(all|every)\b/i.test(l.name) || ["collectible", "money", "service", "activity"].includes(l.category) || (["vehicle", "safe"].includes(l.category) && n >= 5));
  };

  /** "A mural" out of "five secret murals": one of the set, not the set. */
  const wantsOne = (words: string, l: MapLocation) => {
    const named = normalize(l.name).split(" ");
    return words.split(" ").some((w) => w.length > 2 && !named.includes(w) && [`${w}s`, `${w}es`, w.replace(/y$/, "ies")].some((x) => x !== w && named.includes(x)));
  };

  const aboutIt = (words: string, l: MapLocation) => {
    const label = new Set(contentWords(`${l.name} ${l.id.replace(/-/g, " ")} ${(l.tags ?? []).join(" ")} ${l.place ?? ""} ${l.area ?? ""}`));
    const said = contentWords(words);
    return said.filter((w) => label.has(w)).length * 2 >= said.length;
  };

  /**
   * Ticks off (or puts back) what the words name; no words means what's open. It has to be sure:
   * a wrong tick is worse than a question, so an unknown name ticks nothing, and one thing out
   * of a collection never ticks the lot. `words` can also be a find's id or an item's key.
   */
  function foundPlan(words: string, ctx: GuideContext, opts: { value: boolean; whole?: boolean }): Plan {
    const pin = ctx.pinId ? byId.get(ctx.pinId) : undefined;
    const openItem = pin && ctx.item != null ? items.byKey(`${pin.id}/${ctx.item}`) : null;
    const said = words.trim();
    const inOpenSet = pin ? items.exactly(said, { within: pin.id }) : null;
    // An exact name beats a guess: in the open set, then a find of its own, then an item of any set.
    const exact =
      items.byKey(said) ??
      byId.get(said) ??
      (inOpenSet?.loc.id === pin?.id ? inOpenSet : null) ??
      pinNames.get(normalize(said)) ??
      pinNames.get(`the ${normalize(said)}`) ??
      // "Found Sands of Time" is the find by that name, not the pool table in there.
      [items.exactly(said, { near: hereOf(ctx) })].find((x) => x && !namedAfterPlace(x)) ??
      undefined;
    if (!opts.value) return putBack(words, { exact, openItem, pin, whole: !!opts.whole }, ctx);
    if (exact && "loc" in exact) return tickItem(exact, ctx);

    let target = exact;
    if (!target && contentWords(words).length) {
      const top = preferred(pins.search(words, { limit: 6, minCoverage: 0.5 }), words);
      if (!opts.whole) {
        const inOpen = pin ? items.within(pin.id, words, 3) : [];
        // "Found a flamingo" with one open means that one, not the first on the list.
        const one = inOpen.find((x) => openItem && x.i === openItem.i) ?? inOpen[0] ?? items.named(words, { rival: top, near: hereOf(ctx) });
        if (one && !(openItem && one.loc === openItem.loc && wantsOne(words, one.loc))) return tickItem(one, ctx);
      }
      // Part of its name has to be there, or most of what was said has to be its place or nickname.
      // Words that only turn up somewhere in its guide text don't count.
      if (top && ((top.nameCoverage >= 0.2 && top.coverage >= 0.6) || (top.coverage >= 0.8 && aboutIt(words, top.ref)))) target = top.ref;
      if (!target) {
        const guess = top && top.nameCoverage > 0 ? [`Found ${shortName(top.ref.name)}`] : [];
        return {
          act: { type: "none" },
          reply: {
            text: `I don't have that one by that name, so I haven't ticked anything off. Open it on the map and say "found it", or say its name the way the map shows it.`,
            speak: "I don't have that one by that name, so I haven't ticked anything off. Open it on the map, then say found it.",
            chips: [...guess, "My progress"],
          },
        };
      }
    }
    target ??= openItem && !opts.whole ? undefined : pin;
    if (!target) {
      if (openItem) return tickItem(openItem, ctx);
      return { act: { type: "none" }, reply: { text: "Which one did you find? Open it on the map or say its name.", chips: ["My progress"] } };
    }

    const set = itemsOf(target);
    if (!opts.whole && set.length > 1 && (isCollection(target) || wantsOne(words, target))) {
      if (openItem?.loc.id === target.id) return tickItem(openItem, ctx);
      const from = hereOf(ctx);
      const left = set.filter((x) => !ctx.found.has(itemKey(x)));
      const closest = from ? [...left].sort((a, b) => KM(from, [a.point.lng, a.point.lat]) - KM(from, [b.point.lng, b.point.lat])) : left;
      return whichOne(target, closest, `Found all ${set.length}`, "Found");
    }

    const already = ctx.found.has(target.id);
    const count = locations.filter((l) => ctx.found.has(l.id)).length + (already ? 0 : 1);
    const next = isPlaced(target) ? near([target.lng, target.lat], 1, new Set([...ctx.found, target.id]))[0] : undefined;
    return {
      act: { type: "found", ids: [target.id], found: true },
      remember: { pinId: target.id },
      reply: {
        text: `${already ? "Already ticked off" : vary(target.id, ["Nice. Ticked off", "Got it. Ticked off", "Good eye. Ticked off"])}: ${shortName(target.name)}${set.length > 1 && !/^all \d/i.test(target.name) ? `, all ${set.length} spots` : ""}. That's ${count} of ${locations.length}.${next ? ` Closest one you're missing is ${dot(shortName(next.name))}` : ""}`,
        chips: next ? [showChip(next), "My progress", "Surprise me"] : ["My progress", "Surprise me"],
      },
    };
  }

  /** Something from a set was named, but not which: show the set and offer two of them, or the lot. */
  function whichOne(l: MapLocation, of: SetItem[], all: string, verb: "Found" | "Unmark"): Plan {
    const names = of.map(itemTitle).filter((n, k, xs) => xs.indexOf(n) === k).slice(0, 2);
    const n = verb === "Found" ? itemsOf(l).length : of.length;
    return {
      act: { type: "pin", id: l.id, item: null },
      remember: { pinId: l.id, item: null, list: undefined, listPos: -1 },
      reply: {
        text:
          verb === "Found"
            ? `Which one? "${l.name}" has ${n} spots. Tap yours on the map and say "found it", or tell me its name.`
            : `Which one? You've ticked ${n} in "${l.name}". Tap yours on the map and say "unmark it", or tell me its name.`,
        speak: verb === "Found" ? `Which one? There are ${n}. Tap yours on the map, or tell me its name.` : `Which one? You've ticked ${n}. Tap yours on the map, or tell me its name.`,
        chips: [...names.map((x) => `${verb} ${x}`), all],
      },
    };
  }

  /** "Unmark it" only ever looks at what's ticked, so a loose name can't drag in something else. */
  function putBack(words: string, about: { exact?: MapLocation | SetItem; openItem: SetItem | null; pin?: MapLocation; whole: boolean }, ctx: GuideContext): Plan {
    const { exact, openItem, pin, whole } = about;
    const nothing = (text: string): Plan => ({ act: { type: "none" }, reply: { text, chips: ["My progress"] } });
    const named = contentWords(words).length > 0;
    const thisOne = openItem && !whole && ctx.found.has(itemKey(openItem)) && (!named || wantsOne(words, openItem.loc)) ? openItem : null;
    const target = exact ?? thisOne ?? (named ? tickedMatch(words, ctx) : whole ? pin : (openItem ?? pin));
    if (!target) {
      if (!ctx.found.size) return nothing("Nothing's ticked off yet, so there's nothing to put back.");
      return nothing(named ? "I can't see that one on your found list, so I haven't changed anything." : "Which one? Open it on the map or say its name.");
    }

    const isItem = "loc" in target;
    const loc = isItem ? target.loc : target;
    const name = isItem ? itemTitle(target) : shortName(loc.name);
    const ticked = isItem ? [] : itemsOf(loc).filter((x) => ctx.found.has(itemKey(x)));
    let ids: string[];
    if (isItem) ids = ctx.found.has(itemKey(target)) ? [itemKey(target)] : [];
    else if (ctx.found.has(loc.id)) ids = [loc.id];
    else if (ticked.length > 1 && !whole) return whichOne(loc, ticked, `Unmark all ${ticked.length}`, "Unmark");
    else ids = ticked.map(itemKey);
    if (!ids.length) return { ...nothing(`${name} isn't ticked off, so there's nothing to change.`), remember: { pinId: loc.id } };
    return {
      act: { type: "found", ids, found: false },
      remember: isItem ? { pinId: loc.id, item: target.i } : { pinId: loc.id },
      reply: { text: `Okay, ${ticked.length === 1 && ids.length === 1 && ids[0] !== loc.id ? itemTitle(ticked[0]!) : name} is back on your list.`, chips: ["My progress", "Surprise me"] },
    };
  }

  /** The ticked find or item that best fits what was said, if most of the words are in its name or place. */
  function tickedMatch(words: string, ctx: GuideContext): MapLocation | SetItem | undefined {
    const want = contentWords(words);
    let best: { x: MapLocation | SetItem; hits: number } | undefined;
    // Finds before items, so "the flamingos" is the set and not the first bird in it.
    const mine = [...ctx.found].map((k) => byId.get(k) ?? items.byKey(k)).filter((x) => !!x);
    const sets = mine.flatMap((x) => ("loc" in x ? [x.loc] : []));
    for (const x of [...mine.filter((m) => !("loc" in m)), ...new Set(sets), ...mine.filter((m) => "loc" in m)]) {
      const have = new Set(contentWords("loc" in x ? `${itemTitle(x)} ${x.point.place ?? ""} ${x.loc.name}` : `${x.name} ${x.place ?? ""}`));
      const hits = want.filter((w) => have.has(w)).length;
      if (hits / want.length >= 0.6 && (!best || hits > best.hits)) best = { x, hits };
    }
    return best?.x;
  }

  function tickItem(one: SetItem, ctx: GuideContext): Plan {
    const key = itemKey(one);
    const walk = ctx.list?.includes(key) ? ctx.list : walkFrom(one).map(itemKey);
    const after = new Set(ctx.found).add(key);
    const set = itemsOf(one.loc);
    const have = set.filter((x) => after.has(itemKey(x))).length;
    const next = walk.slice(walk.indexOf(key) + 1).find((k) => !after.has(k)) ?? walk.find((k) => !after.has(k));
    const nextItem = next ? items.byKey(next) : null;
    return {
      act: { type: "found", ids: [key], found: true },
      remember: { pinId: one.loc.id, item: one.i, list: walk, listPos: walk.indexOf(key) },
      reply: {
        text: `${ctx.found.has(key) ? "Already ticked off" : vary(key, ["Nice. Ticked off", "Got it. Ticked off", "Good eye. Ticked off"])}: ${itemTitle(one)}. That's ${have} of ${set.length} in "${one.loc.name}".${nextItem ? ` Next: ${dot(itemTitle(nextItem))}` : " That's the whole set!"}`,
        chips: nextItem ? ["Next one", "My progress", "Surprise me"] : ["My progress", "Surprise me"],
      },
    };
  }

  function huntPlan(ctx: GuideContext, opts: { region?: Region; category?: CategoryId; place?: GamePlace; near?: [number, number]; count: number; wanted?: number; label?: string }): Plan {
    const here = opts.place ? new Set(pinsAt(opts.place).map((l) => l.id)) : null;
    const fits = placed.filter(
      (l) =>
        l.confidence !== "theory" &&
        !isSpread(l) &&
        (here ? here.has(l.id) : !opts.region || l.region === opts.region.id) &&
        (!opts.category || l.category === opts.category),
    );
    const pool = fits.filter((l) => !ctx.found.has(l.id));
    if (!pool.length) {
      const where = opts.place ? ` in ${opts.place.name}` : opts.region ? ` in ${opts.region.name}` : "";
      const text = fits.length
        ? `You've cleared every stop I have${where}. Pick another area and I'll line up more.`
        : `I don't have ${opts.category ? kindName(opts.category, 2) : "a stop"}${where} to send you to yet. Try a bigger area.`;
      return { act: { type: "none" }, reply: { text, chips: ["Plan me a hunt", "My progress", "Surprise me"] } };
    }
    const anchor: [number, number] = opts.near
      ? opts.near
      : opts.place
        ? [opts.place.lng, opts.place.lat]
        : opts.region
          ? [pool[0].lng, pool[0].lat]
          : (ctx.center ?? [pool[0].lng, pool[0].lat]);
    const start = [...pool].sort((a, b) => KM(anchor, [a.lng, a.lat]) - KM(anchor, [b.lng, b.lat]))[0];
    // Most missions wait for the right moment in the story. A stop you can do right now is worth going a bit further for.
    const away = (l: Placed) => KM([start.lng, start.lat], [l.lng, l.lat]) + (l.category === "mission" && !opts.category ? 1.5 : 0);
    const picks: Placed[] = [];
    for (const l of [...pool].sort((a, b) => RANK[a.confidence] - RANK[b.confidence] || away(a) - away(b))) {
      if (picks.length >= opts.count) break;
      // The hotel and the safe inside it are one stop.
      if (picks.every((p) => KM([p.lng, p.lat], [l.lng, l.lat]) > 0.15)) picks.push(l);
    }
    // Whatever is right where you start comes first, even if a round trip would save a few meters.
    const first = picks.includes(start) && KM(anchor, [start.lng, start.lat]) < 0.3 ? start : null;
    const stops = first ? [first, ...orderStops(picks.filter((l) => l !== first), [first.lng, first.lat])] : orderStops(picks, anchor);
    const names = stops.map((s) => s.name);
    const capped = opts.wanted && opts.wanted > opts.count && pool.length > opts.count;
    return {
      act: { type: "hunt", ids: stops.map((s) => s.id) },
      remember: { list: stops.map((s) => s.id), listPos: -1, pinId: null, item: null },
      reply: {
        text: `Your hunt${opts.label ? ` ${opts.label}` : ""}, ${plural(stops.length, "stop")}:\n${names.map((n, i) => `${i + 1}. ${n}`).join("\n")}${capped ? `\nThat's the most a free hunt holds. Crew Pass hunts go up to 20 stops.` : ""}`,
        speak: `I've lined up ${plural(stops.length, "stop")}${opts.label ? ` ${opts.label}` : ""}. First up, ${names[0]}. Say next when you're ready to move on.`,
        chips: ["Next one", "Surprise me", "My progress"],
      },
    };
  }

  // ---------- Answering a specific question from one pin ----------

  /** The sentence of a guide that best answers a loose question ("what time does the ghost show up?"). */
  function sentenceFor(l: MapLocation, t: string): string | null {
    const words = contentWords(t).filter((w) => !contentWords(l.name).includes(w));
    const wants = /\b(when|what time|chapter)\b/.test(t)
      ? /\b(\d{1,2}(:\d\d)? ?(am|pm|a\.m|p\.m)|night|midnight|sunset|dark|dawn|morning|evening|chapter \d|after|hour)/i
      : /\b(how (much|many|long)|cost|price|worth|number)\b/.test(t)
        ? /[$£€]?\d/
        : null;
    if (!words.length && !wants) return null;
    const sentences = [l.summary, ...l.details, ...(l.steps ?? []), ...(l.requirements ?? []), ...(l.rewards ?? [])]
      .flatMap((x) => x.split(/(?<=[.!?])\s+/))
      .filter((x) => x.length > 12);
    let top: { s: string; score: number } | null = null;
    for (const s of sentences) {
      const have = new Set(contentWords(s));
      let score = words.filter((w) => have.has(w)).length / Math.max(1, words.length);
      if (wants) score = wants.test(s) ? score + 0.8 : score * 0.4;
      if (!top || score > top.score) top = { s, score };
    }
    return top && top.score >= (wants ? 0.8 : 0.6) ? dot(top.s) : null;
  }

  // ---------- The real places behind the game's ----------

  /** The real place a sentence names, by its real name or the game's. The longest name wins. */
  function realIn(t: string, names: (p: RealPlace) => string[]): RealPlace | null {
    let best: { p: RealPlace; n: number } | null = null;
    for (const p of real) {
      for (const name of names(p)) {
        const n = normalize(name).replace(/^the /, "");
        if (n.length > 3 && n.length > (best?.n ?? 0) && new RegExp(`\\b${n}\\b`).test(t)) best = { p, n: n.length };
      }
    }
    return best?.p ?? null;
  }
  /** "Little Havana" isn't one of them: that's Little Cuba, with everything in it. */
  const realNames = (p: RealPlace) => [p.real.replace(/ \(.*/, ""), ...(p.says ?? [])].filter((n) => !byPlaceName.has(gameNames(normalize(n)).replace(/^the /, "")));

  const bareName = (name: string) => normalize(name).replace(/^the /, "");
  const inSentence = (name: string) => name.replace(/^The /, "the ");

  /** `asked` is the name the question used: the answer is the other one. */
  function realOne(p: RealPlace, asked: "game" | "real"): Plan {
    const i = real.indexOf(p);
    const more = [real[(i + 1) % real.length], real[(i + 7) % real.length]];
    const name = p.real.replace(/ \(.*/, "");
    // Hamlet is Homestead, not the one building in it that the pin stands on.
    const town = REAL_NAMES.find(([game]) => bareName(game) === bareName(p.inGame))?.[1];
    const there = town ? inSentence(town) : normalize(name).includes(normalize(p.city)) ? name : `${name} in ${p.city}`;
    const lead = asked === "real" ? `In the game, that's ${inSentence(p.inGame)}.` : `In real life, that's ${dot(there)}`;
    return {
      act: { type: "real", id: p.id },
      remember: { pinId: null, item: null },
      reply: {
        text: `${lead}${p.confidence === "confirmed" ? "" : " It's a likely match, not a certain one."} ${p.match}`,
        speak: `${lead} ${p.match.split(/(?<=[.!?])\s+/)[0]}`,
        chips: [...more.map((x) => `What is ${inSentence(x.inGame)} in real life?`), "Show all the real places"],
      },
    };
  }

  /** null when the question turns out not to be about a real place we know, unless it's `sure` to be. */
  function realPlan(t: string, own: string, ctx: GuideContext, sure: boolean): Plan | null {
    if (!real.length) return null;
    const q = t.replace(REAL_Q, " ").replace(MAYBE_REAL_Q, " ").replace(/\s+/g, " ").trim();
    const byGame = realIn(q, (p) => [p.inGame]);
    if (byGame) return realOne(byGame, "game");
    const byReal = realIn(own, realNames);
    if (byReal) return realOne(byReal, "real");

    // "Which real places are in the Keys?", "which hotels are real?"
    const kind = q.match(/\b(hotel|museum|bridge|park|mall|bar|motel|lighthouse)s\b/)?.[1];
    if (kind || /\b(places|locations|spots|buildings|all|list|every)\b/.test(own)) {
      const part = [...new Set(real.map((p) => p.area))].sort((a, b) => b.length - a.length).find((a) => new RegExp(`\\b${bareName(a)}\\b`).test(own));
      const pool = real.filter((p) => (!part || p.area === part) && (!kind || new RegExp(`\\b${kind}\\b`).test(normalize(`${p.inGame} ${p.real}`))));
      if (pool.length && (kind || part)) {
        return {
          act: { type: "real", id: null },
          reply: {
            text: `${plural(pool.length, `real ${kind ?? "place"}`)}${part ? ` in ${inSentence(part)}` : ""}: ${pool.map((p) => `${p.real.replace(/ \(.*/, "")} (${p.inGame})`).join(", ")}.`,
            speak: `I know ${plural(pool.length, `real ${kind ?? "place"}`)}${part ? ` in ${inSentence(part)}` : ""}. Start with ${pool[0].real.replace(/ \(.*/, "")}, which is ${inSentence(pool[0].inGame)} in the game.`,
            chips: pool.slice(0, 3).map((p) => `What is ${inSentence(p.inGame)} in real life?`),
          },
        };
      }
    }

    const area = REAL_NAMES.map(([game, name]) => ({ game, name, n: bareName(game) }))
      .filter((x) => new RegExp(`\\b${x.n}\\b`).test(q))
      .sort((a, b) => b.n.length - a.n.length)[0];
    const words = contentWords(
      (area ? q.replace(new RegExp(`\\b${area.n}\\b`), " ") : q).replace(/\b(called|exist|place|location|spot|version|show|see|all|map|visit|game|gta|gta6|city|state|town|real|which|there|any|list|every|everything|is|are|does|do|on|look|like|go)s?\b/g, " "),
    );
    const loose = words.length ? realIndex.search(words.join(" "), { limit: 1, minCoverage: 0.75 })[0] : undefined;
    if (loose && loose.nameCoverage > 0) return realOne(loose.ref, "game");
    if (area) {
      const r = regions.find((x) => bareName(x.name) === area.n);
      const p = places.find((x) => x.type !== "region" && bareName(x.name) === area.n);
      const are = /^The .+s$/.test(area.game) ? "are" : "is";
      return {
        act: p ? { type: "gameplace", id: p.id } : r ? { type: "region", id: r.id } : { type: "none" },
        remember: { pinId: null, item: null, regionId: r?.id ?? p?.region ?? null },
        reply: {
          text: area.name.startsWith("Nowhere") ? `${area.game} has no real twin. Florida has no mountains.` : `In real life, ${inSentence(area.game)} ${are} ${dot(inSentence(area.name))}`,
          chips: ["Show all the real places", "What's nearby?"],
        },
      };
    }
    const shop = talk()?.real(q, ctx);
    if (shop) return shop;
    // "What is this in real life?", about whatever is open.
    const pin = ctx.pinId ? byId.get(ctx.pinId) : undefined;
    if (pin && !words.length && /\b(this|it|that|here)\b/.test(t)) {
      const twin = realIn(normalize(pin.name), (p) => [p.inGame]) ?? realIn(normalize(pin.place ?? ""), (p) => [p.inGame]);
      if (twin) return realOne(twin, "game");
      return { act: { type: "none" }, reply: { text: `Nobody has matched ${shortName(pin.name)} to a real place yet, as far as I know.`, chips: ["Show all the real places", "What's nearby?"] } };
    }
    if (!sure) return null;
    if (words.length) {
      return { act: { type: "none" }, reply: { text: `I don't have a real place for “${words.join(" ")}” yet. I've matched ${real.length} others.`, chips: ["Show all the real places", "What is Vice City in real life?"] } };
    }
    return {
      act: { type: "real", id: null },
      reply: {
        text: `I've matched ${real.length} real places in Florida to the game. They're on the map now, each marked with a camera. Ask me what any place is in real life.`,
        chips: ["What is the Rusty Anchor in real life?", "What is Ambrosia in real life?", "What is the Y Hotel in real life?"],
      },
    };
  }

  // ---------- The main entry point ----------

  const START_CHIPS = ["What's new today?", "Show me all the safe codes", "Surprise me", "What should I do next?"];

  const greet = (): Plan => ({
    act: { type: "none" },
    reply: {
      text: `Hey, I'm ${data.name}. Ask me where something is, how to get it, or what's new, and I'll move the map for you.`,
      chips: START_CHIPS,
    },
  });

  /** "How many counties are there?", "which cities are in the game?" */
  function areasPlan(t: string): Plan | null {
    const kind = t.match(
      /^(?:how many|what|which|list(?: all)?(?: the)?|name(?: all)?(?: the)?) (counties|cities|towns|towns and cities|cities and towns|regions|areas|lakes|rivers|islands|neighbou?rhoods|streets|roads)(?: are there| are| does it have| can i visit| have names?)?(?: (?:in|on) (?:the )?(?:game|gta6|leonida|state|map))?$/,
    )?.[1];
    if (!kind) return null;
    if (kind === "streets" || kind === "roads") {
      const n = data.named?.()?.streets.length;
      return n ? { act: { type: "link", href: STREETS_PAGE, label: "All the street names" }, reply: { text: `${n} on this map have a name. Ask for one and I'll show you where it runs.`, chips: ["Show me Shore Drive", "Surprise me"] } } : null;
    }
    const area = kind === "regions" || kind === "areas";
    const type = kind === "counties" ? "county" : kind.startsWith("neighb") ? "neighborhood" : /^(lake|river|island)s$/.test(kind) ? kind.slice(0, -1) : null;
    const names = area ? regions.map((r) => r.name) : places.filter((p) => (type ? p.type === type : p.type === "city" || p.type === "town")).map((p) => p.name);
    const what = area ? "parts on this map" : type ? (type === "county" ? "counties" : `${type}s`) : "cities and towns";
    // All of them when that's a sentence, else the first few.
    return { act: { type: "none" }, reply: { text: `${names.length} ${what}: ${list(names, names.length > 14 ? 8 : names.length)}.`, chips: names.slice(0, 3).map((n) => `What's in ${n}?`) } };
  }

  /** Questions about this site: what it costs, where your ticks are kept, how fresh it is. */
  function sitePlan(t: string, ctx: GuideContext): Plan | null {
    const say = (text: string, chips = START_CHIPS): Plan => ({ act: { type: "none" }, reply: { text, chips } });
    // "Is it free?" is about the find when one's open.
    const open = !!(ctx.pinId || ctx.namedI != null || ctx.placeOpen || ctx.trip);
    const SITE = "(?:(?:the |this |your )?(?:map|site|website|app|guide)|sol|you|everything(?: here| on here)?|(?:all|all of) (?:this|it))";
    if (
      new RegExp(`^(?:is|are) ${SITE}(?: really| all| completely| totally| actually)? free\\b|^do i (?:have|need) to pay for ${SITE}$`).test(t) ||
      (!open && /^(?:is|are) (?:it|this|that)(?: really| all| completely| totally| actually)? free(?: to use)?$|^do i (?:have|need) to pay(?: for (?:it|this|anything))?$/.test(t))
    ) {
      return say("Yes, everything on the map is free, and so is asking me. You don't need an account.");
    }
    if (/\b(need|have|require|requires|make|create|without) (?:to )?(?:make |create |have )?(?:an? )?(account|log ?in|sign ?up|registration)$|^do i (?:have|need) to (?:sign ?(?:up|in)|log ?in|register)\b/.test(t)) {
      return say("No account needed. Your ticks are kept in this browser.");
    }
    if (/^(?:is there|do you have|have you got|can i (?:get|download|install)|where is) (?:an? |the |this |your )?(?:mobile |phone |iphone |android |ios )?app(?: for (?:this|it|ios|android|iphone|my phone|the map))?$/.test(t)) {
      return say("There's no app to install. The map runs right here in your browser, on a phone too.");
    }
    if (/^how (?:many|much) (?:places|pins|locations|finds|spots|things|stuff|secrets)(?: (?:is|are))?(?: there)? (?:on|in) (?:this|the|your|sols?) (?:map|site|website|guide)$|^how (?:many|much) (?:places|pins|locations|finds|spots|things) (?:do you (?:have|know)|have you got)\b/.test(t)) {
      const g = data.named?.();
      return say(`${locations.length} finds${g ? `, plus ${g.places.length.toLocaleString("en-US")} shops, bars and buildings and ${g.streets.length} streets by name` : ""}. More come in as they're checked.`, ["Newest secrets", "Show me all the safe codes", "Surprise me"]);
    }
    if (/\b(reset|clear|delete|erase|wipe)\b.*\b(progress|ticks|my finds|found list)\b/.test(t)) {
      return say("Open a find and tap its tick again to take it off. To start from zero, clear this site's data in your browser.", ["My progress", "Surprise me"]);
    }
    if (/\b(progress|ticks|finds)\b.*\b(saved?|kept|stored|lost|sync|transfer|(?:another|other|new) (?:phone|device|computer))\b|\b(save|keep|sync|transfer|move|lose) my (progress|ticks|finds)\b/.test(t)) {
      return say("On this map your ticks save themselves, in this browser and with no account. To carry them to another phone or computer, copy your progress link on the map and open it there.", ["My progress", "Can I replay missions?"]);
    }
    if (/^(?:when|how often)\b.*\b(this|you|it|map|site|website|guide|news)\b.*\b(updated?|refreshed)\b|^(?:are you|is (?:it|this|the (?:map|site|guide|news))) (?:still )?(?:up to date|updated|current)\b/.test(t)) {
      const day = new Date(news.updatedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
      return say(`The news comes in every day, last on ${day}. New finds go on the map as soon as they're checked.`, ["What's new today?", "Newest secrets", "Surprise me"]);
    }
    if (/^(?:does|do|can|will) (?:i use )?(?:this|it|you|sol|the (?:map|site|guide))(?: map| site| guide)? (?:work |run )?(?:offline|without (?:internet|wi ?fi|a connection|data))$/.test(t)) {
      return say("No, the map needs a connection.");
    }
    return null;
  }

  function understand(raw: string, ctx: GuideContext): Plan {
    now = ctx;
    // "Hey Sol, …" (and what speech recognition makes of it).
    let own = plainText(raw).replace(/^(?:(?:hey|hi|hello|ok|okay|yo|alright)\s+)?(?:sol|saul|soul|sole|salt)\b\s*(?=\S|$)/, "").trim();
    own = own.replace(/^(?:um+|uh+|so|well|right|ok|okay|please|and|also)\s+(?=\S)/, "").trim();
    // One word, or its 6 would find "Ambrosia 6".
    own = own.replace(/\b(?:gta|grand theft auto) ?(?:6|vi|six)\b/g, "gta6");
    // `own` keeps the real names people use ("Miami Beach"). Nearly everything here works with the game's.
    const t = gameNames(own);
    if (!t || /^(hi|hey|hello|yo|sup|howdy|hola|good (morning|evening|afternoon))( there)?$/.test(t)) return greet();

    const pin = ctx.pinId ? byId.get(ctx.pinId) : undefined;

    if (/^(stop|shut up|be quiet|quiet|hush|cancel|never ?mind|pause|enough|stop (talking|it))$/.test(t)) {
      return { act: { type: "hush" }, reply: { text: "Okay.", speak: "" } };
    }
    if (ctx.spoilerFor) {
      const held = byId.get(ctx.spoilerFor);
      if (held && /^(yes|yeah|yep|yup|sure|go on|go ahead|do it|please|ok|okay|reveal|tell me|spoil)\b/.test(t)) return pinPlan(held, ctx, "summary", true);
      if (/^(no|nope|nah|dont|no thanks)\b/.test(t)) {
        return { act: { type: "none" }, remember: { spoilerFor: null }, reply: { text: "Your secret's safe with me.", chips: ["Surprise me", "What's nearby?"] } };
      }
    }
    if (ctx.routeTo) {
      const start = t.match(/^(?:start(?:ing)? |i am |we are |go )?(?:from|at|in|near) (.+)$/)?.[1];
      if (start) return { act: { type: "route", from: start, to: ctx.routeTo, mode: "driving" }, reply: { text: "Plotting that route…", speak: "" } };
    }
    if (/^(thanks|thank you|thx|cheers|nice|cool|great|awesome|perfect|sweet|love it|wow|lol)\b/.test(t) && t.split(" ").length <= 4) {
      return {
        act: { type: "none" },
        reply: { text: vary(t, ["Anytime. What else are we hunting?", "Happy to help. Where to next?", "That's what I'm here for."]), chips: ["Next one", "Surprise me", "What's nearby?"] },
      };
    }
    // "Take me home", "where can I sleep?" The full list of beds gives the story away, so this one is Chapter 1's.
    const toBed = /^(?:where|how) (?:can|do|does|should|could|to) (?:(?:i|we|you|they|jason|lucia) )?(?:go to )?sleep(?: (?:in|at|for|until|till|now|tonight|here) ?.*)?$|\bsleep\b.*\b(?:motel|hotel)\b|^(?:where is )?(?:my |our |the )?bed$/.test(t);
    const toHome = /^(?:(?:take|bring|drive|guide|get|route) me |(?:lets )?go |head |show me |where is |how (?:do|can) i (?:get|go) )?(?:back )?(?:to )?(?:my |our )?home$/.test(t);
    const firstHome = byId.get("jasons-house");
    if (firstHome && (toBed || toHome)) {
      const then = "In Chapter 1 that's Jason's house in Key Lento. After that the story moves you on.";
      return {
        act: { type: "pin", id: firstHome.id },
        remember: { pinId: firstHome.id, item: null, spoilerFor: null },
        reply: {
          text: `${toBed ? "At your safehouse. You can wake up in the morning, at noon, in the evening or at midnight." : "Home is wherever your safehouse is."} ${then}`,
          chips: ["Route me there", "Every safehouse in the story", "How do I save?"],
        },
      };
    }
    // ── "How long is the game?", "is it on PC?" ──
    const basic = misses?.answer(t, ctx) ?? basics?.answer(t, ctx) ?? sitePlan(t, ctx) ?? goals?.count(t, ctx) ?? areasPlan(t);
    if (basic) return basic;

    // "How far is it?" about whatever is drawn on the map.
    const aboutTrip = /\bhow (far|long)\b.*\b(it|that|this|there|take|away|hunt|route|trip|drive|walk|way)\b/.test(t) && !/\b(am|have|did) i\b/.test(t);
    if (aboutTrip && contentWords(t).every((w) => /^(far|long|away|hunt|route|trip|drive|way|walk)$/.test(w))) {
      const { trip } = ctx;
      if (trip && "stops" in trip) {
        const text = `Reckon on about 10 minutes a stop, so roughly ${trip.stops >= 9 ? `${Math.round(trip.stops / 3) / 2} hours` : `${trip.stops * 10} minutes`} for all ${trip.stops}.`;
        return { act: { type: "none" }, reply: { text, chips: ["Next one", "My progress"] } };
      }
      if (trip) {
        const text = `${trip.distance}${trip.time ? `, ${trip.time},` : ""} on real Florida roads to ${dot(trip.to)} The game's map is much smaller, so it'll be quicker in there.`;
        return { act: { type: "none" }, reply: { text, chips: ["Clear the route", "What's nearby?"] } };
      }
      const open = openEnd(ctx);
      const text = open ? "Say “route me there” and I'll draw the way." : "Pick a spot first, then ask me to route you there.";
      return { act: { type: "none" }, reply: { text, chips: open ? ["Route me there", "What's nearby?"] : ["Surprise me", "What's nearby?"] } };
    }
    const asWord = oneWord(t);
    const trip = tripIn(asWord.t, !!ctx.trip && "to" in ctx.trip);
    const there = trip && tripPlan({ ...trip, to: trip.to && asWord.back(trip.to), from: trip.from && asWord.back(trip.from) }, ctx);
    if (there) return there;
    if (/^(help|help me)$|what (can|do) you do|what can i (ask|say)|how (do|does) (this|you|the map) work|who are you|what are you/.test(t)) {
      return {
        act: { type: "none" },
        reply: {
          text:
            "I run the map. Try:\n• “Where's the Marbelle Hotel?”\n• “What's the code for the bowling alley safe?”\n• “Easter eggs in Vice City”\n• “Plan me a hunt, I've got 30 minutes”\n• “I found it”, and I'll tick it off",
          speak: "I run the map. Ask me where something is, what a safe code is, or say plan me a hunt. When you find something, tell me, and I'll tick it off.",
          chips: START_CHIPS,
        },
      };
    }
    if (/\b(crew pass|premium|subscri\w*|membership|ad free|remove ads|support (you|the site|this site))\b/.test(t)) {
      return {
        act: { type: "link", href: "/crew-pass", label: "See Crew Pass" },
        reply: { text: "Everything on the map is free. Crew Pass is for people who want to back the site and get the extras. The details are on the Crew Pass page.", chips: ["Surprise me"] },
      };
    }
    if (/\b(official (map|site)|made by rockstar|who (made|makes|built|created|runs|owns) (this|you|the (map|site|website|guide))|(is|are) (this|you) (official|rockstar)|accurate|is this the real map)\b/.test(t)) {
      return {
        act: { type: "none" },
        reply: {
          text: "I'm an unofficial fan guide. The map underneath is real Florida standing in for Leonida, so a pin marks the matching neighbourhood, not an exact in-game coordinate. The directions in each guide are the in-game ones.",
          chips: START_CHIPS,
        },
      };
    }

    if (!pin && /^(are|r) you (100 percent |really |absolutely |totally )?(sure|certain|right)\b|^how do you know\b|\bwhere (do|did) you get (this|that|your|all)\b/.test(t)) {
      return {
        act: { type: "none" },
        reply: {
          text: "I only say what's in the site's own guides, and each of those lists who published it. Every pin is marked confirmed, reported or theory, so you can see how sure we are.",
          chips: ["Newest secrets", "Surprise me"],
        },
      };
    }

    // ── "What do I need for 100%?", "how do I get the Ten Pin trophy?" ──
    const goalPlan = goals?.answer(t, ctx);
    if (goalPlan) return goalPlan;

    // ── "What's the Rusty Anchor in real life?", "is the Ocean View Hotel real?" ──
    const asksReal = t.search(REAL_Q) >= 0;
    if (asksReal || t.search(MAYBE_REAL_Q) >= 0 || /^(is|are|was|which|what) .+ real( (hotel|bar|town|city|beach|bridge|building|street|road|park|island))?$|^(what|which|where) (is|s) the real /.test(t)) {
      const plan = realPlan(asksReal ? t : t.replace(/\breal\b/, " "), own, ctx, asksReal);
      if (plan) return plan;
    }

    // ── Map controls ──
    if (/^(zoom|move|get|go) ?(in|closer)\b|^closer$/.test(t) && !/\b(on|to|into)\b/.test(t)) return { act: { type: "map", cmd: "in" }, reply: { text: "Closer.", speak: "" } };
    if (/^(zoom|pull|back|move) ?(out|back|away)\b|^(further|farther) (out|away)$/.test(t)) return { act: { type: "map", cmd: "out" }, reply: { text: "Pulling back.", speak: "" } };
    if (/\b(3d|three d|tilt)\b/.test(t) && t.split(" ").length <= 6) return { act: { type: "map", cmd: "tilt" }, reply: { text: "Tilting the view.", speak: "" } };
    if (/\b(clear|remove|cancel|hide|delete) (the |my )?(route|directions|line|path)\b/.test(t)) return { act: { type: "map", cmd: "clear-route" }, reply: { text: "Route cleared." } };
    if (/\b(reset|start over|whole map|full map|clear (the )?(map|filters?|search|everything)|show (me )?(everything|the whole (map|state))|zoom all the way out)\b/.test(t)) {
      return { act: { type: "map", cmd: "reset" }, remember: { pinId: null, regionId: null, list: undefined }, reply: { text: "Back to the whole state.", chips: START_CHIPS } };
    }

    // ── Found it ──
    const asking = /^(where|how|what|which|when|can|could|is|are|did|do)\b|\b(any|anything|anyone|anybody)\b/.test(t);
    const unfind = /\b(un ?mark|un ?tick|un ?check|havent found|did ?nt find|not found)\b/.test(t);
    const markIt =
      /\b(mark|tick|check|cross)\b.*\b(found|done|off|complete|completed)\b|^(i |we )?(have |just |already |finally )*(found|got|did|done|finished|completed|collected|beat|opened|cracked)\b/.test(t);
    if ((unfind || markIt) && !asking) {
      const rest = t.replace(/\b(un ?mark|un ?tick|un ?check|havent|did ?nt|not|mark|tick|check|cross|off|as|found|find|got|did|done|finished|completed?|collected|beat|opened|cracked|just|already|finally|it|this|that|one|i|we|have|the)\b/g, " ");
      // "The whole set" means every item. "Orca: A Whole Different Animal" is one of them.
      const everyItem = /\b(all|every|everything|both|whole (set|lot|thing|list|bunch|collection|series))\b/.test(t);
      const what = rest.replace(/\b(all|every|everything|whole|set|both|item|spot|of|them|those|these)\b/g, " ").replace(everyItem ? /\b\d+\b/g : /$^/, " ");
      const plan = foundPlan(what, ctx, { value: !unfind, whole: everyItem });
      // "Got a minute" and "finished the story" aren't about a pin; "I found the …" and "mark …" are.
      const explicit = unfind || !contentWords(what).length || /\b(found|mark|tick|check|cross)\b/.test(t);
      if (explicit || plan.act.type === "found" || (plan.act.type === "pin" && /\b(got|collected|opened|cracked)\b/.test(t))) return plan;
    }

    // ── Progress ──
    if (
      !/\b(sure|certain)\b/.test(t) &&
      /\b(my progress|progress|how many (have i|did i|i have|do i have)|(what|which ones?) (have|did) i (found|find|miss)|how (far(?! (away )?(is|are|from|to|do|does|can|would|will|should|between)\b(?!.* (end|finish|100|platinum)\b))|am i doing|much have i)|what (is|am i) (left|missing|remaining)|whats left|percent(age)?|completion)\b/.test(t)
    ) {
      return progressPlan(ctx);
    }

    // ── "Next", "the second one" ──
    const ord = t.match(/^(?:show (?:me )?|open |go to |take me to |play )?(?:the |number )*(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|one|two|three|four|five|[1-5]|last)(?: one| stop| option)?$/);
    if (ord && ctx.list?.length) {
      const i = ord[1] === "last" ? ctx.list.length - 1 : ORDINALS[ord[1]];
      const p = entryPlan(ctx.list[i], ctx);
      if (p) return withPos(p, i);
    }
    if (/^(next|next (one|stop|secret|pin)|another( one)?|one more|keep going|continue|move on|and( then| next)?|skip( it| this)?|what else)( please)?$/.test(t)) {
      // An item opened by hand on the map: walk its set from there.
      const open = pin && ctx.item != null ? items.byKey(`${pin.id}/${ctx.item}`) : null;
      if (open && !ctx.list?.includes(itemKey(open))) {
        const walk = walkFrom(open).map(itemKey);
        const i = walk.findIndex((k, n) => n > 0 && !ctx.found.has(k));
        const p = i > 0 ? entryPlan(walk[i], { ...ctx, list: walk }) : null;
        if (p) return withPos(p, i);
      }
      // A set just opened: "next" starts on its spots.
      if (pin && ctx.item == null && !pin.spoiler && !ctx.list?.includes(pin.id)) {
        const spots = itemsOf(pin);
        const first = spots.length > 1 ? spots.find((x) => !ctx.found.has(itemKey(x))) : undefined;
        const walk = first ? walkFrom(first).map(itemKey) : [];
        const p = first ? entryPlan(walk[0], { ...ctx, list: walk }) : null;
        if (p) return withPos(p, 0);
      }
      if (ctx.list?.length) {
        let i = (ctx.listPos ?? -1) + 1;
        while (i < ctx.list.length && ctx.found.has(ctx.list[i])) i++;
        const p = entryPlan(ctx.list[i], ctx);
        if (p) return withPos(p, i);
        return {
          act: { type: "none" },
          remember: { list: undefined, listPos: undefined },
          reply: { text: "That's the end of that list.", chips: ["Surprise me", "What should I do next?", "My progress"] },
        };
      }
      const from = pin && isPlaced(pin) ? ([pin.lng, pin.lat] as [number, number]) : ctx.center;
      const l = from ? near(from, 1, new Set([...ctx.found, ...(pin ? [pin.id] : [])]))[0] : undefined;
      if (l) return pinPlan(l, ctx);
    }

    if (pin?.points && /^(show |open |see |back to )?(me )?(the |all (of )?)?(whole|full|entire|rest of the|rest of) ?(set|list|thing|collection)$|^(show )?(me )?all of (them|it)$/.test(t)) {
      return { ...pinPlan(pin, ctx), act: { type: "pin", id: pin.id, item: null } };
    }

    // "What's The Vault?" is the club, not the list of safes and vaults.
    const asked = t.replace(/^(?:(?:where|what|who) (?:is|are|was)|(?:tell me|what) about|show(?: me)?|find(?: me)?|open|take me to|go to|fly to|zoom (?:in )?(?:on |to |into ))\s+/, "");
    const named = (n: string) => byName.get(n) ?? byName.get(`the ${n}`) ?? byName.get(n.replace(/^the /, ""));
    const called = named(asked);
    if (called) return pinPlan(called, ctx);
    // "How do I get into the Kingpin Bowling safe?": nothing but its name, so it's about that one.
    const how = t.match(/^how (?:do|can|would|did) (?:i|you|we) (find|get|do|open|start|unlock|beat|reach|finish|complete|win|crack|play|solve)(?: to| in| into| inside)? (.+)$/);
    const wanted = how && named(how[2]);
    if (wanted) return pinPlan(wanted, ctx, how[1] !== "find" && wanted.steps?.length && !wanted.spoiler ? "steps" : "summary");
    const cup = goals?.guess(asked);
    if (cup?.named) return cup.plan(ctx);

    // "The nearest gun store to Ocean Drive", "secrets near the Clevelander"
    const beside = ROUTE_Q.test(bareTrip(t)) || items.exactly(asked) ? null : besidePlan(own, ctx);
    if (beside) return beside;

    // "Hotels on Ocean Drive": those are on Shore Drive here.
    const road = own.match(/^(.*)\bon (?:the )?(.+)$/);
    if (road && data.named?.()?.streetLike(road[2])) {
      const on = scope(road[1]);
      const at = on.category || on.anySecret ? besideOf(road[2], ctx) : null;
      const xs = talk()?.kind(own, ctx, { here: hereOf(ctx) }) ?? (at ? closeTo({ what: road[1], near: road[2], nearest: false, sure: true }, at, ctx) : /^(what|which|is|are|any|show|list)\b/.test(own) ? talk()?.street(road[2]) : null);
      if (xs) return xs;
    }

    // "Is the Clevelander in the game?" A real place by its real name, and nothing else in the sentence.
    const known = realIn(own, realNames);
    if (known) {
      const rest = realNames(known).reduce((s, n) => s.replace(normalize(n), " "), own);
      if (!contentWords(rest).filter((w) => !/^(game|gta|gta6|map|call|name|place|see|visit|look|like|hotel|bar|real)$/.test(w)).length) return realOne(known, "real");
    }

    const twin = /\b(in|into) (the )?(game|gta|leonida)\b|\bcalled\b/.test(own) ? talk()?.twin(own, true) : null;
    if (twin) return twin;

    const said = scope(t);
    const inScope = { area: said.place, cut: said.place ? said.cut : [], here: hereOf(ctx), mine: goesBy(stripAspect(asked)) };

    // ── Surprise me ──
    if (/\b(surprise me|random|feeling lucky|pick (one|something|a)|something (cool|fun|new|good|weird|creepy|scary|spooky)|dealers? choice|bored|coolest|craziest|favou?rite|best (secret|easter egg|one|thing)s?)\b/.test(t)) {
      let pool = locations.filter((l) => !ctx.found.has(l.id) && l.id !== ctx.pinId && l.confidence !== "theory" && isPlaced(l) && !l.spoiler && l.category !== "service");
      if (said.region) pool = pool.filter((l) => l.region === said.region!.id);
      if (said.category) pool = pool.filter((l) => l.category === said.category);
      if (CREEPY.test(t)) {
        const eerie = pool.filter((l) => CREEPY.test(normalize(`${l.summary} ${(l.tags ?? []).join(" ")}`)) || /(ghost|haunt|ritual|demon|hell|serial killer|cult|alien|ufo|skunk ape)/i.test(`${l.name} ${l.summary}`));
        if (eerie.length) pool = eerie;
      }
      const headline = pool.filter((l) => ["secret", "easter-egg", "safe"].includes(l.category));
      if (headline.length > 3) pool = headline;
      if (pool.length) {
        // Rotates with how much you've seen, so asking twice gives two answers.
        const l = pool[(ctx.found.size * 7 + (ctx.pinId ? ctx.pinId.length * 13 : 3) + t.length) % pool.length];
        const p = pinPlan(l, ctx);
        return { ...p, reply: { ...p.reply, text: `Try this. ${p.reply.text}`, speak: `Try this one. ${p.reply.speak ?? p.reply.text}`, chips: ["Another one", ...(p.reply.chips ?? [])].slice(0, 4) } };
      }
    }

    // ── Plan a hunt ──
    const minutes = t.match(/\b(\d{1,3}|an?|one|two|half an) ?(minutes?|mins?|hours?|hrs?)\b/);
    if (
      (!GAME_HUNT.test(t) &&
        /\b(what should i do|what do i do (next|now)|what (is |to do )?next|where (should|do) i (go|start|begin)(?=$| (first|next|now|from|in|at|near|around|on|today|tonight|here|exploring|playing|looking|if|when|with)\b)|where to (go|start)( next)?|plan|hunt list|hunt|to ?do list|tonight|session)\b/.test(t)) ||
      (minutes && /\b(have|got|with|only|for)\b/.test(t))
    ) {
      let mins = 0;
      if (minutes) {
        const n = /^\d+$/.test(minutes[1]) ? Number(minutes[1]) : minutes[1] === "two" ? 2 : minutes[1] === "half an" ? 0.5 : 1;
        mins = /^h/.test(minutes[2]) ? n * 60 : n;
      }
      const wanted = mins ? Math.max(2, Math.round(mins / 10)) : 5;
      const count = Math.min(wanted, ctx.maxStops ?? 20);
      const time = mins ? `for about ${mins % 60 ? plural(mins, "minute") : plural(mins / 60, "hour")}` : "";
      const label = [time, said.place ? `in ${said.place.name}` : said.region ? `in ${said.region.name}` : ""].filter(Boolean).join(" ");
      // "Near the Marbelle Hotel" starts there. A place nobody knows gets said, not silently dropped.
      const spot = said.region || said.place ? "" : (said.rest(t).match(/\b(?:in|at|around|near|by|close to)\s+(.+)$/)?.[1] ?? "").replace(/\b(here|there|me|my (area|location)|this (area|part|place)|(the )?(map|game|city|town|area|state|leonida|gta( ?6| ?vi)?)|tonight|today|now|please|minutes?|mins?|hours?|hrs?|an|half|one|two|\d+|with|for|got|have|ive|i|only|and)\b/g, " ").replace(/\s+/g, " ").trim();
      const hit = contentWords(spot).length ? pins.search(spot, { limit: 1, minCoverage: 0.7 })[0] : undefined;
      const start = hit && hit.nameCoverage >= 0.5 && isPlaced(hit.ref) ? hit.ref : undefined;
      const beside = said.place && (/\b(near|around|close to|by)\b/.test(t) || pinsAt(said.place).length < 3) ? said.place : undefined;
      const from = start ? { lng: start.lng, lat: start.lat, name: shortName(start.name) } : beside;
      const plan = huntPlan(ctx, {
        region: beside ? undefined : said.region,
        category: said.category,
        place: beside ? undefined : said.place,
        near: from && [from.lng, from.lat],
        count,
        wanted,
        label: from ? `${time} near ${from.name}`.trim() : label,
      });
      if (contentWords(spot).length && !start && plan.act.type === "hunt") {
        const note = `I don't know ${titled(spot)} in the game, so this one starts where your map is.`;
        plan.reply = { ...plan.reply, text: `${note}\n${plan.reply.text}`, speak: `${note} ${plan.reply.speak ?? ""}`.trim() };
      }
      return plan;
    }

    // ── Routes ──
    const mode = modeOf(t);
    const bare = bareTrip(asWord.t);
    const TO_FROM = /\b(?:route|directions?|navigate|navigation|drive|walk|bike|cycle|plot|path|the way)\b(?: a course| a route)?(?: me)?(?: (?:to|for|there))?\b(.*?)(?: from (.+))?$/;
    const toFrom = bare.match(TO_FROM);
    if (toFrom && ROUTE_Q.test(bare)) {
      const to = asWord.back(toFrom[1].trim().replace(/^(to|there|me|here)\b/, "").trim());
      const from = toFrom[2] && asWord.back(toFrom[2]);
      if (!contentWords(to).length) return tripPlan({ to: null, from, mode, maybe: false, how: false }, ctx)!;
      // Nearest to where they start, when they said where. Else to what's on screen.
      const at = hereOf(ctx) ?? ctx.center;
      if (!from && /\b(nearest|closest)\b/.test(to)) {
        // "The nearest gun store to Ocean Drive". The route planner looks up a street that isn't on file.
        const goal = bareTrip(own).match(TO_FROM)?.[1].trim().replace(/^to\b/, "").trim() ?? to;
        const side = nearIn(goal).find((x) => x.nearest && x.sure && !isArea(x.near) && closeTo(x, NOT_YET, ctx));
        const spot = side && besideOf(side.near, ctx);
        const door = spot && talk()?.nearest(/\b(nearest|closest)\b/.test(side.what) ? side.what : `nearest ${side.what}`, undefined, { beside: spot }, ctx.found);
        if (door || spot || (side && looksReal(side.near, true))) return routeTo(door || goal, undefined, mode);
        const shop = talk()?.nearest(to, at, inScope, ctx.found);
        const closest = !shop && at ? items.nearest(nearestWhat(to, []), at, ctx.found) : null;
        if (shop || closest) return routeTo(shop ?? itemKey(closest!), undefined, mode);
      }
      return routeTo(orClosest(to), from && orClosest(from), mode);
    }

    // ── Codes ──
    if (CODE_Q.test(t) && !/\b(cheat|promo|discount|redeem|qr)\b/.test(t)) {
      const rest = t.replace(/\b(codes?|combos?|combinations?|passcodes?|passwords?|pin number|key ?codes?|safes?|open|unlock|crack|vault|keypad|number)\b/g, " ");
      const words = contentWords(said.rest(rest));
      const withCodes = locations.filter((l) => l.codes?.length);
      // "The code for the Little Cuba safe": just a place, so every code there, not whichever pin fits best.
      if (said.place && !words.length) {
        const names = new Set([said.place, ...places.filter((x) => x.parent === said.place!.name)].map((x) => normalize(x.name)));
        const rows = codesIn((at) => names.has(normalize(at.place ?? "")) || names.has(normalize(at.name)));
        if (rows.length) return codesPlan(rows, `codes in ${said.place.name}`, ctx);
        if (!pinsAt(said.place).some((l) => l.codes?.length)) {
          return {
            act: { type: "gameplace", id: said.place.id },
            reply: { text: `I don't have a code for anything in ${said.place.name}. If a safe there has one, no guide we trust has published it yet.`, chips: ["What's nearby?", "List the safe codes"] },
          };
        }
      }
      if (contentWords(rest).length) {
        const hit = pins.search(rest, { limit: 1, minCoverage: 0.45, filter: (l) => !!l.codes?.length })[0];
        const any = pins.search(rest, { limit: 1, minCoverage: 0.6 })[0];
        if (hit && (!any || hit.ref.id === any.ref.id || hit.score >= any.score * 0.6) && (words.length || hit.coverage > 0.8)) {
          const one = hit.ref.spoiler ? undefined : items.within(hit.ref.id, rest, 1)[0];
          // An item that only matched by its place or description isn't the set's code: say there's none for it.
          if (one && (codesOf(one).length || hit.nameCoverage < 0.5)) return itemPlan(one, ctx, "codes");
          return pinPlan(hit.ref, ctx, "codes", !hit.ref.spoiler, rest);
        }
        if (any && words.length) return pinPlan(any.ref, ctx, "codes", false, rest);
      } else if (pin && (pin.codes?.length || !/\b(all|every|list|codes)\b/.test(t))) {
        const open = ctx.item != null ? items.byKey(`${pin.id}/${ctx.item}`) : null;
        return open ? itemPlan(open, ctx, "codes") : pinPlan(pin, ctx, "codes");
      }
      const rows = codesIn((at) => !said.region || at.region === said.region.id);
      if (rows.length) return codesPlan(rows, said.region ? `codes in ${said.region.name}` : "codes for safes and doors", ctx, { category: "safe", region: said.region?.id });
      return listPlan(withCodes, ctx, "safes and doors with codes", { category: "safe" });
    }

    // ── New finds and news ──
    if (/\bnew(est)? (secrets?|pins?|finds?|easter eggs?|codes?|discover(y|ies))\b|\brecent(ly)? (added|found|finds?|secrets?)\b|\blatest (secrets?|finds?|pins?|discover(y|ies))\b/.test(t)) {
      const latest = [...locations].sort((a, b) => (b.updatedAt ?? b.addedAt).localeCompare(a.updatedAt ?? a.addedAt) || RANK[a.confidence] - RANK[b.confidence]).slice(0, 12);
      return listPlan(latest, ctx, "newest pins");
    }
    if (/\b(news|headlines?|daily brief|the brief|patch(es)?|patch notes|announce\w*)\b|\bwhat (is|are|was)? ?(new|happening|going on)\b|\b(anything|whats) new\b|\blatest\b|\btoday\b/.test(t)) {
      const topic = contentWords(t.replace(/\b(news|headlines?|daily|brief|latest|today|todays|new|happening|going|update[sd]?|announce\w*|patch(es)?|notes)\b/g, " "));
      return newsPlan(topic);
    }

    // ── Questions about the pin on screen, or a named one ──
    const aspect: Aspect | null = REWARD_Q.test(t) ? "rewards" : PROOF_Q.test(t) ? "proof" : STEPS_Q.test(t) ? "steps" : NEEDS_Q.test(t) ? "needs" : MORE_Q.test(t) ? "more" : null;
    if (aspect && pin) {
      const leftover = contentWords(stripAspect(t));
      if (!leftover.length) {
        if (aspect === "needs") {
          const s = sentenceFor(pin, t);
          if (s && !pin.requirements?.length && !pin.chapter) return { act: { type: "none" }, reply: { text: s, chips: chipsFor(pin, ctx) } };
        }
        return pinPlan(pin, ctx, aspect === "steps" && !pin.steps?.length ? "more" : aspect);
      }
    }

    // ── "The nearest gas station", "bars in Crosstown", "what's on Huevo Street?" ──
    const shops = (!pin && talk()?.open(t, ctx)) || talk()?.kind(t, ctx, inScope);
    if (shops) return shops;
    // "Where can I find a body shop?" Nothing in the list of mod shops says "body", but that's what they are.
    const covering = talk()?.covered(t, inScope) ?? [];
    if (covering.length) return covering.length > 1 && !aspect ? eitherPlan(covering, ctx, /^how many\b/.test(t)) : pinPlan(covering[0], ctx, aspect ?? "summary");
    const street = talk()?.street(asked, said.place);
    // Thompson Avenue is a place of its own on the map: that says more, unless they ask what's on it.
    if (street && !(said.place && bareName(asked) === bareName(said.place.name))) return street;

    // ── "The nearest Pay 'n' Spray" ──
    if (/\b(nearest|closest)\b/.test(t) && (!said.category || ["service", "money", "vehicle", "collectible", "activity"].includes(said.category))) {
      const from = said.place ? ([said.place.lng, said.place.lat] as [number, number]) : said.region ? middleOf(said.region) : hereOf(ctx);
      const what = nearestWhat(t, said.cut);
      // "The nearest power station": there's one, and it has a name.
      if (said.place && !contentWords(what).length) return placePlan(said.place, ctx);
      if (contentWords(what).length) {
        const one = closestCalled(what, from, ctx);
        if (one) return one;
        // Zoomed right out, "nearest" has nothing to measure from: show them all.
        const all = from ? undefined : pins.search(what, { limit: 1, minCoverage: 0.75, filter: (l) => itemsOf(l).length > 1 })[0];
        if (all) return zoomIn(all.ref, what, ctx);
      }
    }

    // ── "What's around here?" ──
    // "The nearest Burger Shot" isn't that. It's a name, or something nobody has charted.
    const somewhere = !/\b(closest|nearest)\b/.test(t) || !!said.category || contentWords(nearestWhat(t, said.cut)).every((w) => /^(pin|find|thing|secret|stuff|marker)$/.test(w));
    if (somewhere && /\b(near ?by|around here|near (here|me|this|there|it)|close by|closest|nearest|what (is|else is) (here|around)|in this area)\b/.test(t) && !said.region && !said.place) {
      const at = hereOf(ctx) ?? ctx.center;
      const xs = at ? near(at, 6, new Set(pin ? [pin.id] : []), said.category) : [];
      if (xs.length && at) {
        const p = listPlan(xs, ctx, `closest ${said.category ? kindName(said.category, 2) : "spots"}`, { inOrder: true });
        const close = said.category ? "" : fromSets(items.around(at, 2.5), new Set(xs.map((l) => l.id)), "Also close by");
        return { ...p, reply: { ...p.reply, text: `${p.reply.text}${close}` } };
      }
    }

    // ── Lists: "Easter eggs in Vice City", "all the safes", "what's in Crosstown" ──
    const leftover = contentWords(said.rest(t).replace(/\b(list|map|location|spot|place|area|region|city|town|total|count|filter|only|located|unfound|left)s?\b/g, " "));
    if ((said.category || said.anySecret) && !leftover.length) {
      let xs = said.category ? locations.filter((l) => l.category === said.category) : locations.filter((l) => l.category !== "service");
      if (CREEPY.test(t)) xs = xs.filter((l) => /(ghost|haunt|creep|eerie|ritual|demon|hell|killer|cult|alien|ufo|skunk ape|paranormal|spook)/i.test(`${l.name} ${l.summary} ${(l.tags ?? []).join(" ")}`));
      const all = xs;
      if (said.place) {
        const ids = new Set(pinsAt(said.place).map((l) => l.id));
        xs = xs.filter((l) => ids.has(l.id));
      } else if (said.region) xs = xs.filter((l) => l.region === said.region!.id);
      if (/\b(unfound|left|missing|havent found|remaining)\b/.test(t)) xs = xs.filter((l) => !ctx.found.has(l.id));
      const spot = said.place?.name ?? said.region?.name;
      // "What's the fastest car?", when there's one that calls itself that.
      const most = t.match(/\b(fastest|slowest|rarest|biggest|strongest|cheapest)\b/)?.[1];
      const holder = most && !spot ? xs.find((l) => normalize(l.name).split(" ").includes(most)) : undefined;
      if (holder) return pinPlan(holder, ctx);
      // Cinemas, golf courses and the like are sets with a branch in most towns: they count wherever they have one.
      if (said.category === "activity" && spot) {
        const c: [number, number] = said.place ? [said.place.lng, said.place.lat] : middleOf(said.region!);
        const within = said.place ? Math.max(3, said.place.radiusKm * 1.5) : 0;
        const ranked = byNearestSpot(c, all);
        const here = said.place
          ? ranked.filter((x) => x.d <= within)
          : ranked.filter(({ l }) => l.region === said.region!.id || itemsOf(l).some((x) => regionOfPlace.get(normalize(x.point.place ?? l.place ?? "")) === said.region!.id));
        if (here.length) return listPlan(here.map((x) => x.l), ctx, `${kindName("activity", here.length)} in ${spot}`, { inOrder: true });
        const p = listPlan(ranked.slice(0, 4).map((x) => x.l), ctx, "things to do close by", { inOrder: true });
        return { ...p, reply: { ...p.reply, text: `Nothing charted right in ${spot}. ${p.reply.text}`, speak: `Nothing right in ${spot}. ${p.reply.speak ?? p.reply.text}` } };
      }
      return listPlan(xs, ctx, `${CREEPY.test(t) ? "creepy " : ""}${kindName(said.category, xs.length)}${spot ? ` in ${spot}` : ""}`, { category: said.category, region: said.place ? undefined : said.region?.id });
    }
    const aspectFree = contentWords(stripAspect(said.rest(t)));
    if (!aspectFree.length || !leftover.length) {
      if (said.place && (!said.region || said.place.type !== "region")) return placePlan(said.place, ctx);
      if (said.region) return regionPlan(said.region, ctx);
    }

    // ── Everything else: best match across secrets, tips and places ──
    // "Can you surf?" wants a yes, and a find that has the word somewhere in its small print isn't one.
    const canI = CAN_I.test(t);
    const plain = stripAspect(t).trim() || t;
    // "Can you play basketball?" is about basketball.
    const query = canI ? plain.replace(/\bplay (?:a |an |some |any |the )*(?=[a-z])/, "") : plain;
    const onIt = canI ? new Set(fronts.search(query, { limit: 60, minCoverage: 0.9 }).map((h) => h.ref)) : null;
    const pinHits = heard(pins.search(query, { limit: 16, minCoverage: 0.34 }), query)
      .filter((h) => !onIt || h.nameCoverage > 0 || onIt.has(h.ref))
      .slice(0, 6);
    const tipHits = tipIndex.search(query, { limit: 4, minCoverage: canI ? 0.9 : 0.4 });
    const placeHits = placeIndex.search(query, { limit: 2, minCoverage: 0.6 });
    const topPin = preferred(pinHits, t);
    const topTip = tipHits[0];
    // A name heard slightly wrong gives way to a find that really has the word: the Tempesta is a car, not Tequesta.
    const spelled = (name: string) => contentWords(query).every((w) => contentWords(name).includes(w));
    const misheard = !!placeHits[0] && !!topPin && spelled(topPin.ref.name) && ![placeHits[0].ref.name, ...(placeHits[0].ref.aliases ?? [])].some(spelled);
    const topPlace = misheard ? undefined : placeHits[0];
    const item = items.named(query, { rival: topPin, near: said.place ? [said.place.lng, said.place.lat] : hereOf(ctx), found: ctx.found });
    const one = canI && item && !contentWords(query).some((w) => contentWords(item.point.name).includes(w)) ? null : item;
    const topic = TOPIC_WORDS.find(([, re]) => re.test(t))?.[0];
    const wantsTip = /\b(tips?|tricks?|advice|hints?|best way|quickest way|easiest way|fastest way|should i)\b/.test(t);
    const howTo = STEPS_Q.test(t) || /^how\b/.test(t);

    if (wantsTip && !leftover.filter((w) => !/^(tip|trick|advice|hint|way|best|beginner|starter|another)$/.test(w)).length) {
      const xs = topic ? tips.filter((x) => x.topic === topic) : [...tips];
      const start = vary(`${ctx.found.size}${t}${ctx.pinId ?? ""}`, xs.map((_, i) => i));
      return tipPlan([...xs.slice(start), ...xs.slice(0, start)], ctx);
    }

    // Just "weapons" or "where are the guns?": the shops and the hidden ones, not a tip that has "weapon" in it.
    if (/^((where (are|is|can i (find|get|buy))|show me|find me) )?((the|all|any|some|good|more|best|new) )*(guns?|weapons?)$/.test(t)) {
      const xs = pins.search("gun weapon", { limit: 12, minCoverage: 0.3 }).filter((h) => h.nameCoverage > 0.2 && !h.ref.spoiler);
      if (xs.length > 1) return listPlan(xs.slice(0, 5).map((h) => h.ref), ctx, "places for weapons", { inOrder: true });
    }

    // "How do I get a gun?" wants a shop, not a tip that has "gun" in it.
    if (/\b(get|buy|find|sells?) (a |an |any |some |more |better |new |good |sniper |assault |hunting |machine |submachine )*(guns?|weapons?|ammo|pistols?|rifles?|shotguns?)$/.test(t)) {
      const shop = pins.search("gun stores", { limit: 1, minCoverage: 0.9, filter: (l) => l.category === "service" })[0];
      if (shop) return pinPlan(shop.ref, ctx);
    }

    // "How do I get rich?" is a question about money, not about the jeweller called Rococo Rich.
    const about = contentWords(query).filter((w) => !TOPIC_FILLER.test(w));
    const only = howTo && about.length ? TOPIC_ONLY.find(([, re]) => about.every((w) => re.test(w)))?.[0] : undefined;
    if (only) {
      const best = tipHits.filter((h) => h.nameCoverage > 0 && h.ref.topic === only).map((h) => h.ref);
      const p = tipPlan([...best, ...tips.filter((x) => x.topic === only && !best.includes(x))], ctx);
      return only === "money" ? { ...p, reply: { ...p.reply, chips: ["Places to rob", ...(p.reply.chips ?? [])].slice(0, 4) } } : p;
    }

    // "How do I steal a tank?" is a trophy, unless a find or a tip explains it as well.
    const cupHit = goals?.guess(query);
    // "Can you play basketball?" is about the hoops, though a trophy wants you to play as well.
    if (cupHit && !one && !MISS_Q.test(t) && (topPin?.nameCoverage ?? 0) < (canI ? 0.3 : 0.5) && cupHit.coverage > Math.max(topPin?.coverage ?? 0, topTip?.coverage ?? 0) + 0.05) return cupHit.plan(ctx);

    // "Is Monty's pistol missable?" names one item of a set.
    const lost = MISS_Q.test(t) && one ? misses?.about(one.loc.id, one.i) : null;
    if (lost) return lost;
    // "Is Yago missable?" is about the find that can be missed, not a car with Yago's name on it.
    if (goals && MISS_Q.test(t) && topPin && topPin.nameCoverage > 0 && !topPin.ref.spoiler && (topPin.ref.missable || !one)) return misses?.about(topPin.ref.id, one?.loc === topPin.ref ? one.i : null) ?? goals.missable(topPin.ref);
    if (misses && /^(?:is|are|can|could|do|does|did|will)\b.*\bmiss(?:able|ed)?\b/.test(t) && !one && !topPin?.nameCoverage) return misses.general();

    // A car on Randy's list can have an entry of its own, or even several ("thrax"): that says more than its line in the list.
    const full = one?.point.see ? byId.get(one.point.see) : undefined;
    if (full && !full.spoiler && !wantsTip) {
      const same = pinHits.filter((h) => h.nameCoverage > 0 && h.coverage >= topPin!.coverage - 0.05).map((h) => h.ref);
      return same.length > 1 && !aspect ? listPlan([full, ...same.filter((l) => l !== full)], ctx, "matches") : pinPlan(full, ctx, aspect ?? "summary");
    }

    // The Hoodwinks Bar, Fleeca, Bean Machine: by name, unless a find or a place of ours has that very name.
    // Lombank's Ocean Beach branches aren't the Fleeca in Ocean Beach, though one is across the street from it.
    const whereWords = said.place ? contentWords(said.place.name) : [];
    const what = contentWords(query).filter((w) => !whereWords.includes(w));
    const onlyWhere = (name: string) => whereWords.length > 0 && what.length > 0 && !what.some((w) => contentWords(name).includes(w));
    const ours =
      inScope.mine === "exact" ||
      (topPlace && topPlace.nameCoverage >= 0.95 && !onlyWhere(topPlace.ref.name)) ||
      (topPin && topPin.nameCoverage >= 0.5 && topPin.coverage > 0.9 && !onlyWhere(topPin.ref.name)) ||
      isTag(query);
    if (!ours && !wantsTip && !isPlain(query)) {
      // "Xero" and "Hoodwinks" too, when the finds only mention them in passing.
      const exact = talk()?.called(query, ctx, inScope.here) ?? ((topPin?.nameCoverage ?? 0) === 0 && !one && !topPlace ? talk()?.like(query, ctx, inScope.here) : null);
      if (exact) return exact;
    }
    // "Take me to Key West": a real town, whatever a find happens to mention.
    if (!ours && !one && !topPlace && (topPin?.nameCoverage ?? 0) < 0.9 && talk()?.town(own)) return { act: { type: "place", query: realSpot(own) }, reply: { text: `Looking for ${realSpot(own)}…`, speak: "" } };

    if (one && !wantsTip && !(topPlace && topPlace.nameCoverage >= 0.95 && (!leftover.length || normalize(one.point.name) === normalize(topPlace.ref.name)))) return itemPlan(one, ctx, aspect ?? "summary");

    const strongPin = topPin && (topPin.nameCoverage >= 0.6 || topPin.coverage >= 0.72);
    const strongTip = topTip && topTip.coverage >= 0.55;
    // A tip called by its own title, against a find that happens to use the same words.
    if (topTip && topTip.nameCoverage >= 0.95 && contentWords(query).length > 2 && (topPin?.nameCoverage ?? 0) < 0.6) return tipPlan(tipHits.map((h) => h.ref), ctx);
    if (topPlace && topPlace.nameCoverage >= 0.95 && !(topPin && topPin.nameCoverage > 0.6 && topPin.score > topPlace.score)) return placePlan(topPlace.ref, ctx);
    // A find that explains every word beats a tip, or a louder find, that only knows some of them ("the Chronic Vatra submachine gun").
    const fuller = !strongPin && !one && contentWords(query).length > 1 && (topTip?.coverage ?? 0) < 0.8 ? pinHits.find((h) => h.coverage >= 0.95) : undefined;
    if (fuller) return answer(fuller, pinHits, t, ctx, aspect);
    // "How do I get a helicopter?" is after one, not after advice that mentions them.
    const after = /\b(get|find|buy|steal|rent)\b/.test(t) && !!topPin && topPin.nameCoverage > 0 && topPin.coverage >= 0.9 && (topTip?.nameCoverage ?? 0) < 0.5;
    if (strongTip && !after && (wantsTip || howTo || topic) && (!strongPin || topPin.nameCoverage < 0.5) && topTip.score >= (topPin?.plain ?? 0) * 0.55) return tipPlan(tipHits.map((h) => h.ref), ctx);
    // "Are there cheats?": a tip about just that beats pins that mention it in passing.
    const whether = /^(are|is) there\b|\b(can|do) (i|you|we|they)\b|\bdoes\b|\bcheats?\b/.test(t);
    if (whether && strongTip && topTip.nameCoverage > 0 && topTip.coverage >= 0.9 && strongPin && topPin.nameCoverage === 0 && topTip.score > (topPin.plain ?? 0)) return tipPlan(tipHits.map((h) => h.ref), ctx);
    if (strongPin) return answer(topPin, pinHits, t, ctx, aspect);
    if (strongTip) return tipPlan(tipHits.map((h) => h.ref), ctx);
    if (topic && (wantsTip || howTo)) {
      // The one that comes closest goes first: "how do I shoot down a police helicopter" isn't after just any tip about the police.
      const close = tipHits.filter((h) => h.ref.topic === topic && h.nameCoverage >= 0.3).map((h) => h.ref);
      const xs = [...close, ...tips.filter((x) => x.topic === topic && !close.includes(x))];
      if (xs.length) return tipPlan(xs, ctx);
    }

    // A loose question about whatever is on screen.
    if (pin && !/\b(where|show|find|go to|take me|zoom)\b/.test(t)) {
      const s = sentenceFor(pin, t);
      if (s) return { act: { type: "none" }, reply: { text: s, chips: chipsFor(pin, ctx) } };
    }

    if (known && !/\b\d{2,5} [a-z]/.test(own)) {
      const side = nearIn(own).find((x) => x.sure && !isArea(x.near));
      const at = side && besideOf(side.near, ctx);
      return at ? lostPlan(side, at, ctx) : realOne(known, "real");
    }

    const partly = talk()?.called(query, ctx, inScope.here) ?? talk()?.twin(own, false) ?? (isPlain(query) ? null : talk()?.like(query, ctx, inScope.here));
    if (partly) return partly;

    // "A tractor near the airport": the one find about it, however far that is.
    const by = nearIn(own).find((x) => x.sure && isArea(x.near));
    const area = by && areaAt(by.near);
    const closest = area && (closestCalled(nearestWhat(gameNames(by.what), []), [area.lng, area.lat], ctx, area.name) ?? (isLost(by) ? lostPlan(by, area, ctx) : null));
    if (closest) return closest;

    // Maybe a real street or landmark: the stand-in map knows those.
    const spot = realSpot(own);
    // "Where can I go surfing?" is after something to do, and there's no street called Surfing.
    const activity = /\bwhere (can|could|do|should|would) (i|we|you|one) (?!find\b|get to\b|see\b)/.test(t);
    const looksLikePlace =
      (!activity && /\b(where|show|zoom|fly|go to|take me|bring me|locate|find|look)\b/.test(t)) ||
      /\b(street|st|avenue|ave|boulevard|blvd|drive|road|rd|highway|hwy|bridge|causeway|beach|airport|park|island|key|hotel|stadium|pier|marina|mall|museum|lake|river|bay|county)\b/.test(t);
    if (looksLikePlace && contentWords(spot).length && spot.split(" ").length <= 7 && !/\b(nearest|closest)\b/.test(spot)) {
      return { act: { type: "place", query: spot }, reply: { text: `Looking for ${spot}…`, speak: "" } };
    }

    return miss(topPin ? pinHits.slice(0, 3) : [], tipHits.slice(0, 1));
  }

  /** "Can you take me to Lincoln Road please" → "lincoln road", for the street search. */
  function realSpot(own: string): string {
    return own
      .replace(/^(can|could|would|will) you\b/, " ")
      .replace(/\b(please|where (is|are|(can|could|do|should|would) (i|we|you|one)( (find|go|get|see))?)|show( me)?|find( me)?|zoom( in| into)?( on| to)?|fly( me)?( to)?|go( to)?|take me( to)?|look( at| for)?|bring me( to)?|search( for)?|locate|navigate to|i want to (see|go to)|on the map|whats? (is )?(at|in|on|near))\b/g, " ")
      .replace(/^(the|a|an|to|in|on|at)\b/, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function withPos(p: Plan, listPos: number): Plan {
    return { ...p, remember: { ...p.remember, listPos } };
  }

  /** Two finds for the same words. */
  function eitherPlan(xs: MapLocation[], ctx: GuideContext, count = false): Plan {
    const p = listPlan(xs, ctx, "matches", { inOrder: true });
    // "How many tattoos are there?" isn't answered by two finds about tattoos.
    const text = `${count ? "I have two finds for that" : "There are two"}: ${list(xs.map((l) => shortName(l.name)))}. Which one?`;
    return { ...p, reply: { ...p.reply, text, speak: text } };
  }

  function answer(top: Hit<MapLocation>, hits: Hit<MapLocation>[], t: string, ctx: GuideContext, aspect: Aspect | null): Plan {
    // Several equally good answers and no name said: offer the list instead of guessing.
    const rivals = hits.filter((h) => h.score >= top.score * 0.82 && h.coverage >= top.coverage - 0.05);
    if (rivals.length >= 3 && top.nameCoverage < 0.5 && !aspect) {
      return listPlan(rivals.map((h) => h.ref), ctx, "matches");
    }
    // Two of a kind ("the shooting range"): both have every word in their name, so say there are two.
    const sameKind = (h: Hit<MapLocation>) => h === top || contentWords(t).length > 1 || h.ref.category !== "safe" || LOCKED.test(t);
    const twins = hits.filter((h) => sameKind(h) && h.nameCoverage > 0 && h.coverage >= 0.95 && h.nameCoverage >= top.nameCoverage - 0.2 && h.score >= top.score * 0.75);
    if (twins.length === 2 && twins.includes(top) && top.nameCoverage < 0.8 && !aspect) {
      // "Randy's cars", "the drug labs": several asked for, so the set of them and not the one on its own.
      const sets = twins.filter((h) => (h.ref.points?.length ?? 0) > 2);
      if (sets.length === 1 && (/[^s]s$/.test(t) || /\bhow many\b/.test(t))) return pinPlan(sets[0].ref, ctx, "summary");
      return eitherPlan(twins.map((h) => h.ref), ctx, /^how many\b/.test(t));
    }
    const l = top.ref;
    if (goals && aspect === "needs" && MISS_Q.test(t) && !l.spoiler) return misses?.about(l.id, null) ?? goals.missable(l);
    if (aspect === "steps" && !l.steps?.length) return pinPlan(l, ctx, "summary");
    if (aspect && aspect !== "more") {
      if (aspect === "needs" && !l.requirements?.length && !l.chapter) {
        const s = l.spoiler ? null : sentenceFor(l, t);
        if (s) return { act: { type: "pin", id: l.id }, remember: { pinId: l.id, spoilerFor: null }, reply: { text: `${l.name}: ${s}`, chips: chipsFor(l, ctx) } };
      }
      return pinPlan(l, ctx, aspect);
    }
    return pinPlan(l, ctx, aspect ?? "summary");
  }

  /** An airport is one of nine. The airport is Vice City International. */
  const theOne = <T extends string | undefined>(w: T) => (w === "airport" ? "the airport" : w);
  const routeTo = (to: string, from: string | undefined, mode: TravelMode): Plan => ({ act: { type: "route", to: theOne(to), from: theOne(from), mode }, reply: { text: "Plotting that route…", speak: "" } });

  /** Where "there" is: what's open on the map. For a whole set it's the closest one still to find. */
  function openEnd(ctx: GuideContext): string | null {
    const pin = ctx.pinId ? byId.get(ctx.pinId) : undefined;
    if (!pin) return ctx.namedI != null ? `@${ctx.namedI}` : (ctx.placeOpen ?? null);
    if (ctx.item != null) return `${pin.id}/${ctx.item}`;
    const all = itemsOf(pin);
    if (all.length < 2) return pin.id;
    const far = (x: SetItem) => (ctx.center ? KM(ctx.center, [x.point.lng, x.point.lat]) : 0);
    return itemKey([...all].sort((a, b) => Number(ctx.found.has(itemKey(a))) - Number(ctx.found.has(itemKey(b))) || far(a) - far(b))[0]);
  }

  /** Do these words name somewhere on the map? A district, a street, a shop or a real place. Unless it has to be a `name`, also a find, "the nearest gym", or where they are. */
  function isSpot(words: string, name = false): boolean {
    const w = bareName(words);
    if (/^(here|there|where i am|(my|this) (location|position|spot|place))$/.test(w) || /\b(nearest|closest)\b/.test(w)) return !name;
    // A house number, or a word only a road has.
    if (/^\d+ [a-z0-9]+ [a-z]/.test(w) || /[a-z0-9] (street|st|avenue|ave|road|rd|boulevard|blvd|highway|hwy|causeway)$/.test(w)) return true;
    const all = (said?: string) => said != null && !contentWords(w.replace(said.replace(/^the /, ""), " ")).length;
    if (all(regionIn(w)?.said) || all(placeIn(`the ${w}`)?.said) || !!realIn(w, realNames)) return true;
    const g = data.named?.();
    if (g && (g.called(w).length || g.street(w) || g.streetLike(w) || g.basedOn(w).length || g.isTown(w))) return true;
    if (name) return false;
    if (pinNames.has(w) || pinNames.has(`the ${w}`)) return true;
    // A find or an item of one by its name, not by a word in it: "the bank" is no place to start from.
    const hit = pins.search(w, { limit: 1, minCoverage: 0.9 })[0];
    const n = contentWords(w).length;
    if (hit && (hit.nameCoverage >= 0.5 || goesByIt(hit.ref, w)) && n >= Math.min(2, contentWords(hit.ref.name).length)) return true;
    const one = items.named(w);
    return !!one && contentWords(one.point.name).filter((x) => contentWords(w).includes(x)).length >= Math.max(1, Math.min(2, contentWords(one.point.name).length)) && n >= 2;
  }

  /** One of a find's other names. */
  const goesByIt = (l: MapLocation, w: string) => [l.id.replace(/-/g, " "), ...(l.tags ?? [])].some((x) => asStems(x).includes(asStems(w)));

  /** "The lighthouse", "a gas station": five go by that, and they mean the closest. For the route planner, which measures from the start. */
  const orClosest = (w: string) => (isArea(w) || pinNames.has(bareName(w)) || pinNames.has(`the ${bareName(w)}`) ? w : (talk()?.one(w) ?? w));

  /** The route for a trip they asked for. Null when it wasn't about a trip after all. */
  function tripPlan(trip: TripAsk, ctx: GuideContext): Plan | null {
    const ends = [trip.from, trip.to].filter((w): w is string => w != null);
    if (trip.maybe === "names" && !ends.every((w) => isSpot(w, true))) return null;
    if (trip.maybe === true) {
      const nowhere = ends.filter((w) => !isSpot(w) && orClosest(w) === w);
      // "How far is Disney World from the airport?" The street search knows.
      if (nowhere.length && !(trip.far && nowhere.every((w) => looksReal(w)) && !NOWHERE.test(nowhere.join(" ")))) return null;
      // "Get the money from the bank to the garage" has two kinds of place in it, and isn't about them going.
      if (!trip.them && ends.length && !ends.some((w) => isSpot(w))) return null;
    }
    const pin = ctx.pinId ? byId.get(ctx.pinId) : undefined;
    // "How do I get there?" The find itself may say how to get in.
    if (trip.how && pin?.steps?.length && ctx.item == null) return null;
    const to = trip.to ?? openEnd(ctx) ?? (ctx.trip && "to" in ctx.trip && trip.from ? ctx.trip.to : null);
    if (to) return routeTo(to === trip.to ? orClosest(to) : to, trip.from && orClosest(trip.from), trip.mode);
    const text = trip.from ? `Where to? Say “from ${trip.from} to” and a secret, a place or a street.` : "Where do you want to go? Say a secret, a place or a street.";
    return { act: { type: "none" }, reply: { text, chips: ["Surprise me"] } };
  }

  /** A district, a town or a region. What's in it and just outside has answers of its own. */
  function isArea(words: string): boolean {
    const w = gameNames(bareName(words));
    return [regionIn(w)?.said, placeIn(`the ${w}`)?.said].some((said) => said != null && !contentWords(w.replace(said.replace(/^the /, ""), " ")).length);
  }

  /** The middle of a district, a town or a region. */
  function areaAt(words: string): Beside | null {
    const w = gameNames(bareName(words));
    const p = placeIn(`the ${w}`)?.place;
    const r = p ? null : regionIn(w)?.region;
    return p ? { name: p.name, lng: p.lng, lat: p.lat } : r ? { name: r.name, lng: r.label[0], lat: r.label[1] } : null;
  }

  /** Something on file to be close to: a real place, a building, a street or a find, by its name. `sure`: some of the name will do. */
  function besideOf(words: string, ctx: GuideContext, sure = true): Beside | null {
    const w = bareName(words);
    const here = hereOf(ctx);
    // "Moreau", "North Vice City": ours by name, before a shop there with that in its name.
    const ours = places.find((x) => x.type === "region" && [x.name, ...(x.aliases ?? [])].some((n) => bareName(n) === w));
    if (ours) return { name: ours.name, lng: ours.lng, lat: ours.lat };
    const p = realIn(w, realNames);
    if (p && !contentWords(realNames(p).reduce((s, n) => s.replace(bareName(n), " "), w)).length) return { name: p.real.replace(/ \(.*/, ""), lng: p.lng, lat: p.lat };
    const g = data.named?.();
    const some = g && !EVERYDAY.test(w) && !talk()?.one(w) ? [g.called(w), g.basedOn(w), sure ? g.partly(w, here) : []].find((xs) => xs.length && xs.every((x) => x.name === xs[0].name)) : undefined;
    const door = some && (here ? [...some].sort((a, b) => KM(here, [a.lng, a.lat]) - KM(here, [b.lng, b.lat])) : some)[0];
    const road = g?.street(w) ?? g?.streetLike(w);
    const spot = road ?? door;
    if (spot) return { name: spot.name, lng: spot.lng, lat: spot.lat };
    const item = items.exactly(w, { near: here });
    if (item) return { name: item.point.name, lng: item.point.lng, lat: item.point.lat, id: item.loc.id };
    const l = sure ? findCalled(w) : null;
    return l && isPlaced(l) && !isSpread(l) ? { name: shortName(l.name), lng: l.lng, lat: l.lat, id: l.id } : null;
  }

  /** A find by its name, or most of it. */
  const findCalled = (w: string): MapLocation | null => pins.search(w, { limit: 1, minCoverage: 0.95 }).find((h) => h.nameCoverage >= 0.5)?.ref ?? null;

  /** The closest one of a kind to be close to: "hotels near the hospital". */
  function besideKind(words: string, ctx: GuideContext): Beside | null {
    const one = talk()?.one(words);
    const key = one && talk()?.nearest(one, hereOf(ctx) ?? ctx.center, {}, ctx.found);
    if (!key) return null;
    const p = key.startsWith("@") ? data.named?.()?.places[Number(key.slice(1))] : (items.byKey(key)?.point ?? byId.get(key));
    return p && p.lng != null && p.lat != null ? { name: p.name, lng: p.lng, lat: p.lat } : null;
  }

  /** Shops, bars and other kinds of place, closest to a spot. */
  const doorsBy = ({ what, nearest }: NearAsk, at: Beside, ctx: GuideContext): Plan | null => {
    const t = gameNames(what);
    return talk()?.kind(nearest && !/\b(nearest|closest)\b/.test(t) ? `nearest ${t}` : t, ctx, { beside: at }) ?? null;
  };

  /** What they asked for, closest to a spot. Null when it's something nobody has charted. */
  function closeTo(ask: NearAsk, at: Beside, ctx: GuideContext): Plan | null {
    const shops = doorsBy(ask, at, ctx);
    if (shops) return shops;
    const from: [number, number] = [at.lng, at.lat];
    const t = gameNames(ask.what);
    const said = scope(t);
    if (!contentWords(nearestWhat(said.rest(t), [])).filter((w) => !ANYTHING.test(w)).length) {
      const xs = near(from, 6, new Set(at.id ? [at.id] : []), said.category);
      if (!xs.length) return null;
      const p = listPlan(xs, ctx, `${said.category ? kindName(said.category, xs.length) : "secrets"} closest to ${at.name}`, { inOrder: true });
      const more = said.category || said.anySecret ? "" : fromSets(items.around(from, 2.5), new Set([...xs.map((l) => l.id), at.id ?? ""]), "Also close by");
      return { ...p, reply: { ...p.reply, text: `${p.reply.text}${more}` } };
    }
    const one = nearestWhat(t, []);
    return contentWords(one).length ? closestCalled(one, from, ctx, at.name) : null;
  }

  /** "The nearest gun store to Ocean Drive", "bars near the Clevelander", "what's near Lincoln Road?" Null when it isn't about that. */
  function besidePlan(own: string, ctx: GuideContext): Plan | null {
    const asWord = oneWord(own);
    const asks = nearIn(asWord.t).map((x) => ({ ...x, what: asWord.back(x.what), near: asWord.back(x.near) }));
    // "How do I get the bike by the pier?" is about the bike.
    if (!asks.length || asks.some((x) => isArea(x.near)) || CODE_Q.test(own) || /^(?:how (?!far|many|close)|why|when|who|did|does|is (?:the|it|this|that|he|she)\b)/.test(own)) return null;
    let unknown: NearAsk | undefined;
    let shops: NearAsk | undefined;
    for (const ask of asks) {
      const at = besideOf(ask.near, ctx, ask.sure);
      const plan = closeTo(ask, at ?? NOT_YET, ctx);
      if (at && plan) return plan;
      const kind = at || !plan ? null : besideKind(ask.near, ctx);
      const doors = kind && doorsBy(ask, kind, ctx);
      if (doors) return doors;
      if (at && ask.sure && isLost(ask)) return lostPlan(ask, at, ctx);
      if (at || kind || !plan) continue;
      const door = !!doorsBy(ask, NOT_YET, ctx);
      if (ask.sure && looksReal(ask.near, door)) unknown ??= ask;
      else if (door && (ask.sure || EVERYDAY.test(ask.near))) shops ??= ask;
    }
    if (unknown) return { act: { type: "around", ask: unknown }, reply: { text: `Looking for ${titled(unknown.near)}…`, speak: "" } };
    // "Gas stations near the beach": which one? The closest to where they're looking, then.
    const here = shops && !pins.search(own, { limit: 1, minCoverage: 0.8 }).some((h) => h.nameCoverage > 0.3) && talk()?.kind(`${gameNames(shops.what)} near me`, ctx, { here: hereOf(ctx) });
    if (!shops || !here) return null;
    return ledBy(`I'm not sure where you mean by “${shops.near}”, so this is from where your map is. `, here);
  }

  /** Two words or more, or a real town, and not a kind of place: "Lincoln Road" is worth a street search, "the beach" isn't. After a `door` one word will do: "bars near Fontainebleau". */
  const looksReal = (w: string, door = false) => !findCalled(w) && (contentWords(w).length > 1 || !!talk()?.town(w) || (door && /^\w{5,}$/.test(w) && !EVERYDAY.test(w))) && !talk()?.one(w);

  /** "Is there a Walmart near Ocean Drive?" A thing nobody has charted, and not a question about something else. */
  const isLost = ({ what }: NearAsk) => {
    const words = contentWords(nearestWhat(gameNames(what), []));
    return words.length > 0 && words.length < 3 && !/\b(how|why|when|who|which|does|do|did|can|could|should|will)\b/.test(what) && !pins.search(words.join(" "), { limit: 1, minCoverage: 0.9 }).length && !tipIndex.search(words.join(" "), { limit: 1, minCoverage: 0.9 }).length;
  };
  function lostPlan({ what }: NearAsk, at: Beside, ctx: GuideContext): Plan {
    const p = listPlan(near([at.lng, at.lat], 6), ctx, "secrets are close to it", { inOrder: true });
    return ledBy(`I don't have “${nearestWhat(gameNames(what), [])}” charted near ${at.name}. `, p);
  }

  /** The answer to an "around", once the street search has found the place. Null: it hasn't. */
  function nearSpot(ask: NearAsk, at: Beside | null, ctx: GuideContext): Plan {
    now = ctx;
    if (at) return closeTo(ask, at, ctx) ?? miss();
    return { act: { type: "none" }, reply: { text: `I can't find ${titled(ask.near)} on the map, so I can't say what's close to it. Try a street, a hotel or a district nearby.`, chips: ["What's nearby?", "Surprise me"] } };
  }

  /** The closest Burger Shot, python or stunt jump: one of a chain or a set, by its name. `to`: what it's measured from, if they said. */
  function closestCalled(what: string, from: [number, number] | undefined, ctx: GuideContext, to?: string): Plan | null {
    const hit = from ? items.nearest(what, from, ctx.found) : null;
    // Every Pay 'n' Spray is a set of ours. Three of the seven Lombanks are, and Fleeca Field isn't a Fleeca.
    const shop = goesBy(what) === "exact" ? null : talk()?.called(`nearest ${what}`, ctx, from);
    const branches = shop && (shop.act.type === "nameds" ? shop.act.ids.length : (shop.remember?.list?.length ?? 1));
    const whole = !!hit && !!branches && itemsOf(hit.loc).length >= branches && contentWords(what).every((w) => contentWords(hit.loc.name).includes(w));
    if (shop && !whole) return shop;
    const lead = (m: number | undefined) => `The closest ${to ? `to ${to}` : "I have"}${m ? ` is ${formatDistance(m)} away` : ""}: `;
    if (hit) return itemPlan(hit, ctx, "summary", lead(hit.distanceM));
    if (!from) return null;
    // "The nearest python": not one of a set, but there's a find about it.
    const [find] = pins
      .search(what, { limit: 8, minCoverage: 0.95, filter: (l) => isPlaced(l) && !isSpread(l) && !l.spoiler })
      .filter((h) => h.nameCoverage >= 0.5 || goesByIt(h.ref, what))
      .map((h) => h.ref)
      .sort((a, b) => KM(from, [a.lng!, a.lat!]) - KM(from, [b.lng!, b.lat!]));
    return find ? ledBy(lead(KM(from, [find.lng!, find.lat!]) * 1000), pinPlan(find, ctx)) : null;
  }

  /** Said when nothing matches. Also used when the street search comes back empty. */
  function miss(pinHits: Hit<MapLocation>[] = [], tipHits: Hit<Tip>[] = []): Plan {
    const close = [...pinHits.map((h) => h.ref.name), ...tipHits.map((h) => h.ref.title)].slice(0, 3);
    return {
      act: { type: "none" },
      reply: {
        text: close.length ? `I don't have that charted. Closest I've got: ${list(close)}.` : "I don't have that charted yet, and I won't make something up. If you know it's real, pin it and we'll check it.",
        chips: [...pinHits.map((h) => `Show ${h.ref.name}`), "What's new?", "Surprise me"].slice(0, 4),
      },
    };
  }

  /** Category, region and place words in a sentence, plus what's left once they're taken out. */
  function scope(t: string) {
    const asked = t.replace(BESIDES, " ");
    const category = CATEGORY_WORDS.find(([, re]) => ((re.lastIndex = 0), re.test(asked)))?.[0];
    const region = regionIn(t);
    const place = placeIn(t);
    const cut = [region?.said, place?.said].filter((s): s is string => !!s);
    ANY_SECRET.lastIndex = 0;
    // "Where can I find the power plant" isn't about finds.
    const anySecret = ANY_SECRET.test(t.replace(/\b(i|we|you|to) find\b/g, " "));
    const rest = (s: string) => {
      let out = s.replace(BESIDES, " ").replace(HOW_MANY, " ");
      if (category) {
        const re = CATEGORY_WORDS.find(([c]) => c === category)![1];
        re.lastIndex = 0;
        out = out.replace(re, " ");
      }
      ANY_SECRET.lastIndex = 0;
      out = out.replace(ANY_SECRET, " ").replace(CREEPY, " ");
      for (const c of cut) out = out.replace(new RegExp(`\\b${c}\\b`, "g"), " ");
      return out;
    };
    // The place is more specific than the region that contains it; a region that is also a place stays a region.
    const samePlace = place && region && normalize(place.place.name) === normalize(region.region.name);
    return { category, anySecret, region: region?.region, place: samePlace ? undefined : place?.place, cut, rest };
  }

  /** "route me to the closest gun store to ocean beach" → "gun store". */
  function nearestWhat(t: string, cut: string[]): string {
    let out = t;
    for (const c of cut) out = out.replace(new RegExp(`\\b${c}\\b`, "g"), " ");
    return stripAspect(out)
      .replace(/\b(where|what|which|is|are|the|a|an|nearest|closest|route|directions?|navigate|drive|walk|take|show|find|plot|give|get|me|my|i|to|from|for|in|at|on|near|around|here|there|spot|place|one|please|can|you|a course)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /** The town or city a region is named after, else the middle of its label. */
  function middleOf(r: Region): [number, number] {
    const p = places.find((x) => x.type !== "region" && normalize(x.name) === normalize(r.name));
    return p ? [p.lng, p.lat] : r.label;
  }

  /**
   * The index only knows single words. This puts finds that use them side by side first ("lab fees" is the mission,
   * not a lab and a fee), and keeps the ones that spoil the story from answering a vague question.
   */
  function heard(hits: Hit<MapLocation>[], q: string): Heard[] {
    const said = phraseOf(q);
    const phrase = said.trim().includes(" ") ? said : null;
    return hits
      .map((h) => {
        const at = phrase ? textOf(h.ref).findIndex((s) => s.includes(phrase)) : -1;
        const hush = h.ref.spoiler && h.nameCoverage < 0.5 ? 0.7 : 1;
        return { ...h, together: at === 0 || at === 1, plain: h.score, score: h.score * ([1.6, 1.35, 1.15][at] ?? 1) * hush };
      })
      .sort((a, b) => b.score - a.score);
  }

  /** "UFO" means the sighting, not the entry that only lists its door code, unless the question is about a code. */
  function preferred(hits: Heard[], t: string): Heard | undefined {
    const top = hits[0];
    if (!top || top.ref.category !== "safe" || top.nameCoverage >= 0.95 || LOCKED.test(t)) return top;
    return hits.find((h) => h !== top && h.ref.category !== "safe" && (h.together || !top.together) && h.nameCoverage > 0 && h.coverage >= top.coverage - 0.05 && h.score >= top.score * 0.5) ?? top;
  }

  function stripAspect(t: string): string {
    return t
      .replace(STEPS_Q, " ")
      .replace(REWARD_Q, " ")
      .replace(NEEDS_Q, " ")
      .replace(PROOF_Q, " ")
      .replace(MORE_Q, " ")
      .replace(HOW_MANY, " ")
      .replace(/\b(unlock(ed)?|start(s|ed)?|happen(s|ed)?|appear(s|ed)?|show up|work(s)?|available|it|this|that|there|him|her|them)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  return { understand, nearSpot, miss, pinPlan, itemPlan, entryPlan, foundPlan, greet, startChips: START_CHIPS };
}

export type Brain = ReturnType<typeof createBrain>;
