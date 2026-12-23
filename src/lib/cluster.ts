/**
 * Groups map pins that would sit on top of each other at a given zoom, so a map with
 * hundreds of secrets reads as a handful of numbers until you zoom in.
 *
 * Works in world pixels, so panning never reshuffles the groups. Pure on purpose, so
 * Node's test runner can load it as is.
 */

export interface ClusterPoint {
  id: string;
  lng: number;
  lat: number;
}

export interface Cluster<T> {
  /** Stable while the members stay the same, so its marker can be reused. */
  key: string;
  lng: number;
  lat: number;
  members: T[];
}

const world = (p: { lng: number; lat: number }, zoom: number) => {
  const size = 512 * 2 ** zoom;
  const r = (p.lat * Math.PI) / 180;
  return { x: ((p.lng + 180) / 360) * size, y: ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * size };
};
const back = (x: number, y: number, zoom: number) => {
  const size = 512 * 2 ** zoom;
  return {
    lng: (x / size) * 360 - 180,
    lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI,
  };
};

interface Group<T> {
  x: number;
  y: number;
  members: T[];
}

/** Cluster badges grow with their count; keep them from touching each other. */
const reach = (n: number, gap: number) => (n > 1 ? gap / 2 + Math.min(12, 3 * Math.log2(n)) : gap / 2);

/**
 * @param points in priority order: earlier ones anchor the groups, so the result is stable
 * @param gap pixels two markers need between their centres
 */
export function clusterPoints<T extends ClusterPoint>(points: readonly T[], zoom: number, gap = 40): { singles: T[]; clusters: Cluster<T>[] } {
  let groups: Group<T>[] = points.map((p) => ({ ...world(p, zoom), members: [p] }));
  // Merge anything too close, biggest groups first, until nothing overlaps.
  for (let round = 0; round < 12; round++) {
    let merged = false;
    const order = groups.map((g, i) => ({ g, i })).sort((a, b) => b.g.members.length - a.g.members.length || a.i - b.i);
    const cell = gap + 24;
    const grid = new Map<string, number[]>();
    order.forEach(({ g }, k) => {
      const key = `${Math.floor(g.x / cell)}:${Math.floor(g.y / cell)}`;
      const list = grid.get(key);
      if (list) list.push(k);
      else grid.set(key, [k]);
    });
    const taken = new Uint8Array(order.length);
    const next: Group<T>[] = [];
    for (let k = 0; k < order.length; k++) {
      if (taken[k]) continue;
      taken[k] = 1;
      const seed = order[k].g;
      let { x, y } = seed;
      const members = [...seed.members];
      const cx = Math.floor(seed.x / cell);
      const cy = Math.floor(seed.y / cell);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const j of grid.get(`${cx + dx}:${cy + dy}`) ?? []) {
            if (taken[j]) continue;
            const o = order[j].g;
            if (Math.hypot(o.x - seed.x, o.y - seed.y) >= reach(seed.members.length, gap) + reach(o.members.length, gap)) continue;
            taken[j] = 1;
            const n = members.length;
            const m = o.members.length;
            x = (x * n + o.x * m) / (n + m);
            y = (y * n + o.y * m) / (n + m);
            members.push(...o.members);
            merged = true;
          }
        }
      }
      next.push({ x, y, members });
    }
    groups = next;
    if (!merged) break;
  }
  const singles: T[] = [];
  const clusters: Cluster<T>[] = [];
  for (const g of groups) {
    if (g.members.length === 1) singles.push(g.members[0]);
    else clusters.push({ key: g.members.map((m) => m.id).sort().join("|"), ...back(g.x, g.y, zoom), members: g.members });
  }
  return { singles, clusters };
}

/**
 * How far in to go to see these points one by one: the first of the zooms (nearest last) where going further wouldn't
 * tell any more of them apart. Nothing if they never come apart, like two events on one stage.
 */
export function zoomApart(points: readonly ClusterPoint[], zooms: readonly number[], gap?: number): number | undefined {
  const marks = zooms.map((z) => {
    const { singles, clusters } = clusterPoints(points, z, gap);
    return singles.length + clusters.length;
  });
  const most = marks.at(-1)!;
  return most > 1 ? zooms[marks.indexOf(most)] : undefined;
}
