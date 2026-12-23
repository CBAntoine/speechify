import type { Metadata } from "next";
import Link from "next/link";
import AdSlot from "@/components/AdSlot";
import { SectionHead } from "@/components/sections";
import { Icon } from "@/components/icons";
import { LOCATIONS, REGIONS, STATS } from "@/lib/data";
import { BASICS, BASICS_PAGE } from "@/lib/basics-data";
import { CHECKLIST_PAGE, GOALS, TROPHY_PAGE } from "@/lib/goals";
import { MISSABLES, MISSABLES_PAGE } from "@/lib/missables-data";
import { hubColor, hubFinds, hubLede, liveHubs } from "@/lib/hubs";
import { AREA_PAGES, GAME_STREETS, KIND_PAGES, NAMED_COUNT, PLACES_PAGE, STREETS_PAGE } from "@/lib/place-pages";
import { REAL_PAGE, REAL_PLACES } from "@/lib/real-life";

export const metadata: Metadata = {
  title: "GTA 6 Guides: Secrets, Codes and Every Location",
  description: `Every GTA 6 guide on one page: safe codes, secret missions, Easter eggs, animals, rare cars and more. ${STATS.total} finds, all sourced and mapped.`,
  alternates: { canonical: "/guides" },
};

export default function GuidesPage() {
  return (
    <div className="page page--wide">
      <SectionHead
        page
        eyebrow={`${STATS.total} finds, all sourced`}
        title={
          <>
            GTA 6 <span className="grad-text">guides</span>
          </>
        }
        lede="Pick what you're after. Every guide doubles as a checklist, and what you tick off shows up on the map."
      />
      <div className="guide-grid">
        {liveHubs().map((h) => (
          <Link key={h.slug} href={`/${h.slug}`} className="guide-card" style={{ "--cc": hubColor(h) } as React.CSSProperties}>
            <Icon name={h.category} size={24} />
            <strong>{h.nav}</strong>
            <span>{hubLede(h)}</span>
            <b>{hubFinds(h).length}</b>
          </Link>
        ))}
        <Link href={CHECKLIST_PAGE} className="guide-card" style={{ "--cc": "#5cffb0" } as React.CSSProperties}>
          <Icon name="list" size={24} />
          <strong>100% checklist</strong>
          <span>Everything the game counts toward 100%, what each thing is worth and your own running total.</span>
          <b>{GOALS.completion.length}</b>
        </Link>
        <Link href={TROPHY_PAGE} className="guide-card" style={{ "--cc": "#ffd166" } as React.CSSProperties}>
          <Icon name="trophy" size={24} />
          <strong>Trophies and achievements</strong>
          <span>How to get every one, sorted by what comes on its own and what needs a special trip.</span>
          <b>{GOALS.trophies.length}</b>
        </Link>
        <Link href={MISSABLES_PAGE} className="guide-card" style={{ "--cc": "#ff8f8f" } as React.CSSProperties}>
          <Icon name="clock" size={24} />
          <strong>What you can miss</strong>
          <span>The four story missions that close things for good, and what to do before each one.</span>
          <b>{MISSABLES.chapters.reduce((n, c) => n + c.items.length, 0)}</b>
        </Link>
        <Link href={REAL_PAGE} className="guide-card" style={{ "--cc": "#ffffff" } as React.CSSProperties}>
          <Icon name="camera" size={24} />
          <strong>Real-life locations</strong>
          <span>The real Florida places behind the game&apos;s, with exact pins and how to visit.</span>
          <b>{REAL_PLACES.length}</b>
        </Link>
        <Link href={PLACES_PAGE} className="guide-card" style={{ "--cc": "#ff8a5c" } as React.CSSProperties}>
          <Icon name="map" size={24} />
          <strong>Shops and buildings</strong>
          <span>
            Every shop, bar, hotel and building with a name, by kind and by district: {KIND_PAGES.length} kinds of place in {AREA_PAGES.length} districts and towns.
          </span>
          <b>{NAMED_COUNT.toLocaleString("en-US")}</b>
        </Link>
        <Link href={STREETS_PAGE} className="guide-card" style={{ "--cc": "#5fe0a5" } as React.CSSProperties}>
          <Icon name="route" size={24} />
          <strong>Street names</strong>
          <span>Every street we know a name for, by town, and the real Florida roads behind them.</span>
          <b>{GAME_STREETS.length}</b>
        </Link>
        <Link href={BASICS_PAGE} className="guide-card" style={{ "--cc": "#c9b6ff" } as React.CSSProperties}>
          <Icon name="news" size={24} />
          <strong>Quick answers</strong>
          <span>How to save, heal, make money or keep a car, how long it is, PC, Online and what else people ask.</span>
          <b>{BASICS.items.length}</b>
        </Link>
      </div>
      <h2 className="guide-head">By region</h2>
      <div className="guide-grid">
        {REGIONS.map((r) => (
          <Link key={r.id} href={`/regions/${r.id}`} className="guide-card" style={{ "--cc": r.color } as React.CSSProperties}>
            <strong>{r.full}</strong>
            <span>{r.tagline}</span>
            <b>{LOCATIONS.filter((l) => l.region === r.id).length}</b>
          </Link>
        ))}
      </div>
      <div style={{ marginTop: 40 }}>
        <AdSlot variant="inline" promo={1} />
      </div>
    </div>
  );
}
