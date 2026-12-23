import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import AdSlot from "@/components/AdSlot";
import { ConfidenceBadge } from "@/components/Badges";
import { Icon } from "@/components/icons";
import { BASICS, BASICS_PAGE, spotsOf } from "@/lib/basics-data";
import { longDate } from "@/lib/format";
import { CHECKLIST_PAGE, TROPHY_PAGE } from "@/lib/goals";
import { MISSABLES_PAGE } from "@/lib/missables.ts";
import { REAL_PAGE } from "@/lib/real-life";
import { SITE } from "@/lib/site";
import "./faq.css";

const TITLE = "GTA 6 FAQ: Length, Map Size, Saving, Money, PC and Online";
const DESCRIPTION = `How long GTA 6 is, how to save, heal, make money and keep a car, how big the map is and when it comes to PC. ${BASICS.items.length} short answers with sources, and no spoilers.`;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: BASICS_PAGE },
  openGraph: { title: TITLE, description: DESCRIPTION, type: "article" },
};

const COLORS: Record<string, string> = {
  play: "#ff4f9a",
  size: "#ffb347",
  how: "#25e2d0",
  health: "#ff6f5e",
  cars: "#4db2ff",
  money: "#c3f55a",
  do: "#6dfc9b",
  story: "#b18cff",
  made: "#ffd166",
  next: "#8ea6ff",
};
const MOST_ASKED = ["length", "map-size", "save", "money", "keep-cars", "fast-travel", "difficulty", "offline", "pc", "online"];

export default function FaqPage() {
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: BASICS.items.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: [x.a, x.more].filter(Boolean).join(" ") } })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Map", item: SITE.url },
        { "@type": "ListItem", position: 2, name: "Guides", item: `${SITE.url}/guides` },
        { "@type": "ListItem", position: 3, name: "Quick answers", item: `${SITE.url}${BASICS_PAGE}` },
      ],
    },
  ];

  return (
    <article className="page page--wide">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Map</Link> / <Link href="/guides">Guides</Link> / <span>Quick answers</span>
      </nav>
      <p className="eyebrow">Checked {longDate(BASICS.updatedAt)}</p>
      <h1 style={{ marginTop: 10 }}>GTA 6 questions, answered</h1>
      <p className="page__lede">How long it is, how to save, heal, make money or keep a car, and what&apos;s still to come. No spoilers, and every answer says where it comes from.</p>
      <form className="quick-ask" action="/#map" role="search">
        <label htmlFor="quick-ask">Ask {SITE.guideName}, and the map shows you where</label>
        <div>
          <input id="quick-ask" name="ask" type="text" required maxLength={160} autoComplete="off" placeholder="How do I get into the President's Bunker?" />
          <button type="submit" className="btn btn--sunset">
            <Icon name="mic" size={18} /> Ask
          </button>
        </div>
      </form>

      <nav className="quick-groups" aria-label="Sections">
        {BASICS.groups.map((g) => (
          <a key={g.id} className="chip" href={`#about-${g.id}`}>
            {g.name}
          </a>
        ))}
      </nav>

      <div className="page__grid">
        <div>
          {BASICS.groups.map((g) => (
            <section key={g.id} className="hub-group" aria-labelledby={`about-${g.id}`}>
              <h2 id={`about-${g.id}`} style={{ "--rc": COLORS[g.id] } as React.CSSProperties}>
                {g.name}
              </h2>
              {BASICS.items
                .filter((x) => x.group === g.id)
                .map((x) => (
                  <div key={x.id} id={x.id} className="quick">
                    <h3>{x.q}</h3>
                    <p>{x.a}</p>
                    {x.more && <p className="quick__more">{x.more}</p>}
                    {!!x.pins?.length && (
                      <p className="quick__map">
                        <Icon name="map" size={15} /> On the map:{" "}
                        {spotsOf(x).map((s, i) => (
                          <Fragment key={s.href}>
                            {i > 0 && ", "}
                            <Link href={s.href}>{s.name}</Link>
                          </Fragment>
                        ))}
                      </p>
                    )}
                    <div className="quick__src">
                      <ConfidenceBadge value={x.confidence} withHelp />
                      {x.sources.map((s) => (
                        <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer">
                          {s.label}
                        </a>
                      ))}
                    </div>
                  </div>
                ))}
            </section>
          ))}
        </div>
        <aside className="page__side">
          <nav className="card" aria-label="On this page">
            <h2 className="card__title">Most asked</h2>
            <ul className="quick-jump">
              {MOST_ASKED.map((id) => {
                const x = BASICS.items.find((y) => y.id === id)!;
                return (
                  <li key={id}>
                    <a href={`#${id}`}>{x.q}</a>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="card">
            <h2 className="card__title">Longer answers</h2>
            <ul className="quick-jump">
              <li>
                <Link href={CHECKLIST_PAGE}>What 100% takes</Link>
              </li>
              <li>
                <Link href={TROPHY_PAGE}>All trophies and achievements</Link>
              </li>
              <li>
                <Link href={MISSABLES_PAGE}>What you can miss, chapter by chapter</Link>
              </li>
              <li>
                <Link href={REAL_PAGE}>The real places behind the map</Link>
              </li>
              <li>
                <Link href="/tips">Tips and tricks</Link>
              </li>
            </ul>
          </div>
          <AdSlot variant="sidebar" />
        </aside>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </article>
  );
}
