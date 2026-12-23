"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { mapStore, useMapStore } from "@/lib/map-store";
import { loadNamedPlaces } from "@/lib/named-places";
import { CREW_PASS, FEATURES, SITE } from "@/lib/site";
import { canListen, canSpeak, hush, listen, say, speechPulse, unlockSpeech, warmVoices, type ListenError } from "@/lib/speech";
import { answer, bestHearing, startChips, type Answer } from "./instant-guide";
import type { LiveApi, LiveAuth, LiveState } from "./LiveSession";
import { makeVoiceTools } from "./voice-tools";

const LiveSession = dynamic(() => import("./LiveSession"), { ssr: false });

type Line =
  | { id: number; role: "user" | "tool" | "system"; text: string }
  | { id: number; role: "agent"; text: string; chips?: string[]; link?: Answer["link"]; drew?: boolean };
type NewLine = { role: Line["role"]; text: string; chips?: string[]; link?: Answer["link"]; drew?: boolean };

interface LiveInfo {
  live: boolean;
  tier: "free" | "crew";
  remaining: number;
  limit: number;
}
type SessionResponse =
  | (LiveInfo & { ok: true; auth: LiveAuth })
  | { ok: false; error: "quota" | "unconfigured" | "upstream"; message: string };

const ALOUD_KEY = "g6_aloud";
const noop = () => () => {};
/** Browser features, read after hydration so the server's markup matches. */
const useFeature = (check: () => boolean) => useSyncExternalStore(noop, check, () => false);

/** What's left, in the terms it was offered: weekly for visitors, a one-time bundle with the pass. */
const liveNote = ({ tier, remaining }: LiveInfo) => {
  if (tier === "crew") return remaining ? `${remaining} left on your pass` : "all used";
  if (remaining) return `${remaining} free this week`;
  return FEATURES.pass ? CREW_PASS.name : "back next week";
};

const LISTEN_HELP: Record<ListenError, string> = {
  blocked: "The microphone is blocked for this site. Allow it in your browser's address bar, or just type.",
  "no-mic": "No microphone found. You can type instead.",
  silence: "I didn't catch anything. Tap the mic and try again.",
  unavailable: "This browser's speech recognition isn't answering. You can type instead.",
};

/**
 * Sol. The default guide runs in the browser: it listens with the browser's own speech
 * recognition, answers from the site's data and talks with the device's voice, so it's
 * free and never runs out. "Live conversation" swaps in the premium ElevenLabs agent.
 */
export default function VoiceGuide() {
  const open = useMapStore((s) => s.voiceOpen);
  const hearing = useFeature(canListen);
  const talking = useFeature(canSpeak);

  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState("");
  const [partial, setPartial] = useState("");
  const [phase, setPhase] = useState<"idle" | "listening" | "thinking" | "speaking">("idle");
  const [aloud, setAloud] = useState(false);
  const [notice, setNotice] = useState<{ kind: "quota" | "error"; text: string } | null>(null);

  const [liveInfo, setLiveInfo] = useState<LiveInfo | null>(null);
  const [liveAuth, setLiveAuth] = useState<LiveAuth | null>(null);
  const [liveBusy, setLiveBusy] = useState(false);
  const [live, setLive] = useState<LiveState>({ connected: false, speaking: false, muted: false });

  const nextId = useRef(1);
  const turn = useRef(0);
  const handsFree = useRef(false);
  const aloudRef = useRef(false);
  const stopListening = useRef<(() => void) | null>(null);
  const liveApi = useRef<LiveApi | null>(null);
  const orbRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const push = useCallback((line: NewLine) => {
    setLines((prev) => {
      const last = prev[prev.length - 1];
      // The live SDK can echo a typed message back as a transcript; drop the duplicate.
      if (last && last.role === line.role && last.text === line.text) return prev;
      return [...prev.slice(-60), { id: nextId.current++, ...line } as Line];
    });
  }, []);

  const speakAloud = useCallback((on: boolean) => {
    aloudRef.current = on;
    setAloud(on);
    try {
      window.localStorage.setItem(ALOUD_KEY, on ? "1" : "0");
    } catch {
      /* private mode: the choice lasts for this visit */
    }
  }, []);

  useEffect(() => {
    try {
      aloudRef.current = window.localStorage.getItem(ALOUD_KEY) === "1";
    } catch {
      /* storage is off */
    }
    setAloud(aloudRef.current);
    warmVoices();
    return () => {
      stopListening.current?.();
      hush();
    };
  }, []);

  // Most questions can be about a shop, so have the list ready by the time one is asked.
  useEffect(() => {
    if (open) void loadNamedPlaces();
  }, [open]);

  // Dev only: lets automated checks drive the same handlers the live agent calls.
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") {
      (window as unknown as { __neonTools?: ReturnType<typeof makeVoiceTools> }).__neonTools = makeVoiceTools((text) => push({ role: "tool", text }));
    }
  }, [push]);

  // ── the free guide ──

  const quiet = useCallback(() => {
    turn.current++;
    handsFree.current = false;
    stopListening.current?.();
    stopListening.current = null;
    hush();
    setPartial("");
    setPhase("idle");
  }, []);

  const startListening = useCallback(() => {
    const mine = ++turn.current;
    hush();
    setNotice(null);
    setPartial("");
    stopListening.current?.();
    let got = false;
    stopListening.current = listen({
      onPartial: (t) => turn.current === mine && setPartial(t),
      onHeard: (alternatives) => {
        if (turn.current !== mine) return;
        got = true;
        setPartial("");
        void respond(bestHearing(alternatives), true);
      },
      onError: (kind) => {
        if (turn.current !== mine) return;
        // Going quiet at the end of a chat isn't a problem worth a warning.
        if (kind !== "silence" || !handsFree.current || !stopListening.current) setNotice({ kind: "error", text: LISTEN_HELP[kind] });
        handsFree.current = false;
      },
      onEnd: () => {
        if (turn.current === mine && !got) setPhase("idle");
      },
    });
    if (stopListening.current) setPhase("listening");
    // `respond` is declared below and only runs after this returns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const respond = useCallback(
    async (question: string, spoken: boolean) => {
      const q = question.trim();
      if (!q) return;
      const mine = ++turn.current;
      stopListening.current?.();
      stopListening.current = null;
      hush();
      setNotice(null);
      push({ role: "user", text: q });
      setPhase("thinking");
      const routeBefore = mapStore.get().route;
      let a: Answer;
      try {
        a = await answer(q);
      } catch (err) {
        console.error("[guide]", err);
        a = { text: "Something went wrong on my side. Try asking that another way.", speak: "Something went wrong. Try another way.", chips: [] };
      }
      if (turn.current !== mine) return; // they've already moved on
      if (a.hush) {
        handsFree.current = false;
        setPhase("idle");
        return;
      }
      if (a.did) push({ role: "tool", text: a.did });
      const { route } = mapStore.get();
      push({ role: "agent", text: a.text, chips: a.chips, link: a.link, drew: !!route && route !== routeBefore });
      const after = () => {
        if (turn.current !== mine) return;
        if (spoken && handsFree.current) startListening();
        else setPhase("idle");
      };
      if (aloudRef.current && canSpeak() && a.speak) {
        setPhase("speaking");
        say(a.speak, after);
      } else after();
    },
    [push, startListening],
  );

  const talk = useCallback(() => {
    if (!canListen()) {
      setNotice({ kind: "error", text: "This browser can't listen, but you can type. Chrome, Edge and Safari can." });
      return;
    }
    handsFree.current = true;
    if (!aloudRef.current) speakAloud(true); // you talk, Sol talks back
    unlockSpeech();
    startListening();
  }, [speakAloud, startListening]);

  const ask = useCallback(
    (text: string) => {
      const t = text.trim();
      if (!t) return;
      if (liveApi.current && live.connected) {
        push({ role: "user", text: t });
        liveApi.current.send(t);
        return;
      }
      handsFree.current = false;
      if (aloudRef.current) unlockSpeech();
      void respond(t, false);
    },
    [live.connected, push, respond],
  );

  // "Ask Sol about this" buttons elsewhere on the page, and the big Talk button.
  useEffect(() => {
    const onAsk = (e: Event) => {
      const text = (e as CustomEvent<{ text: string }>).detail?.text;
      if (!text) return;
      mapStore.setVoiceOpen(true);
      ask(text);
    };
    window.addEventListener("na:ask", onAsk);
    return () => window.removeEventListener("na:ask", onAsk);
  }, [ask]);

  // /?ask=… is a question somebody typed on another page: it's put here, once, and the map moves with the answer.
  useEffect(() => {
    const url = new URL(window.location.href);
    const text = url.searchParams.get("ask")?.trim().slice(0, 160);
    if (!text) return;
    url.searchParams.delete("ask");
    window.history.replaceState(null, "", url);
    mapStore.setVoiceOpen(true);
    queueMicrotask(() => void respond(text, false));
  }, [respond]);

  useEffect(() => {
    const log = scrollRef.current;
    if (!log) return;
    // Show the newest line from its start: an answer longer than the drawer reads from the top.
    const newest = log.lastElementChild as HTMLElement | null;
    log.scrollTo({ top: newest ? newest.offsetTop - log.offsetTop - 10 : 0, behavior: "smooth" });
  }, [lines, partial, notice]);

  // ── the live conversation ──

  // Only offer it when it would actually connect.
  useEffect(() => {
    if (!open || liveInfo) return;
    let gone = false;
    fetch("/api/voice/session")
      .then((r) => r.json() as Promise<LiveInfo>)
      .then((info) => !gone && setLiveInfo(info))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [open, liveInfo]);

  async function goLive() {
    quiet();
    setNotice(null);
    setLiveBusy(true);
    try {
      const res = await fetch("/api/voice/session", { method: "POST" });
      const data = (await res.json()) as SessionResponse;
      if (data.ok) {
        setLiveInfo({ live: true, tier: data.tier, remaining: data.remaining, limit: data.limit });
        setLiveAuth(data.auth);
        return; // LiveSession takes it from here
      }
      if (data.error === "quota") setNotice({ kind: "quota", text: data.message });
      else {
        setLiveInfo((i) => i && { ...i, live: false });
        setNotice({ kind: "error", text: "The live line isn't answering, so it's the instant me for now. Tap the mic and ask away." });
      }
    } catch {
      setNotice({ kind: "error", text: "Couldn't reach the live line. The instant guide still works: tap the mic or type." });
    }
    setLiveBusy(false);
  }

  const onLiveApi = useCallback((api: LiveApi | null) => {
    liveApi.current = api;
  }, []);
  const onLiveLine = useCallback((role: Line["role"], text: string) => push({ role, text }), [push]);
  const onLiveConnected = useCallback(() => {
    setLiveBusy(false);
    push({ role: "system", text: "Live. Just talk." });
    // A session only counts against the allowance once it has actually connected.
    fetch("/api/voice/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ event: "connected" }) })
      .then((r) => r.json() as Promise<LiveInfo & { ok: boolean }>)
      .then((q) => q.ok && setLiveInfo({ live: true, tier: q.tier, remaining: q.remaining, limit: q.limit }))
      .catch(() => {});
  }, [push]);
  const onLiveOver = useCallback(
    (error?: string) => {
      setLiveAuth(null);
      setLiveBusy(false);
      setLive({ connected: false, speaking: false, muted: false });
      if (!error) push({ role: "system", text: "Live chat ended." });
      else if (/permission|NotAllowed|denied/i.test(error)) setNotice({ kind: "error", text: LISTEN_HELP.blocked });
      else if (/NotFound|device/i.test(error)) setNotice({ kind: "error", text: LISTEN_HELP["no-mic"] });
      else setNotice({ kind: "error", text: "The live line dropped. The instant guide still works: tap the mic or type." });
    },
    [push],
  );

  // The orb moves with whoever is talking.
  const active = live.connected || phase === "speaking";
  useEffect(() => {
    const orb = orbRef.current;
    if (!active) {
      orb?.style.setProperty("--level", "0");
      return;
    }
    let raf = 0;
    let smooth = 0;
    const tick = () => {
      const level = live.connected ? (liveApi.current?.level() ?? 0) * 1.6 : speechPulse();
      smooth = smooth * 0.75 + Math.min(1, level) * 0.25;
      orb?.style.setProperty("--level", smooth.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, live.connected]);

  const statusLabel = liveBusy
    ? "Connecting…"
    : live.connected
      ? live.speaking
        ? `${SITE.guideName} is talking`
        : live.muted
          ? "Mic muted"
          : "Live: listening"
      : phase === "listening"
        ? "Listening…"
        : phase === "thinking"
          ? "On it…"
          : phase === "speaking"
            ? `${SITE.guideName} is talking`
            : hearing
              ? "Tap the mic and ask"
              : "Ask me anything";
  const busy = phase !== "idle" || live.connected || liveBusy;
  const lastAgent = lines.findLast((l) => l.role === "agent");
  // The route card already says what the answer says: phones show the map instead.
  const routeShown = useMapStore((s) => !!s.route);
  const brief = routeShown && !!lastAgent?.drew && !partial && !notice && phase !== "thinking";

  const openAndTalk = () => {
    mapStore.setVoiceOpen(true);
    if (canListen() && !live.connected) talk();
  };
  const close = () => {
    quiet();
    liveApi.current?.end();
    mapStore.setVoiceOpen(false);
  };

  return (
    <>
      <button
        type="button"
        className={`voice-fab ${open ? "is-hidden" : ""} ${busy ? "is-live" : ""}`}
        onClick={openAndTalk}
        aria-label={hearing ? `Talk to ${SITE.guideName}, the voice guide` : `Ask ${SITE.guideName}, the map guide`}
      >
        <span className="voice-fab__orb" aria-hidden="true">
          <Icon name={hearing ? "mic" : "spark"} size={19} strokeWidth={2} />
        </span>
        <span className="voice-fab__text">
          <strong>{hearing ? `Talk to ${SITE.guideName}` : `Ask ${SITE.guideName}`}</strong>
          <small>{hearing ? "“Where's the nearest safe?”" : "Your guide to the map"}</small>
        </span>
      </button>

      <aside className={`voice-panel ${open ? "is-open" : ""} ${brief ? "is-brief" : ""}`} aria-label={`${SITE.guideName}, the map guide`} aria-hidden={!open} inert={!open}>
        <header className="voice-panel__head">
          <div
            ref={orbRef}
            className={`orb ${live.connected ? "is-live" : ""} ${phase === "speaking" || live.speaking ? "is-speaking" : ""} ${phase === "listening" ? "is-listening" : ""} ${phase === "thinking" || liveBusy ? "is-connecting" : ""}`}
            aria-hidden="true"
          >
            <span className="orb__core" />
            <span className="orb__ring orb__ring--1" />
            <span className="orb__ring orb__ring--2" />
          </div>
          <div className="voice-panel__title">
            <strong>{SITE.guideName}</strong>
            <span className="voice-panel__status" role="status" aria-live="polite">
              <span className={`dot ${busy ? "dot--live" : ""}`} /> {statusLabel}
            </span>
          </div>
          {talking && !live.connected && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                if (aloud) hush();
                speakAloud(!aloud);
              }}
              aria-pressed={aloud}
              aria-label={aloud ? "Stop reading answers aloud" : "Read answers aloud"}
              title={aloud ? "Answers are read aloud" : "Read answers aloud"}
            >
              <Icon name={aloud ? "speaker" : "speakerOff"} size={18} />
            </button>
          )}
          <button type="button" className="icon-btn" onClick={close} aria-label="Close guide">
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="voice-panel__log" ref={scrollRef} aria-live="polite">
          {lines.length === 0 && !partial ? (
            <div className="voice-intro">
              <p>
                I&apos;m {SITE.guideName}. Ask where something is, what a safe code is, or what changed today, and I&apos;ll fly the map there.
              </p>
              <div className="quick-prompts">
                {startChips.map((p) => (
                  <button key={p} type="button" className="chip chip--ghost" onClick={() => ask(p)}>
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            lines.map((l) => (
              <div key={l.id} className={`line line--${l.role}`}>
                {l.text}
                {l.role === "agent" && l.link && (
                  <Link className="btn btn--ghost btn--sm line__link" href={l.link.href}>
                    {l.link.label}
                  </Link>
                )}
              </div>
            ))
          )}
          {partial && <div className="line line--user line--partial">{partial}…</div>}
          {notice && (
            <div className={`voice-notice voice-notice--${notice.kind}`}>
              <p>{notice.text}</p>
              {notice.kind === "quota" && FEATURES.pass && (
                <Link className="btn btn--sunset btn--sm" href="/crew-pass">
                  <Icon name="crown" size={16} /> See Crew Pass
                </Link>
              )}
            </div>
          )}
        </div>
        {!live.connected && lastAgent?.chips?.length && phase !== "listening" && phase !== "thinking" ? (
          <div className="line-chips">
            {lastAgent.chips.map((c) => (
              <button key={c} type="button" className="chip chip--ghost" onClick={() => ask(c)}>
                {c}
              </button>
            ))}
          </div>
        ) : null}

        <form
          className="voice-panel__input"
          onSubmit={(e) => {
            e.preventDefault();
            const t = draft;
            setDraft("");
            ask(t);
          }}
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Or type a question"
            aria-label={`Ask ${SITE.guideName}`}
            maxLength={300}
            enterKeyHint="send"
          />
          <button type="submit" className="icon-btn" disabled={!draft.trim()} aria-label="Send">
            <Icon name="send" size={18} />
          </button>
        </form>

        <footer className="voice-panel__controls">
          {live.connected ? (
            <>
              <button
                type="button"
                className={`round-btn ${live.muted ? "is-off" : ""}`}
                onClick={() => liveApi.current?.setMuted(!live.muted)}
                aria-label={live.muted ? "Unmute microphone" : "Mute microphone"}
              >
                <Icon name={live.muted ? "micOff" : "mic"} size={20} />
              </button>
              <button type="button" className="round-btn round-btn--end" onClick={() => liveApi.current?.end()} aria-label="End live chat">
                <Icon name="end" size={22} />
              </button>
            </>
          ) : hearing ? (
            <button type="button" className={`mic-btn ${phase === "listening" ? "is-on" : ""}`} onClick={phase === "idle" ? talk : phase === "speaking" ? talk : quiet} disabled={liveBusy}>
              <Icon name={phase === "listening" || phase === "thinking" ? "close" : "mic"} size={22} />
              <span>{phase === "listening" ? "Stop" : phase === "thinking" ? "Cancel" : phase === "speaking" ? "Interrupt" : `Talk to ${SITE.guideName}`}</span>
            </button>
          ) : null}
          {liveInfo?.live && !live.connected && phase === "idle" && (
            <button type="button" className="live-btn" onClick={() => void goLive()} disabled={liveBusy}>
              <Icon name="bolt" size={16} />
              <span>
                {liveBusy ? "Connecting…" : "Live chat"}
                <small>{liveNote(liveInfo)}</small>
              </span>
            </button>
          )}
        </footer>
        <p className="voice-panel__fine">
          {hearing ? "Free and unlimited. " : ""}Answers come from the pins and sources on this site.
        </p>
        {liveAuth && (
          <LiveSession
            auth={liveAuth}
            tier={liveInfo?.tier ?? "free"}
            onApi={onLiveApi}
            onState={setLive}
            onLine={onLiveLine}
            onConnected={onLiveConnected}
            onOver={onLiveOver}
          />
        )}
      </aside>
    </>
  );
}
