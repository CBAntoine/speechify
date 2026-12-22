import { ImageResponse } from "next/og";
import { TALKING_MAPS } from "@/lib/site";

export const alt = `${TALKING_MAPS.name}: a map your visitors can talk to`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 76, background: "#eaf6f6", color: "#0b3b43" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 38, fontWeight: 700 }}>
          <div style={{ width: 44, height: 44, borderRadius: 22, background: "#ffd23f", display: "flex" }} />
          {TALKING_MAPS.name}
        </div>
        <div style={{ display: "flex", fontSize: 104, fontWeight: 800, lineHeight: 1, letterSpacing: -4, maxWidth: 900 }}>A map your visitors can talk to</div>
        <div style={{ display: "flex", fontSize: 32, color: "#35606a" }}>Ask out loud. It answers, flies there and draws the walk.</div>
      </div>
    ),
    size,
  );
}
