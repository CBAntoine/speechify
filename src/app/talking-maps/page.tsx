import type { Metadata } from "next";
import Link from "next/link";
import "@fontsource-variable/bricolage-grotesque";
import "./biz.css";
import EnquiryForm from "@/components/tour/EnquiryForm";
import TourDemo from "@/components/tour/TourDemo";
import { FEATURES, SITE, TALKING_MAPS } from "@/lib/site";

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
  `Up to ${TALKING_MAPS.places} of your places, in your own words`,
  "A guide that listens and answers out loud in the browser",
  "Walking routes between places, and walks planned to fit the time people have",
  "Your name, colours and logo",
  "A page to link to or print as a QR code, and a version that sits inside your own website",
];
const MONTHLY = ["Hosting and upkeep", "Changes to places, hours and wording"];

const QA: [string, string][] = [
  ["Does it make things up?", "No. It answers from the list of places you approve. When something isn't on the list, it says so."],
  ["Do visitors need an app?", "No. It opens in the browser from a link or a QR code. Asking out loud works in Chrome, Edge and Safari; in any browser, people can type."],
  [
    "Can it hold a longer conversation?",
    "Yes, as an extra. The guide in the demo runs on the visitor's own phone and costs nothing per question. A full conversational voice is charged by the minute, and you set the monthly limit.",
  ],
  [
    "What does it work with?",
    "Anywhere with places people need to find: walking tours, festivals, old towns, campuses, resorts, zoos, cemeteries, trade shows.",
  ],
];

export default function TalkingMaps() {
  return (
    <div className="biz">
      <header className="biz-top">
        <Link href="/talking-maps" className="biz-brand">
          <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
            <path d="M13 2C7.5 2 3 6.2 3 11.6 3 18.6 13 24.5 13 24.5s10-5.9 10-12.9C23 6.2 18.5 2 13 2z" fill="#ffd23f" />
            <path d="M8.6 12.6v-2M13 14.8V8.2M17.4 12.6v-2" stroke="#0b3b43" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          {TALKING_MAPS.name}
        </Link>
        <nav aria-label="Page">
          <a href="#price">Price</a>
          <a href="#ask">{FEATURES.enquiries ? "Get one" : "Questions"}</a>
        </nav>
      </header>

      <section className="biz-hero">
        <h1>{TITLE}</h1>
        <p>
          Someone stands on a corner and says &ldquo;where can we eat near here?&rdquo; The map answers, flies to the spot and draws
          the walk. This one knows 16 places in South Beach. Yours would know your places.
        </p>
      </section>

      <TourDemo />
      <p className="biz-note">
        Demo built from public OpenStreetMap data. The places shown aren&apos;t customers and haven&apos;t endorsed this. Check opening
        times before you go.
      </p>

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

      <section className="biz-qa" id={FEATURES.enquiries ? undefined : "ask"}>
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

      {FEATURES.enquiries ? (
        <section className="biz-ask" id="ask">
          <div>
            <h2>Tell us about your place</h2>
            <p>Describe it in a sentence or two. We&apos;ll reply by email, and nothing is charged until you&apos;ve agreed to a quote.</p>
          </div>
          <EnquiryForm />
        </section>
      ) : (
        <section className="biz-ask">
          <div>
            <h2>We&apos;re not taking orders just yet</h2>
            <p>The demo above is live, so have a play. A contact form opens here as soon as we&apos;re ready to build the first ones.</p>
          </div>
        </section>
      )}

      <footer className="biz-foot">
        <p>
          Want to see a much bigger one? We also run <Link href="/">{SITE.name}</Link>, an unofficial fan guide that works the same way.
        </p>
        <nav aria-label="Legal">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
      </footer>
    </div>
  );
}
