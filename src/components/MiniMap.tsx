import { CATEGORIES, LOCATIONS, PLACES, REGIONS, isPlaced, regionBounds } from "@/lib/data";
import { SIZE, areas, frameFor, lines, project, type Frame } from "@/lib/server/locator";
import { itemsOf, spreadKm } from "@/lib/set-items";
import type { GamePlace, MapLocation, Region } from "@/lib/types";
import { Icon } from "./icons";

/** Place names in the order they matter; the small stuff only shows if there's room. */
const RANK: Partial<Record<GamePlace["type"], number>> = { city: 0, town: 1, county: 2, neighborhood: 3, park: 4, island: 5, lake: 6 };

type Label = { id: string; name: string; x: number; y: number; big: boolean };

type Box = [number, number, number, number];
const touches = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Names that fit without covering each other, a dot, the pin or the credit line. */
function labels(f: Frame, avoid: { at: [number, number]; r: number }[], max = 9): Label[] {
  const boxes = avoid.map(({ at: [x, y], r }): Box => [x - r, y - r, x + r, y + r]);
  const out: Label[] = [];
  const here = PLACES.filter((p) => RANK[p.type] !== undefined).sort((a, b) => RANK[a.type]! - RANK[b.type]! || b.radiusKm - a.radiusKm);
  for (const p of here) {
    const [px, py] = project(f, p.lng, p.lat);
    if (px < 0 || py < 0 || px > SIZE || py > SIZE) continue;
    const big = p.type === "city" || p.type === "town";
    const half = (p.name.length * (big ? 8.4 : 6.2)) / 2 + 3;
    // On the spot if it's free, otherwise beside it.
    const spot = [
      [0, 0],
      [0, -15],
      [0, 16],
      [half + 8, 0],
      [-half - 8, 0],
      [half + 6, -14],
      [-half - 6, -14],
      [half + 6, 15],
      [-half - 6, 15],
    ]
      .map(([dx, dy]) => ({ x: px + dx!, y: py + dy! }))
      .find(({ x, y }) => {
        const box: Box = [x - half, y - 8, x + half, y + 7];
        return box[0] > 3 && box[1] > 3 && box[2] < SIZE - 3 && box[3] < SIZE - 26 && !boxes.some((b) => touches(box, b));
      });
    if (!spot) continue;
    boxes.push([spot.x - half, spot.y - 8, spot.x + half, spot.y + 7]);
    out.push({ id: p.id, name: p.name, ...spot, big });
    if (out.length === max) break;
  }
  return out;
}

/**
 * Locator map for the guide pages: where a find is, every spot of a set, or a whole
 * region with its finds. Drawn with the page, so it's sharp and works without JavaScript.
 */
export default function MiniMap({ loc, region }: { loc?: MapLocation; region?: Region }) {
  const items = loc ? itemsOf(loc) : [];
  const spread = loc ? spreadKm(loc) : 0;
  const isSet = items.length > 1 && spread > 4;
  const pin = loc && isPlaced(loc) && !isSet ? loc : null;

  let frame: Frame;
  let dots: { key: string; lng: number; lat: number; color: string }[] = [];
  if (isSet) {
    const lngs = items.map((x) => x.point.lng);
    const lats = items.map((x) => x.point.lat);
    frame = frameFor([Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], { minDeg: 0.5, margin: 1.25 });
    dots = items.map((x) => ({ key: String(x.i), lng: x.point.lng, lat: x.point.lat, color: CATEGORIES[loc!.category].color }));
  } else if (pin) {
    const deg = Math.max(0.62, ((pin.radiusKm ?? 0) * 5) / 100);
    frame = frameFor([pin.lng, pin.lat, pin.lng, pin.lat], { minDeg: deg });
  } else {
    const r = region ?? REGIONS[0]!;
    frame = frameFor(regionBounds(r), { margin: 1.12 });
    dots = LOCATIONS.filter(isPlaced)
      .filter((l) => l.region === r.id && spreadKm(l) <= 12)
      .map((l) => ({ key: l.id, lng: l.lng, lat: l.lat, color: CATEGORIES[l.category].color }));
  }

  const at = pin ? project(frame, pin.lng, pin.lat) : null;
  const dot = isSet ? 5 : 4;
  const spots = dots.map((d) => ({ ...d, at: project(frame, d.lng, d.lat).map((v) => Math.round(v * 10) / 10) as [number, number] }));
  const zone = pin?.placement === "approximate" && pin.radiusKm ? (pin.radiusKm / (111.32 * Math.cos((pin.lat * Math.PI) / 180)) / 360 / frame.w) * SIZE : 0;
  const major = (p: Record<string, unknown>) => p.kind === "major";
  const minor = (p: Record<string, unknown>) => p.kind !== "major";
  const wide = frame.w * 360 > 3; // minor roads turn to fuzz on a map of half the state

  return (
    <div className="mini-map" aria-hidden="true">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="mini-map__art">
        <path className="mm-other" d={areas(frame, "neighbors")} />
        <path className="mm-coast" d={areas(frame, "florida") + areas(frame, "islands")} />
        <path className="mm-land" d={areas(frame, "florida") + areas(frame, "islands")} />
        <path className="mm-park" d={areas(frame, "parks")} />
        <path className="mm-urban" d={areas(frame, "urban")} />
        <path className="mm-water" d={areas(frame, "lakes")} />
        <path className="mm-river" d={lines(frame, "rivers")} />
        {region && !loc && <path className="mm-region" d={areas(frame, "regions", (p) => p.id === region.id)} style={{ "--c": region.color } as React.CSSProperties} />}
        {!wide && <path className="mm-road mm-road--minor" d={lines(frame, "roads", minor)} />}
        <path className="mm-road" d={lines(frame, "roads", major)} />
        {at && zone > 6 && <circle className="mm-zone" cx={at[0]} cy={at[1]} r={zone} style={{ "--c": CATEGORIES[pin!.category].color } as React.CSSProperties} />}
        {spots.map((d) => (
          <circle key={d.key} className="mm-dot" cx={d.at[0]} cy={d.at[1]} r={dot} fill={d.color} />
        ))}
        {labels(frame, at ? [{ at, r: 24 }] : spots.map((d) => ({ at: d.at, r: dot }))).map((l) => (
          <text key={l.id} className={l.big ? "mm-name mm-name--big" : "mm-name"} x={Math.round(l.x)} y={Math.round(l.y) + 4}>
            {l.name}
          </text>
        ))}
      </svg>
      {pin && at && (
        <span className="mini-map__pin" style={{ left: `${(at[0] / SIZE) * 100}%`, top: `${(at[1] / SIZE) * 100}%` }}>
          <span className={`pin pin--${pin.confidence}`} style={{ "--c": CATEGORIES[pin.category].color } as React.CSSProperties}>
            <span className="pin__halo" />
            <span className="pin__body">
              <Icon name={pin.category} size={18} strokeWidth={1.8} />
            </span>
          </span>
        </span>
      )}
      <span className="mini-map__credit">Real-world Florida · Natural Earth</span>
    </div>
  );
}
