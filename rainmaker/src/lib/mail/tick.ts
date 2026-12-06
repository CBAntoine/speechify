import "server-only";
import { listRecs, pruneRecs } from "@/lib/records";
import { readBrief } from "@/lib/store";
import { processBroadcasts } from "./broadcasts";
import { deliver } from "./send";
import { processSequences } from "./sequences";
import { K, patchMessage, patchTick } from "./store";
import { syncInbox, type SyncResult } from "./sync";
import type { MailMessage } from "./types";

// The mail check: sends what's scheduled, moves follow-ups and newsletters
// along, and reads new replies and bounces. It runs about once a minute
// while the app is open (the app pings it), after Autopilot starts, and
// from an outside scheduler while the app is closed (lib/background).
//
// Most checks find nothing to do, and they run all day, so that path is
// kept light: it reads the brief (lib/brief.ts) and a few small records,
// never the whole document.

export interface TickResult {
  ran: boolean;
  why?: string;
  scheduled?: { sent: number; failed: number };
  sequences?: { sent: number; waiting: number; stopped: number };
  newsletters?: { sent: number; failed: number; finished: number };
  inbox?: SyncResult;
  error?: string;
}

const MIN_GAP_MS = 45_000;
const LOCK_MS = 120_000;

export async function mailTick(opts: { base?: string; force?: boolean; budgetMs?: number } = {}): Promise<TickResult> {
  const { mail } = await readBrief();
  if (!mail.account) return { ran: false, why: "Gmail isn't connected" };
  if (mail.account.error) return { ran: false, why: mail.account.error };

  // One check at a time, and not more than about once a minute.
  let got = "go" as "go" | "busy" | "recent";
  await patchTick((t) => {
    const now = Date.now();
    if (t.lockUntil && Date.parse(t.lockUntil) > now) return (got = "busy"), false;
    if (!opts.force && t.lastAt && now - Date.parse(t.lastAt) < MIN_GAP_MS) return (got = "recent"), false;
    got = "go";
    t.lastAt = new Date(now).toISOString();
    t.lockUntil = new Date(now + LOCK_MS).toISOString();
  });
  if (got === "busy") return { ran: false, why: "Rainmaker is checking your email right now. Try again in a minute." };
  if (got !== "go") return { ran: false, why: "Checked a moment ago" };

  const deadline = Date.now() + (opts.budgetMs ?? 25_000);
  const result: TickResult = { ran: true };
  const errors: string[] = [];
  try {
    // 1. Scheduled emails that are due.
    const due = await listRecs<MailMessage>(K.msg, { match: { status: "scheduled" }, range: { field: "sendAt", lte: new Date().toISOString() }, limit: 25, order: "asc" });
    result.scheduled = { sent: 0, failed: 0 };
    for (const m of due.sort((a, b) => (a.sendAt ?? "").localeCompare(b.sendAt ?? ""))) {
      if (Date.now() > deadline - 8_000) break;
      const done = await deliver(m.id, { base: opts.base, fromQueue: true }).catch(() => undefined);
      if (done?.status === "sent") result.scheduled.sent++;
      else if (done?.status === "failed") result.scheduled.failed++;
    }

    // An email stuck half-sent (the server stopped mid-send) isn't retried:
    // Gmail may have sent it. Say so instead.
    const stuck = await listRecs<MailMessage>(K.msg, { match: { status: "sending" }, range: { field: "sendAt", lte: new Date(Date.now() - 10 * 60_000).toISOString() }, limit: 20 });
    for (const m of stuck)
      await patchMessage(m.id, (x) => {
        if (x.status !== "sending") return false;
        x.status = "failed";
        x.error = "Rainmaker was interrupted while sending this. Check Gmail's Sent folder before sending it again.";
      });

    // 2. Follow-ups. 3. Newsletters.
    if (Date.now() < deadline - 6_000)
      result.sequences = await processSequences({ base: opts.base, deadline: deadline - 6_000 }).catch((e) => (errors.push(String(e?.message ?? e)), undefined));
    // The brief says whether a newsletter is scheduled or going out; with none, there's nothing to look at.
    if (!mail.newsletters) result.newsletters = { sent: 0, failed: 0, finished: 0 };
    else if (Date.now() < deadline - 6_000)
      result.newsletters = await processBroadcasts({ base: opts.base, deadline: deadline - 6_000 }).catch((e) => (errors.push(String(e?.message ?? e)), undefined));

    // 4. Replies and bounces.
    if (Date.now() < deadline - 3_000) result.inbox = await syncInbox({ deadline }).catch((e) => (errors.push(String(e?.message ?? e)), undefined));

    // Keep the logs from growing forever, now and then.
    if (Math.random() < 0.02) {
      await pruneRecs(K.event, 50_000).catch(() => 0);
      await pruneRecs(K.msg, 50_000).catch(() => 0);
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  } finally {
    result.error = errors[0];
    await patchTick((t) => {
      t.lockUntil = undefined;
      t.lastError = errors[0];
    }).catch(() => undefined);
  }
  return result;
}
