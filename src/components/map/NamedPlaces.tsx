"use client";

/** The part of the panel about shops, bars, hotels, buildings and streets: what matches a search, and the list that was asked for. */
import { useMemo, useState } from "react";
import { askTitle, gameAddress, type GameStreet, type Gazetteer, type NamedPlace } from "@/lib/gazetteer.ts";
import { mapStore, useMapStore } from "@/lib/map-store";
import { namedFocus, showStreet, useNamedPlaces } from "@/lib/named-places";
import { kindColor, kindInfo } from "@/lib/place-kinds.ts";

const FIRST = 4;
const PAGE = 40;

/** Phones: the panel covers the map, so make room to see it. */
const makeRoom = () => window.matchMedia("(max-width: 1023px)").matches && mapStore.setSheet(false);

function open(p: NamedPlace) {
  makeRoom();
  mapStore.focusPlace(namedFocus(p));
}

interface Matches {
  street: GameStreet | null;
  /** A whole kind: "gas stations in Crosstown". */
  all: { title: string; places: NamedPlace[] } | null;
  places: NamedPlace[];
}

function matchesFor(g: Gazetteer, query: string): Matches {
  const { center, zoom } = mapStore.view();
  const near = zoom >= 9 ? center : undefined;
  const ask = g.ask(query);
  const kind = ask && !ask.rest.length ? g.answer(ask, near ?? (ask.nearest || ask.here ? center : undefined)) : [];
  const named = g.search(query, { limit: PAGE, near });
  const street = g.street(query);
  return {
    street,
    all: ask && kind.length > 1 ? { title: askTitle(ask), places: kind } : null,
    // "Hoodwnks": a letter off.
    places: named.length ? named : kind.length || street ? kind : g.search(query, { limit: PAGE, minCoverage: 0.7, minName: 0.4, near }),
  };
}

/** Under the search box: the shops, bars, buildings and streets that match what was typed. */
export function NamedMatches({ query }: { query: string }) {
  const q = query.trim();
  const g = useNamedPlaces(q.length > 1);
  const [more, setMore] = useState(false);
  const hit = useMemo(() => (g && q.length > 1 ? matchesFor(g, q) : null), [g, q]);
  if (!hit || (!hit.street && !hit.all && !hit.places.length)) return null;
  const { street, all, places } = hit;
  return (
    <section className="named" aria-label="Shops, bars, buildings and streets">
      <h2 className="list-heading">Places in the game</h2>
      <ul className="result-list">
        {street && (
          <li>
            <button
              type="button"
              className="result"
              onClick={() => {
                makeRoom();
                showStreet(street);
              }}
            >
              <span className="ring ring--street" aria-hidden="true" />
              <span className="result__text">
                <span className="result__name">{street.name}</span>
                <span className="result__meta">{streetMeta(street)}</span>
              </span>
            </button>
          </li>
        )}
        {all && (
          <li>
            <button
              type="button"
              className="result"
              onClick={() => {
                makeRoom();
                mapStore.showNamed(all);
              }}
            >
              <span className="ring ring--all" style={{ "--cc": kindColor(all.places[0].kind) } as React.CSSProperties} aria-hidden="true" />
              <span className="result__text">
                <span className="result__name">All {all.places.length} on the map</span>
                <span className="result__meta">{all.title}</span>
              </span>
            </button>
          </li>
        )}
        {places.slice(0, more ? PAGE : FIRST).map((p) => (
          <Row key={p.key} p={p} />
        ))}
      </ul>
      {places.length > FIRST && !more && (
        <button type="button" className="text-btn" onClick={() => setMore(true)}>
          {places.length < PAGE ? `${places.length - FIRST} more` : "More"}
        </button>
      )}
    </section>
  );
}

export function streetMeta(s: GameStreet): string {
  const where = s.areas
    .slice(0, 2)
    .map((a) => a.name)
    .join(" and ");
  return `Street${where ? ` in ${where}` : ""}${s.count ? ` · ${s.count} ${s.count === 1 ? "place" : "places"}` : ""}`;
}

/** `said`: what the list's title says already, so the rows don't repeat it. */
function Row({ p, said = "" }: { p: NamedPlace; said?: string }) {
  const on = useMapStore((s) => s.place?.named?.key === p.key);
  const where = gameAddress(p)
    .split(", ")
    .filter((x) => !said.includes(x))
    .join(", ");
  const about = [p.kind === "place" ? null : kindInfo(p.kind).one, where].filter(Boolean).join(" · ");
  return (
    <li>
      <button type="button" className={`result ${on ? "is-highlight" : ""}`} onClick={() => open(p)} style={{ "--cc": kindColor(p.kind) } as React.CSSProperties}>
        <span className="ring" aria-hidden="true" />
        <span className="result__text">
          <span className="result__name">{p.name}</span>
          <span className="result__meta">
            {about}
            {p.inside && about && " · "}
            {p.inside && <span className="result__in">You can go in</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

/** The list that was asked for: "Gas stations in Crosstown", or everything on one street. */
export function NamedResults() {
  const list = useMapStore((s) => s.namedList);
  const [limit, setLimit] = useState(PAGE);
  if (!list) return null;
  const { street, places } = list;
  return (
    <>
      {street && (
        <p className="named__note">
          {street.road ? `On this map it runs along the real ${title(street.road)}.` : "It doesn't match one real road, so only the places on it are shown."}
        </p>
      )}
      <ul className="result-list">
        {places.slice(0, limit).map((p) => (
          <Row key={p.key} p={p} said={list.title} />
        ))}
      </ul>
      {places.length > limit && (
        <button type="button" className="btn btn--ghost btn--sm btn--block" onClick={() => setLimit(limit + PAGE)}>
          Show {Math.min(PAGE, places.length - limit)} more
        </button>
      )}
      <p className="named__note">
        Place data: <a href="/about#places">gtadb.org, adapted</a>. Pins are at the real buildings where those are known, and approximate elsewhere.
      </p>
    </>
  );
}

/** "washington avenue" → "Washington Avenue". */
const title = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
