import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import AdSlot from "@/components/AdSlot";
import { PlaceCredit, PlaceRows } from "@/components/PlaceList";
import { Icon } from "@/components/icons";
import { countKinds, kindWord, type NamedPlace } from "@/lib/gazetteer.ts";
import { PLACE_KINDS, kindInfo, type PlaceKind } from "@/lib/place-kinds.ts";
import { AREA_PAGES, CITY_PAGES, ELSEWHERE, KIND_PAGES, PLACES_PAGE, STREETS_PAGE, byArea, byGroup, chainsIn, cityOf, cityPath, findsFor, findsIn, placePage, twinOf, type AreaPage, type KindPage } from "@/lib/place-pages";
import { SITE } from "@/lib/site";
import type { MapLocation } from "@/lib/types";
import "../../places.css";

export const dynamicParams = false;
export function generateStaticParams() {
  return [...KIND_PAGES, ...AREA_PAGES].map((p) => ({ slug: p.slug }));
}

type Props = { params: Promise<{ slug: string }> };

const join = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));
const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
const openIn = (xs: readonly NamedPlace[]) => xs.filter((p) => p.inside).length;

/** Kinds that say little in a summary, or read badly in a list. */
const VAGUE = new Set<PlaceKind>(["place", "shop", "building", "house", "office", "industry", "landmark", "nature", "prison"]);
/** "Gas stations" as part of a title: "Gas Stations". */
const inTitle = (s: string) => s.replace(/\b(?!and\b)[a-z]/g, (c) => c.toUpperCase());

/** Titles and the sentence under them, in one place for the page and for search results. */
function wording(p: KindPage | AreaPage) {
  const n = p.places.length;
  const open = openIn(p.places);
  const inside = open ? ` You can go into at least ${open === 1 ? "one" : open} of them.` : "";
  if (p.type === "kind") {
    const many = p.name;
    const chains = chainsIn(p.places, 3);
    const areas = byArea(p.places).filter((a) => a.places.length > 1 && !a.name.startsWith("Elsewhere"));
    const top = areas.length > 2 ? areas.slice(0, 3) : [];
    // Five of 53 in each of three towns isn't "most of them".
    const most = top.reduce((s, a) => s + a.places.length, 0) * 2 > n;
    return {
      title: `GTA 6 ${inTitle(many)}: ${n} Locations on the Map`,
      h1: `${many} in GTA 6: ${n} on the map`,
      lede: `Every one we know by name, district by district.${top.length ? ` ${most ? "Most are in" : "The busiest districts are"} ${join(top.map((a) => `${a.name} (${a.places.length})`))}.` : ""}${chains[0]?.n > 2 ? ` The name you'll see most is ${chains[0].name}, with ${chains[0].n}.` : ""}${inside}`,
      description: `Where to find ${lower(many)} in GTA 6: ${n} on the map by name and district${top.length ? `, ${most ? "mostly in" : "with the most in"} ${join(top.map((a) => a.name))}` : ""}. With the real building where it's known.`,
    };
  }
  const twin = twinOf(p.name);
  const kinds = countKinds(p.places).filter((k) => k.n > 1 && !VAGUE.has(k.kind) && !/ and /.test(kindWord(k.kind, 2)));
  const some = kinds.slice(0, 4).map((k) => `${k.n} ${kindWord(k.kind, k.n)}`);
  const about = p.area.about ? `${p.area.about.replace(/\.$/, "")}. ` : "";
  return {
    title: `${p.name} in GTA 6: ${n} Shops, Bars, Hotels and More`,
    h1: `${p.name} in GTA 6: ${n} places by name`,
    lede: `${about}${twin ? `In real life it's ${twin.replace(/^The /, "the ")}. ` : ""}${some.length > 1 ? `Among them: ${join(some)}.` : ""}${inside}`,
    description: `${n} named places in ${p.name}, GTA 6${some.length > 1 ? `: ${some.join(", ")} and more` : ""}. On an interactive map, with the real building where it's known.`,
  };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = placePage((await params).slug);
  if (!p) return {};
  const { title, description } = wording(p);
  return { title: { absolute: title }, description, alternates: { canonical: `${PLACES_PAGE}/${p.slug}` }, openGraph: { title, description, type: "article" } };
}

export default async function PlaceListPage({ params }: Props) {
  const p = placePage((await params).slug);
  if (!p) notFound();
  const { title, h1, lede } = wording(p);
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: title,
      numberOfItems: p.places.length,
      itemListElement: p.places.slice(0, 100).map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.area ? `${x.name}, ${x.area.name}` : x.name })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Map", item: SITE.url },
        { "@type": "ListItem", position: 2, name: "Shops and buildings", item: `${SITE.url}${PLACES_PAGE}` },
        { "@type": "ListItem", position: 3, name: p.name, item: `${SITE.url}${PLACES_PAGE}/${p.slug}` },
      ],
    },
  ];
  return (
    <article className="page page--wide">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Map</Link> / <Link href={PLACES_PAGE}>Shops and buildings</Link> / <span>{p.name}</span>
      </nav>
      <p className="eyebrow">{p.type === "kind" ? "By kind" : cityOf(p.area)}</p>
      <h1 style={{ marginTop: 10 }}>{h1}</h1>
      <p className="page__lede">{lede}</p>
      <div className="hub-actions">
        <Link className="btn btn--sunset" href={p.type === "kind" ? `/map?places=${p.kind}` : `/map?places=all&in=${p.area.id}`} prefetch={false}>
          <Icon name="map" size={18} /> See them all on the map
        </Link>
        <Link className="btn btn--ghost" href="/?guide=1#map">
          <Icon name="mic" size={18} /> Ask {SITE.guideName} {p.type === "kind" ? "for the nearest one" : `about ${p.name}`}
        </Link>
      </div>
      <div className="page__grid">
        <div>{p.type === "kind" ? <KindBody p={p} /> : <AreaBody p={p} />}</div>
        <aside className="page__side">{p.type === "kind" ? <KindSide p={p} /> : <AreaSide p={p} />}</aside>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </article>
  );
}

function KindBody({ p }: { p: KindPage }) {
  return (
    <>
      {byArea(p.places).map((g, i) => (
        <section key={g.name} className="hub-group" style={i ? undefined : { marginTop: 0 }}>
          <h2 style={{ "--rc": p.color } as React.CSSProperties}>
            {g.page ? <Link href={`${PLACES_PAGE}/${g.page.slug}`}>{g.name}</Link> : g.name} <span>{g.places.length}</span>
          </h2>
          <PlaceRows places={g.places} skip={[g.name, p.kind]} />
        </section>
      ))}
      <PlaceCredit>These are the ones with a name. The game has more doors than that.</PlaceCredit>
    </>
  );
}

function AreaBody({ p }: { p: AreaPage }) {
  return (
    <>
      {byGroup(p.places).map((g, i) => (
        <section key={g.id} className="hub-group" style={i ? undefined : { marginTop: 0 }}>
          <h2 style={{ "--rc": g.color } as React.CSSProperties}>
            {g.name} <span>{g.places.length}</span>
          </h2>
          <PlaceRows places={g.places} skip={[p.name]} />
        </section>
      ))}
      <PlaceCredit>These are the ones with a name. The game has more doors than that.</PlaceCredit>
    </>
  );
}

function Finds({ title, finds }: { title: string; finds: MapLocation[] }) {
  if (!finds.length) return null;
  return (
    <div className="card">
      <h2 className="card__title">{title}</h2>
      {finds.slice(0, 8).map((l) => (
        <Link key={l.id} href={`/locations/${l.id}`} className="text-btn">
          {l.name}
        </Link>
      ))}
    </div>
  );
}

function KindSide({ p }: { p: KindPage }) {
  const more = KIND_PAGES.filter((k) => k !== p && PLACE_KINDS[k.kind].group === PLACE_KINDS[p.kind].group);
  const others = KIND_PAGES.filter((k) => k !== p && !more.includes(k)).slice(0, 12 - more.length);
  return (
    <>
      <Finds title={`Worth knowing about ${lower(kindInfo(p.kind).many)}`} finds={findsFor(p.kind)} />
      <div className="card">
        <h2 className="card__title">Other kinds of place</h2>
        {[...more, ...others].map((k) => (
          <Link key={k.slug} href={`${PLACES_PAGE}/${k.slug}`} className="text-btn">
            {k.name} ({k.places.length})
          </Link>
        ))}
        <Link href={PLACES_PAGE} className="text-btn">
          All of them
        </Link>
      </div>
      <AdSlot variant="sidebar" />
    </>
  );
}

function AreaSide({ p }: { p: AreaPage }) {
  const streets = [...Map.groupBy(p.places.flatMap((x) => x.street?.split(" & ") ?? []), (s) => s)].map(([name, xs]) => ({ name, n: xs.length })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  const near = AREA_PAGES.filter((a) => a !== p && cityOf(a.area) === cityOf(p.area));
  const here = new Set(p.places);
  const towns = [...CITY_PAGES, ELSEWHERE].map((c) => ({ c, n: c.spots.filter((s) => s.places.some((x) => here.has(x))).length })).filter((x) => x.n > 2);
  return (
    <>
      <Finds title={`Secrets in ${p.name}`} finds={findsIn(p.area)} />
      {streets.length > 0 && (
        <div className="card">
          <h2 className="card__title">Streets</h2>
          <p className="side-note">
            {streets
              .slice(0, 14)
              .map((s) => `${s.name} (${s.n})`)
              .join(", ")}
            {streets.length > 14 ? ` and ${streets.length - 14} more` : ""}.
          </p>
          <Link href={STREETS_PAGE} className="text-btn">
            All the street names
          </Link>
        </div>
      )}
      {towns.length > 0 && (
        <div className="card">
          <h2 className="card__title">The real buildings</h2>
          {towns.map(({ c, n }) => (
            <Link key={c.slug} href={cityPath(c)} className="text-btn">
              {c.name} ({n} from here)
            </Link>
          ))}
        </div>
      )}
      {near.length > 0 && (
        <div className="card">
          <h2 className="card__title">Close by</h2>
          {near.slice(0, 10).map((a) => (
            <Link key={a.slug} href={`${PLACES_PAGE}/${a.slug}`} className="text-btn">
              {a.name} ({a.places.length})
            </Link>
          ))}
        </div>
      )}
      <AdSlot variant="sidebar" />
    </>
  );
}
