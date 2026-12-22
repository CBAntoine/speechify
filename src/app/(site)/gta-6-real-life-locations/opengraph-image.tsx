import { ImageResponse } from "next/og";
import { REAL_PLACES } from "@/lib/real-life";
import { SITE } from "@/lib/site";

export const alt = "GTA 6 locations and the real Florida places behind them";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const PAIRS = [
  ["Vice City", "Miami"],
  ["The Rusty Anchor", "Caribbean Club, Key Largo"],
  ["Ocean View Hotel", "Clevelander, Ocean Drive"],
];

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 64,
          background: "radial-gradient(900px 520px at 88% 10%, #2a1240 0%, #0b1530 48%, #05070f 100%)",
          color: "#f3f4fb",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ fontSize: 68, fontWeight: 800, lineHeight: 1.05, display: "flex" }}>GTA 6 locations in real life</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {PAIRS.map(([game, real]) => (
            <div key={game} style={{ display: "flex", gap: 40, padding: "20px 0", borderTop: "2px solid rgba(255,255,255,0.16)", fontSize: 38, fontWeight: 700 }}>
              <div style={{ width: 440, display: "flex", color: "#ff6fa8" }}>{game}</div>
              <div style={{ display: "flex" }}>{real}</div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 28, color: "#c0c4dc" }}>
          <div style={{ display: "flex" }}>{`${REAL_PLACES.length} real places in Florida, with exact pins`}</div>
          <div style={{ display: "flex", color: "#f3f4fb", fontWeight: 700 }}>{SITE.name}</div>
        </div>
      </div>
    ),
    size,
  );
}
