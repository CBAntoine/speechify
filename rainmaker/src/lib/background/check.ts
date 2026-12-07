import "server-only";
import { morningWork } from "@/lib/autopilot/plan";
import { AutopilotBusy, runAutopilot } from "@/lib/autopilot/run";
import { dailyStep } from "@/lib/faceless/daily";
import { dailyDue } from "@/lib/faceless/daily-plan";
import { mailTick, type TickResult } from "@/lib/mail/tick";
import { getRec, patchRec } from "@/lib/records";
import { siteUrlStatic } from "@/lib/site";
import { tradingTick } from "@/lib/trading/bot";
import { databaseUrl, readBrief, readDb } from "@/lib/store";
import { backgroundKey, backgroundPath, givenKey, keyAccepted } from "./key";
import { checkStatus, morningDue, noteArrival, type BgState, type CheckStatus } from "./plan";

// What keeps Rainmaker working while the app is closed. An outside scheduler
// (cron-job.org) calls /api/cron/tick every half hour; each call sends the
// emails that are due and reads replies, the first call of the morning
// starts Autopilot, and the daily video is made (lib/faceless/daily.ts).
// Nothing here needs a setting in the hosting: the key in the address is
// made from the database's own secret (./key.ts).
//
// The database is the tight budget. A free one counts the hours it's awake
// and every byte it sends, so a check with nothing to do reads the brief
// (lib/brief.ts) and a few small records, never the whole document.

const KIND = "bg";
const ID = "main";

/** May this call wake the app? Decided without touching the database. */
export function backgroundAuthorized(req: Request): boolean {
  return keyAccepted(givenKey(req), [process.env.CRON_SECRET, backgroundKey(databaseUrl())]);
}

/**
 * The address the owner gives the scheduler, or undefined when there's no
 * database to make its key from. It's the app's main address when the host
 * says what that is (`base`, the one the owner is browsing, could be a
 * one-off preview address that asks visitors to sign in to the host).
 */
export function backgroundAddress(base: string | undefined): string | undefined {
  const key = backgroundKey(databaseUrl());
  const site = siteUrlStatic() ?? base;
  return key && site ? `${site}${backgroundPath(key, hostPass())}` : undefined;
}

/** The host's pass for automated callers, when the owner has made one (see Setup). */
export function hostPass(): string | undefined {
  return process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim() || undefined;
}

export function backgroundState(): Promise<BgState | undefined> {
  return getRec<BgState>(KIND, ID);
}

/** Whether checks are arriving, for Setup and the screens that say when things run. */
export async function backgroundStatus(now = Date.now()): Promise<CheckStatus> {
  return checkStatus(await backgroundState().catch(() => undefined), now);
}

/** The morning run was started some other way today (the hosting's own schedule): the check won't start it again. */
export async function noteAutopilotDay(day: string): Promise<void> {
  await patchRec<BgState>(KIND, ID, (cur) => (cur?.autopilotDay === day ? undefined : { ...(cur ?? {}), autopilotDay: day }));
}

export interface CheckResult {
  mail?: TickResult;
  /** What became of the morning run, when this check started it. */
  autopilot?: string;
  /** Where the daily video got to, when this check worked on it. */
  video?: string;
  /** What the Trading lab's paper bot did, when it's on. */
  trading?: string;
  error?: string;
}

/**
 * One check. Called after the scheduler has had its answer, so it may take
 * as long as the host allows: `budgetMs` is what's left of that.
 */
export async function backgroundCheck(opts: { base?: string; budgetMs?: number } = {}): Promise<CheckResult> {
  const started = Date.now();
  const left = () => (opts.budgetMs ?? 270_000) - (Date.now() - started);
  const out: CheckResult = {};
  const errors: string[] = [];
  const say = (what: string, err: unknown) => errors.push(`${what}: ${err instanceof Error ? err.message : String(err)}`);

  const state = await patchRec<BgState>(KIND, ID, (cur) => noteArrival(cur, new Date().toISOString()));
  const brief = await readBrief();
  const base = opts.base ?? siteUrlStatic() ?? brief.mail.siteUrl;

  // 1. Email: send what's due, move follow-ups and newsletters along, read replies.
  try {
    out.mail = await mailTick({ base, budgetMs: Math.min(40_000, Math.max(10_000, left() - 10_000)) });
    if (out.mail.error) errors.push(`Email: ${out.mail.error}`);
  } catch (err) {
    say("Email", err);
  }

  // The Trading lab's paper bot, when it's on: its evening run and morning check, on New York time.
  // Before the long jobs, because the broker only takes orders for the next open until midnight there.
  if (state?.trading && left() > 45_000) {
    try {
      out.trading = (await tradingTick({ deadline: Date.now() + Math.min(100_000, left() - 20_000) })).did.join("; ") || "nothing due";
    } catch (err) {
      say("Paper bot", err);
    }
  }

  // 2. Autopilot, with the first check of the morning. Claimed before it starts, so a second check
  //    (or a slow one) never starts it twice, and a morning that failed isn't tried again all day.
  //    This is the one time a day a check loads the whole document, to see if there's anything to do.
  const day = morningDue(Date.now(), brief.timeZone, state?.autopilotDay);
  if (day && left() > 120_000) {
    let mine = false;
    await patchRec<BgState>(KIND, ID, (cur) => {
      mine = cur?.autopilotDay !== day;
      return mine ? { ...(cur ?? {}), autopilotDay: day } : undefined;
    });
    if (mine) {
      try {
        if (!morningWork(await readDb(), Date.now())) out.autopilot = "nothing to do";
        else out.autopilot = (await runAutopilot("cron", { base, budgetMs: Math.min(230_000, left() - 15_000) })).status;
      } catch (err) {
        if (err instanceof AutopilotBusy) out.autopilot = "already running";
        else say("Autopilot", err);
      }
    }
  }

  // 3. The daily video: started with the first check from 5 in the morning, then carried on by the
  //    checks after it until its voice and clips are all made. Decided from the brief, so a check
  //    with no video to work on still doesn't load the whole document.
  if ((brief.videos.making || (brief.videos.daily && dailyDue(Date.now(), brief.timeZone, brief.videos.day))) && left() > 60_000) {
    try {
      const r = await dailyStep({ budgetMs: left() - 15_000 });
      out.video = r.status;
    } catch (err) {
      say("Daily video", err);
    }
  }

  out.error = errors[0];
  await patchRec<BgState>(KIND, ID, (cur) => {
    const s = cur ?? {};
    if (errors[0]) return { ...s, lastError: errors[0], lastErrorAt: new Date().toISOString() };
    return s.lastError ? { ...s, lastError: undefined, lastErrorAt: undefined } : undefined;
  }).catch(() => undefined);
  return out;
}
