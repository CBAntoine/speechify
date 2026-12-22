import type { Metadata } from "next";
import TalkingMap from "@/components/tour/TalkingMap";
import { MAPS, mapBySlug } from "@/lib/server/maps";
import { TALKING_MAPS } from "@/lib/site";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => MAPS.map((m) => ({ slug: m.slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const map = mapBySlug((await params).slug)!;
  return { title: { absolute: map.name }, robots: { index: false }, alternates: { canonical: `/m/${map.slug}` } };
}

/** The same map for an iframe on the customer's own website. The only pages other sites may frame (see next.config.ts). */
export default async function EmbedPage({ params }: Props) {
  const map = mapBySlug((await params).slug)!;
  return (
    <TalkingMap
      map={map}
      variant="embed"
      credit={
        <>
          Made with{" "}
          <a href="/talking-maps" target="_blank" rel="noopener">
            {TALKING_MAPS.name}
          </a>
          .{" "}
          <a href="/talking-maps/privacy" target="_blank" rel="noopener">
            Privacy
          </a>
          .
        </>
      }
    />
  );
}
