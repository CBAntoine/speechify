"use client";

/**
 * The browser's own speech recognition and speech synthesis, wrapped so the guide can
 * listen and talk without a paid service. Both are missing in some browsers (Firefox has
 * no recognition), so callers check canListen()/canSpeak() and fall back to typing.
 */

// ---------- Listening ----------

interface RecognitionAlternative {
  transcript: string;
  confidence: number;
}
interface RecognitionResult extends ArrayLike<RecognitionAlternative> {
  isFinal: boolean;
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

const recognitionCtor = () =>
  typeof window === "undefined" ? undefined : ((window as RecognitionWindow).SpeechRecognition ?? (window as RecognitionWindow).webkitSpeechRecognition);

export const canListen = () => !!recognitionCtor();

export type ListenError = "blocked" | "no-mic" | "silence" | "unavailable";

export interface ListenHandlers {
  /** Words so far, while they're still talking. */
  onPartial: (text: string) => void;
  /** Everything the browser thinks it might have heard, best first. */
  onHeard: (alternatives: string[]) => void;
  onError: (kind: ListenError) => void;
  onEnd: () => void;
}

/** One question. Returns a function that stops listening, or null if this browser can't. */
export function listen(h: ListenHandlers): (() => void) | null {
  const Ctor = recognitionCtor();
  if (!Ctor) return null;
  const rec = new Ctor();
  const here = navigator.language || "en-US";
  rec.lang = here.toLowerCase().startsWith("en") ? here : "en-US";
  rec.continuous = false;
  rec.interimResults = true;
  rec.maxAlternatives = 4;

  let heard = false;
  let failed = false;
  let done = false;
  let last = "";
  const finish = () => {
    if (done) return;
    done = true;
    window.clearTimeout(limit);
    // Some phones end without ever marking the result final: use what we have.
    if (!heard && !failed && last.trim()) {
      heard = true;
      h.onHeard([last.trim()]);
    } else if (!heard && !failed) h.onError("silence");
    h.onEnd();
  };
  rec.onresult = (e) => {
    let partial = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal && !heard) {
        const alternatives = Array.from(r, (a) => a.transcript.trim()).filter(Boolean);
        if (alternatives.length) {
          heard = true;
          h.onHeard([...new Set(alternatives)]);
          return;
        }
      }
      partial += r[0]?.transcript ?? "";
    }
    if (!heard && partial) {
      last = partial;
      h.onPartial(partial.trim());
    }
  };
  rec.onerror = (e) => {
    if (done || e.error === "aborted" || e.error === "no-speech") return;
    failed = true;
    h.onError(
      e.error === "not-allowed" || e.error === "service-not-allowed" ? "blocked" : e.error === "audio-capture" ? "no-mic" : "unavailable",
    );
  };
  rec.onend = finish;
  // A recogniser that never answers (some in-app browsers) shouldn't leave the mic "on".
  const limit = window.setTimeout(() => {
    rec.abort();
    finish();
  }, 20_000);
  try {
    rec.start();
  } catch {
    failed = true;
    h.onError("unavailable");
    finish();
  }
  return () => {
    if (done) return;
    failed = true; // stopped on purpose: no "didn't hear you" message
    try {
      rec.abort();
    } catch {
      /* already stopped */
    }
    finish();
  };
}

// ---------- Talking ----------

export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance === "function";

/** The most natural-sounding English voice this device has. */
function pickVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
  if (!voices.length) return null;
  const score = (v: SpeechSynthesisVoice) => {
    const n = v.name;
    let s = 0;
    if (/natural|neural|premium/i.test(n)) s += 60;
    if (/enhanced|siri/i.test(n)) s += 45;
    if (/google us english|google uk english female/i.test(n)) s += 40;
    if (/\b(ava|zoe|allison|evan|nathan|samantha|aria|jenny|guy|serena|karen)\b/i.test(n)) s += 25;
    if (/compact|espeak|eloquence|novelty|whisper|zarvox|trinoids|bells|boing|bubbles|albert|bad news|good news|jester|organ|cellos|superstar|wobble/i.test(n)) s -= 80;
    if (/^en[-_]us/i.test(v.lang)) s += 12;
    else if (/^en[-_](gb|au)/i.test(v.lang)) s += 6;
    if (v.default) s += 4;
    return s;
  };
  return [...voices].sort((a, b) => score(b) - score(a))[0];
}

/** Plain words for the speech engine: no bullets, emoji, markdown or long lists of links. */
export function speakable(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[•*_#>`]/g, " ")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\bGTA (6|VI)\b/g, "G T A 6")
    .replace(/\bGTA\b/g, "G T A")
    .replace(/\bmi\b/g, "miles")
    .replace(/(\d)–(\d)/g, "$1 to $2")
    .replace(/\b1 min\b/g, "1 minute")
    .replace(/\bmin\b/g, "minutes")
    .replace(/\n+/g, ". ")
    .replace(/\.\s*\./g, ".")
    .replace(/\s+/g, " ")
    .trim();
}

/** Chrome drops long utterances part-way, so speak sentence by sentence. */
function chunks(text: string): string[] {
  const out: string[] = [];
  let current = "";
  for (const s of text.split(/(?<=[.!?])\s+/)) {
    if (current && (current + s).length > 180) {
      out.push(current.trim());
      current = "";
    }
    current += `${s} `;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

let speaking = 0;
let pulse = 0;

/** Rises on every spoken word and falls between them; drives the orb. */
export const speechPulse = () => {
  if (!speaking) return 0;
  const since = performance.now() - pulse;
  return Math.max(0.15, 0.75 - since / 420) * (0.85 + 0.15 * Math.sin(performance.now() / 90));
};

/** iOS only lets a page talk after a tap has started speech once. Call this from the tap. */
export function unlockSpeech() {
  if (!canSpeak()) return;
  const u = new SpeechSynthesisUtterance(" ");
  u.volume = 0;
  window.speechSynthesis.speak(u);
}

export function hush() {
  if (!canSpeak()) return;
  speaking = 0;
  window.speechSynthesis.cancel();
}

/** Says the text and calls onDone once: when finished, cut off, or if this device stays silent. */
export function say(text: string, onDone?: () => void) {
  const words = speakable(text);
  if (!canSpeak() || !words) {
    onDone?.();
    return;
  }
  window.speechSynthesis.cancel();
  const id = ++saySeq;
  speaking = id;
  pulse = performance.now();
  const voice = pickVoice();
  const queue = chunks(words);
  let watchdog = 0;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(watchdog);
    if (speaking === id) speaking = 0;
    onDone?.();
  };
  const next = () => {
    if (speaking !== id) return finish(); // hushed, or a newer answer took over
    const part = queue.shift();
    if (!part) return finish();
    const u = new SpeechSynthesisUtterance(part);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    } else u.lang = "en-US";
    u.rate = 1.04;
    u.pitch = 1;
    u.onboundary = () => (pulse = performance.now());
    u.onend = next;
    u.onerror = next;
    // If the engine never reports back, move on after a generous reading time.
    window.clearTimeout(watchdog);
    watchdog = window.setTimeout(next, 4000 + part.length * 110);
    window.speechSynthesis.speak(u);
  };
  next();
}
let saySeq = 0;

/** Voices load late in Chrome; ask early so the first answer already sounds right. */
export function warmVoices() {
  if (canSpeak()) window.speechSynthesis.getVoices();
}
