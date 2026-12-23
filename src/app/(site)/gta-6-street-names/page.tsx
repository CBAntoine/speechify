import type { Metadata } from "next";
import Link from "next/link";
import AdSlot from "@/components/AdSlot";
import { PlaceCredit } from "@/components/PlaceList";
import { GAME_STREETS, PLACES_PAGE, STREETS_PAGE, streetsByTown, titled } from "@/lib/place-pages";
import { REAL_NAMES } from "@/lib/real-names";
import { REAL_PAGE } from "@/lib/real-life";
import { SITE } from "@/lib/site";
import "../places.css";

const N = GAME_STREETS.length;
const MATCHED = GAME_STREETS.filter((s) => s.road);
const TITLE = `GTA 6 Street Names: ${N} Streets and Their Real Roads`;
const DESCRIPTION = `${N} street names in GTA 6, by town, with the real Florida road behind ${MATCHED.length} of them: Shore Drive is Ocean Drive, Catalan Boulevard is Biscayne Boulevard. Each one opens on the map.`;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: STREETS_PAGE },
  openGraph: { title: TITLE, description: DESCRIPTION, type: "article" },
};

const FAQ: [q: string, a: string][] = [
  ["What is Ocean Drive called in GTA 6?", "Shore Drive. It runs along the beach in Vice Beach, with the hotels on one side and the sand on the other, as in the real Miami Beach."],
  ["What is Collins Avenue called in GTA 6?", "Atlantic Avenue, one block in from Shore Drive."],
  ["What is Biscayne Boulevard called in GTA 6?", "Catalan Boulevard, the big road past the waterfront in downtown Vice City."],
  ["What is the Overseas Highway called in GTA 6?", "Sunbelt Highway, with Route 1 on some addresses. It runs through Key Lento and on down the Leonida Keys."],
  [
    "Is every street in the game on this list?",
    `No. These are the ${N} we know a name for. A street gets on the list once a sign, an address or the in-game map shows it, so expect more after each update.`,
  ],
];

export default function StreetNamesPage() {
  const towns = streetsByTown();
  const jsonLd = [
    { "@context": "https://schema.org", "@type": "ItemList", name: TITLE, numberOfItems: N, itemListElement: GAME_STREETS.map((s, i) => ({ "@type": "ListItem", position: i + 1, name: s.areas[0] ? `${s.name}, ${s.areas[0].name}` : s.name })) },
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Map", item: SITE.url },
        { "@type": "ListItem", position: 2, name: "Shops and buildings", item: `${SITE.url}${PLACES_PAGE}` },
        { "@type": "ListItem", position: 3, name: "Street names", item: `${SITE.url}${STREETS_PAGE}` },
      ],
    },
  ];

  return (
    <article className="page page--wide">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Map</Link> / <Link href={PLACES_PAGE}>Shops and buildings</Link> / <span>Street names</span>
      </nav>
      <p className="eyebrow">{N} streets</p>
      <h1 style={{ marginTop: 10 }}>GTA 6 street names, and the real roads behind them</h1>
      <p className="page__lede">Every street we know a name for, by town. Tap one to see it on the map and what stands on it.</p>
      <ul className="signs">
        {MATCHED.map((s) => (
          <li key={s.key}>
            <Link href={`/map?street=${s.key}`} prefetch={false} rel="nofollow">
              <strong>{s.name}</strong>
              <span>
                {titled(s.road!)}
                {s.areas[0] ? ` · ${s.areas[0].name}` : ""}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="page__grid">
        <div>
          {towns.map((t, i) => (
            <section key={t.town} className="hub-group" style={i ? undefined : { marginTop: 0 }}>
              <h2 style={{ "--rc": "#2fae7c" } as React.CSSProperties}>
                {t.town} <span>{t.streets.length}</span>
              </h2>
              <table className="streets">
                <thead>
                  <tr>
                    <th scope="col">Street</th>
                    <th scope="col">Where</th>
                    <th scope="col">Places</th>
                  </tr>
                </thead>
                <tbody>
                  {t.streets.map((s) => (
                    <tr key={s.key}>
                      <td>
                        <Link href={`/map?street=${s.key}`} prefetch={false} rel="nofollow">
                          {s.name}
                        </Link>
                      </td>
                      <td>
                        {s.areas.map((a) => a.name).join(", ")}
                        {s.road && (
                          <>
                            . Really <b>{titled(s.road)}</b>
                          </>
                        )}
                      </td>
                      <td>{s.count || ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
          <section className="hub-group">
            <h2 style={{ "--rc": "var(--pink)" } as React.CSSProperties}>Questions</h2>
            <div className="prose">
              {FAQ.map(([q, a]) => (
                <div key={q}>
                  <h3>{q}</h3>
                  <p>{a}</p>
                </div>
              ))}
            </div>
          </section>
          <PlaceCredit>&ldquo;Places&rdquo; counts the shops and buildings with a name on that street.</PlaceCredit>
        </div>
        <aside className="page__side">
          <div className="card">
            <h2 className="card__title">Real names of the big places</h2>
            <ul className="mini-tips">
              {REAL_NAMES.map(([game, real]) => (
                <li key={game}>
                  <strong>{game}.</strong> {real}
                </li>
              ))}
            </ul>
            <Link href={REAL_PAGE} className="text-btn">
              Exact spots in real life
            </Link>
          </div>
          <AdSlot variant="sidebar" />
        </aside>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </article>
  );
}
