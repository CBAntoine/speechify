import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import AdSlot from "@/components/AdSlot";
import { Cup, DoneOf, GoalBoard, GoalGroup, GoalRow, ListTotal, MoveTicks } from "@/components/Goals";
import { Questions, type Question } from "@/components/GoalParts";
import { Icon, type IconName } from "@/components/icons";
import { locationById } from "@/lib/data";
import { longDate } from "@/lib/format";
import { CHECKLIST_PAGE, TROPHY_PAGE } from "@/lib/goals";
import { MISSABLES, MISSABLES_PAGE, missKey } from "@/lib/missables-data";
import { SITE } from "@/lib/site";
import type { Missable, Source } from "@/lib/types";
import "../goals.css";
import "./missables.css";

const { chapters, after } = MISSABLES;
const ITEMS = chapters.flatMap((c) => c.items);
const LAST = chapters.length + 1;

const TITLE = "GTA 6 Missables: Every Point of No Return by Chapter";
const DESCRIPTION = "Four story missions in GTA 6 close things for good. See what goes, what you keep and what to do first, chapter by chapter, and tick it off as you play.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: MISSABLES_PAGE },
  openGraph: { title: TITLE, description: DESCRIPTION, type: "article" },
};

const COLORS = ["#ff4f9a", "#ffb347", "#25e2d0", "#b18cff"];
const KINDS: Record<Missable["kind"], { name: string; icon: IconName; color: string }> = {
  gun: { name: "One-off gun", icon: "target", color: "#ff8f8f" },
  money: { name: "Money", icon: "money", color: "#5cffb0" },
  item: { name: "Something to pick up", icon: "collectible", color: "#ffd166" },
  job: { name: "Side job", icon: "mission", color: "#4db2ff" },
  car: { name: "Car", icon: "vehicle", color: "#c9b6ff" },
};

/** "Jason's house in Key Lento is Chapter 1, the Starlet Motel is Chapter 2, …" */
const homes = () => {
  const s = chapters.map((c) => `${c.lives} is Chapter ${c.n}`).join(", ");
  return s[0].toUpperCase() + s.slice(1);
};

const FAQ: Question[] = [
  ["Is anything missable in GTA 6?", "Nothing that counts toward 100% or a trophy. What you can lose is money, a few cars and side jobs, and one-off guns that lie around in a single mission."],
  ["How many points of no return are there?", "Four, at the end of the first four chapters: Tourist Trap, Checking Out, The Cartel Heist and Sunset. Guides don't all count the third one."],
  ["Do you lose your money after Chapter 1?", "Most of it. The cash you carry and Jason's BuckMe balance go. Up to $5,000 in Family Savings comes along to Chapter 2."],
  ["Can you replay a mission to get something you missed?", "No. There's no mission replay and no New Game Plus, so an older manual save is the only way back. The game has 15 slots."],
  ["Can you miss a trophy?", "No. Every trophy can still be earned after the story, on the same save."],
  ["How do you know which chapter you're in?", `Pause, open Progress and then Story Recap: the last tab with missions in it is your chapter. Or go by where you live. ${homes()}.`],
  ["Can you go back to Port Gellhorn after Chapter 2?", "Yes, any time. Only your room at the Starlet Motel is gone, with everything in it."],
  ["Can a car go missing for good?", "One can: the Beast Chino outside the Evergreen cabin. It shows up once you've opened the locked room there. Leave without it and it won't come back."],
];

export default function MissablesPage() {
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: TITLE,
      numberOfItems: ITEMS.length,
      itemListElement: ITEMS.map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.name, url: `${SITE.url}${MISSABLES_PAGE}#${x.id}` })),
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
        { "@type": "ListItem", position: 3, name: "Missables", item: `${SITE.url}${MISSABLES_PAGE}` },
      ],
    },
  ];

  return (
    <article className="page page--wide">
      <GoalBoard rules={{}}>
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link href="/">Map</Link> / <Link href="/guides">Guides</Link> / <span>Missables</span>
        </nav>
        <p className="eyebrow">Checked {longDate(MISSABLES.updatedAt)}</p>
        <h1 style={{ marginTop: 10 }}>What you can miss in GTA 6</h1>
        <p className="page__lede">Four story missions close things for good. Here&apos;s what goes, what you keep and what to do first. We don&apos;t say why it goes, so the story stays a surprise.</p>
        <nav className="miss-jump" aria-label="Chapters">
          {chapters.map((c) => (
            <a key={c.n} className="chip" href={`#chapter-${c.n}`}>
              Chapter {c.n}
            </a>
          ))}
          <a className="chip" href={`#chapter-${LAST}`}>
            Chapter {LAST}
          </a>
        </nav>

        <ListTotal unit="things" start="Tick off what you've done" groups={chapters.map((c, i) => ({ name: `Chapter ${c.n}`, color: COLORS[i], keys: c.items.map(missKey) }))} />

        <div className="page__grid goal-grid">
          <div>
            {chapters.map((c, i) => {
              const keys = c.items.map(missKey);
              return (
                <GoalGroup key={c.n} keys={keys} className="hub-group miss">
                  <h2 id={`chapter-${c.n}`} style={{ "--rc": COLORS[i] } as React.CSSProperties}>
                    Chapter {c.n} ends with &ldquo;{c.mission}&rdquo; <DoneOf keys={keys} />
                  </h2>
                  <p className="goal__about">{c.opens}</p>
                  <div className="miss-swap">
                    <div className="miss-goes">
                      <h3>
                        <Icon name="close" size={16} strokeWidth={2.6} /> What goes
                      </h3>
                      <ul>
                        {c.goes.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="miss-stays">
                      <h3>
                        <Icon name="check" size={16} strokeWidth={2.6} /> What you keep
                      </h3>
                      <ul>
                        {c.stays.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  {c.note && <p className="goal__about">{c.note}</p>}
                  <h3 className="miss-first">Do this first</h3>
                  <ul className="hub-list">
                    {c.items.map((x) => (
                      <Line key={x.id} item={x} />
                    ))}
                  </ul>
                  <p className="fine miss-src">
                    About this chapter: <Sources of={c.sources} />
                  </p>
                </GoalGroup>
              );
            })}
            <section className="hub-group miss">
              <h2 id={`chapter-${LAST}`}>Chapter {LAST} closes nothing</h2>
              <p className="goal__about">{after.text}</p>
            </section>
          </div>
          <aside className="page__side">
            <div className="card">
              <h2 className="card__title">The short version</h2>
              <ol className="goal-order">
                <li>Make a manual save before each of the four missions. None of them can be replayed.</li>
                <li>Put $5,000 into Family Savings before Chapter 1 ends.</li>
                <li>See a special gun during a mission? Pick it up there and then.</li>
                <li>
                  Don&apos;t worry about <Link href={TROPHY_PAGE}>trophies</Link> or <Link href={CHECKLIST_PAGE}>100%</Link>. You can do all of that after the story.
                </li>
              </ol>
              <p className="goal__meta" style={{ margin: "14px 0 8px" }}>
                A tick here counts on your map too.
              </p>
              <MoveTicks />
            </div>
            <AdSlot variant="sidebar" />
          </aside>
        </div>

        <Questions faq={FAQ} />
      </GoalBoard>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </article>
  );
}

const Sources = ({ of }: { of: Source[] }) =>
  of.map((s, i) => (
    <Fragment key={s.url}>
      {i > 0 && ", "}
      <a href={s.url} target="_blank" rel="noopener noreferrer">
        {s.label}
      </a>
    </Fragment>
  ));

function Line({ item: x }: { item: Missable }) {
  const kind = KINDS[x.kind];
  const [id, n] = (x.pin ?? x.see ?? "").split("/");
  const loc = id ? locationById(id) : undefined;
  return (
    <GoalRow id={x.id} k={missKey(x)} name={x.name} items={x.pin ? loc?.points?.length : undefined}>
      <Cup name={kind.name} color={kind.color} icon={kind.icon} />
      <div className="hub-row__text">
        <h3 className="goal__name">{x.name}</h3>
        <span className="miss-until">{x.until}</span>
        <p>{x.how}</p>
        {loc && (
          <span className="miss-links">
            <Link href={`/?loc=${id}${n === undefined ? "" : `&spot=${n}`}#map`} prefetch={false}>
              Show on the map
            </Link>
            <Link href={`/locations/${id}`} prefetch={false}>
              Full guide
            </Link>
          </span>
        )}
        <span className="hub-row__meta">
          {x.confidence !== "confirmed" && "Guides disagree on this one. "}
          From{" "}
          <Sources of={x.sources} />
        </span>
      </div>
    </GoalRow>
  );
}
