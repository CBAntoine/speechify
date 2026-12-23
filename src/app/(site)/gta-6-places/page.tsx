import type { Metadata } from "next";
import Link from "next/link";
import AdSlot from "@/components/AdSlot";
import { PlaceCredit } from "@/components/PlaceList";
import { Icon } from "@/components/icons";
import { AREA_PAGES, CITY_PAGES, ELSEWHERE, EXACT_COUNT, GAME_STREETS, KIND_PAGES, NAMED_COUNT, PLACES_PAGE, STREETS_PAGE, chainsIn, cityOf, cityPath } from "@/lib/place-pages";
import { GAZETTEER } from "@/lib/gazetteer-data";
import { PLACE_GROUPS, PLACE_KINDS, type PlaceGroup } from "@/lib/place-kinds.ts";
import { SITE } from "@/lib/site";
import "../places.css";

const N = NAMED_COUNT.toLocaleString("en-US");
const TITLE = `GTA 6 Shops, Bars, Hotels and Buildings: ${N} Named Places`;
const DESCRIPTION = `Every shop, bar, hotel, gas station and building we know by name in GTA 6: ${N} places by kind and by district, on a map, with the real Florida building behind each one where it's known.`;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: PLACES_PAGE },
  openGraph: { title: TITLE, description: DESCRIPTION, type: "article" },
};

export default function PlacesPage() {
  const groups = (Object.keys(PLACE_GROUPS) as PlaceGroup[]).map((id) => ({ id, ...PLACE_GROUPS[id], pages: KIND_PAGES.filter((k) => PLACE_KINDS[k.kind].group === id) })).filter((g) => g.pages.length);
  const cities = [...Map.groupBy(AREA_PAGES, (a) => (a.area.type === "neighborhood" || a.area.type === "island" ? cityOf(a.area) : ""))].sort((a, b) => Number(!a[0]) - Number(!b[0]) || b[1].length - a[1].length);
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: TITLE,
      numberOfItems: KIND_PAGES.length + AREA_PAGES.length,
      itemListElement: [...KIND_PAGES, ...AREA_PAGES].map((p, i) => ({ "@type": "ListItem", position: i + 1, name: p.name, url: `${SITE.url}${PLACES_PAGE}/${p.slug}` })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Map", item: SITE.url },
        { "@type": "ListItem", position: 2, name: "Guides", item: `${SITE.url}/guides` },
        { "@type": "ListItem", position: 3, name: "Shops and buildings", item: `${SITE.url}${PLACES_PAGE}` },
      ],
    },
  ];

  return (
    <article className="page page--wide">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Map</Link> / <Link href="/guides">Guides</Link> / <span>Shops and buildings</span>
      </nav>
      <p className="eyebrow">{N} named places</p>
      <h1 style={{ marginTop: 10 }}>Every shop, bar, hotel and building with a name in GTA 6</h1>
      <p className="page__lede">
        Pick a kind of place or a district. {EXACT_COUNT.toLocaleString("en-US")} of them stand at the exact building in Florida the game copied; the rest are placed from what&apos;s around them.
      </p>
      <div className="hub-actions">
        <Link className="btn btn--sunset" href="/map?place=hoodwinks-bar-crosstown">
          <Icon name="map" size={18} /> Walk the streets on the map
        </Link>
        <Link className="btn btn--ghost" href="/?guide=1#map">
          <Icon name="mic" size={18} /> Ask {SITE.guideName} for the nearest one
        </Link>
      </div>

      <div className="page__grid">
        <div>
          <h2 className="guide-head" style={{ marginTop: 0 }}>
            By kind
          </h2>
          {groups.map((g) => (
            <section key={g.id} className="hub-group" style={{ marginTop: 22 }} aria-labelledby={`g-${g.id}`}>
              <h2 id={`g-${g.id}`} style={{ "--rc": g.color, fontSize: 17 } as React.CSSProperties}>
                {g.name}
              </h2>
              <div className="chip-row">
                {g.pages.map((p) => (
                  <Link key={p.slug} href={`${PLACES_PAGE}/${p.slug}`} className="chip" style={{ "--cc": g.color } as React.CSSProperties}>
                    {p.name} <span className="chip__count">{p.places.length}</span>
                  </Link>
                ))}
              </div>
            </section>
          ))}
          <h2 className="guide-head">By district</h2>
          {cities.map(([city, pages]) => (
            <section key={city || "towns"} className="hub-group" style={{ marginTop: 22 }} aria-labelledby={`c-${city || "towns"}`}>
              <h2 id={`c-${city || "towns"}`} style={{ "--rc": "var(--pink)", fontSize: 17 } as React.CSSProperties}>
                {city || "Towns and countryside"}
              </h2>
              <div className="chip-row">
                {pages.map((p) => (
                  <Link key={p.slug} href={`${PLACES_PAGE}/${p.slug}`} className="chip">
                    {p.name} <span className="chip__count">{p.places.length}</span>
                  </Link>
                ))}
              </div>
            </section>
          ))}
          <PlaceCredit>Names change with every update, and not every door in the game has one.</PlaceCredit>
        </div>
        <aside className="page__side">
          <div className="card">
            <h2 className="card__title">Street names</h2>
            <p className="side-note">{GAME_STREETS.length} streets, and the real road behind the ones we could match. Shore Drive is Ocean Drive.</p>
            <Link href={STREETS_PAGE} className="text-btn">
              See the street names
            </Link>
          </div>
          <div className="card">
            <h2 className="card__title">In real life</h2>
            <p className="side-note">The buildings the game copied, street by street.</p>
            {[...CITY_PAGES, ELSEWHERE].map((c) => (
              <Link key={c.slug} href={cityPath(c)} className="text-btn">
                {c.name} ({c.spots.length})
              </Link>
            ))}
          </div>
          <div className="card">
            <h2 className="card__title">Seen everywhere</h2>
            <p className="side-note">
              {chainsIn(GAZETTEER.places, 10)
                .map((c) => `${c.name} (${c.n})`)
                .join(", ")}
              .
            </p>
          </div>
          <AdSlot variant="sidebar" />
        </aside>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </article>
  );
}
