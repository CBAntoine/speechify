import { CATEGORIES, CONFIDENCE } from "@/lib/data";
import { CATEGORY_GLYPHS } from "@/components/icons";
import type { Cluster } from "@/lib/cluster";
import type { CategoryId, MapLocation } from "@/lib/types";
import { esc } from "./popups";

const glyph = (c: CategoryId) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CATEGORY_GLYPHS[c]}</svg>`;

function button(className: string, label: string, html: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = className;
  el.setAttribute("role", "button");
  el.setAttribute("tabindex", "0");
  el.setAttribute("aria-label", label);
  el.innerHTML = html;
  return el;
}

export function pinElement(loc: MapLocation): HTMLDivElement {
  const cat = CATEGORIES[loc.category];
  const conf = CONFIDENCE[loc.confidence].label;
  return button(
    "pin-icon",
    `${loc.name}: ${cat.label}, ${conf}`,
    `<span class="pin pin--${loc.confidence}" style="--c:${cat.color}"><span class="pin__halo"></span><span class="pin__body">${glyph(loc.category)}</span></span><span class="pin-tip"><strong>${esc(loc.name)}</strong><span>${esc(cat.label)} · ${esc(conf)}</span></span>`,
  );
}

/** A group of pins: how many, ringed by what they are, filling in as they're found. */
export function clusterElement(cluster: Cluster<MapLocation>, found: ReadonlySet<string>): HTMLDivElement {
  const el = button("cluster", "", '<span class="cluster__ring"></span><span class="cluster__n"></span><span class="pin-tip"></span>');
  paintCluster(el, cluster, found);
  return el;
}

/** The number and its ring: one slice per category. Returns what's inside, in words. */
function paintBadge(el: HTMLElement, members: readonly MapLocation[], found: ReadonlySet<string>) {
  const n = members.length;
  const byCat = new Map<CategoryId, number>();
  for (const l of members) byCat.set(l.category, (byCat.get(l.category) ?? 0) + 1);
  const parts = [...byCat].sort((a, b) => b[1] - a[1]);
  let at = 0;
  const stops = parts.map(([c, k]) => {
    const from = at;
    at += (k / n) * 360;
    // A hairline gap between slices, unless there's only one.
    const gap = parts.length > 1 ? 4 : 0;
    return `${CATEGORIES[c].color} ${from.toFixed(1)}deg ${(at - gap).toFixed(1)}deg, transparent ${(at - gap).toFixed(1)}deg ${at.toFixed(1)}deg`;
  });
  const done = members.filter((l) => found.has(l.id)).length;
  el.style.setProperty("--ring", n ? `conic-gradient(${stops.join(", ")})` : "none");
  el.classList.toggle("is-found", n > 0 && done === n);
  el.querySelector(".cluster__n")!.textContent = String(n);
  const what = parts.slice(0, 3).map(([c, k]) => `${k} ${CATEGORIES[c].label.toLowerCase()}`);
  if (parts.length > 3) what.push(`${n - parts.slice(0, 3).reduce((s, [, k]) => s + k, 0)} more`);
  return { n, done, what };
}

export function paintCluster(el: HTMLDivElement, cluster: Cluster<MapLocation>, found: ReadonlySet<string>) {
  const { n, done, what } = paintBadge(el, cluster.members, found);
  el.style.setProperty("--size", `${Math.round(34 + Math.min(20, 6 * Math.log2(n)))}px`);
  el.querySelector(".pin-tip")!.innerHTML = `<strong>${n} finds here</strong><span>${esc(what.join(" · "))}</span>${done ? `<span>${done} of ${n} found</span>` : ""}`;
  el.setAttribute("aria-label", `${n} finds here: ${what.join(", ")}. Zoom in`);
}

/** A whole region, shown while the map is zoomed out: its badge with its name beside it. */
export function regionElement(r: { name: string; tag?: string; color: string; labelAnchor: string }): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = `region-label region-label--${r.labelAnchor}`;
  el.style.setProperty("--rc", r.color);
  el.innerHTML = `<span class="cluster region-label__badge"><span class="cluster__ring"></span><span class="cluster__n"></span></span><span class="region-label__text"><span class="region-label__name">${esc(r.name)}</span><span class="region-label__tag"></span></span>`;
  return el;
}

export function paintRegion(el: HTMLButtonElement, r: { name: string; tag?: string }, members: readonly MapLocation[], found: ReadonlySet<string>) {
  const { n, done, what } = paintBadge(el.querySelector<HTMLElement>(".region-label__badge")!, members, found);
  el.classList.toggle("is-empty", n === 0);
  el.classList.toggle("has-progress", done > 0);
  el.querySelector(".region-label__tag")!.textContent = done ? `${done} of ${n} found` : (r.tag ?? "");
  el.setAttribute("aria-label", n ? `${r.name}: ${n} ${n === 1 ? "find" : "finds"}, ${what.join(", ")}. Open` : `${r.name}: nothing matches`);
}

export function stopElement(n: number, name: string, done: boolean): HTMLDivElement {
  const el = button(`route-stop ${done ? "is-done" : ""}`, `Stop ${n}: ${name}${done ? ", found" : ""}`, done ? glyphCheck : String(n));
  el.title = name;
  return el;
}
const glyphCheck =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5 10 17 19 7.5"/></svg>';

export function pointElement(n: number, name: string, done: boolean): HTMLDivElement {
  const el = button(`set-point ${done ? "is-done" : ""}`, `${name}${done ? ", found" : ""}`, `<span>${n}</span><span class="pin-tip"><strong>${esc(name)}</strong><span>${done ? "Found" : "Tap for where to look"}</span></span>`);
  return el;
}
