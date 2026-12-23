import Link from "next/link";
import { Fragment } from "react";
import { gameAddress, realAddressOf, realUrl, type NamedPlace } from "@/lib/gazetteer.ts";
import { kindColor, kindInfo } from "@/lib/place-kinds.ts";
import { PLACE_SOURCE, type RealSpot } from "@/lib/place-pages";

/** The map opens on it. Thousands of these links exist, so nothing is loaded ahead and search engines are told to skip them. */
export const onMap = (p: NamedPlace) => `/map?place=${p.key}`;

/** Named places as a compact list. `skip` is what the heading says already. */
export function PlaceRows({ places, skip = [], twin = true }: { places: readonly NamedPlace[]; skip?: readonly string[]; twin?: boolean }) {
  return (
    <ul className="spots">
      {places.map((p) => {
        const where = gameAddress(p)
          .split(", ")
          .filter((x) => !skip.includes(x))
          .join(", ");
        const kind = p.kind === "place" || skip.includes(p.kind) ? "" : kindInfo(p.kind).one;
        const real = twin ? realAddressOf(p) : null;
        return (
          <li key={p.key} style={{ "--cc": kindColor(p.kind) } as React.CSSProperties}>
            <Link href={onMap(p)} prefetch={false} rel="nofollow">
              {p.name}
            </Link>
            <span>
              {[kind, where].filter(Boolean).join(" · ")}
              {p.inside && <em>{kind || where ? " · " : ""}You can go in</em>}
            </span>
            {real && (
              <small>
                In real life: {p.real?.name ? real : `the building at ${real}`}
                {p.real?.gone && ` (${p.real.gone})`}
              </small>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** One real town: the real building first, then what it became. */
export function RealRows({ spots, city = false }: { spots: readonly RealSpot[]; city?: boolean }) {
  return (
    <ul className="spots">
      {spots.map((s) => {
        // The one with the name is the one Google knows.
        const url = realUrl(s.places.find((p) => p.real?.name) ?? s.places[0]);
        const name = s.name ?? s.street ?? s.city;
        const more = [s.name && s.street, city && name !== s.city && s.city, (s.name || s.street) && s.gone && (s.gone === "closed" ? "now closed" : "torn down")].filter(Boolean).join(" · ");
        return (
          <li key={s.key} style={{ "--cc": kindColor(s.places[0].kind) } as React.CSSProperties}>
            {url ? (
              <a href={url} target="_blank" rel="noopener nofollow">
                {name}
              </a>
            ) : (
              <b>{name}</b>
            )}
            {more && <span>{more}</span>}
            <small>
              In the game:{" "}
              {s.places.map((p, i) => (
                <Fragment key={p.key}>
                  {i > 0 && ", "}
                  <Link href={onMap(p)} prefetch={false} rel="nofollow">
                    {p.name}
                  </Link>
                </Fragment>
              ))}
              {s.places[0].area && ` (${s.places[0].area.name})`}
            </small>
          </li>
        );
      })}
    </ul>
  );
}

/** Who made the list, on every page that shows it. */
export function PlaceCredit({ children }: { children?: React.ReactNode }) {
  return (
    <p className="spots__credit">
      {children} Names and matches come from the community at{" "}
      <a href={PLACE_SOURCE.url} target="_blank" rel="noopener">
        {PLACE_SOURCE.name}
      </a>
      , shared under{" "}
      <a href={PLACE_SOURCE.licenceUrl} target="_blank" rel="noopener license">
        {PLACE_SOURCE.licence}
      </a>{" "}
      and adapted here. <Link href="/about#places">What we changed</Link>.
    </p>
  );
}
