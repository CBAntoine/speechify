"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ConversationProvider,
  useConversationControls,
  useConversationInput,
  useConversationMode,
  useConversationStatus,
  type DisconnectionDetails,
} from "@elevenlabs/react";
import { Divider, SantaPortrait, SleighBell } from "./art.tsx";
import { AntlersIcon, CloseIcon, GearIcon, HangUpIcon, MicIcon, MicOffIcon, PhoneIcon, SlidersIcon, StarIcon } from "./icons.tsx";
import { ADVENTURES, firstMessage, toDynamicVariables, type Notebook } from "@/lib/notebook.ts";
import { CALL_SECONDS, DROPPED_CALL_GRACE_SECONDS, GOODBYE_AT_SECONDS, WRAP_UP_AT_SECONDS } from "@/lib/plans.ts";
import { clearNotebook, loadNotebook } from "@/lib/storage.ts";

type PassInfo = {
  voice: boolean;
  pass: { planName: string; calls: number; callsLeft: number; test: boolean; restorePath: string | null } | null;
};

type Phase = "ready" | "starting" | "live" | "ended";
type Line = { who: "santa" | "child"; text: string };

const CHIPS = [
  {
    id: "reindeer",
    label: "Reindeer",
    Icon: AntlersIcon,
    cue: "The child just tapped the reindeer picture on their screen. In your next reply, warmly bring the reindeer into the story.",
  },
  {
    id: "workshop",
    label: "Toy workshop",
    Icon: GearIcon,
    cue: "The child just tapped the toy workshop picture on their screen. In your next reply, warmly bring the elves' toy workshop into the story.",
  },
  {
    id: "wishes",
    label: "Christmas wishes",
    Icon: StarIcon,
    cue: "The child just tapped the Christmas wishes star on their screen. In your next reply, ask what they are wishing for this Christmas (and follow the gift rules).",
  },
] as const;

const WRAP_UP_CUE =
  "The elves whisper that the call has about one minute left. Gently move on to the elf mission and then a warm goodbye. Don't mention time or minutes.";
const GOODBYE_CUE = "It's time to go now. Say your warm goodbye in one or two short sentences, using the child's name, then end the call.";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, "0")}`;

export function SantaCallScreen({ welcome }: { welcome: boolean }) {
  return (
    <ConversationProvider>
      <SantaCall welcome={welcome} />
    </ConversationProvider>
  );
}

function SantaCall({ welcome }: { welcome: boolean }) {
  const { startSession, endSession, sendContextualUpdate, getInputVolume, getOutputVolume } = useConversationControls();
  const { status } = useConversationStatus();
  const { isSpeaking } = useConversationMode();
  const { isMuted, setMuted } = useConversationInput();

  const [nb, setNb] = useState<Notebook | null | undefined>(undefined);
  const [info, setInfo] = useState<PassInfo | null>(null);
  const [phase, setPhase] = useState<Phase>("ready");
  const [error, setError] = useState<string | null>(null);
  const [endNote, setEndNote] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const [showCaptions, setShowCaptions] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [sent, setSent] = useState<Record<string, boolean>>({});

  const conv = useRef<{ id: string; startedAt: number } | null>(null);
  const cues = useRef({ wrap: false, bye: false });
  const bars = useRef<HTMLDivElement>(null);

  const refreshPass = useCallback(() => {
    fetch("/api/pass", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: PassInfo) => setInfo(d))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setNb(loadNotebook());
    refreshPass();
  }, [refreshPass]);

  const live = phase === "live" && status === "connected";

  // The clock: gentle wrap-up cue, then goodbye, then a hard stop as a safety net.
  useEffect(() => {
    if (phase !== "live") return;
    const t = setInterval(() => {
      const c = conv.current;
      if (!c) return;
      const secs = (Date.now() - c.startedAt) / 1000;
      setElapsed(secs);
      if (secs >= WRAP_UP_AT_SECONDS && !cues.current.wrap) {
        cues.current.wrap = true;
        sendContextualUpdate(WRAP_UP_CUE);
      }
      if (secs >= GOODBYE_AT_SECONDS && !cues.current.bye) {
        cues.current.bye = true;
        sendContextualUpdate(GOODBYE_CUE);
      }
      if (secs >= CALL_SECONDS + 15) endSession();
    }, 1000);
    return () => clearInterval(t);
  }, [phase, sendContextualUpdate, endSession]);

  // The little waveform: Santa's voice when he talks, the child's when he listens.
  useEffect(() => {
    if (phase !== "live") return;
    let raf = 0;
    const draw = () => {
      const el = bars.current;
      if (el) {
        const level = Math.min(1, (isSpeaking ? getOutputVolume() : getInputVolume() * 1.6) || 0);
        const kids = el.children;
        for (let i = 0; i < kids.length; i++) {
          const shape = 0.35 + 0.65 * Math.sin(((i + 1) / (kids.length + 1)) * Math.PI);
          const jitter = 0.75 + Math.random() * 0.5;
          (kids[i] as HTMLElement).style.height = `${Math.max(12, Math.min(100, level * 160 * shape * jitter))}%`;
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [phase, isSpeaking, getInputVolume, getOutputVolume]);

  async function post(body: Record<string, unknown>) {
    const res = await fetch("/api/call/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await res.json().catch(() => ({ ok: false }))) as { ok: boolean; message?: string; conversationToken?: string; refunded?: boolean; callsLeft?: number };
  }

  async function handleDisconnect(details: DisconnectionDetails) {
    const c = conv.current;
    conv.current = null;
    if (!c) {
      // Never connected: nothing was used.
      setPhase("ready");
      setError(details.reason === "error" ? "We couldn't reach the North Pole. Check your connection and try again." : null);
      return;
    }
    const secs = (Date.now() - c.startedAt) / 1000;
    setElapsed(secs);
    setPhase("ended");
    if (details.reason === "error" && secs < DROPPED_CALL_GRACE_SECONDS) {
      const r = await post({ event: "dropped", conversationId: c.id }).catch(() => null);
      setEndNote(
        r?.refunded
          ? "Oh dear, the line dropped. That call is on us: ring Santa again whenever you're ready."
          : "Oh dear, the line dropped. Check your connection and ring again.",
      );
    } else if (details.reason === "error") {
      setEndNote("The line went quiet. Snowstorms over the North Pole, perhaps!");
    }
    refreshPass();
  }

  async function begin() {
    if (!nb) return;
    setError(null);
    setEndNote(null);
    setLines([]);
    setSent({});
    setElapsed(0);
    setPhase("starting");

    // Ask for the microphone first, so a "Don't allow" never wastes anything.
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
    } catch {
      setPhase("ready");
      setError("Santa needs the microphone to hear your child. Allow it in your browser's settings for this site, then try again.");
      return;
    }

    const data = await post({ event: "start" }).catch(() => null);
    if (!data?.ok || !data.conversationToken) {
      setPhase("ready");
      setError(data?.message || "We couldn't reach the North Pole. Please try again.");
      refreshPass();
      return;
    }

    cues.current = { wrap: false, bye: false };
    startSession({
      conversationToken: data.conversationToken,
      connectionType: "webrtc",
      dynamicVariables: toDynamicVariables(nb, new Date()),
      overrides: { agent: { firstMessage: firstMessage(nb), language: nb.language } },
      onConnect: ({ conversationId }) => {
        conv.current = { id: conversationId, startedAt: Date.now() };
        setPhase("live");
        post({ event: "connected", conversationId })
          .then((r) => {
            if (typeof r.callsLeft === "number") setInfo((prev) => (prev?.pass ? { ...prev, pass: { ...prev.pass, callsLeft: r.callsLeft! } } : prev));
          })
          .catch(() => {});
      },
      onMessage: ({ message, role }) => {
        const text = message?.trim();
        if (!text) return;
        setLines((prev) => [...prev.slice(-40), { who: role === "agent" ? "santa" : "child", text }]);
      },
      onDisconnect: (details) => {
        void handleDisconnect(details);
      },
      onError: (message) => console.warn("[santa]", message),
    });
  }

  function sendChip(id: string, cue: string) {
    if (!live) return;
    sendContextualUpdate(cue);
    setSent((prev) => ({ ...prev, [id]: true }));
  }

  // ---------- Render ----------

  if (nb === undefined) {
    return <div className="call" aria-busy="true" />;
  }

  const place = nb ? ADVENTURES[nb.adventure].place : "Santa's Workshop";
  const callsLeft = info?.pass?.callsLeft ?? 0;
  const connecting = phase === "starting" || (phase === "live" && status !== "connected");

  return (
    <div className="call">
      <span className="call-pill">AI Santa · Story call</span>
      <h1>{place}</h1>
      <Divider />

      <div className={`portrait ${live && isSpeaking ? "speaking" : ""}`}>
        <div className="glow" />
        <SantaPortrait className="santa" />
        <SleighBell className="bell" />
      </div>

      {phase === "live" || phase === "starting" ? (
        <>
          <span className={`status ${connecting ? "connecting" : ""}`} role="status">
            <span className="dot" />
            {connecting ? "Ringing the North Pole…" : "Connected"}
          </span>
          <div className="wave" aria-hidden="true">
            <div ref={bars} style={{ display: "flex", alignItems: "center", gap: 4, height: "100%" }}>
              {Array.from({ length: 15 }, (_, i) => (
                <i key={i} />
              ))}
            </div>
          </div>
          <p className="listening" aria-live="polite">
            {connecting ? "Just a moment…" : isSpeaking ? "Santa is talking…" : isMuted ? "Microphone is off" : "Santa is listening…"}
          </p>

          {showCaptions && lines.length ? (
            <div className="card captions" aria-live="polite">
              {lines.slice(-6).map((l, i) => (
                <p key={i}>
                  <span className={`who ${l.who}`}>{l.who === "santa" ? "Santa" : nb?.childName || "Child"}:</span> {l.text}
                </p>
              ))}
            </div>
          ) : null}

          <div className="chips">
            {CHIPS.map(({ id, label, Icon, cue }) => (
              <button key={id} type="button" className="chip" data-sent={Boolean(sent[id])} disabled={!live} onClick={() => sendChip(id, cue)}>
                <Icon />
                {label}
              </button>
            ))}
          </div>

          <div className="controls">
            <button type="button" className="ctrl" aria-pressed={isMuted} onClick={() => setMuted(!isMuted)} disabled={!live}>
              <span className="round">{isMuted ? <MicOffIcon /> : <MicIcon />}</span>
              {isMuted ? "Unmute" : "Mute"}
            </button>
            <button type="button" className="ctrl end" onClick={() => endSession()}>
              <span className="round">
                <HangUpIcon />
              </span>
              End call
            </button>
            <button type="button" className="ctrl" onClick={() => setSheet(true)}>
              <span className="round">
                <SlidersIcon />
              </span>
              Parent controls
            </button>
          </div>
          <p className="fineprint" style={{ width: "100%" }}>
            The parent can always end the session.
          </p>
        </>
      ) : phase === "ended" ? (
        <div className="ended">
          <h2>Ho ho ho! Merry Christmas!</h2>
          <p className="tagline">Santa had to dash: Juniper rang the big workshop bell.</p>
          {endNote ? <p className="notice">{endNote}</p> : null}
          <p className="price-sub">
            Call time {fmt(elapsed)}
            {info?.pass ? ` · ${callsLeft} call${callsLeft === 1 ? "" : "s"} left on your pass` : ""}
          </p>
          <div className="actions">
            {callsLeft > 0 ? (
              <button type="button" className="btn btn-primary" onClick={() => setPhase("ready")}>
                Call Santa again <span className="arrow">→</span>
              </button>
            ) : (
              <Link href="/notebook" className="btn btn-primary">
                Book another call <span className="arrow">→</span>
              </Link>
            )}
            <Link href="/notebook" className="btn btn-secondary">
              Update Santa&apos;s notebook
            </Link>
            <ShareButton />
          </div>
        </div>
      ) : (
        <ReadyPanel
          nb={nb}
          info={info}
          welcome={welcome}
          error={error}
          onStart={begin}
          onForget={() => {
            clearNotebook();
            setNb(null);
          }}
        />
      )}

      {sheet ? (
        <ParentSheet
          onClose={() => setSheet(false)}
          remaining={Math.max(0, CALL_SECONDS - elapsed)}
          live={live}
          showCaptions={showCaptions}
          setShowCaptions={setShowCaptions}
          onEnd={() => {
            setSheet(false);
            endSession();
          }}
        />
      ) : null}
    </div>
  );
}

function ReadyPanel({
  nb,
  info,
  welcome,
  error,
  onStart,
  onForget,
}: {
  nb: Notebook | null;
  info: PassInfo | null;
  welcome: boolean;
  error: string | null;
  onStart: () => void;
  onForget: () => void;
}) {
  if (!nb) {
    return (
      <div className="ready">
        <p className="notice">Santa&apos;s notebook is empty on this device. Fill it in first so Santa knows who he&apos;s calling.</p>
        <Link href="/notebook" className="btn btn-primary">
          Fill in the notebook <span className="arrow">→</span>
        </Link>
      </div>
    );
  }
  if (info && !info.pass) {
    return (
      <div className="ready">
        <p className="notice">This browser doesn&apos;t have a Santa call yet.</p>
        <Link href="/notebook" className="btn btn-primary">
          Book a call <span className="arrow">→</span>
        </Link>
      </div>
    );
  }
  const left = info?.pass?.callsLeft ?? 0;
  return (
    <div className="ready">
      {welcome ? <p className="notice good">Ho ho ho! Your call is booked. Santa is ready whenever you are.</p> : null}
      <p className="listening">Santa is ready for {nb.childName}!</p>
      <div className="card tips">
        <ul className="checklist">
          <li>
            <span>Find a cozy, quiet spot and turn the volume up.</span>
          </li>
          <li>
            <span>When the browser asks, allow the microphone.</span>
          </li>
          <li>
            <span>Hand over the phone. Santa says hello first, then your child just talks. No buttons needed.</span>
          </li>
          <li>
            <span>Stay close by. You can end the call any time.</span>
          </li>
        </ul>
      </div>
      {error ? (
        <p className="notice error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="button" className="btn btn-primary" onClick={onStart} disabled={!info || left <= 0}>
        <PhoneIcon className="arrow" /> Ring the North Pole
      </button>
      {info?.pass ? (
        <p className="price-sub">
          {left > 0 ? `${left} of ${info.pass.calls} call${info.pass.calls === 1 ? "" : "s"} left` : "All calls on this pass are used"}
          {info.pass.test ? " · test pass" : ""}
        </p>
      ) : null}
      {info?.pass?.restorePath && left > 0 ? <CopyPassLink path={info.pass.restorePath} /> : null}
      <p className="price-sub">
        Calling about <strong>{nb.childName}</strong> · {ADVENTURES[nb.adventure].title} · <Link href="/notebook">Edit notebook</Link> ·{" "}
        <button type="button" className="btn-link" style={{ fontSize: "inherit", fontFamily: "inherit", fontWeight: 400 }} onClick={onForget}>
          Forget it
        </button>
      </p>
    </div>
  );
}

function ParentSheet({
  onClose,
  remaining,
  live,
  showCaptions,
  setShowCaptions,
  onEnd,
}: {
  onClose: () => void;
  remaining: number;
  live: boolean;
  showCaptions: boolean;
  setShowCaptions: (v: boolean) => void;
  onEnd: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="pc-title" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 id="pc-title">Parent controls</h2>
          <button type="button" className="ctrl" onClick={onClose} aria-label="Close">
            <span className="round" style={{ width: "2.4rem", height: "2.4rem" }}>
              <CloseIcon />
            </span>
          </button>
        </div>
        <div className="card sheet-row">
          <div>
            <strong>Time left</strong>
            <p>Santa starts saying goodbye about a minute before the end.</p>
          </div>
          <span className="timer" style={{ fontWeight: 700, fontSize: "1.3rem" }}>
            {live ? fmt(remaining) : "–"}
          </span>
        </div>
        <label className="card sheet-row" style={{ cursor: "pointer" }}>
          <div>
            <strong>Show captions</strong>
            <p>See what Santa and your child are saying, on this screen only.</p>
          </div>
          <input type="checkbox" className="switch" checked={showCaptions} onChange={(e) => setShowCaptions(e.target.checked)} />
        </label>
        <div className="card sheet-row">
          <div>
            <strong>What happens to the call</strong>
            <p>
              No audio is kept. A text transcript stays with our voice provider for up to 7 days for safety checks, then it&apos;s deleted.{" "}
              <Link href="/privacy">Privacy</Link>
            </p>
          </div>
        </div>
        <button type="button" className="btn btn-primary" style={{ background: "linear-gradient(#d0343e, #9e1b2c)", borderColor: "#7c1820" }} onClick={onEnd}>
          End the call now
        </button>
      </div>
    </div>
  );
}

function CopyPassLink({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <p className="price-sub">
      Calling from another phone or tablet?{" "}
      <button
        type="button"
        className="btn-link"
        style={{ fontSize: "inherit" }}
        onClick={async () => {
          await navigator.clipboard.writeText(`${window.location.origin}${path}`).catch(() => {});
          setCopied(true);
        }}
      >
        {copied ? "Pass link copied" : "Copy your pass link"}
      </button>
    </p>
  );
}

function ShareButton() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn-link"
      style={{ fontSize: "1rem" }}
      onClick={async () => {
        const url = window.location.origin;
        const text = "We just had a call from Santa! North Pole Calling makes a personal Santa story call for your kids.";
        if (navigator.share) {
          await navigator.share({ title: "North Pole Calling", text, url }).catch(() => {});
        } else {
          await navigator.clipboard.writeText(`${text} ${url}`).catch(() => {});
          setCopied(true);
        }
      }}
    >
      {copied ? "Link copied!" : "Share the magic with a friend"}
    </button>
  );
}
