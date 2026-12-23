/**
 * Streets and water from OpenFreeMap's vector tiles (OpenStreetMap data), for
 * putting pins next to a real street and on the right side of the shoreline.
 * Tiles are cached in scripts/.cache, so a second run downloads nothing.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

const Z = 14;
const N = 2 ** Z;
const CACHE = join(dirname(fileURLToPath(import.meta.url)), "../.cache/tiles");
const TILEJSON = "https://tiles.openfreemap.org/planet";
/** Streets a pin can stand beside. Motorways and trails are left out. */
const STREETS = new Set(["primary", "secondary", "tertiary", "minor", "service"]);

const rad = (d) => (d * Math.PI) / 180;
const worldX = (lng) => ((lng + 180) / 360) * N;
const worldY = (lat) => ((1 - Math.log(Math.tan(rad(lat)) + 1 / Math.cos(rad(lat))) / Math.PI) / 2) * N;
const lngOf = (x) => (x / N) * 360 - 180;
const latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / N))) * 180) / Math.PI;
/** Metres in one tile width at this latitude. */
const tileMetres = (lat) => (40075016.686 * Math.cos(rad(lat))) / N;

export const metresBetween = ([aLng, aLat], [bLng, bLat]) => {
  const x = (bLng - aLng) * 111_320 * Math.cos(rad((aLat + bLat) / 2));
  const y = (bLat - aLat) * 110_574;
  return Math.hypot(x, y);
};
/** The point `east`/`north` metres away. */
export const shift = ([lng, lat], east, north) => [lng + east / (111_320 * Math.cos(rad(lat))), lat + north / 110_574];

const WORDS = {
  n: "north", s: "south", e: "east", w: "west", nw: "northwest", ne: "northeast", sw: "southwest", se: "southeast",
  st: "street", ave: "avenue", av: "avenue", dr: "drive", rd: "road", blvd: "boulevard", ct: "court", cir: "circle",
  ln: "lane", ter: "terrace", hwy: "highway", pkwy: "parkway", cswy: "causeway", pl: "place",
};
/** "NW 3rd Ave" and "Northwest 3rd Avenue" are the same street. */
export const streetKey = (name) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((w) => WORDS[w] ?? w)
    .join(" ");

function inRings(x, y, rings) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i];
      const b = ring[j];
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
  }
  return inside;
}

function parse(bytes) {
  const out = { water: [], streets: [], named: [] };
  if (!bytes.length) return out;
  const { layers } = new VectorTile(new PbfReader(bytes));
  const each = (name, fn) => {
    const layer = layers[name];
    for (let i = 0; layer && i < layer.length; i++) fn(layer.feature(i), layer.extent);
  };
  const scaled = (f, extent) => f.loadGeometry().map((ring) => ring.map((p) => ({ x: p.x / extent, y: p.y / extent })));
  each("water", (f, extent) => {
    if (f.type === 3 && f.properties.class !== "swimming_pool") out.water.push(scaled(f, extent));
  });
  each("transportation", (f, extent) => {
    if (f.type === 2 && STREETS.has(f.properties.class) && f.properties.brunnel !== "tunnel" && f.properties.brunnel !== "bridge") {
      out.streets.push(...scaled(f, extent));
    }
  });
  each("transportation_name", (f, extent) => {
    if (f.type === 2 && f.properties.name) {
      const key = streetKey(f.properties.name);
      for (const line of scaled(f, extent)) out.named.push({ key, line });
    }
  });
  return out;
}

/** Closest point to (x, y) on a polyline, with the direction of the piece it's on. */
function closestOn(line, x, y) {
  let best = null;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
    const px = a.x + t * dx;
    const py = a.y + t * dy;
    const d = Math.hypot(px - x, py - y);
    if (!best || d < best.d) best = { d, x: px, y: py, dx, dy };
  }
  return best;
}

export class Ground {
  #tiles = new Map();
  #template;
  downloaded = 0;

  async #bytes(x, y) {
    const file = join(CACHE, String(Z), String(x), `${y}.pbf`);
    const cached = await readFile(file).catch(() => null);
    if (cached) return new Uint8Array(cached);
    this.#template ??= fetch(TILEJSON)
      .then((r) => r.json())
      .then((j) => j.tiles[0]);
    const url = (await this.#template).replace("{z}", Z).replace("{x}", x).replace("{y}", y);
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(url);
        if (res.status !== 204 && res.status !== 404 && !res.ok) throw new Error(`${res.status} for ${url}`);
        const bytes = res.ok ? new Uint8Array(await res.arrayBuffer()) : new Uint8Array();
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, bytes);
        this.downloaded++;
        return bytes;
      } catch (e) {
        if (attempt >= 3) throw e;
        await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      }
    }
  }

  tile(x, y) {
    const key = `${x}/${y}`;
    if (!this.#tiles.has(key)) this.#tiles.set(key, this.#bytes(x, y).then(parse));
    return this.#tiles.get(key);
  }

  async isWater([lng, lat]) {
    const wx = worldX(lng);
    const wy = worldY(lat);
    const { water } = await this.tile(Math.floor(wx), Math.floor(wy));
    const x = wx - Math.floor(wx);
    const y = wy - Math.floor(wy);
    return water.some((rings) => inRings(x, y, rings));
  }

  /** Water here and `margin` metres to every side: not a puddle, not the beach. */
  async isOpenWater(p, margin = 60) {
    for (const [e, n] of [[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin]]) {
      if (!(await this.isWater(shift(p, e, n)))) return false;
    }
    return true;
  }

  /** Tiles that a circle touches. */
  #around([lng, lat], metres) {
    const r = metres / tileMetres(lat);
    const cx = worldX(lng);
    const cy = worldY(lat);
    const out = [];
    for (let x = Math.floor(cx - r); x <= Math.floor(cx + r); x++) for (let y = Math.floor(cy - r); y <= Math.floor(cy + r); y++) out.push([x, y]);
    return out;
  }

  async #closest(p, metres, pick) {
    const cx = worldX(p[0]);
    const cy = worldY(p[1]);
    let best = null;
    for (const [tx, ty] of this.#around(p, metres)) {
      for (const line of pick(await this.tile(tx, ty))) {
        const hit = closestOn(line, cx - tx, cy - ty);
        if (hit && (!best || hit.d < best.d)) best = { ...hit, x: hit.x + tx, y: hit.y + ty };
      }
    }
    if (!best) return null;
    const m = best.d * tileMetres(p[1]);
    if (m > metres) return null;
    const len = Math.hypot(best.dx, best.dy) || 1;
    return { at: [lngOf(best.x), latOf(best.y)], metres: m, along: [best.dx / len, -best.dy / len] };
  }

  /** Nearest ordinary street within `metres`. `along` is its direction as [east, north]. */
  nearestStreet(p, metres = 150) {
    return this.#closest(p, metres, (t) => t.streets);
  }

  /** Every piece of the streets that `wanted(key)` picks, as [lng, lat] lines, within `metres` of `p`. */
  async linesNamed(wanted, p, metres) {
    const out = [];
    for (const [tx, ty] of this.#around(p, metres)) {
      for (const { key, line } of (await this.tile(tx, ty)).named) {
        if (!wanted(key)) continue;
        const points = line.map(({ x, y }) => [lngOf(x + tx), latOf(y + ty)]);
        if (points.some((q) => metresBetween(p, q) <= metres)) out.push(points);
      }
    }
    return out;
  }

  /** Nearest point of the street with this name, if there is one within `metres`. */
  nearestNamed(name, p, metres = 2500) {
    const key = streetKey(name);
    return this.#closest(p, metres, (t) => t.named.filter((n) => n.key === key).map((n) => n.line));
  }
}
