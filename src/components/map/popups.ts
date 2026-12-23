import { CATEGORIES, CONFIDENCE, locationById, regionById, spotLabel, whereIs, type PlacedItem } from "@/lib/data";
import { formatDistance, haversineM } from "@/lib/geo-utils";
import { REAL_CONFIDENCE, REAL_PAGE, googleUrl, realTwin, realTwinOf } from "@/lib/real-life";
import { codesOf } from "@/lib/set-items.ts";
import type { MapLocation, RealPlace, Region } from "@/lib/types";
import type { PlaceFocus, RouteEnd } from "@/lib/map-store";
import { kindWord, realLine as basedOn, realUrl, spotLine, type NamedPlace } from "@/lib/gazetteer.ts";
import { kindColor, kindInfo } from "@/lib/place-kinds.ts";

/** Popup markup is built from our data and geocoder answers: escape everything. */
export const esc = (s: string | number | null | undefined) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const KIND_LABEL: Record<string, string> = {
  residential: "Street",
  primary: "Street",
  secondary: "Street",
  tertiary: "Street",
  trunk: "Highway",
  motorway: "Highway",
  pedestrian: "Street",
  neighbourhood: "Neighbourhood",
  suburb: "Neighbourhood",
  quarter: "Neighbourhood",
  city: "City",
  town: "Town",
  village: "Village",
  beach: "Beach",
  park: "Park",
  island: "Island",
  aerodrome: "Airport",
  stadium: "Stadium",
  museum: "Museum",
  attraction: "Landmark",
  hotel: "Hotel",
};

function routeButton(from: RouteEnd | null | undefined, to: { lng: number; lat: number }) {
  if (!from || haversineM([from.lng, from.lat], [to.lng, to.lat]) < 60) return "";
  return `<button type="button" class="pop__btn" data-act="route">Route from ${esc(from.name)}</button>`;
}

/** "In real life: Clevelander South Beach, Miami Beach", which takes you there. */
function realLine(twin: ReturnType<typeof realTwin>) {
  if (!twin) return "";
  const text = esc(twin.text);
  return `<p class="pop__set">In real life: ${twin.place ? `<button type="button" class="pop__link" data-act="real" data-id="${esc(twin.place.id)}">${text}</button>` : text}</p>`;
}

/** A keypad code, big enough to read from the sofa. */
export const codeChip = (c: { label: string; code: string }) => `<span class="code"><small>${esc(c.label)}</small><b>${esc(c.code)}</b></span>`;

export function locationPopup(loc: MapLocation & { lng: number; lat: number }, opts: { narrow: boolean; from?: RouteEnd | null; found: boolean }) {
  const cat = CATEGORIES[loc.category];
  const conf = CONFIDENCE[loc.confidence];
  const steps = !opts.narrow && !loc.codes?.length ? (loc.steps ?? []).slice(0, 3) : [];
  const reward = loc.rewards?.length ? `<p class="pop__reward"><b>You get</b> ${esc(loc.rewards.slice(0, 2).join(", "))}</p>` : "";
  const body = `${loc.codes?.length ? `<div class="pop__codes">${loc.codes.slice(0, 3).map(codeChip).join("")}</div>` : ""}
  <p class="pop__text">${esc(loc.summary)}</p>
  ${reward}
  ${steps.length ? `<p class="pop__sub">How to do it</p><ol class="pop__steps">${steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}`;
  return `<div class="pop${opts.narrow ? " pop--narrow" : ""}${loc.spoiler ? " is-hiding" : ""}" style="--c:${cat.color}">
  <div class="pop__meta"><span class="pop__cat">${esc(cat.label)}</span><span class="pop__conf" style="--cc:${conf.color}" title="${esc(conf.help)}">${esc(conf.label)}</span></div>
  <h3 class="pop__title">${esc(loc.name)}</h3>
  ${loc.spoiler ? `<div class="pop__veil"><p>Story spoiler</p><button type="button" class="pop__btn" data-act="reveal">Show me anyway</button></div>` : ""}
  <div class="pop__body">${body}</div>
  <p class="pop__note">${esc(`${whereIs(loc)} · ${spotLabel(loc)}`)}</p>
  ${loc.spoiler ? "" : realLine(realTwinOf(loc))}
  <div class="pop__actions"><button type="button" class="pop__btn pop__btn--primary" data-act="guide">Full guide</button><button type="button" class="pop__btn pop__btn--found${opts.found ? " is-on" : ""}" data-act="found" aria-pressed="${opts.found}">${opts.found ? "Found ✓" : "Found it"}</button><button type="button" class="pop__btn" data-act="share">Share</button>${routeButton(opts.from, loc)}</div>
</div>`;
}

/** One item of a set: which one, where to look, and a tick just for it. */
export function itemPopup(loc: MapLocation, item: PlacedItem, opts: { narrow: boolean; from?: RouteEnd | null; found: boolean }) {
  const cat = CATEGORIES[loc.category];
  const total = loc.points?.length ?? 0;
  const where = [item.place && !item.name.includes(item.place) ? item.place : null, "Approximate spot"].filter(Boolean).join(" · ");
  const codes = codesOf({ loc, i: item.i });
  return `<div class="pop${opts.narrow ? " pop--narrow" : ""}" style="--c:${cat.color}">
  <div class="pop__meta"><span class="pop__cat">${esc(cat.label)}</span><span class="pop__conf" style="--cc:${cat.color}">Spot ${item.i + 1} of ${total}</span></div>
  <h3 class="pop__title">${esc(item.name)}</h3>
  ${codes.length ? `<div class="pop__codes">${codes.map((c) => codeChip(codes.length > 1 ? c : { label: "Code", code: c.code })).join("")}</div>` : ""}
  ${item.area ? `<p class="pop__text pop__text--all">${esc(item.area)}</p>` : ""}
  <p class="pop__note">${esc(where)}</p>
  <p class="pop__set">Part of <button type="button" class="pop__link" data-act="pin" data-id="${esc(loc.id)}">${esc(loc.name)}</button></p>
  <div class="pop__actions"><button type="button" class="pop__btn pop__btn--primary pop__btn--found${opts.found ? " is-on" : ""}" data-act="found" aria-pressed="${opts.found}">${opts.found ? "Found ✓" : "Found it"}</button><button type="button" class="pop__btn" data-act="guide">Full guide</button>${routeButton(opts.from, item)}</div>
</div>`;
}

const GAME_KIND: Record<string, string> = {
  county: "County",
  city: "City",
  town: "Town",
  neighborhood: "Neighbourhood",
  street: "Street",
  island: "Island",
  lake: "Lake",
  river: "River",
  park: "Park",
  landmark: "Landmark",
};

export function placePopup(place: PlaceFocus, opts: { narrow: boolean; from?: RouteEnd | null }) {
  const region = regionById(place.region);
  const kind = (place.inGame ? GAME_KIND[place.kind] : KIND_LABEL[place.kind]) ?? "Place";
  const all = place.nearby
    .map((id) => locationById(id))
    .filter((l): l is MapLocation & { lng: number; lat: number } => !!l && l.lng != null && l.lat != null);
  const nearby = all.slice(0, opts.narrow ? 2 : 4);
  const text = place.inGame
    ? `${esc(place.about ?? `${/^[aeiou]/i.test(kind) ? "An" : "A"} ${kind.toLowerCase()} in Leonida.`)}`
    : `${esc(place.label)}. A real-world ${esc(kind.toLowerCase())} on the stand-in map${region ? `, inside the ${esc(region.name)} region` : ""}. The in-game layout differs.`;
  return `<div class="pop${opts.narrow ? " pop--narrow" : ""}" style="--c:${place.inGame ? "#ff8fc0" : "#4db2ff"}">
  <div class="pop__meta"><span class="pop__cat">${esc(place.inGame ? `In-game ${kind.toLowerCase()}` : kind)}</span>${region ? `<span class="pop__conf" style="--cc:${region.color}">${esc(region.name)}</span>` : ""}</div>
  <h3 class="pop__title">${esc(place.name)}</h3>
  <p class="pop__text">${text}</p>
  ${
    nearby.length
      ? `<p class="pop__sub">${place.inGame ? "Finds here" : "Finds nearby"}</p><ul class="pop__list">${nearby
          .map(
            (l) =>
              `<li><button type="button" class="pop__link" data-act="pin" data-id="${esc(l.id)}">${esc(l.name)}</button><span>${place.inGame ? esc(CATEGORIES[l.category].label) : formatDistance(haversineM([place.lng, place.lat], [l.lng, l.lat]))}</span></li>`,
          )
          .join("")}</ul>`
      : ""
  }
  ${place.inGame ? `${realLine(realTwin(place.name)) || '<p class="pop__note">Shown at its stand-in spot on the real Florida map.</p>'}` : ""}
  <div class="pop__actions">${all.length > nearby.length ? `<button type="button" class="pop__btn pop__btn--primary" data-act="all-near">Show all ${all.length}</button>` : ""}${routeButton(opts.from, place)}</div>
</div>`;
}

/** A shop, bar, hotel or building with a name in the game: what it is, where it stands, and what it's modelled on. */
export function namedPopup(place: PlaceFocus, p: NamedPlace, opts: { narrow: boolean; from?: RouteEnd | null }) {
  const info = kindInfo(p.kind);
  const twin = basedOn(p);
  const url = realUrl(p);
  const close = place.nearby
    .map((id) => locationById(id))
    .filter((l): l is MapLocation & { lng: number; lat: number } => !!l && !l.spoiler && l.lng != null && l.lat != null)
    .slice(0, opts.narrow ? 1 : 3);
  const where = [
    p.within ? esc(p.within) : "",
    p.street ? `<button type="button" class="pop__link" data-act="street">${esc(p.street)}</button>` : "",
    p.area ? `<button type="button" class="pop__link" data-act="area" data-id="${esc(p.area.id)}">${esc(p.area.name)}</button>` : "",
  ].filter(Boolean);
  return `<div class="pop${opts.narrow ? " pop--narrow" : ""}" style="--c:${kindColor(p.kind)}">
  <div class="pop__meta"><span class="pop__cat">${esc(p.kind === "place" ? "In the game" : info.one)}</span>${p.inside ? '<span class="pop__conf" style="--cc:#5cffb0">You can go in</span>' : ""}</div>
  <h3 class="pop__title">${esc(p.name)}</h3>
  ${p.note ? `<p class="pop__text">${esc(p.note)}</p>` : ""}
  ${where.length ? `<p class="pop__where">${where.join(", ")}</p>` : ""}
  ${twin ? `<p class="pop__set">${esc(twin)}</p>` : ""}
  ${
    close.length
      ? `<p class="pop__sub">Secrets close by</p><ul class="pop__list">${close
          .map((l) => `<li><button type="button" class="pop__link" data-act="pin" data-id="${esc(l.id)}">${esc(l.name)}</button><span>${formatDistance(haversineM([p.lng, p.lat], [l.lng, l.lat]))}</span></li>`)
          .join("")}</ul>`
      : ""
  }
  <p class="pop__note">${esc(spotLine(p))} <a href="/about#places">Place data: gtadb.org</a></p>
  <div class="pop__actions">${p.kind === "place" || p.kind === "nature" ? "" : `<button type="button" class="pop__btn pop__btn--primary" data-act="kind">More ${esc(kindWord(p.kind, 2))}</button>`}${url ? `<a class="pop__btn" href="${esc(url)}" target="_blank" rel="noopener noreferrer">The real one</a>` : ""}${routeButton(opts.from, place)}</div>
</div>`;
}

/** A real place the game borrows. */
export function realPopup(p: RealPlace, opts: { narrow: boolean; from?: RouteEnd | null }) {
  const sure = REAL_CONFIDENCE[p.confidence];
  return `<div class="pop${opts.narrow ? " pop--narrow" : ""}" style="--c:#ffffff">
  <div class="pop__meta"><span class="pop__cat">In real life</span><span class="pop__conf" style="--cc:${CONFIDENCE[p.confidence].color}" title="${esc(sure.help)}">${esc(sure.label)}</span></div>
  <h3 class="pop__title">${esc(p.real)}</h3>
  <p class="pop__text"><b>In the game: ${esc(p.inGame)}.</b> ${esc(p.match)}</p>
  <p class="pop__note">${esc([p.address, p.city].filter(Boolean).join(", "))}</p>
  <div class="pop__actions"><a class="pop__btn pop__btn--primary" href="${esc(googleUrl(p))}" target="_blank" rel="noopener noreferrer">Google Maps</a><a class="pop__btn" href="${REAL_PAGE}#${esc(p.id)}">More about it</a>${routeButton(opts.from, p)}</div>
</div>`;
}

export function regionPopup(region: Region, pins: MapLocation[], opts: { narrow: boolean }) {
  const top = pins.slice(0, opts.narrow ? 2 : 4);
  return `<div class="pop${opts.narrow ? " pop--narrow" : ""}" style="--c:${region.color}">
  <div class="pop__meta"><span class="pop__cat">Region</span><span class="pop__conf" style="--cc:${region.color}">${pins.length} ${pins.length === 1 ? "find" : "finds"}</span></div>
  <h3 class="pop__title">${esc(region.name)}</h3>
  <p class="pop__text">${esc(region.tagline)}</p>
  ${
    top.length
      ? `<ul class="pop__list">${top
          .map((l) => `<li><button type="button" class="pop__link" data-act="pin" data-id="${esc(l.id)}">${esc(l.name)}</button><span>${esc(CONFIDENCE[l.confidence].label)}</span></li>`)
          .join("")}</ul>`
      : ""
  }
  <div class="pop__actions"><button type="button" class="pop__btn pop__btn--primary" data-act="guide">Region guide</button></div>
</div>`;
}
