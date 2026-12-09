import "server-only";
import { BUILD } from "@/lib/build";
import { getRec, putRec } from "@/lib/records";
import { BrokerError } from "./brokertypes";
import { nowMs, nyClock } from "./clock";
import type { DayBar, Minute } from "./practicecore";

// Tiingo: a price source anyone can use, from any country, with a free
// account and one key. The Trading lab reads three things from it:
//  - each fund's daily prices, adjusted for splits and dividends (research
//    and the paper bot's signals), and the same days unadjusted with each
//    dividend and split (the practice account's closes);
//  - a day's prices minute by minute (the practice account's fills).
// The free plan allows 50 requests an hour and 1,000 a day, and its prices
// are for the owner's own use only, so nothing here shows them to anyone else.
//
// The key never leaves: it goes into the request header and nowhere else.

const API = "https://api.tiingo.com";

function key(): string | undefined {
  return process.env.TIINGO_API_KEY?.trim() || undefined;
}

/** The key is in the hosting's settings. Says nothing about what it is. */
export function tiingoReady(): boolean {
  return Boolean(key());
}

/** Belt and braces for text that leaves the server: any trace of the key is taken out. None should ever be there. */
export function hideTiingoKey(text: string): string {
  const k = key();
  return k && k.length >= 8 ? text.split(k).join("[hidden]") : text;
}

const NEEDS_KEY = "Connect Tiingo first: the steps are in Setup.";
const UNREADABLE = "Tiingo's answer couldn't be read. Try again in a minute.";

// After Tiingo says the plan's requests are used up, or doesn't answer three times running, it isn't asked again
// for a while: every request counts against the free plan's 50 an hour, and asking again at once (the bot's next
// check, the practice account's next look) would only use them up. Saved, so every copy of the app on the server
// rests together. Market time (nowMs), like the saved answers below, so a test's pretend clock moves it on.
const REST_MS = { busy: 20 * 60_000, down: 10 * 60_000 } as const;
const REST = { kind: "tiingo", id: "rest" };
interface Rest {
  at: number;
  until: number;
  code: keyof typeof REST_MS;
  text: string;
}

const ADVICE = /\s*(?:Try again\b|The app asks Tiingo again\b)[\s\S]*$/;

/** What went wrong with Tiingo, without the advice on what to do about it: for a note that's read later. */
export function troubleOnly(text: string): string {
  return text.replace(ADVICE, "");
}

const restWords = (code: Rest["code"], ms: number) => {
  const n = Math.max(1, Math.ceil(ms / 60_000));
  return `The app asks Tiingo again in ${n} minute${n === 1 ? "" : "s"}${code === "down" ? ", so as not to use up the free plan's 50 requests an hour" : ""}.`;
};
const restStatus = (code: Rest["code"]) => (code === "busy" ? 429 : 503);

async function resting(now: number): Promise<BrokerError | undefined> {
  const r = await getRec<Rest>(REST.kind, REST.id).catch(() => undefined);
  return r && now >= r.at && now < r.until ? new BrokerError(r.code, `${r.text} ${restWords(r.code, r.until - now)}`, restStatus(r.code)) : undefined;
}

/** Starts a rest after Tiingo said it's busy or didn't answer, and says when it's asked again. */
async function rest(err: BrokerError): Promise<BrokerError> {
  if (err.code !== "busy" && err.code !== "down") return err;
  const code: Rest["code"] = err.code;
  const now = nowMs();
  const text = troubleOnly(err.message);
  await putRec<Rest>(REST.kind, REST.id, { at: now, until: now + REST_MS[code], code, text }).catch(() => undefined);
  return new BrokerError(code, `${text} ${restWords(code, REST_MS[code])}`, err.status || restStatus(code));
}

// What Tiingo last said about the token, for the ticks on its setup steps: it answered, or it turned the token away.
// Kept for this version of the app only. A changed token needs a redeploy, which makes a new version, so a token that
// was fixed and redeployed is asked about afresh instead of still showing as turned away. Nothing about the token
// itself is kept. Real time, not market time: it says when, for the owner.
const SEEN = { kind: "tiingo", id: "seen" };
interface Seen {
  build: string;
  okAt?: number;
  refused?: { at: number; text: string };
  /** When this version asked Tiingo by itself (tiingoCheck), so a Tiingo that doesn't answer isn't asked on every look. */
  askedAt?: number;
}
/** What Tiingo last said about the token this version of the app has. `text`: its words, when it turned the token away. */
export interface TiingoCheck {
  ok: boolean;
  at: number;
  text?: string;
}
const version = () => BUILD || "this-copy";
const NOTE_EVERY_MS = 10 * 60_000;
/** What this copy of the app last wrote, so a busy lab doesn't write on every request. */
let noted: { ok: boolean; at: number; version: string } | undefined;

async function note(ok: boolean, text = "", always = false): Promise<void> {
  const now = Date.now();
  if (!always && noted && noted.ok === ok && noted.version === version() && now - noted.at < NOTE_EVERY_MS) return;
  noted = { ok, at: now, version: version() };
  await putRec<Seen>(SEEN.kind, SEEN.id, ok ? { build: version(), okAt: now } : { build: version(), refused: { at: now, text } }).catch(() => undefined);
}

async function seenNow(): Promise<Seen | undefined> {
  const s = await getRec<Seen>(SEEN.kind, SEEN.id).catch(() => undefined);
  return s?.build === version() ? s : undefined;
}

/**
 * What Tiingo last said about the token, if it has been asked with this version of the app. `ask`: if it hasn't,
 * ask it once now, with one small request for a fund's name (no prices). Not while Tiingo is resting, and not again
 * within ten minutes when it didn't answer.
 */
export async function tiingoCheck(opts: { ask?: boolean } = {}): Promise<TiingoCheck | undefined> {
  const k = key();
  if (!k) return undefined;
  let s = await seenNow();
  if (opts.ask && !s?.okAt && !s?.refused && !(s?.askedAt && Date.now() - s.askedAt < NOTE_EVERY_MS) && !(await resting(nowMs()))) {
    await putRec<Seen>(SEEN.kind, SEEN.id, { build: version(), askedAt: Date.now() }).catch(() => undefined);
    try {
      const res = await fetch(`${API}/tiingo/daily/spy`, { headers: { accept: "application/json", authorization: `Token ${k}` }, signal: AbortSignal.timeout(6000), cache: "no-store", redirect: "error" });
      const json = (await res.json().catch(() => undefined)) as { detail?: unknown } | undefined;
      const detail = typeof json?.detail === "string" ? hideTiingoKey(json.detail).slice(0, 200) : "";
      if (res.ok && json && !detail) await note(true, "", true);
      else if (res.status === 401 || res.status === 403 || /token/i.test(detail)) await note(false, detail, true);
    } catch {
      // No answer: left unknown, and asked again in ten minutes at the soonest.
    }
    s = await seenNow();
  }
  if (s?.refused) return { ok: false, at: s.refused.at, ...(s.refused.text ? { text: s.refused.text } : {}) };
  if (s?.okAt) return { ok: true, at: s.okAt };
  return undefined;
}

/** A fund's name as Tiingo writes it: share classes take a hyphen (BRK-B). */
const tiingoTicker = (symbol: string) => symbol.trim().toLowerCase().replace(/[./]/g, "-");

async function call(path: string, query: Record<string, string | undefined>): Promise<unknown> {
  const k = key();
  if (!k) throw new BrokerError("no_keys", NEEDS_KEY);
  const waiting = await resting(nowMs());
  if (waiting) throw waiting;
  const url = new URL(API + path);
  for (const [name, v] of Object.entries(query)) if (v) url.searchParams.set(name, v);
  let lastErr: BrokerError | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1200 * attempt));
    let res: Response;
    let text: string;
    try {
      // A redirect is refused: following one would hand the key to wherever it points.
      res = await fetch(url, { headers: { accept: "application/json", authorization: `Token ${k}` }, signal: AbortSignal.timeout(25_000), cache: "no-store", redirect: "error" });
      text = await res.text();
    } catch {
      lastErr = new BrokerError("down", "Tiingo didn't answer. Try again in a minute.");
      continue;
    }
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    const detail = json && typeof json === "object" && !Array.isArray(json) && typeof (json as { detail?: unknown }).detail === "string" ? hideTiingoKey(String((json as { detail: string }).detail)).slice(0, 200) : "";
    if (res.ok && json !== undefined && !detail) {
      await note(true);
      return json;
    }
    if (res.status === 401 || res.status === 403 || /token/i.test(detail)) {
      await note(false, detail);
      throw new BrokerError("refused", `Tiingo turned the key away${detail ? ` ("${detail}")` : ""}. Check it was copied whole from your Tiingo account, then update it in Setup.`, res.status || 401);
    }
    if (res.status === 429 || /limit|allocation|too many/i.test(detail)) throw await rest(new BrokerError("busy", "Tiingo is asking for fewer requests: its free plan allows 50 an hour and 1,000 a day.", 429));
    if (res.status === 404) throw new BrokerError("not_found", detail ? `Tiingo said: ${detail}` : "Tiingo doesn't know that fund.", 404);
    if (res.status >= 500 || (res.ok && json === undefined)) {
      lastErr = new BrokerError("down", res.ok ? UNREADABLE : "Tiingo is having trouble. Try again in a few minutes.", res.status);
      continue;
    }
    throw new BrokerError("invalid", detail ? `Tiingo said: ${detail}` : `Tiingo refused the request (${res.status}).`, res.status);
  }
  throw await rest(lastErr ?? new BrokerError("down", "Tiingo didn't answer. Try again in a minute."));
}

function rows(v: unknown): Record<string, unknown>[] {
  if (!Array.isArray(v)) throw new BrokerError("down", UNREADABLE);
  return v.filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === "object");
}

const num = (v: unknown): number => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? x : Number.NaN;
};
const round4 = (x: number) => Math.round(x * 10_000) / 10_000;

/** One market day of a fund, both adjusted (research) and as it traded (the practice account). */
export interface EodRow {
  day: string;
  adj: { o: number; h: number; l: number; c: number; v: number };
  raw: DayBar;
}

// The same days asked for twice within a few minutes (the evening run, then the practice account's close) are fetched
// once. A saved answer is used only when it already has the last day asked for (today, when no last day is named), so a
// day's prices that weren't out yet when it was fetched are always asked for again. Market time (nowMs), so a test's
// pretend clock moves it on.
const eodMemo = new Map<string, { from: string; last: string; at: number; rows: EodRow[] }>();
const EOD_FRESH_MS = 10 * 60_000;

/** A fund's daily prices from one day to another (both included; the newest there is when `to` is left out). Unknown funds give an error with code not_found. */
export async function eodRows(symbol: string, from: string, to?: string): Promise<EodRow[]> {
  const memo = eodMemo.get(symbol);
  const now = nowMs();
  const end = to ?? nyClock(now).day;
  if (memo && now >= memo.at && now - memo.at < EOD_FRESH_MS && memo.from <= from && memo.last >= end) return memo.rows.filter((r) => r.day >= from && r.day <= end);
  const got = rows(await call(`/tiingo/daily/${encodeURIComponent(tiingoTicker(symbol))}/prices`, { startDate: from, endDate: to, format: "json" }));
  const out: EodRow[] = [];
  for (const r of got) {
    const day = typeof r.date === "string" ? r.date.slice(0, 10) : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || (out.length && out[out.length - 1].day >= day)) continue;
    const [o, h, l, c] = [num(r.open), num(r.high), num(r.low), num(r.close)];
    const [ao, ah, al, ac] = [num(r.adjOpen), num(r.adjHigh), num(r.adjLow), num(r.adjClose)];
    if (![o, h, l, c, ao, ah, al, ac].every((x) => x > 0)) continue;
    const div = num(r.divCash);
    const split = num(r.splitFactor);
    out.push({
      day,
      adj: { o: round4(ao), h: round4(Math.max(ah, ao, ac)), l: round4(Math.min(al, ao, ac)), c: round4(ac), v: Math.round(num(r.adjVolume) || num(r.volume) || 0) },
      raw: { o: round4(o), h: round4(Math.max(h, o, c)), l: round4(Math.min(l, o, c)), c: round4(c), div: div > 0 ? div : 0, split: split > 0 ? split : 1 },
    });
  }
  if (eodMemo.size > 200) eodMemo.clear();
  // Only an answer that runs to the newest day there is can stand in for a later question.
  if (!to) eodMemo.set(symbol, { from, last: out[out.length - 1]?.day ?? "", at: now, rows: out });
  return out;
}

/** A market day's minutes for a fund, oldest first, as they traded (the practice account trims them to the day's regular hours). */
export async function minuteRows(symbol: string, day: string): Promise<Minute[]> {
  const got = rows(await call(`/tiingo/equity/intraday/${encodeURIComponent(tiingoTicker(symbol))}/prices`, { startDate: day, endDate: day, resampleFreq: "1min", columns: "open,high,low,close", format: "json" }));
  const out: Minute[] = [];
  for (const r of got) {
    const t = typeof r.date === "string" ? Date.parse(r.date) : Number.NaN;
    const [o, h, l, c] = [num(r.open), num(r.high), num(r.low), num(r.close)];
    if (!Number.isFinite(t) || ![o, h, l, c].every((x) => x > 0)) continue;
    out.push({ t, o: round4(o), h: round4(Math.max(h, o, c)), l: round4(Math.min(l, o, c)), c: round4(c) });
  }
  return out.sort((a, b) => a.t - b.t);
}

/**
 * Runs one job per item, a few at a time: Tiingo answers one fund per request. The first runs by itself, so that
 * when Tiingo is down or turns the key away only one request finds out, not one for each fund.
 */
export async function eachFew<T, R>(items: T[], few: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  if (!items.length) return out;
  out[0] = await fn(items[0]);
  let next = 1;
  await Promise.all(
    Array.from({ length: Math.min(few, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}
