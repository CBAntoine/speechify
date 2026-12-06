import type { Metadata } from "next";
import Link from "next/link";
import { AdStudio } from "@/components/ads/AdStudio";
import { MotionAdBuilder } from "@/components/motion/MotionAdBuilder";
import { VideoAdBuilder } from "@/components/video/VideoAdBuilder";
import { PageHead } from "@/components/ui";
import { integrations } from "@/lib/config";
import { NICHES } from "@/lib/niches";
import { readDb } from "@/lib/store";
import { aiStatus } from "@/lib/brain";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ads" };

export default async function AdsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const db = await readDb();
  // A business saved from Google without a name has nothing to make an ad from until it's named.
  const named = db.leads.filter((l) => l.stage !== "lost" && !l.unnamed);
  const mode = one(sp.mode) === "video" ? "video" : one(sp.mode) === "motion" ? "motion" : "campaign";
  const lead = one(sp.lead);
  const q = (extra: string) => {
    const p = new URLSearchParams();
    if (extra) p.set("mode", extra);
    if (lead) p.set("lead", lead);
    const s = p.toString();
    return s ? `/ads?${s}` : "/ads";
  };
  return (
    <div className="page wide">
      <PageHead title="Ads" sub="Make a campaign, a video ad or a motion ad for any business, from what's on its website." />
      <nav className="seg" aria-label="What to make" style={{ marginBottom: 16 }}>
        <Link href={q("")} aria-current={mode === "campaign" ? "page" : undefined}>
          Ad campaign
        </Link>
        <Link href={q("video")} aria-current={mode === "video" ? "page" : undefined}>
          Video ad
        </Link>
        <Link href={q("motion")} aria-current={mode === "motion" ? "page" : undefined}>
          Motion ad
        </Link>
      </nav>
      {mode === "motion" ? (
        <MotionAdBuilder
          key={lead ?? "motion"}
          leads={named.map((l) => ({ id: l.id, name: l.name, niche: l.niche, city: l.city, website: l.website, phone: l.phone }))}
          initialLeadId={lead}
        />
      ) : mode === "video" ? (
        <VideoAdBuilder
          key={lead ?? "video"}
          leads={named.map((l) => ({ id: l.id, name: l.name, niche: l.niche, city: l.city, website: l.website, email: l.email }))}
          initialLeadId={lead}
          agency={db.profile.agencyName}
        />
      ) : (
      <AdStudio
        key={[one(sp.campaign), one(sp.lead), one(sp.business)].join("|")}
        leads={named.map((l) => ({ id: l.id, name: l.name, niche: l.niche, city: l.city, website: l.website }))}
        niches={NICHES.map((n) => ({ id: n.id, label: n.label, offers: n.offers, booking: n.booking }))}
        campaigns={db.campaigns}
        initial={{
          leadId: one(sp.lead),
          business: one(sp.business),
          niche: one(sp.niche),
          location: one(sp.location),
          website: one(sp.website),
          campaignId: one(sp.campaign),
        }}
        ai={await aiStatus()}
        elevenlabs={integrations().elevenlabs}
      />
      )}
    </div>
  );
}
