/**
 * The guide behind every talking map: the same idea as Sol, for any list of real places.
 * Ask it something, get back what to say and what the map should do. No AI service, so it
 * can't invent a place that isn't on the list and costs nothing per question.
 *
 * Pure on purpose (no aliases, no browser APIs) so Node's test runner can load it.
 */
import { TextIndex, contentWords, nameInText, normalize, stem } from "./find.ts";
import { clockIn, dayAsked, dropIn, endOn, holidayNote, isEvent, nextStart, openFor, parseHours, sayDates, sayDay, sayNow, sayStart, sayTime, sayWeek, startOn, timeAsked, timesOn, type Asked, type Clock, type Start, type Week } from "./hours.ts";
import { orderStops } from "./hunt.ts";
import { EACH, THING, WHOLE, askWords, ownAnswers, same } from "./own-answers.ts";
import { KINDS, kindsOf, RANGE, type TalkingMap, type TourPlace } from "./tour-map.ts";

export type { TourPlace } from "./tour-map.ts";
export interface Spot {
  lng: number;
  lat: number;
}
export interface TourAnswer {
  text: string;
  /** Places to show, best first. */
  ids: string[];
  /** Draw a route through `ids`, in this order. */
  route?: boolean;
  /** Start that route where the visitor is standing. */
  fromMe?: boolean;
  /** The route is an outing to follow with "next stop", not just directions. */
  plan?: boolean;
  /** Shows a whole area or the whole map, so the conversation isn't about any one place. */
  overview?: boolean;
  chips?: string[];
  /** Ask the browser where they are, then put the same question again. */
  needs?: "location";
  /** What to suggest instead if they'd rather not say. */
  otherwise?: string;
  /** Which stop of the route they're on now, from 0. -1 when they haven't started. */
  stop?: number;
  /** The route `stop` is about, when it isn't the one they were following. */
  walk?: string[];
  /** Turns "speak up when I get there" on or off. */
  handsFree?: boolean;
  /** Nothing to say: they asked for silence. */
  quiet?: boolean;
}
export interface TourContext {
  /** The place on screen. */
  at?: string | null;
  /** The route being followed. */
  walk?: string[];
  /** The stop they've got to on it, from 0. -1 when they haven't started. */
  stop?: number;
  /** Where the visitor is, if they've shared it. */
  me?: Spot | null;
}

/** What the conversation is about once an answer has been given. A question along the way doesn't lose the route. */
export function nextContext(ctx: TourContext, a: TourAnswer): TourContext {
  if (a.plan) return { ...ctx, at: a.ids[0], walk: a.ids, stop: 0 };
  if (a.stop !== undefined) return { ...ctx, at: a.ids[0] ?? ctx.at, walk: a.walk ?? ctx.walk, stop: a.stop };
  if (a.overview) return { ...ctx, at: null };
  if (!a.ids.length) return ctx;
  return { ...ctx, at: a.route ? a.ids.at(-1)! : a.ids[0] };
}

/**
 * The stop somebody has just reached, or null: whichever they're nearest to, once it's close enough to see.
 * Pins sit on buildings while people stand on the pavement, so it can't ask for a few metres.
 * Only the next three count, so passing a later stop on the way doesn't skip half the tour.
 */
export function reached(stops: readonly Spot[], stop: number, me: Spot, accuracyM: number, driving: boolean): number | null {
  let bestM = driving ? 150 : 50;
  if (accuracyM > bestM) return null;
  let best: number | null = null;
  const at = stops[stop];
  stops.forEach((s, i) => {
    if (i <= stop || (at && i > stop + 3)) return;
    const m = flatM(me, s);
    // Next door to the last one? Then they're still there until they're clearly nearer to this one.
    if (m < bestM && (!at || m <= flatM(me, at) - Math.min(5, flatM(at, s) / 2))) [best, bestM] = [i, m];
  });
  return best;
}

/** Needs people ask about that cut across kinds of place. A place counts if it's tagged with one of the words, or named after it. */
interface Need {
  /** What follows "places". */
  label: string;
  re: RegExp;
  /** Near enough, if nothing on the map has the right tag. */
  or?: RegExp;
}
const NEEDS: Need[] = [
  { label: "for kids", re: /\b(kids?|child(ren)?s?|family|families|toddlers?|playgrounds?)\b/ },
  { label: "where dogs are welcome", re: /\b(dogs?|puppy|pets?)\b/ },
  { label: "with wheelchair access", re: /\b(wheel ?chairs?|accessible|accessibility|step free|strollers?|prams?)\b/ },
  { label: "with toilets", re: /\b(toilets?|restrooms?|bathrooms?|washrooms?)\b/ },
  { label: "for the sunset", re: /\bsunsets?\b/, or: /\b(views?|photos?)\b/ },
  { label: "for photos", re: /\b(photos?|pictures?|selfies?|instagram)\b/, or: /\b(views?|sunsets?)\b/ },
  { label: "with a view", re: /\b(views?|viewpoints?|lookouts?|skyline)\b/, or: /\bsunsets?\b/ },
  { label: "for a rainy day", re: /\b(rain(s|ing|y)?|storm(s|y)?|indoors?|too hot|air ?con(ditioning)?)\b/ },
  { label: "that are quiet", re: /\b(quiet|peaceful|calm|relax(ing)?)\b/ },
  { label: "that are free", re: /\b(free|cost nothing|no charge)\b/ },
  { label: "with parking", re: /\b(parking|car ?parks?|garages?)\b/ },
];
const oneNeed = (n: Need) => n.label.replace(/^that are /, "that's ");
const fits = (p: TourPlace, re: RegExp) => p.tags.some((x) => re.test(normalize(x))) || re.test(normalize(p.name));
/** "Where can I park?" is about the car. */
const PARK_THE_CAR = /\b(can|do|does|should|could|may|to|i|we|you) park(?=$| (the|my|our|a|here|there|near|nearby|at|in|on|close|for|free|overnight|around|by)\b)|\bpark (the|my|our|a) (car|van|bike|truck|rv|motorbike|motorcycle)\b/g;
/** "Can I drive down Ocean Drive?" asks about the street, not about who can drive. Neither does "how long is the drive?" */
const MOVING = /\b(?:(?:drive|driving|ride|riding|walk|walking|cruise|cruising|bike|cycle|go|get)(?: right| all the way| straight)? (?:down|along|across|over|through|past|onto|up|on|by|to|into|around)|(?:the|a|long) (?:drive|ride|walk))\b/g;
/** The same, when the street isn't on the map. "Can I drive on the tour?" does ask who can drive. */
const PASSING = /\b(?:(?:drive|driving|ride|riding|walk|walking|cruise|cruising|bike|cycle|go|get)(?: right| all the way| straight)? (?:down|along|across|over|through|past|onto)|(?:the|a|long) (?:drive|ride|walk))\b/g;
/** And so does "can my friend drive on Ocean Drive?" */
const WHO_DRIVES = /\b(?:who|(?:my|our) \w+)(?: can| could| may| gets to| is allowed to)? (?:drive|ride)\b/;
const OPEN_ROAD = /\b(?:(?:can|could|may) (?:i|we|you|cars|bikes|people)(?: still| just| actually| legally)?|(?:allowed|ok|okay|possible|legal) to) (?:drive|ride|cycle|bike|skate)(?: \w+)? (?:down|along|across|over|through|past|up|on|onto)$/;
/** On their own, these are no way to find a place: "who can drive?" isn't after Ocean Drive. */
const ROAD_WORDS: ReadonlySet<string> = new Set("drive driver driving street avenue road boulevard lane way back meet".split(" ").map(stem));
/** How somebody asks the way, whatever the two places are. */
const ON_THE_WAY: ReadonlySet<string> = new Set("far long away distance walk walking drive driving ride riding take get go best quickest fastest shortest easiest way route direction minute min hour time mile foot car bus bike cab taxi uber trip journey start hike roughly about back".split(" ").map(stem));
/** Words that mean something else in a name, the way askWords gives them: "Lummus Park" isn't about parking. */
const IN_NAMES: ReadonlySet<string> = new Set([...ROAD_WORDS, "parking"]);
const WET = /\b(rain|rains|raining|rained|rainy|storms?|stormy|thunder(storms?)?|lightning|hurricanes?)\b/;

/** Words that mean a whole kind of place. Anything narrower ("beach", "pizza", "breakfast") goes to the places that mention it. */
const BROAD = new Set([
  ...(
    "eat eats eating food meal meals dining hungry restaurant restaurants lunch dinner drink drinks bar bars pub pubs museum museums music show shows concert concerts band bands gig gigs " +
    "shop shops shopping store stores outdoor outdoors outside nature green hotel hotels stay sleep fun activity activities sight sights sightseeing landmark landmarks attraction attractions"
  ).split(" "),
  "things to do",
  "fresh air",
]);
/** Having one of these doesn't make a place somewhere to eat. */
const SNACKS = new Set(["coffee", "cafe", "cafes", "bakery", "ice cream"]);

const flatM = (a: Spot, b: Spot) => {
  const x = (b.lng - a.lng) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180) * 111_320;
  const y = (b.lat - a.lat) * 110_574;
  return Math.hypot(x, y);
};
/** Streets aren't straight lines: about a quarter longer, at 80 metres a minute. */
export const walkMinutes = (metres: number) => Math.max(1, Math.round((metres * 1.25) / 80));
/** Slow through town, faster the further you go. */
export const driveMinutes = (metres: number) => {
  const km = (metres * 1.3) / 1000;
  return Math.max(1, Math.round((km / (28 + 62 * Math.min(1, km / 60))) * 60));
};
/** "12 minutes", "an hour and a half", "about" left to the sentence. */
export function sayMinutes(n: number): string {
  if (n < 55) return `${n} ${n === 1 ? "minute" : "minutes"}`;
  const halves = Math.max(2, Math.round(n / 30));
  const h = Math.floor(halves / 2);
  if (h === 1) return halves % 2 ? "an hour and a half" : "an hour";
  return halves % 2 ? `${["two", "three", "four", "five", "six"][h - 2] ?? h} and a half hours` : `${h} hours`;
}
const join = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));
/** An address that's already a phrase: "between 14th and 15th Streets". */
const NOT_A_STREET = /^(between|near|next to|beside|by|at|on|off|behind|opposite|inside|corner of|just)\b/i;
const ROW = /^(row|hall|level|floor|section|zone|block|aisle|room|building|tent|area|pavilion)\b/i;
const STREET = /\b(st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|hwy|highway|terrace|causeway|promenade|parkway)\.?$/i;
/** "Ocean Drive at 10th Street" is on one and at the corner of the other. */
const CORNER = /\b(?:at|near|by|off) (?:the corner of )?((?:[A-Z]|\d+(?:st|nd|rd|th)\b)[^,]*)/g;
const cornersOf = (address: string) => [...address.matchAll(CORNER)].map((m) => m[1].trim()).filter((x) => STREET.test(x) && !/ and /.test(x));
/** ", at 5 Market Square", ", in row C" or ", on Ocean Drive". Nothing when the name says it already. */
const whereIs = ({ name, address }: TourPlace) => {
  // "Ocean Drive, at 10th Street", not "Ocean Drive, at Ocean Drive at 10th Street"
  if (normalize(address).startsWith(normalize(name))) address = address.slice(name.length).replace(/^[\s,]+/, "");
  // "Parking on Mill Street, by the bank", not "Parking on Mill Street, on Mill Street, by the bank"
  const [street, ...rest] = address.split(", ");
  if (STREET.test(street) && ` ${normalize(name)} `.includes(` ${normalize(street)} `)) address = rest.join(", ");
  if (!address) return "";
  if (NOT_A_STREET.test(address)) return `, ${address[0].toLowerCase()}${address.slice(1)}`;
  // "At 12 Mill Street", but "on Mill Street", "on 7th Street" and "on Mill Street at 7th Avenue"
  const main = address.split(/,| (?:at|near|by|off|between) /)[0];
  const how = ROW.test(address) ? "in" : STREET.test(main) && !/^\d+[a-z]?(-\d+)? |\b(and|of)\b/i.test(main) ? "on" : "at";
  return `, ${how} ${address.replace(/^The\b/, "the")}`;
};
const inRange = (words: string[]) => new RegExp(`\\b(${words.map((w) => normalize(w).replace(/ /g, " ?")).join("|")})\\b`);

/** Words that end plenty of names but mean something else in a question: "show me the way", "the center of town". */
const VAGUE = new Set("way street road avenue lane drive place map walk tour trail route town city village center centre area spot stop time day night view morning evening hour one best guide side end".split(" "));
/** Words that begin plenty of names without telling one place from another. */
const PLAIN = new Set(
  (
    "little great grand old new big upper lower north south east west northern southern eastern western central first second national state public " +
    "historic modern international world visitor visitors information children childrens royal golden green black white blue red saint villa casa cape " +
    "lake river ocean island harbour harbor port main high king kings queen queens house home sweet happy lucky sunny hidden secret open fresh good best"
  ).split(" "),
);
/** A single word only counts as a name after one of these: "how far is Vizcaya", but not "something sweet". */
const NAMING = new Set("the to at from near by about is are was does do has of and or visit see in inside around between past like called reach via for into outside opposite beside where tickets".split(" "));
const COUNT = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");
const NUMBERS: Record<string, number> = { ...Object.fromEntries(COUNT.map((w, i) => [w, i + 1])), couple: 2, few: 3 };
const NTH = "first second third fourth fifth sixth seventh eighth ninth tenth".split(" ");
/** "Stop 5", "stop number five", "the fifth stop", "the last stop". */
const STOP_NO = new RegExp(`\\b(?:the )?(?:stop (?:number |no )?(\\d{1,2}|${COUNT.join("|")})|(${NTH.join("|")}|last|final) stop)\\b`);
/** All that's left of "we're at the pier now" once the name is out. */
const HERE_NOW = /^((im|i|am|were|we|are|weve|ive|have|just|now|right|got|get|to|at|the|in|by|outside|reached|arrived|here|there|ok) ?)+$/;
/** The same subject in other words, so "historic places" finds what's tagged "history". */
const SAME: Record<string, string> = { historic: "history", historical: "history", swimming: "swim", theatre: "theater", movie: "cinema", movies: "cinema", film: "cinema", painting: "art", graffiti: "street art", cafe: "coffee", entrance: "gate", ...Object.fromEntries(
  Object.entries({
    ceramic: "pottery potter clay claywork",
    jewelry: "jewellery jeweler jeweller earring necklace bracelet",
    photography: "photograph photographer",
    art: "painter",
    sculpture: "sculptor",
    glass: "glasswork glassblower glassblowing",
    fiber: "fibre textile fabric weaver weaving quilt",
    printmaking: "print printmaker",
    wood: "wooden woodwork woodworker woodworking",
    leather: "leatherwork",
  }).flatMap(([same, others]) => others.split(" ").map((w) => [w, same])),
) };
/** Words before a kind of place that don't narrow it down: "a nice restaurant". Others do: "an Italian restaurant". */
const LOOSE = new Set(
  (
    "nice good great best better decent lovely quick local nearest closest other another more big small little new famous popular top favourite favorite proper real cool " +
    "interesting fun beautiful grab eat buy have love like enjoy recommend serve serves sell sells sold late early open public friendly different many"
  ).split(" "),
);
/** Not what anyone means by "things to do". */
const PRACTICAL = new Set(["food", "drink", "help", "stay"]);
/** Tags that say nothing about what somebody is after. */
const EMPTY = new Set("open new visit local popular famous place people".split(" "));

/** "2 places for burgers", but "for coffee". */
const COUNTED = new Set("burger taco sandwich cocktail pancake bagel milkshake smoothie empanada pastry souvenir mural statue gallery".split(" "));

const ALL_OVER = "It's over now. I can still help with everything else on the map.";

const SOMEBODY = "(?:kids?|child|children|son|daughter|boy|girl|baby|toddler|mum|mom|dad|mother|father|grand\\w+|brother|sister|friends?|husband|wife|family|group)";
/** "My son is lost" isn't a question about places for kids. */
const MISSING = new RegExp(`\\b(?:lost|missing|cant find|cannot find) (?:my |our |a |the )?(?:little )?${SOMEBODY}\\b|\\b(?:my|our|a|the) (?:little )?${SOMEBODY} (?:is|are|has|have|went|got|gone|ran)(?: \\w+)? (?:lost|missing|off|gone)\\b`);
const HURT = /\b(ambulance|paramedics?|heart attack|unconscious|collapsed|fainted|choking|bleeding|injured|injury|(is|am|are|got|been) (badly )?hurt|cant breathe|emergency(?! (exits?|doors?|rooms?)\b)|(call|need|get|find) (us |me )?(an? |the )?(police(?! (museum|station|memorial))|doctor|medic|nurse|security|first aid))\b/;

const plural = (w: string) => (/s$/.test(w) ? w : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : /(x|ch|sh)$/.test(w) ? `${w}es` : `${w}s`);
/** Everything a place answers to. "Booth 12: Glass by Ana" is also just "Booth 12". */
const namesOf = (p: TourPlace) => [...new Set([p.name, ...(p.says ?? []), ...p.name.split(/\s*[:|()–—]\s*|\s+-\s+/).filter((x) => x.length > 3)])];
/** "Restrooms by the pier are", but "Wynwood Walls is". */
const PLURAL = /^(rest ?rooms|bathrooms|toilets|washrooms|booths|stalls|tables|lockers|showers|stairs|lifts|elevators|(food|picnic) \w+s)\b/i;
/** What people call a place once they know it: "Whitby Abbey" is "the abbey", "Museum of Glass" is "the museum". */
const shortName = (name: string) =>
  normalize(name)
    .split(/ (?:of|at|in|on|and|for|by) /)[0]
    .replace(/( (\d+[a-z]?|[a-z]))+$/, "") // "Gate 4" and "Gate A" are gates
    .split(" ")
    .at(-1) ?? "";

type GuideMap = Pick<TalkingMap, "places" | "town"> & Partial<Pick<TalkingMap, "travel" | "kinds" | "timezone" | "start" | "owner" | "stops" | "answers">>;

export function createTourGuide(map: GuideMap, now: () => Date = () => new Date()) {
  const { places, town } = map;
  const driving = map.travel === "driving";
  const Go = driving ? "Drive" : "Walk";
  /** How long it takes, and how: next door isn't worth driving to. */
  const trip = (from: Spot, to: Spot) => {
    const m = flatM(from, to);
    const foot = !driving || m < 700;
    const minutes = foot ? walkMinutes(m) : driveMinutes(m);
    return { minutes, time: `about ${sayMinutes(minutes)}`, how: foot ? "on foot" : "by car", short: `${minutes} min${driving && foot ? " walk" : ""}` };
  };
  const kinds = kindsOf(map).map((k) => ({ ...k, re: inRange(k.words) }));
  const byId = new Map(places.map((p) => [p.id, p]));
  const week = new Map<string, Week>();
  if (map.timezone) for (const p of places) if (parseHours(p.hours)) week.set(p.id, parseHours(p.hours)!);
  const clock = () => clockIn(map.timezone!, now());
  /** What's only on for its own dates: the concerts, classes and markets of a festival. */
  const events = places.filter((p) => week.has(p.id) && isEvent(week.get(p.id)!));
  const isOn = (p: TourPlace, at: Clock) => !events.includes(p) || !!openFor(week.get(p.id)!, at);
  /** What's still to come, soonest first. */
  const soon = (pool: readonly TourPlace[], at: Clock) =>
    pool
      .flatMap((p) => {
        const next = events.includes(p) ? nextStart(week.get(p.id)!, at) : null;
        return next ? [{ p, ...next }] : [];
      })
      .sort((a, b) => a.days - b.days || a.minute - b.minute);
  const areas = [...new Set(places.map((p) => p.area).filter((a): a is string => !!a))];
  const index = new TextIndex(places, (p) => [
    { text: `${p.name} ${(p.says ?? []).join(" ")}`, weight: 4, name: true },
    { text: p.tags.join(" "), weight: 2 },
    { text: `${p.address} ${p.line}`, weight: 0.7 },
  ]);
  const centre: Spot = { lng: places.reduce((n, p) => n + p.lng, 0) / places.length, lat: places.reduce((n, p) => n + p.lat, 0) / places.length };
  const near = (from: Spot, pool: readonly TourPlace[]) => [...pool].sort((a, b) => flatM(from, a) - flatM(from, b));
  /** Too far off to be standing on this map: somebody trying it from home. */
  const farAway = (me: Spot) => flatM(me, near(me, places)[0]) > (driving ? 250_000 : 25_000);
  const others = (p: TourPlace) => places.filter((x) => x !== p);

  const local = new Set(normalize([town, ...areas].join(" ")).split(" "));
  const kindWords = new Set(kinds.flatMap((k) => k.words).flatMap((w) => normalize(w).split(" ")));
  const onlyHere = (p: TourPlace, w: string) => !others(p).some((x) => namesOf(x).some((n) => ` ${normalize(n)} `.includes(` ${w} `)));
  /** The rows of numbered booths, sites or berths: what one is called, and the numbers it goes from and to. */
  const rows = places.flatMap((p) =>
    [p.name, ...(p.says ?? [])].flatMap((n) => {
      const m = n.match(RANGE);
      if (!m) return [];
      const [from, to] = [Number(m[1]), Number(m[2])].sort((a, b) => a - b);
      return [{ p, word: stem(normalize(n.slice(0, m.index)).split(" ").at(-1) ?? ""), from, to }];
    }),
  );

  const isRow = (p: TourPlace) => rows.some((r) => r.p === p);
  /** "Booth 12: Glass by Ana" when there's a row for booths 1 to 40. */
  const inRow = (p: TourPlace) => !isRow(p) && namesOf(p).some((n) => rows.some((r) => [...normalize(n).matchAll(/([a-z]+) (\d{1,4})/g)].some((m) => stem(m[1]) === r.word && Number(m[2]) >= r.from && Number(m[2]) <= r.to)));

  /** "Booth 12: Glass by Ana" as two things: the booth and who's in it. */
  const stallOf = (p: TourPlace) => p.name.match(/^((?:booth|stall|stand|pitch|table|berth) [a-z]?\d{1,4}[a-z]?): (.+)$/i);
  const market = places.filter(stallOf).length > 5;
  const stalls = places.filter((p) => inRow(p) || (market && stallOf(p)));
  const isStall = (p: TourPlace) => stalls.includes(p);
  const lower = (x: string) => x[0].toLowerCase() + x.slice(1);
  /** In a sentence: "Glass by Ana (booth 12)". */
  const spoken = (p: TourPlace) => ((m) => (m ? `${m[2]} (${lower(m[1])})` : p.name))(stallOf(p));
  /** What stalls sell most, by the owner's tags. */
  const wares = [...stalls.flatMap((p) => p.tags).reduce((n, x) => n.set(x, (n.get(x) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).map(([x]) => x);

  /** The map in a sentence: "There are 300 artists here", or "I know 24 places around Miami". */
  const intro =
    stalls.length > places.length / 2 ? `There are ${stalls.length} ${kinds.find((k) => k.id === stalls[0].kind && !KINDS.some((x) => x.id === k.id))?.label ?? "stalls"} here` : `I know ${places.length} places around ${town}`;
  /** What to say about a fair as a whole: who's there and how to find them. */
  const fair = (): TourAnswer => {
    return {
      text: `${intro}. Ask for one by name or number${wares.length ? `, or tell me what you like: ${join(wares.slice(0, 5))}` : ""}.`,
      ids: stalls.map((p) => p.id),
      overview: true,
      chips: wares.slice(0, 3).map((x) => `Show me the ${x}`),
    };
  };

  /** What has a number here: "booth", "gate". Asking for one that isn't on the map shouldn't find its neighbour. */
  const numbered = new Set([...rows.map((r) => r.word), ...places.flatMap((p) => [...` ${normalize(p.name)}`.matchAll(/ ([a-z]{3,}) \d{1,4}\b/g)].map((m) => stem(m[1])))]);
  /** Short names that can only mean one place here: "the pier", if there's a single pier. */
  const shorts = new Map<TourPlace, string[]>();
  /** The words that set a name apart: "Vizcaya" for Vizcaya Museum and Gardens. */
  const handles = new Map<TourPlace, string[]>();
  for (const p of places) {
    const names = namesOf(p);
    shorts.set(p, [...new Set(names.map(shortName))].filter((w) => w.length > 2 && !VAGUE.has(w) && !local.has(w) && onlyHere(p, w)));
    const telling = names.map((n, i) =>
      normalize(n)
        .split(" ")
        .find((x) => x.length > (i ? 4 : 3) && !/\d/.test(x) && ![VAGUE, PLAIN, local, kindWords].some((set) => set.has(x)) && !numbered.has(stem(x)) && !NEEDS.some((need) => need.re.test(x))),
    );
    handles.set(p, [...new Set(telling)].filter((h): h is string => !!h && onlyHere(p, h)));
  }
  const bare = (n: string) => normalize(n).replace(/^the /, "");
  /** Parts of the map people ask about: its areas, and the streets, rows or halls in its addresses. */
  const zones = new Map<string, TourPlace[]>(areas.map((a) => [a, places.filter((p) => p.area === a)]));
  const corners = new Set<string>();
  const addTo = (part: string, p: TourPlace) => {
    const name = [...zones.keys()].find((z) => bare(z) === bare(part)) ?? part;
    const there = zones.get(name) ?? zones.set(name, []).get(name)!;
    if (!there.includes(p)) there.push(p);
    return name;
  };
  for (const p of places) {
    const first = p.address.split(",")[0].replace(/^(?!\d+(?:st|nd|rd|th)\b)\d+\S*\s+/i, "").trim(); // but not the "5th" of "5th Avenue"
    const main = first.split(/ (?:at|near|by|off|between) /)[0];
    const street = STREET.test(main) ? main : first;
    if (street.length > 3 && !NOT_A_STREET.test(street)) addTo(street, p);
  }
  for (const p of places) for (const x of cornersOf(p.address)) corners.add(addTo(x, p));
  // "200 7th Street, South Beach": a part of town, when some of the places share it and others don't.
  const districts = new Set(areas.map(bare));
  const parts = (p: TourPlace) => p.address.split(",").slice(1).map((x) => x.trim()).filter((x) => x.length > 3 && !/\d/.test(x) && !bare(town).includes(bare(x)));
  for (const part of new Set(places.flatMap(parts))) {
    const there = places.filter((p) => parts(p).some((x) => bare(x) === bare(part)));
    if (there.length < 2 || there.length === places.length) continue;
    const name = [...zones.keys()].find((z) => bare(z) === bare(part)) ?? part;
    zones.set(name, [...new Set([...(zones.get(name) ?? []), ...there])]);
    districts.add(bare(name));
  }
  const inside = (zone: string | undefined) => (zone ? zones.get(zone)! : places);
  const inZone = (zone: string) => (NOT_A_STREET.test(zone) ? lower(zone) : `${corners.has(zone) ? "at" : STREET.test(zone) ? "on" : "in"} ${zone}`);
  /** Where "take me to Little Havana" goes: the place that also goes by that name, or the first one there. */
  const zoneSpot = (zone: string) => inside(zone).find((p) => namesOf(p).some((n) => bare(n) === bare(zone))) ?? inside(zone)[0];

  interface Mention {
    p: TourPlace;
    at: number;
    len: number;
    /** "Booth 315", when `p` is the row it's in. */
    one?: string;
    /** Set when a whole area or street was named: `p` is then a place in it. */
    area?: string;
    /** The town itself: nothing to show, but "South Beach" isn't a question about beaches. */
    town?: boolean;
    exact: boolean;
  }
  /** The places, areas and streets named in a sentence, in the order they were said. `inFull` leaves out short forms like "the pier". */
  function mentions(text: string, inFull = false): Mention[] {
    const t = ` ${normalize(text)} `;
    const find = (w: string, fuzzyFrom: number) => {
      const at = w ? t.indexOf(` ${w} `) : -1;
      if (at >= 0) return { at, len: w.length, exact: true };
      const said = w.length >= fuzzyFrom ? nameInText(text, w)?.said : "";
      // "Who can drive?" isn't a slip of the tongue for Ocean Drive: "can" is a word in its own right.
      if (said?.split(" ").every((x) => !contentWords(x).length || ` ${w} `.includes(` ${x} `))) return null;
      // Booth 12 isn't a slip of the tongue for booth 120.
      return said && said.replace(/\D/g, "") === w.replace(/\D/g, "") ? { at: t.indexOf(` ${said} `), len: said.length, exact: false } : null;
    };
    const hits: Mention[] = [];
    const towns = town.split(/[,/]| and /).map(bare).flatMap((w) => find(w, Infinity) ?? []).map((hit): Mention => ({ p: places[0], town: true, ...hit }));
    const around = (m: Mention) => /\b(in|around|about|of|for)$/.test(t.slice(0, m.at));
    hits.push(...towns.filter(around));
    for (const p of places) {
      // An area's name means all of it, even where one place goes by it too.
      for (const n of namesOf(p).filter((x) => x === p.name || !districts.has(bare(x)))) {
        if (inFull && n !== p.name && kindWords.has(bare(n))) continue; // "Miami Beach" isn't the one people call "the beach"
        const hit = find(bare(n), inFull ? Infinity : 8);
        if (hit) hits.push({ p, ...hit });
      }
      if (inFull) continue;
      for (const w of shorts.get(p)!) {
        const hit = find(`the ${w}`, Infinity);
        if (hit) hits.push({ p, ...hit, at: hit.at + 4, len: hit.len - 4 });
      }
      for (const w of handles.get(p)!) {
        const hit = find(w, 6);
        if (hit && (!hit.at || NAMING.has(t.slice(0, hit.at).trim().split(" ").at(-1)!))) hits.push({ p, ...hit });
      }
    }
    // "Booth 315", or just "315" when there's a row with that number.
    if (rows.length)
      for (const m of t.matchAll(/ (?:([a-z]+) (?:(?:number|no) )?)?(\d{1,4})[a-z]?(?= )/g)) {
        const n = Number(m[2]);
        const called = rows.find((r) => r.word === stem(m[1] ?? "") && n >= r.from && n <= r.to);
        // The owner's own words can have a phone number in them.
        const row = called ?? (!inFull && n > 99 && (!m[1] || NAMING.has(m[1]) || m[1] === "number") ? rows.find((r) => n >= r.from && n <= r.to) : undefined);
        const said = called ? m[0].slice(1) : m[0].slice(m[0].search(/\d/));
        if (row) hits.push({ p: row.p, at: m.index + m[0].length - said.length - 1, len: said.length, exact: false, one: `${row.word} ${m[0].match(/\d+[a-z]?$/)![0].toUpperCase()}` });
      }
    for (const area of zones.keys()) {
      const hit = find(bare(area), areas.includes(area) ? 6 : Infinity);
      // "Booth 500" doesn't mean all of "the booths".
      if (hit && !(numbered.has(stem(bare(area))) && /^\d/.test(t.slice(hit.at + hit.len + 2)))) hits.push({ p: zoneSpot(area), area, ...hit });
    }
    hits.push(...towns.filter((m) => !around(m)));
    // "South Pointe Park Pier" also contains "South Pointe Park": the longest name at a spot wins.
    hits.sort((x, y) => y.len - x.len || Number(y.exact) - Number(x.exact));
    const kept: Mention[] = [];
    for (const h of hits) {
      if (kept.some((k) => (k.p === h.p && !k.area && !h.area && !k.town && !h.town) || (h.at < k.at + k.len && k.at < h.at + h.len))) continue;
      kept.push(h);
    }
    return kept.sort((x, y) => x.at - y.at);
  }

  /** "Beaches" and "beach", "historic" and "history" are the same subject. */
  const root = (text: string) =>
    normalize(text)
      .split(" ")
      .map((w) => SAME[w] ?? SAME[stem(w)] ?? stem(w))
      .join(" ");
  const tagsOf = new Map(places.map((p) => [p, p.tags.map(root)]));
  const inName = new Map(places.map((p) => [p, ` ${root([p.name, ...(p.says ?? [])].join(" "))} `]));
  const inText = new Map(places.map((p) => [p, ` ${root([p.name, ...(p.says ?? []), ...p.tags, p.line].join(" "))} `]));
  /** Places called something: "stages" on a map with a Main Stage and a River Stage. */
  const called = (phrase: string) => places.filter((p) => inName.get(p)!.includes(` ${root(phrase)} `));
  /** The places that mention something: in their tags if any do, else in their names, else in what's said about them. */
  function mentioning(phrase: string): TourPlace[] {
    const tagged = places.filter((p) => tagsOf.get(p)!.includes(root(phrase)));
    if (tagged.length) return tagged;
    const named = called(phrase);
    return named.length ? named : places.filter((p) => inText.get(p)!.includes(` ${root(phrase)} `));
  }
  /** What several places are, going by their names: "gate", "booth", "stage". */
  const heads = places.flatMap((p) => [...new Set(namesOf(p).map((n) => root(shortName(n))))]);
  const shared = [...new Set(heads)].filter((w) => w.length > 3 && !PLAIN.has(w) && !local.has(w) && heads.indexOf(w) !== heads.lastIndexOf(w));
  /** What people can ask about, longest first. */
  const allTags = [...new Set([...places.flatMap((p) => tagsOf.get(p)!), ...shared])]
    .filter((x) => contentWords(x).length && !VAGUE.has(x) && !EMPTY.has(x))
    .sort((x, y) => y.length - x.length);
  /** The tags in a question, in the words it used: "street art" but not also "art". */
  function tagsIn(asked: string): string[] {
    const said = asked.split(" ").filter(Boolean);
    const roots = said.map((w) => ` ${root(w)}`);
    const taken = new Set<number>();
    const found: string[] = [];
    for (const tag of allTags) {
      for (let i = 0; i < said.length; i++) {
        let j = i;
        while (j < said.length && roots.slice(i, j + 1).join("").length <= tag.length) j++;
        if (roots.slice(i, j + 1).join("") !== ` ${tag}` || said.slice(i, j + 1).some((_, k) => taken.has(i + k))) continue;
        for (let k = i; k <= j; k++) taken.add(k);
        found.push(said.slice(i, j + 1).join(" "));
      }
    }
    return found;
  }

  /** One thing a question asks for. */
  interface Ask {
    is: "kind" | "word" | "need";
    hits: (p: TourPlace) => boolean;
    word?: string;
  }
  interface Found {
    /** Empty when nothing fits. */
    pool: TourPlace[];
    /** "places to eat", "places for coffee". */
    many: string;
    one: string;
    /** What couldn't be met, to say before the rest. */
    lead: string;
    /** The kind asked for. Other places can be in the pool because of their tags. */
    kind?: string;
    /** Picked by a subject, not just by its kind. */
    subject: boolean;
    need?: Need;
  }
  /** What a question is after, once the names in it are taken out: a kind of place, a subject, a need, or any mix of them. */
  function look(asked: string, pool: readonly TourPlace[]): Found | null {
    const need = NEEDS.find((n) => n.re.test(asked));
    const kind = kinds.find((k) => k.re.test(asked));
    const tags = tagsIn(asked);
    if (!need && !kind && !tags.length) return null;
    const text = ` ${asked} `;
    const said = kind?.words
      .map(normalize)
      .filter((w) => text.includes(` ${w} `))
      .sort((x, y) => y.length - x.length)[0];
    // "Pizza" or "beach", not "food" or "outdoors". Words a map brings for its own kinds stand for the whole kind.
    const narrow = said && !BROAD.has(said) && KINDS.some((k) => k.words.includes(said)) ? said : "";
    const isKind = (p: TourPlace) =>
      p.kind === kind!.id || (kind!.id === "fun" ? !PRACTICAL.has(p.kind) : p.tags.some((x) => kind!.words.includes(normalize(x)) && !SNACKS.has(normalize(x))));

    const subjects = tags.filter((x) => !need?.re.test(x) && !(kind && !narrow && kind.words.some((w) => root(w) === root(x))));
    if (narrow && !need?.re.test(narrow) && !subjects.some((x) => root(x) === root(narrow))) subjects.unshift(narrow);
    // "An Italian restaurant", "the science museum": worth saying if there isn't one.
    const kindOf = said ? (text.slice(0, text.indexOf(` ${said} `)).trim().split(" ").at(-1) ?? "") : "";
    if (kindOf.length > 2 && contentWords(kindOf).length && !LOOSE.has(kindOf) && !need?.re.test(kindOf) && !kind!.re.test(kindOf) && !kind!.label.split(" ").includes(kindOf) && !subjects.some((x) => x.split(" ").includes(kindOf))) subjects.push(kindOf);
    const asks: Ask[] = [];
    if (kind && !narrow) asks.push({ is: "kind", hits: isKind });
    for (const word of subjects) {
      const hits = new Set(mentioning(word));
      asks.push({ is: "word", word, hits: (p) => hits.has(p) });
    }
    if (need) {
      const re = !need.or || places.some((p) => fits(p, need.re)) ? need.re : need.or;
      asks.push({ is: "need", hits: (p) => fits(p, re) });
    }

    let left = [...pool];
    let used: Ask[] = [];
    const missed: Ask[] = [];
    for (const a of asks) {
      const next = left.filter(a.hits);
      if (next.length) {
        left = next;
        used.push(a);
      } else missed.push(a);
    }
    // Nobody here is marked "pizza", but these are the places to eat.
    if (!used.length && narrow && kind!.id !== "help" && pool.some(isKind)) {
      left = pool.filter(isKind);
      used = [{ is: "kind", hits: isKind }];
    }

    // Without a single bar on the map, somewhere that happens to share another word isn't an answer.
    if (missed.some((a) => a.is === "kind") && !used.some((a) => a.is === "need")) used = [];

    const subject = (list: Ask[]) => list.find((a) => a.is === "word")?.word;
    /** "to swim", "for a pool", "for history": the way they put it. */
    const phrase = (word: string) => {
      const [prev = "", earlier = ""] = text.slice(0, text.indexOf(` ${word} `)).trim().split(" ").reverse();
      const doing = /^(i|we|you|they|kids|children)$/.test(prev) || (prev === "to" && /^(somewhere|anywhere|where|places?|spots?|want|like|love|nice|good|best)$/.test(earlier));
      return doing ? `to ${word}` : `for ${/^(a|an|the|some)$/.test(prev) ? `${prev} ${word}` : COUNTED.has(word) ? plural(word) : word}`;
    };
    const say = (list: Ask[], many: boolean) => {
      const word = subject(list);
      // "30 artists for glass", when it's artists who have the stalls.
      const own = left.every((p) => isStall(p) && p.kind === left[0].kind) ? kinds.find((k) => k.id === left[0]?.kind && !KINDS.some((x) => x.id === k.id)) : undefined;
      const noun = own ? (many ? own.label : own.one) : many ? "places" : "place";
      const isA = list.some((a) => a.is === "kind") ? (many ? kind!.label : kind!.one) : "";
      const which = list.some((a) => a.is === "need") ? ` ${many ? need!.label : oneNeed(need!)}` : "";
      if (word && !isA && !which && left.every((p) => called(word).includes(p))) {
        // "2 stages", but "2 places called Marsh" when they're two artists' booths
        const someone = left.every((p) => /\d[a-z]?: /i.test(p.name) && !` ${root(p.name.split(":")[0])} `.includes(` ${root(word)} `));
        return someone ? `${noun} called ${upper(word)}` : many ? plural(word) : word;
      }
      return `${isA || noun}${which}${!word ? "" : isA || which ? ` marked "${word}"` : own ? ` for ${left[0].tags.find((x) => root(x) === root(word)) ?? word}` : ` ${phrase(word)}`}`;
    };
    if (!used.length) return { pool: [], many: kind?.id === "help" && said ? `about ${said === "atm" ? "an ATM" : said}` : kind && !need ? kind.label : say(asks, true), one: "", lead: "", subject: false, need };
    const lost = subject(missed);
    return {
      pool: left,
      many: say(used, true),
      one: say(used, false),
      lead: !missed.length ? "" : missed[0].is === "kind" ? `I don't know any ${kind!.label}, but ` : lost ? `Nothing here is marked "${lost}", but ` : `I don't know any ${say([...used, ...missed], true)}, but `,
      kind: used[0].is === "kind" ? kind!.id : undefined,
      subject: !!subject(used),
      need,
    };
  }

  /** The owner's own tour, if this map has one. */
  const tour = (map.stops ?? []).filter((id) => byId.has(id));
  const PLAN = tour.length ? "Start the tour" : driving ? "Plan me a day out" : "Plan me a one-hour walk";
  const start: string[] = map.start?.length
    ? (tour.length && !map.start.includes(PLAN) ? [PLAN, ...map.start] : map.start).slice(0, 3)
    : stalls.length > 5 && stallOf(stalls[0])
      ? [`Where's ${lower(stallOf(stalls[0])![1])}?`, ...(wares.length ? [`Show me the ${wares[0]}`] : []), ...(places.some((p) => fits(p, /\b(restrooms?|toilets?|bathrooms?|washrooms?)\b/)) ? ["Where are the restrooms?"] : [])]
      : [
        PLAN,
        ...(places.some((p) => p.kind === "food") ? ["Where can I eat?"] : []),
        ...(places.filter((p) => p.tags.includes("kids")).length > 1 ? ["Somewhere for the kids"] : []),
        ...(events.length > 1 ? ["What's on today?"] : week.size > 2 ? ["What's open now?"] : []),
        `Tell me about ${places[0]?.name}`,
      ].slice(0, 3);

  /** What happens at a place that's on the map too: an event's address is the stage's name. */
  const bill = new Map<TourPlace, TourPlace[]>();
  for (const e of events) {
    const stage = places.find((p) => p !== e && namesOf(p).some((n) => bare(n) === bare(e.address.split(",")[0])));
    if (stage) bill.set(stage, [...(bill.get(stage) ?? []), e]);
  }
  /** An event with its time, for a list: "Beginner Swing class (tomorrow at 1 pm)". Just the hour when it's the same day as the last one. */
  const withTime = (p: TourPlace, at: Clock, lastDay?: number) => {
    if (!events.includes(p)) return p.name;
    const now = openFor(week.get(p.id)!, at);
    const next = nextStart(week.get(p.id)!, at);
    return `${p.name} (${now ? `on now${now.startsWith("until") ? `, ${now}` : ""}` : !next ? "over now" : next.days === lastDay ? sayTime(next.minute) : sayStart(at, next).replace(/^(on|at) /, "")})`;
  };
  const inOrder = (pool: readonly TourPlace[], at: Clock) => {
    let day: number | undefined;
    return pool.map((p) => {
      const text = withTime(p, at, day);
      if (events.includes(p)) day = isOn(p, at) ? 0 : nextStart(week.get(p.id)!, at)?.days;
      return text;
    });
  };
  const openLine = (p: TourPlace) => {
    if (!week.has(p.id) && !bill.has(p)) return "";
    const at = clock();
    const own = week.has(p.id) ? ` ${sayNow(week.get(p.id)!, at)}${holidayNote([week.get(p.id)!], at)}` : "";
    const acts = bill.get(p) ?? [];
    const now = acts.filter((e) => isOn(e, at));
    const next = soon(acts, at)[0];
    return own + (now.length ? ` On there now: ${join(now.map((e) => e.name))}.` : next ? ` Next there: ${next.p.name}, ${sayStart(at, next)}.` : "");
  };
  /** Where to send somebody from a spot, nearest first: not the next act on the same stage, and nothing that isn't on. */
  const suggest = (from: Spot, pool: readonly TourPlace[]) => {
    const all = near(from, pool);
    if (!events.length) return all;
    const at = clock();
    const fit = all.filter((p) => !events.includes(p) || (isOn(p, at) && flatM(from, p) > 40));
    return fit.length ? fit : all;
  };
  const about = (p: TourPlace, one?: string): TourAnswer => {
    const next = suggest(p, others(p))[0];
    return {
      text: `${one ? `${one[0].toUpperCase()}${one.slice(1)} is in ${p.name}${whereIs(p)}` : `${p.name}${events.includes(p) ? whereIs(p) : ""}`}. ${p.line}${openLine(p)}`,
      ids: [p.id],
      chips: ["What's nearby?", ...(next ? [`${Go} me to ${next.name}`] : []), PLAN],
    };
  };
  /** "I know 4 places to eat. Nearest to the pier: ..." `pool` comes best first. */
  const listOf = ({ many, one, lead }: Found, places: TourPlace[], whereabouts?: string, anchor?: TourPlace): TourAnswer => {
    const at = places.some((p) => events.includes(p)) ? clock() : null;
    // What's there now comes first, then what's still to come. What's over only counts if that's all there is.
    // A stage only counts if nothing on it does: the concerts are the answer, and each one says where it is.
    const stages = new Set(at ? places.filter((p) => bill.get(p)?.some((e) => places.includes(e))) : []);
    const fit = places.filter((p) => !stages.has(p));
    const mostly = fit.filter((p) => events.includes(p)).length * 2 > fit.length;
    const now = at ? fit.filter((p) => isOn(p, at) && !(mostly && !events.includes(p))) : [];
    const coming = at ? soon(fit.filter((p) => !isOn(p, at)), at).map((x) => x.p) : [];
    const live = at ? [...now, ...coming, ...fit.filter((p) => mostly && !events.includes(p))] : places;
    const gone = !!at && !live.length;
    const pool = live.length ? live : fit;
    const isOne = !!anchor && pool.includes(anchor) && pool.length > 1;
    const found = (isOne ? pool.filter((p) => p !== anchor) : pool).slice(0, 4);
    const first = found[0];
    const chips = [`Tell me about ${first.name}`, `${Go} me to ${first.name}`, PLAN];
    if (at && pool.every((p) => events.includes(p))) {
      const thing = pool.length === 1 ? `one ${one.replace(/^place/, "thing")}` : `${pool.length} ${many.replace(/^places/, "things")}`;
      const together = pool.length > 1 && new Set(pool.map((p) => p.address)).size === 1 ? `, all${whereIs(first).slice(1)}` : "";
      const more = pool.length - found.length - Number(isOne);
      const list = gone ? found.map((p) => p.name) : inOrder(found, at);
      return {
        text: `${lead}I know ${thing}${gone ? (pool.length > 1 ? ", but they're all over now" : ", but it's over now") : together}: ${join([...list, ...(more > 0 ? [`${more === 1 ? "one" : more} more`] : [])])}.`,
        ids: found.map((p) => p.id),
        chips,
      };
    }
    const [head, ...rest] = at ? inOrder(found, at) : found.map(spoken);
    const nearest = isOne ? `. ${spoken(anchor)} is one, and the next closest is ` : whereabouts && pool.length > 1 ? `. Nearest to ${whereabouts}: ` : ": ";
    return {
      text: `${lead}${pool.length === 1 ? `I know one ${one}` : `I know ${pool.length} ${many}`}${nearest}${events.includes(first) ? head : spoken(first)}${whereIs(first)}.${rest.length ? ` Then there's ${join(rest)}.` : ""}`,
      ids: found.map((p) => p.id),
      chips,
    };
  };
  const askWhere: TourAnswer = { text: "Share your location and I'll work it out from where you're standing. Or tell me which place you're next to.", ids: [], needs: "location", chips: start };

  /** The time somebody has, in minutes: "two and a half hours", "half a day". */
  function minutesIn(t: string): number {
    if (/\bhalf (an )?hour\b/.test(t)) return 30;
    const n = t.match(/\b(\d+|an?|one|two|three|four|five|six|seven|eight|couple|few) (?:of )?(and a half )?(minutes?|mins?|hours?|hrs?)( and a half)?\b/) ?? t.match(/\b(\d+)()(minutes?|mins?|hours?|hrs?)\b/);
    if (n) {
      const amount = (NUMBERS[n[1]] ?? (Number(n[1]) || 1)) + (n[2] || n[4] ? 0.5 : 0);
      return Math.min(720, amount * (/^h/.test(n[3]) ? 60 : 1));
    }
    if (/\bhalf (a )?day\b|\b(morning|afternoon|evening)\b/.test(t)) return 240;
    return /\bday\b/.test(t) || driving ? 480 : 60;
  }

  function plan(t: string, asked: string, spots: TourPlace[], here: TourPlace | undefined, me: Spot | null, parts: readonly string[]): TourAnswer {
    const minutes = minutesIn(t);
    const stay = driving ? 35 : 10;
    const at = week.size ? clock() : null;
    const said = at && dayAsked(t, at);
    const day: Asked = said ? eventDay(said, at) : { days: 0, label: "today" };
    const shut = (p: TourPlace) => !!at && week.has(p.id) && !timesOn(week.get(p.id)!, at, day.evening ? day : { days: day.days, label: "" });
    const around = parts.length ? places.filter((p) => parts.some((z) => inside(z).includes(p))) : places;
    // A car park isn't a stop on a walk, and nor is a concert that starts in four hours.
    const worth = around.filter((p) => p.kind !== "help" && !isStall(p) && (!events.includes(p) || dropIn(week.get(p.id)!, at!, day.days)));
    const inArea = worth.length > 1 ? worth : around;
    // "Past the glass" goes from stall to stall.
    const theme = [inArea, around.filter(isStall)].map((from) => look(asked, from)).find((x) => x && x.pool.length > 1);
    const pool = theme?.pool ?? inArea;
    // Add the closest stop to the last one until travel plus time at each stop fills the time.
    const route = (from: readonly TourPlace[]) => {
      const first = spots[0] ?? (here && from.includes(here) ? here : undefined) ?? (me ? near(me, from)[0] : from[0]);
      const stops = [first];
      let used = stay;
      const left = from.filter((p) => p !== first);
      while (left.length && stops.length < 10) {
        const next = near(stops.at(-1)!, left)[0];
        const cost = trip(stops.at(-1)!, next).minutes + stay;
        if (used + cost > minutes && stops.length > 1) break;
        used += cost;
        stops.push(next);
        left.splice(left.indexOf(next), 1);
      }
      return stops;
    };
    let stops = route(pool);
    // Somewhere that's shut all day isn't worth the trip, unless they asked for it by name.
    const skipped = stops.filter((p) => shut(p) && p !== spots[0]);
    const open = pool.filter((p) => !shut(p));
    if (skipped.length && open.length > 1) stops = route(open);
    else skipped.length = 0;
    const ordered = orderStops(stops, [stops[0].lng, stops[0].lat]);
    if (ordered.length < 2) return about(ordered[0]);
    const note = skipped.length
      ? ` I left out ${skipped.length > 2 ? `${skipped.length} places that are` : `${join(skipped.map((p) => p.name))}, which ${skipped.length > 1 ? "are" : "is"}`} closed ${day.label}.`
      : spots[0] && shut(spots[0])
        ? ` ${spots[0].name} is closed ${day.label}, though.`
        : "";
    return {
      text: `Here's a ${driving ? "drive" : "walk"} for ${minutes === 480 ? "a day" : `about ${sayMinutes(minutes)}`}, ${ordered.length} stops: ${join(ordered.map((p) => p.name))}.${note} Say "next stop" when you're ready to move on.`,
      ids: ordered.map((p) => p.id),
      route: true,
      plan: true,
      chips: ["Next stop", driving ? (minutes > 240 ? "Make it half a day" : "Make it a whole day") : minutes > 30 ? "Make it 30 minutes" : "Make it an hour", ...(places.some((p) => p.kind === "food") ? ["Where can I eat?"] : [])],
    };
  }

  // ---------- Following a route: the owner's tour, or one planned a moment ago ----------

  const stopOf = (route: readonly string[], i: number) => byId.get(route[i])!;
  /** From one stop to the next. On a driving tour that's by car, however close they are. */
  const leg = (from: Spot, to: Spot) => {
    if (!tour.length || !driving) return trip(from, to);
    const minutes = driveMinutes(flatM(from, to));
    return { minutes, time: `about ${sayMinutes(minutes)}`, how: "by car" };
  };
  const isTour = (route: readonly string[]) => tour.length > 0 && route.join() === tour.join();
  const noun = (route: readonly string[]) => (isTour(route) ? "tour" : driving ? "drive" : "walk");

  /** Moves them to stop `i`. `from` is where they're coming from, or nothing if they're standing there. */
  function stopAt(route: readonly string[], i: number, from?: Spot | null): TourAnswer {
    const p = stopOf(route, i);
    const last = i === route.length - 1;
    return {
      text: `Stop ${i + 1} of ${route.length}${from && from !== p ? `, ${leg(from, p).time} ${leg(from, p).how}` : ""}: ${p.name}. ${p.line}${openLine(p)}${last ? " That's the last stop." : ""}`,
      ids: [p.id],
      walk: [...route],
      stop: i,
      chips: [last ? PLAN : "Next stop", "What's nearby?"],
    };
  }
  function startTour(): TourAnswer {
    const first = byId.get(tour[0])!;
    return {
      text: `The tour has ${tour.length} stops. Stop 1 is ${first.name}${whereIs(first)}. ${first.line}${openLine(first)} Say "next stop" to move on, or turn on Hands-free and I'll speak up as you reach each one.`,
      ids: [...tour],
      route: true,
      plan: true,
      chips: ["Next stop", "What are the stops?", ...(places.some((p) => p.kind === "food") ? ["Where can I eat?"] : [])],
    };
  }
  /** What's on the route and how long it is, without setting off. */
  function allStops(route: readonly string[]): TourAnswer {
    const names = route.map((id) => byId.get(id)!.name);
    const minutes = route.slice(1).reduce((n, _, i) => n + leg(stopOf(route, i), stopOf(route, i + 1)).minutes, 0);
    return {
      text: `The ${noun(route)} has ${route.length} stops, with about ${sayMinutes(minutes)} of ${driving ? "driving" : "walking"} between them: ${names.length > 6 ? `${names.slice(0, 5).join(", ")} and ${names.length - 5} more, ending at ${names.at(-1)}` : join(names)}.`,
      ids: [...route],
      overview: true,
      chips: [PLAN, `Tell me about ${names[0]}`],
    };
  }
  /** "How many stops are left?" and "how far is the next one?" */
  function progress(route: readonly string[], i: number, me: Spot | null): TourAnswer {
    const p = stopOf(route, i);
    const left = route.length - 1 - i;
    const next = left ? stopOf(route, i + 1) : undefined;
    // Between two stops there's no telling whether they're coming or going, so say how far both are.
    const between = me && flatM(me, p) > (driving ? 400 : 120) ? me : null;
    const far = (to: TourPlace) => (between ? `, ${leg(between, to).time} ${leg(between, to).how} from here` : to === p ? "" : `, ${leg(p, to).time} ${leg(p, to).how}`);
    return {
      text: `You're on stop ${i + 1} of ${route.length}, ${p.name}${far(p)}. ${next ? `${left} to go. Next is ${next.name}${far(next)}.` : "It's the last one."}`,
      ids: [p.id],
      stop: i,
      chips: [next ? "Next stop" : PLAN, "What's nearby?"],
    };
  }
  function handsFree(t: string, route: readonly string[], i: number, ctx: TourContext, me: Spot | null): TourAnswer {
    const chips = i < route.length - 1 ? ["Next stop"] : start;
    if (/\b(off|stop|end|no|not|disable|cancel|quit)\b/.test(t)) return { text: `Hands-free is off.${chips[0] === "Next stop" ? ' Say "next stop" to move on.' : ""}`, ids: [], handsFree: false, chips };
    if (!route.length) return { text: `Hands-free works along a route, so ask me to plan a ${driving ? "drive" : "walk"} first.`, ids: [], chips: start };
    if (i >= route.length - 1) return { text: "This is the last stop, so there's nothing left to reach.", ids: [], chips };
    if (!ctx.me) return { text: "Share your location and I'll tell you about each stop as you reach it.", ids: [], needs: "location", otherwise: 'Say "next stop" as you go instead.', chips };
    if (!me) return { text: `You're a long way from ${town}, so there's nothing to reach from there. Say "next stop" to look through the stops.`, ids: [], chips };
    const next = stopOf(route, i + 1);
    return {
      text: `Hands-free is on. Keep this page open and I'll tell you about each stop as you reach it. Next is ${next.name}, ${leg(me, next).time} ${leg(me, next).how}.`,
      ids: [],
      handsFree: true,
      walk: [...route],
      stop: i,
      chips: ["Next stop", "Turn off hands-free"],
    };
  }

  /** Anything about the route itself. Null if the question isn't. */
  function follow(t: string, asked: string, spots: TourPlace[], ctx: TourContext, me: Spot | null): TourAnswer | null {
    const going = !!ctx.walk?.length;
    const route = going ? ctx.walk! : tour;
    const i = going ? (ctx.stop ?? route.indexOf(ctx.at ?? "")) : -1;
    const own = /\b(tour|route|trail)\b/.test(t);

    if (/\bhands ?free\b|\b(tell|let|remind|talk to|speak to|speak up|speak) (me |us )?(know )?when (i|we|im|were)\b.*\b(there|arrive|near|close|reach|stop)\b/.test(t)) return handsFree(t, route, i, ctx, me);
    const back = /\b(previous|go back)\b/.test(t);
    const on = (/\b(next|keep going|carry on|move on|skip|continue|resume)\b/.test(t) && !/\bnext to\b/.test(t)) || (i >= 0 && /^(so )?(where (to )?now|what now|now what|where do (we|i) go( now)?|where to)$/.test(t));
    if (!route.length) return (back || on) && t.split(" ").length < 4 ? { text: `Ask me to plan a ${driving ? "drive" : "walk"} first, then say "next stop" to move along it.`, ids: [], chips: start } : null;

    // Even where a place is also called "the start".
    if (tour.length && /^(start|begin) (the |this |your |our )?(tour|route|trail|walk|drive|ride|trip)( (now|please|again|over))*$/.test(t)) return startTour();
    if (i >= 0 && /\b(end|stop|quit|cancel|finish|leave|clear|exit) (the |this |my |our )?(tour|walk|drive|route|trip|ride)\b/.test(t)) {
      return { text: tour.length ? 'OK, that\'s the tour stopped. Say "start the tour" to begin again.' : "OK, I've cleared that route.", ids: [], walk: tour, stop: -1, handsFree: false, chips: start };
    }
    if (own && !spots.length && /\b(what time|when|tickets?|costs?|prices?|how much|book|booking|reserve)\b/.test(t)) {
      return { text: `I know the stops, not the times or prices.${map.owner ? ` ${map.owner.name} can tell you those.` : ""}`, ids: [], chips: start };
    }
    if (tour.length && !spots.length && /\bwhere\b.*\b(starts?|begins?|ends?|finish(es)?)\b/.test(t)) {
      const [first, last] = [stopOf(tour, 0), stopOf(tour, tour.length - 1)];
      return { text: `The tour starts at ${first.name}${whereIs(first)}, and ends at ${last.name}${whereIs(last)}.`, ids: [first.id, last.id], chips: [PLAN, `${Go} me to ${first.name}`] };
    }
    // "How many stops are left?", "how far is the next stop?", "are we nearly there?"
    if (
      !spots.length &&
      (i >= 0 || /\bstops?\b/.test(t)) &&
      /\bhow (many|much|far|long)\b.*\b(left|to go|remaining|longer|further|farther|next (stop|one))\b|\bstops? (left|to go|remaining)\b|^what( is)? (left|remaining)\b|\b(what|which) stop (is this|am i|are we)\b|\bwhere (are we|am i) up to\b|\bare we (nearly |almost )?(there|done|finished)\b/.test(t)
    ) {
      return i >= 0 ? progress(route, i, me) : allStops(route);
    }
    /** "A museum tour" and "which museums are on the route" are about museums. */
    const themed = !!look(asked.replace(/\b(start|tour|route|trail|stops?)\b/g, " "), places);
    if (!spots.length && !themed && (/\b(what|which|list|show|name|tell|see|all|many)\b.*\bstops\b/.test(t) || (own && /^(what|show|see|describe|tell|how (long|far|many)|where)\b/.test(t)))) return allStops(route);
    if (i >= 0 && ctx.at === route[i] && /\b(repeat|say (that|it|this) again|come again|pardon|what did you say|one more time)\b/.test(t)) return stopAt(route, i);

    const no = t.match(STOP_NO);
    if (no) {
      const k = no[1] ? (NUMBERS[no[1]] ?? Number(no[1])) - 1 : NTH.includes(no[2]) ? NTH.indexOf(no[2]) : route.length - 1;
      if (k < 0 || k >= route.length) return { text: `The ${noun(route)} has ${route.length} stops, so there's no stop ${k + 1}.`, ids: [], chips: start };
      // Everything else about it ("how far is stop 5?") has already been turned into a question about the place.
      return stopAt(route, k, HERE_NOW.test(t.replace(STOP_NO, " ").trim()) ? null : (me ?? (i >= 0 ? stopOf(route, i) : null)));
    }
    const named = spots.length ? route.indexOf(spots[0].id) : -1;
    if (HERE_NOW.test(asked) && /\b(im|am|were|are|weve|ive|got|at|reached|arrived|here|there)\b/.test(asked)) {
      const k = spots.length ? named : /\b(here|arrived|there)\b/.test(asked) ? i : -1;
      if (k >= 0) return stopAt(route, k);
    }
    if (named >= 0 && /\b(skip|jump)( \w+)? to\b/.test(t)) return stopAt(route, named, me ?? (i >= 0 ? stopOf(route, i) : null));

    if ((back || on) && (!spots.length || /\bnext (stop|one)\b|\bskip\b/.test(t))) {
      // Standing at the next stop already and they say "next", or "skip" it by name: they mean the one after.
      const now = on && named === i + 1 ? named : (me && on && i >= 0 && reached(route.map((id) => byId.get(id)!), i, me, 0, driving)) || i;
      const k = Math.max(-1, now + (back ? -1 : 1));
      if (k < 0) return { text: "This is the first stop.", ids: [route[0]], walk: [...route], stop: 0, chips: ["Next stop"] };
      if (k < route.length) return stopAt(route, k, me ?? (now >= 0 ? stopOf(route, now) : null));
      return { text: `That was the last stop. ${tour.length ? "Ask me anything else, or start again from the top." : "Want another one?"}`, ids: [], walk: tour, stop: -1, handsFree: false, chips: start };
    }

    if (spots.length || /\b(minutes?|mins?|hours?|hrs?|day|morning|afternoon|evening)\b/.test(t)) return null;
    const begins =
      /^(start|begin|go|ready|lets (start|begin|go)|let go|(im|were|we are|i am) ready)( (now|please|it|again|over|here))*$|\b(start|begin) (over|again)\b|\brestart\b|\bfrom the (start|beginning|top)\b/.test(t) ||
      /\b(start|begin|take|do|follow|join|run|play) (me on |us on )?(the |this |your |our )?(tour|route|trail|walk|drive|ride|trip)\b/.test(t);
    if (!tour.length) return begins && going ? stopAt(route, 0) : null;
    return begins || (own && !themed) ? startTour() : null;
  }

  /** The visitor has moved, in hands-free mode. What to say if that brought them to a stop. */
  function arrive(ctx: TourContext, accuracyM = 0): TourAnswer | null {
    const route = ctx.walk ?? [];
    const i = ctx.me ? reached(route.map((id) => byId.get(id)!), ctx.stop ?? -1, ctx.me, accuracyM, driving) : null;
    if (i === null) return null;
    const a = stopAt(route, i);
    if (i === route.length - 1) return { ...a, handsFree: false };
    const [p, next] = [stopOf(route, i), stopOf(route, i + 1)];
    return { ...a, text: `${a.text} Next is ${next.name}, ${leg(p, next).time} ${leg(p, next).how}.`, chips: ["Next stop", "Turn off hands-free"] };
  }

  /** Back on the route after the page was closed or reloaded. Null if what was saved doesn't fit this map. */
  function resume(walk: unknown, stop: unknown): TourAnswer | null {
    if (!Array.isArray(walk) || walk.length < 2 || !walk.every((id) => byId.has(id)) || !Number.isInteger(stop)) return null;
    const p = byId.get(walk[stop as number]);
    if (!p) return null;
    const last = stop === walk.length - 1;
    return {
      text: `Welcome back. You were at stop ${(stop as number) + 1} of ${walk.length}, ${p.name}.${last ? "" : ' Say "next stop" to carry on.'}`,
      ids: [p.id],
      walk,
      stop: stop as number,
      chips: [last ? PLAN : "Next stop", "What are the stops?"],
    };
  }

  /** "When does the museum open?" and "what's open on Sunday?" Null if it isn't about opening times after all. */
  function askedHours(t: string, asked: string, spots: TourPlace[], here: TourPlace | undefined, from: Spot, area: string | undefined): TourAnswer | null {
    const whole = /^(whats|what|which|where|any|anything|anywhere|somewhere|show|is any(thing|where)?)\b/.test(t) && !/^what (time|are the (hours|opening))\b/.test(t);
    const p = spots[0] ?? (!whole && (/\b(it|this|here|there|they)\b/.test(t) || t.split(" ").length < 4) ? here : undefined);
    const at = week.size ? clock() : null;
    const day = at && (timeAsked(asked, at) ?? dayAsked(t, at));
    if (p) {
      if (!at || !week.has(p.id)) return { ...about(p), text: `I don't have opening times for ${p.name}.${p.link ? " The link below should have them." : ""}${openLine(p)}` };
      const w = week.get(p.id)!;
      if (isEvent(w)) return eventTimes(p, at, day && eventDay(day, at), t);
      const now = sayNow(w, at);
      const times = day ? timesOn(w, at, day) : "";
      const then = !day || day.label === "today" || now.startsWith("Open all") ? `${now[0].toLowerCase()}${now.slice(1)}` : times ? `usually open ${day.label}, ${times}.` : `${day.minute === undefined && (day.before || day.after) ? "not open" : "closed"} ${day.label}.`;
      return { ...about(p), text: `${p.name}: ${then}${now.startsWith("Open all") ? "" : ` ${sayWeek(w)}`}${holidayNote([w], at, day?.days)}` };
    }
    if (!/\b(what|whats|which|where|any|anywhere|anything|somewhere|still|now)\b/.test(t)) return null;
    const topic = look(asked, places);
    // "Any place open late?" may still be answered by a place that says so.
    if (!at) return topic?.subject || index.search(asked, { limit: 1, minCoverage: 0.5 }).length ? null : { text: "I don't have opening times for this map yet.", ids: [], chips: start };
    const known = inside(area).filter((x) => week.has(x.id) && (!topic?.pool.length || topic.pool.includes(x)));
    const hours = (x: TourPlace) => {
      const w = week.get(x.id)!;
      return day ? timesOn(w, at, day) : openFor(w, at);
    };
    const open = near(from, known.filter(hours));
    const what = topic?.pool.length ? topic.many : "places";
    const within = area ? ` ${inZone(area)}` : "";
    if (!known.length) return { text: `I don't have opening times for any ${what}${within}.`, ids: [], chips: start };
    if (!open.length) return { text: `None of the ${known.length > 1 ? `${known.length} ` : ""}${what}${within} I have opening times for is open ${day?.label ?? "right now"}.`, ids: [], chips: start };
    const found = open.slice(0, 4);
    return {
      text: `${found.some((x) => events.includes(x)) ? "Open" : "Usually open"} ${day?.label ?? "now"}: ${join(found.map((x) => (day ? `${x.name} (${hours(x)})` : `${x.name} ${hours(x)}`)))}.${open.length > 4 ? ` ${open.length - 4} more ${open.length > 5 ? "are" : "is"} open too.` : ""}${holidayNote(open.map((x) => week.get(x.id)!), at, day?.days)}`,
      ids: found.map((x) => x.id),
      chips: [`Tell me about ${found[0].name}`, `${Go} me to ${found[0].name}`, PLAN],
    };
  }

  // ---------- What's on: a festival's concerts, classes and markets, each with its own dates ----------

  const upper = (s: string) => s && s[0].toUpperCase() + s.slice(1);
  /** Weeks before a festival, "Saturday" means the festival's Saturday. */
  function eventDay(day: Asked, at: Clock): Asked {
    const name = day.label.match(/\b\w+day\b(?<!today)/)?.[0];
    const busy = (days: number) => events.some((p) => startOn(week.get(p.id)!, at, days) !== null);
    if (!name || busy(day.days)) return day;
    const part = day.label.match(/\b(morning|afternoon|evening)\b/)?.[0];
    for (let days = day.days + 7; days < 300; days += 7) {
      if (busy(days)) return { ...day, days, label: part ? `on the ${part} of ${sayDay(at, days)}` : day.label.replace(name, sayDay(at, days)) };
    }
    return day;
  }
  /** "Classic Car Show, on Ocean Drive: on now, until 3 pm. Then tomorrow, 10 am to 3 pm." */
  function eventTimes(p: TourPlace, at: Clock, day: Asked | null, t: string): TourAnswer {
    const w = week.get(p.id)!;
    const dates = sayDates(w, at);
    const now = sayNow(w, at);
    const times = day ? timesOn(w, at, day) : "";
    const then = sayDates(w, at, 1);
    const say = !dates
      ? now || "I don't know when it's on."
      : day && day.label !== "today"
        ? times
          ? `${day.label}, ${times}.`
          : `not ${day.label}. ${upper(dates)}`
        : isOn(p, at)
          ? `${now}${then && ` Then ${then}`}`
          : /^(is|are|has|have|did|was|were)\b|\bstill\b|\bnow\b/.test(t)
            ? `not right now. ${upper(dates)}`
            : dates;
    return { ...about(p), text: `${p.name}${whereIs(p)}: ${/^[A-Z][a-z]+day\b/.test(say) && !say.startsWith("Today") ? say : say[0].toLowerCase() + say.slice(1)}` };
  }

  /** "What's on now?", "any classes on Saturday evening?", "what's next?", "when is it?" Null if the question isn't about that. */
  function whatsOn(t: string, asked: string, found: Mention[], here: TourPlace | undefined, following: boolean): TourAnswer | null {
    if (!events.length) return null;
    const at = clock();
    const named = found.find((m) => !m.area)?.p ?? here;
    const isEv = !!named && events.includes(named);
    // Somewhere things happen, like a stage: its own pin, or the address of what's on there.
    const zone = [...zones.keys()].find((z) => found.some((m) => m.area === z) || (!!named && namesOf(named).some((n) => bare(n) === bare(z))));
    const venue = zone && inside(zone).some((p) => events.includes(p)) ? zone : undefined;
    // "What's on Ocean Drive?" is about the street.
    const street = found.some((m) => STREET.test(m.area ?? "") && /\bon( the)?$/.test(` ${t} `.slice(0, m.at)));

    const weekend = /\bweekend\b/.test(t);
    const said = timeAsked(asked, at) ?? dayAsked(weekend && at.day > 0 && at.day < 6 ? `${t} saturday` : weekend ? `${t} today` : t, at);
    let day = said && eventDay(said, at);
    /** A festival, rather than a town with the odd event. "What time does it open?" is then about the whole thing. */
    const fair = events.length * 2 >= week.size;
    const whole = !named && !venue && fair && /\b(it|this|everything|festival|fair|event|weekend)\b/.test(t);
    const programme = /\b(schedule|programme|program|line ?up|timetable|agenda)\b/.test(t);
    const on =
      !street &&
      (programme ||
        /\b(whats?|what is|whos?|who is|anything|something|anyone) (else )?(all )?(on|happening|going on|playing|performing)\b/.test(t) ||
        (/^(whats?|which|any|are there|is there)\b/.test(t) && /\b(now|right now|at the moment|currently)$/.test(t) && !/\b(open|closed?)\b/.test(t)));
    const next =
      !following &&
      !/\bnext (to|year|time)\b/.test(t) &&
      /\b(whats?|what is|which|whos?|who is|whens?|when is|when are|anything|show me)\b.*\b(next|later|soon|coming up|upcoming)\b|^(up next|next up|coming up)$/.test(t);
    const when =
      /\b(whens?|what time|what days?|which days?|what are the (dates|days|times|hours)|how long (is|does|do|will|are)\b.*\b(on|open|lasts?|runs?|go on))\b/.test(t) ||
      (whole && /^(is|has|did|does|will)\b.*\b(on|open|started?|starts|begun|begins?|over|finished|finish|ended|ends?|still)\b/.test(t));
    const aDay = !!day && ((/^(whats?|which|whos?|any|anything|something|show|list|are there|is there)\b/.test(t) && !/\b(open|opens|closed?|closes|shut|weather|forecast)\b/.test(t)) || (when && whole));
    const all = on || next || aDay;

    if (isEv && !(venue && all)) {
      const yesNo = /^(is|are|has|have|did|does|will|was)\b/.test(t) && (!!day || /\b(on|now|yet)$/.test(t)); // "is the parade tomorrow?"
      const start = /\b(starts?|started|begins?|begun|ends?|ended|finish(es|ed)?|over|still|playing)\b/.test(t) && !/^where\b/.test(t);
      return all || when || yesNo || start ? eventTimes(named, at, day, t) : null;
    }
    if (named && !venue) return null;

    // "Any classes on Saturday?" is about classes, and "who's playing?" about the bands. "Is there parking on Saturday?" isn't about what's on.
    const band = /\b(whos?|who is|anyone|which|what) (bands? |acts? |artists? |singers? )?(is |are )?(playing|plays?|performing|performs?|on stage)\b/.test(t);
    const subject = band ? "live music" : asked.replace(/\b(show|shows)$/, " ").trim();
    const topic = look(subject, places) ?? (band ? look(asked, places) : null);
    const there = venue ? inside(venue).filter((p) => p !== named) : places;
    const chosen = there.filter((p) => events.includes(p) && (!topic || topic.pool.includes(p)));
    const pool = chosen.length || !band ? chosen : there.filter((p) => events.includes(p));

    // "When is it?", "what time does the festival start?", "show me the schedule"
    const dates = when && !all && !venue && !/\b(tour|route|trail|stops?)\b/.test(t);
    if (dates && topic && pool.length) return listOf(topic, pool);
    if ((dates && !topic && (whole || /\b(show|starts?|begins?|ends?|finish|dates|days|times)\b/.test(t)) && (fair || !/\b(open|opens|close|closes)\b/.test(t))) || (programme && !day && !venue && !topic)) {
      const busy = Array.from({ length: 330 }, (_, i) => i - 30).filter((d) => events.some((p) => startOn(week.get(p.id)!, at, d) !== null));
      const [first, last] = [busy[0], busy.at(-1)!];
      const coming = soon(events, at)[0];
      if (!coming && !(last >= 0)) return { text: ALL_OVER, ids: [], chips: start };
      const span = first <= 0 ? `It's on until ${last > 0 ? sayDay(at, last) : "the end of today"}.` : first === last ? `It's on ${sayDay(at, first)}.` : `It runs from ${sayDay(at, first)} to ${sayDay(at, last)}.`;
      const ahead = busy.filter((d) => d >= 0);
      const nameOf = (d: number) => (d === 0 ? "today" : d === 1 ? "tomorrow" : sayDay(at, d).split(",")[0]);
      if (programme && ahead.length > 1) {
        const counts = ahead.slice(0, 4).map((d, i) => {
          const n = events.filter((p) => timesOn(week.get(p.id)!, at, { days: d, label: "", ...(d ? {} : { after: at.minute }) })).length;
          return `${i ? nameOf(d) : upper(nameOf(d))} ${i ? n : `has ${n} ${n === 1 ? "thing" : "things"} on`}`;
        });
        return { text: `${span} ${join(counts)}. Which day would you like?`, ids: events.map((p) => p.id), overview: true, chips: ahead.slice(0, 3).map((d) => `What's on ${nameOf(d)}?`) };
      }
      // "What time does it finish?" on the day itself is about today.
      const latest = first <= 0 && /\b(ends?|finish(es)?|close|closes|over|until|till?)\b/.test(t) ? events.filter((p) => endOn(week.get(p.id)!, at, 0) !== null).sort((a, b) => endOn(week.get(b.id)!, at, 0)! - endOn(week.get(a.id)!, at, 0)!)[0] : undefined;
      if (!programme) {
        return {
          text: `${span}${latest ? ` Today's last one is ${latest.name}, ${timesOn(week.get(latest.id)!, at, { days: 0, label: "" })}.` : !coming ? "" : first > 0 ? ` First up is ${coming.p.name}, at ${sayTime(coming.minute)}.` : ` Next is ${coming.p.name}, ${sayStart(at, coming)}.`}`,
          ids: latest ? [latest.id] : coming ? [coming.p.id] : [],
          chips: first > 0 ? ["Show me the schedule", `What's on ${nameOf(first)}?`, `Tell me about ${coming.p.name}`] : ["What's on now?", "What's next?", "Show me the schedule"],
        };
      }
      // Only one day to go: the schedule is that day.
      day = { days: ahead[0], label: ahead[0] === 0 ? "today" : ahead[0] === 1 ? "tomorrow" : `on ${sayDay(at, ahead[0])}`, ...(ahead[0] ? {} : { after: at.minute }) };
    }
    if (!all || !pool.length) return null;
    const like = topic ? " like that" : "";
    const where = !venue ? "" : named && !isEv ? ` at ${named.name.replace(/^The\b/, "the")}` : ` ${inZone(venue)}`;
    const coming = soon(pool, at);
    /** The first of what's coming, and anything that starts at the same time. */
    const together = (list: ({ p: TourPlace } & Start)[]) => list.filter((x) => x.days === list[0].days && x.minute === list[0].minute);
    const sayNext = (list: typeof coming) => `${join(together(list).map((x) => x.p.name))}, ${sayStart(at, list[0])}`;
    const now = pool.filter((p) => isOn(p, at)).sort((a, b) => (startOn(week.get(b.id)!, at, 0) ?? 0) - (startOn(week.get(a.id)!, at, 0) ?? 0)); // what has just begun first
    const tell = (p: TourPlace) => [`Tell me about ${p.name}`, `${Go} me to ${p.name}`];
    const stillOn = (list: TourPlace[]) => `Still on: ${join(list.map((p) => `${p.name} (${openFor(week.get(p.id)!, at)})`))}.`;
    /** The last class is over. Is there anything else, or was that the festival? */
    const nothingLeft = (): TourAnswer => {
      const left = soon(events, at);
      const still = events.filter((p) => isOn(p, at));
      if (!left.length && !still.length) return { text: ALL_OVER, ids: [], chips: start };
      const show = left.length ? together(left).map((x) => x.p) : still;
      return { text: `There's nothing else${like}${where} to come. ${left.length ? `Next ${show.length > 1 ? "are" : "is"} ${sayNext(left)}.` : stillOn(still)}`, ids: show.map((p) => p.id), chips: ["What's on now?", ...tell(show[0])] };
    };

    if (next && !day) {
      if (!coming.length && !now.length) return nothingLeft();
      if (!coming.length) return { text: `Nothing else${like} starts after this${where}. ${stillOn(now)}`, ids: now.map((p) => p.id), chips: start };
      const group = together(coming);
      const rest = coming.slice(group.length, group.length + 3).filter((x) => x.days === coming[0].days);
      return {
        text: `Next${where} ${group.length > 1 ? "are" : "is"} ${sayNext(coming)}.${rest.length ? ` Then ${join(rest.map((x) => `${x.p.name} at ${sayTime(x.minute)}`))}.` : ""}`,
        ids: [...group, ...rest].map((x) => x.p.id),
        chips: ["What's on now?", ...tell(coming[0].p)],
      };
    }

    const rows = day
      ? pool
          .map((p) => ({ p, times: timesOn(week.get(p.id)!, at, day), from: startOn(week.get(p.id)!, at, day.days) ?? 0 }))
          .filter((r) => r.times)
          .sort((a, b) => a.from - b.from)
      : now.map((p) => ({ p, times: openFor(week.get(p.id)!, at) }));
    const label = day?.label.replace(/\bpast\b/, "after") ?? "right now";
    if (!rows.length) {
      if (!coming.length && !now.length) return nothingLeft();
      const lastDay = !topic && !venue && now.length && !coming.length ? " Today is the last day." : "";
      return {
        text: `There's nothing${like}${where} ${label}.${lastDay}${coming.length ? ` Next ${together(coming).length > 1 ? "are" : "is"} ${sayNext(coming)}.` : ""}`,
        ids: coming.length ? together(coming).map((x) => x.p.id) : [],
        chips: coming.length ? [...(coming[0].days ? [`What's on ${sayDay(at, coming[0].days).split(",")[0]}?`] : []), ...tell(coming[0].p)] : start,
      };
    }
    const shown = rows.slice(0, rows.length > 6 ? 5 : 6);
    const more = rows.length - shown.length;
    /** A long day is easier in halves. */
    const halves = (["afternoon", "evening"] as const).filter((part) => {
      const time = part === "evening" ? { after: 1140, evening: true } : { after: 720, before: 1080 };
      return day && more && !/morning|afternoon|evening/.test(day.label) && day.minute === undefined && !(part === "afternoon" && day.label === "today" && at.minute >= 720) && pool.some((p) => timesOn(week.get(p.id)!, at, { days: day.days, label: "", ...time }));
    });
    const dayName = day ? (day.label === "today" ? "this" : day.label === "tomorrow" ? "tomorrow" : sayDay(at, day.days).split(",")[0]) : "";
    const sunday = weekend && day ? pool.filter((p) => startOn(week.get(p.id)!, at, day.days + 1) !== null).length : 0;
    return {
      text: `${day ? upper(label) : "On now"}${where}: ${join([...shown.map((r) => `${r.p.name} (${r.times})`), ...(more ? [`${more} more`] : [])])}.${sunday ? ` Sunday has ${sunday} more.` : ""}`,
      ids: shown.map((r) => r.p.id),
      chips: [...(sunday ? ["What's on Sunday?"] : []), ...halves.map((part) => `What's on ${dayName} ${part}?`), ...(day ? [] : ["What's next?"]), ...tell(shown[0].p)].slice(0, 3),
    };
  }

  // ---------- What the owner says about everything else: pets, refunds, what to bring ----------

  const ownAnswer = ownAnswers(map.answers ?? []);
  /** After one of the owner's answers: the questions they start with, then the others they've answered. */
  function askNext(say: string): string[] {
    const list = map.answers ?? [];
    const i = list.findIndex((a) => a.say === say);
    const done = new Set(list[i]?.ask.map(normalize));
    const others = [...list.slice(i + 1), ...list.slice(0, Math.max(0, i))].map((a) => a.ask[0]).filter((q) => q.endsWith("?") && q.length < 45);
    return [...new Set([...start, ...others])].filter((q) => !done.has(normalize(q))).slice(0, 3);
  }
  function fromOwner(t: string, asked: string, spots: TourPlace[], pointedAt: TourPlace | undefined): TourAnswer | null {
    const p = spots[0] ?? pointedAt;
    const known = p && ` ${root([...p.tags, p.line].join(" "))} `;
    const words = askWords(t);
    if (pointedAt && !words.length) return null; // "where is it?"
    const besides = askWords(asked); // what's left without the names: "a driveway at the hotel" is about the driveway
    const still = WHO_DRIVES.test(t) ? besides : askWords(asked.replace(spots.length ? MOVING : PASSING, " ")); // and without "drive down"
    const byName = (about: string[]) => !!p && namesOf(p).some((n) => askWords(n).every((w) => about.includes(w)));
    const wholeThing = words.some((w) => THING.has(w)); // "how much is the tour?", whatever is on screen
    const said = t.split(" ").map((w) => ({ w, about: askWords(w)[0] }));
    /** "The car show" is a show, not a car. */
    const other = (about: string[]) => said.some((x, i) => !about.includes(x.about ?? "") && about.includes(said[i - 1]?.about ?? "") && kinds.some((k) => k.re.test(x.w)));
    const own = ownAnswer(t, ({ about, more, less, turned, exact }) => {
      if (pointedAt && about.includes("direction")) return true; // "how do I get there?"
      if (exact) return false;
      if (other(about)) return true;
      if (less && spots.length && !besides.length) return true; // "what about the beach?" isn't "can I drink on the beach?"
      // "What's on Ocean Drive?" isn't "who can drive?", and "who can drive?" isn't "can I drive down Ocean Drive?"
      const shared = about.filter((w) => words.some((x) => same(w, x)));
      if (shared.length && shared.every((w) => IN_NAMES.has(w)) && (less || !shared.some((w) => still.includes(w)))) return true;
      // "Are dogs OK on the beach?" is for the beach to answer, if it can. The price of the tour isn't the price of the museum.
      if (p && !wholeThing && !/\bwhat (if|happens)\b/.test(t) && !byName(about)) {
        if (about.some((w) => (besides.includes(w) && known!.includes(` ${w} `)) || (week.has(p.id) && /^(open|close|start|end|hour)$/.test(w)))) return true;
        if (about.every((w) => EACH.has(w) || WHOLE.has(w)) && (spots.length || about.some((w) => /^(price|free|ticket)$/.test(w)))) return true;
      }
      // No place can answer a question about refunds or pick-ups, even "a hotel pick-up".
      const subject = about.filter((w) => !WHOLE.has(w));
      if (subject.length && !/\b(where|which|somewhere|anywhere)\b/.test(t) && subject.every((w) => !look(w, places)?.pool.length)) return false;
      // "What's free for the kids?" is after places, and so is just "drinks" when the answer is about drinking on the beach.
      if (less && kinds.some((k) => k.re.test(asked))) return true;
      const search = (more || less || (turned && /\b(where|which|somewhere)\b/.test(t))) && !words.includes("price") ? look(asked, places) : null;
      return !!search?.pool.length && !search.lead;
    });
    if (!own) return null;
    if (own.which) return { text: own.say, ids: [], chips: own.which };
    const named = [...new Set(mentions(own.say, true).filter((m) => !m.town && (!m.area || namesOf(m.p).some((n) => bare(n) === bare(m.area!)))).map((m) => m.p))];
    const show = named.length ? named : /\bwhere\b/.test(t) ? near(p ?? centre, look(asked, places)?.pool ?? []) : [];
    const shown = show.slice(0, named.length ? places.length : 4);
    return { text: own.say, ids: shown.map((x) => x.id), overview: shown.length > 4, chips: show.length ? [`${Go} me to ${show[0].name}`, `Tell me about ${show[0].name}`] : askNext(own.say) };
  }

  /** Somebody's hurt, or a child has gone missing: who to tell first, then the nearest help on the map. */
  function inTrouble(asked: string, from: Spot | null | undefined): TourAnswer | null {
    const missing = MISSING.test(asked);
    if (!missing && !HURT.test(asked)) return null;
    const aid = (re: RegExp) => places.filter((p) => p.kind === "help" && re.test(normalize([p.name, ...(p.says ?? []), ...p.tags].join(" "))));
    const medical = aid(/\b(first aid|medical|medic|doctor|nurse|lifeguards?)\b/);
    const staff = aid(/\b(information|info|help desk|visitor cent(er|re)|police|security|lost and found)\b/);
    const to = near(from ?? centre, missing ? (staff.length ? staff : medical) : medical.length ? medical : staff)[0];
    return {
      text: `${missing ? "Tell the nearest member of staff or a police officer straight away." : "If it's an emergency, call the emergency services first."}${to ? ` The nearest help on this map is ${to.name}${whereIs(to)}${from ? `, ${trip(from, to).time} ${trip(from, to).how}` : ""}.` : ""}`,
      ids: to ? [to.id] : [],
      chips: to ? [`${Go} me to ${to.name}`] : [],
    };
  }

  function answer(question: string, ctx: TourContext = {}): TourAnswer {
    const a = reply(question, ctx);
    const { walk = [], stop = 0 } = nextContext(ctx, a);
    if (!a.chips) return a;
    // What they just asked doesn't need offering again.
    const chips = a.chips.filter((c) => c === "Next stop" || normalize(c) !== normalize(question));
    // Part-way along a route, moving on is always one tap away.
    if (a.handsFree || stop < 0 || stop >= walk.length - 1) return { ...a, chips };
    return { ...a, chips: ["Next stop", ...chips.filter((c) => c !== "Next stop" && c !== PLAN)].slice(0, 3) };
  }

  function reply(question: string, ctx: TourContext): TourAnswer {
    const said = normalize(question.replace(/(\d)\.5\b/g, "$1 and a half"));
    let t = said.replace(/^(?:(?:hi|hey|hello|ok|okay|so|um|please)(?: there| guide)?|good (?:morning|afternoon|evening)) (?=\S)/, "");
    if (/^(stop|pause|quiet|be quiet|hush|silence|shh+|stop talking|shut up|thats enough|enough)( (it|please|now))*$/.test(t)) return { text: "OK.", ids: [], quiet: true, chips: start };
    if (tour.length) t = t.replace(/\b(to|from|at) the (?:start|beginning)(?: of the (?:tour|route|trail|walk|drive))?$/, "$1 the first stop");
    // "How far is stop 5?" is a question about the place that stop 5 is. "Stop 5" and "skip to stop 5" move them along.
    const route = ctx.walk?.length ? ctx.walk : tour;
    const no = route.length ? t.match(STOP_NO) : null;
    if (no && /^(what|which|where|who|how|when|why|is|are|does|do|did|can|tell|describe|show|anything|any|whats)\b/.test(t)) {
      const p = byId.get(route[no[1] ? (NUMBERS[no[1]] ?? Number(no[1])) - 1 : NTH.includes(no[2]) ? NTH.indexOf(no[2]) : route.length - 1]);
      if (p) t = t.replace(STOP_NO, normalize(p.name));
    }
    const here = ctx.at ? byId.get(ctx.at) : undefined;
    const away = !!ctx.me && farAway(ctx.me);
    const me = ctx.me && !away ? ctx.me : null;
    const all = mentions(t);
    const found = all.filter((m) => !m.town);
    const spots = found.filter((m) => !m.area).map((m) => m.p);
    const parts = found.flatMap((m) => m.area ?? []);
    const area = parts[0];
    const before = (m: Mention) => ` ${t} `.slice(0, m.at);
    /** The question with every name taken out, so "South Pointe Park" isn't a question about parks. */
    let asked = ` ${t} `;
    for (const m of [...all].reverse()) asked = `${asked.slice(0, m.at)} ${asked.slice(m.at + m.len + 1)}`;
    const tidy = (x: string) => x.replace(/ +/g, " ").trim();
    asked = tidy(tidy(asked).replace(PARK_THE_CAR, " parking").replace(/\bshow (me|us)\b/g, " "));
    /** "It" or "here" means the place on screen, except in "it's raining". */
    const pointing = !!here && /\b(it|this|here)\b/.test(normalize(question.replace(/\bit['’]?s\b/gi, " ")));

    const hello = tour.length
      ? `This tour has ${tour.length} stops around ${town}. Say "start the tour", or ask me about any place on the map.`
      : stalls.length > places.length / 2
        ? fair().text
        : `${intro}. Ask me ${events.length ? "what's on, where to eat, or how to get somewhere" : `where to eat, what's near somewhere, or for a ${driving ? "day out" : "walk that fits the time you have"}`}.`;
    if (!said || /^(hi|hey|hello|help|help me|good (morning|afternoon|evening))( there| guide)?$/.test(said) || /\bwhat can (you|i (ask|say))\b/.test(t)) return { text: `Hi! ${hello}`, ids: [], chips: start };
    if (/^(thanks?|thank you|cheers|great|perfect|cool|nice|awesome|lovely|brilliant)( (thanks?|thank you|you|that|so|very|much|a|lot|is|it|sounds|good|great|cool|perfect))*$/.test(said)) return { text: "You're welcome. Ask me anything else.", ids: [], chips: start };
    const own = fromOwner(t, asked, spots, pointing || /\bget there\b/.test(t) ? here : undefined);
    if (own) return own;
    if (/\bwho (are you|(made|built|runs|owns) (this|the))\b|\bwhat are you\b/.test(t) && !spots.length) return { text: `${map.owner ? `This map belongs to ${map.owner.name}.` : "I'm the guide on this map."} I only know the ${places.length} places on it.`, ids: [], chips: start };
    const help = inTrouble(asked, spots[0] ?? me ?? here);
    if (help) return help;
    const program = whatsOn(t, asked, found, pointing ? here : undefined, (ctx.stop ?? -1) >= 0);
    if (program) return program;
    const onRoute = follow(t, asked, spots, ctx, me);
    if (onRoute) return onRoute;
    const lost = spots.length ? undefined : [...asked.matchAll(/\b([a-z]+) (?:(?:number|no) )?(\d{1,4}[a-z]?)\b/g)].find((m) => numbered.has(stem(m[1])));
    if (lost) {
      const known = rows.filter((r) => r.word === stem(lost[1])).flatMap((r) => [r.from, r.to]);
      return { text: `I don't have ${lost[1]} ${lost[2]} on this map.${known.length ? ` The numbers I know go from ${Math.min(...known)} to ${Math.max(...known)}.` : ""}`, ids: [], chips: start };
    }
    if (/\b(show|see|list|what are|name) (me |us )?(all|everything|every)\b|\bhow many places\b/.test(t) && !spots.length && !look(asked, places)) {
      const pool = inside(area);
      return { text: `There are ${pool.length} places${area ? ` ${inZone(area)}` : ""}. Tap any pin, or ask me about one.`, ids: pool.map((p) => p.id), overview: true, chips: start };
    }
    if (/\b(areas|neighbou?rhoods|districts|parts of town)\b/.test(asked) && areas.length > 1 && !found.length) {
      return { text: `This map covers ${join(areas)}. Ask me what's in any of them.`, ids: places.map((p) => p.id), overview: true, chips: areas.slice(0, 3).map((a) => `What's in ${a}?`) };
    }
    if (/\b(weather|forecast|temperature)\b|\b(is|will) it (be )?(rain|raining|sunny|hot|cold|windy|warm|snowing)\b/.test(t)) {
      const dry = look("rain", places)?.pool.slice(0, 2) ?? [];
      return { text: `I can't see the weather.${dry.length ? ` If it's wet, try ${join(dry.map((p) => p.name))}.` : ""}`, ids: dry.map((p) => p.id), chips: start };
    }
    // "What do I do if it rains?" isn't a request for sights. "Somewhere for a rainy day" is one for a place.
    if (WET.test(asked) && !/\b(where|somewhere|anywhere|places?|day|days)\b/.test(asked)) {
      const dry = look("rain", places)?.pool.slice(0, 3) ?? [];
      const good = dry.length ? `, but ${join(dry.map((p) => p.name))} ${dry.length > 1 ? "are" : "is"} good when it's wet` : ", and nothing on this map is marked for a rainy day";
      return { text: `I don't know if plans change in the rain${good}.${map.owner ? ` ${map.owner.name} can tell you more.` : ""}`, ids: dry.map((p) => p.id), chips: start };
    }
    // "Can I drive down Ocean Drive?" The map can't see today's closures, but it knows the street.
    const road = found.find((m) => OPEN_ROAD.test(before(m)));
    if (road) {
      const seen = road.area ? inside(road.area) : [road.p];
      return { text: `I can't see if ${road.area ?? road.p.name} is open to traffic, so follow the signs on the day.${road.area ? "" : ` ${road.p.line}`}`, ids: seen.map((p) => p.id), overview: seen.length > 4, chips: [`Tell me about ${road.area ? seen[0].name : road.p.name}`, ...start].slice(0, 3) };
    }

    if (here && /\b(repeat|say (that|it|this) again|come again|pardon|what did you say|one more time)\b/.test(t)) return about(here);

    const nearMe = /\b(near|nearest to|closest to|close to|around|from) (me|here|us)\b|\bwhere (am i|are we)\b|\bmy location\b|\bwhere i am\b|\b(im|i am|we are) lost\b/.test(t) && !(here && /\bhere\b/.test(t) && !/\bme\b/.test(t));

    // Opening times come before directions and lists: "when does the museum open", "what's open now"
    const aboutHours = /\b(open|opens|opening|close|closes|closed|closing|hours|shut|shuts)\b/g;
    if (/\b(streets?|roads?) (is |are |will be |be |still )*(closed|open|blocked)\b|\b(closed|blocked) (streets?|roads?)\b|\b(road|street) (closures?|closings?)\b/.test(asked) && !spots.length) return { text: "I can't see which streets are closed, so follow the signs on the day.", ids: [], chips: start };
    const clockWords = t.replace(/\bclose (to|by)\b|\b(\d+|one|two|three|four|five|six|seven|eight|few|couple of|an?|half) hours?\b/g, " ");
    if (clockWords.search(aboutHours) >= 0) {
      if (nearMe && !ctx.me && !spots.length) return askWhere;
      // "What's open on Saturday?", when all there is to know is when the festival's open
      const all = !week.size && !spots.length ? ownAnswer("When is it open?") : null;
      if (all && !all.which) return { text: all.say, ids: [], chips: start };
      const times = askedHours(t, asked, spots, here, here ?? me ?? centre, area);
      if (times) return times;
    }

    const one = spots[0] ?? (pointing ? here : undefined);
    if (one && /\b(tickets?|costs?|prices?|how much|book|booking|reserve|reservations?|fees?|admission)\b/.test(asked)) {
      const free = fits(one, /\bfree\b/);
      return { ...about(one), text: `${free ? `${one.name} is down as free.` : `I don't have prices for ${one.name}${one.link ? ", but the link below should help" : ""}.`} ${one.line}` };
    }

    if (!spots.length && !here && /\b(tickets?|prices?|how much|costs?|admission|entry fee)\b/.test(asked) && !/^how much (time|longer)\b/.test(t) && !look(asked, places)) {
      const free = places.filter((p) => fits(p, /\bfree\b/));
      return { text: `I don't have prices${map.owner ? `, but ${map.owner.name} can tell you` : ""}.${free.length ? ` What I do know is free: ${join(free.slice(0, 4).map((p) => p.name))}.` : ""}`, ids: free.slice(0, 4).map((p) => p.id), chips: start };
    }

    // "Plan me an hour", "a 90 minute walk", "make it half a day"
    const planning = /^(start|begin|lets (start|begin|go on)) (the |a |our |my |this )?(route|trail|drive|walk|trip|ride)\b|\b(plan|tour|itinerary|a walk|a drive|road trip|day out|day trip|(half( a)?|whole|full|entire|one) day|(have|got|spend|for|in|make it) (a|an|the|one) (whole |full )?(day|morning|afternoon|evening)|walk that|(an|one|two|three|four|five|six|seven|eight|couple of|few) hours?|half an hour|\d+ ?(minutes?|mins?|hours?|hrs?))\b/.test(t);
    const aroundIt = /\b(before|after|during|until|till) (the|our|your|my|this) (\w+ )?(tour|walk|drive|trip|ride)\b/.test(t); // "coffee before the tour"
    if (planning && !aroundIt && !/^(what|which|any|are|is)\b.*\b(on|along|in) (the|this|your) (tour|route|trail)\b|^how (long|far|much)\b|\b(walk|take|get|drive|directions?|far|long|route) (me |is it )?(to|from)\b/.test(t)) return plan(t, asked, spots, here, me, parts);

    const wantsNear = nearMe || /\b(near|nearby|nearest|close|closest|around|next to)\b/.test(t);
    const farNote = away ? `You're a long way from ${town}, so I'll start from the ` : "";

    // Directions: "walk me to the pier", "how far is it from Wynwood to the beach", "take me there"
    const fromMe = /\bfrom (me|where (i|we) (am|are)|my location)\b/.test(t) || (/\bfrom here\b/.test(t) && !here);
    const bringing = /\b(take|bring) (my |our |a |the )?(dogs?|puppy|pets?|kids?|child(ren)?|baby|stroller|wheelchair)\b/.test(t); // "can I take my dog to the beach?"
    const wantsWay = fromMe || (!bringing && /\b(walk|take|get|go|drive|directions?|route|way|far|long|walking|driving)\b/.test(t));
    const there = (fromMe || /\b(there|it|this place)\b/.test(t)) && !found.length ? here : undefined;
    // An area only counts when it's somewhere to go: "take me to South Beach", not "where can I go in South Beach".
    const aims = found.filter((m) => !m.area || /\b(to|from|between|and|reach|via|towards?|far is|far)( the)?$/.test(before(m)));
    /** Directions to a place, from another one or from where they're standing. */
    const way = (to: TourPlace, from: TourPlace | null, toName = to.name, fromName = from?.name): TourAnswer => {
      const more = [`Tell me about ${to.name}`, "What's nearby?"];
      const say = (start: Spot) => `${trip(start, to).time} ${trip(start, to).how}`;
      if (!from && me) return { text: `${toName} ${PLURAL.test(toName) ? "are" : "is"} ${say(me)} from where you are. I've drawn the way.`, ids: [to.id], route: true, fromMe: true, chips: more };
      const start = from ?? near(to, others(to).filter((p) => p.tags.includes("entrance")))[0] ?? suggest(to, others(to).filter((p) => !isRow(p) || !inRow(to)))[0];
      if (!start) return about(to);
      return {
        text: `${!from && farNote ? `${farNote}closest place on the map. ` : ""}${toName} ${PLURAL.test(toName) ? "are" : "is"} ${say(start)} from ${fromName ?? start.name}. I've drawn the way.`,
        ids: [start.id, to.id],
        route: true,
        chips: ctx.me ? more : ["Start from where I am", ...more],
      };
    };
    if (wantsWay && (aims.length || there) && (/\b(to|from|far|between|there)\b/.test(t) || there)) {
      const isStart = (m: Mention) => /\bfrom( the)?$/.test(before(m));
      const nameOf = (m: Mention | undefined) => m?.one?.replace(/^./, (c) => c.toUpperCase()) ?? (m?.area && !` ${normalize(m.p.name)} `.includes(` ${bare(m.area)} `) ? `${m.p.name} ${inZone(m.area)}` : m?.p.name);
      const goal = aims.length > 1 ? (aims.find((m) => !isStart(m) && aims.some(isStart)) ?? aims[1]) : aims[0];
      const source = aims.length > 1 ? aims.find((m) => m !== goal) : undefined;
      const backHere = aims.length === 1 && isStart(goal) && here && here !== goal.p; // "how far is it from the pier?"
      const theirs = t.match(/\b(?:my|our) (hotel|hostel|motel|house|home|apartment|flat|airbnb|rental|room|car|ship|boat)\b/)?.[1];
      if (aims.length === 1 && theirs && !fromMe) return { text: `I don't know where your ${theirs} is. ${ctx.me ? `But I know where you are, so ask me how far ${nameOf(goal)} is from here.` : "Share your location and I'll work it out from where you're standing."}`, ids: [goal.p.id], ...(ctx.me ? {} : { needs: "location" as const }), chips: start };
      if (aims.length === 1 && !there) {
        // "From the car park to booth 12", or "how far are the toilets from booth 12?": the closest one of those.
        const kindOf = isStart(goal) ? asked.replace(/\bfrom\b/, " ") : (asked.match(/\bfrom (.+?)(?: to\b|$)/)?.[1] ?? "");
        const end = near(goal.p, (look(kindOf, places)?.pool ?? []).filter((p) => p !== goal.p))[0];
        if (end) return isStart(goal) ? way(end, goal.p, end.name, nameOf(goal)) : way(goal.p, end, nameOf(goal), end.name);
        // "How far is the airport from the pier?", when there's no airport on the map
        if (/\bfrom\b/.test(asked) && !fromMe && contentWords(kindOf).some((w) => !ON_THE_WAY.has(w))) return { text: `I know ${goal.area ?? nameOf(goal)}, but the other end of that isn't on this map, so I can't measure it.`, ids: [goal.p.id], chips: [`Tell me about ${goal.p.name}`, "What's nearby?"] };
      }
      const to = there ?? (backHere ? here : goal.p);
      const onScreen = here && here !== to && !bill.get(to)?.includes(here) && !fromMe && (!me || /\bfrom (there|it|this|that|here)\b/.test(t)) ? here : null;
      const from = backHere ? goal.p : (source?.p ?? onScreen);
      if (from === to) return { ...about(to), text: `${to.name} is in ${to.area ?? town}. ${to.line}` };
      if (!from && !ctx.me && (there || fromMe)) return askWhere;
      return way(to, from, backHere || there ? to.name : nameOf(goal), backHere ? nameOf(goal) : nameOf(source));
    }

    if (/\b(how (far|long)|get there|take me there)\b/.test(t) && !found.length && !here) return { text: "Where to? Name a place and I'll work it out.", ids: [], chips: start };
    if (nearMe && !ctx.me) return askWhere;
    if (/\b(nearest|closest)\b/.test(t) && !found.length && !here && !ctx.me) return askWhere;
    // "Lunch near Wynwood" can be anywhere close by; "lunch in Wynwood" can't.
    const nearArea = wantsNear && !spots.length ? found.find((m) => m.area) : undefined;
    const within = nearArea ? undefined : area;
    const anchor = spots[0] ?? (nearMe || nearArea ? undefined : here);
    const base: Spot | null = anchor ?? nearArea?.p ?? me;
    const whereabouts = (anchor && (stallOf(anchor) ? lower(stallOf(anchor)![1]) : anchor.name)) ?? nearArea?.area ?? (nearMe && me ? "you" : undefined);
    const say = (a: TourAnswer): TourAnswer => (nearMe && farNote ? { ...a, text: `${farNote}middle of the map. ${a.text}` } : a);

    // "Who's playing?", on a map that has a stage but no programme
    const band = /^(whos?|who is|(what|which) bands?( is| are)?)\b.*\b(playing|performing|on stage)\b/.test(t);
    const wanted = look(band ? "live music" : asked, inside(within));
    // "Where can we eat at 10 pm?" is about opening times too.
    if (!spots.length && wanted?.pool.some((p) => week.has(p.id)) && timeAsked(asked, clock())) {
      const times = askedHours(t, asked, spots, here, here ?? me ?? centre, area);
      if (times) return times;
    }
    if (wanted) {
      const { pool, need, kind } = wanted;
      // "Is it good for kids?" and "toilets at the pier" are about one place.
      const yesNo = pointing && /^(is|are|can|does|do|has|have|could|will) (?!there\b)/.test(t);
      if (!wantsNear && need && (spots[0] ?? (yesNo ? here : undefined))) {
        const p = spots[0] ?? here!;
        const label = `${events.includes(p) ? "something" : "a place"} ${oneNeed(need)}`;
        return { ...about(p), text: fits(p, need.re) ? `${p.name} is ${label}. ${p.line}${openLine(p)}` : `I don't have ${p.name} down as ${label}, so check ${p.link ? "the link below" : "with them"} first.` };
      }
      if (!wantsNear && spots[0]) return about(spots[0], found.find((m) => m.p === spots[0])?.one);
      if (!wantsNear && pointing && wanted.subject && pool.includes(here!)) return about(here!);
      // "Take me to the nearest toilet"
      if (pool.length && /\b(take|walk|drive|guide|lead|bring|get) (me|us) to\b|\b(directions?|way) to\b|\bhow do (i|we) get to\b/.test(t)) {
        const from = spots[0] ?? nearArea?.p ?? (me ? null : (here ?? null));
        if (!from && !ctx.me) return askWhere;
        const to = near(from ?? me ?? centre, pool.filter((p) => p !== from))[0];
        if (to) return way(to, from);
      }
      if (pool.length) {
        const isMain = (p: TourPlace) => Number(p.kind === kind);
        const best = base || nearMe ? near(base ?? centre, pool) : [...pool].sort((x, y) => isMain(y) - isMain(x));
        const suffix = within ? ` ${inZone(within)}` : "";
        // One place that fits a narrower question: describing it is the answer.
        if (best.length === 1 && wanted.subject && !wanted.lead) return say(about(best[0]));
        return say(listOf({ ...wanted, many: wanted.many + suffix, one: wanted.one + suffix }, best, whereabouts, anchor));
      }
      const wider = within ? look(asked, places) : null;
      if (wider?.pool.length) {
        const spot = zoneSpot(within!);
        const closest = near(spot, wider.pool)[0];
        return {
          text: `I don't know any ${wider.many} ${inZone(within!)}. The closest is ${closest.name}, ${trip(spot, closest).time} away ${trip(spot, closest).how}.`,
          ids: [closest.id],
          chips: [`Tell me about ${closest.name}`, `${Go} me to ${closest.name}`],
        };
      }
      return { text: `I don't know ${wanted.many.startsWith("about ") ? "anything" : "any"} ${wanted.many}${within ? ` ${inZone(within)}` : " on this map"}.`, ids: [], chips: start };
    }

    if (wantsNear && (anchor || nearArea || nearMe)) {
      const middle = anchor ?? nearArea?.p;
      const from = base ?? centre;
      // A stall's own row isn't next to it, it's all around it.
      const around = suggest(from, places.filter((p) => p !== middle && !(nearArea && inside(nearArea.area).includes(p)) && !(middle && inRow(middle) && isRow(p)))).slice(0, 3);
      const far = (p: TourPlace) => (stallOf(p) && flatM(from, p) < 40 ? spoken(p) : `${p.name} (${trip(from, p).short})`);
      if (!around.length) return about(middle ?? places[0]);
      return say({
        text: `Closest to ${whereabouts ?? `the middle of ${town}`}: ${join(around.map(far))}.`,
        ids: [...(middle ? [middle.id] : []), ...around.map((p) => p.id)],
        chips: [`${Go} me to ${around[0].name}`, `Tell me about ${around[0].name}`],
      });
    }
    if (spots.length) return about(spots[0], found.find((m) => m.p === spots[0])?.one);
    if (area) {
      const pool = inside(area);
      if (pool.length === 1) return about(pool[0]);
      const shown = pool.slice(0, 5).map((p) => p.name);
      return {
        text: `I know ${pool.length} places ${inZone(area)}: ${join(pool.length > 5 ? [...shown, `${pool.length - 5} more`] : shown)}.`,
        ids: pool.map((p) => p.id),
        overview: true,
        chips: [`Tell me about ${pool[0].name}`, ...(pool.length > 2 ? [`Plan me a ${driving ? "day" : "walk"} ${inZone(area)}`] : [])],
      };
    }
    if (here && /\b(this|it|here|more|there)\b|\bwhats? (is )?that\b|\bwhat (am i|are we) (looking at|seeing)\b/.test(t)) return about(here);
    // "What should we see?" Maps list their best places first.
    if (/\b(what|where|anything|something|things|much|places)\b.*(\b(see|visit|go)\b|\b(?!what|where|how|when|why)\w+ do\b)|\bwhere\b.*\b(start|begin)$|\b(recommend|recommendations?|suggest|suggestions?|highlights?|must see|best)\b/.test(asked)) {
      const at = events.length ? clock() : null;
      const sights = places.filter((p) => !PRACTICAL.has(p.kind) && !isRow(p) && !isStall(p) && (!at || isOn(p, at) || soon([p], at).length));
      if (!sights.length && stalls.length > 5) return fair();
      const picks = (sights.length > 1 ? sights : places).slice(0, 3);
      return {
        text: `Start with ${join(at ? inOrder(picks, at) : picks.map((p) => p.name))}. Or tell me how long you have, and I'll plan a ${driving ? "drive" : "walk"}.`,
        ids: picks.map((p) => p.id),
        chips: [PLAN, `Tell me about ${picks[0].name}`],
      };
    }
    if (!contentWords(asked).length) return { text: hello, ids: [], chips: start };
    // "Is Joe's open at 9 am?" mustn't find an "open-air market" when there's no Joe's.
    const telling = contentWords(asked).filter((w) => !ROAD_WORDS.has(w));
    const strange = telling.filter((w) => !index.knows(w)).length * 2 >= telling.length; // "is it air conditioned?" isn't about the open-air market
    const best = !strange && index.search(clockWords.search(aboutHours) >= 0 ? asked.replace(aboutHours, " ").replace(/\b(\d+|am|pm)\b/g, " ") : asked, { limit: 1, minCoverage: 0.6 })[0];
    if (best) return about(best.ref);
    return { text: `That isn't one of the ${places.length} places on this map, so I won't guess. Try one of these.`, ids: [], chips: start };
  }

  /** Each event's times as they stand now, for a list: "On now, until 3 pm". */
  function times(): Record<string, string> {
    const at = events.length ? clock() : null;
    const say = (w: Week, on: boolean) => upper((on ? sayNow(w, at!) : sayDates(w, at!) || "Over now").replace(/^It started/, "Started").replace(/\.$/, ""));
    return Object.fromEntries(events.map((p) => [p.id, say(week.get(p.id)!, isOn(p, at!))]));
  }

  /** Somebody taps a number on the map, and what's under it shares one spot: the classes on a stage, two doors of one building. */
  function here(ids: readonly string[]): TourAnswer {
    const all = ids.flatMap((id) => byId.get(id) ?? []);
    const on = all.filter((p) => events.includes(p));
    const rest = all.filter((p) => !events.includes(p));
    const at = on.length ? clock() : null;
    const now = at ? on.filter((p) => isOn(p, at)) : [];
    const coming = at ? soon(on.filter((p) => !now.includes(p)), at).map((x) => x.p) : [];
    const inTurn = [...now, ...coming, ...on.filter((p) => !now.includes(p) && !coming.includes(p))];
    const some = (list: readonly TourPlace[], most: number) => {
      const shown = list.length > most + 1 ? list.slice(0, most) : list;
      const names = at ? inOrder(shown, at) : shown.map((p) => p.name);
      return join([...names, ...(list.length > shown.length ? [`${list.length - shown.length} more`] : [])]);
    };
    const text = !on.length
      ? `There are ${rest.length} places at this spot: ${some(rest, 6)}. Which one?`
      : `${rest.length ? `${join(rest.map((p) => p.name))}. ` : ""}${on.length === 1 ? "One thing is" : `${on.length} things are`} on here: ${some(inTurn, 4)}.`;
    return { text, ids: all.map((p) => p.id), overview: true, chips: [...rest, ...inTurn].slice(0, 12).map((p) => p.name) };
  }

  /** The stage's name, if these are a stage and what's on it, or things on at one address: better as a list than as a pile of dots. */
  function venue(ids: readonly string[]): string | undefined {
    const all = ids.flatMap((id) => byId.get(id) ?? []);
    const stage = all.find((p) => bill.has(p));
    const its = (p: TourPlace) => p === stage || (events.includes(p) && (stage ? bill.get(stage)!.includes(p) : bare(p.address) === bare(all[0].address)));
    return all.length > 1 && all.every((p) => its(p) && flatM(p, all[0]) < 60) ? (stage?.name ?? all[0].address) : undefined;
  }

  /** What to write by a pin: a booth's number goes on it, whoever is in the booth goes under it. */
  function tag(id: string): { name: string; booth?: string } {
    const p = byId.get(id)!;
    const stall = isStall(p) && stallOf(p);
    return stall ? { name: stall[2], booth: stall[1].split(" ")[1] } : { name: p.name };
  }

  /** "117–120", if these are booths next to each other: what a number on the map stands for. */
  function span(ids: readonly string[]): string | undefined {
    const n = ids.flatMap((id) => tag(id).booth?.match(/\d+/)?.map(Number) ?? []);
    const [from, to] = [Math.min(...n), Math.max(...n)];
    // The row's own pin can be one of them.
    return n.length > 1 && n.length > ids.length - 2 && to > from && to - from < n.length * 1.5 ? `${from}–${to}` : undefined;
  }

  return { answer, here, venue, span, arrive, resume, intro, tag, start, times, tour, place: (id: string) => byId.get(id) };
}
