"use client";

import { useSyncExternalStore } from "react";
import { CREW_PASS, FEATURES, FREE_HUNT_STOPS } from "./site";

/** Readable cookie set next to the signed one. It only hides ads and unlocks looks; anything that costs money is checked on the server. */
export const isCrew = () => typeof document !== "undefined" && document.cookie.split("; ").includes("na_crew_ui=1");

/** Extras are only held back while there's a pass to buy. Until then they're open to everyone. */
export const extrasOpen = () => !FEATURES.pass || isCrew();
export const huntLimit = () => (extrasOpen() ? CREW_PASS.huntStops : FREE_HUNT_STOPS);

const never = () => () => {};
/** null until the browser has answered, so the server's markup and the first render agree. */
export const useCrew = (): boolean | null => useSyncExternalStore<boolean | null>(never, isCrew, () => null);
export const useExtras = (): boolean => useSyncExternalStore(never, extrasOpen, () => !FEATURES.pass);
