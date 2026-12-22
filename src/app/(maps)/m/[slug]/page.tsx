import type { Metadata } from "next";
import Link from "next/link";
import TalkingMap from "@/components/tour/TalkingMap";
import { MAPS, mapBySlug } from "@/lib/server/maps";
import { SITE, TALKING_MAPS } from "@/lib/site";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => MAPS.map((m) => ({ slug: m.slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const map = mapBySlug((await params).slug)!;
  return {
    title: { absolute: map.name },
    description: map.about,
    alternates: { canonical: `/m/${map.slug}` },
    openGraph: { type: "website", siteName: map.owner?.name ?? map.name, title: map.name, description: map.about, url: `/m/${map.slug}` },
    twitter: { card: "summary_large_image", title: map.name, description: map.about },
  };
}

/** A customer's map on a page of its own: the address behind their link and QR code. */
export default async function MapPage({ params }: Props) {
  const map = mapBySlug((await params).slug)!;
  const places = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: map.name,
    url: `${SITE.url}/m/${map.slug}`,
    itemListElement: map.places.map((p, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: { "@type": "Place", name: p.name, address: p.address, description: p.line, geo: { "@type": "GeoCoordinates", latitude: p.lat, longitude: p.lng } },
    })),
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(places).replace(/</g, "\\u003c") }} />
      <TalkingMap
        map={map}
        variant="page"
        credit={
          <>
            Made with <Link href="/talking-maps">{TALKING_MAPS.name}</Link>. <Link href="/talking-maps/privacy">Privacy</Link>.
          </>
        }
      />
    </>
  );
}
