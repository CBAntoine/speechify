"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { GeoJSONSource, Map as MLMap, Marker as MLMarker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./tour.css";
import { STREET_TILES_URL } from "@/components/map/tiles";
import { clusterPoints, zoomApart } from "@/lib/cluster";
import { bboxOf, formatDistance, formatDuration, haversineM, type LngLat, type RouteResult } from "@/lib/geo-utils";
import { keepFramed } from "@/lib/keep-framed";
import { canListen, canSpeak, hush, listen, say, unlockSpeech } from "@/lib/speech";
import { createTourGuide, nextContext, type Spot, type TourAnswer, type TourContext } from "@/lib/tour-brain";
import { kindsOf, readable, type TalkingMap as TalkingMapData, type TourPlace } from "@/lib/tour-map";
import { Icon } from "../icons";
import { dayStyle } from "./day-style";

const line = (coords: LngLat[]) => ({ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: coords } });
const HEARING: Record<string, string> = {
  blocked: "Your browser is blocking the microphone. You can type instead.",
  "no-mic": "I can't find a microphone. You can type instead.",
  silence: "I didn't hear anything. Tap the microphone and try again.",
  unavailable: "This browser can't listen right now. You can type instead.",
};
/** Where this tab remembers the stop somebody is on. Closing the tab forgets it. */
const placeKept = (map: TalkingMapData) => `tour ${window.location.pathname} ${map.name}`;
/** Room kept clear around the places: less on a phone, where the map is small. A route has its length written across the top, and names sit above their pins. */
const pad = (el: HTMLElement | null, route = false, names = false) =>
  el && el.clientWidth < 600
    ? { top: !route ? 48 : names ? 136 : 100, bottom: 28, left: names ? 72 : 34, right: names ? 80 : 56 }
    : { top: route ? 100 : 70, bottom: 50, left: names ? 90 : 60, right: names ? 90 : 60 };

interface Line {
  who: "you" | "guide";
  text: string;
}
interface Props {
  map: TalkingMapData;
  /** card: part of a longer page. page: fills the window. embed: fills somebody else's iframe. */
  variant?: "card" | "page" | "embed";
  /** Shown under the chat. */
  credit?: React.ReactNode;
}

const spotOf = (p: Spot): LngLat => [p.lng, p.lat];
/** 4, 6, 5 and 9 as "4–6, 9". */
function ranges(numbers: number[]): string {
  const out: number[][] = [];
  for (const n of [...numbers].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last && n === last.at(-1)! + 1) last.push(n);
    else out.push([n]);
  }
  return out.map((r) => (r.length > 1 ? `${r[0]}–${r.at(-1)}` : r[0])).join(", ");
}
const EMPTY = { type: "FeatureCollection" as const, features: [] };
/** Close enough to tell one market stall from the next. */
const CLOSEST = 20;
/** Google Maps takes this many stops in one link. */
const LINK_STOPS = 10;

/** The place in Google Maps, for turn-by-turn directions on the street. */
function directionsUrl(stops: TourPlace[], travel: TalkingMapData["travel"]): string {
  const at = (p: TourPlace) => `${p.lat},${p.lng}`;
  const q = new URLSearchParams({ api: "1", destination: at(stops.at(-1)!), travelmode: travel });
  if (stops.length > 2) {
    q.set("origin", at(stops[0]));
    q.set("waypoints", stops.slice(1, -1).map(at).join("|"));
  }
  return `https://www.google.com/maps/dir/?${q}`;
}

function whereAmI(): Promise<Spot | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lng: p.coords.longitude, lat: p.coords.latitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    );
  });
}

export default function TalkingMap({ map: data, variant = "card", credit }: Props) {
  const guide = useMemo(() => createTourGuide(data), [data]);
  const kinds = useMemo(() => new Map(kindsOf(data).map((k) => [k.id, k])), [data]);
  const box = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const markers = useRef(new Map<string, { marker: MLMarker; el: HTMLButtonElement }>());
  const regroup = useRef<() => void>(() => {});
  const framed = useRef<ReturnType<typeof keepFramed> | null>(null);
  const putMe = useRef<(at: Spot) => void>(() => {});
  const shown = useRef<TourAnswer | null>(null);
  /** The line on the map, so the same route is never fetched or drawn twice. */
  const drawn = useRef<{ key: string; coords: LngLat[] }>({ key: "", coords: [] });
  const ctx = useRef<TourContext>({ at: null, walk: guide.tour, stop: -1, me: null });
  const askRef = useRef<(q: string) => void>(() => {});
  const hereRef = useRef<(ids: string[]) => void>(() => {});
  const stopListening = useRef<(() => void) | null>(null);
  const asked = useRef(0);
  /** Hands-free: what to do as they move, where they were last seen, whether anybody is talking, and whether the map may follow them. */
  const moved = useRef<(me: Spot, accuracyM: number) => void>(() => {});
  const seen = useRef<[Spot, number] | null>(null);
  const talking = useRef({ guide: false, visitor: false, turn: 0 });
  const tracking = useRef({ on: false, last: 0 });
  const loud = useRef(true);

  const [lines, setLines] = useState<Line[]>([
    {
      who: "guide",
      text: guide.tour.length
        ? `Hi! This tour has ${guide.tour.length} stops around ${data.town}. Start it when you're ready, or ask me about any place on the map.`
        : `Hi! ${guide.intro}. Tap the microphone and ask me something, or pick one of these.`,
    },
  ]);
  const [chips, setChips] = useState<string[]>(guide.start);
  const [stops, setStops] = useState<TourPlace[]>([]);
  const [draft, setDraft] = useState("");
  const [hearing, setHearing] = useState(false);
  const [voice, setVoice] = useState({ in: false, out: false });
  const [aloud, setAloud] = useState(true);
  const speakUp = (on: boolean) => {
    loud.current = on;
    setAloud(on);
    if (!on) hush();
  };
  const [listing, setListing] = useState(false);
  const [routeLabel, setRouteLabel] = useState("");
  const [mapDown, setMapDown] = useState(false);
  /** Following a route with stops still to come. */
  const [onRoute, setOnRoute] = useState(guide.tour.length > 1);
  const [handsFree, setHandsFree] = useState(false);
  /** Times for the list of places. They depend on the moment, so they're worked out here and not on the server. */
  const [times, setTimes] = useState<Record<string, string>>({});
  useEffect(() => setTimes(guide.times()), [guide, listing]);

  useEffect(() => {
    setVoice({ in: canListen(), out: canSpeak() });
    return () => {
      stopListening.current?.();
      hush();
    };
  }, []);

  /** Moves the map to match an answer. Null for the map as it opens. */
  const show = useCallback(
    async (a: TourAnswer | null) => {
      shown.current = a;
      const map = mapRef.current;
      if (!map?.getSource("walk")) return; // still loading: "load" replays the answer
      const ids = a?.ids ?? [];
      const { walk = [], stop = -1, me } = ctx.current;
      markers.current.forEach(({ el }, id) => {
        const n = walk.indexOf(id);
        el.classList.toggle("is-on", ids.includes(id) && !a?.overview);
        // Name tags on a handful of answers; on a planned walk the numbers do the job.
        el.classList.toggle("is-named", !!a && !a.overview && !a.plan && (ids.indexOf(id) === 0 || (ids.length <= 3 && ids.includes(id))));
        el.classList.toggle("is-dim", ids.length > 0 && !ids.includes(id) && n < 0);
        el.classList.toggle("is-past", n >= 0 && n < stop);
        el.dataset.stop = n >= 0 ? String(n + 1) : "";
      });
      regroup.current();
      box.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
      const source = map.getSource("walk") as GeoJSONSource;
      const spots = ids.map((id) => guide.place(id)!).filter(Boolean);
      // Directions take the route's place while they're the answer. After that it comes back.
      const path: Spot[] = a?.route && !a.plan ? [...(a.fromMe && me ? [me] : []), ...spots] : walk.map((id) => guide.place(id)!);
      const straight = path.map(spotOf);
      const whole = !!a?.route && path.length > 1;
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const frame = (coords: LngLat[], maxZoom = 16.4) => {
        const [w, s, e, n] = bboxOf(coords);
        framed.current?.frame(
          (duration) => map.fitBounds([w, s, e, n], { padding: pad(box.current, path.length > 1, !!a && !a.plan && !a.overview), maxZoom, pitch: data.travel === "driving" ? 0 : 30, bearing: 0, duration }),
          still ? 0 : 1400,
        );
      };
      if (whole) frame(straight);
      else if (spots.length && spots.every((p) => haversineM(spotOf(p), spotOf(spots[0])) < (a?.overview ? 30 : 1))) {
        framed.current?.release(); // a resize already keeps the middle of the map where it is
        const center = spotOf(spots[0]);
        // One stall among many needs a closer look, and somebody who's already closer stays about there.
        const crowd = data.places.filter((p) => haversineM(spotOf(p), center) > 1 && haversineM(spotOf(p), center) < 25).length;
        const zoom = Math.max(crowd > 5 && !a?.overview ? 18 : 16.6, map.getBounds().contains(center) ? Math.min(18, map.getZoom()) : 0);
        map.flyTo({ center, zoom, pitch: 50, bearing: -18, duration: still ? 0 : 1800, essential: true });
      } else if (spots.length) {
        // Neighbouring stalls need a closer look than neighbouring streets.
        const doors = spots.filter((p, i) => spots.findIndex((x) => haversineM(spotOf(p), spotOf(x)) < 1) === i);
        frame(spots.map(spotOf), a?.overview ? undefined : ([16.4, 17, 17.5].find((z) => !clusterPoints(doors, z, 26).clusters.length) ?? 18));
      }

      const key = straight.join(" ");
      if (key === drawn.current.key) {
        if (whole) frame(drawn.current.coords);
        return;
      }
      drawn.current = { key, coords: straight };
      source.setData(path.length > 1 ? line(straight) : EMPTY);
      setRouteLabel("");
      if (path.length < 2) return;
      const r = (await fetch(`/api/route?mode=${data.travel}&stops=${straight.join(";")}`)
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null)) as RouteResult | null;
      if (drawn.current.key !== key) return;
      if (!r?.coords?.length) {
        drawn.current = { key: "", coords: [] }; // try again next time
        return;
      }
      drawn.current.coords = r.coords;
      source.setData(line(r.coords));
      if (whole && shown.current === a) frame(r.coords);
      setRouteLabel(`${r.approximate ? "About " : ""}${formatDistance(r.distanceM)}${r.durationS ? `, ${formatDuration(r.durationS)}` : ""} ${data.travel === "driving" ? "by car" : "on foot"}`);
    },
    [data, guide],
  );

  /** Once it's quiet again, looks at where they are: they may have reached a stop while somebody was talking. */
  const lookAgain = useCallback(() => void window.setTimeout(() => seen.current && moved.current(...seen.current), 400), []);

  /** Puts an answer on the screen, on the map and in the air. */
  const give = useCallback(
    (a: TourAnswer, silent = false) => {
      ctx.current = nextContext(ctx.current, a);
      const { walk = [], stop = -1 } = ctx.current;
      setListing(false);
      setLines((l) => [...l.slice(-7), { who: "guide", text: a.text }]);
      setChips(a.chips ?? guide.start);
      const spots = a.ids.map((id) => guide.place(id)!);
      setStops(a.overview ? [] : a.plan ? spots.slice(0, spots.length > LINK_STOPS ? 1 : LINK_STOPS) : a.route ? spots.slice(-1) : spots.length === 1 ? spots : []);
      setOnRoute(walk.length > 1 && stop < walk.length - 1);
      if (a.handsFree !== undefined) setHandsFree(a.handsFree);
      tracking.current = { on: a.stop !== undefined || !!a.plan || !!a.handsFree, last: 0 };
      try {
        if (stop >= 0) sessionStorage.setItem(placeKept(data), JSON.stringify([walk, stop]));
        else sessionStorage.removeItem(placeKept(data));
      } catch {
        /* storage is off: a reload starts from the top */
      }
      if (a.quiet) hush();
      const mine = ++talking.current.turn;
      talking.current.guide = !a.quiet;
      const done = () => {
        if (talking.current.turn !== mine) return;
        talking.current.guide = false;
        lookAgain();
      };
      if (silent || a.quiet) done();
      else if (loud.current) say(a.text, done);
      else window.setTimeout(done, a.text.length * 50); // long enough to read it
      void show(a);
    },
    [data, guide, lookAgain, show],
  );

  const ask = useCallback(
    async (question: string) => {
      const q = question.trim();
      if (!q) return;
      const mine = ++asked.current;
      setListing(false);
      setDraft("");
      setLines((l) => [...l.slice(-7), { who: "you", text: q }]);
      let a = guide.answer(q, ctx.current);
      if (a.needs === "location") {
        setChips([]);
        const me = await whereAmI();
        if (mine !== asked.current) return;
        if (me) {
          ctx.current = { ...ctx.current, me };
          putMe.current(me);
          a = guide.answer(q, ctx.current);
        } else a = { ...a, text: `I can't see your location. ${a.otherwise ?? `Tell me a place you're next to instead, like "what's near ${data.places[0].name}?"`}` };
      }
      give(a);
    },
    [data, give, guide],
  );
  useEffect(() => {
    askRef.current = (q) => void ask(q);
    hereRef.current = (ids) => {
      asked.current++;
      setLines((l) => [...l.slice(-7), { who: "you", text: "What's here?" }]);
      give(guide.here(ids));
    };
    moved.current = (me, accuracyM) => {
      ctx.current = { ...ctx.current, me };
      putMe.current(me);
      if (talking.current.guide || talking.current.visitor) return; // never over anybody's voice
      const there = guide.arrive(ctx.current, accuracyM);
      if (there) return give(there);
      // Between stops, keep them and the next one in view, until they move the map themselves.
      const { walk = [], stop = -1 } = ctx.current;
      const [last, next] = [guide.place(walk[stop]), guide.place(walk[stop + 1])];
      const map = mapRef.current;
      if (!map || !next || !tracking.current.on || performance.now() - tracking.current.last < 5000) return;
      if (last && haversineM(spotOf(me), spotOf(last)) < (data.travel === "driving" ? 200 : 60)) return;
      tracking.current.last = performance.now();
      const [w, s, e, n] = bboxOf([spotOf(me), spotOf(next)]);
      framed.current?.frame((duration) => map.fitBounds([w, s, e, n], { padding: pad(box.current, true), maxZoom: 16.4, pitch: 0, bearing: 0, duration }), 1000);
    };
  }, [ask, data, give, guide]);

  // Hands-free: watch where they are and keep the screen on, because a phone that goes dark stops telling us.
  useEffect(() => {
    if (!handsFree) return;
    let gone = false;
    let lock: WakeLockSentinel | undefined;
    const stayAwake = async () => {
      if (document.visibilityState !== "visible") return;
      const got = await navigator.wakeLock?.request("screen").catch(() => undefined);
      if (gone) void got?.release();
      else lock = got;
    };
    void stayAwake();
    document.addEventListener("visibilitychange", stayAwake);
    const watch = navigator.geolocation.watchPosition(
      (p) => {
        seen.current = [{ lng: p.coords.longitude, lat: p.coords.latitude }, p.coords.accuracy];
        moved.current(...seen.current);
      },
      undefined,
      { enableHighAccuracy: true, maximumAge: 3000 },
    );
    return () => {
      gone = true;
      seen.current = null;
      navigator.geolocation.clearWatch(watch);
      document.removeEventListener("visibilitychange", stayAwake);
      void lock?.release();
    };
  }, [handsFree]);

  // Phones drop pages they aren't showing. Coming back shouldn't mean starting the tour again.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    try {
      const [walk, stop] = JSON.parse(sessionStorage.getItem(placeKept(data)) ?? "[]") as unknown[];
      const back = guide.resume(walk, stop);
      if (back) give(back, true);
    } catch {
      /* nothing kept, or it can't be read */
    }
  }, [data, give, guide]);

  // Keep the start of the newest answer in view: on a phone a long one doesn't fit.
  useEffect(() => {
    const el = log.current;
    const newest = el && [...el.querySelectorAll<HTMLElement>(".tour__line")].at(-1);
    if (newest) el.scrollTo({ top: newest.offsetTop - 2, behavior: "smooth" });
  }, [lines, listing]);

  useEffect(() => {
    const el = box.current;
    const pins = markers.current;
    if (!el || !STREET_TILES_URL) {
      setMapDown(true);
      return;
    }
    let gone = false;
    let map: MLMap | null = null;
    void (async () => {
      const ml = await import("maplibre-gl");
      if (gone) return;
      ml.setWorkerUrl(`/vendor/maplibre-gl-worker.mjs?v=${ml.getVersion()}`);
      const [w, s, e, n] = bboxOf(data.places.map(spotOf));
      const room = Math.max(0.12, (e - w) * 0.8, (n - s) * 0.8);
      // A tour opens on its stops; its extras can be a pan away.
      const [ow, os, oe, on] = guide.tour.length ? bboxOf(guide.tour.map((id) => spotOf(guide.place(id)!))) : [w, s, e, n];
      const opening = { padding: pad(el, guide.tour.length > 0), maxZoom: 16 };
      try {
        map = new ml.Map({
          container: el,
          style: dayStyle(),
          bounds: [ow, os, oe, on],
          fitBoundsOptions: opening,
          maxZoom: CLOSEST,
          maxBounds: [
            [Math.max(-180, w - room), Math.max(-85, s - room)],
            [Math.min(180, e + room), Math.min(85, n + room)],
          ],
          // Inside a longer page, two fingers (or Ctrl + wheel) move the map so the page can scroll.
          cooperativeGestures: variant !== "page",
          attributionControl: { compact: true },
        });
      } catch (err) {
        console.warn("[talking map] map unavailable", err);
        setMapDown(true);
        return;
      }
      const m = map;
      framed.current = keepFramed(m);
      framed.current.hold((duration) => m.fitBounds([ow, os, oe, on], { ...opening, duration }));
      m.addControl(new ml.NavigationControl({ visualizePitch: true }), "top-right");
      const dot = document.createElement("div");
      dot.className = "tour-me";
      dot.setAttribute("role", "img");
      dot.setAttribute("aria-label", "You are here");
      const meMarker = new ml.Marker({ element: dot });
      putMe.current = (at) => {
        // Someone trying it from another city is off this map; the guide says so in words.
        if (at.lng > w - room && at.lng < e + room && at.lat > s - room && at.lat < n + room) meMarker.setLngLat([at.lng, at.lat]).addTo(m);
        else meMarker.remove();
      };
      const letGo = () => (tracking.current.on = false);
      m.on("dragstart", letGo);
      m.on("wheel", letGo);
      m.on("load", () => {
        m.addSource("walk", { type: "geojson", data: EMPTY });
        drawn.current = { key: "", coords: [] };
        const round = { "line-cap": "round", "line-join": "round" } as const;
        m.addLayer({ id: "walk-edge", type: "line", source: "walk", layout: round, paint: { "line-color": "#ffffff", "line-width": 9 } }, "street-names");
        m.addLayer({ id: "walk", type: "line", source: "walk", layout: round, paint: { "line-color": readable(data.colors?.main ?? "#0b7285"), "line-width": 5 } }, "street-names");
        mapRef.current = m;
        void show(shown.current);
        // The credits stay open for a few seconds, then fold into their "i" button.
        window.setTimeout(() => el.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"), 5000);
      });

      for (const p of data.places) {
        const pin = document.createElement("button");
        pin.type = "button";
        pin.className = "tour-pin";
        pin.style.setProperty("--pc", kinds.get(p.kind)?.color ?? "#d9365a");
        pin.setAttribute("aria-label", p.name);
        pin.dataset.stop = "";
        const { name, booth } = guide.tag(p.id);
        if (booth) pin.dataset.booth = booth;
        const label = document.createElement("span");
        label.textContent = p.name;
        const under = document.createElement("i");
        under.textContent = name;
        pin.append(label, under);
        pin.addEventListener("click", (ev) => {
          ev.stopPropagation();
          unlockSpeech();
          askRef.current(`Tell me about ${p.name}`);
        });
        pins.set(p.id, { el: pin, marker: new ml.Marker({ element: pin, anchor: "center" }).setLngLat([p.lng, p.lat]).addTo(m) });
      }

      // Pins that would sit on top of each other become one until you zoom in: "3" for three places,
      // "4–6" for those stops of a route.
      const badges = new Map<string, MLMarker>();
      const nameDots = () => {
        const kept: DOMRect[] = [];
        const covers = (r: DOMRect) => kept.some((k) => r.left < k.right && k.left < r.right && r.top < k.bottom && k.top < r.bottom);
        // Name tags that would cover each other, like three classes on one stage: the best answer keeps its name.
        const view = el.getBoundingClientRect();
        for (const id of shown.current?.ids ?? []) {
          const pin = pins.get(id)?.el;
          if (!pin?.classList.contains("is-named")) continue;
          pin.style.removeProperty("--nudge");
          const r = pin.firstElementChild!.getBoundingClientRect();
          const hidden = covers(r);
          pin.classList.toggle("is-crowded", hidden);
          if (hidden) continue;
          kept.push(r);
          // One by the side of the map moves in, so the whole name shows.
          const nudge = Math.max(0, view.left + 6 - r.left) - Math.max(0, r.right + 6 - view.right);
          if (nudge && r.right > view.left + 20 && r.left < view.right - 20) pin.style.setProperty("--nudge", `${Math.round(nudge)}px`);
        }
        if (m.isZooming()) return; // the names below are out of sight until it stops
        // The rest get their name under the dot, like any place on a map, as long as there's room.
        const inView = (r: DOMRect) => r.left > view.left + 4 && r.right < view.right - 4 && r.top > view.top + 4 && r.bottom < view.bottom - 4;
        for (const x of el.parentElement!.querySelectorAll(".maplibregl-ctrl, .tour__locate, .tour__walk, .tour__free")) kept.push(x.getBoundingClientRect());
        const marks = [...[...pins.values()].map((x) => x.el).filter((pin) => !pin.classList.contains("is-grouped")), ...[...badges.values()].map((x) => x.getElement())];
        for (const r of marks.map((mark) => mark.getBoundingClientRect())) kept.push(new DOMRect(r.x + 6, r.y + 6, r.width - 12, r.height - 12));
        const named = new Set(marks.filter((mark) => mark.matches(".is-named:not(.is-crowded)")).map((mark) => mark.querySelector("span")!.textContent));
        const names = marks.map((mark) => {
          const name = mark.querySelector("i");
          return name && !named.has(name.textContent) && !mark.matches(".is-named, .is-dim") ? name.getBoundingClientRect() : undefined;
        });
        marks.forEach((mark, i) => {
          const r = names[i];
          const room = !!r && inView(r) && !covers(r);
          mark.classList.toggle("has-room", room);
          if (room) kept.push(r);
        });
      };
      regroup.current = () => {
        const a = shown.current;
        const { walk = [] } = ctx.current;
        const alone = new Set(a && !a.overview && !a.plan ? a.ids : []);
        const loose = data.places.filter((p) => !alone.has(p.id));
        const clusters = [loose.filter((p) => !walk.includes(p.id)), loose.filter((p) => walk.includes(p.id))].flatMap((group, i) => {
          const gap = i ? 30 : group.some((p) => guide.tag(p.id).booth) ? 34 : 26; // booth numbers take more room than dots
          return clusterPoints(group, m.getZoom(), gap).clusters.map((c) => ({ ...c, gap, stops: i ? ranges(c.members.map((x) => walk.indexOf(x.id) + 1)) : "" }));
        });
        const grouped = new Set(clusters.flatMap((c) => c.members.map((x) => x.id)));
        pins.forEach(({ el: pin }, id) => pin.classList.toggle("is-grouped", grouped.has(id)));
        const live = new Set(clusters.map((c) => c.stops + c.key));
        for (const [key, marker] of badges)
          if (!live.has(key)) {
            marker.remove();
            badges.delete(key);
          }
        for (const c of clusters) {
          if (badges.has(c.stops + c.key)) continue;
          const badge = document.createElement("button");
          badge.type = "button";
          badge.className = `tour-group ${c.stops && "is-stops"}`;
          badge.textContent = c.stops || String(c.members.length);
          const ids = c.members.map((x) => x.id);
          const venue = guide.venue(ids);
          const under = venue ?? guide.span(ids);
          if (under) badge.append(Object.assign(document.createElement("i"), { textContent: under }));
          badge.setAttribute("aria-label", c.stops ? `Stops ${c.stops}. Show them.` : `${c.members.length} places here. Show them.`);
          badge.addEventListener("click", (ev) => {
            ev.stopPropagation();
            // In as far as it takes to see each one. What shares one spot, like the classes on a stage, gets listed instead.
            const apart = venue ? undefined : zoomApart(c.members, [17, 18, 19, CLOSEST], c.gap);
            if (!apart) {
              unlockSpeech();
              hereRef.current(ids);
              return;
            }
            const [bw, bs, be, bn] = bboxOf(c.members.map((x) => [x.lng, x.lat]));
            m.fitBounds([bw, bs, be, bn], { padding: pad(el), maxZoom: apart });
          });
          badges.set(c.stops + c.key, new ml.Marker({ element: badge, anchor: "center" }).setLngLat([c.lng, c.lat]).addTo(m));
        }
        nameDots();
      };
      regroup.current();
      let last = m.getZoom();
      m.on("zoom", () => {
        if (Math.abs(m.getZoom() - last) < 0.15) return;
        last = m.getZoom();
        regroup.current();
      });
      m.on("zoomstart", () => el.classList.add("is-zooming"));
      m.on("zoomend", () => {
        el.classList.remove("is-zooming");
        regroup.current();
      });
      m.on("moveend", nameDots);
    })();
    return () => {
      gone = true;
      mapRef.current = null;
      regroup.current = () => {};
      putMe.current = () => {};
      pins.clear();
      map?.remove();
    };
  }, [data, guide, kinds, show, variant]);

  const talk = () => {
    if (hearing) {
      stopListening.current?.();
      setHearing(false);
      return;
    }
    unlockSpeech();
    hush();
    setHearing(true);
    talking.current.visitor = true;
    const problem = (kind: string) => setLines((l) => [...l.slice(-7), { who: "guide", text: HEARING[kind] ?? HEARING.unavailable }]);
    stopListening.current = listen({
      onPartial: setDraft,
      onHeard: (alternatives) => void ask(alternatives[0]),
      onError: problem,
      onEnd: () => {
        setHearing(false);
        talking.current.visitor = false;
        lookAgain();
      },
    });
    if (!stopListening.current) {
      setHearing(false);
      talking.current.visitor = false;
      problem("unavailable");
    }
  };
  const press = (question: string) => {
    unlockSpeech();
    void ask(question);
  };

  const groups = useMemo(() => {
    const by = new Map<string, TourPlace[]>();
    if (guide.tour.length) by.set("The tour", guide.tour.map((id) => guide.place(id)!));
    for (const p of data.places) {
      if (guide.tour.includes(p.id)) continue;
      const key = p.area ?? kinds.get(p.kind)?.label ?? "places";
      by.set(key, [...(by.get(key) ?? []), p]);
    }
    return [...by].map(([label, places]) => ({ label: label[0].toUpperCase() + label.slice(1), places }));
  }, [data, guide, kinds]);

  const questions = useMemo(() => (data.answers ?? []).flatMap((a) => a.ask.find((q) => q.trim().endsWith("?")) ?? []), [data]);

  const colors: Record<string, string> = {};
  if (data.colors?.main) colors["--sea"] = readable(data.colors.main);
  if (data.colors?.accent) colors["--sun"] = data.colors.accent;
  const Title = variant === "page" ? "h1" : "h2";
  const started = lines.length > 1;
  const showList = listing || !started;

  return (
    <div className={`tour tour--${variant}`} style={colors as CSSProperties}>
      <div className="tour__map">
        <div ref={box} className="tour__canvas" role="application" aria-label={`Map of ${data.town}`} />
        <div className="tour__route">
          {routeLabel && <p className="tour__walk">{routeLabel}</p>}
          {onRoute && !mapDown && (
            <button
              type="button"
              className="tour__free"
              aria-pressed={handsFree}
              title={handsFree ? "Speaking up as you reach each stop" : "Speak up when I reach a stop"}
              onClick={() => {
                if (!handsFree) speakUp(true);
                press(handsFree ? "Turn off hands-free" : "Hands-free");
              }}
            >
              <Icon name="speaker" size={17} />
              Hands-free{handsFree ? " is on" : ""}
            </button>
          )}
        </div>
        <button type="button" className="tour__locate" onClick={() => press("What's near me?")} aria-label="What's near me?" title="What's near me?">
          <Icon name="target" size={20} />
        </button>
        {mapDown && <p className="tour__down">The map can&apos;t load here, but you can still ask the guide questions.</p>}
      </div>
      <div className="tour__chat">
        <div className="tour__head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {data.logo && <img src={data.logo} alt="" className="tour__logo" />}
          <Title>{data.name}</Title>
          {started && (
            <button type="button" className="tour__tool" aria-pressed={listing} onClick={() => setListing(!listing)}>
              <Icon name={listing ? "chat" : "list"} size={18} />
              {listing ? "Back" : "All places"}
            </button>
          )}
          {voice.out && (
            <button
              type="button"
              className="tour__tool"
              aria-pressed={!aloud}
              aria-label={aloud ? "Voice on" : "Voice off"}
              title={aloud ? "Voice on" : "Voice off"}
              onClick={() => speakUp(!aloud)}
            >
              <Icon name={aloud ? "speaker" : "speakerOff"} size={18} />
            </button>
          )}
        </div>

        <div className="tour__list" hidden={!showList}>
          {!started && <p className="tour__line">{lines[0].text}</p>}
          {groups.map((g) => (
            <section key={g.label}>
              <h3>{g.label}</h3>
              <ul>
                {g.places.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => press(`Tell me about ${p.name}`)}>
                      {guide.tour.includes(p.id) ? <b>{guide.tour.indexOf(p.id) + 1}</b> : <i style={{ background: kinds.get(p.kind)?.color }} aria-hidden="true" />}
                      <span>
                        {p.name}
                        {times[p.id] && <small>{times[p.id]}</small>}
                        {p.address && <small>{p.address}</small>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {questions.length > 0 && (
            <section>
              <h3>Good to know</h3>
              <ul>
                {questions.map((q) => (
                  <li key={q}>
                    <button type="button" onClick={() => press(q)}>
                      <b aria-hidden="true">?</b>
                      <span>{q}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {!showList && (
          <div className="tour__log" ref={log}>
            {lines.map((l, i) => (
              <p key={`${i}-${l.text.slice(0, 12)}`} className={`tour__line tour__line--${l.who}`}>
                <span className="sr-only">{l.who === "you" ? "You: " : "Guide: "}</span>
                {l.text}
              </p>
            ))}
            {stops.length > 0 && (
              <p className="tour__links">
                {stops.length === 1 && stops[0].link && (
                  <a href={stops[0].link.url} target="_blank" rel="noopener noreferrer" className="is-main">
                    {stops[0].link.label}
                  </a>
                )}
                <a href={directionsUrl(stops, data.travel)} target="_blank" rel="noopener noreferrer">
                  {stops.length > 1 ? "Open in Google Maps" : "Directions"}
                  <Icon name="external" size={14} />
                </a>
              </p>
            )}
          </div>
        )}
        <p className="sr-only" role="status">
          {started && lines.at(-1)?.who === "guide" ? lines.at(-1)?.text : ""}
        </p>
        {!listing && (
          <div className="tour__chips">
            {chips.map((c) => (
              <button key={c} type="button" onClick={() => press(c)}>
                {c}
              </button>
            ))}
          </div>
        )}
        <form
          className="tour__ask"
          onSubmit={(e) => {
            e.preventDefault();
            press(draft);
          }}
        >
          <label className="sr-only" htmlFor={`ask-${data.slug}`}>
            Ask the guide
          </label>
          <input id={`ask-${data.slug}`} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={hearing ? "Listening…" : `Ask about ${data.town}`} autoComplete="off" maxLength={160} />
          {voice.in && (
            <button type="button" className={`tour__mic ${hearing ? "is-on" : ""}`} onClick={talk} aria-label={hearing ? "Stop listening" : "Ask out loud"}>
              <Icon name={hearing ? "close" : "mic"} size={20} />
            </button>
          )}
          <button type="submit" className="tour__send" aria-label="Ask" disabled={!draft.trim()}>
            <Icon name="send" size={18} />
          </button>
        </form>
        {(credit || data.credit) && (
          <p className="tour__credit">
            {credit}
            {credit && data.credit ? " " : ""}
            {data.credit}
          </p>
        )}
      </div>
    </div>
  );
}
