import type { Metadata } from "next";
import Link from "next/link";
import AdSlot from "@/components/AdSlot";
import { CompletionTotal, DoneOf, GoalBoard, GoalGroup, GoalRow, MoveTicks, TickedOnMap } from "@/components/Goals";
import { GoalLinks, ListSources, Questions, type Question } from "@/components/GoalParts";
import { Icon } from "@/components/icons";
import { longDate } from "@/lib/format";
import { amount, goalKey } from "@/lib/goal-logic";
import { CHECKLIST_PAGE, GOALS, GOAL_GROUPS, RULES, TROPHY_PAGE } from "@/lib/goals";
import { MISSABLES_PAGE } from "@/lib/missables.ts";
import { SITE } from "@/lib/site";
import type { Goal } from "@/lib/types";
import "../goals.css";

const LIST = GOALS.completion;
const EVERY_ONE = LIST.filter((g) => g.of && g.of === g.need).length;
const TITLE = `GTA 6 100% Completion Checklist: All ${LIST.length} Requirements`;
const DESCRIPTION = `Everything GTA 6 counts toward 100% completion: ${LIST.length} things to do, what each is worth and where to find it. Tick them off and see your total.`;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: CHECKLIST_PAGE },
  openGraph: { title: TITLE, description: DESCRIPTION, type: "article" },
};

const FAQ: Question[] = [
  ["What do you get for 100%?", "The gold trophy A Long Road, which is a 100 G achievement on Xbox. Our sources don't list any other reward."],
  ["How long does 100% take?", "GTABase says 100 to 120 hours, story included. The platinum trophy needs 100% and then some: both guides say around 200 hours."],
  [
    "Can you miss anything?",
    "Not for 100%. Everything on this list can still be done after the story. A few optional missions do disappear along the way, but you only need 100 and there are far more than that.",
  ],
  ["Do you need every side mission?", "No. Any 100 optional missions will do. Car deliveries, labs, meditations and strangers all count toward them, so most stories can be skipped."],
  [
    "What should I start early?",
    "Scan cars and look at animals through binoculars from day one, take optional missions when they turn up, and empty each gang hideout on your first visit. Leave the 80 challenges for last.",
  ],
  ["Does this page know what I've done in the game?", "No, you tick things off yourself. Ticks save in this browser, and a link moves them to another device."],
];

export default function ChecklistPage() {
  const groups = GOAL_GROUPS.map((g) => ({ ...g, goals: LIST.filter((x) => x.group === g.id) }));
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: TITLE,
      numberOfItems: LIST.length,
      itemListElement: LIST.map((g, i) => ({ "@type": "ListItem", position: i + 1, name: amount(g) ? `${g.name}: ${amount(g)}` : g.name, url: `${SITE.url}${CHECKLIST_PAGE}#${g.id}` })),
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
        { "@type": "ListItem", position: 3, name: "100% checklist", item: `${SITE.url}${CHECKLIST_PAGE}` },
      ],
    },
  ];

  return (
    <article className="page page--wide">
      <GoalBoard rules={RULES}>
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link href="/">Map</Link> / <Link href="/guides">Guides</Link> / <span>100% checklist</span>
        </nav>
        <p className="eyebrow">Checked {longDate(GOALS.updatedAt)}</p>
        <h1 style={{ marginTop: 10 }}>GTA 6 100% completion checklist</h1>
        <p className="page__lede">
          {LIST.length} things to do, what each one is worth and where to find it. Tick them off as you go. What you mark on the map counts here too.
        </p>
        <div className="hub-actions">
          <Link className="btn btn--sunset" href="/#map">
            <Icon name="map" size={18} /> Open the map
          </Link>
          <Link className="btn btn--ghost" href={TROPHY_PAGE}>
            <Icon name="trophy" size={18} /> All {GOALS.trophies.length} trophies
          </Link>
        </div>

        <CompletionTotal groups={groups.map((g) => ({ name: g.name, color: g.color, goals: g.goals.map(({ id, weight }) => ({ id, weight })) }))} />

        <div className="page__grid goal-grid">
          <div>
            <div className="prose">
              <p>
                The game shows its own list once you finish the story, under Progress &gt; Stats &gt; 100% Completion. Whatever you did before that already counts.
              </p>
              <p>
                It&apos;s kinder than it sounds. Most lines only want some of what&apos;s out there. Just {EVERY_ONE} of the {LIST.length} need every last one, like the bank jobs, the shooting ranges and
                the drone races.
              </p>
            </div>
            {groups.map((g) => (
              <GoalGroup key={g.id} keys={g.goals.map((x) => goalKey(x.id))} className="hub-group">
                <h2 id={g.id === "story" ? undefined : g.id} style={{ "--rc": g.color } as React.CSSProperties}>
                  {g.name} <DoneOf keys={g.goals.map((x) => goalKey(x.id))} />
                </h2>
                <p className="goal__about">
                  {g.goals.reduce((n, x) => n + x.weight, 0)}% of the game. {g.about}
                </p>
                <ul className="hub-list">
                  {g.goals.map((x) => (
                    <Line key={x.id} goal={x} />
                  ))}
                </ul>
              </GoalGroup>
            ))}
          </div>
          <aside className="page__side">
            <div className="card">
              <h2 className="card__title">Good to know</h2>
              <ul className="mini-tips">
                <li>
                  <strong>Nothing here can be missed.</strong> It can all be done after the story. <Link href={MISSABLES_PAGE}>What can be missed</Link> are some guns, cars and side jobs.
                </li>
                <li>
                  <strong>Cheats switch off saving.</strong> Trophies stop too, so keep them for a game you don&apos;t mind losing.
                </li>
                <li>
                  <strong>Your ticks stay in this browser.</strong> No account needed.
                </li>
              </ul>
              <MoveTicks />
            </div>
            <AdSlot variant="sidebar" />
          </aside>
        </div>

        <Questions faq={FAQ} />
        <ListSources only="100%" />
      </GoalBoard>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </article>
  );
}

function Line({ goal: g }: { goal: Goal }) {
  const k = goalKey(g.id);
  return (
    <GoalRow id={g.id} k={k} name={g.name}>
      <div className="hub-row__text">
        <h3 className="goal__name">
          {g.name} {amount(g) && <span>{amount(g)}</span>}
        </h3>
        <p>{g.how}</p>
        {g.counts && !g.whole && <TickedOnMap k={k} need={g.need} />}
        <GoalLinks of={g} />
        {(g.opens || g.menu) && <span className="hub-row__meta">{[g.opens && `Opens in ${g.opens}`, g.menu && `In the game: ${g.menu}`].filter(Boolean).join(" · ")}</span>}
      </div>
      <b className="goal__weight">{g.weight}%</b>
    </GoalRow>
  );
}
