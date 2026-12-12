"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { pad2, seconds } from "@/lib/format";
import { formatTimecode, MOMENT_MAX, MOMENT_MIN, parseTimecode, windowAround } from "@/lib/transcript";
import { fileUrl, type JobState, type Short, type TranscriptHit } from "@/lib/types";

// Your hand on the shorts once a job has run: find any moment by what was
// said and cut it, trim a short to the frame, rewrite its text, fix a misheard
// name (remembered for next time), or drop it. Only what you touch renders again.

type Note = { ok: boolean; text: string } | null;
type Said = { w: string; s: number; e: number };
type Learned = { from: string; to: string };

const nameOf = (s: Pick<Short, "order" | "n">) => `SHORT_${pad2(s.order ?? s.n)}`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: "no-store", ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
  const body = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(body.error ?? `That didn't work (${r.status})`);
  return body;
}

function Notice({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <div className={note.ok ? "hint" : "err"} style={note.ok ? { color: "var(--lime)" } : undefined} role="status">
      {note.text}
    </div>
  );
}

export function Studio({ job, current, onSelect }: { job: JobState | null; current: Short | null; onSelect: (id: string | null) => void }) {
  if (!job?.source?.media || !job.source.duration) return null;
  // While the whole job runs, its shorts aren't settled yet. Re-rendering a few shorts doesn't block the rest.
  const busy = (job.status === "running" || job.status === "queued") && !job.redo;
  return (
    <div className="grid-2">
      <FindClip job={job} current={current} busy={busy} onSelect={onSelect} />
      <ShortEditor job={job} short={current} busy={busy} onSelect={onSelect} />
    </div>
  );
}

// ── Find & clip ──────────────────────────────────────────────────────

type Range = { start: number; end: number; from: "short" | "hit" };

function FindClip({ job, current, busy, onSelect }: { job: JobState; current: Short | null; busy: boolean; onSelect: (id: string | null) => void }) {
  const dur = job.source!.duration;
  const base = `/api/jobs/${encodeURIComponent(job.id)}`;
  const player = useRef<HTMLVideoElement>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<TranscriptHit[] | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [range, setRange] = useState<Range | null>(null);
  const [typed, setTyped] = useState("");
  const [working, setWorking] = useState(false);
  const [loop, setLoop] = useState(false);
  // A new short is about as long as the job asked for.
  const target = Math.min(MOMENT_MAX, Math.max(MOMENT_MIN, Math.round((job.options.minSec + job.options.maxSec) / 2)));
  const label = (id: string) => {
    const s = job.shorts.find((x) => x.id === id);
    return s ? nameOf(s) : id;
  };

  const seek = useCallback((t: number, play = true) => {
    const v = player.current;
    if (!v) return;
    const go = () => {
      v.currentTime = Math.max(0, t);
      if (play) v.play().catch(() => {});
    };
    if (v.readyState >= 1) go();
    else v.addEventListener("loadedmetadata", go, { once: true });
  }, []);

  // Picking a short loads its cut here.
  const sid = current?.id;
  const cs = current?.start;
  const ce = current?.end;
  useEffect(() => {
    if (sid === undefined || cs === undefined || ce === undefined) return;
    setRange({ start: cs, end: ce, from: "short" });
    setLoop(false);
    seek(cs, false);
  }, [sid, cs, ce, seek]);

  const search = async () => {
    if (!q.trim()) return;
    setNote(null);
    try {
      const r = await call<{ hits: TranscriptHit[]; words: number }>(`${base}/search?q=${encodeURIComponent(q.trim())}`);
      setHits(r.hits);
      if (!r.words) setNote({ ok: false, text: "This job has no transcript to search." });
    } catch (err) {
      setNote({ ok: false, text: (err as Error).message });
    }
  };

  const pickHit = (h: TranscriptHit) => {
    const w = windowAround(h.s, h.e, target, dur);
    setRange({ ...w, from: "hit" });
    setLoop(true);
    seek(w.start);
  };

  const len = range ? range.end - range.start : 0;
  const valid = Boolean(range && range.start >= 0 && range.end <= dur + 0.05 && len >= MOMENT_MIN && len <= MOMENT_MAX);
  const changed = Boolean(current && range?.from === "short" && (Math.abs(range.start - current.start) > 0.05 || Math.abs(range.end - current.end) > 0.05));
  const set = (edge: "start" | "end", v: number) => setRange((r) => r && { ...r, [edge]: Math.round(Math.min(dur, Math.max(0, v)) * 10) / 10 });
  const playhead = (edge: "start" | "end") => {
    const v = player.current;
    if (v) set(edge, v.currentTime);
  };

  const run = async (what: () => Promise<Note>) => {
    setWorking(true);
    setNote(null);
    try {
      setNote(await what());
    } catch (err) {
      setNote({ ok: false, text: (err as Error).message });
    } finally {
      setWorking(false);
    }
  };

  const make = () =>
    run(async () => {
      const r = await call<{ added: Short[]; overlaps: string[] }>(`${base}/shorts`, { method: "POST", body: JSON.stringify({ start: range!.start, end: range!.end }) });
      const s = r.added[0];
      onSelect(s.id);
      return { ok: true, text: `${nameOf(s)} is rendering: "${s.title}"${r.overlaps.length ? `. It overlaps ${r.overlaps.map(label).join(", ")}.` : "."}` };
    });

  const saveCut = () =>
    run(async () => {
      const r = await call<{ rerender: boolean }>(`${base}/shorts/${encodeURIComponent(current!.id)}`, { method: "PATCH", body: JSON.stringify({ start: range!.start, end: range!.end }) });
      return { ok: true, text: r.rerender ? `${nameOf(current!)} renders again with the new cut.` : "That's the cut it already has." };
    });

  const addTyped = () =>
    run(async () => {
      const r = await call<{ added: Short[]; overlaps: string[]; errors: string[] }>(`${base}/shorts`, { method: "POST", body: JSON.stringify({ text: typed }) });
      setTyped("");
      if (r.added[0]) onSelect(r.added[0].id);
      return { ok: !r.errors.length, text: `${plural(r.added.length, "short")} rendering: ${r.added.map(nameOf).join(", ")}${r.errors.length ? `. Skipped: ${r.errors.join("; ")}` : ""}` };
    });

  return (
    <section className="panel" aria-label="Find and clip">
      <div className="ph">
        <span className="name">FIND &amp; CLIP</span>
        <span className="right">any moment, by what was said</span>
      </div>
      <div className="pb studio">
        <form
          className="urlrow"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search what was said: a name, a line, a joke…" aria-label="Search the transcript" />
          <button className="btn" type="submit" disabled={!q.trim()}>
            Find
          </button>
        </form>
        {hits && (
          <div className="hits" role="list">
            {!hits.length && <div className="hint">Nothing like that was said. Try fewer or other words.</div>}
            {hits.map((h) => (
              <div key={`${h.s}-${h.match}`} className="hit" role="listitem">
                <button className="go" onClick={() => pickHit(h)} title="Preview and make a short around it">
                  <span className="t">{formatTimecode(h.s)}</span>
                  <span className="ctx">
                    {h.before && <>…{h.before} </>}
                    <b>{h.match}</b>
                    {h.after && <> {h.after}…</>}
                  </span>
                </button>
                <span className="side">
                  {h.heat !== undefined && (
                    <span className="heat" title={`How hot the moment was: ${Math.round(h.heat * 100)}%`}>
                      <i style={{ width: `${Math.round(h.heat * 100)}%` }} />
                    </span>
                  )}
                  {h.loose && <span className="tag" title="A close spelling, or the words near each other">close</span>}
                  {h.inShort && (
                    <button className="tag in" onClick={() => onSelect(h.inShort!)} title="A short already covers this: open it">
                      {label(h.inShort)}
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="studio-player">
          <video ref={player} src={fileUrl(job.id, job.source!.media)} controls muted playsInline preload="metadata" onTimeUpdate={(e) => loop && range && e.currentTarget.currentTime >= range.end && (e.currentTarget.currentTime = range.start)} onSeeking={(e) => range && (e.currentTarget.currentTime < range.start - 1 || e.currentTarget.currentTime > range.end + 1) && setLoop(false)} />
        </div>

        {range ? (
          <div className="range">
            <div className="edge">
              <span className="lbl">IN</span>
              <TimeInput value={range.start} onChange={(v) => set("start", v)} label="Start" />
              <Nudges onNudge={(by) => set("start", range.start + by)} />
              <button className="btn" onClick={() => playhead("start")} title="Start where the player is">
                ⇤ here
              </button>
            </div>
            <div className="edge">
              <span className="lbl">OUT</span>
              <TimeInput value={range.end} onChange={(v) => set("end", v)} label="End" />
              <Nudges onNudge={(by) => set("end", range.end + by)} />
              <button className="btn" onClick={() => playhead("end")} title="End where the player is">
                here ⇥
              </button>
            </div>
            <div className="acts">
              <span className={`hint${valid ? "" : " bad"}`}>{valid ? seconds(len) : `A short is ${MOMENT_MIN}–${MOMENT_MAX} s (this is ${seconds(len)})`}</span>
              <button
                className="btn"
                onClick={() => {
                  setLoop(true);
                  seek(range.start);
                }}
              >
                ▶ Play it
              </button>
              {range.from === "short" && current && (
                <button className="btn primary" disabled={busy || working || !valid || !changed || current.status === "queued" || current.status === "rendering"} onClick={() => void saveCut()} title={`Render ${nameOf(current)} again with this cut`}>
                  Save {nameOf(current)} cut
                </button>
              )}
              <button className={`btn${range.from === "hit" ? " primary" : ""}`} disabled={busy || working || !valid} onClick={() => void make()} title="A new short from this range, rendered on its own">
                + New short from this
              </button>
            </div>
          </div>
        ) : (
          <div className="hint">Pick a short, or find a moment above, to cut it here.</div>
        )}

        <form
          className="urlrow"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) void addTyped();
          }}
        >
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type times: 12:30-13:05 the clutch; 1:02:00+40" aria-label="Make shorts from times" />
          <button className="btn" type="submit" disabled={busy || working || !typed.trim()}>
            Make
          </button>
        </form>
        {busy && <div className="hint">The job is still running. You can cut and edit once it's done.</div>}
        <Notice note={note} />
      </div>
    </section>
  );
}

function Nudges({ onNudge }: { onNudge: (by: number) => void }) {
  return (
    <span className="nudges">
      {[-1, -0.2, 0.2, 1].map((by) => (
        <button key={by} className="btn" onClick={() => onNudge(by)} aria-label={`${by > 0 ? "Later" : "Earlier"} by ${Math.abs(by)} s`}>
          {by > 0 ? "+" : "−"}
          {Math.abs(by)}
        </button>
      ))}
    </span>
  );
}

/** A time you can type ("12:30.5", "1:02:03", "750"); it takes effect when you leave the field or press Enter. */
function TimeInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  return (
    <input
      className="tc"
      aria-label={label}
      value={editing ? text : formatTimecode(value)}
      onFocus={() => {
        setText(formatTimecode(value));
        setEditing(true);
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        setEditing(false);
        const t = parseTimecode(text);
        if (Number.isFinite(t)) onChange(t);
      }}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}

// ── The short editor ─────────────────────────────────────────────────

function ShortEditor({ job, short, busy, onSelect }: { job: JobState; short: Short | null; busy: boolean; onSelect: (id: string | null) => void }) {
  const base = `/api/jobs/${encodeURIComponent(job.id)}`;
  const [note, setNote] = useState<Note>(null);
  const [working, setWorking] = useState(false);
  const rendering = short?.status === "queued" || short?.status === "rendering";
  const locked = busy || working || rendering;

  const run = async (what: () => Promise<Note>) => {
    setWorking(true);
    setNote(null);
    try {
      setNote(await what());
    } catch (err) {
      setNote({ ok: false, text: (err as Error).message });
    } finally {
      setWorking(false);
    }
  };

  if (!short) {
    return (
      <section className="panel" aria-label="Short editor">
        <div className="ph">
          <span className="name">SHORT EDITOR</span>
        </div>
        <div className="pb">
          <div className="hint">Pick a short in the render queue to edit it.</div>
        </div>
      </section>
    );
  }
  const textKey = [short.id, short.title, short.hook, short.headline ?? "", short.description, short.hashtags.join(" ")].join("|");
  const origin = short.origin === "you" ? "YOUR PICK" : short.origin === "call" ? "“CLIP THAT”" : "PICKED BY THE SCORER";

  return (
    <section className="panel" aria-label="Short editor">
      <div className="ph">
        <span className="name">SHORT EDITOR / {nameOf(short)}</span>
        <span className="right">
          {origin} · {seconds(short.duration)} · score {short.score}
        </span>
      </div>
      <div className="pb studio">
        <div className="hint">
          {formatTimecode(short.start)}–{formatTimecode(short.end)} in the VOD · {rendering ? `rendering ${Math.round(short.progress * 100)}%` : short.status === "failed" ? `failed: ${short.error ?? "render it again"}` : short.status === "done" ? "rendered" : short.status}
        </div>
        <TextForm key={textKey} base={base} short={short} titleBar={job.options.titleBar} locked={locked} onNote={setNote} />
        <WordFixer base={base} job={job} short={short} locked={locked} onNote={setNote} />
        <div className="acts">
          <button className="btn" disabled={locked} onClick={() => void run(async () => (await call<{ rendering: string[] }>(`${base}/shorts/${encodeURIComponent(short.id)}`, { method: "POST", body: JSON.stringify({ action: "render" }) }), { ok: true, text: `${nameOf(short)} is rendering again.` }))}>
            ↻ Render again
          </button>
          <button
            className="btn danger"
            disabled={locked}
            onClick={() => {
              if (!window.confirm(`Delete ${nameOf(short)} ("${short.title}")? Its files go, and its posts that haven't gone out are dropped.`)) return;
              void run(async () => {
                const r = await call<{ posts: number }>(`${base}/shorts/${encodeURIComponent(short.id)}`, { method: "DELETE" });
                onSelect(null);
                return { ok: true, text: `Deleted ${nameOf(short)}${r.posts ? ` and ${plural(r.posts, "waiting post")}` : ""}.` };
              });
            }}
          >
            Delete short
          </button>
        </div>
        {busy && <div className="hint">The job is still running. You can edit once it's done.</div>}
        <Notice note={note} />
      </div>
    </section>
  );
}

/** Title, hook, headline, description, hashtags. What shows in the video renders it again. */
function TextForm({ base, short, titleBar, locked, onNote }: { base: string; short: Short; titleBar: boolean; locked: boolean; onNote: (n: Note) => void }) {
  const [f, setF] = useState({ title: short.title, hook: short.hook, headline: short.headline ?? "", description: short.description, hashtags: short.hashtags.map((h) => `#${h}`).join(" ") });
  const [saving, setSaving] = useState(false);
  const tags = f.hashtags
    .split(/[\s,]+/)
    .map((h) => h.replace(/^#+/, ""))
    .filter(Boolean);
  const patch: Record<string, unknown> = {};
  if (f.title.trim() && f.title.trim() !== short.title) patch.title = f.title;
  if (f.hook.trim() && f.hook.trim().toUpperCase() !== short.hook) patch.hook = f.hook;
  if (f.headline.trim() !== (short.headline ?? "")) patch.headline = f.headline;
  if (f.description.trim() !== short.description) patch.description = f.description;
  if (tags.join(" ") !== short.hashtags.join(" ")) patch.hashtags = tags;
  const dirty = Object.keys(patch).length > 0;
  const field = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });

  const save = async () => {
    setSaving(true);
    onNote(null);
    try {
      const r = await call<{ rerender: boolean; posts: number }>(`${base}/shorts/${encodeURIComponent(short.id)}`, { method: "PATCH", body: JSON.stringify(patch) });
      onNote({ ok: true, text: `Saved${r.rerender ? `; ${nameOf(short)} renders again` : ""}${r.posts ? `; ${plural(r.posts, "waiting post")} updated` : ""}.` });
    } catch (err) {
      onNote({ ok: false, text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="post-grid">
      <label className="field">
        Title
        <input {...field("title")} maxLength={100} />
      </label>
      <div className="two">
        <label className="field">
          Hook (on screen)
          <input {...field("hook")} maxLength={40} />
        </label>
        <label className="field">
          Title-bar headline
          <input {...field("headline")} maxLength={60} placeholder="(the title)" />
        </label>
      </div>
      <label className="field">
        Description
        <textarea {...field("description")} rows={3} />
      </label>
      <label className="field">
        Hashtags
        <input {...field("hashtags")} />
      </label>
      <div className="acts">
        <button className="btn primary" disabled={locked || saving || !dirty} onClick={() => void save()}>
          Save text
        </button>
        {dirty && <span className="hint">{patch.hook !== undefined || (titleBar && (patch.headline !== undefined || (patch.title !== undefined && !short.headline))) ? "The video changes: it renders again" : "Only the post text changes"}</span>}
      </div>
    </div>
  );
}

/** What's said in the short, word by word: click the misheard ones, type them right. */
function WordFixer({ base, job, short, locked, onNote }: { base: string; job: JobState; short: Short; locked: boolean; onNote: (n: Note) => void }) {
  const [said, setSaid] = useState<Said[] | null>(null);
  const [learned, setLearned] = useState<Learned[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [remember, setRemember] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tick, setTick] = useState(0);

  const { id, start, end } = short;
  useEffect(() => {
    let live = true;
    call<{ said?: Said[]; learned: Learned[] }>(`${base}/words?start=${start}&end=${end}`)
      .then((r) => {
        if (!live) return;
        setSaid(r.said ?? []);
        setLearned(r.learned);
      })
      .catch(() => live && setSaid([]));
    return () => {
      live = false;
    };
  }, [base, id, start, end, tick]);

  const fix = async () => {
    setSaving(true);
    onNote(null);
    try {
      const r = await call<{ changed: number; shorts: string[]; learned: boolean; posts: number; creator?: string }>(`${base}/words`, { method: "POST", body: JSON.stringify({ fixes: [{ from, to }], remember }) });
      const names = r.shorts.map((sid) => {
        const s = job.shorts.find((x) => x.id === sid);
        return s ? nameOf(s) : sid;
      });
      onNote({
        ok: r.changed > 0 || r.shorts.length > 0,
        text: r.changed || r.shorts.length ? `Fixed ${plural(r.changed, "place")}${names.length ? `; ${names.join(", ")} render${names.length === 1 ? "s" : ""} again` : ""}${r.posts ? `; ${plural(r.posts, "waiting post")} updated` : ""}${r.learned ? `; remembered for next time${r.creator ? ` (and in ${r.creator}'s vocabulary)` : ""}` : ""}.` : `"${from}" isn't in this job's transcript${r.learned ? ", but it's remembered for next time" : ""}.`,
      });
      setFrom("");
      setTo("");
      setTick((t) => t + 1);
    } catch (err) {
      onNote({ ok: false, text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const forget = async (f: Learned) => {
    try {
      await call(`/api/words?from=${encodeURIComponent(f.from)}`, { method: "DELETE" });
      setLearned((l) => l.filter((x) => x.from !== f.from));
    } catch (err) {
      onNote({ ok: false, text: (err as Error).message });
    }
  };

  return (
    <div className="fixer">
      <div className="field">Fix misheard words (click them)</div>
      <div className="said">
        {said === null && <span className="hint">…</span>}
        {said?.length === 0 && <span className="hint">No words in this short&apos;s transcript.</span>}
        {said?.map((w, i) => (
          <button key={`${w.s}-${i}`} className={from.split(" ").includes(w.w.replace(/[.,!?…]+$/, "")) ? "on" : undefined} onClick={() => setFrom((f) => (f ? `${f} ${w.w.replace(/[.,!?…]+$/, "")}` : w.w.replace(/[.,!?…]+$/, "")))} title={formatTimecode(w.s)}>
            {w.w}
          </button>
        ))}
      </div>
      <form
        className="fixrow"
        onSubmit={(e) => {
          e.preventDefault();
          if (from.trim()) void fix();
        }}
      >
        <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="heard as: kai sennat" aria-label="Heard as" />
        <span className="arrow">→</span>
        <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="should read: Kai Cenat (empty cuts it)" aria-label="Should read" />
        <label className="check" title="Fix it in every later transcript too, and teach the creator's vocabulary">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember
        </label>
        <button className="btn" type="submit" disabled={locked || saving || !from.trim()}>
          Fix
        </button>
      </form>
      {(job.analysis.transcript?.fixed ?? 0) > 0 && <div className="hint">{plural(job.analysis.transcript!.fixed!, "word")} in this job fixed so far.</div>}
      {learned.length > 0 && (
        <div className="learned">
          <span className="hint">Remembered:</span>
          {learned.slice(0, 30).map((f) => (
            <span key={f.from} className="chip">
              {f.from} → {f.to || "(cut)"}
              <button onClick={() => void forget(f)} aria-label={`Forget ${f.from}`}>
                ✕
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
