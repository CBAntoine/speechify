import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import AdSlot from "@/components/AdSlot";
import { PlaceCredit, RealRows } from "@/components/PlaceList";
import { Icon } from "@/components/icons";
import { CITY_PAGES, ELSEWHERE, byRealRoad, byState, cityPage, cityPath, matchedIn, type CityPage } from "@/lib/place-pages";
import { REAL_NAMES } from "@/lib/real-names";
import { REAL_PAGE } from "@/lib/real-life";
import { SITE } from "@/lib/site";
import "../../places.css";

export const dynamicParams = false;
export function generateStaticParams() {
  return [...CITY_PAGES, ELSEWHERE].map((c) => ({ city: c.slug }));
}

type Props = { params: Promise<{ city: string }> };

/** The game town most of a real town's places ended up in, when it's clearly one. */
function gameTown(c: CityPage): string | null {
  const known = REAL_NAMES.find(([, real]) => real === c.name)?.[0];
  if (known) return known;
  const places = c.spots.flatMap((s) => s.places);
  const towns = Map.groupBy(places, (p) => (p.area?.type === "neighborhood" ? (p.area.parent ?? p.area.name) : (p.area?.name ?? "")));
  const [name, xs] = [...towns].sort((a, b) => b[1].length - a[1].length)[0];
  return name && xs.length >= places.length * 0.6 ? name : null;
}

function wording(c: CityPage) {
  const n = c.spots.length;
  if (c === ELSEWHERE)
    return {
      title: `The Parts of GTA 6 That Aren't Florida: ${n} Real Places`,
      h1: "The parts of GTA 6 that aren't Florida",
      lede: "Florida has no mountains, so the game borrowed some. The hills and dams up north come from Georgia, the Carolinas and Virginia, and a few buildings come from much further away.",
      description: `${n} real places in GTA 6 from outside Florida: the Georgia dam behind Dawson Dam, the mountain behind Mount Kalaga, a small town square, and a radar station in Berlin.`,
    };
  const game = gameTown(c);
  const top = byRealRoad(c.spots).filter((r) => r.road);
  const streets = top.length > 1 ? ` Most are on ${top[0].road} and ${top[1].road}.` : "";
  return {
    title: `GTA 6 in Real Life: ${n} Real Places in ${c.name}`,
    h1: `${n} real places in ${c.name} that are in GTA 6`,
    lede: `${game ? `In the game, ${c.name} is ${game}. ` : ""}Here is every building we know it copied, street by street, in the order of the house numbers.`,
    description: `${n} real places in ${c.name} that are in GTA 6, street by street, with the address and the name each one has in the game.${streets}`,
  };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = cityPage((await params).city);
  if (!c) return {};
  const { title, description } = wording(c);
  return { title: { absolute: title }, description, alternates: { canonical: cityPath(c) }, openGraph: { title, description, type: "article" } };
}

export default async function RealCityPage({ params }: Props) {
  const c = cityPage((await params).city);
  if (!c) notFound();
  const { title, h1, lede } = wording(c);
  const away = c === ELSEWHERE;
  const roads = away ? byState(c.spots) : byRealRoad(c.spots);
  const matched = matchedIn(c.name);
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: title,
      numberOfItems: c.spots.length,
      itemListElement: c.spots
        .filter((s) => s.name)
        .slice(0, 100)
        .map((s, i) => ({ "@type": "ListItem", position: i + 1, name: `${s.name} (${s.places[0].name} in the game)` })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Map", item: SITE.url },
        { "@type": "ListItem", position: 2, name: "Real-life locations", item: `${SITE.url}${REAL_PAGE}` },
        { "@type": "ListItem", position: 3, name: c.name, item: `${SITE.url}${cityPath(c)}` },
      ],
    },
  ];
  return (
    <article className="page page--wide">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Map</Link> / <Link href={REAL_PAGE}>Real-life locations</Link> / <span>{c.name}</span>
      </nav>
      <p className="eyebrow">In real life</p>
      <h1 style={{ marginTop: 10 }}>{h1}</h1>
      <p className="page__lede">{lede}</p>
      <div className="hub-actions">
        <Link className="btn btn--sunset" href={REAL_PAGE}>
          <Icon name="map" size={18} /> The best ones, on a map that talks
        </Link>
      </div>
      <div className="page__grid">
        <div>
          {roads.map((r, i) => (
            <section key={r.road ?? "rest"} className="hub-group" style={i ? undefined : { marginTop: 0 }}>
              <h2 style={{ "--rc": "var(--pink)" } as React.CSSProperties}>
                {r.road ?? (roads.length > 1 ? "Other streets" : "Around town")} <span>{r.spots.length}</span>
              </h2>
              <RealRows spots={r.spots} city={away} />
            </section>
          ))}
          <PlaceCredit>Private homes are left out. Many of the others are people&apos;s work or business, so be a good guest.</PlaceCredit>
        </div>
        <aside className="page__side">
          {matched.length > 0 && (
            <div className="card">
              <h2 className="card__title">With the full story</h2>
              {matched.map((p) => (
                <Link key={p.id} href={`${REAL_PAGE}#${p.id}`} className="text-btn">
                  {p.real}: {p.inGame}
                </Link>
              ))}
            </div>
          )}
          <div className="card">
            <h2 className="card__title">Other towns</h2>
            {[...CITY_PAGES, ELSEWHERE]
              .filter((x) => x !== c)
              .map((x) => (
                <Link key={x.slug} href={cityPath(x)} className="text-btn">
                  {x.name} ({x.spots.length})
                </Link>
              ))}
          </div>
          <div className="card">
            <h2 className="card__title">Run tours here?</h2>
            <p className="side-note">Put your own route on a map that talks to your guests on their phones.</p>
            <Link href="/talking-maps" className="text-btn">
              See how it works
            </Link>
          </div>
          <AdSlot variant="sidebar" />
        </aside>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </article>
  );
}
