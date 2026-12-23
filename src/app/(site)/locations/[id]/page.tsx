import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CONFIDENCE, LOCATIONS, TIPS, gridRef, isPlaced, isStatewide, locationById, regionById, whereIs } from "@/lib/data";
import { REAL_PAGE, realTwinOf } from "@/lib/real-life";
import { CategoryBadge, ConfidenceBadge } from "@/components/Badges";
import MiniMap from "@/components/MiniMap";
import AdSlot from "@/components/AdSlot";
import { Icon } from "@/components/icons";
import { TipCard } from "@/components/sections";
import { SITE } from "@/lib/site";
import ShareButton from "@/components/ShareButton";
import { CodeList } from "@/components/CodeList";
import FoundTick, { FoundButton } from "@/components/FoundTick";
import { CHECKLIST_PAGE, TROPHY_PAGE, countsToward } from "@/lib/goals";
import { hubFor } from "@/lib/hubs";
import { pinsNear } from "@/lib/near";
import { pointKey } from "@/lib/point-key";
import { spreadKm } from "@/lib/set-items";
import { shareTextFor } from "@/lib/share";
import type { MapLocation } from "@/lib/types";

export function generateStaticParams() {
  return LOCATIONS.map((l) => ({ id: l.id }));
}

/** What the page has, in the words people search with. */
function titleFor(l: MapLocation): string {
  const what: Record<MapLocation["category"], string> = {
    secret: "GTA 6 secret mission guide",
    "easter-egg": "GTA 6 Easter egg location",
    safe: l.codes?.length ? "GTA 6 code and location" : "GTA 6 safe location",
    collectible: l.points?.length ? "GTA 6 locations map" : "GTA 6 location",
    wildlife: "GTA 6 location",
    vehicle: "GTA 6 location",
    mission: "GTA 6 side mission guide",
    money: "GTA 6 money guide",
    activity: "GTA 6 activity guide",
    story: "GTA 6 location",
    service: "GTA 6 locations",
    tip: "GTA 6 tip",
  };
  return `${l.name}: ${what[l.category]}`;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const loc = locationById(id);
  if (!loc) return {};
  const title = titleFor(loc);
  return {
    title,
    description: loc.summary,
    alternates: { canonical: `/locations/${loc.id}` },
    openGraph: { title, description: loc.summary, type: "article" },
  };
}

export default async function LocationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const loc = locationById(id);
  if (!loc) notFound();
  const region = isStatewide(loc) ? undefined : regionById(loc.region);
  const where = whereIs(loc);
  const tips = TIPS.filter((t) => t.locationId === loc.id);
  const twin = realTwinOf(loc);
  const helps = countsToward(loc.id);
  const hub = hubFor(loc.category);
  // Nearest first. A find without one spot (or a set spread over the state) falls back to others of its kind.
  const near = isPlaced(loc) && spreadKm(loc) <= 12
    ? pinsNear([loc.lng, loc.lat], 40)
        .filter((x) => x !== loc.id)
        .map((x) => locationById(x)!)
    : [];
  const related = [...near, ...LOCATIONS.filter((l) => l.id !== loc.id && l.category === loc.category && !near.includes(l))].slice(0, 5);

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: `${loc.name}: how to find it in GTA 6`,
      description: loc.summary,
      datePublished: loc.addedAt,
      dateModified: loc.updatedAt ?? loc.addedAt,
      mainEntityOfPage: `${SITE.url}/locations/${loc.id}`,
      author: { "@type": "Organization", name: SITE.name, url: SITE.url },
      citation: loc.sources.map((s) => s.url),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Map", item: SITE.url },
        ...(hub ? [{ "@type": "ListItem", position: 2, name: hub.title, item: `${SITE.url}/${hub.slug}` }] : []),
        { "@type": "ListItem", position: hub ? 3 : 2, name: loc.name },
      ],
    },
  ];

  return (
    <article className="page page--wide">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Map</Link> / {hub && <Link href={`/${hub.slug}`}>{hub.nav}</Link>}
        {hub && " / "}
        {region && <Link href={`/regions/${region.id}`}>{region.name}</Link>}
        {region && " / "}
        <span>{loc.name}</span>
      </nav>
      <div className="detail__badges">
        <CategoryBadge value={loc.category} />
        <ConfidenceBadge value={loc.confidence} withHelp />
        {loc.spoiler && <span className="badge">Story spoiler</span>}
        {loc.missable && <span className="badge badge--missable">Missable</span>}
      </div>
      <h1 style={{ marginTop: 14 }}>{loc.name}</h1>
      <p className="page__lede">{loc.summary}</p>

      <div className="page__grid">
        <div className="prose">
          {loc.codes && <CodeList codes={loc.codes} />}
          <p>
            <strong>Where:</strong> {where}
            {isPlaced(loc) && !isStatewide(loc) && <> (grid {gridRef(loc.lng, loc.lat)} on our map)</>}.{loc.area && ` ${loc.area.replace(/\.$/, "")}.`}
          </p>
          {twin?.place && (
            <p>
              <strong>In real life:</strong> <Link href={`${REAL_PAGE}#${twin.place.id}`}>{twin.text}</Link>
            </p>
          )}
          {loc.details.map((d, i) => (
            <p key={i}>{d}</p>
          ))}
          {loc.steps && loc.steps.length > 0 && (
            <>
              <h2>How to find it</h2>
              <ol>
                {loc.steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </>
          )}
          {loc.rewards && loc.rewards.length > 0 && (
            <>
              <h2>What you get</h2>
              <ul>
                {loc.rewards.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </>
          )}
          {((loc.requirements && loc.requirements.length > 0) || loc.chapter) && (
            <>
              <h2>Before you go</h2>
              <ul>
                {loc.chapter && <li>Opens from chapter {loc.chapter}</li>}
                {loc.requirements?.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </>
          )}
          {loc.points && loc.points.length > 0 && (
            <>
              <h2>All {loc.points.length} spots</h2>
              <ol className="spot-list">
                {loc.points.map((p, i) => (
                  <li key={pointKey(loc.id, i)}>
                    <FoundTick id={pointKey(loc.id, i)} name={p.name} items={loc.points!.length} />
                    <span>
                      {p.lng != null ? (
                        <Link href={`/?loc=${loc.id}&spot=${i}#map`} prefetch={false} title="Show it on the map">
                          {p.name}
                        </Link>
                      ) : (
                        <strong>{p.name}</strong>
                      )}
                      {(p.area || p.place) && <small>{p.area && p.place && !p.area.includes(p.place) ? `${p.place}: ${p.area}` : (p.area ?? p.place)}</small>}
                      {p.see && (
                        <Link className="spot-list__more" href={`/locations/${p.see}`} aria-label={`More about ${p.name}`}>
                          More about it
                        </Link>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            </>
          )}
          <h2>How sure are we?</h2>
          <p>
            <strong>{CONFIDENCE[loc.confidence].label}.</strong> {CONFIDENCE[loc.confidence].help}
          </p>
          {loc.sources.length > 0 && (
            <ul>
              {loc.sources.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer">
                    {s.label}
                  </a>
                  {s.date ? ` (${s.date})` : ""}
                </li>
              ))}
            </ul>
          )}
          {tips.length > 0 && (
            <>
              <h2>Tips for this spot</h2>
              <div className="tips-grid" style={{ gridTemplateColumns: "1fr" }}>
                {tips.map((t) => (
                  <TipCard key={t.id} tip={t} />
                ))}
              </div>
            </>
          )}
        </div>
        <aside className="page__side">
          <FoundButton id={loc.id} items={loc.points?.length} />
          {isPlaced(loc) || region ? <MiniMap loc={loc} region={!isPlaced(loc) ? region : undefined} /> : null}
          <Link className="btn btn--sunset btn--block" href={`/?loc=${loc.id}#map`}>
            <Icon name="map" size={18} /> Open on the live map
          </Link>
          <Link className="btn btn--ghost btn--block" href={`/?loc=${loc.id}&guide=1#map`}>
            <Icon name="mic" size={18} /> Ask {SITE.guideName} about it
          </Link>
          <ShareButton path={`/locations/${loc.id}`} title={`${loc.name} (GTA 6)`} text={shareTextFor(loc.name)} className="btn btn--ghost btn--block" />
          {helps.goals.length + helps.trophies.length > 0 && (
            <div className="card">
              <h2 className="card__title">Counts toward</h2>
              {helps.goals.map((g) => (
                <Link key={g.id} href={`${CHECKLIST_PAGE}#${g.id}`} className="text-btn">
                  100% completion: {g.name.toLowerCase()}
                </Link>
              ))}
              {helps.trophies.map((t) => (
                <Link key={t.id} href={`${TROPHY_PAGE}#${t.id}`} className="text-btn">
                  Trophy: {t.name}
                </Link>
              ))}
            </div>
          )}
          <AdSlot variant="sidebar" />
          {related.length > 0 && (
            <div className="card">
              <h2 className="card__title">{near.length ? "While you're there" : "More like this"}</h2>
              {related.map((r) => (
                <Link key={r.id} href={`/locations/${r.id}`} className="text-btn">
                  {r.name}
                </Link>
              ))}
            </div>
          )}
        </aside>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </article>
  );
}
