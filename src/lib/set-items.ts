/**
 * Finds one item inside the sets: "the Cuban Hermes", "the mural in Downtown", "the
 * nearest Pay 'n' Spray". The sets hold over a thousand named items between them, so
 * this is what lets the guide fly to a single one instead of opening the whole list.
 *
 * Pure on purpose (see find.ts), so Node's test runner can load it.
 */
import { TextIndex, contentWords, normalize } from "./find.ts";
import { haversineM, type LngLat } from "./geo-utils.ts";
import type { MapLocation, SetPoint } from "./types";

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
}

const isOnMap = (p: SetPoint): p is SetPoint & { lng: number; lat: number } => typeof p.lng === "number" && typeof p.lat === "number";
const setWords = (l: MapLocation) => `${l.name} ${l.id.replace(/-/g, " ")} ${(l.tags ?? []).join(" ")}`;
export const itemKey = (x: Pick<SetItem, "loc" | "i">) => `${x.loc.id}/${x.i}`;
const metres = (a: SetPoint & { lng: number; lat: number }, b: SetPoint & { lng: number; lat: number }) => haversineM([a.lng, a.lat], [b.lng, b.lat]);

/** The items of a set that are on the map, in order. */
export const itemsOf = (loc: MapLocation): SetItem[] => (loc.points ?? []).flatMap((p, i) => (isOnMap(p) ? [{ loc, i, point: p }] : []));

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

/** A name that makes sense away from its set: "Downtown" alone says nothing, "Pay 'n' Spray shops: Downtown" does. */
export function itemTitle({ loc, point }: Pick<SetItem, "loc"> & { point: SetPoint }): string {
  const bare = !!point.place && normalize(point.place) === normalize(point.name);
  return bare || /^.{0,24}\b\d+$/.test(point.name) ? `${setNoun(loc)}: ${point.name}` : point.name;
}

const finders = new WeakMap<readonly MapLocation[], ItemFinder>();

export function itemFinder(locations: readonly MapLocation[]): ItemFinder {
  const known = finders.get(locations);
  if (known) return known;

  // Built on the first question that needs it. Sets that spoil the story stay shut: their
  // item names would give it away, and the guide asks before opening those.
  let built: { items: TextIndex<SetItem>; sets: TextIndex<MapLocation> } | null = null;
  const sets = locations.filter((l) => (l.points?.length ?? 0) > 1);
  const open = sets.filter((l) => !l.spoiler);
  const index = () => {
    built ??= {
      items: new TextIndex(open.flatMap(itemsOf), (x) => [
        { text: x.point.name, weight: 4, name: true },
        { text: x.point.place, weight: 3 },
        { text: x.point.area, weight: 1 },
        { text: setWords(x.loc), weight: 1.2 },
      ]),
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
      const all = items.search(query, { limit: 200, minCoverage: 0.72 });
      if (!all.length) return null;
      // Explaining every word beats matching some of them loudly.
      const most = Math.max(...all.map((h) => h.coverage));
      const hits = all.filter((h) => h.coverage >= most - 0.05);
      const top = hits[0];

      // Words the set's own name already explains ("pay n spray") ask for the set, not one of its items.
      const whole = setIndex.search(query, { limit: 1, minCoverage: 0, filter: (l) => l === top.ref.loc })[0]?.coverage ?? 0;
      if (whole >= Math.min(0.8, top.coverage - 0.05)) return null;
      if (whole < 0.2) {
        // Without a word about the set, the item's own name has to carry it: "Ocean Drive" isn't
        // the watch that happens to be on Ocean Drive, and "Salton" is the town, not its paint shop.
        if (top.nameCoverage < 0.4 || normalize(top.ref.point.name) === normalize(top.ref.point.place ?? "")) return null;
      }

      if (rival) {
        const sameSet = rival.ref.id === top.ref.loc.id;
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
      let fits = about.filter((h) => h.coverage >= most - 0.05).flatMap((h) => itemsOf(h.ref));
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

    within(id, query, limit = 3) {
      if (!contentWords(query).length) return [];
      return index()
        .items.search(query, { limit, minCoverage: 0.72, filter: (x) => x.loc.id === id })
        .map((h) => h.ref);
    },
  };
  finders.set(locations, finder);
  return finder;
}
