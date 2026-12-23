"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  CATEGORIES,
  CONFIDENCE,
  LOCATIONS,
  NEWS,
  REGIONS,
  STATS,
  TIPS,
  isPlaced,
  locationById,
  placeByName,
  regionById,
  searchLocations,
  spotLabel,
  whereIs,
} from "@/lib/data";
import { huntLimit } from "@/lib/crew-client";
import { shortDate } from "@/lib/format";
import { mapStore, useMapStore } from "@/lib/map-store";
import { pinsNear } from "@/lib/near";
import { pointKey } from "@/lib/point-key";
import { progress, useProgress } from "@/lib/progress";
import { overall, setTally } from "@/lib/progress-all";
import { drawHunt, gamePlaceFocus, orderHunt } from "@/lib/spots";
import type { CategoryId, Confidence, MapLocation } from "@/lib/types";
import { CategoryBadge, ConfidenceBadge, MissableBadge } from "@/components/Badges";
import AdSlot from "@/components/AdSlot";
import { CodeList } from "@/components/CodeList";
import { Icon } from "@/components/icons";
import { useMoveProgress } from "@/components/MoveProgress";
import { CHECKLIST_PAGE, TROPHY_PAGE, countsToward } from "@/lib/goals";
import { MISSABLES_PAGE } from "@/lib/missables-data";
import { FEATURES, SITE } from "@/lib/site";
import ShareButton from "@/components/ShareButton";
import { shareTextFor } from "@/lib/share";
import { NamedMatches, NamedResults } from "./NamedPlaces";

const PAGE = 40;

function ask(text: string) {
  window.dispatchEvent(new CustomEvent("na:ask", { detail: { text } }));
}

export default function MapPanel({ headingLevel = 1 }: { headingLevel?: 1 | 2 }) {
  const selectedId = useMapStore((s) => s.selectedId);
  const selectedRegion = useMapStore((s) => s.selectedRegion);
  const sheetOpen = useMapStore((s) => s.sheetOpen);
  const loc = locationById(selectedId);
  const region = regionById(selectedRegion);

  return (
    <section className={`map-panel ${sheetOpen ? "is-open" : ""}`} data-map-panel aria-label="Map explorer">
      <button
        type="button"
        className="map-panel__grip"
        onClick={() => mapStore.setSheet(!sheetOpen)}
        aria-expanded={sheetOpen}
        aria-label={sheetOpen ? "Collapse panel" : "Expand panel"}
      >
        <span />
      </button>
      {loc ? <LocationDetail key={loc.id} loc={loc} /> : region ? <RegionDetail id={region.id} /> : <ListView headingLevel={headingLevel} />}
    </section>
  );
}

/** Phones, with the sheet down: what's open, in one line. A tap opens the sheet to read it. */
function Peek({ title, sub, children }: { title: string; sub: string; children?: ReactNode }) {
  return (
    <div className="peek">
      <button type="button" className="peek__open" onClick={() => mapStore.setSheet(true)}>
        <strong>{title}</strong>
        <span>{sub}</span>
      </button>
      {children}
    </div>
  );
}

function ListView({ headingLevel }: { headingLevel: 1 | 2 }) {
  const categories = useMapStore((s) => s.categories);
  const confidence = useMapStore((s) => s.confidence);
  const query = useMapStore((s) => s.query);
  const list = useMapStore((s) => s.list);
  const named = useMapStore((s) => s.namedList);
  const hideFound = useMapStore((s) => s.hideFound);
  const highlightIds = useMapStore((s) => s.highlightIds);
  const found = useProgress((s) => s.found);
  const [limit, setLimit] = useState(PAGE);
  const H = headingLevel === 1 ? "h1" : "h2";

  const filtered = !!list || !!named || categories.length > 0 || confidence !== "all" || query.trim() !== "";
  const results = useMemo(() => {
    const all = list ? list.ids.map((id) => locationById(id)).filter((l): l is MapLocation => !!l) : filtered ? searchLocations({ query, categories, confidence }) : newest(8);
    return hideFound ? all.filter((l) => !found.has(l.id)) : all;
  }, [list, filtered, query, categories, confidence, hideFound, found]);
  const counts = useMemo(() => {
    const c: Partial<Record<CategoryId, { all: number; found: number }>> = {};
    for (const l of LOCATIONS) {
      const n = (c[l.category] ??= { all: 0, found: 0 });
      n.all++;
      if (found.has(l.id)) n.found++;
    }
    return c;
  }, [found]);
  const title = named?.title ?? list?.title ?? (query.trim() ? `“${query.trim()}”` : categories.length === 1 ? CATEGORIES[categories[0]].plural : "Matching finds");

  return (
    <div className="map-panel__inner">
      <header className="map-panel__head">
        <p className="eyebrow">
          <span className="live-dot" aria-hidden="true" /> Updated {shortDate(NEWS.updatedAt)}
        </p>
        <H className="map-panel__title">
          The GTA 6 map <span className="grad-text">of secrets</span>
        </H>
        <p className="map-panel__sub">
          {STATS.total} finds and {STATS.tips} tips, all sourced. Ask {SITE.guideName} out loud, or dig in yourself.
        </p>
      </header>

      <label className="search">
        <Icon name="search" size={18} />
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setLimit(PAGE);
            mapStore.setFilters({ query: e.target.value });
          }}
          placeholder="Search secrets, codes, places…"
          aria-label="Search the map"
          onFocus={() => mapStore.setSheet(true)}
        />
      </label>

      <div className="map-panel__scroll">
        <HuntCard />

        {filtered && (
          <div className="results-head">
            <h2 className="results-head__title">
              {title} <span>{named ? named.places.length : results.length}</span>
            </h2>
            <button type="button" className="text-btn" onClick={() => mapStore.resetFilters()}>
              Clear
            </button>
          </div>
        )}

        {!list && !named && query.trim() && <NamedMatches key={query.trim()} query={query} />}

        {!list && !named && (
          <>
            <div className="cat-grid" role="group" aria-label="Filter by type">
              {(Object.keys(CATEGORIES) as CategoryId[])
                .filter((c) => counts[c])
                .map((c) => {
                  const active = categories.includes(c);
                  const n = counts[c]!;
                  return (
                    <button
                      key={c}
                      type="button"
                      className={`cat ${active ? "is-active" : ""}`}
                      style={{ "--cc": CATEGORIES[c].color } as React.CSSProperties}
                      onClick={() => {
                        setLimit(PAGE);
                        mapStore.toggleCategory(c);
                      }}
                      aria-pressed={active}
                    >
                      <Icon name={c} size={16} strokeWidth={2} />
                      <span className="cat__name">{CATEGORIES[c].plural}</span>
                      <span className="cat__count">{n.found ? `${n.found}/${n.all}` : n.all}</span>
                    </button>
                  );
                })}
            </div>
            <div className="segmented" role="radiogroup" aria-label="Filter by confidence">
              {(["all", "confirmed", "reported", "theory"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={confidence === c}
                  className={confidence === c ? "is-active" : ""}
                  onClick={() => mapStore.setFilters({ confidence: c as Confidence | "all" })}
                  title={c === "all" ? "Show everything" : CONFIDENCE[c].help}
                >
                  {c === "all" ? "All" : CONFIDENCE[c].short}
                </button>
              ))}
            </div>
          </>
        )}

        {!filtered && (
          <>
            <ProgressCard />
            <PlanHunt />
            <h2 className="list-heading">Regions</h2>
            <div className="region-grid" aria-label="Jump to a region">
              {REGIONS.map((r) => {
                const here = LOCATIONS.filter((l) => l.region === r.id);
                const done = here.filter((l) => found.has(l.id)).length;
                return (
                  <button
                    key={r.id}
                    type="button"
                    className="region-chip"
                    style={{ "--rc": r.color } as React.CSSProperties}
                    onClick={() => mapStore.selectRegion(r.id)}
                  >
                    <span className="region-chip__name">{r.name}</span>
                    <span className="region-chip__count">{done ? `${done} of ${here.length} found` : `${here.length} finds`}</span>
                  </button>
                );
              })}
            </div>
            <h2 className="list-heading">Just added</h2>
          </>
        )}

        {list && list.ids.filter((id) => !found.has(id)).length > 1 && <HuntThese ids={results.filter(isPlaced).map((l) => l.id)} />}

        {named ? (
          <NamedResults key={named.title} />
        ) : (
          <ul className="result-list">
            {results.slice(0, limit).map((l) => (
              <ResultRow key={l.id} loc={l} highlighted={highlightIds.includes(l.id)} found={found.has(l.id)} />
            ))}
          </ul>
        )}
        {!named && results.length > limit && (
          <button type="button" className="btn btn--ghost btn--sm btn--block" onClick={() => setLimit(limit + PAGE)}>
            Show {Math.min(PAGE, results.length - limit)} more
          </button>
        )}

        {!named && results.length === 0 && (
          <p className="empty">
            {hideFound && filtered ? "You've found everything here. " : "No finds match that. "}
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                mapStore.setHideFound(false);
                mapStore.resetFilters();
              }}
            >
              Show everything
            </button>
          </p>
        )}

        {FEATURES.submissions && (
          <div className="pin-cta">
            <div>
              <strong>Found something new?</strong>
              <span>Drop a pin. We check it, then add it.</span>
            </div>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => mapStore.startPicking()}>
              <Icon name="pinPlus" size={16} /> Pin it
            </button>
          </div>
        )}
        <AdSlot variant="sidebar" />
      </div>
    </div>
  );
}

/** Latest additions first; headline-worthy types lead when a whole batch lands on one day. */
const LEAD: CategoryId[] = ["secret", "easter-egg", "safe", "collectible", "wildlife", "vehicle"];
function newest(n: number): MapLocation[] {
  const rank = (l: MapLocation) => (LEAD.includes(l.category) ? LEAD.indexOf(l.category) : 9);
  return [...LOCATIONS]
    .filter((l) => l.confidence !== "theory")
    .sort((a, b) => (b.updatedAt ?? b.addedAt).localeCompare(a.updatedAt ?? a.addedAt) || rank(a) - rank(b))
    .slice(0, n);
}

function ResultRow({ loc, highlighted, found }: { loc: MapLocation; highlighted: boolean; found: boolean }) {
  const cat = CATEGORIES[loc.category];
  return (
    <li className="result-row">
      <button
        type="button"
        className={`result ${highlighted ? "is-highlight" : ""} ${found ? "is-found" : ""}`}
        onClick={() => mapStore.selectLocation(loc.id)}
        style={{ "--cc": cat.color } as React.CSSProperties}
      >
        <span className={`result__icon result__icon--${loc.confidence}`}>
          <Icon name={loc.category} size={18} strokeWidth={1.9} />
        </span>
        <span className="result__text">
          <span className="result__name">{loc.name}</span>
          <span className="result__meta">
            {whereIs(loc)}
            {loc.confidence !== "confirmed" && <> · {CONFIDENCE[loc.confidence].short}</>}
          </span>
        </span>
      </button>
      <button
        type="button"
        className={`tick ${found ? "is-on" : ""}`}
        onClick={() => progress.toggle(loc.id)}
        aria-pressed={found}
        aria-label={found ? `Unmark ${loc.name}` : `Mark ${loc.name} as found`}
        title={found ? "Found" : "Mark as found"}
      >
        <Icon name="check" size={15} strokeWidth={2.6} />
      </button>
    </li>
  );
}

// ---------- Progress ----------

function ProgressCard() {
  const found = useProgress((s) => s.found);
  const hideFound = useMapStore((s) => s.hideFound);
  const { copy, note } = useMoveProgress();
  const all = overall(found);
  return (
    <div className="progress-card">
      <div className="progress-card__top">
        <strong>
          {all.found} of {all.total} found
        </strong>
        <span>{all.pct}%</span>
      </div>
      <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={all.total} aria-valuenow={all.found} aria-label="Secrets found">
        <span style={{ width: `${all.found ? Math.max(2, all.pct) : 0}%` }} />
      </div>
      {found.size > 0 ? (
        <div className="progress-card__acts">
          <label className="switch">
            <input type="checkbox" checked={hideFound} onChange={(e) => mapStore.setHideFound(e.target.checked)} />
            <span>Hide found</span>
          </label>
          <button type="button" className="text-btn" onClick={copy}>
            Move to another device
          </button>
        </div>
      ) : (
        <p>Tap the tick on anything you&apos;ve done. It saves in this browser, no account needed.</p>
      )}
      {note && <p role="status">{note}</p>}
      <p className="progress-card__lists">
        <Link href={CHECKLIST_PAGE}>100% checklist</Link>
        <Link href={TROPHY_PAGE}>Trophies</Link>
        <Link href={MISSABLES_PAGE}>Missables</Link>
      </p>
    </div>
  );
}

// ---------- Hunts ----------

function PlanHunt() {
  const hunting = useProgress((s) => !!s.hunt);
  if (hunting) return null;
  return (
    <div className="plan-hunt">
      <div>
        <strong>Plan me a hunt</strong>
        <span>A route through secrets near where you&apos;re looking.</span>
      </div>
      <div className="plan-hunt__times">
        {(["30 minutes", "1 hour", "2 hours"] as const).map((t) => (
          <button key={t} type="button" onClick={() => ask(`Plan me a hunt, I've got ${t}`)}>
            {t.replace("minutes", "min")}
          </button>
        ))}
      </div>
    </div>
  );
}

function HuntThese({ ids }: { ids: string[] }) {
  const max = huntLimit();
  if (ids.length < 2) return null;
  return (
    <button
      type="button"
      className="btn btn--ghost btn--sm btn--block hunt-these"
      onClick={() => {
        const stops = orderHunt(ids.filter((id) => !progress.get().found.has(id)).slice(0, max));
        progress.startHunt(stops);
        void drawHunt(stops);
      }}
    >
      <Icon name="route" size={16} /> {ids.length > max ? `Route through the first ${max}` : "Route through these"}
    </button>
  );
}

/** The hunt in progress, when its route isn't already on the map. */
function HuntCard() {
  const hunt = useProgress((s) => s.hunt);
  const found = useProgress((s) => s.found);
  const onMap = useMapStore((s) => !!s.route?.stops);
  if (!hunt?.ids.length || onMap) return null;
  const done = hunt.ids.filter((id) => found.has(id)).length;
  return (
    <div className="hunt-card">
      <div>
        <strong>{done === hunt.ids.length ? "Hunt complete" : "Your hunt"}</strong>
        <span>
          {done} of {hunt.ids.length} stops found
        </span>
      </div>
      {done < hunt.ids.length && (
        <button type="button" className="btn btn--sunset btn--sm" onClick={() => void drawHunt(hunt.ids)}>
          Show it
        </button>
      )}
      <button type="button" className="text-btn" onClick={() => progress.endHunt()}>
        End
      </button>
    </div>
  );
}

// ---------- One find ----------

function LocationDetail({ loc }: { loc: MapLocation }) {
  const [revealed, setRevealed] = useState(!loc.spoiler);
  const found = useProgress((s) => s.found);
  const tips = TIPS.filter((t) => t.locationId === loc.id);
  const isFound = found.has(loc.id);
  const set = setTally(loc, found);
  const helps = countsToward(loc.id);
  const near = isPlaced(loc)
    ? pinsNear([loc.lng, loc.lat], 25)
        .filter((id) => id !== loc.id)
        .slice(0, 3)
        .map((id) => locationById(id)!)
    : [];

  return (
    <div className="map-panel__inner">
      <div className="detail__top">
        <button type="button" className="back-btn" onClick={() => mapStore.back()}>
          <Icon name="back" size={16} /> All finds
        </button>
      </div>
      <Peek title={loc.name} sub={`${whereIs(loc)} · ${set?.found ? `${set.found} of ${set.total} found` : spotLabel(loc)}`}>
        <button type="button" className={`tick ${isFound ? "is-on" : ""}`} onClick={() => progress.toggle(loc.id)} aria-pressed={isFound} aria-label={isFound ? `Unmark ${loc.name}` : `Mark ${loc.name} as found`}>
          <Icon name="check" size={14} strokeWidth={2.8} />
        </button>
      </Peek>
      <div className="map-panel__scroll detail">
        <div className="detail__badges">
          <CategoryBadge value={loc.category} />
          <ConfidenceBadge value={loc.confidence} withHelp />
          <MissableBadge loc={loc} />
        </div>
        <h2 className="detail__title">{loc.name}</h2>
        <p className="detail__where">
          <Where loc={loc} /> · {spotLabel(loc)}
        </p>

        <button type="button" className={`found-btn ${isFound ? "is-on" : ""}`} onClick={() => progress.toggle(loc.id)} aria-pressed={isFound}>
          <span className="found-btn__box">
            <Icon name="check" size={15} strokeWidth={3} />
          </span>
          {isFound ? "Found" : "Mark as found"}
        </button>

        <div className={`detail__body ${revealed ? "" : "is-spoiler"}`}>
          {loc.codes && <CodeList codes={loc.codes} />}
          {loc.area && <p className="detail__area">{loc.area}</p>}
          <p className="detail__summary">{loc.summary}</p>
          {loc.details.map((d, i) => (
            <p key={i}>{d}</p>
          ))}
          {loc.steps && loc.steps.length > 0 && (
            <>
              <h3 className="list-heading">How to do it</h3>
              <ol className="steps">
                {loc.steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </>
          )}
          {loc.rewards && loc.rewards.length > 0 && (
            <>
              <h3 className="list-heading">What you get</h3>
              <ul className="rewards">
                {loc.rewards.map((r) => (
                  <li key={r}>
                    <Icon name="gift" size={16} /> {r}
                  </li>
                ))}
              </ul>
            </>
          )}
          {((loc.requirements && loc.requirements.length > 0) || loc.chapter) && (
            <div className="reqs">
              {loc.chapter && <span className="req">From chapter {loc.chapter}</span>}
              {loc.requirements?.map((r) => (
                <span key={r} className="req">
                  {r}
                </span>
              ))}
            </div>
          )}
          {helps.goals.length + helps.trophies.length > 0 && (
            <>
              <h3 className="list-heading">Counts toward</h3>
              <div className="reqs">
                {helps.goals.map((g) => (
                  <Link key={g.id} className="req req--goal" href={`${CHECKLIST_PAGE}#${g.id}`}>
                    <Icon name="list" size={14} /> 100%: {g.name.toLowerCase()}
                  </Link>
                ))}
                {helps.trophies.map((t) => (
                  <Link key={t.id} className="req req--goal" href={`${TROPHY_PAGE}#${t.id}`}>
                    <Icon name="trophy" size={14} /> {t.name}
                  </Link>
                ))}
              </div>
            </>
          )}
          {loc.points && loc.points.length > 0 && set && (
            <>
              <h3 className="list-heading">
                The set · {set.found} of {set.total}
              </h3>
              <SetList loc={loc} points={loc.points} />
            </>
          )}
          {!revealed && (
            <button type="button" className="spoiler-btn" onClick={() => setRevealed(true)}>
              Story spoiler. Tap to reveal.
            </button>
          )}
        </div>

        {tips.length > 0 && (
          <>
            <h3 className="list-heading">Tips for this spot</h3>
            <ul className="mini-tips">
              {tips.map((t) => (
                <li key={t.id}>
                  <strong>{t.title}.</strong> {t.body}
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="detail__actions">
          <button type="button" className="btn btn--sunset btn--sm" onClick={() => ask(`Tell me about ${loc.name}`)}>
            <Icon name="mic" size={16} /> Ask {SITE.guideName}
          </button>
          <ShareButton path={`/locations/${loc.id}`} title={`${loc.name} (GTA 6)`} text={shareTextFor(loc.name)} />
        </div>

        {near.length > 0 && (
          <>
            <h3 className="list-heading">While you&apos;re there</h3>
            <ul className="result-list">
              {near.map((l) => (
                <ResultRow key={l.id} loc={l} highlighted={false} found={found.has(l.id)} />
              ))}
            </ul>
          </>
        )}

        {loc.sources.length > 0 ? (
          <div className="sources">
            <h3 className="list-heading">Sources</h3>
            <ul>
              {loc.sources.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer">
                    {s.label}
                    <Icon name="external" size={13} />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="detail__note">No source yet. This is our own theory, from series history and the map&apos;s geography.</p>
        )}
        <p className="detail__note">
          {CONFIDENCE[loc.confidence].help}{" "}
          <Link href={`/locations/${loc.id}`} className="text-btn">
            Open the guide page
          </Link>
        </p>
      </div>
    </div>
  );
}

/** "Crosstown, Vice City", each part a button that takes you there. */
function Where({ loc }: { loc: MapLocation }) {
  const text = whereIs(loc);
  const place = placeByName(loc.place);
  if (!place || !text.startsWith(place.name)) return <>{text}</>;
  const parent = text === place.name ? undefined : placeByName(place.parent);
  return (
    <>
      <button type="button" className="text-btn" onClick={() => mapStore.focusPlace(gamePlaceFocus(place))}>
        {place.name}
      </button>
      {text !== place.name && ", "}
      {parent ? (
        <button type="button" className="text-btn" onClick={() => mapStore.focusPlace(gamePlaceFocus(parent))}>
          {parent.name}
        </button>
      ) : (
        text.slice(place.name.length + 2)
      )}
    </>
  );
}

/** Every item of a set, with its own tick. Tapping a name shows it on the map. */
function SetList({ loc, points }: { loc: MapLocation; points: NonNullable<MapLocation["points"]> }) {
  const found = useProgress((s) => s.found);
  const open = useMapStore((s) => s.selectedItem);
  const [all, setAll] = useState(points.length <= 30);
  return (
    <>
      <ul className="set-list">
        {(all ? points : points.slice(0, 24)).map((p, i) => {
          const key = pointKey(loc.id, i);
          const on = found.has(key);
          const { lng, lat } = p;
          return (
            <li key={key} className={`${on ? "is-found" : ""} ${open === i ? "is-open" : ""}`}>
              <button type="button" className={`tick ${on ? "is-on" : ""}`} onClick={() => progress.toggle(key)} aria-pressed={on} aria-label={on ? `Unmark ${p.name}` : `Mark ${p.name} as found`}>
                {on ? <Icon name="check" size={14} strokeWidth={2.8} /> : <span aria-hidden="true">{i + 1}</span>}
              </button>
              <button
                type="button"
                className="set-list__name"
                disabled={lng == null || lat == null}
                onClick={() => {
                  if (lng == null || lat == null) return;
                  // Phones: the list covers the map, so make room to see it.
                  if (window.matchMedia("(max-width: 1023px)").matches) mapStore.setSheet(false);
                  mapStore.selectItem(loc.id, i, { at: [lng, lat], zoom: 15.5 });
                }}
              >
                <strong>{p.name}</strong>
                {(p.area || p.place) && <span>{p.area ?? p.place}</span>}
              </button>
              {p.see && (
                <button type="button" className="set-list__more" onClick={() => mapStore.selectLocation(p.see!)} aria-label={`More about ${p.name}`}>
                  More
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {!all && (
        <button type="button" className="btn btn--ghost btn--sm btn--block" onClick={() => setAll(true)}>
          Show all {points.length}
        </button>
      )}
    </>
  );
}

function RegionDetail({ id }: { id: NonNullable<MapLocation["region"]> }) {
  const region = regionById(id)!;
  const found = useProgress((s) => s.found);
  const pins = LOCATIONS.filter((l) => l.region === id);
  const done = pins.filter((l) => found.has(l.id)).length;
  const [limit, setLimit] = useState(PAGE);
  return (
    <div className="map-panel__inner">
      <div className="detail__top">
        <button type="button" className="back-btn" onClick={() => mapStore.back()}>
          <Icon name="back" size={16} /> All regions
        </button>
      </div>
      <Peek title={region.name} sub={done ? `${done} of ${pins.length} found` : `${pins.length} ${pins.length === 1 ? "find" : "finds"} here`} />
      <div className="map-panel__scroll detail">
        <p className="eyebrow" style={{ color: region.color }}>
          Region
        </p>
        <h2 className="detail__title">{region.name}</h2>
        <p className="detail__summary">{region.tagline}</p>
        {region.description.map((d, i) => (
          <p key={i}>{d}</p>
        ))}
        <div className="detail__actions">
          <button type="button" className="btn btn--sunset btn--sm" onClick={() => ask(`Plan a hunt in ${region.name}`)}>
            <Icon name="route" size={16} /> Plan a hunt here
          </button>
          <Link className="btn btn--ghost btn--sm" href={`/regions/${region.id}`}>
            Region guide
          </Link>
        </div>
        <h3 className="list-heading">
          {done ? `${done} of ${pins.length} found` : `${pins.length} ${pins.length === 1 ? "find" : "finds"} here`}
        </h3>
        <ul className="result-list">
          {pins.slice(0, limit).map((l) => (
            <ResultRow key={l.id} loc={l} highlighted={false} found={found.has(l.id)} />
          ))}
        </ul>
        {pins.length > limit && (
          <button type="button" className="btn btn--ghost btn--sm btn--block" onClick={() => setLimit(limit + PAGE)}>
            Show more
          </button>
        )}
        <div className="sources">
          <h3 className="list-heading">Sources</h3>
          <ul>
            {region.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer">
                  {s.label}
                  <Icon name="external" size={13} />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
