/**
 * What the free guide says about the shops, bars, hotels, buildings and streets that have a name
 * in the game (gazetteer.ts). The finds go first: this answers what they don't cover, like "the
 * nearest hospital", "bars in Crosstown" or "is Club Space in the game?".
 *
 * Pure on purpose (see find.ts), so Node's test runner can load it.
 */
import { contentWords, gameNames, normalize } from "./find.ts";
import { aKind, askTitle, gameAddress, kindWord, realAddressOf, realLine, spotLine, type GameStreet, type Gazetteer, type NamedPlace, type PlaceAsk } from "./gazetteer.ts";
import { formatDistance, haversineM, type LngLat } from "./geo-utils.ts";
import type { GuideContext, Plan } from "./guide-brain";
import type { PlaceKind } from "./place-kinds.ts";
import type { GamePlace } from "./types";

/**
 * Finds that say more about a kind of place than a list of names does: what each chain sells, which
 * vaults open when. Asked for just the kind, the guide answers with these. test/place-talk checks the ids.
 */
export const SETS: Partial<Record<PlaceKind, string>> = {
  guns: "gun-stores-unique-weapons",
  modshop: "mod-shops",
  spray: "pay-n-spray-locations",
  clothes: "clothing-chains",
  shoes: "clothing-chains",
  suits: "clothing-chains",
  sportswear: "clothing-chains",
  thrift: "clothing-chains",
  hair: "salons-and-tattoo-shops",
  tattoo: "salons-and-tattoo-shops",
  bank: "banks-and-payday-loans",
  loans: "banks-and-payday-loans",
  pawn: "pawn-and-jewelry-stores",
  jewels: "pawn-and-jewelry-stores",
  gym: "gyms-and-fitness",
  golf: "full-size-golf-courses",
  club: "nightclubs-and-clubs",
  station: "vice-city-metro",
  landmark: "waink-landmarks-sculptures",
  garage: "garages-for-sale",
  range: "griffin-shooting-range",
  airport: "airports-and-airstrips",
  tennis: "locked-casinos-and-go-karts",
};
/** The same for one sort of them: you can't gamble or bowl yet, and that's what somebody looking for a casino needs to hear. */
export const SORTS: Record<string, string> = {
  casino: "locked-casinos-and-go-karts",
  "bowling alley": "locked-casinos-and-go-karts",
  "race track": "race-tracks",
  speedway: "race-tracks",
  "taxi company": "skip-the-drive-by-taxi",
  cemetery: "grayson-pet-cemetery",
  graveyard: "grayson-pet-cemetery",
  sculpture: "waink-landmarks-sculptures",
  statue: "waink-landmarks-sculptures",
  monument: "waink-landmarks-sculptures",
  memorial: "deep-roots-memorial",
};
/** A bridge is a place to cross and a stunt to fly: offer the other one too. */
export const BESIDES: Partial<Record<PlaceKind, string>> = { bridge: "bridge-and-knife-flights", convenience: "store-stick-ups", liquor: "store-stick-ups", hotel: "safehouses", motel: "safehouses" };
/** Asked for on their own these mean something else: Jason's house, a hiding place, anything at all. */
const NOT_ALONE = new Set<PlaceKind>(["house", "place", "nature", "building", "shop", "office", "sport", "industry"]);
/** "Where can I park?" isn't after a park. */
const NOT_A_PLACE = /\bbar games?\b|\b(can|do|should) i park\b|\bparking\b(?! garage)/;

export const namedKey = (p: NamedPlace) => `@${p.i}`;

export interface PlaceTalk {
  /** "Gas stations in Crosstown", "the nearest hospital". Null when that's not all it asks, or a find says it better. */
  kind(t: string, ctx: GuideContext, known: Known): Plan | null;
  /** The closest one of a kind, for "route me to the nearest gas station". */
  nearest(t: string, from: LngLat | undefined, known: Known): NamedPlace | null;
  /** One by its exact name, or the closest of a chain. */
  called(words: string, ctx: GuideContext, here?: LngLat): Plan | null;
  /** The same when only part of the name was said. */
  like(words: string, ctx: GuideContext, here?: LngLat): Plan | null;
  /** "What's on Huevo Street?" */
  street(words: string, area?: GamePlace): Plan | null;
  /** "Is Club Space in the game?" `sure`: the question says it's about a real place. */
  twin(words: string, sure: boolean): Plan | null;
  /** "What's the Hoodwinks Bar in real life?" */
  real(words: string, ctx: GuideContext): Plan | null;
  /** "Can I go in?", about the one that's open. */
  open(t: string, ctx: GuideContext): Plan | null;
  /** A real town: "Key West", "Orlando". */
  town(words: string): boolean;
  /** What "next" opens. */
  entry(key: string, ctx: GuideContext): Plan | null;
}

export interface Known {
  /** The district or town the guide heard already, and the words that named it. */
  area?: GamePlace;
  cut?: readonly string[];
  /** Where the player is looking. */
  here?: LngLat;
  /** A find, or an item of a set, goes by these words ("Grayson church"), or has them in its name. */
  mine?: "exact" | "part" | null;
  /** Answer from the list even where a find says more (SETS): there's only one spot to give. */
  sets?: boolean;
}

const join = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const an = (s: string) => `${/^[aeiou]/i.test(s) ? "an" : "a"} ${s}`;
const theName = (s: string) => s.replace(/^The /, "the ");
/** How many a list remembers for "next". Nobody walks further. */
const WALK = 60;

const setOf = (ask: PlaceAsk): string | undefined => {
  const [k] = ask.kinds;
  if (ask.only) return SORTS[ask.one];
  // Eight garages are for sale. A mechanic is something else.
  return k === "garage" && !ask.said.startsWith("garag") ? undefined : SETS[k];
};

/** What a question is after, when a kind of place is all there is to it. */
function wants(g: Gazetteer, t: string, known: Known): PlaceAsk | null {
  if (NOT_A_PLACE.test(t) || known.mine === "exact") return null;
  // Shore Drive has an entry of its own among the places, but shops are on it, not in it.
  const road = known.area && g.street(known.area.name);
  const ask = g.ask(t, road ? {} : { area: known.area, cut: known.cut });
  if (!ask || ask.rest.length) return null;
  const [k] = ask.kinds;
  const alone = !ask.area && !ask.street && !ask.here;
  // "Crosstown Condo" is a find. "Condos in Crosstown" is a question.
  if (known.mine === "part" && (ask.area || ask.street) && !/\b(in|on|at|near|around|to|of)\b/.test(t)) return null;
  // A hotel or a museum is somewhere to be near, not a district with bars in it.
  if (ask.area?.type === "landmark" && !ask.nearest && !ask.here && !/\bnear\b|\baround\b|\bclose to\b/.test(t)) return null;
  // "Shops", "banks" and "the nearest gym": a find has more to say about those.
  if (setOf(ask) && (alone || ask.nearest) && !known.sets) return null;
  if (alone && !ask.only && !ask.nearest && (NOT_ALONE.has(k) || ask.many === "shops")) return null;
  return ask;
}

/** The closest one of a kind: to the place they named, else to where they're looking. */
function nearestOf(g: Gazetteer, t: string, from: LngLat | undefined, known: Known): NamedPlace | null {
  const ask = wants(g, t, known);
  if (!ask) return null;
  const near = ask.area && ask.nearest ? ([ask.area.lng, ask.area.lat] as LngLat) : from;
  return g.answer(ask.nearest ? { ...ask, area: undefined, street: undefined } : ask, near)[0] ?? null;
}

/** The words around a name: "where's the …", "take me to the nearest …". */
const bareQuestion = (t: string) =>
  t
    .replace(/^(?:(?:can|could|would|will) (?:you|i|we) )?(?:please )?(?:(?:where|what|who|which) (?:is|are|was)|wheres|whats|how do i get to|(?:tell me|what) about|show(?: me)?(?: where)?|find(?: me)?|open|take me to|bring me to|go to|fly(?: me)? to|zoom (?:in )?(?:on |to |into )?|look for|locate|is there|are there|i want to go to)\s+/, "")
    .replace(/^(?:the |an? |any )?(?:nearest |closest )?/, "")
    .replace(/\s+(?:located|on the map|in the game|please|at)$/, "")
    .trim();

function exactly(g: Gazetteer, words: string): NamedPlace[] {
  const xs = g.called(words);
  return xs.length ? xs : g.called(bareQuestion(words));
}

/**
 * The one place or street these words mean, for the route planner and the voice agent: "@352" as the guide
 * passes it on, "the nearest gas station", "Hoodwinks Bar", "Huevo Street". `sets`: also when a find covers
 * that kind of place. `part`: some of the name will do.
 */
export function pickNamed(g: Gazetteer, said: string, opts: { here?: LngLat; only?: "key" | "nearest"; sets?: boolean; part?: boolean } = {}): NamedPlace | GameStreet | null {
  const { here, only, sets, part } = opts;
  if (/^@\d+$/.test(said)) return g.places[Number(said.slice(1))] ?? null;
  if (only === "key") return null;
  const t = normalize(said);
  const closest = (xs: readonly NamedPlace[]) => (here ? [...xs].sort((a, b) => haversineM(here, [a.lng, a.lat]) - haversineM(here, [b.lng, b.lat])) : xs)[0] ?? null;
  const kind = nearestOf(g, t, here, { sets });
  if (kind || only === "nearest") return kind;
  return closest(exactly(g, t)) ?? g.street(bareQuestion(t)) ?? (part ? (g.partly(bareQuestion(t), here)[0] ?? null) : null);
}

export function placeTalk(g: Gazetteer, own: { place: (id: string) => Plan | null; setChip: (id: string) => string | null }): PlaceTalk {
  const at = (p: NamedPlace): LngLat => [p.lng, p.lat];
  const far = (p: NamedPlace, from: LngLat) => haversineM(from, at(p));
  const byDistance = (xs: readonly NamedPlace[], from?: LngLat) => (from ? [...xs].sort((a, b) => far(a, from) - far(b, from)) : [...xs]);
  /** "on Shore Drive in Ocean Beach", "in Cipher Mall, Rockridge". */
  const where = (p: NamedPlace) =>
    p.within ? `in ${[p.within, p.area?.name].filter(Boolean).join(", ")}` : [p.street && `on ${p.street}`, p.area && `in ${p.area.name}`].filter(Boolean).join(" ") || "in Leonida";

  function onePlan(p: NamedPlace, opts: { lead?: string; list?: readonly NamedPlace[]; pos?: number; many?: string } = {}): Plan {
    const ownPlan = p.placeId && !opts.lead ? own.place(p.placeId) : null;
    if (ownPlan) return ownPlan;
    const what = p.kind === "place" ? "" : `, ${aKind(p.kind)}`;
    const first = opts.lead ? `${opts.lead}${p.name} ${where(p)}.` : `${p.name}${what} ${where(p)}.`;
    const inside = p.inside ? " You can go in." : "";
    const twin = realLine(p);
    const more = opts.many ? `${cap(opts.many)} near here` : p.kind === "place" || p.kind === "house" ? null : `${cap(kindWord(p.kind, 2))} near here`;
    return {
      act: { type: "named", i: p.i },
      remember: { pinId: null, item: null, regionId: null, ...(opts.list ? { list: opts.list.slice(0, WALK).map(namedKey), listPos: opts.pos ?? 0 } : {}) },
      reply: {
        text: `${first}${inside}${twin ? ` ${twin}` : ""} ${spotLine(p)}`,
        speak: `${first}${inside}${p.real?.name && !p.home ? ` It's based on ${p.real.name}.` : ""}`,
        chips: [opts.list && opts.list.length > 1 ? "Next one" : null, "Route me there", more, p.street ? `What's on ${p.street}?` : null, "What's nearby?"].filter((c): c is string => !!c).slice(0, 4),
      },
    };
  }

  /** "Xero Gas Station (12), RON Gas Station (9)…" when it's mostly chains, else the first few names. */
  function namesOf(xs: readonly NamedPlace[], most = 5): string {
    const n = new Map<string, number>();
    for (const p of xs) n.set(p.name, (n.get(p.name) ?? 0) + 1);
    const chains = [...n].sort((a, b) => b[1] - a[1]);
    if (xs.length > most && chains[0][1] > 2) return `${join(chains.slice(0, 3).map(([name, k]) => (k > 1 ? `${name} (${k})` : name)))}${chains.length > 3 ? `, and ${chains.length - 3} other names` : ""}`;
    const names = [...n.keys()];
    return names.length > most ? `${names.slice(0, most).join(", ")} and ${names.length - most} more` : join(names);
  }

  function listPlan(title: string, xs: readonly NamedPlace[], opts: { here?: LngLat; many: string; at?: string; one?: string; set?: string | null; street?: GameStreet; about?: string }): Plan {
    const sorted = byDistance(xs, opts.here);
    const first = sorted[0];
    const open = xs.filter((p) => p.inside).length;
    const closest = opts.here ? ` The closest is ${first.name} ${where(first)}, ${formatDistance(far(first, opts.here))} away.` : "";
    const head = `${xs.length} ${opts.many}${opts.at ?? ""}`;
    // The list marks the doors people found open: there may be more.
    const inside = open < 3 ? "" : open === xs.length ? " You can go into all of them." : ` You can go into at least ${open}.`;
    return {
      act: { type: "nameds", title, ids: xs.map((p) => p.i), ...(opts.street ? { street: opts.street.key } : {}) },
      remember: { pinId: null, item: null, regionId: null, list: sorted.slice(0, WALK).map(namedKey), listPos: -1 },
      reply: {
        text: `${opts.about ? `${opts.about} ` : ""}${head}: ${namesOf(sorted)}.${inside}${closest}`,
        speak: `${opts.about ? `${opts.about} ` : ""}I have ${head} on the map.${closest || ` ${xs.length > 3 ? `Start with ${first.name}` : join(sorted.map((p) => p.name))}.`}`,
        chips: [opts.here && opts.one ? `Nearest ${opts.one}` : "Next one", opts.set ?? null, ...(opts.street ? [`${opts.street.name} in real life?`] : []), "What's nearby?"].filter((c): c is string => !!c).slice(0, 4),
      },
    };
  }

  function kind(t: string, ctx: GuideContext, known: Known): Plan | null {
    const ask = wants(g, t, known);
    if (!ask) return null;
    const { area, street, nearest } = ask;
    const middle: LngLat | undefined = area && [area.lng, area.lat];
    const spot = street ? ` on ${street.name}` : area ? ` in ${area.name}` : "";
    const setId = setOf(ask) ?? BESIDES[ask.kinds[0]];
    const set = setId ? own.setChip(setId) : null;

    if (nearest || ask.here || area?.type === "landmark") {
      // "The nearest gas station to Ocean Beach" is measured from there, and may be just outside it.
      const from = middle ?? known.here;
      const xs = g.answer({ ...ask, area: undefined, street: undefined }, from).filter((p) => !area || p.placeId !== area.id);
      if (!xs.length) return null;
      if (from && nearest) return onePlan(xs[0], { lead: `The closest ${ask.one}${area ? ` to ${area.name}` : ""} is ${formatDistance(far(xs[0], from))} away: `, list: xs, many: ask.many });
      if (from) {
        const near = xs.filter((p) => far(p, from) < 3000);
        const some = near.length > 1 ? near : xs.slice(0, 5);
        return listPlan(`${cap(ask.many)} close by`, some, { here: from, many: `${ask.many} close by`, one: ask.one, set });
      }
      const p = listPlan(askTitle({ ...ask, area: undefined, street: undefined }), xs, { many: ask.many, set });
      return { ...p, reply: { ...p.reply, text: `${p.reply.text} Zoom in to where you are, or name a place, and I'll pick the closest.`, chips: ["Vice City", "Key Lento", "Port Gellhorn"].map((c) => `Nearest ${ask.one} to ${c}`) } };
    }

    const xs = g.answer(ask);
    if (xs.length > 1) return listPlan(askTitle(ask), xs, { here: area || street ? undefined : known.here, many: xs.length === 1 ? ask.one : ask.many, at: spot, one: ask.one, set });
    if (xs.length === 1) return onePlan(xs[0], { lead: `I have one ${ask.one}${spot}: `, many: ask.many });
    if (!spot) return null;
    const [close] = g.answer({ ...ask, area: undefined, street: undefined }, middle ?? (street && [street.lng, street.lat]));
    if (!close) return null;
    const from = middle ?? ([street!.lng, street!.lat] as LngLat);
    return onePlan(close, { lead: `I don't have ${an(ask.one)}${spot}. The closest is ${formatDistance(far(close, from))} away: `, many: ask.many });
  }

  function severalPlan(xs: readonly NamedPlace[], here?: LngLat, nearest = false): Plan {
    const sorted = byDistance(xs, here);
    if (xs.length === 1) return onePlan(xs[0]);
    if (nearest && here) return onePlan(sorted[0], { lead: `The closest is ${formatDistance(far(sorted[0], here))} away: `, list: sorted });
    const one = xs.every((p) => p.name === xs[0].name);
    if (!one) return listPlan("What Sol found", xs, { here, many: "places match" });
    const areas = [...new Set(xs.map((p) => p.area?.name).filter((a): a is string => !!a))];
    const p = listPlan(xs[0].name, xs, { here, many: `places called ${xs[0].name}` });
    // All in one district: the street says more.
    const roads = [...new Set(xs.map((p) => p.street).filter((s): s is string => !!s))];
    const spot = areas.length === 1 ? ` in ${areas[0]}${roads.length > 1 && roads.length < 5 ? `, on ${join(roads)}` : ""}` : `, in ${areas.length > 5 ? `${areas.slice(0, 4).join(", ")} and ${areas.length - 4} more places` : join(areas)}`;
    const closest = here ? ` The closest is ${areas.length === 1 ? (sorted[0].street && roads.length > 1 ? `the one on ${sorted[0].street}` : "") : where(sorted[0])}, ${formatDistance(far(sorted[0], here))} away.`.replace("is , ", "is ") : "";
    const text = `There ${xs.length === 2 ? "are two" : `are ${xs.length}`} called ${xs[0].name}${spot}.${closest}`;
    return { ...p, reply: { ...p.reply, text, speak: text } };
  }

  const says = (t: string) => /\b(nearest|closest)\b/.test(t);

  return {
    kind,

    nearest: (t, from, known) => nearestOf(g, t, from, known),

    called(words, _ctx, here) {
      const xs = exactly(g, words);
      return xs.length ? severalPlan(xs, here, says(words)) : null;
    },

    like(words, _ctx, here) {
      const xs = g.partly(bareQuestion(words), here);
      return xs.length ? severalPlan(xs, here, says(words)) : null;
    },

    street(words, area) {
      const s = g.street(words.replace(/^(?:(?:what|whats|which|where|who|how many|show|list|find|tell|everything|anything|all|any|shops?|stores?|places?|is|are|there|me|about|the|on|along|in)\s+)+/, ""), area);
      if (!s) return null;
      const xs = g.on(s);
      const inAreas = join(s.areas.slice(0, 3).map((a) => a.name));
      const twin = s.road ? ` On this map it runs along the real ${titled(s.road)}.` : "";
      const about = `${s.name} is a street${inAreas ? ` in ${inAreas}` : ""}.${twin}`;
      if (!xs.length) return { act: { type: "nameds", title: s.name, ids: [], street: s.key }, remember: { pinId: null, item: null }, reply: { text: `${about} I don't have a shop or building with a name on it yet.`, chips: ["Route me there", "What's nearby?"] } };
      const p = listPlan(s.name, xs, { many: xs.length === 1 ? "place with a name" : "places with a name", at: " on it", street: s, about });
      return { ...p, reply: { ...p.reply, speak: `${about} ${xs.length === 1 ? `${xs[0].name} is on it.` : `${xs.length} named places are on it, like ${join(xs.slice(0, 3).map((x) => x.name))}.`}` } };
    },

    twin(words, sure) {
      const q = words
        .replace(/^(?:is|are|was|does|do|where|what|whats|wheres|which)\b(?: (?:is|are|the))*/, " ")
        .replace(/\b(?:in|into|exist in|called in|appear in)? ?(?:the )?(?:game|gta(?: 6| vi)?|leonida)\b.*$/, " ")
        .replace(/\s+/g, " ")
        .trim();
      const xs = g.basedOn(q);
      if (xs.length) {
        const names = [...new Set(xs.map((p) => p.name))];
        const p = xs.length === 1 ? onePlan(xs[0]) : severalPlan(xs);
        const lead = `In the game, that's ${join(names.slice(0, 4).map(theName))}${xs.length === 1 ? ` ${where(xs[0])}` : ""}.`;
        // A chain has many doors: say which one this is.
        const door = xs.length === 1 && xs[0].real?.street ? ` The real one is at ${[xs[0].real.street, xs[0].real.city].filter(Boolean).join(", ")}${xs[0].real.gone === "demolished" ? ", and has been torn down" : xs[0].real.gone ? ", and has closed" : ""}.` : "";
        return { ...p, act: xs.length === 1 ? { type: "named", i: xs[0].i } : p.act, reply: { ...p.reply, text: `${lead}${door} ${spotLine(xs[0])}`, speak: lead } };
      }
      if (!sure) return null;
      // Miami is Vice City: the guide knows that town as a place of its own.
      const there = gameNames(q) === q ? g.fromTown(q) : [];
      if (there.length) {
        const town = there[0].real!.city!;
        const [area, n] = mostly(there.map((p) => p.area?.name));
        const within = there.length > 2 && area && n > there.length * 0.6 ? `, most of them in ${area}` : "";
        const some = join([...new Set(there.map((p) => p.name))].slice(0, 4));
        const text = `I don't know of a town in the game that stands for ${town}. ${there.length === 1 ? `One place is modelled on a building there: ${some}.` : `${there.length} places are modelled on buildings there${within}${there.length <= 4 ? ":" : within ? ". For example:" : ", like"} ${some}.`}`;
        return there.length === 1 ? { act: { type: "named", i: there[0].i }, remember: { pinId: null, item: null }, reply: { text, chips: ["Route me there", "What's nearby?"] } } : { ...listPlan(`Based on ${town}`, there, { many: "places" }), reply: { text, chips: ["Next one", "Show all the real places"] } };
      }
      // "What's Collins Avenue in the game?"
      const road = g.streets.filter((s) => s.road && normalize(s.road) === normalize(q));
      if (!road.length) return null;
      const s = road[0];
      return {
        act: { type: "nameds", title: s.name, ids: g.on(s).map((p) => p.i), street: s.key },
        remember: { pinId: null, item: null },
        reply: { text: `In the game, ${titled(q)} is ${join(road.map((r) => r.name))}.`, chips: [`What's on ${s.name}?`, "What's nearby?"] },
      };
    },

    real(said, ctx) {
      const words = bareQuestion(said);
      const open = ctx.namedI != null && !contentWords(words).length ? g.places[ctx.namedI] : undefined;
      const found = open ? [open] : g.called(words);
      if (found.length) {
        const known = found.find((p) => realAddressOf(p)) ?? found.find((p) => p.real) ?? found[0];
        const line = realLine(known);
        const text = line ? `${known.name}, ${gameAddress(known)}: ${line[0].toLowerCase()}${line.slice(1)}` : `Nobody has matched ${known.name} to a real building yet, as far as I know.`;
        return { act: { type: "named", i: known.i }, remember: { pinId: null, item: null }, reply: { text, speak: known.real?.name && !known.home ? `${known.name} is based on ${known.real.name}${known.real.city ? ` in ${known.real.city}` : ""}.` : text, chips: ["Route me there", "What's nearby?", "Show all the real places"] } };
      }
      const s = g.street(words);
      if (!s) return null;
      const xs = g.on(s);
      return {
        act: { type: "nameds", title: s.name, ids: xs.map((p) => p.i), street: s.key },
        remember: { pinId: null, item: null },
        reply: { text: s.road ? `In real life, ${s.name} is ${titled(s.road)}.` : `${s.name} doesn't match one real street. I put the places on it where their real buildings are, or as close as I can work out.`, chips: [`What's on ${s.name}?`, "Show all the real places"] },
      };
    },

    open(t, ctx) {
      const p = ctx.namedI != null ? g.places[ctx.namedI] : undefined;
      if (!p) return null;
      if (/\b(go|get|walk|come) in(side)?\b|\binside\b|\benter\b|\bis (it|this|that) (open|closed)\b/.test(t) && contentWords(t).every((w) => /^(go|get|walk|come|insid|inside|enter|open|clos|closed|in)$/.test(w))) {
        return { act: { type: "none" }, reply: { text: p.inside ? `Yes, you can go into ${theName(p.name)}.` : `I don't know of a way into ${theName(p.name)}. If you found one, tell us with "Pin a find".`, chips: ["Route me there", "What's nearby?"] } };
      }
      return null;
    },

    town: (words) => g.isTown(bareQuestion(words)),

    entry(key) {
      const p = key.startsWith("@") ? g.places[Number(key.slice(1))] : undefined;
      return p ? onePlan(p, {}) : null;
    },
  };
}

/** The most common value, and how often it's there. */
function mostly(xs: readonly (string | undefined)[]): [string | undefined, number] {
  const n = new Map<string, number>();
  for (const x of xs) if (x) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0] ?? [undefined, 0];
}

/** "washington avenue" → "Washington Avenue". */
const titled = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
