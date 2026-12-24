/**
 * Runs the on-device guide: asks the brain (src/lib/guide-brain.ts) what a question
 * means, moves the map, and hands back what to say. Free, instant and offline-friendly:
 * only street search and routing touch the network.
 */
import { BASICS } from "@/lib/basics-data";
import { CATEGORIES, LOCATIONS, NEWS, PLACES, REGIONS, TIPS, isPlaced, locationById, placeById, regionById } from "@/lib/data";
import { formatDistance, formatDuration, haversineM } from "@/lib/geo-utils";
import { createBrain, type GuideContext, type Plan, type Reply } from "@/lib/guide-brain.ts";
import { huntLimit } from "@/lib/crew-client";
import { GOALS } from "@/lib/goals";
import { mapStore, type RouteState } from "@/lib/map-store";
import { MISSABLES } from "@/lib/missables-data";
import type { NamedPlace } from "@/lib/gazetteer.ts";
import { namedFocus, namedPlaces, namedSoon, showStreet } from "@/lib/named-places";
import { namedKey } from "@/lib/place-talk.ts";
import { progress } from "@/lib/progress";
import { REAL_PAGE, REAL_PLACES, realById, realFocus } from "@/lib/real-life";
import { SITE } from "@/lib/site";
import { itemTitle } from "@/lib/set-items.ts";
import { drawHunt, gamePlaceFocus, planRoute, resolveSpot, setItems, showItem, showSpot } from "@/lib/spots";

const brain = createBrain({
  name: SITE.guideName,
  locations: LOCATIONS,
  tips: TIPS,
  news: NEWS,
  regions: REGIONS,
  places: PLACES,
  categories: CATEGORIES,
  real: REAL_PLACES,
  goals: GOALS,
  basics: BASICS,
  missables: MISSABLES,
  named: namedPlaces,
});

export interface Answer {
  text: string;
  speak: string;
  chips: string[];
  link?: { href: string; label: string };
  /** What happened on the map, shown as a small tag above the answer. */
  did?: string;
  /** "stop" and friends: end hands-free listening. */
  hush?: boolean;
}

let memory: Omit<GuideContext, "found" | "center" | "zoom" | "maxStops"> = {};

function context(): GuideContext {
  const s = mapStore.get();
  const view = mapStore.view();
  const namedI = s.place?.named?.i ?? null;
  // "Take me there" ends at the district, street or address on screen. "Here" is where the map has its popup.
  const placeOpen = s.selectedId || namedI != null ? null : s.place ? "here" : (s.namedList?.street?.name ?? (s.selectedRegion ? regionById(s.selectedRegion)?.name : null) ?? null);
  // A shop that's open now is what "it" means, not the find they had open before.
  const last = namedI == null ? memory : { ...memory, pinId: null, item: null };
  return {
    ...last,
    namedI,
    placeOpen,
    pinId: s.selectedId ?? last.pinId,
    item: s.selectedId ? s.selectedItem : last.item,
    regionId: s.selectedRegion ?? memory.regionId,
    found: progress.get().found,
    center: view.center,
    zoom: view.zoom,
    maxStops: huntLimit(),
    trip: tripOnMap(s.route),
  };
}

function tripOnMap(route: RouteState | null): GuideContext["trip"] {
  if (!route) return null;
  if (route.stops) return { stops: route.stops.length };
  return { to: route.to.name, distance: formatDistance(route.distanceM), time: route.durationS != null ? `about ${formatDuration(route.durationS)}` : null };
}

/** Speech recognition offers several guesses: take the first one that means something on this map. */
export function bestHearing(alternatives: string[]): string {
  const ctx = context();
  const useful = alternatives.find((a) => {
    const act = brain.understand(a, ctx).act.type;
    return act !== "none" && act !== "place";
  });
  return useful ?? alternatives[0] ?? "";
}

export async function answer(question: string): Promise<Answer> {
  // The shops and buildings load with the panel. On a slow line the guide answers without them.
  await namedSoon(2500);
  return run(await placed(brain.understand(question, context())));
}

/** "Gas stations near Lincoln Road": the street search says where that is, and then the guide has the answer. */
async function placed(plan: Plan): Promise<Plan> {
  if (plan.act.type !== "around") return plan;
  const spot = await resolveSpot(plan.act.ask.near, undefined, { sure: true });
  return brain.nearSpot(plan.act.ask, spot.ok ? spot.end : null, context());
}

/** The answer, when it's shops, buildings or a street the question is after. Null, and nothing moves, when a find or a tip says more. */
export async function answerNamed(question: string): Promise<{ text: string; places: NamedPlace[] } | null> {
  const g = await namedSoon(4000);
  const plan = g && (await placed(brain.understand(question, context())));
  if (!plan || (plan.act.type !== "named" && plan.act.type !== "nameds")) return null;
  const places = plan.act.type === "named" ? [g.places[plan.act.i]] : plan.act.ids.map((i) => g.places[i]);
  return { text: (await run(plan)).text, places };
}

/** Tick off (or put back) a find by id, item key or name; no name means what's open. */
export const markFound = (name: string, opts: { value: boolean; whole?: boolean }): Promise<Answer> => run(brain.foundPlan(name, context(), opts));

async function run(plan: Plan): Promise<Answer> {
  // One-turn questions ("want it spoiled?", "from where?", "which chapter?") only wait for the very next answer.
  memory = { ...memory, spoilerFor: null, routeTo: null, asks: null, ...plan.remember };
  const { reply, did, link } = await carryOut(plan);
  return {
    text: reply.text,
    speak: reply.speak ?? reply.text,
    chips: reply.chips ?? [],
    did,
    link: link ?? plan.link,
    hush: plan.act.type === "hush",
  };
}

type Done = { reply: Reply; did?: string; link?: Answer["link"] };

async function carryOut({ act, reply }: Plan): Promise<Done> {
  switch (act.type) {
    case "none":
    case "hush":
    case "around":
      return { reply };

    case "pin": {
      const loc = locationById(act.id);
      if (!loc) return { reply };
      const open = mapStore.get();
      const item = act.item != null ? setItems.byKey(`${loc.id}/${act.item}`) : null;
      if (item) {
        if (open.selectedId !== loc.id || open.selectedItem !== item.i) showItem(item);
        return { reply, did: `Showing ${itemTitle(item)}` };
      }
      if (act.item === null && open.selectedId === loc.id && open.selectedItem != null) {
        mapStore.selectLocation(loc.id);
        return { reply, did: `Showing ${loc.name}` };
      }
      // A follow-up about the pin that's already open shouldn't move the camera again.
      if (mapStore.get().selectedId !== loc.id) mapStore.selectLocation(loc.id);
      return { reply, did: isPlaced(loc) ? `Showing ${loc.name}` : `Opened ${loc.name}` };
    }

    case "list": {
      const title = act.category
        ? `${CATEGORIES[act.category].plural}${act.region ? ` in ${regionById(act.region)?.name}` : ""}`
        : act.region
          ? `Everything in ${regionById(act.region)?.name}`
          : "What Sol found";
      mapStore.showList({ title, ids: act.ids });
      const shown = act.ids.filter((id) => {
        const loc = locationById(id);
        return loc && isPlaced(loc);
      }).length;
      return { reply, did: `${shown} on the map` };
    }

    case "region":
      mapStore.selectRegion(act.id);
      return { reply, did: `Flying to ${regionById(act.id)?.name}` };

    case "gameplace": {
      const p = placeById(act.id);
      if (!p) return { reply };
      mapStore.focusPlace(gamePlaceFocus(p));
      return { reply, did: `Flying to ${p.name}` };
    }

    case "place":
      return goToPlace(act.query);

    case "route":
      return route(act.to, act.from, act.mode);

    case "map":
      if (act.cmd === "in") mapStore.zoomIn();
      else if (act.cmd === "out") mapStore.zoomOut();
      else if (act.cmd === "tilt") mapStore.togglePitch();
      else if (act.cmd === "clear-route") mapStore.clearRoute();
      else {
        mapStore.resetFilters();
        mapStore.back();
        mapStore.clearRoute();
        mapStore.home();
      }
      return { reply };

    case "found":
      progress.setFound(act.ids, act.found);
      return { reply, did: act.found ? "Ticked off" : "Back on your list" };

    case "hunt":
      progress.startHunt(act.ids);
      await drawHunt(act.ids);
      return { reply, did: `Hunt ready: ${act.ids.length} stops` };

    case "named": {
      const p = namedPlaces()?.places[act.i];
      if (!p) return { reply };
      if (mapStore.get().place?.named?.i !== p.i) mapStore.focusPlace(namedFocus(p));
      return { reply, did: `Showing ${p.name}` };
    }

    case "nameds": {
      const g = namedPlaces();
      if (!g) return { reply };
      const road = act.street ? g.streetByKey(act.street) : null;
      if (road && !act.ids.length) {
        showStreet(road);
        return { reply, did: `Showing ${road.name}` };
      }
      mapStore.showNamed({ title: act.title, places: act.ids.map((i) => g.places[i]), street: road ?? undefined });
      return { reply, did: `${act.ids.length} on the map` };
    }

    case "real": {
      const p = realById(act.id);
      mapStore.showReal(p && realFocus(p));
      if (p) return { reply, did: `Showing ${p.real}`, link: { href: `${REAL_PAGE}#${p.id}`, label: "More about it" } };
      mapStore.back();
      mapStore.home();
      return { reply, did: `${REAL_PLACES.length} real places on the map`, link: { href: REAL_PAGE, label: "See the list" } };
    }

    case "link":
      return { reply, link: { href: act.href, label: act.label } };
  }
}

async function goToPlace(query: string): Promise<Done> {
  const spot = await resolveSpot(query);
  if (!spot.ok) {
    if (spot.reason === "unplaced") return { reply: brain.pinPlan(spot.loc, context()).reply };
    if (spot.reason === "unavailable") {
      return { reply: { text: "Street search isn't answering right now. I can still take you to any secret or in-game place.", chips: brain.startChips } };
    }
    return { reply: brain.miss().reply };
  }
  showSpot(spot);
  if (spot.kind === "pin") {
    memory.pinId = spot.loc.id;
    return { reply: brain.pinPlan(spot.loc, context()).reply, did: `Showing ${spot.loc.name}` };
  }
  if (spot.kind === "item") {
    memory = { ...memory, pinId: spot.item.loc.id, item: spot.item.i };
    return { reply: brain.itemPlan(spot.item, context()).reply, did: `Showing ${spot.end.name}` };
  }
  if (spot.kind === "street") {
    const plan = brain.understand(`what's on ${spot.street.name}`, context());
    return { reply: plan.reply, did: `${spot.street.count} on the map` };
  }
  if (spot.kind !== "place") return { reply: { text: `Here's ${spot.end.name}.` }, did: `Flying to ${spot.end.name}` };

  const p = spot.place;
  const shop = p.named && brain.entryPlan(namedKey(p.named), context());
  if (shop) {
    memory = { ...memory, pinId: null, item: null };
    return { reply: shop.reply, did: `Showing ${p.name}` };
  }
  memory = { ...memory, pinId: null, item: null, regionId: p.region, list: p.nearby.slice(0, 8), listPos: -1 };
  const region = regionById(p.region);
  const near = p.nearby
    .slice(0, 2)
    .map((id) => locationById(id)!)
    .map((l) => ({ name: l.name, d: isPlaced(l) ? formatDistance(haversineM([p.lng, p.lat], [l.lng, l.lat])) : "" }));
  const nearText = near.length ? ` Closest secret${near.length > 1 ? "s" : ""}: ${near.map((n) => `${n.name} (${n.d})`).join(" and ")}.` : "";
  return {
    did: `Flying to ${p.name}`,
    reply: {
      text: `${p.label}, on the real Florida streets this map stands on${region ? `. In the game, that's around ${region.name}` : ""}.${nearText}`,
      speak: `Here's ${p.name}${region ? `, around ${region.name}` : ""}.${near.length ? ` The closest secret is ${near[0].name}.` : ""}`,
      chips: [...near.map((n) => `Show ${n.name}`), "What's nearby?"],
    },
  };
}

async function route(to: string, from: string | undefined, mode: "driving" | "walking" | "cycling"): Promise<Done> {
  const res = await planRoute(to, from, mode);
  if (!res.ok) {
    if ("needOrigin" in res) {
      memory.routeTo = to;
      return { reply: { text: `Where are you starting from? Say "from" and a place, like "from the egg nest".`, chips: ["From Vice City", "From the airport"] } };
    }
    if (res.problem.reason === "unplaced") {
      return { reply: { text: `${res.problem.loc.name} isn't on the map yet, so I can't route you there. ${res.problem.loc.area ?? ""}`.trim() } };
    }
    if (res.problem.reason === "unavailable") return { reply: { text: "Street search isn't answering right now. Try a secret or an in-game place instead." } };
    return { reply: { text: `I couldn't find "${res.problem.query}" on the map.`, chips: ["What's nearby?", "Surprise me"] } };
  }
  const r = res.summary;
  const how = mode === "walking" ? "on foot" : mode === "cycling" ? "by bike" : "driving";
  const via = r.via.length ? ` via ${r.via.slice(0, 2).join(" and ")}` : "";
  return {
    did: `${r.distance} to ${r.to}`,
    reply: {
      text: `${r.from} to ${r.to}: ${r.distance}${r.time ? `, ${r.time} ${how}` : ""}${via}.${r.straight_line_only ? " Live street routing didn't answer, so that's a straight line." : " It follows real Florida roads, so use it as a guide: the game's streets differ."}`,
      speak: `${r.to} is ${r.distance} from ${r.from}${r.time ? `, ${r.time} ${how}` : ""}.${r.first_steps[0] && !r.straight_line_only ? ` ${r.first_steps[0]}.` : ""}`,
      chips: ["What's nearby?", "Clear the route"],
    },
  };
}

export const startChips = brain.startChips;
