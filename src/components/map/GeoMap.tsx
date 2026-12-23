"use client";

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MLMap, Marker as MLMarker, LngLatBoundsLike, Popup as MLPopup } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { GEO, LOCATIONS, REGIONS, isPlaced, locationById, placeById, placedItems, regionById, regionBounds, searchLocations } from "@/lib/data";
import { LOOKS, cameraStore, mapStore, type MapState } from "@/lib/map-store";
import { keepFramed } from "@/lib/keep-framed";
import { clusterPoints, type Cluster } from "@/lib/cluster";
import { pointKey } from "@/lib/point-key";
import { progress } from "@/lib/progress";
import type { MapLocation } from "@/lib/types";
import {
  GAME_NAME_LAYERS,
  ITEM_LAYERS,
  REAL_LAYERS,
  STREET_MAX_ZOOM,
  STREET_TILES_URL,
  addGameNames,
  addItemDots,
  addRealPlaces,
  addStreetLayers,
  buildStyle,
  removeStreetLayers,
} from "./map-style";
import { NAMED_LAYERS, NAMED_PICK_LAYERS, NAMED_ZOOM, addNamedPicks, addNamedPlaces, showNamedPicks } from "./named-layers";
import { clusterElement, paintCluster, pinElement, pointElement, stopElement, paintRegion, regionElement } from "./pins";
import { itemPopup, locationPopup, namedPopup, placePopup, realPopup, regionPopup } from "./popups";
import { realById, realFocus } from "@/lib/real-life";
import { bboxOf } from "@/lib/geo-utils";
import { kindInfo } from "@/lib/place-kinds.ts";
import { loadNamedPlaces, namedFocus, namedPlaces, showStreet } from "@/lib/named-places";
import { drawRoute, gamePlaceFocus, previousFocus, trackFocus } from "@/lib/spots";
import { sharePage, shareTextFor } from "@/lib/share";

const EMPTY = { type: "FeatureCollection" as const, features: [] };
/** Below this zoom a click on land picks a region; above it you're reading streets. */
const REGION_CLICK_MAX_ZOOM = 10;

interface Props {
  /** Curator mode (?edit=1): click anywhere to copy coordinates for data/locations.json. */
  editMode?: boolean;
}

const HOME: LngLatBoundsLike = [
  [GEO.home.west, GEO.home.south],
  [GEO.home.east, GEO.home.north],
];
// Phones: the whole state, with room on the right for the east coast's names.
const HOME_NARROW: LngLatBoundsLike = [
  [-86.6, 24.45],
  [-77.95, 30.8],
];
/** Finds spread over the whole map, or with no fixed spot, get a badge of their own out at sea. */
const EVERYWHERE = { name: "All over Leonida", color: "#c9d2ff", label: [-84.35, 27.75] as [number, number], labelAnchor: "middle" };
const MAX_BOUNDS: LngLatBoundsLike = [
  [-92.5, 21.5],
  [-75.5, 33.8],
];
// Phones: the sheet covers the bottom of the map, so the state has to be able to sit above it.
const MAX_BOUNDS_NARROW: LngLatBoundsLike = [
  [-92.5, 17],
  [-75.5, 33.8],
];
const SHEET_COLLAPSED = 128; // keep in sync with .map-panel height (mobile) in globals.css
const SHEET_OPEN = 0.62;

/** Room the route card takes (desktop: bottom-left; phones: top). */
const ROUTE_CARD_H = 190; // until it's on the page and can be measured

function layoutInsets(container: HTMLElement, opts: { popup?: boolean } = {}) {
  const wide = container.clientWidth >= 1024;
  const height = (selector: string) => container.closest(".explorer")?.querySelector<HTMLElement>(selector)?.offsetHeight ?? 0;
  const panel = container.closest(".explorer")?.querySelector<HTMLElement>("[data-map-panel]");
  const { voiceOpen, route } = mapStore.get();
  const card = route ? height(".route-card") || ROUTE_CARD_H : 0;
  // Leave headroom above a pin for its popup.
  const popupRoom = opts.popup ? Math.min(220, Math.round(container.clientHeight * 0.28)) : 0;
  if (wide) {
    const left = panel ? panel.offsetWidth + 40 : 410;
    const right = voiceOpen ? 470 : 40; // Sol's panel and the map buttons beside it
    return clampInsets({ left, right, top: 40 + popupRoom, bottom: 80 + (card && card + 16) }, container);
  }
  const sheetH = mapStore.get().sheetOpen ? Math.round(container.clientHeight * SHEET_OPEN) : SHEET_COLLAPSED;
  // While talking, Sol's drawer covers the bottom of the map: frame the spot above it.
  const drawer = voiceOpen ? height(".voice-panel") : 0;
  return clampInsets(
    // right: clear of the map buttons, so a centred popup doesn't run under them. The route's card steps aside for a popup.
    { left: 16, right: 64, top: opts.popup ? (drawer ? 254 : 290) : card ? card + 40 : 64, bottom: Math.max(sheetH, drawer && drawer + 8) + (route ? 30 : 16) },
    container,
  );
}

/** The opening view. Phones: full width, clear of the sheet and the Talk to Sol button. */
function homeView(container: HTMLElement) {
  if (container.clientWidth >= 700) return { bounds: HOME, padding: layoutInsets(container) };
  const { bottom, top } = layoutInsets(container);
  return { bounds: HOME_NARROW, padding: clampInsets({ left: 6, right: 6, top: Math.min(top, 56), bottom: bottom + 52 }, container) };
}

/** Padding larger than the map makes MapLibre's camera maths fail: keep at least 120px of view. */
function clampInsets(p: { left: number; right: number; top: number; bottom: number }, container: HTMLElement) {
  const fit = (a: number, b: number, room: number) => {
    const total = a + b;
    if (total <= room) return [a, b];
    const k = Math.max(0, room) / total;
    return [Math.floor(a * k), Math.floor(b * k)];
  };
  const [top, bottom] = fit(p.top, p.bottom, container.clientHeight - 120);
  const [left, right] = fit(p.left, p.right, container.clientWidth - 120);
  return { top, bottom, left, right };
}

type Placed = MapLocation & { lng: number; lat: number };

/** What the filters, the current list and "hide what I've found" leave to show. */
function visibleFinds(s: MapState, found: ReadonlySet<string>): MapLocation[] {
  if (s.namedList) return []; // "gas stations in Crosstown" has the map to itself
  const all = s.list
    ? s.list.ids.map((id) => locationById(id)).filter((l): l is MapLocation => !!l)
    : searchLocations({ query: s.query, categories: s.categories, confidence: s.confidence });
  return all.filter((l) => !(s.hideFound && found.has(l.id)));
}

/** [west, south, east, north] around some points, with a little air for a single one. */
function boundsOf(pts: { lng: number; lat: number }[], pad = 0): [[number, number], [number, number]] {
  const lngs = pts.map((p) => p.lng);
  const lats = pts.map((p) => p.lat);
  return [
    [Math.min(...lngs) - pad, Math.min(...lats) - pad],
    [Math.max(...lngs) + pad, Math.max(...lats) + pad],
  ];
}
const isSet = (loc: MapLocation | undefined) => !!loc && placedItems(loc).length > 1;
/** What the open popup's "Found it" button ticks: one item, or the whole find. */
const foundKey = (s: MapState) => (s.selectedId && s.selectedItem != null ? pointKey(s.selectedId, s.selectedItem) : s.selectedId);

export default function GeoMap({ editMode = false }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const mapRef = useRef<MLMap | null>(null);

  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;

    (async () => {
      const ml = await import("maplibre-gl");
      if (disposed || !host.current) return;
      ml.setWorkerUrl(`/vendor/maplibre-gl-worker.mjs?v=${ml.getVersion()}`);
      const container = host.current;
      const narrow = container.clientWidth < 700;

      let map: MLMap;
      try {
        map = new ml.Map({
          container,
          style: buildStyle() as never,
          bounds: homeView(container).bounds,
          fitBoundsOptions: { padding: homeView(container).padding },
          maxBounds: narrow ? MAX_BOUNDS_NARROW : MAX_BOUNDS,
          minZoom: 4.4,
          maxZoom: STREET_TILES_URL ? STREET_MAX_ZOOM : 12.5,
          maxPitch: 68,
          attributionControl: { compact: true },
          canvasContextAttributes: { antialias: true },
          fadeDuration: 150,
        });
      } catch (err) {
        console.error("[map] WebGL map failed to start", err);
        setFailed(true);
        return;
      }
      mapRef.current = map;
      // Dev builds only: lets browser tests read the camera.
      if (process.env.NODE_ENV !== "production") (window as unknown as { __neonMap?: MLMap }).__neonMap = map;

      // Only pins standing on their own are attached to the map; the rest sit in groups.
      const pins = new Map<string, { marker: MLMarker; el: HTMLDivElement; on: boolean }>();
      const groups = new Map<string, { marker: MLMarker; el: HTMLDivElement; cluster: Cluster<Placed> }>();
      const regionLabels: { el: HTMLButtonElement; r: { name: string; tag?: string }; id: string | null }[] = [];
      /** Below this zoom each region is one badge. A little past the opening view, however big the screen. */
      let regionalZoom = 6.8;
      let zoomStep = NaN;
      let pointMarkers: { marker: MLMarker; el: HTMLDivElement; i: number }[] = [];
      let streetsOn = false;
      let pickMarker: MLMarker | null = null;
      let placeMarker: MLMarker | null = null;
      let routeMarkers: MLMarker[] = [];
      let popup: MLPopup | null = null;
      let hoverRegion: string | null = null;
      let activeRegion: string | null = null;
      let prev: MapState | null = null;
      let syncingPitch = false;

      /**
       * Pins and region labels sit on top of the map. As in Google Maps, a drag that starts on
       * one still moves the map; only a real tap selects it, and that tap doesn't also reach
       * the map underneath. (Keyboard Enter/Space on a button arrives as a click with no pointer.)
       */
      const onTap = (el: HTMLElement, handler: () => void) => {
        let down: { x: number; y: number } | null = null;
        el.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }), { passive: true });
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          const moved = down ? Math.hypot(e.clientX - down.x, e.clientY - down.y) : 0;
          down = null;
          if (moved <= 6) handler();
        });
        el.addEventListener("dblclick", (e) => e.stopPropagation());
        if (el.tagName !== "BUTTON") {
          el.addEventListener("keydown", (e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            handler();
          });
        }
      };

      /** Decides which pins stand alone and which are grouped at this zoom, then updates the markers. */
      const layoutPins = (s: MapState, force: boolean) => {
        const step = Math.round(map.getZoom() * 4) / 4;
        if (!force && step === zoomStep) return;
        zoomStep = step;
        const found = progress.get().found;
        const stops = new Set((s.route?.stops ?? []).map((p) => p.locationId));
        // The open pin and a short list of answers are always worth seeing on their own.
        const solo = new Set<string>(s.highlightIds.length <= 12 ? s.highlightIds : []);
        if (s.selectedId) solo.add(s.selectedId);
        if (s.list && s.list.ids.length <= 12) s.list.ids.forEach((id) => solo.add(id));
        const finds = visibleFinds(s, found).filter((l) => !stops.has(l.id));
        const visible = finds.filter(isPlaced);
        const regional = step < regionalZoom;
        container.classList.toggle("is-regional", regional);
        if (regional) for (const { el, r, id } of regionLabels) paintRegion(el, r, finds.filter((l) => l.region === id && !solo.has(l.id)), found);
        const { singles, clusters } = regional ? { singles: [], clusters: [] } : clusterPoints(visible.filter((l) => !solo.has(l.id)), step);
        const alone = new Set(singles.map((l) => l.id));
        for (const l of visible) if (solo.has(l.id)) alone.add(l.id);
        if (s.selectedId && !stops.has(s.selectedId)) alone.add(s.selectedId);
        const highlight = new Set(s.highlightIds);
        pins.forEach((pin, id) => {
          const on = alone.has(id);
          if (on !== pin.on) {
            pin.on = on;
            if (on) pin.marker.addTo(map);
            else pin.marker.remove();
          }
          if (!on) return;
          pin.el.classList.toggle("is-selected", id === s.selectedId);
          pin.el.classList.toggle("is-highlight", highlight.has(id));
          pin.el.classList.toggle("is-found", found.has(id));
        });
        const keep = new Set<string>();
        for (const c of clusters) {
          keep.add(c.key);
          const old = groups.get(c.key);
          if (old) {
            old.cluster = c;
            old.marker.setLngLat([c.lng, c.lat]);
            paintCluster(old.el, c, found);
            continue;
          }
          const el = clusterElement(c, found);
          const group = { el, cluster: c, marker: new ml.Marker({ element: el, anchor: "center" }).setLngLat([c.lng, c.lat]).addTo(map) };
          onTap(el, () => {
            if (mapStore.get().picking) return;
            map.fitBounds(boundsOf(group.cluster.members, 0.0012), { ...fitOptions(), maxZoom: streetsOn ? 16.5 : 12, duration: 900 });
          });
          groups.set(c.key, group);
        }
        groups.forEach((g, key) => {
          if (keep.has(key)) return;
          g.marker.remove();
          groups.delete(key);
        });
      };

      /** The items of the open set (each mural, each magazine), numbered. */
      const layoutPoints = (s: MapState) => {
        pointMarkers.forEach((m) => m.marker.remove());
        const loc = locationById(s.selectedId);
        const found = progress.get().found;
        container.classList.toggle("has-set", isSet(loc));
        pointMarkers = (loc ? placedItems(loc) : []).map((p) => {
          const el = pointElement(p.i + 1, p.name, found.has(pointKey(loc!.id, p.i)));
          el.classList.toggle("is-selected", p.i === s.selectedItem);
          onTap(el, () => mapStore.selectItem(loc!.id, p.i, { at: [p.lng, p.lat] }));
          return { el, i: p.i, marker: new ml.Marker({ element: el, anchor: "center" }).setLngLat([p.lng, p.lat]).addTo(map) };
        });
      };

      /** Which sets' dots to show. While a set is open its numbered markers have the map to themselves. */
      const filterItems = (s: MapState) => {
        const found = progress.get().found;
        const sets = isSet(locationById(s.selectedId)) ? [] : visibleFinds(s, found).map((l) => l.id);
        const parts: unknown[] = ["all", ["in", ["get", "set"], ["literal", sets]]];
        if (s.hideFound) parts.push(["!", ["in", ["get", "key"], ["literal", [...found]]]]);
        for (const id of ITEM_LAYERS) if (map.getLayer(id)) map.setFilter(id, parts as never);
      };
      /** Ticked items turn green, without rebuilding the layer. */
      let paintedItems: ReadonlySet<string> = new Set();
      const paintItems = () => {
        const found = progress.get().found;
        if (found === paintedItems || !map.getSource("items")) return;
        for (const key of found) if (key.includes("/") && !paintedItems.has(key)) map.setFeatureState({ source: "items", id: key }, { found: true });
        for (const key of paintedItems) if (key.includes("/") && !found.has(key)) map.setFeatureState({ source: "items", id: key }, { found: false });
        paintedItems = found;
      };

      const layoutStops = (s: MapState) => {
        routeMarkers.forEach((m) => m.remove());
        routeMarkers = [];
        const r = s.route;
        container.classList.toggle("has-hunt", !!r?.stops);
        if (!r) return;
        if (r.stops) {
          const found = progress.get().found;
          r.stops.forEach((p, i) => {
            const el = stopElement(i + 1, p.name, !!p.locationId && found.has(p.locationId));
            el.classList.toggle("is-selected", !!p.locationId && p.locationId === s.selectedId);
            onTap(el, () => p.locationId && mapStore.selectLocation(p.locationId, { fly: false }));
            routeMarkers.push(new ml.Marker({ element: el, anchor: "center" }).setLngLat([p.lng, p.lat]).addTo(map));
          });
          return;
        }
        for (const [end, tag] of [
          [r.from, "A"],
          [r.to, "B"],
        ] as const) {
          const el = document.createElement("div");
          el.className = `route-end route-end--${tag.toLowerCase()}`;
          el.textContent = tag;
          el.title = end.name;
          if (end.locationId) {
            const id = end.locationId;
            el.style.cursor = "pointer";
            onTap(el, () => mapStore.selectLocation(id, { fly: false }));
          }
          routeMarkers.push(new ml.Marker({ element: el, anchor: "bottom", offset: [0, -16] }).setLngLat([end.lng, end.lat]).addTo(map));
        }
      };

      map.on("load", () => {
        if (disposed) return;
        try {
          streetsOn = addStreetLayers(map);
          container.classList.toggle("has-streets", streetsOn);
        } catch (err) {
          console.warn("[map] street detail unavailable", err);
        }
        // A dead tile host (no TileJSON) drops street detail at once; a few bad tiles don't.
        let tileErrors = 0;
        map.on("error", (e) => {
          const ev = e as unknown as { sourceId?: string; tile?: unknown };
          if (ev.sourceId !== "streets" || !streetsOn) return;
          if (ev.tile && ++tileErrors < 12) return;
          streetsOn = false;
          container.classList.remove("has-streets");
          removeStreetLayers(map);
          map.setMaxZoom(12.5);
          console.warn(
            "[map] street tiles failed to load; continuing without street detail:",
            (e as unknown as { error?: { message?: string } }).error?.message ?? e,
          );
        });

        addItemDots(map);
        addGameNames(map);
        addRealPlaces(map);
        addNamedPicks(map);

        // Route line (cyan → pink), drawn under street labels so names stay readable.
        map.addSource("route", { type: "geojson", data: EMPTY, lineMetrics: true });
        const beforeLabels = ["streets-water-name", ...GAME_NAME_LAYERS].find((id) => map.getLayer(id));
        const round = { "line-cap": "round", "line-join": "round" } as const;
        map.addLayer(
          {
            id: "route-glow",
            type: "line",
            source: "route",
            filter: ["!", ["get", "approx"]],
            layout: round,
            paint: {
              "line-color": "#ff4f9a",
              "line-width": ["interpolate", ["linear"], ["zoom"], 8, 12, 16, 28],
              "line-blur": 10,
              "line-opacity": 0.4,
            },
          },
          beforeLabels,
        );
        map.addLayer(
          {
            id: "route-casing",
            type: "line",
            source: "route",
            filter: ["!", ["get", "approx"]],
            layout: round,
            paint: { "line-color": "#05060d", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 7, 16, 15] },
          },
          beforeLabels,
        );
        map.addLayer(
          {
            id: "route-line",
            type: "line",
            source: "route",
            filter: ["!", ["get", "approx"]],
            layout: round,
            paint: {
              "line-width": ["interpolate", ["linear"], ["zoom"], 8, 4, 16, 9],
              "line-gradient": ["interpolate", ["linear"], ["line-progress"], 0, "#25e2d0", 0.45, "#4db2ff", 1, "#ff4f9a"],
            },
          },
          beforeLabels,
        );
        map.addLayer(
          {
            id: "route-dashed",
            type: "line",
            source: "route",
            filter: ["get", "approx"],
            paint: {
              "line-color": "#ffd166",
              "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3, 16, 7],
              "line-dasharray": [1.4, 1.2],
            },
          },
          beforeLabels,
        );

        // One badge per region for the zoomed-out view, its centre on the region's label point.
        const half = narrow ? 19 : 23; // half of --size on .region-label__badge
        const addRegion = (r: { name: string; tag?: string; color: string; label: [number, number]; labelAnchor: string }, id: string | null, open: () => void) => {
          const el = regionElement(r);
          onTap(el, open);
          const [anchor, offset] =
            r.labelAnchor === "start" ? (["left", [-half, 0]] as const) : r.labelAnchor === "end" ? (["right", [half, 0]] as const) : (["top", [0, -half]] as const);
          new ml.Marker({ element: el, anchor, offset: [...offset] }).setLngLat(r.label).addTo(map);
          regionLabels.push({ el, r, id });
        };
        for (const r of REGIONS) addRegion(r, r.id, () => mapStore.selectRegion(r.id));
        addRegion(EVERYWHERE, null, () => {
          const ids = visibleFinds(mapStore.get(), progress.get().found).filter((l) => !l.region).map((l) => l.id);
          if (!ids.length) return;
          mapStore.showList({ title: EVERYWHERE.name, ids }, { fit: false });
          mapStore.setSheet(true);
        });
        measureHome();

        // Grid references along the chart edges (low zoom only; see CSS).
        const g = GEO.grid;
        for (let i = 0; i < g.cols; i++) {
          const el = document.createElement("span");
          el.className = "grid-label";
          el.textContent = String.fromCharCode(65 + i);
          new ml.Marker({ element: el, anchor: "bottom" })
            .setLngLat([g.west + ((i + 0.5) * (g.east - g.west)) / g.cols, g.north + 0.05])
            .addTo(map);
        }
        for (let j = 0; j < g.rows; j++) {
          const el = document.createElement("span");
          el.className = "grid-label";
          el.textContent = String(j + 1);
          new ml.Marker({ element: el, anchor: "right" })
            .setLngLat([g.west - 0.06, g.north - ((j + 0.5) * (g.north - g.south)) / g.rows])
            .addTo(map);
        }

        // Pins. layoutPins() attaches the ones that stand alone at this zoom.
        for (const loc of LOCATIONS) {
          if (!isPlaced(loc)) continue;
          const el = pinElement(loc);
          onTap(el, () => {
            if (!mapStore.get().picking) mapStore.selectLocation(loc.id);
          });
          pins.set(loc.id, { marker: new ml.Marker({ element: el, anchor: "center" }).setLngLat([loc.lng, loc.lat]), el, on: false });
        }
        paintItems();

        const realAt = (point: { x: number; y: number }) => map.queryRenderedFeatures([point.x, point.y], { layers: REAL_LAYERS })[0];
        /** A district's or a real place's name. */
        const placeAt = (point: { x: number; y: number }) => map.queryRenderedFeatures([point.x, point.y], { layers: [...GAME_NAME_LAYERS, ...REAL_LAYERS].filter((l) => map.getLayer(l)) })[0];

        // Dots open that one item.
        const dotAt = (point: { x: number; y: number }) =>
          map.queryRenderedFeatures(
            [
              [point.x - 6, point.y - 6],
              [point.x + 6, point.y + 6],
            ],
            { layers: ["items-dot"] },
          )[0];
        map.on("click", (e) => {
          if (mapStore.get().picking || editMode) return;
          const dot = dotAt(e.point);
          if (dot?.geometry.type !== "Point") return;
          mapStore.selectItem(String(dot.properties.set), Number(dot.properties.i), { at: dot.geometry.coordinates as [number, number] });
        });
        map.on("mouseenter", "items-dot", () => {
          if (!mapStore.get().picking && !editMode) map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", "items-dot", () => {
          if (!mapStore.get().picking && !editMode) map.getCanvas().style.cursor = hoverRegion ? "pointer" : "";
        });

        // Shops, bars and buildings: the one closest to the tap, unless a find is there too.
        const namedAt = (point: { x: number; y: number }) => {
          const near = map.queryRenderedFeatures(
            [
              [point.x - 7, point.y - 7],
              [point.x + 7, point.y + 7],
            ],
            { layers: [...NAMED_PICK_LAYERS, ...NAMED_LAYERS].filter((l) => map.getLayer(l)) },
          );
          const away = (f: (typeof near)[number]) => {
            if (f.geometry.type !== "Point") return 99;
            const at = map.project(f.geometry.coordinates as [number, number]);
            return Math.hypot(at.x - point.x, at.y - point.y);
          };
          // A street's name counts when no shop is there.
          return near.sort((a, b) => Number(a.source === "game-streets") - Number(b.source === "game-streets") || away(a) - away(b))[0];
        };
        map.on("click", (e) => {
          if (mapStore.get().picking || editMode || dotAt(e.point) || placeAt(e.point)) return;
          const hit = namedAt(e.point);
          const g = namedPlaces();
          if (!hit || !g) return;
          const i = Number(hit.properties.i);
          if (hit.source === "game-streets") showStreet(g.streets[i]);
          else mapStore.focusPlace(namedFocus(g.places[i]), { zoom: Math.max(map.getZoom(), 13) });
        });
        map.on("mousemove", (e) => {
          if (map.getZoom() <= REGION_CLICK_MAX_ZOOM || mapStore.get().picking || editMode) return;
          map.getCanvas().style.cursor = dotAt(e.point) || placeAt(e.point) || namedAt(e.point) ? "pointer" : "";
        });

        // Place names open that place: the game's, and the real ones behind them (drawn on top).
        for (const layer of [...GAME_NAME_LAYERS, ...REAL_LAYERS]) {
          const isReal = REAL_LAYERS.includes(layer);
          map.on("click", layer, (e) => {
            if (dotAt(e.point) || mapStore.get().picking || editMode || (!isReal && realAt(e.point))) return;
            const id = e.features?.[0]?.properties?.id as string | undefined;
            const real = isReal ? realById(id) : undefined;
            const p = isReal ? undefined : placeById(id);
            if (real) mapStore.focusPlace(realFocus(real), { fly: map.getZoom() < 11 });
            else if (p) mapStore.focusPlace(gamePlaceFocus(p));
          });
          map.on("mouseenter", layer, () => {
            if (!mapStore.get().picking && !editMode) map.getCanvas().style.cursor = "pointer";
          });
          map.on("mouseleave", layer, () => {
            if (!mapStore.get().picking && !editMode) map.getCanvas().style.cursor = hoverRegion ? "pointer" : "";
          });
        }

        // Region hover / click (feature-state driven styling).
        map.on("mousemove", "regions-fill", (e) => {
          const id = map.getZoom() > REGION_CLICK_MAX_ZOOM ? null : ((e.features?.[0]?.id as string | undefined) ?? null);
          if (id === hoverRegion) return;
          if (hoverRegion) map.setFeatureState({ source: "regions", id: hoverRegion }, { hover: false });
          hoverRegion = id;
          if (id) map.setFeatureState({ source: "regions", id }, { hover: true });
          map.getCanvas().style.cursor = mapStore.get().picking || editMode ? "crosshair" : id ? "pointer" : "";
        });
        map.on("mouseleave", "regions-fill", () => {
          if (hoverRegion) map.setFeatureState({ source: "regions", id: hoverRegion }, { hover: false });
          hoverRegion = null;
          map.getCanvas().style.cursor = mapStore.get().picking ? "crosshair" : "";
        });
        // A double-click or double-tap zooms, as in Google Maps, without also selecting the
        // region under it: a single click waits a beat and is dropped if a zoom or a second tap
        // follows. Browsers can deliver a tap's click late, so double taps are also spotted
        // from the touches themselves.
        let regionClick = 0;
        let zoomedAt = -1e9;
        let lastTapAt = -1e9;
        let doubleTapAt = -1e9;
        map.on("touchend", (e) => {
          if (e.originalEvent.touches.length) return;
          const now = performance.now();
          if (now - lastTapAt < 350) doubleTapAt = now;
          lastTapAt = now;
        });
        map.on("click", "regions-fill", (e) => {
          if (mapStore.get().picking || editMode || map.getZoom() > REGION_CLICK_MAX_ZOOM) return;
          const id = e.features?.[0]?.id as (typeof REGIONS)[number]["id"] | undefined;
          const clickedAt = performance.now();
          if (!id || clickedAt - zoomedAt < 400 || clickedAt - doubleTapAt < 800) return;
          if (dotAt(e.point) || placeAt(e.point) || namedAt(e.point)) return; // a dot or a place name took it
          window.clearTimeout(regionClick);
          regionClick = window.setTimeout(() => {
            if (zoomedAt < clickedAt && doubleTapAt < clickedAt) mapStore.selectRegion(id);
          }, 260);
        });
        map.on("dblclick", () => window.clearTimeout(regionClick));
        map.on("zoomstart", () => {
          zoomedAt = performance.now();
          window.clearTimeout(regionClick);
        });

        // Picking (submissions) and curator mode.
        map.on("click", (e) => {
          const p = { lng: Math.round(e.lngLat.lng * 1e4) / 1e4, lat: Math.round(e.lngLat.lat * 1e4) / 1e4 };
          if (mapStore.get().picking) {
            mapStore.pick(p);
            return;
          }
          if (editMode) {
            const snippet = `"lng": ${p.lng}, "lat": ${p.lat}`;
            void navigator.clipboard?.writeText(snippet).catch(() => {});
            new ml.Popup({ className: "na-popup", closeButton: false })
              .setLngLat(e.lngLat)
              .setHTML(`<code>${snippet}</code><br/><small>Copied to clipboard</small>`)
              .addTo(map);
          }
        });

        // Start the attribution collapsed on small screens (it expands on tap).
        if (narrow) container.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");

        apply(mapStore.get());
        wantNamed();
        setReady(true);
      });

      /** Shops, bars and buildings wait until somebody is close enough to read them: it's a big list. */
      const wantNamed = () => {
        if (!mapStore.get().named || map.getZoom() < NAMED_ZOOM - 1.2 || !map.getLayer("items-dot") || map.getSource("named")) return;
        void loadNamedPlaces().then((g) => {
          if (disposed || !g) return;
          addNamedPlaces(map, g);
          paintNamed(mapStore.get());
        });
      };
      const paintNamed = (s: MapState) => {
        // A list that was asked for has the map to itself.
        for (const id of NAMED_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", s.named && !(s.namedList && !/street|corner/.test(id)) ? "visible" : "none");
      };

      // absolutePadding: use this padding instead of adding it to what the last flyTo left on the map.
      // Added together they can exceed the screen, and then the map doesn't move at all.
      const fitOptions = () => ({ padding: layoutInsets(container), absolutePadding: true, duration: 1300, essential: true });

      /** How far in the whole-state view sits on this screen. Region badges give way to pins just past it. */
      const measureHome = () => {
        const { bounds, padding } = homeView(container);
        regionalZoom = Math.max(6.8, (map.cameraForBounds(bounds, { padding, absolutePadding: true })?.zoom ?? 0) + 0.4);
      };
      const goHome = (duration: number) => {
        const { bounds, padding } = homeView(container);
        map.fitBounds(bounds, { ...fitOptions(), padding, pitch: map.getPitch(), bearing: duration ? 0 : map.getBearing(), duration });
      };

      map.on("resize", measureHome);
      const framed = keepFramed(map);
      framed.hold(goHome);

      const fly = (req: NonNullable<MapState["fly"]>) => {
        if (req.kind === "home") return framed.frame(goHome, fitOptions().duration);
        framed.release();
        if (req.kind === "location") {
          const loc = locationById(req.id);
          if (!loc || !isPlaced(loc)) return;
          const items = placedItems(loc);
          if (items.length > 1) {
            map.fitBounds(boundsOf([loc, ...items], 0.004), { ...fitOptions(), padding: layoutInsets(container, { popup: true }), maxZoom: streetsOn ? 15 : 10.5 });
            return;
          }
          if (loc.placement === "exact" || !loc.radiusKm) {
            map.flyTo({ center: [loc.lng, loc.lat], zoom: streetsOn ? 16.5 : 10.5, padding: layoutInsets(container, { popup: true }), duration: 1600, essential: true });
            return;
          }
          const km = Math.max(loc.radiusKm ?? 1.5, 1.2);
          const dLat = (km * 1.35) / 110.574;
          const dLng = (km * 1.35) / (111.32 * Math.cos((loc.lat * Math.PI) / 180));
          map.fitBounds(
            [
              [loc.lng - dLng, loc.lat - dLat],
              [loc.lng + dLng, loc.lat + dLat],
            ],
            { ...fitOptions(), padding: layoutInsets(container, { popup: true }), maxZoom: streetsOn ? 15 : 10.5 },
          );
          return;
        }
        if (req.kind === "place") {
          const p = mapStore.get().place;
          if (!p) return;
          const b = p.bbox;
          if (b && b[2] - b[0] > 0.0005 && b[3] - b[1] > 0.0005) {
            const big = b[2] - b[0] > 0.08 || b[3] - b[1] > 0.08;
            map.fitBounds(
              [
                [b[0], b[1]],
                [b[2], b[3]],
              ],
              { ...fitOptions(), padding: layoutInsets(container, { popup: true }), maxZoom: streetsOn ? (big ? 14 : 17) : 11 },
            );
          } else {
            map.flyTo({ center: [p.lng, p.lat], zoom: streetsOn ? 16.5 : 11, padding: layoutInsets(container, { popup: true }), duration: 1600, essential: true });
          }
          return;
        }
        if (req.kind === "named") {
          const list = mapStore.get().namedList;
          const pts = [...(list?.places ?? []), ...(list?.street?.lines ?? []).flat().map(([lng, lat]) => ({ lng, lat }))];
          if (pts.length) map.fitBounds(boundsOf(pts, 0.0015), { ...fitOptions(), maxZoom: streetsOn ? 15.5 : 11 });
          return;
        }
        if (req.kind === "route") {
          const r = mapStore.get().route;
          if (!r) return;
          const [w, s, e, n] = bboxOf(r.coords);
          map.fitBounds(
            [
              [w, s],
              [e, n],
            ],
            { ...fitOptions(), maxZoom: streetsOn ? 16 : 11 },
          );
          return;
        }
        if (req.kind === "point") {
          const to = { center: req.center, zoom: Math.min(req.zoom, streetsOn ? 18 : 12), padding: layoutInsets(container, { popup: req.popup }), essential: true };
          if (Math.abs(to.zoom - map.getZoom()) < 0.3) map.easeTo({ ...to, duration: 500 });
          else map.flyTo(to);
          return;
        }
        if (req.kind === "region") {
          const r = regionById(req.id);
          if (!r) return;
          const [w, s, e, n] = regionBounds(r);
          map.fitBounds(
            [
              [w, s],
              [e, n],
            ],
            { ...fitOptions(), padding: layoutInsets(container, { popup: true }) },
          );
          return;
        }
        if (req.kind === "fit") {
          const pts = req.ids.map((id) => locationById(id)).filter((l): l is Placed => !!l && isPlaced(l));
          if (!pts.length) return;
          // Closer in than a region, but never so close that the surroundings disappear.
          map.fitBounds(boundsOf(pts, 0.02), { ...fitOptions(), maxZoom: streetsOn ? 13 : 10 });
        }
      };

      const apply = (s: MapState) => {
        if (!map.isStyleLoaded() && !pins.size) {
          prev = null;
          return;
        }
        const routeChanged = !prev || prev.route !== s.route;
        const pickChanged = !prev || prev.selectedId !== s.selectedId;
        const itemChanged = !prev || prev.selectedItem !== s.selectedItem;
        if (
          routeChanged ||
          pickChanged ||
          itemChanged ||
          prev!.categories !== s.categories ||
          prev!.confidence !== s.confidence ||
          prev!.query !== s.query ||
          prev!.list !== s.list ||
          prev!.namedList !== s.namedList ||
          prev!.hideFound !== s.hideFound ||
          prev!.highlightIds !== s.highlightIds
        ) {
          layoutPins(s, true);
          filterItems(s);
          // Search zones only for what's being looked at: a circle round every pin is just noise.
          const zoned = [...(s.selectedId && s.selectedItem == null ? [s.selectedId] : []), ...(s.highlightIds.length <= 6 ? s.highlightIds : [])];
          const filter = ["in", ["get", "id"], ["literal", zoned]] as never;
          if (map.getLayer("zones-fill")) map.setFilter("zones-fill", filter);
          if (map.getLayer("zones-edge")) map.setFilter("zones-edge", filter);
        }
        if (pickChanged) layoutPoints(s);
        else if (itemChanged) pointMarkers.forEach((m) => m.el.classList.toggle("is-selected", m.i === s.selectedItem));
        if (!prev || prev.look !== s.look) {
          for (const l of LOOKS) container.classList.toggle(`look-${l.id}`, l.id === s.look);
        }
        if (!prev || prev.names !== s.names) {
          for (const id of GAME_NAME_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", s.names ? "visible" : "none");
        }
        if (!prev || prev.named !== s.named || prev.namedList !== s.namedList) {
          if (!prev || prev.namedList !== s.namedList) showNamedPicks(map, s.namedList);
          paintNamed(s);
          wantNamed();
        }
        if (!prev || prev.real !== s.real) {
          for (const id of REAL_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", s.real ? "visible" : "none");
        }
        if (!prev || prev.selectedRegion !== s.selectedRegion) {
          if (activeRegion) map.setFeatureState({ source: "regions", id: activeRegion }, { active: false });
          activeRegion = s.selectedRegion;
          if (activeRegion) map.setFeatureState({ source: "regions", id: activeRegion }, { active: true });
        }
        if (!prev || prev.picking !== s.picking) {
          container.classList.toggle("is-picking", s.picking);
          map.getCanvas().style.cursor = s.picking ? "crosshair" : "";
        }
        if (!prev || prev.picked !== s.picked) {
          pickMarker?.remove();
          pickMarker = null;
          if (s.picked) {
            const el = document.createElement("div");
            el.className = "pin-icon";
            el.innerHTML = '<span class="pin pin--picked" style="--c:#ffffff"><span class="pin__halo"></span><span class="pin__body">+</span></span>';
            pickMarker = new ml.Marker({ element: el, draggable: true }).setLngLat([s.picked.lng, s.picked.lat]).addTo(map);
            pickMarker.on("dragend", () => {
              const ll = pickMarker!.getLngLat();
              mapStore.pick({ lng: Math.round(ll.lng * 1e4) / 1e4, lat: Math.round(ll.lat * 1e4) / 1e4 });
            });
          }
        }
        if (
          !prev ||
          pickChanged ||
          itemChanged ||
          prev.place !== s.place ||
          prev.selectedRegion !== s.selectedRegion ||
          prev.popupNonce !== s.popupNonce
        ) {
          trackFocus(s);
          showPopup(s);
        }
        if (!prev || prev.place !== s.place) {
          placeMarker?.remove();
          placeMarker = null;
          if (s.place) {
            const el = document.createElement("div");
            el.className = "place-dot";
            el.setAttribute("aria-label", s.place.name);
            placeMarker = new ml.Marker({ element: el, anchor: "center" }).setLngLat([s.place.lng, s.place.lat]).addTo(map);
          }
        }
        if (routeChanged) {
          const r = s.route;
          // The route card takes over from the popup.
          if (r) popup?.remove();
          (map.getSource("route") as GeoJSONSource | undefined)?.setData(
            r
              ? {
                  type: "FeatureCollection",
                  features: [{ type: "Feature", properties: { approx: r.approximate }, geometry: { type: "LineString", coordinates: r.coords } }],
                }
              : EMPTY,
          );
        }
        if (routeChanged || (pickChanged && s.route?.stops)) layoutStops(s);
        if (prev && prev.pitched !== s.pitched && !syncingPitch) {
          map.easeTo({ pitch: s.pitched ? 58 : 0, bearing: s.pitched ? -14 : 0, duration: 1100 });
        }
        // Phones: Sol's drawer came or went under an open popup, which changes how much room there is. Frame the spot again.
        if (prev && prev.voiceOpen !== s.voiceOpen && popup?.isOpen() && container.clientWidth < 1024) {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (!popup?.isOpen()) return;
              popupRoom();
              map.easeTo({ center: popup.getLngLat(), padding: layoutInsets(container, { popup: true }), duration: 500 });
            }),
          );
        }
        if (s.nudge && s.nudge !== prev?.nudge) {
          if (s.nudge.kind === "in") map.zoomIn({ duration: 350 });
          else if (s.nudge.kind === "out") map.zoomOut({ duration: 350 });
          else map.easeTo({ bearing: 0, pitch: 0, duration: 700 });
        }
        if (s.fly && s.fly !== prev?.fly) {
          const req = s.fly;
          // A route's card (and Sol's drawer, which shrinks for it) has to be on the page first:
          // the camera keeps clear of both.
          if (req.kind === "route") requestAnimationFrame(() => requestAnimationFrame(() => mapStore.get().fly === req && fly(req)));
          else fly(req);
        }
        prev = s;
      };

      /**
       * Phones: a popup sits above its spot, sliding sideways to stay on the screen and clear of
       * the map buttons. Its tip keeps pointing at the spot.
       */
      let slid = 0;
      const slidePopup = () => {
        const el = popup?.getElement(); // gone once the popup is closed
        if (!popup || !el || container.clientWidth >= 1024) return;
        const half = el.offsetWidth / 2;
        const x = map.project(popup.getLngLat()).x;
        const least = half + 8;
        const most = Math.max(least, container.clientWidth - 64 - half);
        const reach = half - 26; // the tip can't leave the popup's rounded corners
        const dx = Math.round(Math.max(-reach, Math.min(reach, Math.max(least, Math.min(most, x)) - x)));
        if (dx === slid) return;
        slid = dx;
        popup.setOffset([dx, -26]);
        el.style.setProperty("--tip", `${-dx}px`);
      };

      /** Phones: how tall a popup can be above a framed spot before its name slides under the header. Longer ones scroll. */
      const popupRoom = () => {
        const { top, bottom } = layoutInsets(container, { popup: true });
        const spotY = top + (container.clientHeight - top - bottom) / 2;
        container.style.setProperty("--pop-room", `${Math.max(150, Math.round(spotY - 72))}px`);
      };

      const showPopup = (s: MapState) => {
        popup?.remove();
        popup = null;
        slid = 0;
        let at: [number, number] | null = null;
        let html = "";
        const loc = s.selectedId ? locationById(s.selectedId) : undefined;
        const item = loc && s.selectedItem != null ? placedItems(loc).find((p) => p.i === s.selectedItem) : undefined;
        if (loc && item) {
          at = [item.lng, item.lat];
          html = itemPopup(loc, item, { narrow: container.clientWidth < 700, from: previousFocus(), found: progress.get().found.has(foundKey(s)!) });
        } else if (loc && isPlaced(loc)) {
          at = [loc.lng, loc.lat];
          html = locationPopup(loc, { narrow: container.clientWidth < 700, from: previousFocus(), found: progress.get().found.has(loc.id) });
        } else if (s.place) {
          at = [s.place.lng, s.place.lat];
          const real = realById(s.place.realId);
          const opts = { narrow: container.clientWidth < 700, from: previousFocus() };
          html = real ? realPopup(real, opts) : s.place.named ? namedPopup(s.place, s.place.named, opts) : placePopup(s.place, opts);
        } else if (s.selectedRegion) {
          const r = regionById(s.selectedRegion);
          if (r) {
            at = r.label;
            html = regionPopup(r, LOCATIONS.filter((l) => l.region === r.id), { narrow: container.clientWidth < 700 });
          }
        }
        if (!at) return;
        const wide = container.clientWidth >= 1024;
        const here = {
          name: item?.name ?? loc?.name ?? s.place?.name ?? regionById(s.selectedRegion)?.name ?? "",
          lng: at[0],
          lat: at[1],
          locationId: item ? undefined : loc?.id,
        };
        // Wide screens: on whichever side of the spot keeps it clear of the panels.
        // Phones: always above the spot, clear of the bottom sheet and the Ask Sol button (see slidePopup).
        const room = layoutInsets(container);
        popupRoom();
        popup = new ml.Popup({
          className: "na-popup na-popup--rich",
          offset: 26,
          maxWidth: "330px",
          focusAfterOpen: false,
          ...(wide ? { padding: { ...room, top: 12, right: Math.max(room.right, 72) } } : { anchor: "bottom" as const }),
        })
          .setLngLat(at)
          .setHTML(html)
          .addTo(map);
        slidePopup();
        popup.getElement().addEventListener("click", (e) => {
          const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
          if (!btn) return;
          const act = btn.dataset.act;
          if (act === "guide") {
            mapStore.setSheet(true);
            if (container.clientWidth < 1024) popup?.remove();
          }
          else if (act === "pin" && btn.dataset.id) mapStore.selectLocation(btn.dataset.id);
          else if (act === "real") {
            const real = realById(btn.dataset.id);
            if (real) mapStore.showReal(realFocus(real));
          }
          else if (act === "kind" && s.place?.named) {
            const p = s.place.named;
            const more = namedPlaces()?.of([p.kind], { near: [p.lng, p.lat] }).slice(0, 12);
            if (more) mapStore.showNamed({ title: `${kindInfo(p.kind).many} near ${p.name}`, places: more });
          }
          else if (act === "street" && s.place?.named?.street) {
            const street = namedPlaces()?.street(s.place.named.street, s.place.named.area);
            if (street) showStreet(street);
          }
          else if (act === "area") {
            const area = placeById(btn.dataset.id);
            if (area) mapStore.focusPlace(gamePlaceFocus(area));
          }
          else if (act === "found" && loc) progress.toggle(foundKey(mapStore.get()) ?? loc.id);
          else if (act === "reveal") btn.closest(".pop")?.classList.remove("is-hiding");
          else if (act === "all-near" && s.place) mapStore.showList({ title: s.place.inGame ? `In ${s.place.name}` : `Near ${s.place.name}`, ids: s.place.nearby });
          else if (act === "share" && loc) {
            void sharePage(`/locations/${loc.id}`, `${loc.name} (GTA 6)`, shareTextFor(loc.name)).then((r) => {
              if (r !== "copied" && r !== "failed") return;
              btn.textContent = r === "copied" ? "Link copied" : "Couldn't copy";
              window.setTimeout(() => (btn.textContent = "Share"), 1800);
            });
          }
          else if (act === "route") {
            const from = previousFocus();
            if (from) void drawRoute(from, here);
          }
        });
      };

      const unsub = mapStore.subscribe(() => {
        if (pins.size) apply(mapStore.get());
      });
      const unsubProgress = progress.subscribe(() => {
        if (!pins.size) return;
        const s = mapStore.get();
        layoutPins(s, true);
        layoutPoints(s);
        paintItems();
        if (s.hideFound) filterItems(s);
        if (s.route?.stops) layoutStops(s);
        // The open popup's button follows along.
        const btn = popup?.getElement()?.querySelector<HTMLElement>('[data-act="found"]');
        const key = foundKey(s);
        if (btn && key) {
          const done = progress.get().found.has(key);
          btn.classList.toggle("is-on", done);
          btn.setAttribute("aria-pressed", String(done));
          btn.textContent = done ? "Found ✓" : "Found it";
        }
      });
      const onZoom = () => {
        const z = map.getZoom();
        container.classList.toggle("is-zoomed", z > 7.2);
        container.classList.toggle("is-local", z > 9);
        container.classList.toggle("is-street", z > 11.5);
        if (pins.size) layoutPins(mapStore.get(), false);
      };
      map.on("zoom", onZoom);
      map.on("move", slidePopup);
      map.on("moveend", () => {
        const c = map.getCenter();
        mapStore.setView({ center: [c.lng, c.lat], zoom: map.getZoom() });
        wantNamed();
      });
      // Compass needle follows rotation and tilt (once per frame at most).
      let cameraFrame = 0;
      const onCamera = () => {
        if (cameraFrame) return;
        cameraFrame = requestAnimationFrame(() => {
          cameraFrame = 0;
          cameraStore.set({ bearing: map.getBearing(), pitch: map.getPitch() });
        });
      };
      map.on("rotate", onCamera);
      map.on("pitch", onCamera);
      // Tilting by hand (two fingers, or right-drag) flips the 3D button without moving the camera again.
      map.on("pitchend", () => {
        syncingPitch = true;
        mapStore.syncPitched(map.getPitch() > 10);
        syncingPitch = false;
      });

      cleanup = () => {
        unsub();
        unsubProgress();
        map.remove();
        mapRef.current = null;
      };
    })();

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [editMode]);

  return (
    <div className="map-canvas">
      <div ref={host} className="map-canvas__gl" aria-label="Interactive map of Leonida" role="application" />
      {!ready && !failed && (
        <div className="map-canvas__loading" aria-hidden="true">
          <span className="spinner" /> Charting Leonida…
        </div>
      )}
      {failed && (
        <div className="map-canvas__loading">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/geo/preview.webp" alt="Static map of Leonida" className="map-canvas__fallback" />
          <p>Your browser can&apos;t run the live 3D map. Here&apos;s the static version.</p>
        </div>
      )}
    </div>
  );
}
