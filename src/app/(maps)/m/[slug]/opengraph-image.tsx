import { ImageResponse } from "next/og";
import { MAPS, mapBySlug } from "@/lib/server/maps";
import { readable } from "@/lib/tour-map";

export const alt = "A map you can talk to";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const dynamicParams = false;
export const generateStaticParams = () => MAPS.map((m) => ({ slug: m.slug }));

export default async function OgImage({ params }: { params: Promise<{ slug: string }> }) {
  const map = mapBySlug((await params).slug)!;
  const main = readable(map.colors?.main ?? "#0b7285");
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 76, background: "#eaf6f6", color: "#0b3b43" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 36, fontWeight: 600 }}>
          <div style={{ width: 40, height: 40, borderRadius: 20, background: main, border: "7px solid #fff", display: "flex" }} />
          {map.places.length} places in {map.town}
        </div>
        <div style={{ display: "flex", fontSize: 100, fontWeight: 800, lineHeight: 1, letterSpacing: -4, maxWidth: 980 }}>{map.name}</div>
        <div style={{ display: "flex", alignSelf: "flex-start", fontSize: 32, padding: "16px 28px", borderRadius: 22, background: "#fff" }}>Ask it out loud: &ldquo;What&apos;s near me?&rdquo;</div>
      </div>
    ),
    size,
  );
}
