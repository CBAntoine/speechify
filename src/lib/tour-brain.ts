/**
 * The guide behind every talking map: the same idea as Sol, for any list of real places.
 * Ask it something, get back what to say and what the map should do. No AI service, so it
 * can't invent a place that isn't on the list and costs nothing per question.
 *
 * Pure on purpose (no aliases, no browser APIs) so Node's test runner can load it.
 */
import { TextIndex, nameInText, normalize } from "./find.ts";
import { clockIn, openUntil, parseHours, sayNow, sayTime, sayWeek, type Week } from "./hours.ts";
import { orderStops } from "./hunt.ts";
import { kindsOf, type TalkingMap, type TourPlace } from "./tour-map.ts";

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
}
export interface TourContext {
  /** The place on screen. */
  at?: string | null;
  /** The route being followed. */
  walk?: string[];
  /** Where the visitor is, if they've shared it. */
  me?: Spot | null;
}

/** What the conversation is about once an answer has been given. */
export function nextContext(ctx: TourContext, a: TourAnswer): TourContext {
  if (a.overview) return { ...ctx, at: null };
  if (!a.ids.length) return ctx;
  if (a.plan) return { ...ctx, at: a.ids[0], walk: a.ids };
  const at = a.route ? a.ids.at(-1)! : a.ids[0];
  return { ...ctx, at, walk: a.ids.length === 1 && ctx.walk?.includes(at) ? ctx.walk : [] };
}

/** Needs people ask about that cut across kinds of place. A place counts if it's tagged with one, or named after it. */
const NEEDS: [string, string, RegExp][] = [
  ["kids", "for kids", /\b(kids?|child(ren)?|family|families|toddlers?|playground)\b/],
  ["dogs", "where dogs are welcome", /\b(dogs?|puppy|pets?)\b/],
  ["wheelchair", "with wheelchair access", /\b(wheel ?chairs?|accessible|accessibility|step free|strollers?|prams?)\b/],
  ["toilets", "with toilets", /\b(toilets?|restrooms?|bathrooms?|washrooms?)\b/],
  ["sunset", "for the view", /\b(sunsets?|views?|photos?|pictures?|selfies?|instagram)\b/],
  ["rain", "for a rainy day", /\b(rain(ing|y)?|indoors?|too hot|air ?con(ditioning)?)\b/],
  ["quiet", "that are quiet", /\b(quiet|peaceful|calm|relax(ing)?)\b/],
  ["free", "that are free", /\b(free|cost nothing|no charge)\b/],
];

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
  return `${h}${halves % 2 ? " and a half" : ""} hours`;
}
const join = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));
/** ", at 5 Market Square", or ", between 14th and 15th Streets". */
const whereIs = (address: string) => (!address ? "" : /^(between|near|next to|beside|by|at|on|off|behind|opposite|inside|corner of|just)\b/i.test(address) ? `, ${address[0].toLowerCase()}${address.slice(1)}` : `, at ${address}`);
const inRange = (words: string[]) => new RegExp(`\\b(${words.map((w) => normalize(w).replace(/ /g, " ?")).join("|")})\\b`);

/** Words that end plenty of names but mean something else in a question: "show me the way", "the center of town". */
const VAGUE = new Set("way street road avenue lane drive place map walk tour trail route town city village center centre area spot stop time day night view morning evening hour one best guide side end".split(" "));
/** What people call a place once they know it: "Whitby Abbey" is "the abbey", "Museum of Glass" is "the museum". */
const shortName = (name: string) => normalize(name).split(/ (?:of|at|in|on|and|for|by) /)[0].split(" ").at(-1) ?? "";

type GuideMap = Pick<TalkingMap, "places" | "town"> & Partial<Pick<TalkingMap, "travel" | "kinds" | "timezone" | "start" | "owner">>;

export function createTourGuide(map: GuideMap, now: () => Date = () => new Date()) {
  const { places, town } = map;
  const driving = map.travel === "driving";
  const Go = driving ? "Drive" : "Walk";
  const minutesFor = (m: number) => (driving ? driveMinutes(m) : walkMinutes(m));
  const byCar = driving ? "by car" : "on foot";
  const kinds = kindsOf(map).map((k) => ({ ...k, re: inRange(k.words) }));
  const byId = new Map(places.map((p) => [p.id, p]));
  const week = new Map<string, Week>();
  if (map.timezone) for (const p of places) if (parseHours(p.hours)) week.set(p.id, parseHours(p.hours)!);
  const clock = () => clockIn(map.timezone!, now());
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

  /** Short names that can only mean one place here: "the pier", if there's a single pier. */
  const shorts = new Map<TourPlace, string>();
  for (const p of places) {
    const w = shortName(p.name);
    const shared = others(p).some((x) => [x.name, ...(x.says ?? [])].some((n) => ` ${normalize(n)} `.includes(` ${w} `)));
    if (w.length > 2 && !VAGUE.has(w) && !shared && !normalize(town).split(" ").includes(w)) shorts.set(p, w);
  }

  /** The places named in a sentence, in the order they were said. */
  function named(text: string): TourPlace[] {
    const t = ` ${normalize(text)} `;
    const hits: { p: TourPlace; at: number; len: number }[] = [];
    for (const p of places) {
      for (const n of [p.name, ...(p.says ?? [])]) {
        const w = normalize(n).replace(/^the /, "");
        if (!w) continue;
        let at = t.indexOf(` ${w} `);
        if (at < 0) {
          const heard = w.length >= 8 ? nameInText(text, w) : null;
          if (heard) at = t.indexOf(` ${heard.said} `);
        }
        if (at >= 0) hits.push({ p, at, len: w.length });
      }
      const short = shorts.get(p);
      const at = short ? t.indexOf(` the ${short} `) : -1;
      if (at >= 0) hits.push({ p, at: at + 4, len: short!.length });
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
  function areaIn(text: string): string | undefined {
    const t = ` ${normalize(text)} `;
    return [...areas].sort((a, b) => b.length - a.length).find((a) => t.includes(` ${normalize(a).replace(/^the /, "")} `));
  }

  const PLAN = driving ? "Plan me a day out" : "Plan me a one-hour walk";
  const start: string[] = map.start?.length
    ? map.start
    : [
        PLAN,
        ...(places.some((p) => p.kind === "food") ? ["Where can I eat?"] : []),
        ...(places.filter((p) => p.tags.includes("kids")).length > 1 ? ["Somewhere for the kids"] : []),
        ...(week.size > 2 ? ["What's open now?"] : []),
        `Tell me about ${places[0]?.name}`,
      ].slice(0, 3);

  const openLine = (p: TourPlace) => (week.has(p.id) ? ` ${sayNow(week.get(p.id)!, clock())}` : "");
  const about = (p: TourPlace): TourAnswer => {
    const next = near(p, others(p))[0];
    return {
      text: `${p.name}. ${p.line}${openLine(p)}`,
      ids: [p.id],
      chips: ["What's nearby?", ...(next ? [`${Go} me to ${next.name}`] : []), PLAN],
    };
  };
  /** "I know 4 places to eat. Nearest to the pier: ..." */
  const listOf = (pool: TourPlace[], label: string, one: string, from: Spot, whereabouts?: string, anchor?: TourPlace): TourAnswer => {
    const isOne = !!anchor && pool.includes(anchor) && pool.length > 1;
    const found = near(from, isOne ? pool.filter((p) => p !== anchor) : pool).slice(0, 4);
    const first = found[0];
    const rest = found.slice(1).map((p) => p.name);
    const nearest = isOne ? `. ${anchor.name} is one, and the next closest is ` : whereabouts && pool.length > 1 ? `. Nearest to ${whereabouts}: ` : ": ";
    return {
      text: `${pool.length === 1 ? `I know one ${one}` : `I know ${pool.length} ${label}`}${nearest}${first.name}${whereIs(first.address)}.${rest.length ? ` Then there's ${join(rest)}.` : ""}`,
      ids: found.map((p) => p.id),
      chips: [`Tell me about ${first.name}`, `${Go} me to ${first.name}`, PLAN],
    };
  };
  const askWhere: TourAnswer = { text: "Share your location and I'll work it out from where you're standing. Or tell me which place you're next to.", ids: [], needs: "location", chips: start };

  function plan(t: string, spots: TourPlace[], here: TourPlace | undefined, me: Spot | null, area: string | undefined): TourAnswer {
    const n = t.match(/(\d+) ?(minutes?|mins?|hours?|hrs?)/);
    const minutes = n
      ? Math.min(720, Number(n[1]) * (/^h/.test(n[2]) ? 60 : 1))
      : /\bhalf an hour\b/.test(t)
        ? 30
        : /\btwo hours?\b/.test(t)
          ? 120
          : /\bthree hours?\b/.test(t)
            ? 180
            : /\bhalf (a )?day\b|\b(morning|afternoon|evening)\b/.test(t)
              ? 240
              : /\bday\b/.test(t) || driving
                ? 480
                : 60;
    const stay = driving ? 35 : 10;
    const inArea = area ? places.filter((p) => p.area === area) : places;
    const kind = kinds.find((k) => k.re.test(t) && inArea.filter((p) => p.kind === k.id).length > 1);
    const pool = kind ? inArea.filter((p) => p.kind === kind.id) : inArea;
    const first = spots[0] ?? (here && pool.includes(here) ? here : undefined) ?? (me ? near(me, pool)[0] : pool[0]);
    // Add the closest stop to the last one until travel plus time at each stop fills the time.
    const stops = [first];
    let used = stay;
    const left = pool.filter((p) => p !== first);
    while (left.length && stops.length < 10) {
      const next = near(stops.at(-1)!, left)[0];
      const cost = minutesFor(flatM(stops.at(-1)!, next)) + stay;
      if (used + cost > minutes && stops.length > 1) break;
      used += cost;
      stops.push(next);
      left.splice(left.indexOf(next), 1);
    }
    const ordered = orderStops(stops, [first.lng, first.lat]);
    if (ordered.length < 2) return about(first);
    const what = driving ? "drive" : "walk";
    return {
      text: `Here's a ${what} for ${minutes === 480 ? "a day" : `about ${sayMinutes(minutes)}`}, ${ordered.length} stops: ${join(ordered.map((p) => p.name))}. Say "next stop" when you're ready to move on.`,
      ids: ordered.map((p) => p.id),
      route: true,
      plan: true,
      chips: ["Next stop", driving ? "Make it half a day" : "Make it 30 minutes", ...(places.some((p) => p.kind === "food") ? ["Where can I eat?"] : [])],
    };
  }

  function answer(question: string, ctx: TourContext = {}): TourAnswer {
    const t = normalize(question);
    /** Without "show me", which isn't a question about shows. */
    const topic = t.replace(/\bshow (me|us)\b/g, " ");
    const kind = kinds.find((k) => k.re.test(topic));
    const here = ctx.at ? byId.get(ctx.at) : undefined;
    const away = !!ctx.me && farAway(ctx.me);
    const me = ctx.me && !away ? ctx.me : null;
    const from: Spot = here ?? me ?? centre;
    const spots = named(question);
    const area = areaIn(question);

    if (!t || /^(hi|hey|hello|help|good (morning|afternoon|evening))\b/.test(t) || /\bwhat can (you|i)\b/.test(t)) {
      return { text: `Hi! I know ${places.length} places around ${town}. Ask me where to eat, what's near somewhere, or for a ${driving ? "day out" : "walk that fits the time you have"}.`, ids: [], chips: start };
    }
    if (/^(thanks?|thank you|cheers|great|perfect|cool|nice)\b/.test(t) && t.split(" ").length < 5) return { text: "You're welcome. Ask me anything else.", ids: [], chips: start };
    if (/\bwho (made|built|runs|owns) (this|the) (map|guide)\b/.test(t) && map.owner) return { text: `This map belongs to ${map.owner.name}.`, ids: [], chips: start };
    if (/\b(show|see|list|what are|name) (me |us )?(all|everything|every)\b|\bhow many places\b/.test(t) && !spots.length && !kind) {
      const pool = area ? places.filter((p) => p.area === area) : places;
      return { text: `There are ${pool.length} places${area ? ` in ${area}` : ""}. Tap any pin, or ask me about one.`, ids: pool.map((p) => p.id), overview: true, chips: start };
    }

    if (/\b(next|next stop|keep going|carry on|move on)\b/.test(t) && !/\bnext to\b/.test(t) && ctx.walk?.length) {
      const i = ctx.at ? ctx.walk.indexOf(ctx.at) : -1;
      const id = ctx.walk[i + 1];
      if (!id) return { text: "That was the last stop. Want another one?", ids: [], chips: start };
      const p = byId.get(id)!;
      return { text: `Stop ${i + 2}: ${p.name}. ${p.line}${openLine(p)}`, ids: [id], chips: [i + 2 < ctx.walk.length ? "Next stop" : PLAN, "What's nearby?"] };
    }

    // Opening times come before directions and lists: "when does the museum open", "what's open now"
    const askHours = /\b(open|opens|opening|close|closes|closed|closing|hours|shut|shuts)\b/.test(t);
    if (askHours) {
      const whole = /^(whats|what is|what are|which|where|anything|anywhere|somewhere|show)\b/.test(t);
      const p = spots[0] ?? (!whole && (/\b(it|this|here|there|they)\b/.test(t) || t.split(" ").length < 4) ? here : undefined);
      if (p) {
        if (!week.has(p.id)) return { ...about(p), text: `I don't have opening times for ${p.name}.${p.link ? " The link below should have them." : ""}` };
        const now = sayNow(week.get(p.id)!, clock());
        return { ...about(p), text: `${p.name}: ${now[0].toLowerCase()}${now.slice(1)}${now.startsWith("Open all") ? "" : ` ${sayWeek(week.get(p.id)!)}`}` };
      }
      if (/\b(what|whats|which|where|anywhere|anything|somewhere|still|now)\b/.test(t)) {
        if (!week.size) return { text: "I don't have opening times for this map yet.", ids: [], chips: start };
        const at = clock();
        const open = places.filter((x) => week.has(x.id) && openUntil(week.get(x.id)!, at) !== null && (!kind || x.kind === kind.id) && (!area || x.area === area));
        if (!open.length) return { text: `None of the ${kind ? kind.label : "places"} I have opening times for ${kind ? "are" : "is"} open right now.`, ids: [], chips: start };
        const found = near(from, open).slice(0, 4);
        return {
          text: `Usually open now: ${join(found.map((x) => `${x.name} ${sayNow(week.get(x.id)!, at).startsWith("Open all") ? "all day" : `until ${sayTime(openUntil(week.get(x.id)!, at)!)}`}`))}.`,
          ids: found.map((x) => x.id),
          chips: [`Tell me about ${found[0].name}`, `${Go} me to ${found[0].name}`, PLAN],
        };
      }
    }

    const nearMe = /\b(near|nearest to|closest to|close to|around|from) (me|here|us)\b|\bwhere (am i|are we)\b|\bmy location\b|\bwhere i am\b/.test(t) && !(here && /\bhere\b/.test(t) && !/\bme\b/.test(t));

    // "Plan me an hour", "a 90 minute walk", "make it half a day"
    const planning = /\b(plan|tour|itinerary|a walk|a drive|road trip|day out|day trip|half (a )?day|walk that|one hour|an hour|half an hour|\d+ ?(minutes?|mins?|hours?|hrs?))\b/.test(t);
    if (planning && !/\b(walk|take|get|drive|directions?|far|long|route) (me |is it )?(to|from)\b/.test(t)) return plan(t, spots, here, me, area);

    // Directions: "walk me to the pier", "how far is it from the museum to the beach", "take me there"
    const wantsWay = /\b(walk|take|get|go|drive|directions?|route|way|far|long|walking|driving)\b/.test(t);
    const there = /\b(there|it|this place)\b/.test(t) && !spots.length ? here : undefined;
    if (wantsWay && (spots.length || there) && (/\b(to|from|far|between|there)\b/.test(t) || there)) {
      const reversed = /\bto\b.*\bfrom\b/.test(t) && spots.length > 1;
      const to = there ?? (spots.length > 1 ? (reversed ? spots[0] : spots[1]) : spots[0]);
      const fromThere = /\bfrom (there|it|this|that)\b/.test(t);
      const begin = spots.length > 1 ? (reversed ? spots[1] : spots[0]) : here && here !== to && (!me || fromThere) ? here : null;
      if (!begin && me) {
        const mins = minutesFor(flatM(me, to));
        return { text: `${to.name} is about ${sayMinutes(mins)} ${byCar} from where you are. I've drawn the way.`, ids: [to.id], route: true, fromMe: true, chips: [`Tell me about ${to.name}`, "What's nearby?"] };
      }
      if (!begin && there) return askWhere;
      const start = begin ?? near(to, others(to))[0];
      const mins = minutesFor(flatM(start, to));
      return {
        text: `${to.name} is about ${sayMinutes(mins)} ${byCar} from ${start.name}. I've drawn the way.`,
        ids: [start.id, to.id],
        route: true,
        chips: [`Tell me about ${to.name}`, "What's nearby?"],
      };
    }

    const need = NEEDS.find(([, , re]) => re.test(topic));
    const wantsNear = nearMe || /\b(near|nearby|nearest|close|closest|around|next to)\b/.test(t);
    if (nearMe && !ctx.me) return askWhere;
    const anchor = spots[0] ?? (nearMe ? undefined : here);
    const base = anchor ?? me ?? centre;
    const whereabouts = anchor?.name ?? (nearMe && me ? "you" : undefined);
    const farNote = nearMe && away ? `You're a long way from ${town}, so I'll start from the middle of the map. ` : "";
    const say = (a: TourAnswer): TourAnswer => (farNote ? { ...a, text: farNote + a.text } : a);
    const inArea = (p: TourPlace) => !area || p.area === area;
    // A hotel with a restaurant counts as somewhere to eat, if it's tagged that way.
    const isKind = (p: TourPlace) => p.kind === kind!.id || p.tags.some((x) => kind!.words.includes(normalize(x)));
    const kindPool = kind ? places.filter((p) => inArea(p) && p !== anchor && isKind(p)) : [];

    if (need) {
      const pool = places.filter((p) => inArea(p) && (p.tags.includes(need[0]) || need[2].test(normalize(p.name))));
      if (pool.length) return say(listOf(pool, `places ${need[1]}`, `place ${need[1].replace(/^that are /, "that's ")}`, base, whereabouts, anchor));
    }
    if (kindPool.length && !(spots.length && !wantsNear)) {
      const suffix = area && !anchor ? ` in ${area}` : "";
      return say(listOf(kindPool, kind!.label + suffix, kind!.one + suffix, base, whereabouts));
    }
    if (wantsNear && (anchor || nearMe)) {
      const around = near(base, places.filter((p) => p !== anchor)).slice(0, 3);
      if (!around.length) return about(anchor!);
      return say({
        text: `Closest to ${anchor?.name ?? (me ? "you" : `the middle of ${town}`)}: ${join(around.map((p) => `${p.name} (${minutesFor(flatM(base, p))} min)`))}.`,
        ids: [...(anchor ? [anchor.id] : []), ...around.map((p) => p.id)],
        chips: [`${Go} me to ${around[0].name}`, `Tell me about ${around[0].name}`],
      });
    }
    if (spots.length) return about(spots[0]);
    if (area) {
      const pool = places.filter((p) => p.area === area);
      if (pool.length === 1) return about(pool[0]);
      const shown = pool.slice(0, 5).map((p) => p.name);
      return {
        text: `I know ${pool.length} places in ${area}: ${join(pool.length > 5 ? [...shown, `${pool.length - 5} more`] : shown)}.`,
        ids: pool.map((p) => p.id),
        overview: true,
        chips: [`Tell me about ${pool[0].name}`, ...(pool.length > 2 ? [`Plan me a ${driving ? "day" : "walk"} in ${area}`] : [])],
      };
    }
    const wanted = kind || need;
    if (here && !wanted && /\b(this|it|here|more|about|there)\b/.test(t)) return about(here);
    const best = index.search(question, { limit: 1, minCoverage: 0.5 })[0];
    // "Any museums?" on a map without one: say so, unless the word is part of a place's own name.
    if (best && (!wanted || best.nameCoverage >= 0.5)) return about(best.ref);
    if (wanted) {
      const said = kind?.words.find((w) => ` ${topic} `.includes(` ${w} `));
      const what = kind?.id === "help" ? `anything about ${said ?? "that"}` : `any ${kind ? kind.label : `places ${need![1]}`}`;
      return { text: `I don't know ${what}${area ? ` in ${area}` : " on this map"}.`, ids: [], chips: start };
    }
    return { text: `That isn't one of the ${places.length} places on this map, so I won't guess. Try one of these.`, ids: [], chips: start };
  }

  return { answer, start, areas, place: (id: string) => byId.get(id), openNow: (id: string) => (week.has(id) ? sayNow(week.get(id)!, clock()) : "") };
}
