"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { haversineM } from "@/lib/geo-utils";
import { FEATURES, TALKING_MAPS } from "@/lib/site";
import { askWords } from "@/lib/own-answers";
import { PREVIEW_PLACES, hasHouseNumber, isAnswer, kindsOf, marketKinds, packMap, readRows, spotIn, spreadBooths, toAnswers, toPlaces, toStops, unpackMap, type Row, type TalkingMap as TalkingMapData } from "@/lib/tour-map";
import { canLookUp, withTown } from "@/lib/typed-lines";
import { Icon } from "../icons";
import CopyBox from "./CopyBox";
import EnquiryForm from "./EnquiryForm";
import MailUs from "./MailUs";
import TalkingMap from "./TalkingMap";

interface Entry extends Omit<Row, "stop"> {
  key: number;
  state: "new" | "finding" | "found" | "lost";
  /** On a tour: somewhere useful along the way, but not one of its stops. */
  extra?: boolean;
  /** What the address search matched, so a wrong match is easy to spot. */
  label?: string;
}
interface Draft {
  town: string;
  name: string;
  travel: TalkingMapData["travel"];
  /** The entries are the stops of a tour, in order. */
  tour: boolean;
  main: string;
  accent: string;
  entries: Entry[];
  /** What people ask that isn't about one place. The first way of asking is the one shown. */
  answers: { key: number; ask: string[]; say: string }[];
  /** Carried along from a link we made for somebody; there's nothing here to set them with. */
  timezone?: string;
  start?: string[];
}
const EMPTY: Draft = { town: "", name: "", travel: "walking", tour: false, main: "#0b7285", accent: "#ffd23f", entries: [], answers: [] };
const MOST_ANSWERS = 12;
const SAVED = "talking-map-draft";
const EXAMPLE = `Clock Tower, 5 Market Square - Built in 1840. Climb it for the best view in town.
Corner Bakery, 12 High Street - Open from 7. Ask for the plum cake.
Riverside Park, Mill Road - Playground, picnic tables and toilets.`;
const FAR_M = 200_000;

async function find(q: string): Promise<{ lng: number; lat: number; label: string } | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`/api/geocode?anywhere=1&q=${encodeURIComponent(q)}`).catch(() => null);
    if (res?.ok) {
      const hit = ((await res.json()) as { results: { name: string; label?: string; lng: number; lat: number }[] }).results[0];
      return hit ? { lng: hit.lng, lat: hit.lat, label: hit.label || hit.name } : null;
    }
    // Busy or rate-limited: the address service allows about one lookup a second.
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  throw new Error("The address search isn't answering. Your list is saved, so try again in a minute.");
}

export default function MapMaker() {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [made, setMade] = useState<{ map: TalkingMapData; link: string; version: number } | null>(null);
  const nextKey = useRef(1);
  const ready = useRef(false);
  const result = useRef<HTMLDivElement>(null);
  const stop = useRef(false);

  const set = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }));
  const edit = (key: number, change: Partial<Entry>) => setDraft((d) => ({ ...d, entries: d.entries.map((e) => (e.key === key ? { ...e, ...change } : e)) }));

  const swap = (i: number, j: number) =>
    setDraft((d) => {
      const entries = [...d.entries];
      [entries[i], entries[j]] = [entries[j], entries[i]];
      return { ...d, entries };
    });

  // Pick up a map from the link, or whatever was left here last time.
  useEffect(() => {
    void (async () => {
      const linked = await unpackMap(window.location.hash.slice(1));
      if (linked) {
        const { stops = [], places } = linked;
        const isStop = (p: { id: string }) => stops.includes(p.id);
        const inOrder = stops.length ? [...stops.map((id) => places.find((p) => p.id === id)!), ...places.filter((p) => !isStop(p))] : places;
        setDraft({
          town: linked.town,
          name: linked.name,
          travel: linked.travel,
          tour: stops.length > 0,
          main: linked.colors?.main ?? EMPTY.main,
          accent: linked.colors?.accent ?? EMPTY.accent,
          entries: inOrder.map((p) => ({ ...p, key: nextKey.current++, state: "found" as const, extra: stops.length > 0 && !isStop(p) })),
          answers: (linked.answers ?? []).map((a) => ({ ...a, key: nextKey.current++ })),
          timezone: linked.timezone,
          start: linked.start,
        });
      } else {
        try {
          const saved = JSON.parse(localStorage.getItem(SAVED) ?? "null") as Draft | null;
          if (saved?.entries) setDraft({ ...EMPTY, ...saved, entries: saved.entries.map((e) => ({ ...e, key: nextKey.current++, state: e.state === "finding" ? "new" : e.state })), answers: (saved.answers ?? []).map((a) => ({ ...a, key: nextKey.current++ })) });
        } catch {
          /* private window, or an old draft that can't be read */
        }
      }
      ready.current = true;
    })();
    return () => {
      stop.current = true;
    };
  }, []);
  useEffect(() => {
    if (!ready.current) return;
    try {
      localStorage.setItem(SAVED, JSON.stringify(draft));
    } catch {
      /* storage is off: the draft just isn't kept */
    }
  }, [draft]);

  const add = (raw: string) => {
    try {
      const all = spreadBooths(readRows(raw, draft.town));
      const rows = all.filter((r) => !isAnswer(r));
      const room = PREVIEW_PLACES - draft.entries.length;
      const numbered = rows.some((r) => r.stop !== undefined);
      if (numbered) rows.sort((a, b) => (a.stop ?? 1e6) - (b.stop ?? 1e6));
      set({
        ...(numbered ? { tour: true } : {}),
        entries: [...draft.entries, ...rows.slice(0, room).map(({ stop: n, ...r }): Entry => ({ ...r, key: nextKey.current++, state: r.lng === undefined ? "new" : "found", extra: numbered && n === undefined }))],
        answers: [...draft.answers, ...toAnswers(all).map((a) => ({ ...a, key: nextKey.current++ }))].slice(0, MOST_ANSWERS),
      });
      setText("");
      setNote(rows.length > room ? `A preview holds ${PREVIEW_PLACES} places, so ${rows.length - room} weren't added. The full map takes ${TALKING_MAPS.places}.` : "");
    } catch (e) {
      setNote((e as Error).message);
    }
  };

  const build = async () => {
    setNote("");
    if (!draft.town.trim()) return setNote("Say which town or place this is first, so the addresses can be found.");
    if (!draft.entries.length) return setNote("Add at least one place first.");
    const answers = draft.answers.map((a) => ({ ask: a.ask.map((q) => q.trim()).filter(Boolean), say: a.say.trim() })).filter((a) => a.ask.length && a.say);
    const vague = answers.find((a) => a.ask.some((q) => !askWords(q).length));
    if (vague) return setNote(`“${vague.ask[0]}” could be about anything. Add a word that says what it's about, like “dog” or “refund”.`);
    stop.current = false;
    let entries = draft.entries;
    const keep = (key: number, change: Partial<Entry>) => {
      entries = entries.map((e) => (e.key === key ? { ...e, ...change } : e));
      edit(key, change);
    };
    try {
      const todo = entries.filter((e) => e.state !== "found");
      let centre: { lng: number; lat: number } | null = null;
      if (todo.length) {
        setBusy(`Finding ${draft.town}…`);
        centre = await find(draft.town);
        if (!centre) throw new Error(`I can't find “${draft.town}”. Add the region or country, like “Whitby, England”.`);
      }
      for (const [i, e] of todo.entries()) {
        if (stop.current) return;
        setBusy(`Finding ${i + 1} of ${todo.length}: ${e.name}`);
        const typed = spotIn(e.address);
        if (typed) {
          keep(e.key, { ...typed, state: "found", label: "the spot you gave" });
          continue;
        }
        let hit = null;
        const searches = [`${e.name}, ${draft.town}`, canLookUp(e.address) && withTown(e.address, draft.town)];
        if (hasHouseNumber(e.address)) searches.reverse();
        for (const q of searches) {
          if (!q || hit) continue;
          const h = await find(q);
          // A street of the same name on another continent is worse than no answer.
          if (h && haversineM([centre!.lng, centre!.lat], [h.lng, h.lat]) < FAR_M) hit = h;
        }
        keep(e.key, hit ? { lng: hit.lng, lat: hit.lat, label: hit.label, state: "found" } : { state: "lost" });
      }
      const placed = entries.filter((e) => e.state === "found").map((e, i): Entry & Row => ({ ...e, ...(draft.tour && !e.extra ? { stop: i } : {}) }));
      if (!placed.length) throw new Error("None of those addresses could be found. Try fuller addresses, or paste a Google Maps link into the address box.");
      const kinds = marketKinds(placed);
      const places = toPlaces(placed.map((e) => ({ ...e, line: e.line.trim() || (e.address && !spotIn(e.address) ? `It's at ${e.address}.` : "It's on the map.") })), kindsOf({ kinds }), [], draft.town);
      const map: TalkingMapData = {
        slug: "preview",
        name: draft.name.trim() || `${draft.town.split(",")[0].trim()} guide`,
        town: draft.town.split(",")[0].trim(),
        travel: draft.travel,
        colors: { main: draft.main, accent: draft.accent },
        timezone: draft.timezone,
        start: draft.start,
        stops: toStops(placed, places),
        ...(answers.length ? { answers } : {}),
        ...(kinds ? { kinds } : {}),
        places,
      };
      const link = `${window.location.origin}/talking-maps/preview#${await packMap(map)}`;
      setMade((m) => ({ map, link, version: (m?.version ?? 0) + 1 }));
      const lost = entries.length - placed.length;
      setNote(lost ? `${lost} ${lost === 1 ? "place isn't" : "places aren't"} on the map yet. Look for the ones marked “not found”.` : "");
      window.setTimeout(() => result.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const kinds = kindsOf({ kinds: marketKinds(draft.entries) });

  return (
    <div className="make">
      <div className="make__form">
        <section>
          <h2>Where is it?</h2>
          <div className="make__pair">
            <label>
              Town or place
              <input value={draft.town} maxLength={80} placeholder="Whitby, England" onChange={(e) => set({ town: e.target.value })} />
            </label>
            <label>
              Name of the map
              <input value={draft.name} maxLength={60} placeholder={draft.town ? `${draft.town.split(",")[0].trim()} guide` : "Whitby guide"} onChange={(e) => set({ name: e.target.value })} />
            </label>
          </div>
          <fieldset className="make__choice">
            <legend>How do people get around it?</legend>
            {(["walking", "driving"] as const).map((t) => (
              <label key={t}>
                <input type="radio" name="travel" checked={draft.travel === t} onChange={() => set({ travel: t })} />
                {t === "walking" ? "On foot" : "By car"}
              </label>
            ))}
          </fieldset>
          <label className="make__tour">
            <input type="checkbox" checked={draft.tour} onChange={(e) => set({ tour: e.target.checked })} />
            <span>
              It&apos;s a tour
              <small>The map leads people from stop to stop in your order, and can speak up by itself when they get to each one.</small>
            </span>
          </label>
        </section>

        <section>
          <h2>Add your places</h2>
          <p>
            One per line{draft.tour ? ", in the order people visit them" : ""}: the name, the address, then a dash and what the guide should say. Rows
            from a spreadsheet work too, and so does a CSV or a Google My Maps file (KML).
          </p>
          <label className="sr-only" htmlFor="make-paste">
            Places
          </label>
          <textarea id="make-paste" rows={6} value={text} placeholder={EXAMPLE} onChange={(e) => setText(e.target.value)} />
          <div className="make__row">
            <button type="button" className="make__add" disabled={!text.trim()} onClick={() => add(text)}>
              Add {text.trim() ? "these" : "places"}
            </button>
            <label className="make__file">
              Upload a file
              <input
                type="file"
                accept=".csv,.tsv,.txt,.kml,.geojson,.json"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) add(await file.text());
                }}
              />
            </label>
            <span>
              {draft.entries.length} of {PREVIEW_PLACES}
            </span>
          </div>

          {draft.entries.length > 0 && (
            <ol className="make__places">
              {draft.entries.map((e, i) => (
                <li key={e.key} className={`is-${e.state}`}>
                  {draft.tour && (
                    <div className="make__stop">
                      <strong>{e.extra ? "Not a stop" : `Stop ${draft.entries.slice(0, i + 1).filter((x) => !x.extra).length}`}</strong>
                      <button type="button" disabled={i === 0} aria-label={`Move ${e.name} up`} onClick={() => swap(i, i - 1)}>
                        <Icon name="chevronUp" size={18} />
                      </button>
                      <button type="button" disabled={i === draft.entries.length - 1} aria-label={`Move ${e.name} down`} onClick={() => swap(i, i + 1)}>
                        <Icon name="chevronDown" size={18} />
                      </button>
                      <label>
                        <input type="checkbox" checked={!e.extra} onChange={(ev) => edit(e.key, { extra: !ev.target.checked })} />
                        On the tour
                      </label>
                    </div>
                  )}
                  <div className="make__place">
                    <input aria-label="Name" value={e.name} maxLength={80} placeholder="Name" onChange={(ev) => edit(e.key, { name: ev.target.value })} />
                    <select aria-label="Kind of place" value={e.kind ?? ""} onChange={(ev) => edit(e.key, { kind: ev.target.value || undefined })}>
                      <option value="">Guess the kind</option>
                      {kinds.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.one[0].toUpperCase() + k.one.slice(1)}
                        </option>
                      ))}
                    </select>
                    <button type="button" aria-label={`Remove ${e.name}`} onClick={() => set({ entries: draft.entries.filter((x) => x.key !== e.key) })}>
                      <Icon name="close" size={18} />
                    </button>
                  </div>
                  <input
                    aria-label={`Address of ${e.name}`}
                    value={e.address}
                    maxLength={300}
                    placeholder="Address, or paste its Google Maps link"
                    onChange={(ev) => edit(e.key, { address: ev.target.value, state: "new", lng: undefined, lat: undefined, label: undefined })}
                  />
                  <textarea aria-label={`What the guide says about ${e.name}`} rows={2} value={e.line} maxLength={600} placeholder="What should the guide say about it?" onChange={(ev) => edit(e.key, { line: ev.target.value })} />
                  <p className="make__state">
                    {e.state === "found" && (e.label ? `On the map: ${e.label}` : "On the map")}
                    {e.state === "lost" && "Not found. Try a fuller address, or paste its Google Maps link."}
                    {e.state === "new" && "Not looked up yet"}
                    {e.state === "finding" && "Looking…"}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section>
          <h2>Questions people ask you</h2>
          <p>Dogs, refunds, what to bring. The guide gives your answer, however they put the question.</p>
          {draft.answers.length > 0 && (
            <ol className="make__places">
              {draft.answers.map((a, i) => {
                const change = (to: Partial<Draft["answers"][number]>) => set({ answers: draft.answers.map((x) => (x.key === a.key ? { ...x, ...to } : x)) });
                return (
                  <li key={a.key}>
                    <div className="make__place make__place--ask">
                      <input aria-label={`Question ${i + 1}`} value={a.ask[0] ?? ""} maxLength={100} placeholder="Can I bring my dog?" onChange={(e) => change({ ask: [e.target.value, ...a.ask.slice(1)] })} />
                      <button type="button" aria-label={`Remove question ${i + 1}`} onClick={() => set({ answers: draft.answers.filter((x) => x.key !== a.key) })}>
                        <Icon name="close" size={18} />
                      </button>
                    </div>
                    <textarea aria-label={`Answer to question ${i + 1}`} rows={2} value={a.say} maxLength={400} placeholder="Yes, on a leash. The museum is the only place that doesn't let dogs in." onChange={(e) => change({ say: e.target.value })} />
                  </li>
                );
              })}
            </ol>
          )}
          {draft.answers.length < MOST_ANSWERS && (
            <div className="make__row">
              <button type="button" className="make__add" onClick={() => set({ answers: [...draft.answers, { key: nextKey.current++, ask: [""], say: "" }] })}>
                Add a question
              </button>
            </div>
          )}
        </section>

        <section>
          <h2>Your colors</h2>
          <div className="make__colors">
            <label>
              <input type="color" value={draft.main} onChange={(e) => set({ main: e.target.value })} />
              Buttons and routes
            </label>
            <label>
              <input type="color" value={draft.accent} onChange={(e) => set({ accent: e.target.value })} />
              Microphone
            </label>
          </div>
        </section>

        <div className="make__go">
          <button type="button" className="biz-btn" disabled={!!busy} onClick={() => void build()}>
            {busy ? "Working…" : made ? "Update my map" : "Show my map"}
          </button>
          <p role="status">{busy || note}</p>
        </div>
      </div>

      <div className="make__result" ref={result}>
        {made ? (
          <>
            <TalkingMap key={made.version} map={made.map} variant="card" />
            <h2>It works. Show somebody.</h2>
            <p>This link opens your map on any phone or computer. The whole map is inside the link, so we don&apos;t keep a copy.</p>
            <CopyBox text={made.link} label="link" />
            {FEATURES.contact ? (
              <div className="biz-ask make__ask">
                <div>
                  <h2>Want it on your website?</h2>
                  <p>
                    We finish it with your logo, opening hours, booking links and up to {TALKING_MAPS.places} places. It&apos;s{" "}
                    {TALKING_MAPS.build} to build, then {TALKING_MAPS.monthly} a month.
                  </p>
                </div>
                {FEATURES.enquiries ? <EnquiryForm map={made.link} place={made.map.town} /> : <MailUs map={made.link} place={made.map.town} />}
              </div>
            ) : (
              <p className="make__later">Keep that link. When we open for orders, it&apos;s all we need to finish your map.</p>
            )}
          </>
        ) : (
          <div className="make__empty">
            <p>
              Your map appears here, ready to talk to.
              <Link href="/m/south-beach">See a finished one</Link>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
