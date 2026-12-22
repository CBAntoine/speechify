"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { GeoJSONSource, Map as MLMap, Marker as MLMarker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./tour.css";
import { STREET_TILES_URL } from "@/components/map/tiles";
import { clusterPoints } from "@/lib/cluster";
import { bboxOf, formatDistance, formatDuration, type LngLat, type RouteResult } from "@/lib/geo-utils";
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
/** Room kept clear around the places: less on a phone, where the map is small. A route has its length written across the top. */
const pad = (el: HTMLElement | null, route = false) => (el && el.clientWidth < 600 ? { top: route ? 100 : 48, bottom: 28, left: 34, right: 56 } : { top: route ? 100 : 70, bottom: 50, left: 60, right: 60 });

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

/** The place in Google Maps, for turn-by-turn directions on the street. */
function directionsUrl(stops: TourPlace[], travel: TalkingMapData["travel"]): string {
  const at = (p: TourPlace) => `${p.lat},${p.lng}`;
  const q = new URLSearchParams({ api: "1", destination: at(stops.at(-1)!), travelmode: travel });
  if (stops.length > 2) {
    q.set("origin", at(stops[0]));
    q.set("waypoints", stops.slice(1, -1).slice(0, 8).map(at).join("|"));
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
  const ctx = useRef<TourContext>({ at: null, walk: [], me: null });
  const askRef = useRef<(q: string) => void>(() => {});
  const stopListening = useRef<(() => void) | null>(null);
  const turn = useRef(0);
  const asked = useRef(0);

  const [lines, setLines] = useState<Line[]>([
    { who: "guide", text: `Hi! I know ${data.places.length} places around ${data.town}. Tap the microphone and ask me something, or pick one of these.` },
  ]);
  const [chips, setChips] = useState<string[]>(guide.start);
  const [stops, setStops] = useState<TourPlace[]>([]);
  const [draft, setDraft] = useState("");
  const [hearing, setHearing] = useState(false);
  const [voice, setVoice] = useState({ in: false, out: false });
  const [aloud, setAloud] = useState(true);
  const [listing, setListing] = useState(false);
  const [routeLabel, setRouteLabel] = useState("");
  const [mapDown, setMapDown] = useState(false);

  useEffect(() => {
    setVoice({ in: canListen(), out: canSpeak() });
    return () => {
      stopListening.current?.();
      hush();
    };
  }, []);

  /** Moves the map to match an answer. */
  const show = useCallback(
    async (a: TourAnswer) => {
      shown.current = a;
      const map = mapRef.current;
      if (!map?.getSource("walk")) return; // still loading: "load" replays the answer
      const mine = ++turn.current;
      const ids = a.ids;
      const walk = ctx.current.walk ?? [];
      markers.current.forEach(({ el }, id) => {
        const stop = walk.indexOf(id);
        el.classList.toggle("is-on", ids.includes(id) && !a.overview);
        // Name tags on a handful of answers; on a planned walk the numbers do the job.
        el.classList.toggle("is-named", !a.overview && !a.plan && (ids.indexOf(id) === 0 || (ids.length <= 3 && ids.includes(id))));
        el.classList.toggle("is-dim", ids.length > 0 && !ids.includes(id) && stop < 0);
        el.dataset.stop = stop >= 0 ? String(stop + 1) : "";
      });
      regroup.current();
      box.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
      const source = map.getSource("walk") as GeoJSONSource;
      const spots = ids.map((id) => guide.place(id)!).filter(Boolean);
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const flat = data.travel === "driving";
      const frame = (coords: LngLat[]) => {
        const [w, s, e, n] = bboxOf(coords);
        framed.current?.frame((duration) => map.fitBounds([w, s, e, n], { padding: pad(box.current, a.route), maxZoom: 16.4, pitch: flat ? 0 : 30, bearing: 0, duration }), still ? 0 : 1400);
      };
      const path = [...(a.fromMe && ctx.current.me ? [ctx.current.me] : []), ...spots];
      if (a.route && path.length > 1) {
        const straight = path.map((p) => [p.lng, p.lat] as LngLat);
        frame(straight);
        source.setData(line(straight));
        setRouteLabel("");
        const r = (await fetch(`/api/route?mode=${data.travel}&stops=${path.map((p) => `${p.lng},${p.lat}`).join(";")}`)
          .then((res) => (res.ok ? res.json() : null))
          .catch(() => null)) as RouteResult | null;
        if (mine !== turn.current || !r?.coords?.length) return;
        source.setData(line(r.coords));
        frame(r.coords);
        setRouteLabel(`${r.approximate ? "About " : ""}${formatDistance(r.distanceM)}${r.durationS ? `, ${formatDuration(r.durationS)}` : ""} ${data.travel === "driving" ? "by car" : "on foot"}`);
        return;
      }
      if (!walk.length) {
        source.setData({ type: "FeatureCollection", features: [] });
        setRouteLabel("");
      }
      if (spots.length === 1) {
        framed.current?.release(); // a resize already keeps the middle of the map where it is
        map.flyTo({ center: [spots[0].lng, spots[0].lat], zoom: 16.6, pitch: 50, bearing: -18, duration: still ? 0 : 1800, essential: true });
      } else if (spots.length) frame(spots.map((p) => [p.lng, p.lat]));
    },
    [data, guide],
  );

  const ask = useCallback(
    async (question: string) => {
      const q = question.trim();
      if (!q) return;
      const mine = ++asked.current;
      const add = (...more: Line[]) => setLines((l) => [...l.slice(-7), ...more]);
      setListing(false);
      setDraft("");
      add({ who: "you", text: q });
      let a = guide.answer(q, ctx.current);
      if (a.needs === "location") {
        setChips([]);
        const me = await whereAmI();
        if (mine !== asked.current) return;
        if (me) {
          ctx.current = { ...ctx.current, me };
          putMe.current(me);
          a = guide.answer(q, ctx.current);
        } else a = { ...a, text: `I can't see your location. Tell me a place you're next to instead, like "what's near ${data.places[0].name}?"` };
      }
      ctx.current = nextContext(ctx.current, a);
      add({ who: "guide", text: a.text });
      setChips(a.chips ?? guide.start);
      const spots = a.ids.map((id) => guide.place(id)!);
      setStops(a.overview ? [] : a.plan ? spots : a.route ? spots.slice(-1) : spots.length === 1 ? spots : []);
      if (aloud) say(a.text);
      void show(a);
    },
    [aloud, data, guide, show],
  );
  useEffect(() => {
    askRef.current = (q) => void ask(q);
  }, [ask]);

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
      const [w, s, e, n] = bboxOf(data.places.map((p) => [p.lng, p.lat]));
      const room = Math.max(0.12, (e - w) * 0.8, (n - s) * 0.8);
      try {
        map = new ml.Map({
          container: el,
          style: dayStyle(),
          bounds: [w, s, e, n],
          fitBoundsOptions: { padding: pad(el), maxZoom: 16 },
          maxZoom: 18.5,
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
      framed.current.hold((duration) => m.fitBounds([w, s, e, n], { padding: pad(el), maxZoom: 16, duration }));
      m.addControl(new ml.NavigationControl({ visualizePitch: true }), "top-right");
      let meMarker: MLMarker | null = null;
      putMe.current = (at) => {
        meMarker?.remove();
        const dot = document.createElement("div");
        dot.className = "tour-me";
        dot.setAttribute("role", "img");
        dot.setAttribute("aria-label", "You are here");
        // Someone trying it from another city is off this map; the guide says so in words.
        if (at.lng > w - room && at.lng < e + room && at.lat > s - room && at.lat < n + room) meMarker = new ml.Marker({ element: dot }).setLngLat([at.lng, at.lat]).addTo(m);
      };
      m.on("load", () => {
        m.addSource("walk", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        const round = { "line-cap": "round", "line-join": "round" } as const;
        m.addLayer({ id: "walk-edge", type: "line", source: "walk", layout: round, paint: { "line-color": "#ffffff", "line-width": 9 } }, "street-names");
        m.addLayer({ id: "walk", type: "line", source: "walk", layout: round, paint: { "line-color": readable(data.colors?.main ?? "#0b7285"), "line-width": 5 } }, "street-names");
        mapRef.current = m;
        if (shown.current) void show(shown.current);
        // The credits stay open for a few seconds, then fold into their "i" button.
        window.setTimeout(() => el.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"), 5000);
      });

      for (const p of data.places) {
        const pin = document.createElement("button");
        pin.type = "button";
        pin.className = "tour-pin";
        pin.style.setProperty("--pc", kinds.get(p.kind)?.color ?? "#d9365a");
        pin.setAttribute("aria-label", p.name);
        const label = document.createElement("span");
        label.textContent = p.name;
        pin.append(label);
        pin.addEventListener("click", (ev) => {
          ev.stopPropagation();
          unlockSpeech();
          askRef.current(`Tell me about ${p.name}`);
        });
        pins.set(p.id, { el: pin, marker: new ml.Marker({ element: pin, anchor: "center" }).setLngLat([p.lng, p.lat]).addTo(m) });
      }

      // Pins that would sit on top of each other become one numbered pin until you zoom in.
      const badges = new Map<string, MLMarker>();
      regroup.current = () => {
        const a = shown.current;
        const keep = new Set([...(a && !a.overview ? a.ids : []), ...(ctx.current.walk ?? [])]);
        const { clusters } = clusterPoints(data.places.filter((p) => !keep.has(p.id)), m.getZoom(), 26);
        const grouped = new Set(clusters.flatMap((c) => c.members.map((x) => x.id)));
        pins.forEach(({ el: pin }, id) => pin.classList.toggle("is-grouped", grouped.has(id)));
        const live = new Set(clusters.map((c) => c.key));
        for (const [key, marker] of badges)
          if (!live.has(key)) {
            marker.remove();
            badges.delete(key);
          }
        for (const c of clusters) {
          if (badges.has(c.key)) continue;
          const badge = document.createElement("button");
          badge.type = "button";
          badge.className = "tour-group";
          badge.textContent = String(c.members.length);
          badge.setAttribute("aria-label", `${c.members.length} places here. Zoom in.`);
          badge.addEventListener("click", (ev) => {
            ev.stopPropagation();
            const [bw, bs, be, bn] = bboxOf(c.members.map((x) => [x.lng, x.lat]));
            m.fitBounds([bw, bs, be, bn], { padding: pad(el), maxZoom: 17 });
          });
          badges.set(c.key, new ml.Marker({ element: badge, anchor: "center" }).setLngLat([c.lng, c.lat]).addTo(m));
        }
      };
      regroup.current();
      let last = m.getZoom();
      m.on("zoom", () => {
        if (Math.abs(m.getZoom() - last) < 0.15) return;
        last = m.getZoom();
        regroup.current();
      });
      m.on("zoomend", () => regroup.current());
    })();
    return () => {
      gone = true;
      mapRef.current = null;
      regroup.current = () => {};
      putMe.current = () => {};
      pins.clear();
      map?.remove();
    };
  }, [data, kinds, show, variant]);

  const talk = () => {
    if (hearing) {
      stopListening.current?.();
      setHearing(false);
      return;
    }
    unlockSpeech();
    hush();
    setHearing(true);
    const problem = (kind: string) => setLines((l) => [...l.slice(-7), { who: "guide", text: HEARING[kind] ?? HEARING.unavailable }]);
    stopListening.current = listen({
      onPartial: setDraft,
      onHeard: (alternatives) => void ask(alternatives[0]),
      onError: problem,
      onEnd: () => setHearing(false),
    });
    if (!stopListening.current) {
      setHearing(false);
      problem("unavailable");
    }
  };
  const press = (question: string) => {
    unlockSpeech();
    void ask(question);
  };

  const groups = useMemo(() => {
    const by = new Map<string, TourPlace[]>();
    for (const p of data.places) {
      const key = p.area ?? kinds.get(p.kind)?.label ?? "places";
      by.set(key, [...(by.get(key) ?? []), p]);
    }
    return [...by].map(([label, places]) => ({ label: label[0].toUpperCase() + label.slice(1), places }));
  }, [data, kinds]);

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
        {routeLabel && <p className="tour__walk">{routeLabel}</p>}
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
              onClick={() => {
                if (aloud) hush();
                setAloud(!aloud);
              }}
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
                      <i style={{ background: kinds.get(p.kind)?.color }} aria-hidden="true" />
                      <span>
                        {p.name}
                        {p.address && <small>{p.address}</small>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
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
