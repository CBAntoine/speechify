import MapExplorer from "@/components/map/MapExplorer";
import NewsTicker from "@/components/NewsTicker";
import AdSlot from "@/components/AdSlot";
import NewsletterForm from "@/components/NewsletterForm";
import GuideAutoOpen from "@/components/GuideAutoOpen";
import {
  CrewPassCard,
  DailyIntel,
  Faq,
  GearGrid,
  HowItWorks,
  RealLifeBand,
  SectionHead,
  TipsGrid,
} from "@/components/sections";
import { BASICS_PAGE } from "@/lib/basics.ts";
import { STATS } from "@/lib/data";
import { hubFinds, liveHubs } from "@/lib/hubs";
import { CREW_PASS, FEATURES, SITE } from "@/lib/site";
import { Icon } from "@/components/icons";
import Link from "next/link";

export default function Home() {
  return (
    <>
      <MapExplorer variant="home" ticker={<NewsTicker className="explorer__ticker" />} />
      <a href="#intel-title" className="scroll-cue">
        News, tips &amp; more <Icon name="chevronDown" size={16} />
      </a>
      <GuideAutoOpen />

      <nav className="stats-bar" aria-label="Guides">
        {liveHubs()
          .slice(0, 8)
          .map((h) => (
            <Link key={h.slug} href={`/${h.slug}`}>
              <strong>{hubFinds(h).length}</strong>
              <span>{h.nav}</span>
            </Link>
          ))}
      </nav>

      <section className="section" aria-labelledby="intel-title">
        <SectionHead
          id="intel-title"
          eyebrow="Daily intel"
          title={
            <>
              Today in <span className="grad-text">Leonida</span>
            </>
          }
          lede="The day's GTA VI news in one place, new guides and discoveries first. Refreshed automatically every day."
        />
        <DailyIntel limit={6} />
      </section>

      <div className="section section--tight">
        <AdSlot variant="inline" />
      </div>

      <section className="section" aria-labelledby="how-title">
        <SectionHead
          id="how-title"
          eyebrow={`Meet ${SITE.guideName}`}
          title={
            <>
              A guide you can <span className="grad-text">talk to</span>
            </>
          }
          lede={`Ask ${SITE.guideName} anything about the map, out loud or by typing. It answers straight away and flies you there. Free, no account.`}
        />
        <HowItWorks />
      </section>

      <section className="section" aria-labelledby="tips-title">
        <SectionHead
          id="tips-title"
          eyebrow="Tips & tricks"
          title={
            <>
              Play smarter <span className="grad-text">from hour one</span>
            </>
          }
          lede="Hands-on tips verified by outlets that have played the game, plus our own clearly labelled inferences."
        />
        <TipsGrid limit={9} />
        <p className="center">
          <Link className="btn btn--ghost" href="/tips">
            All {STATS.tips} tips
          </Link>
        </p>
      </section>

      <section className="section" aria-labelledby="real-title">
        <SectionHead
          id="real-title"
          eyebrow="Real life"
          title={
            <>
              Leonida is <span className="grad-text">real</span>
            </>
          }
          lede="The bar, the hotels and the bridges are all in Florida under other names. We matched them and pinned the exact spots, so you can go and see for yourself."
        />
        <RealLifeBand />
      </section>

      <section className="section" aria-labelledby="gear-title">
        <SectionHead
          id="gear-title"
          eyebrow="Gear up"
          title="Kit for the trip to Leonida"
          lede="The game's install is huge and Vice City deserves good audio. A few things worth having."
        />
        <GearGrid />
      </section>

      <section className="section section--split" aria-labelledby="crew-title">
        <div>
          <SectionHead
            id="crew-title"
            eyebrow={CREW_PASS.name}
            title={
              <>
                Free map. <span className="grad-text">Optional extras.</span>
              </>
            }
            lede={`Every pin, code and guide on ${SITE.name} is free and stays free. ${CREW_PASS.name} is one payment for people who want the extras, and it keeps the lights on.`}
          />
          {FEATURES.newsletter && (
            <div className="newsletter-block">
              <h3>Prefer email?</h3>
              <p>Get the daily Leonida brief: new secrets, verified tips and the day&apos;s news.</p>
              <NewsletterForm />
            </div>
          )}
        </div>
        <CrewPassCard />
      </section>

      <section className="section" aria-labelledby="faq-title">
        <SectionHead id="faq-title" eyebrow="FAQ" title="Straight answers" />
        <Faq />
        <p className="center">
          <Link className="btn btn--ghost" href={BASICS_PAGE}>
            Quick answers about the game itself
          </Link>
        </p>
      </section>
    </>
  );
}
