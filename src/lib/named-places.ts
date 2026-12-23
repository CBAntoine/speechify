"use client";

/** The shops, bars, hotels and buildings with a name in the game, in the browser. The list is big, so it only loads when something needs it. */
import { useEffect, useState } from "react";
import { gameAddress, type Gazetteer, type GameStreet, type NamedPlace } from "./gazetteer.ts";
import { placeById } from "./data";
import { mapStore, type PlaceFocus } from "./map-store";
import { pinsNear } from "./near";
import { KIND_IDS, PLACE_GROUPS, kindInfo, type PlaceGroup } from "./place-kinds.ts";

let loaded: Gazetteer | null = null;
let loading: Promise<Gazetteer | null> | null = null;

/** The list if it's here already. */
export const namedPlaces = (): Gazetteer | null => loaded;

/** Loads the list once. Null when it can't be reached; the next call tries again. */
export function loadNamedPlaces(): Promise<Gazetteer | null> {
  loading ??= import("./gazetteer-data")
    .then((m) => (loaded = m.GAZETTEER))
    .catch(() => (loading = null));
  return loading;
}

/** The list, or null when it isn't here within `ms`: on a slow line the answer matters more than the shops. */
export const namedSoon = async (ms: number): Promise<Gazetteer | null> => loaded ?? Promise.race([loadNamedPlaces(), new Promise<null>((r) => setTimeout(() => r(null), ms))]);

/** The list for a component, once `want` is true. */
export function useNamedPlaces(want: boolean): Gazetteer | null {
  const [got, setGot] = useState(loaded);
  useEffect(() => {
    if (!want || got) return;
    let on = true;
    void loadNamedPlaces().then((g) => on && g && setGot(g));
    return () => {
      on = false;
    };
  }, [want, got]);
  return got;
}

/** One of them as something the map can fly to and explain. */
export function namedFocus(p: NamedPlace): PlaceFocus {
  return {
    name: p.name,
    label: gameAddress(p),
    lng: p.lng,
    lat: p.lat,
    kind: kindInfo(p.kind).one,
    bbox: null,
    region: p.area?.region ?? null,
    nearby: pinsNear([p.lng, p.lat], 1.2),
    inGame: true,
    named: p,
  };
}

/** Opens what a link from one of the pages asks for: ?place=, ?street=, or ?places=<kind, group or "all"> with ?in=<district>. */
export async function showFromLink(params: URLSearchParams) {
  const [key, street, want, at] = ["place", "street", "places", "in"].map((k) => params.get(k));
  if (!key && !street && !want) return;
  const g = await loadNamedPlaces();
  if (!g) return;
  const p = key ? g.byKey(key) : null;
  if (p) return mapStore.focusPlace(namedFocus(p));
  const road = street ? g.streetByKey(street) : null;
  if (road) return showStreet(road);
  const kinds = KIND_IDS.filter((k) => want === "all" || k === want || kindInfo(k).group === want);
  if (!want || !kinds.length) return;
  const area = placeById(at);
  const places = g.of(kinds, { area });
  const what = want === "all" ? "Everything" : kinds.length > 1 ? PLACE_GROUPS[want as PlaceGroup].name : kindInfo(kinds[0]).many;
  if (places.length) mapStore.showNamed({ title: `${what}${area ? ` in ${area.name}` : ""}`, places });
}

/** Everything on one street, and the street itself where it follows a road. */
export function showStreet(s: GameStreet) {
  if (!loaded) return;
  if (s.count) return mapStore.showNamed({ title: s.name, places: loaded.on(s), street: s });
  mapStore.focusPlace({
    name: s.name,
    label: s.areas.map((a) => a.name).join(", ") || "Leonida",
    lng: s.lng,
    lat: s.lat,
    kind: "Street",
    bbox: null,
    region: s.areas[0]?.region ?? null,
    nearby: pinsNear([s.lng, s.lat], 1.2),
    about: "A street in the game. No shop or building with a name is charted on it yet, so the spot is approximate.",
    inGame: true,
  });
}
