"use client";

import { useSyncExternalStore } from "react";
import type { CategoryId, Confidence, RegionId } from "./types";
import type { GameStreet, NamedPlace } from "./gazetteer.ts";
import type { LngLat, RouteResult } from "./geo-utils";

export type FlyRequest =
  | { kind: "location"; id: string; nonce: number }
  | { kind: "region"; id: RegionId; nonce: number }
  | { kind: "fit"; ids: string[]; nonce: number }
  | { kind: "home"; nonce: number }
  | { kind: "place"; nonce: number }
  | { kind: "route"; nonce: number }
  | { kind: "named"; nonce: number }
  | { kind: "point"; center: LngLat; zoom: number; popup?: boolean; nonce: number };

/** A spot that isn't a pin: a real-world street, landmark or neighbourhood. */
export interface PlaceFocus {
  name: string;
  label: string;
  lng: number;
  lat: number;
  kind: string;
  bbox: [number, number, number, number] | null;
  region: RegionId | null;
  /** Nearby pins (ids), closest first. */
  nearby: string[];
  /** Set for an in-game place (Crosstown, Lake Tallaloko) rather than a real street. */
  about?: string;
  inGame?: boolean;
  /** Set for a real place the game borrows (see data/real-life.json). */
  realId?: string;
  /** Set for a shop, bar, hotel or building with a name in the game. */
  named?: NamedPlace;
}

/** An exact set of pins to show, in order: a voice answer or a saved search. */
export interface PinList {
  title: string;
  ids: string[];
}

/** Shops, bars and buildings shown together: "Gas stations in Crosstown", or everything on one street. */
export interface NamedList {
  title: string;
  places: readonly NamedPlace[];
  /** Drawn along its road, when it follows one on this map. */
  street?: GameStreet;
}

export interface RouteEnd {
  name: string;
  lng: number;
  lat: number;
  locationId?: string;
}

export interface RouteState extends RouteResult {
  from: RouteEnd;
  to: RouteEnd;
  /** All stops in order, when the route is a hunt with more than two. */
  stops?: RouteEnd[];
}

export type LookId = "night" | "day" | "blueprint" | "heatwave" | "noir";
/** Colour treatments of the same map, applied in CSS (see .look-* in globals.css). */
export const LOOKS: { id: LookId; name: string; extra?: boolean }[] = [
  { id: "night", name: "Night" },
  { id: "day", name: "Daylight" },
  { id: "blueprint", name: "Blueprint", extra: true },
  { id: "heatwave", name: "Heatwave", extra: true },
  { id: "noir", name: "Noir", extra: true },
];

export interface MapState {
  selectedId: string | null;
  /** The open item of the selected set (its number in the set), if any. */
  selectedItem: number | null;
  selectedRegion: RegionId | null;
  categories: CategoryId[]; // empty = all
  confidence: Confidence | "all";
  query: string;
  /** Ids the voice guide just surfaced; drawn with an extra halo. */
  highlightIds: string[];
  /** When set, the map and the panel show exactly these pins. */
  list: PinList | null;
  /** The same for shops, bars and buildings. The finds step aside while it's open. */
  namedList: NamedList | null;
  /** Leave out what's already ticked off. */
  hideFound: boolean;
  fly: FlyRequest | null;
  /** "Pin a find" mode: next map click drops a submission marker. */
  picking: boolean;
  picked: { lng: number; lat: number } | null;
  sheetOpen: boolean;
  voiceOpen: boolean;
  /** 3D tilt of the camera. */
  pitched: boolean;
  /** Street/landmark the guide or search flew to (shows a popup). */
  place: PlaceFocus | null;
  route: RouteState | null;
  /** Bumped to reopen the popup for the current selection after it was closed. */
  popupNonce: number;
  look: LookId;
  /** In-game place names on the map. */
  names: boolean;
  /** Every shop, bar, hotel and building with a name, once you're close enough to read them. */
  named: boolean;
  /** The real places behind the game's, drawn where they really are. */
  real: boolean;
  /** One-off camera commands from the zoom buttons and compass. */
  nudge: { kind: "in" | "out" | "north"; nonce: number } | null;
}

const initial: MapState = {
  selectedId: null,
  selectedItem: null,
  selectedRegion: null,
  categories: [],
  confidence: "all",
  query: "",
  highlightIds: [],
  list: null,
  namedList: null,
  hideFound: false,
  fly: null,
  picking: false,
  picked: null,
  sheetOpen: false,
  voiceOpen: false,
  pitched: false,
  place: null,
  route: null,
  popupNonce: 0,
  look: "night",
  names: true,
  named: true,
  real: false,
  nudge: null,
};

/** Small per-browser settings. Private windows can refuse storage: then they last for the visit. */
function remember(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage is off */
  }
}
function recall(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

let state: MapState = initial;
/** Phones: a selected pin shows its popup and the sheet stays as it was (the popup links to the full guide). */
const isNarrow = () => typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches;
const listeners = new Set<() => void>();
let nonce = 0;
/** Camera centre, kept outside the store so panning doesn't re-render anything. */
let view: { center: LngLat; zoom: number } = { center: [-81.2, 27.4], zoom: 6 };

function set(patch: Partial<MapState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const mapStore = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  selectLocation(id: string | null, opts: { fly?: boolean } = {}) {
    set({
      selectedId: id,
      selectedItem: null,
      selectedRegion: null,
      place: id ? null : state.place,
      popupNonce: ++nonce,
      sheetOpen: id && !isNarrow() ? true : state.sheetOpen,
      fly: id && opts.fly !== false ? { kind: "location", id, nonce: ++nonce } : state.fly,
    });
  },
  /** One item of a set. Opens the set too. The camera only moves when told where to go. */
  selectItem(id: string, item: number, go?: { at: LngLat; zoom?: number }) {
    set({
      selectedId: id,
      selectedItem: item,
      selectedRegion: null,
      place: null,
      popupNonce: ++nonce,
      sheetOpen: isNarrow() ? state.sheetOpen : true,
      fly: go ? { kind: "point", center: go.at, zoom: go.zoom ?? view.zoom, popup: true, nonce: ++nonce } : state.fly,
    });
  },
  selectRegion(id: RegionId | null, opts: { fly?: boolean } = {}) {
    set({
      selectedRegion: id,
      selectedId: null,
      selectedItem: null,
      place: id ? null : state.place,
      popupNonce: ++nonce,
      sheetOpen: id && !isNarrow() ? true : state.sheetOpen,
      fly: id && opts.fly !== false ? { kind: "region", id, nonce: ++nonce } : state.fly,
    });
  },
  back() {
    set({ selectedId: null, selectedItem: null, selectedRegion: null, place: null });
  },
  /** `zoom`: how close to look at it. Without one the map picks what suits the place. */
  focusPlace(place: PlaceFocus, opts: { fly?: boolean; zoom?: number } = {}) {
    set({
      place,
      selectedId: null,
      selectedItem: null,
      selectedRegion: null,
      popupNonce: ++nonce,
      fly:
        opts.zoom != null
          ? { kind: "point", center: [place.lng, place.lat], zoom: opts.zoom, popup: true, nonce: ++nonce }
          : opts.fly !== false
            ? { kind: "place", nonce: ++nonce }
            : state.fly,
    });
  },
  flyTo(center: LngLat, zoom: number) {
    set({ fly: { kind: "point", center, zoom, nonce: ++nonce } });
  },
  clearPlace() {
    set({ place: null });
  },
  setRoute(route: RouteState) {
    set({ route, fly: { kind: "route", nonce: ++nonce } });
  },
  clearRoute() {
    set({ route: null });
  },
  view: () => view,
  setView(v: { center: LngLat; zoom: number }) {
    view = v;
  },
  toggleCategory(id: CategoryId) {
    const has = state.categories.includes(id);
    set({ categories: has ? state.categories.filter((c) => c !== id) : [...state.categories, id], list: null, namedList: null });
  },
  setFilters(patch: Partial<Pick<MapState, "categories" | "confidence" | "query">>) {
    set({ ...patch, list: null, namedList: null });
  },
  resetFilters() {
    set({ categories: [], confidence: "all", query: "", highlightIds: [], list: null, namedList: null });
  },
  /** Show exactly these pins, in this order, and frame them. */
  showList(list: PinList, opts: { fit?: boolean } = {}) {
    set({
      list,
      namedList: null,
      categories: [],
      confidence: "all",
      query: "",
      highlightIds: [],
      selectedId: null,
      selectedItem: null,
      selectedRegion: null,
      place: null,
      fly: opts.fit !== false && list.ids.length ? { kind: "fit", ids: list.ids, nonce: ++nonce } : state.fly,
    });
  },
  /** Show exactly these shops, bars or buildings, and frame them. */
  showNamed(namedList: NamedList) {
    set({
      namedList,
      list: null,
      categories: [],
      confidence: "all",
      query: "",
      highlightIds: [],
      selectedId: null,
      selectedItem: null,
      selectedRegion: null,
      place: null,
      fly: { kind: "named", nonce: ++nonce },
    });
  },
  setHideFound(hideFound: boolean) {
    set({ hideFound });
  },
  highlight(ids: string[], opts: { fit?: boolean } = {}) {
    set({ highlightIds: ids, fly: opts.fit && ids.length ? { kind: "fit", ids, nonce: ++nonce } : state.fly });
  },
  home() {
    set({ fly: { kind: "home", nonce: ++nonce } });
  },
  togglePitch() {
    set({ pitched: !state.pitched });
  },
  zoomIn() {
    set({ nudge: { kind: "in", nonce: ++nonce } });
  },
  zoomOut() {
    set({ nudge: { kind: "out", nonce: ++nonce } });
  },
  /** Compass: face north and lay the map flat again. */
  resetNorth() {
    set(state.pitched ? { pitched: false } : { nudge: { kind: "north", nonce: ++nonce } });
  },
  /** The user tilted the map by hand: keep the 3D button honest without moving the camera. */
  syncPitched(pitched: boolean) {
    if (pitched !== state.pitched) set({ pitched });
  },
  setLook(look: LookId) {
    set({ look });
    remember("g6_look", look);
  },
  setNames(names: boolean) {
    set({ names });
    remember("g6_names", names ? "1" : "0");
  },
  setNamed(named: boolean) {
    set({ named });
    remember("g6_named", named ? "1" : "0");
  },
  setReal(real: boolean) {
    set({ real });
    remember("g6_real", real ? "1" : "0");
  },
  /** Switches the real places on for this visit, and opens one if given. */
  showReal(place?: PlaceFocus) {
    set({ real: true });
    if (place) mapStore.focusPlace(place);
  },
  /** Bring back this browser's map settings. Called once the page is up. */
  restoreSettings() {
    const look = recall("g6_look") as LookId | null;
    set({ look: LOOKS.some((l) => l.id === look) ? look! : "night", names: recall("g6_names") !== "0", named: recall("g6_named") !== "0", real: state.real || recall("g6_real") === "1" });
  },
  startPicking() {
    set({ picking: true, picked: null, sheetOpen: false });
  },
  pick(point: { lng: number; lat: number } | null) {
    set({ picking: false, picked: point });
  },
  cancelPicking() {
    set({ picking: false, picked: null });
  },
  setSheet(open: boolean) {
    set({ sheetOpen: open });
  },
  setVoiceOpen(open: boolean) {
    set({ voiceOpen: open });
  },
};

export function useMapStore<T>(selector: (s: MapState) => T): T {
  return useSyncExternalStore(
    mapStore.subscribe,
    () => selector(state),
    () => selector(initial),
  );
}

/**
 * Camera bearing and tilt for the compass. Kept apart from the main store so the
 * per-frame updates while someone rotates the map don't re-run anything else.
 */
export interface Camera {
  bearing: number;
  pitch: number;
}
const FLAT: Camera = { bearing: 0, pitch: 0 };
let camera: Camera = FLAT;
const cameraListeners = new Set<() => void>();
export const cameraStore = {
  get: () => camera,
  set(next: Camera) {
    if (next.bearing === camera.bearing && next.pitch === camera.pitch) return;
    camera = next;
    cameraListeners.forEach((l) => l());
  },
  subscribe(listener: () => void) {
    cameraListeners.add(listener);
    return () => cameraListeners.delete(listener);
  },
};
export function useCamera(): Camera {
  return useSyncExternalStore(cameraStore.subscribe, cameraStore.get, () => FLAT);
}
