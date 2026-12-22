"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { mapStore, useMapStore, type RouteState } from "@/lib/map-store";
import { formatDistance, formatDuration, type TravelMode } from "@/lib/geo-utils";
import { progress, useProgress } from "@/lib/progress";
import { drawHunt, drawRoute } from "@/lib/spots";

const MODES: { id: TravelMode; label: string }[] = [
  { id: "driving", label: "Drive" },
  { id: "walking", label: "Walk" },
  { id: "cycling", label: "Bike" },
];

/** Directions for whatever route is on the map: A to B, or a hunt with several stops. */
export default function RouteCard() {
  const route = useMapStore((s) => s.route);
  const [busy, setBusy] = useState(false);
  if (!route) return null;

  const switchMode = async (mode: TravelMode) => {
    if (mode === route.mode || busy) return;
    setBusy(true);
    try {
      if (route.stops) await drawHunt(route.stops.map((s) => s.locationId!), mode);
      else await drawRoute(route.from, route.to, mode);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`route-card ${route.stops ? "route-card--hunt" : ""}`} aria-label={route.stops ? "Your hunt" : "Route"} aria-busy={busy}>
      {route.stops ? <Hunt route={route} stops={route.stops} /> : <Directions route={route} />}
      <div className="route-card__modes" role="group" aria-label="Travel mode">
        {MODES.map((m) => (
          <button key={m.id} type="button" className={m.id === route.mode ? "is-on" : ""} aria-pressed={m.id === route.mode} onClick={() => void switchMode(m.id)}>
            {m.label}
          </button>
        ))}
      </div>
      {route.approximate ? (
        <p className="route-card__warn">Straight-line estimate: live street routing isn&apos;t answering right now.</p>
      ) : (
        <p className="route-card__note">Real Florida roads. The game&apos;s streets differ, so use it for order and direction.</p>
      )}
      {!route.stops && route.steps.length > 0 && <Steps route={route} />}
    </section>
  );
}

function Stats({ route }: { route: RouteState }) {
  return (
    <p className="route-card__stats">
      <strong>{formatDistance(route.distanceM)}</strong>
      {route.durationS != null && (
        <>
          {" "}
          · {route.approximate ? "about " : ""}
          {formatDuration(route.durationS)}
        </>
      )}
      {route.via.length > 0 && !route.stops && <> · via {route.via.join(", ")}</>}
    </p>
  );
}

function Close({ label }: { label: string }) {
  return (
    <button type="button" className="route-card__close" onClick={() => mapStore.clearRoute()} aria-label={label} title={label}>
      ×
    </button>
  );
}

function Directions({ route }: { route: RouteState }) {
  return (
    <>
      <div className="route-card__head">
        <p className="route-card__ends" title={`${route.from.name} to ${route.to.name}`}>
          <b className="route-card__a">A</b>
          {route.from.name}
          <span aria-hidden="true"> → </span>
          <b className="route-card__b">B</b>
          {route.to.name}
        </p>
        <Close label="Clear route" />
      </div>
      <Stats route={route} />
    </>
  );
}

function Hunt({ route, stops }: { route: RouteState; stops: NonNullable<RouteState["stops"]> }) {
  const found = useProgress((s) => s.found);
  const [open, setOpen] = useState(false);
  const done = stops.filter((s) => found.has(s.locationId!)).length;
  const next = stops.findIndex((s) => !found.has(s.locationId!));
  return (
    <>
      <div className="route-card__head">
        <p className="route-card__ends">
          <Icon name="trophy" size={16} /> <strong>{next < 0 ? "Hunt complete" : "Your hunt"}</strong> · {done} of {stops.length} found
        </p>
        <Close label="Hide the route" />
      </div>
      <div className="bar" aria-hidden="true">
        <span style={{ width: `${(done / stops.length) * 100}%` }} />
      </div>
      <Stats route={route} />
      {next >= 0 ? (
        <button type="button" className="route-card__next" onClick={() => mapStore.selectLocation(stops[next].locationId!)}>
          <b>{next + 1}</b>
          <span>
            <small>{done ? "Next stop" : "Start here"}</small>
            {stops[next].name}
          </span>
          <Icon name="target" size={18} />
        </button>
      ) : (
        <p className="route-card__note">Every stop ticked off. Nice work.</p>
      )}
      <div className="route-card__row">
        <button type="button" className="route-card__toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "Hide stops" : `All ${stops.length} stops`}
        </button>
        <button
          type="button"
          className="route-card__toggle"
          onClick={() => {
            progress.endHunt();
            mapStore.clearRoute();
          }}
        >
          End hunt
        </button>
      </div>
      {open && (
        <ol className="route-card__stops">
          {stops.map((s, i) => {
            const on = found.has(s.locationId!);
            return (
              <li key={s.locationId} className={on ? "is-found" : ""}>
                <button type="button" className={`tick ${on ? "is-on" : ""}`} onClick={() => progress.toggle(s.locationId!)} aria-pressed={on} aria-label={on ? `Unmark ${s.name}` : `Mark ${s.name} as found`}>
                  {on ? <Icon name="check" size={14} strokeWidth={2.8} /> : i + 1}
                </button>
                <button type="button" onClick={() => mapStore.selectLocation(s.locationId!)}>
                  {s.name}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

function Steps({ route }: { route: RouteState }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="route-card__toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? "Hide steps" : `Show ${route.steps.length} steps`}
      </button>
      {open && (
        <ol className="route-card__steps">
          {route.steps.map((st, i) => (
            <li key={i}>
              <button type="button" onClick={() => mapStore.flyTo(st.location, 17)}>
                {st.text}
              </button>
              {st.distanceM > 0 && <span>{formatDistance(st.distanceM)}</span>}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
