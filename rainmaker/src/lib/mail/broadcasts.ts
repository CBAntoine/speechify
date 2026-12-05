import "server-only";
import { getRec, listRecs, putRec } from "@/lib/records";
import { newId, readDb } from "@/lib/store";
import { MailError } from "./google";
import { audience, dailyLimit, parseSendAt } from "./plan";
import { queueOrSend } from "./send";
import { getContact, K, mailState, sentLastDay, updateMail } from "./store";
import { fillTemplate } from "./templates";
import type { BroadcastQueue, MailBroadcast, MailContact, MailMessage, MailSuppression } from "./types";

// Newsletters: one email to everyone on a list, each one personalised, with
// the postal address and an unsubscribe link at the bottom. They go out a
// few at a time within the daily limit, so a big list can take a few days.

const nowIso = () => new Date().toISOString();

function findOrThrow(list: MailBroadcast[], id: string): MailBroadcast {
  const b = list.find((x) => x.id === id);
  if (!b) throw new MailError("Newsletter not found", "not_found");
  return b;
}

export async function saveBroadcast(input: { id?: string; name?: string; subject?: string; body?: string; list?: string }, actor: string): Promise<MailBroadcast> {
  return updateMail((mail) => {
    const at = nowIso();
    const clean = (v: string | undefined, max: number) => v?.replace(/[\r\n]+/g, " ").trim().slice(0, max);
    if (input.id) {
      const b = findOrThrow(mail.broadcasts, input.id);
      if (b.status !== "draft" && b.status !== "scheduled") throw new MailError("It's already going out; make a copy to change it", "state");
      if (clean(input.name, 80)) b.name = clean(input.name, 80)!;
      if (input.subject !== undefined) b.subject = clean(input.subject, 250) ?? "";
      if (input.body !== undefined) b.body = input.body.trim().slice(0, 50_000);
      if (clean(input.list, 60)) b.list = clean(input.list, 60)!;
      b.updatedAt = at;
      return structuredClone(b);
    }
    const b: MailBroadcast = {
      id: newId("nl"),
      name: clean(input.name, 80) || clean(input.subject, 80) || "Newsletter",
      subject: clean(input.subject, 250) ?? "",
      body: input.body?.trim().slice(0, 50_000) ?? "",
      list: clean(input.list, 60) || "all",
      status: "draft",
      createdBy: actor,
      createdAt: at,
      updatedAt: at,
    };
    mail.broadcasts.unshift(b);
    if (mail.broadcasts.length > 200) mail.broadcasts = mail.broadcasts.slice(0, 200);
    return structuredClone(b);
  });
}

export async function deleteBroadcast(id: string): Promise<void> {
  await updateMail((mail) => {
    const b = findOrThrow(mail.broadcasts, id);
    if (b.status === "sending") throw new MailError("Stop it first", "state");
    mail.broadcasts = mail.broadcasts.filter((x) => x.id !== id);
  });
}

/** Who it would go to right now. */
export async function broadcastAudience(list: string): Promise<MailContact[]> {
  const [contacts, supp] = await Promise.all([listRecs<MailContact>(K.contact, { limit: 5000 }), listRecs<MailSuppression>(K.supp, { limit: 5000 })]);
  return audience(contacts, list, new Set(supp.map((s) => s.email)));
}

/** How long a list of this size takes at the daily limit, in plain words. */
export async function pace(count: number): Promise<{ perDay: number; days: number }> {
  const state = await mailState();
  const perDay = Math.max(1, dailyLimit(state.settings, state.account));
  return { perDay, days: Math.max(1, Math.ceil(count / perDay)) };
}

function readyCheck(b: MailBroadcast, mailingAddress: string) {
  if (!b.subject.trim()) throw new MailError("Add a subject line first", "invalid");
  if (!b.body.trim()) throw new MailError("Write the newsletter first", "invalid");
  if (!mailingAddress.trim()) throw new MailError("Add your postal address in Settings first: every newsletter must show one (Canada's and the US's rules)", "invalid");
}

/** Send now, or at `sendAt`. */
export async function startBroadcast(id: string, sendAt?: string): Promise<MailBroadcast> {
  const [state, db] = await Promise.all([mailState(), readDb()]);
  if (!state.account) throw new MailError("Connect Gmail first (Email → Connect Gmail)", "not_connected");
  const b = findOrThrow(state.broadcasts, id);
  if (b.status !== "draft" && b.status !== "scheduled") throw new MailError(b.status === "sent" ? "It was already sent" : "It's already going out", "state");
  readyCheck(b, db.profile.mailingAddress);
  const when = parseSendAt(sendAt, Date.now());
  if (when.error) throw new MailError(when.error, "invalid");
  const people = await broadcastAudience(b.list);
  if (!people.length) throw new MailError(b.list === "all" ? "No contacts to send to yet. Add some in Email → Contacts." : `Nobody on "${b.list}" can be emailed`, "invalid");
  if (when.at) {
    return updateMail((mail) => {
      const x = findOrThrow(mail.broadcasts, id);
      x.status = "scheduled";
      x.sendAt = when.at;
      x.total = people.length;
      x.updatedAt = nowIso();
      return structuredClone(x);
    });
  }
  return begin(id, people.map((p) => p.email));
}

async function begin(id: string, emails: string[]): Promise<MailBroadcast> {
  await putRec<BroadcastQueue>(K.bq, id, { id, emails, next: 0 });
  return updateMail((mail) => {
    const x = findOrThrow(mail.broadcasts, id);
    x.status = "sending";
    x.startedAt = nowIso();
    x.total = emails.length;
    x.sent = 0;
    x.failed = 0;
    x.skipped = 0;
    x.error = undefined;
    x.updatedAt = nowIso();
    return structuredClone(x);
  });
}

/** Stop a newsletter that's scheduled or going out. Emails already sent stay sent. */
export async function cancelBroadcast(id: string): Promise<MailBroadcast> {
  return updateMail((mail) => {
    const x = findOrThrow(mail.broadcasts, id);
    if (x.status !== "scheduled" && x.status !== "sending") throw new MailError("It isn't going out", "state");
    x.status = x.status === "sending" ? "canceled" : "draft";
    x.updatedAt = nowIso();
    if (x.status === "draft") x.sendAt = undefined;
    return structuredClone(x);
  });
}

/** A copy to the owner, filled in as if for one of the readers. */
export async function testBroadcast(id: string, to: string | undefined, base?: string): Promise<MailMessage> {
  const [state, db] = await Promise.all([mailState(), readDb()]);
  if (!state.account) throw new MailError("Connect Gmail first", "not_connected");
  const b = findOrThrow(state.broadcasts, id);
  readyCheck(b, db.profile.mailingAddress);
  const sample = (await broadcastAudience(b.list))[0];
  const filled = await fillTemplate(b, { email: sample?.email ?? state.account.email, name: sample?.name });
  return queueOrSend(
    { to: to?.trim() || state.account.email, subject: `[Test] ${filled.subject}`, text: filled.body, kind: "test", createdBy: "user", broadcastId: b.id, footer: true, track: { opens: false, clicks: false } },
    { base }
  );
}

/** Start the scheduled newsletters that are due and send the next few emails of those going out. */
export async function processBroadcasts(opts: { base?: string; deadline: number }): Promise<{ sent: number; failed: number; finished: number }> {
  const out = { sent: 0, failed: 0, finished: 0 };
  let state = await mailState();
  if (!state.account || state.account.error) return out;

  for (const b of state.broadcasts.filter((x) => x.status === "scheduled" && x.sendAt && Date.parse(x.sendAt) <= Date.now())) {
    const people = await broadcastAudience(b.list);
    if (people.length) await begin(b.id, people.map((p) => p.email));
    else
      await updateMail((mail) => {
        const x = mail.broadcasts.find((y) => y.id === b.id);
        if (x) Object.assign(x, { status: "sent", total: 0, finishedAt: nowIso(), error: "Nobody on the list could be emailed" });
      });
  }
  state = await mailState();
  const going = state.broadcasts.filter((x) => x.status === "sending");
  if (!going.length) return out;
  let room = dailyLimit(state.settings, state.account) - (await sentLastDay()).all;

  for (const b of going) {
    const q = await getRec<BroadcastQueue>(K.bq, b.id);
    if (!q) {
      await updateMail((mail) => {
        const x = mail.broadcasts.find((y) => y.id === b.id);
        if (x) Object.assign(x, { status: "sent", finishedAt: nowIso() });
      });
      continue;
    }
    let sent = 0;
    let failed = 0;
    let skipped = 0;
    while (q.next < q.emails.length && room > 0 && Date.now() < opts.deadline) {
      const email = q.emails[q.next];
      q.next++;
      const contact = await getContact(email);
      if (!contact || contact.unsubscribedAt || contact.bouncedAt) {
        skipped++;
        continue;
      }
      try {
        const filled = await fillTemplate(b, { email, name: contact.name });
        const m = await queueOrSend(
          { to: { email, name: contact.name }, subject: filled.subject, text: filled.body, kind: "broadcast", createdBy: b.createdBy, broadcastId: b.id, footer: true, idempotencyKey: `${b.id}:${email}` },
          { base: opts.base, queue: true }
        );
        if (m.status === "sent") {
          sent++;
          room--;
        } else if (m.status === "failed") failed++;
        else {
          // Gmail said slow down or the day is full: this one retries by itself; pause the rest.
          room = 0;
        }
      } catch (err) {
        if (err instanceof MailError && err.code === "suppressed") skipped++;
        else failed++;
      }
      if ((sent + failed + skipped) % 10 === 0) await putRec<BroadcastQueue>(K.bq, b.id, q);
    }
    await putRec<BroadcastQueue>(K.bq, b.id, q);
    const finished = q.next >= q.emails.length;
    out.sent += sent;
    out.failed += failed;
    if (finished) out.finished++;
    await updateMail((mail) => {
      const x = mail.broadcasts.find((y) => y.id === b.id);
      if (!x) return;
      x.sent = (x.sent ?? 0) + sent;
      x.failed = (x.failed ?? 0) + failed;
      x.skipped = (x.skipped ?? 0) + skipped;
      x.updatedAt = nowIso();
      if (finished && x.status === "sending") {
        x.status = "sent";
        x.finishedAt = nowIso();
      }
    });
    if (room <= 0 || Date.now() >= opts.deadline) break;
  }
  return out;
}
