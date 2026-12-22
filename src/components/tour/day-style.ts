import type { StyleSpecification } from "@maplibre/maplibre-gl-style-spec";
import { STREET_ATTRIBUTION, STREET_TILES_URL, fontFaces } from "@/components/map/tiles";

const NAME = ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]];
const width = (z12: number, z15: number, z18: number) => ["interpolate", ["exponential", 1.5], ["zoom"], 12, z12, 15, z15, 18, z18];

/** Daylight street map for the talking-map demo: sand, sea and pale blocks, so the pins do the talking. */
export function dayStyle(): StyleSpecification {
  const src = { source: "streets" } as const;
  const road = (id: string, classes: string[], w: [number, number, number], pad: number, color: string) => [
    {
      id: `${id}-edge`,
      type: "line",
      ...src,
      "source-layer": "transportation",
      filter: ["match", ["get", "class"], classes, true, false],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#d5e3e3", "line-width": width(w[0] + pad * 0.5, w[1] + pad, w[2] + pad * 2) },
    },
    {
      id,
      type: "line",
      ...src,
      "source-layer": "transportation",
      filter: ["match", ["get", "class"], classes, true, false],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": color, "line-width": width(...w) },
    },
  ];
  const layers = [
    { id: "land", type: "background", paint: { "background-color": "#f3f6f1" } },
    {
      id: "cover",
      type: "fill",
      ...src,
      "source-layer": "landcover",
      paint: { "fill-color": ["match", ["get", "class"], "sand", "#fbe7b2", ["grass", "wood"], "#cfeac4", "#e6f0dd"], "fill-opacity": 0.9 },
    },
    { id: "park", type: "fill", ...src, "source-layer": "park", paint: { "fill-color": "#c6e8bd" } },
    { id: "water", type: "fill", ...src, "source-layer": "water", paint: { "fill-color": "#8bd6e4" } },
    ...road("minor", ["minor", "service"], [0.4, 3.4, 17], 1.4, "#ffffff"),
    ...road("main", ["secondary", "tertiary"], [1.4, 5.5, 24], 1.8, "#ffffff"),
    ...road("big", ["motorway", "trunk", "primary"], [2, 7, 30], 2, "#ffeaa3"),
    {
      id: "paths",
      type: "line",
      ...src,
      "source-layer": "transportation",
      minzoom: 14,
      filter: ["==", ["get", "class"], "path"],
      paint: { "line-color": "#b9cfcf", "line-width": ["interpolate", ["linear"], ["zoom"], 14, 0.8, 18, 3], "line-dasharray": [2, 1.4] },
    },
    {
      id: "buildings",
      type: "fill-extrusion",
      ...src,
      "source-layer": "building",
      minzoom: 13.5,
      filter: ["!=", ["get", "hide_3d"], true],
      paint: {
        "fill-extrusion-color": ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 8], 0, "#e2e9ea", 30, "#d3dfe3", 90, "#bccfd6"],
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 8],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 13.5, 0, 14.5, 0.85],
      },
    },
    {
      id: "street-names",
      type: "symbol",
      ...src,
      "source-layer": "transportation_name",
      minzoom: 13.5,
      layout: {
        "symbol-placement": "line",
        "text-field": NAME,
        "text-font": ["Inter"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 13.5, 10.5, 18, 14],
      },
      paint: { "text-color": "#4b6a70", "text-halo-color": "#ffffff", "text-halo-width": 1.6 },
    },
    {
      id: "water-names",
      type: "symbol",
      ...src,
      "source-layer": "water_name",
      layout: { "text-field": NAME, "text-font": ["Inter"], "text-size": 13, "text-max-width": 8 },
      paint: { "text-color": "#1c6d80", "text-halo-color": "rgba(255,255,255,0.6)", "text-halo-width": 1 },
    },
    {
      id: "district-names",
      type: "symbol",
      ...src,
      "source-layer": "place",
      maxzoom: 15,
      layout: { "text-field": NAME, "text-font": ["Inter"], "text-size": 13, "text-transform": "uppercase", "text-letter-spacing": 0.08, "text-max-width": 8 },
      paint: { "text-color": "#0b3b43", "text-halo-color": "#ffffff", "text-halo-width": 1.6 },
    },
  ];
  return {
    version: 8,
    name: "Talking map, daylight",
    "font-faces": fontFaces(),
    sources: { streets: { type: "vector", url: STREET_TILES_URL, attribution: STREET_ATTRIBUTION } },
    layers,
  } as unknown as StyleSpecification;
}
