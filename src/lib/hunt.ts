/**
 * Puts a handful of map stops in a sensible order: nearest-neighbour from a start
 * point, then 2-opt to undo crossings. Exact enough for the 3 to 15 stops of a hunt.
 *
 * Pure on purpose, so Node's test runner can load it as is.
 */

interface Stop {
  lng: number;
  lat: number;
}

const flatKm = (a: Stop, b: Stop) => {
  const x = (b.lng - a.lng) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180) * 111.32;
  const y = (b.lat - a.lat) * 110.574;
  return Math.hypot(x, y);
};

export function pathKm(stops: readonly Stop[]): number {
  let km = 0;
  for (let i = 1; i < stops.length; i++) km += flatKm(stops[i - 1], stops[i]);
  return km;
}

export function orderStops<T extends Stop>(stops: readonly T[], from?: readonly [number, number]): T[] {
  if (stops.length < 3 && !from) return [...stops];
  const left = [...stops];
  const path: T[] = [];
  let here: Stop = from ? { lng: from[0], lat: from[1] } : left[0];
  while (left.length) {
    let pick = 0;
    for (let i = 1; i < left.length; i++) if (flatKm(here, left[i]) < flatKm(here, left[pick])) pick = i;
    const [next] = left.splice(pick, 1);
    path.push(next);
    here = next;
  }
  // 2-opt on the open path. The start point stays the start.
  const origin: Stop | null = from ? { lng: from[0], lat: from[1] } : null;
  let improved = true;
  for (let round = 0; improved && round < 30; round++) {
    improved = false;
    for (let i = 0; i < path.length - 1; i++) {
      for (let j = i + 1; j < path.length; j++) {
        const before = i === 0 ? origin : path[i - 1];
        const after = path[j + 1];
        const now = (before ? flatKm(before, path[i]) : 0) + (after ? flatKm(path[j], after) : 0);
        const flipped = (before ? flatKm(before, path[j]) : 0) + (after ? flatKm(path[i], after) : 0);
        if (flipped + 1e-6 < now) {
          path.splice(i, j - i + 1, ...path.slice(i, j + 1).reverse());
          improved = true;
        }
      }
    }
  }
  return path;
}
