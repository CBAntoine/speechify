import type { AddLayerObject, GeoJSONSource, Map as MLMap } from "maplibre-gl";
import type { Gazetteer, GameStreet, NamedPlace } from "@/lib/gazetteer.ts";
import { haversineM } from "@/lib/geo-utils";
import type { NamedList } from "@/lib/map-store";
import { kindColor } from "@/lib/place-kinds.ts";

/**
 * Shops, bars, hotels and buildings with a name in the game, drawn as rings so they don't pass for
 * finds (those are filled), and the game's street names along the roads they follow here.
 */

/** From this zoom on they're drawn. */
export const NAMED_ZOOM = 12.8;
/** Everything, once you're close enough. */
export const NAMED_LAYERS = ["named-dot", "named-name", "game-street", "game-corner"];
/** The ones that were asked for, at any zoom. */
export const NAMED_PICK_LAYERS = ["named-pick", "named-pick-name"];
const PICK_LAYERS = ["street-glow", "street-line", "street-name", ...NAMED_PICK_LAYERS];

const EMPTY = { type: "FeatureCollection" as const, features: [] };

const placeFeature = (p: NamedPlace, order: number) => ({
  type: "Feature" as const,
  properties: { i: p.i, name: p.name, color: kindColor(p.kind), order },
  geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] },
});

const lineFeature = (s: GameStreet, i: number) => ({
  type: "Feature" as const,
  properties: { i, name: s.name },
  geometry: { type: "MultiLineString" as const, coordinates: s.lines ?? [] },
});

/** All of a street's places within a few blocks: then its name can stand in the middle of them. */
function isCompact(g: Gazetteer, s: GameStreet) {
  const xs = g.on(s);
  return xs.length > 2 && xs.every((p) => haversineM([s.lng, s.lat], [p.lng, p.lat]) < 700);
}

const CREDIT = 'Places: <a href="/about#places">gtadb.org</a>, CC BY 4.0, adapted';

/** The whole list. Called once, the first time the map is close enough. Goes under the finds and the names of districts. */
export function addNamedPlaces(map: MLMap, g: Gazetteer) {
  if (map.getSource("named")) return;
  const under = map.getLayer("items-dot") ? "items-dot" : undefined;
  map.addSource("named", {
    type: "geojson",
    attribution: CREDIT,
    // Those that are on the map with a label of their own already stay out.
    data: { type: "FeatureCollection", features: g.places.filter((p) => !p.placeId).map((p) => placeFeature(p, p.inside ? 0 : p.exact ? 1 : 2)) },
  });
  map.addSource("game-streets", {
    type: "geojson",
    data: {
      type: "FeatureCollection",
      features: [
        ...g.streets.flatMap((s, i) => (s.lines ? [lineFeature(s, i)] : [])),
        ...g.streets.flatMap((s, i) =>
          !s.lines && isCompact(g, s) ? [{ type: "Feature" as const, properties: { i, name: s.name }, geometry: { type: "Point" as const, coordinates: [s.lng, s.lat] } }] : [],
        ),
      ],
    },
  });
  const streetText = { "text-color": "#ffe2a8", "text-halo-color": "rgba(24,14,2,0.94)", "text-halo-width": 1.8 };
  const layers = [
    {
      id: "named-dot",
      type: "circle",
      source: "named",
      minzoom: NAMED_ZOOM,
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], NAMED_ZOOM, 1.6, 14.5, 3, 16.5, 5, 18.5, 7],
        "circle-color": "#0a0d1a",
        "circle-stroke-color": ["get", "color"],
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], NAMED_ZOOM, 1, 14.5, 1.6, 17, 2.4],
        "circle-opacity": ["interpolate", ["linear"], ["zoom"], NAMED_ZOOM, 0, NAMED_ZOOM + 0.5, 0.95],
        "circle-stroke-opacity": ["interpolate", ["linear"], ["zoom"], NAMED_ZOOM, 0, NAMED_ZOOM + 0.5, 0.9],
      },
    },
    {
      id: "named-name",
      type: "symbol",
      source: "named",
      minzoom: 14.6,
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Inter"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 14.6, 10.5, 17, 12.5],
        "text-offset": [0, 0.75],
        "text-anchor": "top",
        "text-max-width": 8,
        "text-padding": 3,
        "symbol-sort-key": ["get", "order"],
      },
      paint: { "text-color": ["get", "color"], "text-halo-color": "rgba(7,9,20,0.94)", "text-halo-width": 1.5 },
    },
    {
      id: "game-corner",
      type: "symbol",
      source: "game-streets",
      minzoom: 14,
      filter: ["==", ["geometry-type"], "Point"],
      layout: { "text-field": ["get", "name"], "text-font": ["Inter"], "text-size": 12, "text-letter-spacing": 0.04, "text-max-width": 9 },
      paint: streetText,
    },
    {
      id: "game-street",
      type: "symbol",
      source: "game-streets",
      minzoom: 12.4,
      filter: ["!=", ["geometry-type"], "Point"],
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Inter"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 12.4, 11.5, 16, 14.5],
        "text-letter-spacing": 0.05,
        "symbol-placement": "line",
        "symbol-spacing": 420,
        "text-max-angle": 40,
      },
      paint: streetText,
    },
  ];
  for (const l of layers) map.addLayer(l as unknown as AddLayerObject, under);
}

/** Room for the ones somebody asks for: drawn bigger, filled, and at any zoom. */
export function addNamedPicks(map: MLMap) {
  map.addSource("named-picks", { type: "geojson", data: EMPTY, attribution: CREDIT });
  map.addSource("street-focus", { type: "geojson", data: EMPTY });
  const wide = (a: number, b: number) => ["interpolate", ["linear"], ["zoom"], 10, a, 17, b];
  const layers = [
    { id: "street-glow", type: "line", source: "street-focus", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffd166", "line-width": wide(8, 34), "line-blur": wide(6, 18), "line-opacity": 0.45 } },
    { id: "street-line", type: "line", source: "street-focus", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffe2a8", "line-width": wide(2, 5), "line-opacity": 0.9 } },
    {
      id: "street-name",
      type: "symbol",
      source: "street-focus",
      layout: { "text-field": ["get", "name"], "text-font": ["Inter"], "text-size": 14, "text-letter-spacing": 0.05, "symbol-placement": "line", "symbol-spacing": 320, "text-max-angle": 40, "text-offset": [0, 1.3] },
      paint: { "text-color": "#ffe2a8", "text-halo-color": "rgba(24,14,2,0.95)", "text-halo-width": 2 },
    },
    {
      id: "named-pick",
      type: "circle",
      source: "named-picks",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 3.6, 11, 5, 14, 7, 17, 9],
        "circle-color": ["get", "color"],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 6, 1, 14, 2],
      },
    },
    {
      id: "named-pick-name",
      type: "symbol",
      source: "named-picks",
      minzoom: 10.5,
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Inter"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 10.5, 11, 16, 13],
        "text-offset": [0, 1],
        "text-anchor": "top",
        "text-max-width": 9,
        "text-optional": true,
        "symbol-sort-key": ["get", "order"],
      },
      paint: { "text-color": "#ffffff", "text-halo-color": "rgba(7,9,20,0.95)", "text-halo-width": 1.8 },
    },
  ];
  for (const l of layers) map.addLayer({ ...l, layout: { ...l.layout, visibility: "none" } } as unknown as AddLayerObject);
}

/** Draws the list that was asked for, and the street it's on. Null clears them, and the credit with them. */
export function showNamedPicks(map: MLMap, list: NamedList | null) {
  for (const id of PICK_LAYERS) map.setLayoutProperty(id, "visibility", list ? "visible" : "none");
  (map.getSource("named-picks") as GeoJSONSource | undefined)?.setData(list ? { type: "FeatureCollection", features: list.places.map(placeFeature) } : EMPTY);
  (map.getSource("street-focus") as GeoJSONSource | undefined)?.setData(list?.street?.lines ? { type: "FeatureCollection", features: [lineFeature(list.street, 0)] } : EMPTY);
}
