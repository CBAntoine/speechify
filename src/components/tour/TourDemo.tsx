"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MLMap, Marker as MLMarker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import placesJson from "@data/demo-miami-beach.json";
import { STREET_TILES_URL } from "@/components/map/tiles";
import { bboxOf, formatDistance, type LngLat, type RouteResult } from "@/lib/geo-utils";
import { canListen, canSpeak, hush, listen, say, unlockSpeech } from "@/lib/speech";
import { createTourGuide, type TourAnswer, type TourPlace } from "@/lib/tour-brain";
import { Icon } from "../icons";
import { dayStyle } from "./day-style";

const PLACES = placesJson as TourPlace[];
const guide = createTourGuide(PLACES, "South Beach");
const KIND_COLOR: Record<TourPlace["kind"], string> = {
  sight: "#e8476a",
  food: "#e06a00",
  outdoors: "#1d8a4c",
  museum: "#7a4cc9",
  music: "#0b72b9",
  shopping: "#b5438f",
};
const HOME: [LngLat, LngLat] = [
  [-80.1435, 25.7615],
  [-80.1255, 25.7995],
];
const line = (coords: LngLat[]) => ({ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: coords } });
const HEARING: Record<string, string> = {
  blocked: "Your browser is blocking the microphone. You can type instead.",
  "no-mic": "I can't find a microphone. You can type instead.",
  silence: "I didn't hear anything. Tap the microphone and try again.",
  unavailable: "This browser can't listen right now. You can type instead.",
};

interface Line {
  who: "you" | "guide";
  text: string;
}

export default function TourDemo() {
  const box = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const markers = useRef(new Map<string, { marker: MLMarker; el: HTMLButtonElement }>());
  const shown = useRef<TourAnswer | null>(null);
  const place = useRef<{ at: string | null; walk: string[] }>({ at: null, walk: [] });
  const askRef = useRef<(q: string) => void>(() => {});
  const stopListening = useRef<(() => void) | null>(null);
  const turn = useRef(0);

  const [lines, setLines] = useState<Line[]>([{ who: "guide", text: "Hi! I know 16 places around South Beach. Tap the microphone and ask me something, or pick one of these." }]);
  const [chips, setChips] = useState<string[]>(guide.start);
  const [draft, setDraft] = useState("");
  const [hearing, setHearing] = useState(false);
  const [voice, setVoice] = useState({ in: false, out: false });
  const [aloud, setAloud] = useState(true);
  const [walkLabel, setWalkLabel] = useState("");
  const [mapDown, setMapDown] = useState(false);

  useEffect(() => {
    setVoice({ in: canListen(), out: canSpeak() });
    return () => {
      stopListening.current?.();
      hush();
    };
  }, []);

  /** Moves the map to match an answer. */
  const show = useCallback(async (a: TourAnswer) => {
    shown.current = a;
    const map = mapRef.current;
    if (!map?.getSource("walk")) return; // still loading: "load" replays the answer
    const mine = ++turn.current;
    const ids = a.ids;
    const walking = place.current.walk;
    markers.current.forEach(({ el }, id) => {
      const stop = walking.indexOf(id);
      el.classList.toggle("is-on", ids.includes(id));
      // Name tags on a handful of answers; on a long walk the numbers do the job.
      el.classList.toggle("is-named", ids.indexOf(id) === 0 || (ids.length <= 3 && ids.includes(id)));
      el.classList.toggle("is-dim", ids.length > 0 && !ids.includes(id) && stop < 0);
      el.dataset.stop = stop >= 0 ? String(stop + 1) : "";
    });
    box.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
    const source = map.getSource("walk") as GeoJSONSource;
    const spots = ids.map((id) => guide.place(id)!).filter(Boolean);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frame = (coords: LngLat[]) => {
      const [w, s, e, n] = bboxOf(coords);
      map.fitBounds([w, s, e, n], { padding: { top: 70, bottom: 50, left: 60, right: 60 }, maxZoom: 16.4, pitch: 30, duration: still ? 0 : 1400 });
    };
    if (a.route && spots.length > 1) {
      const straight = spots.map((p) => [p.lng, p.lat] as LngLat);
      frame(straight);
      source.setData(line(straight));
      setWalkLabel("");
      const url = `/api/route?mode=walking&stops=${spots.map((p) => `${p.lng},${p.lat}`).join(";")}`;
      const r = (await fetch(url)
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null)) as RouteResult | null;
      if (mine !== turn.current || !r?.coords?.length) return;
      source.setData(line(r.coords));
      setWalkLabel(`${formatDistance(r.distanceM)} on foot`);
      return;
    }
    if (!walking.length) {
      source.setData({ type: "FeatureCollection", features: [] });
      setWalkLabel("");
    }
    if (spots.length === 1) map.flyTo({ center: [spots[0].lng, spots[0].lat], zoom: 16.6, pitch: 50, bearing: -18, duration: still ? 0 : 1800, essential: true });
    else if (spots.length) frame(spots.map((p) => [p.lng, p.lat]));
  }, []);

  const ask = useCallback(
    (question: string) => {
      const q = question.trim();
      if (!q) return;
      const a = guide.answer(q, place.current);
      if (a.route) place.current = { at: a.ids[0], walk: a.ids.length > 2 ? a.ids : [] };
      else if (a.ids.length) place.current = { at: a.ids[0], walk: place.current.walk.includes(a.ids[0]) && a.ids.length === 1 ? place.current.walk : [] };
      setLines((l) => [...l.slice(-7), { who: "you", text: q }, { who: "guide", text: a.text }]);
      setChips(a.chips ?? guide.start);
      setDraft("");
      if (aloud) say(a.text);
      void show(a);
    },
    [aloud, show],
  );
  useEffect(() => {
    askRef.current = ask;
  }, [ask]);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [lines]);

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
      try {
        map = new ml.Map({
          container: el,
          style: dayStyle(),
          bounds: HOME,
          fitBoundsOptions: { padding: 20 },
          minZoom: 11,
          maxZoom: 18.5,
          maxBounds: [
            [-80.3, 25.65],
            [-79.98, 25.92],
          ],
          // The page scrolls under the map: two fingers (or Ctrl + wheel) move it.
          cooperativeGestures: true,
          attributionControl: { compact: true },
        });
      } catch (err) {
        console.warn("[demo] map unavailable", err);
        setMapDown(true);
        return;
      }
      const m = map;
      m.addControl(new ml.NavigationControl({ visualizePitch: true }), "top-right");
      m.on("load", () => {
        m.addSource("walk", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        const round = { "line-cap": "round", "line-join": "round" } as const;
        m.addLayer({ id: "walk-edge", type: "line", source: "walk", layout: round, paint: { "line-color": "#ffffff", "line-width": 9 } }, "street-names");
        m.addLayer({ id: "walk", type: "line", source: "walk", layout: round, paint: { "line-color": "#0b7285", "line-width": 5 } }, "street-names");
        mapRef.current = m;
        if (shown.current) void show(shown.current);
      });
      for (const p of PLACES) {
        const pin = document.createElement("button");
        pin.type = "button";
        pin.className = "tour-pin";
        pin.style.setProperty("--pc", KIND_COLOR[p.kind]);
        pin.setAttribute("aria-label", p.name);
        const label = document.createElement("span");
        label.textContent = p.name;
        pin.append(label);
        pin.addEventListener("click", (e) => {
          e.stopPropagation();
          unlockSpeech();
          askRef.current(`Tell me about ${p.name}`);
        });
        pins.set(p.id, { el: pin, marker: new ml.Marker({ element: pin, anchor: "center" }).setLngLat([p.lng, p.lat]).addTo(m) });
      }
    })();
    return () => {
      gone = true;
      mapRef.current = null;
      pins.clear();
      map?.remove();
    };
  }, [show]);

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
      onHeard: (alternatives) => ask(alternatives[0]),
      onError: problem,
      onEnd: () => setHearing(false),
    });
    if (!stopListening.current) {
      setHearing(false);
      problem("unavailable");
    }
  };

  return (
    <div className="tour">
      <div className="tour__map">
        <div ref={box} className="tour__canvas" role="application" aria-label="Demo map of South Beach, Miami" />
        {walkLabel && <p className="tour__walk">{walkLabel}</p>}
        {mapDown && <p className="tour__down">The map can&apos;t load here, but you can still ask the guide questions.</p>}
      </div>
      <div className="tour__chat">
        <div className="tour__head">
          <strong>South Beach guide</strong>
          {voice.out && (
            <button
              type="button"
              className="tour__mute"
              aria-pressed={!aloud}
              onClick={() => {
                if (aloud) hush();
                setAloud(!aloud);
              }}
            >
              <Icon name={aloud ? "speaker" : "speakerOff"} size={18} />
              {aloud ? "Voice on" : "Voice off"}
            </button>
          )}
        </div>
        <div className="tour__log" ref={log} aria-live="polite">
          {lines.map((l, i) => (
            <p key={`${i}-${l.text.slice(0, 12)}`} className={`tour__line tour__line--${l.who}`}>
              <span className="sr-only">{l.who === "you" ? "You: " : "Guide: "}</span>
              {l.text}
            </p>
          ))}
        </div>
        <div className="tour__chips">
          {chips.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                unlockSpeech();
                ask(c);
              }}
            >
              {c}
            </button>
          ))}
        </div>
        <form
          className="tour__ask"
          onSubmit={(e) => {
            e.preventDefault();
            unlockSpeech();
            ask(draft);
          }}
        >
          <label className="sr-only" htmlFor="tour-q">
            Ask the guide
          </label>
          <input id="tour-q" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={hearing ? "Listening…" : "Ask about South Beach"} autoComplete="off" maxLength={160} />
          {voice.in && (
            <button type="button" className={`tour__mic ${hearing ? "is-on" : ""}`} onClick={talk} aria-label={hearing ? "Stop listening" : "Ask out loud"}>
              <Icon name={hearing ? "close" : "mic"} size={20} />
            </button>
          )}
          <button type="submit" className="tour__send" aria-label="Ask" disabled={!draft.trim()}>
            <Icon name="send" size={18} />
          </button>
        </form>
      </div>
    </div>
  );
}
