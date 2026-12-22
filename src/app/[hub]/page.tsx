import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import AdSlot from "@/components/AdSlot";
import { ConfidenceBadge } from "@/components/Badges";
import FoundTick, { FoundCount } from "@/components/FoundTick";
import { Icon } from "@/components/icons";
import { CATEGORIES, NEWS, REGIONS, TIPS, isStatewide, whereIs } from "@/lib/data";
import { longDate } from "@/lib/format";
import { HUBS, hubFinds, hubLede, liveHubs } from "@/lib/hubs";
import { SITE } from "@/lib/site";
import type { MapLocation } from "@/lib/types";

/** Guide pages live at the root (/gta-6-safe-codes). Any other root address is a 404. */
export const dynamicParams = false;
export function generateStaticParams() {
  return liveHubs().map((h) => ({ hub: h.slug }));
}

type Props = { params: Promise<{ hub: string }> };
const hubBySlug = async (params: Props["params"]) => {
  const { hub } = await params;
  return HUBS.find((h) => h.slug === hub);
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const h = await hubBySlug(params);
  if (!h) return {};
  const description = `${hubLede(h)} Checked, sourced and on an interactive map with a found-it checklist.`;
  return {
    title: h.metaTitle,
    description,
    alternates: { canonical: `/${h.slug}` },
    openGraph: { title: h.metaTitle, description, type: "article" },
  };
}

const RANK = { confirmed: 0, reported: 1, theory: 2 } as const;

export default async function HubPage({ params }: Props) {
  const h = await hubBySlug(params);
  if (!h) notFound();
  const finds = hubFinds(h);
  const groups = [...REGIONS.map((r) => ({ id: r.id as string, name: r.full, color: r.color })), { id: "", name: "All over Leonida, or no fixed spot", color: "#9aa8d6" }]
    .map((r) => ({ ...r, finds: finds.filter((l) => (isStatewide(l) ? "" : (l.region ?? "")) === r.id).sort((a, b) => RANK[a.confidence] - RANK[b.confidence] || a.name.localeCompare(b.name)) }))
    .filter((g) => g.finds.length);
  const tips = TIPS.filter((t) => finds.some((l) => l.id === t.locationId)).slice(0, 4);
  const updated = finds.reduce((d, l) => ((l.updatedAt ?? l.addedAt) > d ? (l.updatedAt ?? l.addedAt) : d), "");
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: h.title,
      numberOfItems: finds.length,
      itemListElement: finds.map((l, i) => ({ "@type": "ListItem", position: i + 1, name: l.name, url: `${SITE.url}/locations/${l.id}` })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Map", item: SITE.url },
        { "@type": "ListItem", position: 2, name: "Guides", item: `${SITE.url}/guides` },
        { "@type": "ListItem", position: 3, name: h.title, item: `${SITE.url}/${h.slug}` },
      ],
    },
  ];

  return (
    <article className="page page--wide">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Map</Link> / <Link href="/guides">Guides</Link> / <span>{h.nav}</span>
      </nav>
      <p className="eyebrow">Updated {longDate(updated || NEWS.updatedAt)}</p>
      <h1 style={{ marginTop: 10 }}>{h.title}</h1>
      <p className="page__lede">{hubLede(h)}</p>
      <div className="hub-actions">
        <Link className="btn btn--sunset" href={`/?cat=${h.category}#map`}>
          <Icon name="map" size={18} /> See them all on the map
        </Link>
        <Link className="btn btn--ghost" href="/?guide=1#map">
          <Icon name="mic" size={18} /> Ask {SITE.guideName} instead
        </Link>
      </div>

      <div className="page__grid">
        <div>
          <div className="prose">
            {h.answer.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
          {h.category === "safe" ? <CodeTable finds={finds} /> : null}
          {groups.map((g) => (
            <section key={g.id} aria-labelledby={`r-${g.id || "none"}`} className="hub-group">
              <h2 id={`r-${g.id || "none"}`} style={{ "--rc": g.color } as React.CSSProperties}>
                {g.name} <span>{g.finds.length}</span>
              </h2>
              <ul className="hub-list">
                {g.finds.map((l) => (
                  <HubRow key={l.id} loc={l} />
                ))}
              </ul>
            </section>
          ))}
        </div>
        <aside className="page__side">
          <div className="card">
            <FoundCount ids={finds.map((l) => l.id)} />
          </div>
          {tips.length > 0 && (
            <div className="card">
              <h2 className="card__title">Worth knowing</h2>
              <ul className="mini-tips">
                {tips.map((t) => (
                  <li key={t.id}>
                    <strong>{t.title}.</strong> {t.body}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="card">
            <h2 className="card__title">More guides</h2>
            {liveHubs()
              .filter((x) => x.slug !== h.slug)
              .map((x) => (
                <Link key={x.slug} href={`/${x.slug}`} className="text-btn">
                  {x.nav} ({hubFinds(x).length})
                </Link>
              ))}
          </div>
          <AdSlot variant="sidebar" />
        </aside>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </article>
  );
}

/** The whole point of a safe-code page: the codes, before any scrolling. */
function CodeTable({ finds }: { finds: MapLocation[] }) {
  const rows = finds.flatMap((l) => (l.codes ?? []).map((c) => ({ l, c })));
  if (!rows.length) return null;
  return (
    <div className="code-table__wrap">
      <table className="code-table">
        <thead>
          <tr>
            <th scope="col">Where</th>
            <th scope="col">Code</th>
            <th scope="col">What&apos;s inside</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ l, c }) => (
            <tr key={`${l.id}-${c.label}-${c.code}`}>
              <td>
                <Link href={`/locations/${l.id}`}>{l.name}</Link>
                <span>{[c.label !== "Safe" ? c.label : null, whereIs(l)].filter(Boolean).join(" · ")}</span>
              </td>
              <td>
                <b>{c.code}</b>
              </td>
              <td>{l.rewards?.join(", ") ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HubRow({ loc }: { loc: MapLocation }) {
  return (
    <li className="hub-row">
      <FoundTick id={loc.id} name={loc.name} items={loc.points?.length} />
      <span className={`result__icon result__icon--${loc.confidence}`} style={{ "--cc": CATEGORIES[loc.category].color } as React.CSSProperties}>
        <Icon name={loc.category} size={18} />
      </span>
      <div className="hub-row__text">
        <Link href={`/locations/${loc.id}`}>{loc.name}</Link>
        <p>{loc.spoiler ? "Story spoiler. Open the guide to read it." : loc.summary}</p>
        <span className="hub-row__meta">
          {[whereIs(loc), loc.points?.length ? `${loc.points.length} spots` : null, loc.chapter ? `Chapter ${loc.chapter}+` : null, loc.missable ? "Missable" : null].filter(Boolean).join(" · ")}
        </span>
      </div>
      {loc.confidence !== "confirmed" && <ConfidenceBadge value={loc.confidence} />}
    </li>
  );
}
