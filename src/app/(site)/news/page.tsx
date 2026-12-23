import type { Metadata } from "next";
import { DailyIntel, SectionHead } from "@/components/sections";
import AdSlot from "@/components/AdSlot";
import NewsletterForm from "@/components/NewsletterForm";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { CATEGORIES, NEWEST, NEWS } from "@/lib/data";
import { longDate, shortDate } from "@/lib/format";
import { FEATURES } from "@/lib/site";
import type { CategoryId, MapLocation } from "@/lib/types";

export const metadata: Metadata = {
  title: "GTA 6 News Today: Daily Updates",
  description: "Every day's GTA 6 news in one place: a plain-English daily brief with links to every source.",
  alternates: { canonical: "/news" },
};

/** The latest day pins were added, a few of each kind so one big batch doesn't read as a wall. */
function newFinds() {
  const { day, finds: all } = NEWEST;
  const byCat = new Map<CategoryId, typeof all>();
  for (const l of all) byCat.set(l.category, [...(byCat.get(l.category) ?? []), l]);
  // One of each kind, then a second of each, until there are twelve.
  const picks = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].flatMap((i) => [...byCat.values()].flatMap((ls) => ls.slice(i, i + 1))).slice(0, 12);
  return { day, total: all.length, picks, rest: [...byCat.values()].flat().filter((l) => !picks.includes(l)) };
}

function FindRows({ finds }: { finds: MapLocation[] }) {
  return (
    <ul>
      {finds.map((l) => (
        <li key={l.id}>
          <Link href={`/locations/${l.id}`} prefetch={false} style={{ "--cc": CATEGORIES[l.category].color } as React.CSSProperties}>
            <Icon name={l.category} size={18} />
            <span>
              <strong>{l.name}</strong>
              <small>{[CATEGORIES[l.category].label, l.place].filter(Boolean).join(" · ")}</small>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function NewsPage() {
  const fresh = newFinds();
  return (
    <div className="page page--wide">
      <SectionHead
        page
        eyebrow={`Updated ${longDate(NEWS.updatedAt)}`}
        title={
          <>
            GTA 6 news, <span className="grad-text">every day</span>
          </>
        }
        lede="We scan the major gaming outlets every morning for GTA VI stories, guides first. Headlines link straight to the original reporting."
      />
      {fresh.total > 0 && (
        <section className="new-finds" id="new-finds" aria-labelledby="new-finds-title">
          <h2 id="new-finds-title">
            New on the map <span>{shortDate(fresh.day)}</span>
          </h2>
          <FindRows finds={fresh.picks} />
          {fresh.rest.length > 0 && (
            <details>
              <summary className="text-btn">All {fresh.total} new finds</summary>
              <FindRows finds={fresh.rest} />
            </details>
          )}
        </section>
      )}
      <DailyIntel limit={60} showAll={false} />
      <div style={{ marginTop: 40 }}>
        <AdSlot variant="inline" />
      </div>
      {FEATURES.newsletter && (
        <div className="newsletter-block" style={{ marginTop: 32, maxWidth: 640 }}>
          <h3>Get it by email</h3>
          <p>The daily brief, every morning. No spam, one-click unsubscribe.</p>
          <NewsletterForm />
        </div>
      )}
    </div>
  );
}
