import Link from "next/link";
import { CONFIDENCE, GEAR, NEWS, TIPS, TIP_TOPICS, latestNews, locationById } from "@/lib/data";
import { hostOf, longDate, relativeDay } from "@/lib/format";
import { CREW_PASS, FEATURES, FREE_HUNT_STOPS, LIVE_CHAT_MINUTES, PUBLIC_CONFIG, SITE, shopLink } from "@/lib/site";
import { REAL_PAGE, REAL_PLACES, realById } from "@/lib/real-life";
import { crewConfigured } from "@/lib/server/crew";
import type { Tip } from "@/lib/types";
import { ConfidenceBadge } from "./Badges";
import { Icon } from "./icons";

/** `page`: this is the page's own heading, not one of its sections. */
export function SectionHead({ eyebrow, title, lede, id, page }: { eyebrow: string; title: React.ReactNode; lede?: string; id?: string; page?: boolean }) {
  const H = page ? "h1" : "h2";
  return (
    <header className="section__head">
      <p className="eyebrow">{eyebrow}</p>
      <H className="section__title" id={id}>
        {title}
      </H>
      {lede && <p className="section__lede">{lede}</p>}
    </header>
  );
}

export function DailyIntel({ limit = 6, showAll = true }: { limit?: number; showAll?: boolean }) {
  const brief = NEWS.brief;
  const items = latestNews(limit);
  return (
    <div className="intel">
      {brief && (
        <article className="brief">
          <p className="eyebrow">
            <span className="live-dot" aria-hidden="true" /> Daily brief · {longDate(brief.date)}
          </p>
          <h3 className="brief__headline">{brief.headline}</h3>
          <ul className="brief__list">
            {brief.bullets.map((b, i) => (
              <li key={i}>
                {b.text}{" "}
                {b.url && (
                  <a href={b.url} target="_blank" rel="noopener noreferrer" className="brief__src">
                    {hostOf(b.url)}
                  </a>
                )}
              </li>
            ))}
          </ul>
          <p className="brief__foot">
            Updated automatically every morning. Every line links to the original story.
            {brief.model === "ai" ? " Summaries drafted by AI from those stories." : ""}
          </p>
        </article>
      )}
      <div className="news-grid">
        {items.map((n) => (
          <a key={n.id} className="news-card" href={n.url} target="_blank" rel="noopener noreferrer">
            <span className="news-card__meta">
              <span className="news-card__src">{n.source}</span>
              <span>{relativeDay(n.publishedAt)}</span>
            </span>
            <span className="news-card__title">{n.title}</span>
            {n.summary && <span className="news-card__sum">{n.summary}</span>}
            <span className="news-card__tags">
              {n.tags.slice(0, 2).map((t) => (
                <span key={t} className="tag">
                  {t}
                </span>
              ))}
              <Icon name="external" size={14} className="news-card__ext" />
            </span>
          </a>
        ))}
      </div>
      {showAll && (
        <p className="center">
          <Link className="btn btn--ghost" href="/news">
            All intel <Icon name="news" size={16} />
          </Link>
        </p>
      )}
    </div>
  );
}

export function TipCard({ tip }: { tip: Tip }) {
  const loc = tip.locationId ? locationById(tip.locationId) : undefined;
  return (
    <article className={`tip-card tip-card--${tip.confidence}`}>
      <header className="tip-card__head">
        <span className="tag">{TIP_TOPICS[tip.topic]}</span>
        <ConfidenceBadge value={tip.confidence} />
      </header>
      <h3 className="tip-card__title">{tip.title}</h3>
      <p className="tip-card__body">{tip.body}</p>
      <footer className="tip-card__foot">
        {loc && (
          <Link href={`/?loc=${loc.id}#map`} className="text-btn">
            <Icon name="map" size={14} /> On the map
          </Link>
        )}
        {tip.sources[0] ? (
          <a href={tip.sources[0].url} target="_blank" rel="noopener noreferrer" className="tip-card__src">
            {hostOf(tip.sources[0].url)}
          </a>
        ) : (
          <span className="tip-card__src">Our inference</span>
        )}
      </footer>
    </article>
  );
}

export function TipsGrid({ limit }: { limit?: number }) {
  const rank = { confirmed: 0, reported: 1, theory: 2 } as const;
  const tips = [...TIPS].sort((a, b) => rank[a.confidence] - rank[b.confidence]).slice(0, limit ?? TIPS.length);
  return (
    <>
      <div className="legend">
        {(Object.keys(CONFIDENCE) as (keyof typeof CONFIDENCE)[]).map((c) => (
          <span key={c} className="legend__item">
            <ConfidenceBadge value={c} /> {CONFIDENCE[c].help}
          </span>
        ))}
      </div>
      <div className="tips-grid">
        {tips.map((t) => (
          <TipCard key={t.id} tip={t} />
        ))}
      </div>
    </>
  );
}

export function HowItWorks() {
  const steps = [
    {
      icon: "mic" as const,
      title: "Ask out loud",
      body: `"Where's the nearest safe?" "How do I start the alien quest?" ${SITE.guideName} understands normal speech, or you can type.`,
    },
    {
      icon: "map" as const,
      title: "Watch the map move",
      body: `${SITE.guideName} flies you there, reads out the code or the steps, and draws the route. Say "found it" and it ticks the secret off.`,
    },
    {
      icon: "check" as const,
      title: "Trust, but verify",
      body: "Every pin is labelled Confirmed, Reported or Theory and links its sources. No made-up secrets.",
    },
  ];
  return (
    <div className="how-grid">
      {steps.map((s, i) => (
        <article key={s.title} className="how-card">
          <span className="how-card__num">0{i + 1}</span>
          <Icon name={s.icon} size={26} />
          <h3>{s.title}</h3>
          <p>{s.body}</p>
        </article>
      ))}
    </div>
  );
}

/** Four of the pairs people recognise at once. */
const REAL_PICKS = ["clevelander", "caribbean-club", "w-south-beach", "silver-springs-state-park"];
export function RealLifeBand() {
  return (
    <>
      <ul className="real-band">
        {REAL_PICKS.map((id) => {
          const p = realById(id)!;
          return (
            <li key={id}>
              <Link href={`${REAL_PAGE}#${id}`}>
                <span className="real-band__game">
                  <small>In the game</small> {p.inGame}
                </span>
                <span className="real-band__real">
                  <small>In real life</small> {p.real}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="center">
        <Link className="btn btn--ghost" href={REAL_PAGE}>
          All {REAL_PLACES.length} real places
        </Link>
      </p>
    </>
  );
}

export function GearGrid() {
  return (
    <>
      <div className="gear-grid">
        {GEAR.map((g) => {
          const { href, paid } = shopLink(g.store ?? "amazon", g.query);
          return (
            <a key={g.id} className="gear-card" href={href} target="_blank" rel={`${paid ? "sponsored " : ""}noopener noreferrer`}>
              {g.badge && <span className="tag">{g.badge}</span>}
              <strong>{g.name}</strong>
              <span>{g.blurb}</span>
              <span className="gear-card__cta">
                {g.store === "ebay" ? "See it on eBay" : "Check price"} <Icon name="external" size={14} />
              </span>
            </a>
          );
        })}
      </div>
      <p className="fine center">
        {PUBLIC_CONFIG.amazonTag && `As an Amazon Associate ${SITE.name} earns from qualifying purchases. `}
        {PUBLIC_CONFIG.ebayCampaign && "We earn a commission if you buy through the eBay links, at no extra cost to you. "}
        {!PUBLIC_CONFIG.amazonTag && !PUBLIC_CONFIG.ebayCampaign && "Links go to Amazon and eBay searches, and we don't earn anything from them. "}
        Prices and availability change, so check before you buy.
      </p>
    </>
  );
}

/** Only things that exist today. */
export const CREW_PERKS = [
  `${CREW_PASS.liveChats} live voice chats with ${SITE.guideName}, up to ${LIVE_CHAT_MINUTES} minutes each`,
  "No ads or promos, on up to 5 of your devices",
  `Hunts of up to ${CREW_PASS.huntStops} stops on one route (${FREE_HUNT_STOPS} without)`,
  "Extra map looks: Blueprint, Heatwave and Noir",
];

export function CrewPassCard({ compact = false }: { compact?: boolean }) {
  const open = crewConfigured();
  return (
    <div className={`crew-card ${compact ? "crew-card--compact" : ""}`}>
      <div className="crew-card__glow" aria-hidden="true" />
      <p className="eyebrow">
        <Icon name="crown" size={14} /> {CREW_PASS.name}
      </p>
      <h3 className="crew-card__price">
        {CREW_PASS.price}
        <small>once</small>
      </h3>
      <ul className="crew-card__perks">
        {CREW_PERKS.map((p) => (
          <li key={p}>
            <Icon name="check" size={16} strokeWidth={2.2} /> {p}
          </li>
        ))}
      </ul>
      {open ? (
        <form action="/api/crew-pass/checkout" method="post">
          <button type="submit" className="btn btn--sunset btn--block">
            Get {CREW_PASS.name}
          </button>
        </form>
      ) : (
        <span className="btn btn--ghost btn--block is-disabled" aria-disabled="true">
          Not on sale yet
        </span>
      )}
      <p className="fine">
        {open
          ? "One payment, no subscription. Every pin, code and tip stays free for everyone. Secure checkout by Stripe."
          : "Until it opens, longer hunts and the extra map looks are free for everyone. Every pin, code and tip stays free for good."}
      </p>
      {!compact && open && (
        <p className="fine">
          Bought it on another device? <Link href="/crew-pass#restore">Unlock this one</Link>.
        </p>
      )}
    </div>
  );
}

export function Faq() {
  const qa: [string, string][] = [
    [
      "Is this the official GTA VI map?",
      `No. ${SITE.name} is an independent fan guide. The map is real-world Florida, street by street from OpenStreetMap, standing in for Leonida. We never copy Rockstar's in-game map, so pin positions are approximate until the community charts exact spots.`,
    ],
    [
      "How do you know a secret is real?",
      "Every pin carries a label. Confirmed means verified in-game by a reputable outlet or official source. Reported means players or guides claim it and we're checking. Theory is our inference about where to look. Sources are linked on every pin.",
    ],
    [
      `What can ${SITE.guideName} do?`,
      `Ask out loud or type: where something is, what a safe code is, how to start a secret mission, what's new today. ${SITE.guideName} answers and flies the map there. It can plan a hunt, draw a route and tick off what you've found. It only uses the pins and sources on this site, so if something isn't charted yet, it says so.`,
    ],
    [
      "How often is it updated?",
      `The news refreshes automatically every morning. New pins go live as soon as we've checked them${FEATURES.submissions ? ", including ones players send in" : ""}.`,
    ],
    [
      "Is it free?",
      `Yes. Every pin, safe code, tip and guide is free, and so is talking to ${SITE.guideName}, as often as you like. The optional ${CREW_PASS.name} (${CREW_PASS.price}, one payment) removes ads and adds extras like live voice chats and longer hunts.`,
    ],
    [
      "Is my progress saved?",
      "Yes, in your browser, with no account. To carry it to another phone or computer, copy your progress link from the map and open it there.",
    ],
    ["Does it spoil the story?", "Story-related pins are marked as spoilers and stay blurred until you tap to reveal."],
  ];
  return (
    <div className="faq">
      {qa.map(([q, a]) => (
        <details key={q} className="faq__item">
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
  );
}
