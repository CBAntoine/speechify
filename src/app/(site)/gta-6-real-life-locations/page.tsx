import type { Metadata } from "next";
import Link from "next/link";
import AdSlot from "@/components/AdSlot";
import { Icon } from "@/components/icons";
import TalkingMap from "@/components/tour/TalkingMap";
import { REAL_AREAS, REAL_CONFIDENCE, REAL_PAGE, REAL_PLACES, googleUrl, realById, streetViewUrl } from "@/lib/real-life";
import { REAL_MAP } from "@/lib/real-map";
import { CITY_PAGES, ELSEWHERE, STREETS_PAGE, cityPath } from "@/lib/place-pages";
import { REAL_NAMES } from "@/lib/real-names";
import { SITE, tourLink } from "@/lib/site";
import type { RealPlace } from "@/lib/types";
import "./real-life.css";

const N = REAL_PLACES.length;
const TITLE = `GTA 6 Locations in Real Life: ${N} Real Places in Florida`;
const DESCRIPTION = `Where Vice City and Leonida are in real life: ${N} real Florida places in GTA 6, from the Ocean Drive hotels to the Keys, each with an exact pin, what matches and sources.`;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: REAL_PAGE },
  openGraph: { title: TITLE, description: DESCRIPTION, type: "article" },
};

interface Trip {
  name: string;
  size: string;
  mode: "walking" | "driving";
  why: string;
  stops: string[];
}
// Distances and times measured on real roads with OSRM, without stops or traffic.
const TRIPS: Trip[] = [
  {
    name: "The hotels of Shore Drive",
    size: "3 km (2 miles) on foot",
    mode: "walking",
    why: "Every hotel the game copies on Ocean Drive, then the museum and the Y Hotel. Go at dusk, when the neon comes on.",
    stops: ["colony-hotel", "hotel-breakwater", "clevelander", "hotel-victor", "cardozo-hotel", "the-bass", "w-south-beach"],
  },
  {
    name: "Down to the Keys",
    size: "153 km (95 miles), about 2½ hours of driving",
    mode: "driving",
    why: "From Hamlet over the water: Jason's local bar, the giant lobster and both of the big bridges.",
    stops: ["homestead-krome-avenue", "caribbean-club", "rain-barrel-village", "seven-mile-bridge", "old-bahia-honda-bridge"],
  },
  {
    name: "Up through the middle",
    size: "358 km (223 miles), over 5 hours of driving",
    mode: "driving",
    why: "Sugar country, the round park, the city lake, a working drive-in and glass-bottom boats. Better over two days.",
    stops: ["clewiston", "sebring-circle-park", "lake-mirror", "ocala-drive-in", "silver-springs-state-park"],
  },
];
function tripUrl(t: Trip) {
  const at = t.stops.map((id) => realById(id)!).map((p) => `${p.lat},${p.lng}`);
  const q = new URLSearchParams({ api: "1", origin: at[0], destination: at.at(-1)!, waypoints: at.slice(1, -1).join("|"), travelmode: t.mode });
  return `https://www.google.com/maps/dir/?${q}`;
}

/** Companies already running tours like this. Nobody pays to be here and we earn nothing from these links. */
const TOURS = [
  { name: "Miami GTA Tours", url: "https://miamigtatours.com/tours/", what: "Guided Slingshot convoys past places from the game, and a golf cart tour of Miami Beach.", from: "from $59" },
  { name: "Leonida Tours", url: "https://leonidatours.com/", what: "A three-hour minibus tour with eight stops, plus boat, airboat and Keys trips.", from: "from $79" },
  { name: "Banana Joe Tours", url: "https://bananajoetours.com/vice-city-tour-miami-english/", what: "A small-group city tour of about five hours, with photo stops from the game and hotel pickup.", from: "from $59" },
  { name: "VIP Tours Miami", url: "https://viptoursmiami.com/miami-vice-city-tour-gta-vi-inspired-experience/", what: "A 3½-hour van tour of Little Havana, Brickell, South Beach and Wynwood. Adults only.", from: "$129" },
  { name: "Nomad Soul Rides", url: "https://nomadsoulrides.com/viceroutes", what: "Motorcycle rental in Miami, with a free route planner for riding the game's locations yourself.", from: "" },
];

const FAQ: [q: string, a: string][] = [
  [
    "Is the GTA 6 map a copy of Florida?",
    "No. It borrows real places and packs them closer together. The round park in downtown Sebring and a lake from Lakeland both turn up in Capri, a town that otherwise looks like Naples.",
  ],
  [
    "Can you visit the GTA 6 hotels?",
    "Yes, from the street. The Colony, the Breakwater, the Clevelander, the Victor and the Cardozo are all on Ocean Drive, within about ten minutes' walk of each other. The Y Hotel is the old W South Beach, which is closed and due to reopen in winter 2027 as a Waldorf Astoria.",
  ],
  [
    "Which bar is the Rusty Anchor?",
    "The Caribbean Club in Key Largo, at 104080 Overseas Highway. It now shows the game's name on its sign.",
  ],
  [
    "How sure are you about these matches?",
    `${REAL_PLACES.filter((p) => p.confidence === "confirmed").length} are clear matches: several outlets agree, or it's unmistakable in the finished game. The other ${REAL_PLACES.filter((p) => p.confidence !== "confirmed").length} are marked as likely. Rockstar rarely names the real places, so every entry lists who made the match.`,
  ],
];

export default function RealLifePage() {
  const viator = tourLink("/Miami/d662-ttd");
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: TITLE,
      numberOfItems: N,
      itemListElement: REAL_PLACES.map((p, i) => ({
        "@type": "ListItem",
        position: i + 1,
        item: {
          "@type": "TouristAttraction",
          name: p.real,
          alternateName: p.inGame,
          description: `${p.match} ${p.about}`,
          url: `${SITE.url}${REAL_PAGE}#${p.id}`,
          address: { "@type": "PostalAddress", ...(p.address ? { streetAddress: p.address } : {}), addressLocality: p.city, addressRegion: "FL", addressCountry: "US" },
          geo: { "@type": "GeoCoordinates", latitude: p.lat, longitude: p.lng },
        },
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Map", item: SITE.url },
        { "@type": "ListItem", position: 2, name: "Guides", item: `${SITE.url}/guides` },
        { "@type": "ListItem", position: 3, name: "Real-life locations", item: `${SITE.url}${REAL_PAGE}` },
      ],
    },
  ];

  return (
    <article className="page page--wide real">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/">Map</Link> / <Link href="/guides">Guides</Link> / <span>Real-life locations</span>
      </nav>
      <p className="eyebrow">Checked December 2026</p>
      <h1 style={{ marginTop: 10 }}>GTA 6 locations in real life</h1>
      <p className="page__lede">
        Leonida is Florida with the names changed. These {N} places are real, you can go and see them, and every pin is the exact spot. Ask the map out loud, or read on.
      </p>

      <div className="real__map">
        <TalkingMap
          map={REAL_MAP}
          credit={
            <>
              Want one of these for your own places? <Link href="/talking-maps">Talking Maps</Link>
            </>
          }
        />
      </div>

      <section aria-labelledby="quick">
        <h2 id="quick">What each place is in real life</h2>
        <dl className="real__quick">
          {REAL_NAMES.map(([game, real]) => (
            <div key={game}>
              <dt>{game}</dt>
              <dd>{real}</dd>
            </div>
          ))}
        </dl>
      </section>

      <nav className="real__jump" aria-label="Areas">
        {REAL_AREAS.map((a) => (
          <a key={a.name} href={`#${slug(a.name)}`} className="chip">
            {a.name} <span className="chip__count">{inArea(a.name).length}</span>
          </a>
        ))}
        <a href="#buildings" className="chip">
          Every building
        </a>
        <a href="#trips" className="chip">
          Day trips
        </a>
        <a href="#tours" className="chip">
          Guided tours
        </a>
      </nav>

      {REAL_AREAS.map((a, i) => (
        <section key={a.name} aria-labelledby={slug(a.name)} className="real__area">
          <h2 id={slug(a.name)}>
            {a.name} <span>In the game: {a.inGame}</span>
          </h2>
          <ul className="real__list">
            {inArea(a.name).map((p) => (
              <Pair key={p.id} p={p} />
            ))}
          </ul>
          {i === 1 && <AdSlot variant="inline" />}
        </section>
      ))}

      <section aria-labelledby="buildings" className="real__area">
        <h2 id="buildings">
          Every building, street by street <span>Hundreds more real addresses, with what each one is called in the game</span>
        </h2>
        <div className="real__jump" style={{ marginTop: 22 }}>
          {[...CITY_PAGES, ELSEWHERE].map((c) => (
            <Link key={c.slug} href={cityPath(c)} className="chip">
              {c.name} <span className="chip__count">{c.spots.length}</span>
            </Link>
          ))}
          <Link href={STREETS_PAGE} className="chip">
            Street names
          </Link>
        </div>
      </section>

      <section aria-labelledby="trips" className="real__area">
        <h2 id="trips">Three trips worth making</h2>
        <ul className="real__trips">
          {TRIPS.map((t) => (
            <li key={t.name} className="card">
              <h3>{t.name}</h3>
              <p className="real__size">{t.size}</p>
              <p>{t.why}</p>
              <ol>
                {t.stops.map((id) => {
                  const p = realById(id)!;
                  return (
                    <li key={id}>
                      <a href={`#${id}`}>{p.real}</a>
                    </li>
                  );
                })}
              </ol>
              <a className="btn btn--ghost btn--block" href={tripUrl(t)} target="_blank" rel="noopener noreferrer">
                <Icon name="route" size={18} /> Open in Google Maps
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="tours" className="real__area">
        <h2 id="tours">Guided tours</h2>
        <p className="real__intro">
          Companies already running tours like this. None of them is connected to Rockstar Games, they don&apos;t pay to be listed, and we earn nothing from these links. Prices are the ones on their sites
          on December 22, 2026.
        </p>
        <ul className="real__tours">
          {TOURS.map((t) => (
            <li key={t.name}>
              <a href={t.url} target="_blank" rel="noopener">
                {t.name}
              </a>
              <span>{t.what}</span>
              {t.from && <b>{t.from}</b>}
            </li>
          ))}
        </ul>
        {viator && (
          <p className="real__intro">
            Looking for something else?{" "}
            <a href={viator} target="_blank" rel="sponsored noopener">
              See more Miami tours on Viator
            </a>{" "}
            (we earn a commission if you book).
          </p>
        )}
        <div className="card real__own">
          <div>
            <h3>Do you run tours, a hotel or a festival?</h3>
            <p>The map at the top of this page is a Talking Map. Paste in a list of your places and get one of your own.</p>
          </div>
          <Link className="btn btn--sunset" href="/talking-maps/make">
            Try it free
          </Link>
        </div>
      </section>

      <section aria-labelledby="faq" className="real__area">
        <h2 id="faq">Questions people ask</h2>
        <div className="real__faq">
          {FAQ.map(([q, a]) => (
            <div key={q}>
              <h3>{q}</h3>
              <p>{a}</p>
            </div>
          ))}
        </div>
        <p className="fine">
          Opening times, prices and tolls were checked in December 2026 and change, so look again before you travel. Some of these are working businesses: be a good guest. Many pairs and in-game names come
          from the community map at{" "}
          <a href="https://map.gtadb.org/" target="_blank" rel="noopener noreferrer">
            GTADB
          </a>{" "}
          (CC BY 4.0), and the pins from OpenStreetMap contributors. {SITE.disclaimer}
        </p>
      </section>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </article>
  );
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, "-");
const inArea = (name: string) => REAL_PLACES.filter((p) => p.area === name);

function Pair({ p }: { p: RealPlace }) {
  const sure = REAL_CONFIDENCE[p.confidence];
  return (
    <li id={p.id} className="pair">
      <h3 className="pair__names">
        <span className="pair__game">
          <small>In the game</small> {p.inGame}
        </span>
        <span className="pair__real">
          <small>In real life</small> {p.real}
        </span>
      </h3>
      <p>{p.match}</p>
      <p className="pair__visit">
        <b>The real one.</b> {p.about} {p.visit}
      </p>
      <p className="pair__links">
        <a href={googleUrl(p)} target="_blank" rel="noopener noreferrer">
          Google Maps
        </a>
        {p.address && p.kind !== "outdoors" && (
          <a href={streetViewUrl(p)} target="_blank" rel="noopener noreferrer">
            Street View
          </a>
        )}
        <Link href={`/?real=${p.id}#map`}>On the game map</Link>
      </p>
      <p className="pair__meta">
        <span title={sure.help} className={`pair__sure pair__sure--${p.confidence}`}>
          {sure.label}
        </span>{" "}
        {[p.address, p.city].filter(Boolean).join(", ")}
      </p>
      <details className="pair__sources">
        <summary>
          {p.sources.length} {p.sources.length === 1 ? "source" : "sources"}
        </summary>
        <ul>
          {p.sources.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noopener noreferrer">
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}
