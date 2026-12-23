"use client";

/**
 * "Found it" progress and the current hunt. Saved in this browser only; a link can
 * carry it to another device (see progress-code.ts). Items of a set (one mural out of
 * twenty) are tracked as "<location id>/<n>".
 *
 * Has no map data in it, so the guide pages stay light. What needs the full list is in
 * progress-all.ts.
 */
import { useSyncExternalStore } from "react";
import { pointKey } from "./point-key.ts";
import { encodeFound, packSets } from "./progress-code.ts";

const KEY = "g6_found";
const HUNT_KEY = "g6_hunt";

export interface Hunt {
  ids: string[];
  startedAt: string;
}
interface State {
  found: ReadonlySet<string>;
  hunt: Hunt | null;
  ready: boolean;
}

const EMPTY: State = { found: new Set(), hunt: null, ready: false };
let state: State = EMPTY;
const listeners = new Set<() => void>();

/** How many items each set has, so ticking the set ticks its items. */
const setSizes = new Map<string, number>();
export function knowSet(id: string, items: number) {
  if (items) setSizes.set(id, items);
}

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function read<T>(key: string): T | null {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null; // private mode or a damaged value: start fresh
  }
}
function write(key: string, value: unknown) {
  try {
    if (value == null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage is off: progress lasts for this visit */
  }
}

const strings = (xs: unknown): string[] => (Array.isArray(xs) ? xs.filter((x): x is string => typeof x === "string") : []);

function load() {
  const hunt = read<Hunt>(HUNT_KEY);
  const stops = strings(hunt?.ids);
  set({
    found: new Set(strings(read(KEY))),
    hunt: hunt && stops.length ? { ids: stops, startedAt: String(hunt.startedAt) } : null,
    ready: true,
  });
}

let started = false;
function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  load();
  // Another tab ticked something off.
  window.addEventListener("storage", (e) => {
    if (e.key === KEY || e.key === HUNT_KEY) load();
  });
}

export const progress = {
  get: () => {
    start();
    return state;
  },
  subscribe(listener: () => void) {
    // After hydration, so the server's markup and the first client render agree.
    if (!started) queueMicrotask(start);
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  setFound(ids: string[], found: boolean) {
    start();
    const next = new Set(state.found);
    for (const id of ids) {
      if (found) next.add(id);
      else next.delete(id);
      // Ticking a whole set ticks its items, and the other way round.
      const items = (parent: string) => Array.from({ length: setSizes.get(parent) ?? 0 }, (_, i) => pointKey(parent, i));
      for (const key of items(id)) {
        if (found) next.add(key);
        else next.delete(key);
      }
      const [parent] = id.split("/");
      if (parent !== id && setSizes.has(parent)) {
        if (items(parent).every((key) => next.has(key))) next.add(parent);
        else next.delete(parent);
      }
    }
    set({ found: next });
    write(KEY, [...next]);
  },
  toggle(id: string) {
    progress.setFound([id], !progress.get().found.has(id));
  },
  startHunt(ids: string[]) {
    start();
    const hunt = { ids, startedAt: new Date().toISOString() };
    set({ hunt });
    write(HUNT_KEY, hunt);
  },
  endHunt() {
    start();
    set({ hunt: null });
    write(HUNT_KEY, null);
  },
  reset() {
    start();
    set({ found: new Set(), hunt: null });
    write(KEY, null);
    write(HUNT_KEY, null);
  },
  /** Link that carries this progress to another device. */
  link(origin: string): string {
    return `${origin}/?progress=${encodeFound(packSets(progress.get().found, setSizes))}#map`;
  },
  merge(ids: string[]) {
    start();
    const next = new Set([...state.found, ...ids]);
    set({ found: next });
    write(KEY, [...next]);
  },
};

export function useProgress<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(
    progress.subscribe,
    () => selector(state),
    () => selector(EMPTY),
  );
}
