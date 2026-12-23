/**
 * Client tools the ElevenLabs agent can call. Names and parameters must match
 * the client-tool definitions on the agent (ElevenLabs dashboard → Sol → Tools; see README).
 * Each handler acts on the map and returns compact JSON for the agent to speak from.
 */
import {
  CATEGORIES,
  CONFIDENCE,
  LOCATIONS,
  NEWS,
  REGIONS,
  gridRef,
  isPlaced,
  latestNews,
  locationById,
  placeByName,
  regionById,
  resolveRegion,
  searchLocations,
  searchTips,
  whereIs,
} from "@/lib/data";
import { REAL_CONFIDENCE, realById, realTwin } from "@/lib/real-life";
import { gameAddress, kindWord, realLine, spotLine, type NamedPlace } from "@/lib/gazetteer.ts";
import { mapStore } from "@/lib/map-store";
import { namedPlaces } from "@/lib/named-places";
import { pinsNear } from "@/lib/near";
import { formatDistance, haversineM, type TravelMode } from "@/lib/geo-utils";
import { progress } from "@/lib/progress";
import { codesOf, itemKey, itemTitle, itemsOf, type SetItem } from "@/lib/set-items.ts";
import { SITE } from "@/lib/site";
import { gamePlaceFocus, planRoute, resolveFind, resolveSpot, setItems, showItem, showSpot, type Spot } from "@/lib/spots";
import type { CategoryId, Confidence, MapLocation } from "@/lib/types";
import { answer, answerNamed, markFound } from "./instant-guide";

export type ToolLog = (text: string) => void;

const CATEGORY_IDS = Object.keys(CATEGORIES) as CategoryId[];

function asCategory(v: unknown): CategoryId | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.toLowerCase().trim().replace(/s$/, "");
  return CATEGORY_IDS.find(
    (c) => c === s || c.replace("-", " ") === s || CATEGORIES[c].label.toLowerCase() === s || CATEGORIES[c].plural.toLowerCase().startsWith(s),
  );
}

function asConfidence(v: unknown): Confidence | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.toLowerCase().trim();
  return (Object.keys(CONFIDENCE) as Confidence[]).find((c) => c === s);
}

function brief(l: MapLocation) {
  return {
    id: l.id,
    name: l.name,
    category: CATEGORIES[l.category].label,
    where: whereIs(l),
    region: regionById(l.region)?.name ?? "all over Leonida",
    confidence: l.confidence,
    on_map: isPlaced(l),
    grid: gridRef(l.lng, l.lat),
    summary: l.summary,
  };
}

const itemBrief = (x: SetItem) => ({ id: itemKey(x), name: x.point.name, place: x.point.place });

/** Everything the guide page says, so the agent can answer follow-ups without another call. */
function full(l: MapLocation) {
  const items = itemsOf(l);
  return {
    ...brief(l),
    area: l.area,
    placement: l.placement,
    codes: l.codes?.map((c) => ({ for: c.label, code: c.code, note: c.note })) ?? [],
    details: l.details.slice(0, 6),
    steps: l.steps ?? [],
    requirements: [...(l.requirements ?? []), ...(l.chapter ? [`Chapter ${l.chapter} or later`] : [])],
    missable: !!l.missable,
    rewards: l.rewards ?? [],
    ...(items.length > 1
      ? { items_total: l.points!.length, items: items.slice(0, 12).map(itemBrief), items_note: "This is a set. Pass an item's id or name to show_location to open just that one." }
      : {}),
    spoiler: !!l.spoiler,
    sources: l.sources.map((s) => s.label),
    note: CONFIDENCE[l.confidence].help,
  };
}

/** One item of a set: where to look, plus the set it belongs to. */
function oneItem(x: SetItem) {
  const { loc: l, point: p } = x;
  return {
    found: true,
    type: "item",
    id: itemKey(x),
    name: itemTitle(x),
    place: p.place,
    where_to_look: p.area,
    codes: codesOf(x).map((c) => ({ for: c.label, code: c.code, note: c.note })),
    part_of: { id: l.id, name: l.name, items: l.points!.length, summary: l.summary, steps: l.steps ?? [], rewards: l.rewards ?? [], codes_for_other_spots: l.codes?.filter((c) => c.spot !== x.i).map((c) => ({ for: c.label, code: c.code })) ?? [] },
    confidence: l.confidence,
    note: CONFIDENCE[l.confidence].help,
  };
}

const secretsNear = (ids: readonly string[], lng: number, lat: number) =>
  ids.slice(0, 5).map((id) => {
    const l = locationById(id)!;
    return { id, name: l.name, distance: isPlaced(l) ? formatDistance(haversineM([lng, lat], [l.lng, l.lat])) : null };
  });

const namedBrief = (p: NamedPlace) => ({ name: p.name, kind: kindWord(p.kind, 1), where: gameAddress(p), ...(p.inside ? { can_go_in: true } : {}) });

/** A shop, bar, hotel or building that has a name in the game but no secret of its own. */
const namedFull = (p: NamedPlace) => ({
  found: true,
  type: "named_place_in_the_game",
  ...namedBrief(p),
  sign_says: p.note,
  can_go_in: p.inside ? true : "not known",
  based_on: realLine(p) ?? "Nobody has matched it to a real building yet.",
  about_the_pin: spotLine(p),
  nearby_secrets: secretsNear(pinsNear([p.lng, p.lat], 1.2), p.lng, p.lat),
});

const json = (v: unknown) => JSON.stringify(v);

function problem(p: Exclude<Spot, { ok: true }>) {
  if (p.reason === "unplaced") {
    return { found: true, ...brief(p.loc), on_map: false, message: `${p.loc.name} isn't placed on the map yet, so there's nothing to fly to.` };
  }
  if (p.reason === "unavailable") return { found: false, message: "Street search is offline right now. Try a pin or region name." };
  return { found: false, message: `Couldn't find "${p.query}" on the map.` };
}

const asMode = (v: unknown): TravelMode => (v === "walking" || v === "cycling" ? v : "driving");

export function makeVoiceTools(log: ToolLog) {
  return {
    show_location: (params: { location?: string; id?: string; name?: string }) => {
      const key = String(params.location || params.id || params.name || "");
      const hit = key ? resolveFind(key) : null;
      if (!hit) return json({ found: false, message: `Nothing on the map matches "${key}". Try search_map with fewer words.` });
      const { loc, item } = hit;
      if (item) {
        showItem(item);
        log(`📍 Showing ${itemTitle(item)}`);
        return json(oneItem(item));
      }
      mapStore.selectLocation(loc.id);
      log(isPlaced(loc) ? `📍 Showing ${loc.name}` : `📌 Opened ${loc.name} (not on the map yet)`);
      return json({ found: true, ...full(loc) });
    },

    search_map: async (params: { query?: string; category?: string; region?: string; confidence?: string; limit?: number }) => {
      const category = asCategory(params.category);
      // "Bars" in "Crosstown", "hospital": places, not secrets. The free guide knows which of the two says more.
      const named = params.query && !category && !params.confidence ? await answerNamed([params.query, params.region && `in ${params.region}`].filter(Boolean).join(" ")) : null;
      if (named) {
        log(`🔎 Found ${named.places.length} ${named.places.length === 1 ? "place" : "places"}`);
        return json({
          total: named.places.length,
          type: "named_places_in_the_game",
          answer: named.text,
          places: named.places.slice(0, 8).map(namedBrief),
          secrets_that_mention_it: searchLocations({ query: params.query }).slice(0, 3).map((l) => ({ id: l.id, name: l.name, where: whereIs(l) })),
        });
      }
      // "Little Cuba" is a place, not a region: look around it instead of searching everywhere.
      const place = params.region ? placeByName(params.region) : undefined;
      const region = params.region && (!place || place.type === "region" || place.type === "county" || resolveRegion(params.region)?.name === place.name) ? resolveRegion(params.region) : undefined;
      const around = place && !region ? new Set(gamePlaceFocus(place).nearby) : null;
      const confidence = asConfidence(params.confidence);
      const results = searchLocations({
        query: params.query,
        categories: category ? [category] : undefined,
        regions: region ? [region.id] : undefined,
        confidence: confidence ?? "all",
      }).filter((l) => !around || around.has(l.id));
      const limit = Math.min(Math.max(Number(params.limit) || 8, 1), 15);
      const top = results.slice(0, limit);
      mapStore.setFilters({ categories: category ? [category] : [], confidence: confidence ?? "all" });
      mapStore.highlight(
        top.filter(isPlaced).map((l) => l.id),
        { fit: !region },
      );
      if (region) mapStore.selectRegion(region.id);
      log(`🔎 Found ${results.length} ${results.length === 1 ? "match" : "matches"}`);
      return json({
        total: results.length,
        results: top.map((l) => {
          const items = params.query ? setItems.within(l.id, params.query, 3).map(itemBrief) : [];
          return { ...brief(l), ...(l.codes?.length ? { has_code: true } : {}), ...(items.length ? { matching_items: items } : {}) };
        }),
      });
    },

    focus_region: (params: { region?: string; name?: string }) => {
      const r = resolveRegion(String(params.region || params.name || ""));
      if (!r) return json({ found: false, regions: REGIONS.map((x) => x.name) });
      mapStore.selectRegion(r.id);
      log(`🗺️ Flying to ${r.name}`);
      const pins = searchLocations({ regions: [r.id] });
      const byCategory: Record<string, number> = {};
      for (const l of pins) byCategory[CATEGORIES[l.category].plural] = (byCategory[CATEGORIES[l.category].plural] ?? 0) + 1;
      return json({
        found: true,
        name: r.name,
        tagline: r.tagline,
        description: r.description.join(" "),
        pins_total: pins.length,
        pins_by_category: byCategory,
        // Vice City alone has 77, far more than anyone wants to hear. search_map has the rest.
        some_pins: pins.slice(0, 10).map((l) => ({ id: l.id, name: l.name, category: CATEGORIES[l.category].label, confidence: l.confidence })),
      });
    },

    get_latest_news: (params: { topic?: string; limit?: number }) => {
      const limit = Math.min(Math.max(Number(params.limit) || 5, 1), 10);
      const items = latestNews(limit, params.topic);
      log("📰 Pulled today's intel");
      return json({
        updated_at: NEWS.updatedAt,
        brief: NEWS.brief ? { headline: NEWS.brief.headline, points: NEWS.brief.bullets.map((b) => b.text) } : null,
        items: items.map((i) => ({ title: i.title, source: i.source, date: i.publishedAt.slice(0, 10), summary: i.summary })),
      });
    },

    get_tips: (params: { topic?: string; query?: string; limit?: number }) => {
      const limit = Math.min(Math.max(Number(params.limit) || 5, 1), 10);
      const tips = searchTips({ topic: params.topic, query: params.query }).slice(0, limit);
      log("💡 Pulled tips");
      return json({
        tips: tips.map((t) => ({ title: t.title, advice: t.body, confidence: t.confidence })),
      });
    },

    go_to_place: async (params: { place?: string; query?: string; name?: string }) => {
      const q = String(params.place || params.query || params.name || "");
      const spot = await resolveSpot(q);
      if (!spot.ok) return json(problem(spot));
      showSpot(spot);
      if (spot.kind === "pin") {
        log(`📍 Showing ${spot.loc.name}`);
        return json({ found: true, type: "pin", ...full(spot.loc) });
      }
      if (spot.kind === "item") {
        log(`📍 Showing ${itemTitle(spot.item)}`);
        return json(oneItem(spot.item));
      }
      if (spot.kind === "region") {
        log(`🗺️ Flying to ${spot.region.name}`);
        return json({ found: true, type: "region", name: spot.region.name, tagline: spot.region.tagline });
      }
      if (spot.kind === "place") {
        const p = spot.place;
        log(`📍 ${p.name}`);
        if (p.named) return json(namedFull(p.named));
        const real = realById(p.realId);
        if (real) {
          return json({
            found: true,
            type: "real_place_behind_the_game",
            name: real.real,
            city: real.city,
            in_the_game: real.inGame,
            what_matches: real.match,
            visiting: real.visit ?? null,
            how_sure: REAL_CONFIDENCE[real.confidence].label,
          });
        }
        return json({
          found: true,
          type: p.inGame ? "in_game_place" : "real_world_place",
          name: p.name,
          where: p.label,
          kind: p.kind,
          about: p.about,
          in_real_life: (p.inGame && realTwin(p.name)?.text) || undefined,
          leonida_region: regionById(p.region)?.name ?? null,
          nearby_pins: secretsNear(p.nearby, p.lng, p.lat),
          note: p.inGame
            ? "A place in the game. Its spot on this map is worked out from written descriptions, so it's approximate."
            : "A real-world spot on the stand-in map; the in-game layout differs.",
        });
      }
      if (spot.kind === "street") {
        const s = spot.street;
        log(`🗺️ ${s.name}`);
        return json({
          found: true,
          type: "street_in_the_game",
          name: s.name,
          districts: s.areas.map((a) => a.name),
          named_places_on_it: s.count,
          some_of_them: (namedPlaces()?.on(s) ?? []).slice(0, 8).map(namedBrief),
          real_road_it_follows: s.road ?? "not known",
        });
      }
      return json({ found: true, type: "current_view", name: spot.end.name });
    },

    plan_route: async (params: { destination?: string; to?: string; origin?: string; from?: string; mode?: string }) => {
      const dest = String(params.destination || params.to || "");
      if (!dest) return json({ ok: false, message: "Which destination?" });
      log("🧭 Planning a route…");
      const res = await planRoute(dest, params.origin || params.from, asMode(params.mode));
      if (!res.ok) {
        if ("needOrigin" in res) return json({ ok: false, message: `Ask where they're starting from; the map is already on ${res.to}.` });
        return json({ ok: false, ...problem(res.problem) });
      }
      log(`🧭 ${res.summary.distance} to ${res.summary.to}`);
      return json({ ok: true, ...res.summary });
    },

    /** The free guide's own planner, so a hunt has the same rules and the same size either way. */
    plan_hunt: async (params: { minutes?: number; area?: string; category?: string }) => {
      const category = asCategory(params.category);
      const minutes = Number(params.minutes) ? Math.min(Math.max(Math.round(Number(params.minutes)), 10), 240) : 0;
      const before = progress.get().hunt;
      const plan = await answer(
        ["plan me a hunt", category && `for ${CATEGORIES[category].plural}`, params.area && `in ${params.area}`, minutes && `with ${minutes} minutes`].filter(Boolean).join(" "),
      );
      const hunt = progress.get().hunt;
      if (!hunt || hunt === before) return json({ ok: false, message: plan.text });
      log(`🧭 Hunt ready: ${hunt.ids.length} stops`);
      return json({ ok: true, stops: hunt.ids.map((id) => locationById(id)!).map((l) => ({ id: l.id, name: l.name, where: whereIs(l), confidence: l.confidence })) });
    },

    /** 100% completion and trophies: the free guide knows both lists and this visitor's ticks. */
    trophies_and_completion: async (params: { question?: string }) => {
      const question = String(params.question ?? "").trim();
      if (!question) return json({ ok: false, message: "Ask about a trophy or about 100% completion." });
      // Names alone ("Ten Pin") need the word, or they'd be looked up on the map.
      const about = /troph|achievement|platinum|100|hundred|percent|completion|miss|story|gamerscore/i.test(question) ? question : `${question} trophy`;
      const res = await answer(about);
      log(res.did ? `🏆 ${res.did}` : "🏆 Checked the list");
      return json({ ok: true, answer: res.text, ...(res.link ? { more_on: `${SITE.url}${res.link.href}` } : {}) });
    },

    /** The quick answers, how many there are of something, and questions about this site. The free guide knows them all. */
    game_facts: async (params: { question?: string }) => {
      const question = String(params.question ?? "").trim();
      if (!question) return json({ ok: false, message: "Ask a question about the game or this site." });
      const res = await answer(question);
      log(res.did ? `💬 ${res.did}` : "💬 Looked it up");
      return json({ ok: true, answer: res.text, ...(res.link ? { more_on: `${SITE.url}${res.link.href}` } : {}) });
    },

    /** Same rules as typing "found it": sure of the name, and never a whole collection by accident. */
    mark_found: async (params: { location?: string; found?: boolean; whole_set?: boolean }) => {
      const before = progress.get().found;
      const res = await markFound(String(params.location ?? ""), { value: params.found !== false, whole: params.whole_set === true });
      const have = progress.get().found;
      if (res.did) log(`${params.found === false ? "↩︎" : "✅"} ${res.did}`);
      return json({ ok: have !== before || /^Already/.test(res.text), message: res.text, total_found: LOCATIONS.filter((l) => have.has(l.id)).length, total: LOCATIONS.length });
    },

    reset_map: () => {
      mapStore.resetFilters();
      mapStore.back();
      mapStore.clearRoute();
      mapStore.home();
      log("↺ Reset the map");
      return json({ ok: true });
    },
  };
}

export type VoiceTools = ReturnType<typeof makeVoiceTools>;
