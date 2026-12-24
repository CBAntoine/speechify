/**
 * Finds one item inside the sets: "the Cuban Hermes", "the mural in Downtown", "the
 * nearest Pay 'n' Spray". The sets hold over a thousand named items between them, so
 * this is what lets the guide fly to a single one instead of opening the whole list.
 *
 * Pure on purpose (see find.ts), so Node's test runner can load it.
 */
import { TextIndex, asStems, contentWords, normalize, phraseOf, plainText } from "./find.ts";
import { haversineM, type LngLat } from "./geo-utils.ts";
import { shortName } from "./names.ts";
import type { MapLocation, SecretCode, SetPoint } from "./types";

export interface SetItem {
  loc: MapLocation;
  /** Its number in the set, from 0. */
  i: number;
  point: SetPoint & { lng: number; lat: number };
}

export interface ItemMatch extends SetItem {
  /** Every item that fits the words equally well, best first, this one included (two murals downtown). */
  alike: SetItem[];
  /** Metres from where the player is looking, when that was part of the question. */
  distanceM?: number;
}

export interface ItemFinder {
  /**
   * The item these words name, or null when they name a whole set, a find of its own or
   * nothing here. `rival` is the best find for the same words: it wins when it fits better.
   */
  named(query: string, opts?: { rival?: Rival; near?: LngLat; found?: ReadonlySet<string> }): ItemMatch | null;
  /** The closest item that fits all the words, unfound ones first. */
  nearest(query: string, near: LngLat, found?: ReadonlySet<string>): ItemMatch | null;
  /** One item by its key, "<find id>/<n>". */
  byKey(key: string): SetItem | null;
  /** The item with exactly this name or title: in the open set first, then the nearest. */
  exactly(query: string, opts?: { within?: string; near?: LngLat }): SetItem | null;
  /** Items of one set that fit the words, best first. */
  within(id: string, query: string, limit?: number): SetItem[];
  /** Items the sets have in an in-game place. */
  at(place: string): SetItem[];
  /** Items the sets have around a point. */
  around(p: LngLat, km: number): SetItem[];
}

interface Rival {
  ref: MapLocation;
  coverage: number;
  nameCoverage: number;
  /** Its name, tags or summary say it in just these words, side by side. */
  together?: boolean;
}

const isOnMap = (p: SetPoint): p is SetPoint & { lng: number; lat: number } => typeof p.lng === "number" && typeof p.lat === "number";
const setWords = (l: MapLocation) => `${l.name} ${l.id.replace(/-/g, " ")} ${(l.tags ?? []).join(" ")}`;
export const itemKey = (x: Pick<SetItem, "loc" | "i">) => `${x.loc.id}/${x.i}`;
const metres = (a: SetPoint & { lng: number; lat: number }, b: SetPoint & { lng: number; lat: number }) => haversineM([a.lng, a.lat], [b.lng, b.lat]);

/** The codes that open this one item. Linked by hand in the data: two safes with similar names must never swap codes. */
export const codesOf = ({ loc, i }: Pick<SetItem, "loc" | "i">): SecretCode[] => (loc.codes ?? []).filter((c) => c.spot === i);

/** The items of a set that are on the map, in order. */
export const itemsOf = (loc: MapLocation): SetItem[] => (loc.points ?? []).flatMap((p, i) => (isOnMap(p) ? [{ loc, i, point: p }] : []));

/** How far apart a set's items are, corner to corner. "All 19 paint shops" is spread over the state: it isn't in any one place. */
export function spreadKm(loc: MapLocation): number {
  const xs = itemsOf(loc).map((x) => x.point);
  if (xs.length < 2) return 0;
  const lngs = xs.map((p) => p.lng);
  const lats = xs.map((p) => p.lat);
  return haversineM([Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]) / 1000;
}

/** A set's items as a walk: this one, then the rest by distance from it. */
export const walkFrom = (start: SetItem): SetItem[] =>
  itemsOf(start.loc)
    .map((x) => ({ x, d: x.i === start.i ? -1 : metres(start.point, x.point) }))
    .sort((a, b) => a.d - b.d)
    .map(({ x }) => x);

/** "All 19 Pay 'n' Spray shops" → "Pay 'n' Spray shops". */
export function setNoun(l: MapLocation): string {
  const s = l.name
    .replace(/^(all|every|the)\s+(\d+\s+|two\s+|three\s+|four\s+|five\s+|six\s+|seven\s+|eight\s+|nine\s+|ten\s+)?/i, "")
    .replace(/\s*[:(].*$/, "")
    .trim();
  return s ? s[0].toUpperCase() + s.slice(1) : l.name;
}

/** The pool table in the Rusty Anchor is just called "The Rusty Anchor". */
export const namedAfterPlace = ({ point }: { point: SetPoint }): boolean => !!point.place && normalize(point.place) === normalize(point.name);

/** "Station 3" and "Belpoint 12" are numbers on a list. "Stock 305", "Kalinga .50" and "Francisco's LMG 6" are names. */
const NUMBERED = /^[^'’.\d]{0,24} \d{1,2}$/;

/** A name that makes sense away from its set: "Downtown" alone says nothing, "Pay 'n' Spray shops: Downtown" does. */
export function itemTitle({ loc, point }: Pick<SetItem, "loc"> & { point: SetPoint }): string {
  return namedAfterPlace({ point }) || NUMBERED.test(point.name) ? `${setNoun(loc)}: ${point.name}` : point.name;
}

/** Little words people drop or add around a name, so "found She's All That Blista" still finds it. */
const bareName = (s: string) =>
  plainText(s)
    .replace(/\b(un ?mark|un ?tick|un ?check|mark|tick|check|cross|off|as|found|find|got|have|just|the|an?|it|this|that|one|all|every|both|of|them|set|item|spot)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** "Donnie's gun" isn't Donnie's Knife, though they're on a list of weapons together. */
const GUN = /\b(?:guns?|pistols?|revolvers?|rifles?|shotguns?)\b/;
const BLADE = /\b(?:knife|bat|machete|sword|hammer)$/;

const finders = new WeakMap<readonly MapLocation[], ItemFinder>();

export function itemFinder(locations: readonly MapLocation[]): ItemFinder {
  const known = finders.get(locations);
  if (known) return known;

  // Built on the first question that needs it. Sets that spoil the story stay shut: their
  // item names would give it away, and the guide asks before opening those.
  let built: { items: TextIndex<SetItem>; sets: TextIndex<MapLocation> } | null = null;
  const shut = new Map<string, TextIndex<SetItem>>();
  let names: Map<string, SetItem[]> | null = null;
  const sets = locations.filter((l) => (l.points?.length ?? 0) > 1);
  const open = sets.filter((l) => !l.spoiler);
  const indexItems = (xs: SetItem[]) =>
    new TextIndex(xs, (x) => [
      { text: x.point.name, weight: 4, name: true },
      { text: x.point.place, weight: 3 },
      { text: x.point.area, weight: 1 },
      { text: setWords(x.loc), weight: 1.2 },
    ]);
  const index = () => {
    built ??= {
      items: indexItems(open.flatMap(itemsOf)),
      sets: new TextIndex(sets, (l) => [{ text: setWords(l), weight: 1, name: true }]),
    };
    return built;
  };

  /** Closest first when there's somewhere to measure from; what's already found goes last. */
  const pick = (xs: SetItem[], near: LngLat | undefined, found: ReadonlySet<string> | undefined): ItemMatch => {
    const ranked = xs.map((x, order) => ({
      x,
      order,
      have: Number(found?.has(itemKey(x)) ?? false),
      d: near ? haversineM(near, [x.point.lng, x.point.lat]) : 0,
    }));
    ranked.sort((a, b) => a.have - b.have || a.d - b.d || a.order - b.order);
    const top = ranked[0];
    return { ...top.x, alike: ranked.map((r) => r.x), distanceM: near ? top.d : undefined };
  };

  const finder: ItemFinder = {
    named(query, { rival, near, found } = {}) {
      if (!contentWords(query).length) return null;
      const { items, sets: setIndex } = index();
      // Most of what was said has to fit, or an item's whole name ("the zombie deer tattoo design").
      const all = items
        .search(query, { limit: 200, minCoverage: 0.5 })
        .filter((h) => h.coverage >= 0.72 || (h.nameCoverage >= 0.99 && contentWords(h.ref.point.name).length > 1))
        .filter((h) => !(GUN.test(normalize(query)) && BLADE.test(normalize(h.ref.point.name))));
      if (!all.length) return null;
      // Its whole name was said ("Station 3", "Randy"): that's the one, whatever else has those words in it.
      const said = phraseOf(query);
      const words = asStems(query);
      const whollySaid = (name: string) => phraseOf(name) === said && words.includes(asStems(name.replace(/^the /i, "")));
      const called = all.filter((h) => !namedAfterPlace(h.ref) && !asStems(h.ref.loc.name).includes(said) && [h.ref.point.name, itemTitle(h.ref)].some(whollySaid));
      // Otherwise explaining every word beats matching some of them loudly.
      const most = Math.max(...all.map((h) => h.coverage));
      const hits = called.length ? called : all.filter((h) => h.coverage >= most - 0.05);
      const top = hits[0];
      // A find that goes by the same name has more to say than one line of a list.
      if (called.length && rival && rival.ref.id !== top.ref.loc.id && phraseOf(shortName(rival.ref.name)) === said) return null;

      // "The monster truck": a set can be about those words because of one thing in it. Then that's what they mean.
      const meant = (l: MapLocation) => {
        if (l.spoiler || !said.trim().includes(" ") || asStems(l.name).includes(said)) return [];
        const xs = itemsOf(l).filter((x) => asStems(`${x.point.name} ${x.point.area ?? ""}`).includes(said));
        return xs.length < 4 && xs.length < (l.points?.length ?? 0) / 2 ? xs : [];
      };
      // Words the set's own name already explains ("pay n spray") ask for the set, not one of its items.
      const whole = setIndex.search(query, { limit: 1, minCoverage: 0, filter: (l) => l === top.ref.loc })[0]?.coverage ?? 0;
      if (!called.length && whole >= Math.min(0.8, top.coverage - 0.05)) {
        const it = !rival || rival.ref.id === top.ref.loc.id ? meant(top.ref.loc) : [];
        return it.length ? pick(it, near, found) : null;
      }
      if (whole < 0.2) {
        // Without a word about the set, the item's own name has to carry it: "Ocean Drive" isn't
        // the watch that happens to be on Ocean Drive, and "Salton" is the town, not its paint shop.
        if (top.nameCoverage < 0.4 || namedAfterPlace(top.ref)) return null;
      }

      if (rival && !called.length) {
        // "Randy's cars" are the whole set of them, not the one car with Randy in its name.
        const many = normalize(query).split(" ").filter((w) => w.length > 3 && /[^s]s$/.test(w));
        const says = (name: string) => many.filter((w) => normalize(name).split(" ").includes(w)).length;
        if (rival.ref.id !== top.ref.loc.id && (rival.ref.points?.length ?? 0) > 2 && rival.coverage >= 0.7 && says(rival.ref.name) > says(top.ref.point.name)) return null;
        const sameSet = rival.ref.id === top.ref.loc.id;
        // "The airport" is the list of airports, not the bank branch at the airport: a find with every word in its name goes first.
        // An item with a find of its own is led there by the guide.
        const its = contentWords(rival.ref.name);
        const name = phraseOf(top.ref.point.name);
        if (!sameSet && !top.ref.point.see && (contentWords(query).every((w) => its.includes(w)) || (contentWords(name).length > 1 && asStems(rival.ref.name).includes(name)))) return null;
        // So does one that says it in just those words: "smash and grab", "big money".
        if (!sameSet && rival.together && !name.includes(said) && !said.includes(name)) {
          const it = meant(rival.ref);
          return it.length ? pick(it, near, found) : null;
        }
        const better = top.coverage > rival.coverage + 0.08 || (top.coverage >= rival.coverage - 0.03 && top.nameCoverage > rival.nameCoverage + 0.15);
        if (!sameSet && !better) return null;
      }
      const alike = hits.filter((h) => h.ref.loc === top.ref.loc && h.coverage >= top.coverage - 0.02 && h.nameCoverage >= top.nameCoverage - 0.12);
      // Most of the set fits: the question is about the set.
      if (alike.length > 3 && alike.length > (top.ref.loc.points?.length ?? 0) * 0.6) return null;
      return pick(
        alike.map((h) => h.ref),
        alike.length > 1 ? near : undefined,
        found,
      );
    },

    nearest(query, near, found) {
      if (!contentWords(query).length) return null;
      const { items, sets: setIndex } = index();
      // Sets that are about this ("gun store", "Pay 'n' Spray") first, then items with the words in their own name.
      const about = setIndex.search(query, { limit: 60, minCoverage: 0.75, filter: (l) => !l.spoiler });
      const most = about[0] ? Math.max(...about.map((h) => h.coverage)) : 0;
      const close = about.filter((h) => h.coverage >= most - 0.05).map((h) => h.ref);
      // "The nearest helicopter": a set with that in its name, not one where a helicopter is just handy.
      const titled = close.filter((l) => contentWords(query).every((w) => contentWords(l.name).includes(w)));
      let fits = (titled.length ? titled : close).flatMap(itemsOf);
      if (!fits.length) {
        const hits = items.search(query, { limit: 400, minCoverage: 0.75 }).filter((h) => h.nameCoverage > 0);
        const best = Math.max(0, ...hits.map((h) => h.coverage));
        fits = hits.filter((h) => h.coverage >= best - 0.05).map((h) => h.ref);
      }
      return fits.length ? pick(fits, near, found) : null;
    },

    byKey(key) {
      const m = key.match(/^([a-z0-9-]+)\/(\d{1,3})$/);
      const loc = m ? locations.find((l) => l.id === m[1]) : undefined;
      const point = loc?.points?.[Number(m?.[2])];
      return loc && point && isOnMap(point) ? { loc, i: Number(m![2]), point } : null;
    },

    at(place) {
      const name = normalize(place);
      return name ? open.flatMap(itemsOf).filter((x) => x.point.place && normalize(x.point.place) === name) : [];
    },

    around(p, km) {
      return open.flatMap(itemsOf).filter((x) => haversineM(p, [x.point.lng, x.point.lat]) <= km * 1000);
    },

    exactly(query, { within, near } = {}) {
      if (!names) {
        names = new Map();
        for (const x of sets.flatMap(itemsOf))
          for (const name of new Set([bareName(x.point.name), bareName(itemTitle(x))])) if (name) names.set(name, [...(names.get(name) ?? []), x]);
      }
      const all = names.get(bareName(query)) ?? [];
      const hits = all.filter((x) => x.loc.id === within || !x.loc.spoiler);
      const here = hits.filter((x) => x.loc.id === within);
      return (here.length ? here : hits).sort((a, b) => (near ? haversineM(near, [a.point.lng, a.point.lat]) - haversineM(near, [b.point.lng, b.point.lat]) : 0))[0] ?? null;
    },

    within(id, query, limit = 3) {
      if (!contentWords(query).length) return [];
      const loc = sets.find((l) => l.id === id);
      if (!loc) return [];
      // A set that spoils the story is searched only once it's the one they have open.
      if (loc.spoiler && !shut.has(id)) shut.set(id, indexItems(itemsOf(loc)));
      return (shut.get(id) ?? index().items)
        .search(query, { limit, minCoverage: 0.72, filter: (x) => x.loc.id === id })
        .map((h) => h.ref);
    },
  };
  finders.set(locations, finder);
  return finder;
}
