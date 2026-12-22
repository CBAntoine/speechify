/**
 * The guide behind the talking-map demo on /talking-maps: the same idea as Sol, for any
 * list of real places. Give it places, ask it things, get back what to say and what the
 * map should do. No AI service, so it can't invent a place that isn't on the list.
 *
 * Pure on purpose (no aliases, no browser APIs) so Node's test runner can load it.
 */
import { TextIndex, nameInText, normalize } from "./find.ts";
import { orderStops } from "./hunt.ts";

export type TourKind = "sight" | "food" | "outdoors" | "museum" | "music" | "shopping";
export interface TourPlace {
  id: string;
  name: string;
  /** Other things people call it. */
  says?: string[];
  kind: TourKind;
  address: string;
  /** What the guide says about it. */
  line: string;
  tags: string[];
  lng: number;
  lat: number;
}
export interface TourAnswer {
  text: string;
  /** Places to show, best first. */
  ids: string[];
  /** Draw a walking route through `ids`, in this order. */
  route?: boolean;
  chips?: string[];
}
export interface TourContext {
  /** The place on screen. */
  at?: string | null;
  /** The walk being followed. */
  walk?: string[];
}

const KINDS: [TourKind, string, RegExp][] = [
  ["food", "places to eat", /\b(eat|eating|food|restaurants?|lunch|dinner|breakfast|brunch|hungry|burgers?|seafood|diner|cafes?)\b/],
  ["museum", "museums", /\b(museums?|galler(y|ies)|exhibitions?|art museum)\b/],
  ["music", "places for live music", /\b(music|concerts?|gigs?|shows?|orchestra|symphony|theat(er|re))\b/],
  ["shopping", "places to shop", /\b(shop|shops|shopping|stores?|boutiques?)\b/],
  ["outdoors", "places outdoors", /\b(outdoors?|outside|parks?|gardens?|nature|fresh air|beach|green)\b/],
];
/** Needs people ask about that cut across kinds. */
const NEEDS: [string, string, RegExp][] = [
  ["kids", "with a playground", /\b(kids?|child(ren)?|family|families|toddlers?|playground)\b/],
  ["dogs", "where dogs are welcome", /\b(dogs?|puppy|pets?)\b/],
  ["wheelchair", "with wheelchair access", /\b(wheel ?chairs?|accessible|accessibility|step free|strollers?|prams?)\b/],
  ["toilets", "with toilets", /\b(toilets?|restrooms?|bathrooms?|washrooms?)\b/],
  ["sunset", "for the view", /\b(sunsets?|views?|photos?|pictures?|selfies?|instagram)\b/],
  ["rain", "for a rainy day", /\b(rain(ing|y)?|indoors?|too hot|air ?con(ditioning)?)\b/],
  ["quiet", "that are quiet", /\b(quiet|peaceful|calm|relax(ing)?)\b/],
];

const flatM = (a: { lng: number; lat: number }, b: { lng: number; lat: number }) => {
  const x = (b.lng - a.lng) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180) * 111_320;
  const y = (b.lat - a.lat) * 110_574;
  return Math.hypot(x, y);
};
/** Streets aren't straight lines: about a quarter longer, at 80 metres a minute. */
export const walkMinutes = (metres: number) => Math.max(1, Math.round((metres * 1.25) / 80));
const join = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));

export function createTourGuide(places: readonly TourPlace[], town: string) {
  const byId = new Map(places.map((p) => [p.id, p]));
  const index = new TextIndex(places, (p) => [
    { text: `${p.name} ${(p.says ?? []).join(" ")}`, weight: 4, name: true },
    { text: p.tags.join(" "), weight: 2 },
    { text: `${p.address} ${p.line}`, weight: 0.7 },
  ]);
  const centre = { lng: places.reduce((n, p) => n + p.lng, 0) / places.length, lat: places.reduce((n, p) => n + p.lat, 0) / places.length };
  const near = (from: { lng: number; lat: number }, pool: readonly TourPlace[]) => [...pool].sort((a, b) => flatM(from, a) - flatM(from, b));

  /** The places named in a sentence, in the order they were said. */
  function named(text: string): TourPlace[] {
    const t = ` ${normalize(text)} `;
    const hits: { p: TourPlace; at: number; len: number }[] = [];
    for (const p of places) {
      for (const n of [p.name, ...(p.says ?? [])]) {
        const w = normalize(n).replace(/^the /, "");
        let at = t.indexOf(` ${w} `);
        if (at < 0) {
          const heard = w.length >= 8 ? nameInText(text, w) : null;
          if (heard) at = t.indexOf(` ${heard.said} `);
        }
        if (at >= 0) hits.push({ p, at, len: w.length });
      }
    }
    // "South Pointe Park Pier" also contains "South Pointe Park": the longest name at a spot wins.
    hits.sort((a, b) => b.len - a.len);
    const kept: typeof hits = [];
    for (const h of hits) {
      if (kept.some((k) => k.p === h.p || (h.at < k.at + k.len && k.at < h.at + h.len))) continue;
      kept.push(h);
    }
    return kept.sort((a, b) => a.at - b.at).map((k) => k.p);
  }

  const START: string[] = ["Plan me a one-hour walk", "Where can I eat?", "Somewhere for the kids"];
  const about = (p: TourPlace): TourAnswer => {
    const next = near(p, places.filter((x) => x.id !== p.id))[0];
    return {
      text: `${p.name}. ${p.line}`,
      ids: [p.id],
      chips: ["What's nearby?", ...(next ? [`Walk me to ${next.name}`] : []), "Plan me a one-hour walk"],
    };
  };
  const listOf = (pool: TourPlace[], label: string, from: { lng: number; lat: number }, whereabouts?: string): TourAnswer => {
    const found = near(from, pool).slice(0, 4);
    const first = found[0];
    const rest = found.slice(1).map((p) => p.name);
    return {
      text: `${pool.length === 1 ? "I know one" : `I know ${pool.length}`} ${pool.length === 1 ? label.replace(/^places /, "place ").replace(/museums$/, "museum") : label}${whereabouts ? `. Nearest to ${whereabouts}` : ""}: ${first.name}, at ${first.address}.${rest.length ? ` Then there's ${join(rest)}.` : ""}`,
      ids: found.map((p) => p.id),
      chips: [`Tell me about ${first.name}`, `Walk me to ${first.name}`, "Plan me a one-hour walk"],
    };
  };

  function answer(question: string, ctx: TourContext = {}): TourAnswer {
    const t = normalize(question);
    const here = ctx.at ? byId.get(ctx.at) : undefined;
    const from = here ?? centre;
    const spots = named(question);

    if (!t || /^(hi|hey|hello|help|good (morning|afternoon|evening))\b/.test(t) || /\bwhat can (you|i)\b/.test(t)) {
      return { text: `Hi! I know ${places.length} places around ${town}. Ask me where to eat, what's near somewhere, or for a walk that fits the time you have.`, ids: [], chips: START };
    }

    if (/\b(next|next stop|keep going|carry on|move on)\b/.test(t) && ctx.walk?.length) {
      const i = ctx.at ? ctx.walk.indexOf(ctx.at) : -1;
      const id = ctx.walk[i + 1];
      if (!id) return { text: "That was the last stop. Want another walk?", ids: [], chips: START };
      const p = byId.get(id)!;
      return { text: `Stop ${i + 2}: ${p.name}. ${p.line}`, ids: [id], chips: [i + 2 < ctx.walk.length ? "Next stop" : "Plan me a one-hour walk", "What's nearby?"] };
    }

    // "Plan me an hour", "a 90 minute walk", "walking tour of the museums"
    const planning = /\b(plan|tour|itinerary|a walk|walk that|one hour|an hour|half an hour|\d+ ?(minutes?|mins?|hours?|hrs?))\b/.test(t);
    if (planning && !/\b(walk|take|get|directions?) (me )?(to|from)\b/.test(t)) {
      const n = t.match(/(\d+) ?(minutes?|mins?|hours?|hrs?)/);
      const minutes = n ? Number(n[1]) * (/^h/.test(n[2]) ? 60 : 1) : /\bhalf an hour\b/.test(t) ? 30 : /\btwo hours?\b/.test(t) ? 120 : 60;
      const kind = KINDS.find(([, , re]) => re.test(t));
      const pool = kind && places.filter((p) => p.kind === kind[0]).length > 1 ? places.filter((p) => p.kind === kind[0]) : places;
      const start = spots[0] ?? here ?? byId.get(places[0].id)!;
      // Add the closest stop to the last one until walking plus ten minutes a stop fills the time.
      const stops = [start];
      let used = 10;
      const left = pool.filter((p) => p !== start);
      while (left.length && stops.length < 10) {
        const next = near(stops.at(-1)!, left)[0];
        const cost = walkMinutes(flatM(stops.at(-1)!, next)) + 10;
        if (used + cost > minutes && stops.length > 1) break;
        used += cost;
        stops.push(next);
        left.splice(left.indexOf(next), 1);
      }
      const ordered = orderStops(stops, [start.lng, start.lat]);
      return {
        text: `Here's a walk for about ${minutes >= 60 && minutes % 60 === 0 ? (minutes === 60 ? "an hour" : `${minutes / 60} hours`) : `${minutes} minutes`}, ${ordered.length} stops: ${join(ordered.map((p) => p.name))}. Say "next stop" when you're ready to move on.`,
        ids: ordered.map((p) => p.id),
        route: true,
        chips: ["Next stop", "Make it 30 minutes", "Where can I eat?"],
      };
    }

    // Directions
    if (/\b(walk|take|get|go|directions?|route|way|far|long|walking)\b/.test(t) && spots.length && /\b(to|from|far|between)\b/.test(t)) {
      const reversed = /\bto\b.*\bfrom\b/.test(t) && spots.length > 1;
      const to = spots.length > 1 ? (reversed ? spots[0] : spots[1]) : spots[0];
      const start = spots.length > 1 ? (reversed ? spots[1] : spots[0]) : here && here !== to ? here : near(to, places.filter((p) => p !== to))[0];
      const mins = walkMinutes(flatM(start, to));
      return {
        text: `${to.name} is about ${mins} ${mins === 1 ? "minute" : "minutes"} on foot from ${start.name}. I've drawn the way.`,
        ids: [start.id, to.id],
        route: true,
        chips: [`Tell me about ${to.name}`, "What's nearby?"],
      };
    }

    const kind = KINDS.find(([, , re]) => re.test(t));
    const need = NEEDS.find(([, , re]) => re.test(t));
    const wantsNear = /\b(near|nearby|nearest|close|closest|around|next to)\b/.test(t);
    const anchor = spots[0] ?? here;
    if (need) {
      const pool = places.filter((p) => p.tags.includes(need[0]));
      if (pool.length) return listOf(pool, `places ${need[1]}`, anchor ?? from, anchor?.name);
    }
    if (kind && !(spots.length && !wantsNear)) {
      const pool = places.filter((p) => p.kind === kind[0] || (kind[0] === "food" && p.tags.includes("eat")));
      if (pool.length) return listOf(pool.filter((p) => p !== anchor), kind[1], anchor ?? from, anchor?.name);
    }
    if (wantsNear && anchor) {
      const around = near(anchor, places.filter((p) => p !== anchor)).slice(0, 3);
      return {
        text: `Closest to ${anchor.name}: ${join(around.map((p) => `${p.name}, about ${walkMinutes(flatM(anchor, p))} min`))}.`,
        ids: [anchor.id, ...around.map((p) => p.id)],
        chips: [`Walk me to ${around[0].name}`, `Tell me about ${around[0].name}`],
      };
    }
    if (spots.length) return about(spots[0]);
    if (here && /\b(this|it|here|more|about)\b/.test(t)) return about(here);

    const best = index.search(question, { limit: 1, minCoverage: 0.5 })[0];
    if (best) return about(best.ref);
    return { text: `That isn't one of the ${places.length} places on this map, so I won't guess. Try one of these.`, ids: [], chips: START };
  }

  return { answer, start: START, place: (id: string) => byId.get(id) };
}
