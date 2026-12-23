/**
 * Where a place in the game stands on our map. The map is the real Florida, so
 * the game's own coordinates mean nothing on it by themselves. But thousands of
 * its buildings copy a real one whose address is known, and those tie the two
 * together:
 *
 *   1. it copies a building in the same part of town → that building's own spot
 *   2. its neighbours do → the spot that keeps it in the same place among them
 *   3. nobody near does → the same place within the district, on our district
 *
 * All positions here are flat kilometres: [east, north].
 */
const KM_LNG = 111.32 * Math.cos((26 * Math.PI) / 180);
export const flat = ([lng, lat]) => [(lng + 80.2) * KM_LNG, (lat - 25.8) * 110.574];
export const unflat = ([x, y]) => [x / KM_LNG - 80.2, y / 110.574 + 25.8];
export const km = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Real kilometres to one of the game's, in its towns. */
export const LIFE = 1.7;

export const median = (xs) => xs.toSorted((a, b) => a - b)[xs.length >> 1];

/** Moves, turns and scales `p` the way its neighbours moved: a weighted best fit without any skew. */
export function carry(p, near) {
  let W = 0;
  const c = [0, 0];
  const d = [0, 0];
  for (const { from, to, w } of near) {
    W += w;
    c[0] += w * from[0]; c[1] += w * from[1];
    d[0] += w * to[0]; d[1] += w * to[1];
  }
  c[0] /= W; c[1] /= W; d[0] /= W; d[1] /= W;
  let a = 0;
  let b = 0;
  let s = 0;
  for (const { from, to, w } of near) {
    const [x, y] = [from[0] - c[0], from[1] - c[1]];
    const [u, v] = [to[0] - d[0], to[1] - d[1]];
    a += w * (x * u + y * v);
    b += w * (x * v - y * u);
    s += w * (x * x + y * y);
  }
  // Neighbours on one corner say where, not how big or which way up. So the further away `p` is
  // compared with how far apart they stand, the more it counts that a town is nearly life-size
  // and that north is up.
  const far = W * km(p, c) ** 2;
  a += far * LIFE;
  s += far;
  const scale = s ? Math.min(3, Math.max(0.8, Math.hypot(a, b) / s)) : LIFE;
  const turn = s ? Math.max(-0.4, Math.min(0.4, Math.atan2(b, a))) : 0;
  const [x, y] = [p[0] - c[0], p[1] - c[1]];
  return [d[0] + scale * (x * Math.cos(turn) - y * Math.sin(turn)), d[1] + scale * (x * Math.sin(turn) + y * Math.cos(turn))];
}

const NEAR = 14;
/** The closest anchors to `p` in the game, the closest counting most. */
export function around(p, anchors, { skip = null, reach = 1.6 } = {}) {
  return anchors
    .filter((a) => a !== skip)
    .map((a) => ({ a, d: km(a.from, p) }))
    .filter((x) => x.d <= reach)
    .sort((x, y) => x.d - y.d)
    .slice(0, NEAR)
    .map(({ a, d }) => ({ from: a.from, to: a.to, area: a.area, d, w: a.trust / (d * d + 0.0025) }));
}

/**
 * How far each anchor is from where its neighbours say it should be. A building that was picked up
 * and put somewhere else in town gets little say about its new neighbours.
 */
export function weigh(anchors, rounds = 6) {
  for (const a of anchors) a.trust = 1;
  for (let i = 0; i < rounds; i++) {
    const off = anchors.map((a) => {
      const near = around(a.from, anchors, { skip: a });
      return near.length < 3 ? null : km(carry(a.from, near), a.to);
    });
    anchors.forEach((a, k) => {
      a.off = off[k];
      a.trust = off[k] === null ? 0.3 : 1 / (1 + (off[k] / 0.25) ** 2);
    });
  }
  return anchors;
}

/** The middle of a district in the game, and how far out nine in ten of its places are. */
export function frame(points) {
  const c = [median(points.map((p) => p[0])), median(points.map((p) => p[1]))];
  const out = points.map((p) => km(p, c)).toSorted((a, b) => a - b);
  return { c, spread: Math.max(0.05, out[Math.floor((out.length - 1) * 0.9)]) };
}
