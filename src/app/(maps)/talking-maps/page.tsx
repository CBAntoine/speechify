import type { Metadata } from "next";
import Link from "next/link";
import "./biz.css";
import EnquiryForm from "@/components/tour/EnquiryForm";
import MailUs from "@/components/tour/MailUs";
import MapsHeader from "@/components/tour/MapsHeader";
import TalkingMap from "@/components/tour/TalkingMap";
import { mapBySlug } from "@/lib/server/maps";
import arriving from "./arriving.webp";
import asking from "./asking.webp";
import { FEATURES, SITE, TALKING_MAPS } from "@/lib/site";
import { MOST_PLACES } from "@/lib/tour-map";

const TITLE = "A map your visitors can talk to";
const DESCRIPTION = `Visitors ask out loud, the map answers, flies to the spot and draws the walk. Built around your own places for ${TALKING_MAPS.build}, then ${TALKING_MAPS.monthly} a month. Try the live South Beach demo.`;

export const metadata: Metadata = {
  title: { absolute: `${TALKING_MAPS.name}: ${TITLE.toLowerCase()}` },
  description: DESCRIPTION,
  alternates: { canonical: "/talking-maps" },
  openGraph: { type: "website", siteName: TALKING_MAPS.name, title: TITLE, description: DESCRIPTION, url: "/talking-maps" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

const INCLUDED = [
  `Up to ${TALKING_MAPS.places} of your places, in your own words. Send a spreadsheet or a Google My Maps link`,
  "A guide that listens and answers out loud, and knows where the visitor is standing, what's open and what's on",
  "Your answers to what people ask all day: dogs, parking, refunds, what to bring",
  "Routes on real streets: your own tour, stop by stop, or a walk planned to fit the time people have",
  "Your name, colors and logo, and a button on each place for tickets or bookings",
  "A page of its own, a poster with a QR code, and a version that sits inside your website",
];
const MONTHLY = ["Hosting and upkeep", "Changes to places, hours and wording"];

const QA: [string, string][] = [
  ["Does it make things up?", "No. It answers from the list of places you approve. When something isn't on the list, it says so."],
  [
    "We run an event. Does it know the schedule?",
    "Yes. Give it the times and people can ask “what's on now?”, “any classes on Saturday?” or “when does the market close?”. The answer is right for the minute they ask, and it can walk them to the stage.",
  ],
  [
    "We have hundreds of stalls.",
    `Send the list: booth number, name and what they sell, plus where each row starts and ends. People can then ask for “booth 214”, for an artist by name or for “anyone selling glass”, and the booth numbers show on the map as they zoom in. One map holds up to ${MOST_PLACES} places. Above ${TALKING_MAPS.places}, you get a price from us before we start.`,
  ],
  [
    "Can it take the questions we get by email?",
    "Yes. Give it your answers once, and it uses them however people ask: “can I bring my dog?”, “are pets OK?” or just “dogs?”.",
  ],
  ["Do visitors need an app?", "No. It opens in the browser from a link or a QR code. Asking out loud works in Chrome, Edge and Safari; in any browser, people can type."],
  [
    "Does hands-free work with the phone locked?",
    "No, the page has to stay open. The map keeps the screen awake, so it suits a phone in the hand or in a holder in the car. If somebody puts it away, the tour picks up at the same stop when they open it again.",
  ],
  ["We already have a Google map.", "Good, that saves you time. In My Maps, export it as KML and we build from that, layers and descriptions included."],
  [
    "Can it hold a longer conversation?",
    "Yes, as an extra. The guide in the demo runs on the visitor's own phone and costs nothing per question. A full conversational voice is charged by the minute, and you set the monthly limit.",
  ],
  [
    "What does it work with?",
    "Anywhere with places people need to find: walking tours, festivals, old towns, campuses, resorts, zoos, cemeteries, trade shows.",
  ],
];

const demo = mapBySlug("south-beach")!;
const byCar = mapBySlug("miami-drive")!;
const tour = mapBySlug("ocean-drive")!;

export default function TalkingMaps() {
  return (
    <div className="biz">
      <MapsHeader />

      <section className="biz-hero">
        <h1>{TITLE}</h1>
        <div>
          <p>
            Someone stands on a corner and says &ldquo;where can we eat near here?&rdquo; The map answers, flies to the spot and draws
            the walk. The one below knows 16 places in South Beach. Yours would know your places.
          </p>
          <p className="biz-cta">
            <Link href="/talking-maps/make" className="biz-btn">
              Make one with your places
            </Link>
            Free to try, no account
          </p>
        </div>
      </section>

      <TalkingMap map={demo} />
      <p className="biz-note">
        See the same map <Link href={`/m/${demo.slug}`}>on a page of its own</Link>, or <Link href={`/m/${demo.slug}/share`}>its poster and
        website code</Link>. Places further apart? <Link href={`/m/${byCar.slug}`}>{byCar.name}</Link> plans the drive instead of the walk. Check
        opening times before you go.
      </p>

      <section className="biz-lead">
        <div>
          <h2>Give it your route and it leads the tour</h2>
          <p>
            Put your stops in order and the map takes people from one to the next. With hands-free on, it speaks up by itself when they
            reach a stop, tells your story about it, and says where to go next.
          </p>
          <p className="biz-cta">
            <Link href={`/m/${tour.slug}`} className="biz-btn">
              Try the Ocean Drive tour
            </Link>
            {tour.stops?.length} stops, and it works from your desk
          </p>
        </div>
        <div className="biz-shots">
          <figure>
            <img src={arriving.src} width={arriving.width} height={arriving.height} loading="lazy" decoding="async" alt="The tour on a phone. The visitor's blue dot has reached stop 5 on Ocean Drive, and the guide is telling the story of Villa Casa Casuarina." />
            <figcaption>They reach a stop, and it starts talking</figcaption>
          </figure>
          <figure>
            <img src={asking.src} width={asking.width} height={asking.height} loading="lazy" decoding="async" alt="The same tour. The visitor has asked about breakfast and said “walk us there”, and the map shows the way from the blue dot to 11th Street Diner." />
            <figcaption>They ask a question, and it answers</figcaption>
          </figure>
          <p className="biz-small">Pictures of the demo. Map © OpenMapTiles, data from OpenStreetMap.</p>
        </div>
      </section>

      <section className="biz-price" id="price">
        <div>
          <h2>One price to build it, one to keep it running</h2>
          <p className="biz-figures">
            <strong>{TALKING_MAPS.build}</strong> to build
            <span>then</span>
            <strong>{TALKING_MAPS.monthly}</strong> a month
          </p>
          <p className="biz-small">US dollars, before tax. Stop the monthly plan whenever you like.</p>
        </div>
        <div className="biz-lists">
          <div>
            <h3>The build includes</h3>
            <ul>
              {INCLUDED.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3>Every month includes</h3>
            <ul>
              {MONTHLY.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="biz-qa" id={FEATURES.contact ? undefined : "ask"}>
        <h2>Fair questions</h2>
        <dl>
          {QA.map(([q, a]) => (
            <div key={q}>
              <dt>{q}</dt>
              <dd>{a}</dd>
            </div>
          ))}
        </dl>
      </section>

      {FEATURES.contact ? (
        <section className="biz-ask" id="ask">
          <div>
            <h2>Tell us about your place</h2>
            <p>Describe it in a sentence or two. We&apos;ll reply by email, and nothing is charged until you&apos;ve agreed to a quote.</p>
          </div>
          {FEATURES.enquiries ? <EnquiryForm /> : <MailUs />}
        </section>
      ) : (
        <section className="biz-ask">
          <div>
            <h2>Want one for your place?</h2>
            <p>
              If we&apos;ve written to you, just reply to that email. If not, <Link href="/talking-maps/make">make a preview from your own
              places</Link> and keep the link. There&apos;s no order form on this page yet.
            </p>
          </div>
        </section>
      )}

      <footer className="biz-foot">
        <p>
          Want to see a much bigger one? We also run <Link href="/">{SITE.name}</Link>, an unofficial fan guide that works the same way.
        </p>
        <nav aria-label="Legal">
          <Link href="/talking-maps/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
      </footer>
    </div>
  );
}
