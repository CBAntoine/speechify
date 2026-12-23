import type { Metadata } from "next";
import Link from "next/link";
import AdSlot from "@/components/AdSlot";
import { Cup, DoneOf, GoalBoard, GoalGroup, GoalRow, MoveTicks, TickedOnMap, TrophyTotal } from "@/components/Goals";
import { GoalLinks, ListSources, Questions, type Question } from "@/components/GoalParts";
import { Icon } from "@/components/icons";
import { longDate } from "@/lib/format";
import { midSentence, trophyKey } from "@/lib/goal-logic";
import { CHECKLIST_PAGE, GOALS, RULES, TIERS, TROPHY_GROUPS, TROPHY_PAGE } from "@/lib/goals";
import { MISSABLES_PAGE } from "@/lib/missables.ts";
import { SITE } from "@/lib/site";
import type { Trophy } from "@/lib/types";
import "../goals.css";

const LIST = GOALS.trophies;
const TITLE = `GTA 6 Trophy Guide: All ${LIST.length} Trophies and Achievements`;
const DESCRIPTION = `How to get all ${LIST.length} GTA 6 trophies and Xbox achievements: what comes with the story, what 100% brings along and what needs a special trip. Tick them off as you go.`;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: TROPHY_PAGE },
  openGraph: { title: TITLE, description: DESCRIPTION, type: "article" },
};

const FAQ: Question[] = [
  ["How long does the platinum take?", "Around 200 hours. PowerPyx splits it into 60 to 80 for the story and what you do along the way, 100 for the 100% checklist and 10 for the rest."],
  ["Can you miss a trophy?", "No. Every one of them can still be earned after the story, on the same save."],
  ["Which trophy is the hardest?", "A Long Road, for 100% completion. It's long more than hard: PowerPyx rates the whole set 4 out of 10."],
  ["Do cheats turn trophies off?", "Yes, and you can't save either. Keep cheats out of the game you want trophies in."],
  ["Do you need to play online?", "No. They're all in the single-player game, and there are none for extra content yet."],
  ["Is it the same list on Xbox?", "Yes. The same goals are achievements there, 1,000 G in all. The platinum becomes an achievement worth no points."],
  [
    "Can an achievement get me suspended on Xbox?",
    "It did happen. The Chapter 2 achievement has a swear word in its name, Xbox shares achievements to your feed by itself, and some players were reported and suspended for two days. On December 14 Microsoft called that a mistake and said it's lifting them. To stay clear of it, press the Xbox button and go to Profile & System, Settings, Preferences, Activity Feed to turn sharing off before you finish the chapter.",
    { id: "xbox-suspensions", source: { label: "VGC has the details.", url: "https://www.videogameschronicle.com/news/xbox-says-players-are-being-incorrectly-suspended-after-earning-gta-6-achievement-with-swearing-in-its-title/" } },
  ],
];

export default function TrophiesPage() {
  const tiers = (["platinum", "gold", "silver", "bronze"] as const).map((t) => ({ ...TIERS[t], trophies: LIST.filter((x) => x.tier === t).map(({ id, g }) => ({ id, g })) }));
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: TITLE,
      numberOfItems: LIST.length,
      itemListElement: LIST.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.name, url: `${SITE.url}${TROPHY_PAGE}#${t.id}` })),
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
        { "@type": "ListItem", position: 3, name: "Trophies", item: `${SITE.url}${TROPHY_PAGE}` },
      ],
    },
  ];

  return (
    <article className="page page--wide">
      <GoalBoard rules={RULES}>
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link href="/">Map</Link> / <Link href="/guides">Guides</Link> / <span>Trophies</span>
        </nav>
        <p className="eyebrow">Checked {longDate(GOALS.updatedAt)}</p>
        <h1 style={{ marginTop: 10 }}>GTA 6 trophies and achievements</h1>
        <p className="page__lede">
          All {LIST.length}, sorted by how you get them: what comes with the story, what 100% brings along and what needs a special trip.
        </p>
        <div className="hub-actions">
          <Link className="btn btn--sunset" href="/#map">
            <Icon name="map" size={18} /> Open the map
          </Link>
          <Link className="btn btn--ghost" href={CHECKLIST_PAGE}>
            <Icon name="list" size={18} /> The 100% checklist
          </Link>
        </div>

        <TrophyTotal tiers={tiers} />

        <div className="page__grid goal-grid">
          <div>
            <div className="prose">
              <p>
                On PlayStation that&apos;s {tiers.map((t) => `${t.trophies.length} ${t.name.toLowerCase()}`).join(", ").replace(/, ([^,]*)$/, " and $1")}. On Xbox the same list is worth{" "}
                {LIST.reduce((n, t) => n + t.g, 0).toLocaleString("en-US")} G. None of them can be missed, and one playthrough is enough.
              </p>
            </div>
            {TROPHY_GROUPS.map((g) => {
              const list = LIST.filter((t) => t.kind === g.id);
              const keys = list.map((t) => trophyKey(t.id));
              const lines = (
                <ul className="hub-list">
                  {list.map((t) => (
                    <Line key={t.id} trophy={t} />
                  ))}
                </ul>
              );
              return (
                <GoalGroup key={g.id} keys={keys} className="hub-group">
                  <h2 style={{ "--rc": g.color } as React.CSSProperties}>
                    {g.name} <DoneOf keys={keys} />
                  </h2>
                  {g.about && <p className="goal__about">{g.about}</p>}
                  {g.id === "story" ? (
                    <details className="goal-shut">
                      <summary>Show the {list.length} story trophies</summary>
                      {lines}
                    </details>
                  ) : (
                    lines
                  )}
                </GoalGroup>
              );
            })}
          </div>
          <aside className="page__side">
            <div className="card">
              <h2 className="card__title">A good order</h2>
              <ol className="goal-order">
                <li>Play the story. Take optional missions when they turn up, and scan cars and animals as you go.</li>
                <li>
                  Work through the <Link href={CHECKLIST_PAGE}>100% checklist</Link>. Most of the rest comes with it.
                </li>
                <li>Finish the strangers&apos; stories, then pick up the odd ones.</li>
              </ol>
              <p className="goal-order__note">
                No trophy can be missed. Some guns, favors and side jobs can: <Link href={MISSABLES_PAGE}>see them chapter by chapter</Link>.
              </p>
              <MoveTicks />
            </div>
            <AdSlot variant="sidebar" />
          </aside>
        </div>

        <Questions faq={FAQ} />
        <ListSources only="trophy" />
      </GoalBoard>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </article>
  );
}

function Line({ trophy: t }: { trophy: Trophy }) {
  const k = trophyKey(t.id);
  const tier = TIERS[t.tier];
  const goal = GOALS.completion.find((g) => g.id === t.goal);
  return (
    <GoalRow id={t.id} k={k} name={t.name}>
      <Cup name={tier.name} color={tier.color} />
      <div className="hub-row__text">
        <h3 className="goal__name">{t.name}</h3>
        <p>{t.how}</p>
        {t.counts && <TickedOnMap k={k} need={RULES[k].need!} />}
        <GoalLinks of={t} />
        <span className="hub-row__meta">
          {[tier.name, t.hidden && "Hidden in the game", t.opens && `Opens in ${t.opens}`].filter(Boolean).join(" · ")}
          {goal && (
            <>
              {" · Comes with "}
              <Link href={`${CHECKLIST_PAGE}#${goal.id}`}>{midSentence(goal.name)}</Link>
            </>
          )}
        </span>
      </div>
      <b className="goal__weight">{t.g} G</b>
    </GoalRow>
  );
}
