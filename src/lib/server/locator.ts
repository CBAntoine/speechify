import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mercX, mercY } from "@/lib/data";

/**
 * Small locator maps for the guide pages, drawn as SVG paths from the same geodata as
 * the live map. Built with the page, so they're sharp at any size and need no JavaScript.
 */
export const SIZE = 400;
const PAD = 14;

type XY = [number, number];
type Shape = { rings: XY[][]; props: Record<string, unknown> };

const cache = new Map<string, Shape[]>();

/** Features of one geodata file, already in Mercator fractions. */
function shapes(name: string): Shape[] {
  const hit = cache.get(name);
  if (hit) return hit;
  const g = JSON.parse(readFileSync(join(process.cwd(), "public/geo", `${name}.geojson`), "utf8")) as {
    features: { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }[];
  };
  const out = g.features.map((f) => {
    const c = f.geometry.coordinates;
    const lines = (f.geometry.type === "LineString" ? [c] : f.geometry.type === "MultiPolygon" ? (c as XY[][][]).flat() : c) as XY[][];
    return { props: f.properties, rings: lines.map((r) => r.map(([lng, lat]): XY => [mercX(lng), mercY(lat)])) };
  });
  cache.set(name, out);
  return out;
}

export interface Frame {
  /** Mercator fraction of the frame's centre, and its width. */
  cx: number;
  cy: number;
  w: number;
}

/** A square frame around [west, south, east, north], never narrower than `minDeg` degrees of longitude. */
export function frameFor([w, s, e, n]: [number, number, number, number], { minDeg = 0, margin = 1.2 } = {}): Frame {
  const width = Math.max(mercX(e) - mercX(w), mercY(s) - mercY(n)) * margin;
  return { cx: (mercX(w) + mercX(e)) / 2, cy: (mercY(n) + mercY(s)) / 2, w: Math.max(width, minDeg / 360) };
}

/** Where a coordinate lands in the drawing (0 to SIZE). */
export function project(f: Frame, lng: number, lat: number): XY {
  return at(f, [mercX(lng), mercY(lat)]);
}
const at = (f: Frame, [x, y]: XY): XY => [((x - f.cx) / f.w + 0.5) * SIZE, ((y - f.cy) / f.w + 0.5) * SIZE];

const LO = -PAD;
const HI = SIZE + PAD;

/** Sutherland–Hodgman: the part of a ring inside the padded frame. */
function clipRing(ring: XY[]): XY[] {
  let pts = ring;
  for (const [axis, limit, keepBelow] of [
    [0, LO, false],
    [0, HI, true],
    [1, LO, false],
    [1, HI, true],
  ] as const) {
    const inside = (p: XY) => (keepBelow ? p[axis] <= limit : p[axis] >= limit);
    const out: XY[] = [];
    pts.forEach((p, i) => {
      const q = pts[(i + pts.length - 1) % pts.length]!;
      if (inside(p) !== inside(q)) {
        const t = (limit - q[axis]) / (p[axis] - q[axis]);
        out.push([q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t]);
      }
      if (inside(p)) out.push(p);
    });
    if (!out.length) return [];
    pts = out;
  }
  return pts;
}

/** The runs of a line that touch the padded frame. */
function clipLine(line: XY[]): XY[][] {
  const runs: XY[][] = [];
  let run: XY[] = [];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const hit = Math.max(a[0], b[0]) >= LO && Math.min(a[0], b[0]) <= HI && Math.max(a[1], b[1]) >= LO && Math.min(a[1], b[1]) <= HI;
    if (hit) run.push(...(run.length ? [b] : [a, b]));
    else if (run.length) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  return runs;
}

const n1 = (v: number) => String(Math.round(v * 10) / 10);

/** SVG path data, skipping points too close together to see. */
function toPath(pts: XY[], close: boolean): string {
  let d = "";
  let last: XY | null = null;
  let kept = 0;
  pts.forEach((p, i) => {
    if (last && i < pts.length - 1 && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.9) return;
    d += `${last ? "L" : "M"}${n1(p[0])} ${n1(p[1])}`;
    last = p;
    kept++;
  });
  if (kept < (close ? 3 : 2)) return "";
  return close ? `${d}Z` : d;
}

export function areas(f: Frame, name: string, only?: (p: Record<string, unknown>) => boolean): string {
  return shapes(name)
    .filter((s) => !only || only(s.props))
    .flatMap((s) => s.rings.map((r) => toPath(clipRing(r.map((p) => at(f, p))), true)))
    .join("");
}

export function lines(f: Frame, name: string, only?: (p: Record<string, unknown>) => boolean): string {
  return shapes(name)
    .filter((s) => !only || only(s.props))
    .flatMap((s) => s.rings.flatMap((r) => clipLine(r.map((p) => at(f, p))).map((run) => toPath(run, false))))
    .join("");
}
