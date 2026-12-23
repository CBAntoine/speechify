import type { Metadata } from "next";
import Link from "next/link";
import ContactForm from "@/components/ContactForm";
import { CONFIDENCE } from "@/lib/data";
import { GAZETTEER } from "@/lib/gazetteer-data";
import { mailLink } from "@/lib/mail";
import { FEATURES, PUBLIC_CONFIG, SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "How we verify",
  description: `How ${SITE.name} sources, labels and verifies every GTA VI secret, tip and news story.`,
  alternates: { canonical: "/about" },
};

export default function About() {
  const exact = GAZETTEER.places.filter((p) => p.exact).length;
  return (
    <article className="page">
      <p className="eyebrow">About</p>
      <h1 style={{ marginTop: 10 }}>How we verify</h1>
      <div className="prose" style={{ marginTop: 24 }}>
        <p>
          {SITE.name} is an independent fan guide to Grand Theft Auto VI. We built it around one rule:{" "}
          <strong>never present a guess as a fact.</strong> Every pin and tip carries one of three labels:
        </p>
        <ul>
          {(Object.keys(CONFIDENCE) as (keyof typeof CONFIDENCE)[]).map((c) => (
            <li key={c}>
              <strong>{CONFIDENCE[c].label}:</strong> {CONFIDENCE[c].help}
            </li>
          ))}
        </ul>
        <p>
          The write-ups are ours, in our own words. The guides and reports we checked them against are linked on every pin, with the
          date, so you can judge for yourself. When two sources disagree, we say so.
        </p>
        <h2>The map</h2>
        <p>
          Leonida parodies Florida, so our map is real-world Florida standing in for it: Natural Earth and seafloor data for
          the state view, then every street, building and shop from OpenStreetMap as you zoom in. It is not Rockstar&apos;s map,
          and the in-game layout differs. In-game place names sit near their real-world counterparts, and a shaded circle around a
          pin is the area to look in, not an exact spot. The directions in each write-up are the part to follow in the game.
        </p>
        <h2 id="places">Shops, buildings and street names</h2>
        <p>
          The {GAZETTEER.places.length.toLocaleString("en-US")} shops, bars, hotels, buildings and streets with a name in the game come from the landmark list at{" "}
          <a href={GAZETTEER.source.url} target="_blank" rel="noopener">
            {GAZETTEER.source.name}
          </a>
          , put together by its community and shared under{" "}
          <a href={GAZETTEER.source.licenceUrl} target="_blank" rel="noopener license">
            {GAZETTEER.source.licence}
          </a>
          . We changed it: we sorted the places into kinds, left out private addresses and worked out our own pins. {exact.toLocaleString("en-US")} pins are at the real building the game copied. The rest are
          estimates from the places around them, and their popups say so. They&apos;re names, not secrets, so they don&apos;t count toward the finds.
        </p>
        <h2>The voice guide</h2>
        <p>
          {SITE.guideName} answers only from the pins, tips, quick answers and news on this site, and says so when something isn&apos;t charted yet.
          The everyday version runs in your browser. The optional live chat uses a conversational voice AI, which can still make
          mistakes, so check the sources linked on every pin.
        </p>
        <h2>Daily updates</h2>
        <p>
          Every day an automated job collects GTA VI headlines from major gaming outlets, removes duplicates and off-topic
          stories, and drafts a short brief with links to the original reporting.
          {FEATURES.submissions ? " Finds sent in by players are checked by a person before they appear on the map." : ""}
        </p>
        <h2>Who pays for this</h2>
        <p>
          Nobody pays us to put a pin on the map or to change a label. The site is meant to be paid for by the optional{" "}
          <Link href="/crew-pass">Crew Pass</Link>, by clearly labelled ads and shop links, and by building the same kind of{" "}
          <Link href="/talking-maps">talking map for real places</Link>.
        </p>
        <h2 id="contact">Corrections and questions</h2>
        {FEATURES.submissions && (
          <p>
            Spotted something wrong, or found something new? Use <Link href="/#map">Pin a find</Link> on the map to send it with a source.
          </p>
        )}
        {FEATURES.enquiries ? (
          <ContactForm />
        ) : FEATURES.contact ? (
          <p>
            Write to <a href={mailLink(PUBLIC_CONFIG.contactEmail, `About ${SITE.name}`)}>{PUBLIC_CONFIG.contactEmail}</a>. For a correction, add a link to
            your source.
          </p>
        ) : (
          !FEATURES.submissions && (
            <p>A contact form is on its way. Until then, every pin links to the sources it was checked against, so you can check us.</p>
          )
        )}
        <p className="fine">{SITE.disclaimer}</p>
      </div>
    </article>
  );
}
