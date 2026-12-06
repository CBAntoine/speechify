import "server-only";
import { listRecs } from "@/lib/records";
import { createDraft } from "@/lib/repo";
import { newId, readDb, update } from "@/lib/store";
import { MailError } from "./google";
import { cleanSteps, DAY_MS, dailyLimit, stepDueAt } from "./plan";
import { queueOrSend } from "./send";
import { getContact, getSuppression, K, mailState, patchEnrollment, saveEnrollment, sentLastDay, stopEnrollments, updateMail, upsertContact } from "./store";
import { isEmail, mailVars, normEmail, renderTemplate, subjectRe } from "./text";
import type { MailSequence, SequenceEnrollment } from "./types";

// Follow-up sequences: a few emails on a timer, each personalised, that stop
// by themselves when the person replies, bounces or asks to stop.

const nowIso = () => new Date().toISOString();
const live = (e: SequenceEnrollment) => e.status === "active" || e.status === "waiting";

/** Who a sequence email is from, for the daily limits: an agent's count as the agents'. */
const senderOf = (seq: MailSequence) => (seq.createdBy.startsWith("agent:") ? seq.createdBy : "sequence");

export async function saveSequence(
  input: { id?: string; name?: string; steps?: unknown; mode?: "auto" | "approve"; paused?: boolean },
  actor: string
): Promise<MailSequence> {
  const steps = input.steps === undefined ? undefined : cleanSteps(input.steps);
  if (steps && !steps.length) throw new MailError("Add at least one email, with words in it", "invalid");
  if (steps && !steps[0].subject) throw new MailError("The first email needs a subject line", "invalid");
  return updateMail((mail) => {
    const at = nowIso();
    const name = input.name?.replace(/[\r\n]+/g, " ").trim().slice(0, 80);
    if (input.id) {
      const seq = mail.sequences.find((s) => s.id === input.id);
      if (!seq) throw new MailError("Sequence not found", "not_found");
      if (name) seq.name = name;
      if (steps) seq.steps = steps;
      if (input.mode === "auto" || input.mode === "approve") seq.mode = input.mode;
      if (typeof input.paused === "boolean") seq.paused = input.paused;
      seq.updatedAt = at;
      return structuredClone(seq);
    }
    if (!steps) throw new MailError("Add at least one email", "invalid");
    if (mail.sequences.length >= 50) throw new MailError("That's 50 sequences, the most Rainmaker keeps. Delete one first.", "limit");
    const seq: MailSequence = {
      id: newId("seq"),
      name: name || "Follow-ups",
      steps,
      mode: input.mode === "auto" ? "auto" : "approve",
      createdBy: actor,
      createdAt: at,
      updatedAt: at,
    };
    mail.sequences.unshift(seq);
    return structuredClone(seq);
  });
}

/** Delete a sequence and stop everyone still in it. */
export async function deleteSequence(id: string): Promise<{ stopped: number }> {
  const seq = await updateMail((mail) => {
    const s = mail.sequences.find((x) => x.id === id);
    mail.sequences = mail.sequences.filter((x) => x.id !== id);
    return s;
  });
  if (!seq) throw new MailError("Sequence not found", "not_found");
  const people = await listRecs<SequenceEnrollment>(K.enroll, { match: { sequenceId: id }, limit: 5000 });
  let stopped = 0;
  for (const email of new Set(people.filter(live).map((e) => e.email))) stopped += await stopEnrollments(email, "The sequence was deleted", id);
  return { stopped };
}

export interface EnrollPerson {
  email: string;
  name?: string;
  leadId?: string;
  /** Extra {{words}} for this person. */
  vars?: Record<string, string>;
}

/** Put people into a sequence. Its first email goes out after the first step's wait. */
export async function enroll(
  sequenceId: string,
  people: EnrollPerson[],
  actor: string,
  startAt?: string
): Promise<{ enrolled: SequenceEnrollment[]; skipped: { email: string; reason: string }[] }> {
  const { sequences } = await mailState();
  const seq = sequences.find((s) => s.id === sequenceId);
  if (!seq) throw new MailError("Sequence not found", "not_found");
  const start = startAt ? Date.parse(startAt) : Date.now();
  if (!Number.isFinite(start) || start > Date.now() + 366 * DAY_MS) throw new MailError("That start date isn't one Rainmaker understands", "invalid");
  const db = await readDb();
  const already = new Set(
    (await listRecs<SequenceEnrollment>(K.enroll, { match: { sequenceId }, limit: 5000 })).filter(live).map((e) => e.email)
  );
  const enrolled: SequenceEnrollment[] = [];
  const skipped: { email: string; reason: string }[] = [];
  for (const p of people.slice(0, 1000)) {
    const email = normEmail(p.email);
    if (!isEmail(email)) {
      skipped.push({ email: p.email, reason: "Not an email address" });
      continue;
    }
    if (already.has(email)) {
      skipped.push({ email, reason: "Already in this sequence" });
      continue;
    }
    const supp = await getSuppression(email);
    if (supp) {
      skipped.push({ email, reason: supp.reason === "bounced" ? "Their address bounced" : "They asked not to be emailed" });
      continue;
    }
    const lead = p.leadId ? db.leads.find((l) => l.id === p.leadId) : db.leads.find((l) => l.email && normEmail(l.email) === email);
    const at = nowIso();
    const e: SequenceEnrollment = {
      id: newId("enr"),
      sequenceId,
      email,
      name: p.name?.trim() || lead?.contactName || undefined,
      leadId: lead?.id,
      status: "active",
      step: 0,
      nextAt: stepDueAt(seq, 0, Math.max(start, Date.now())),
      startedAt: at,
      updatedAt: at,
      vars: p.vars,
      createdBy: actor,
    };
    await saveEnrollment(e);
    already.add(email);
    enrolled.push(e);
    await upsertContact({ email, name: e.name, company: lead?.name, leadId: lead?.id, source: lead ? "lead" : actor.startsWith("agent:") ? "agent" : "manual" });
  }
  return { enrolled, skipped };
}

/** Stop one person's follow-ups. */
export async function stopEnrollment(id: string, reason = "Stopped by you"): Promise<SequenceEnrollment> {
  let changed = false;
  const e = await patchEnrollment(id, (x) => {
    changed = false;
    if (!live(x)) return false;
    x.status = "stopped";
    x.stoppedReason = reason;
    x.updatedAt = nowIso();
    changed = true;
  });
  if (!e) throw new MailError("Not found", "not_found");
  if (!changed) throw new MailError(e.status === "done" ? "Their follow-ups already finished" : "Their follow-ups already stopped", "state");
  // Drop a follow-up of theirs waiting in the Inbox.
  await update((db) => {
    for (const d of db.drafts) if (d.status === "pending" && d.enrollmentId === id) d.status = "discarded";
  });
  return e;
}

export function listEnrollments(sequenceId?: string, limit = 500): Promise<SequenceEnrollment[]> {
  return listRecs<SequenceEnrollment>(K.enroll, { match: sequenceId ? { sequenceId } : undefined, limit });
}

/**
 * Send (or put in the Inbox for approval) the follow-ups that are due.
 * Called by the mail check every minute or so while the app is open.
 */
export async function processSequences(opts: { base?: string; deadline: number; max?: number }): Promise<{ sent: number; waiting: number; stopped: number }> {
  const out = { sent: 0, waiting: 0, stopped: 0 };
  // Usually nothing is due: find that out before loading the sequences themselves.
  const due = await listRecs<SequenceEnrollment>(K.enroll, {
    match: { status: "active" },
    range: { field: "nextAt", lte: nowIso() },
    limit: opts.max ?? 15,
    order: "asc",
  });
  if (!due.length) return out;
  const state = await mailState();
  if (!state.account || state.account.error) return out;
  let room = dailyLimit(state.settings, state.account) - (await sentLastDay()).all;
  const db = await readDb();
  const profile = db.profile;

  for (const e of due.sort((a, b) => a.nextAt.localeCompare(b.nextAt))) {
    if (Date.now() > opts.deadline) break;
    const seq = state.sequences.find((s) => s.id === e.sequenceId);
    if (!seq) {
      out.stopped += await stopEnrollments(e.email, "The sequence was deleted", e.sequenceId);
      continue;
    }
    if (seq.paused) continue;
    const step = seq.steps[e.step];
    if (!step) {
      await patchEnrollment(e.id, (x) => {
        if (x.status !== "active") return false;
        x.status = "done";
        x.updatedAt = nowIso();
      });
      continue;
    }

    const lead = e.leadId ? db.leads.find((l) => l.id === e.leadId) : undefined;
    const contact = await getContact(e.email);
    const vars = mailVars(
      {
        email: e.email,
        name: e.name ?? contact?.name,
        contactName: lead?.contactName ?? e.name ?? contact?.name,
        business: lead?.name ?? contact?.company,
        city: lead?.city,
        website: lead?.website,
        phone: lead?.phone ?? contact?.phone,
        props: { ...(contact?.props ?? {}), ...(e.vars ?? {}) },
      },
      profile
    );
    const body = renderTemplate(step.body, vars);
    // No subject on a later step: it's a reply in the same conversation.
    const inThread = !step.subject.trim() && Boolean(e.threadId);
    const subject = step.subject.trim() ? renderTemplate(step.subject, vars) : { text: subjectRe(e.lastSubject || seq.steps[0].subject || seq.name), missing: [] };
    const missing = [...new Set([...body.missing, ...subject.missing])];
    const automatic = seq.mode === "auto" && (!seq.createdBy.startsWith("agent:") || state.settings.agentsCanSend);
    const holdReason = !automatic
      ? undefined
      : missing.length
        ? `Fill in ${missing.map((m) => `{{${m}}}`).join(", ")} first`
        : !profile.mailingAddress.trim()
          ? "Add your postal address in Settings: follow-ups carry it at the bottom"
          : undefined;

    if (!automatic || holdReason) {
      await createDraft({
        channel: "email",
        leadId: lead?.id,
        leadName: lead?.name ?? e.name,
        to: e.email,
        subject: subject.text,
        body: body.text,
        rationale: `Follow-up ${e.step + 1} of ${seq.steps.length} in "${seq.name}"${holdReason ? `. Waiting: ${holdReason}` : ""}`,
        createdBy: senderOf(seq),
        threadId: inThread ? e.threadId : undefined,
        enrollmentId: e.id,
      });
      await patchEnrollment(e.id, (x) => {
        if (x.status !== "active" || x.step !== e.step) return false;
        x.status = "waiting";
        x.updatedAt = nowIso();
      });
      out.waiting++;
      continue;
    }

    if (room <= 0) break;
    // While this email is on its way, don't start the same step again.
    await patchEnrollment(e.id, (x) => {
      if (x.status !== "active" || x.step !== e.step) return false;
      x.nextAt = new Date(Date.now() + DAY_MS).toISOString();
    });
    try {
      const m = await queueOrSend(
        {
          to: { email: e.email, name: e.name },
          subject: subject.text,
          text: body.text,
          kind: "sequence",
          createdBy: senderOf(seq),
          leadId: lead?.id,
          sequenceId: seq.id,
          enrollmentId: e.id,
          step: e.step,
          threadId: inThread ? e.threadId : undefined,
          replyToGmailId: inThread ? e.lastGmailId : undefined,
          footer: true,
          idempotencyKey: `${e.id}:${e.step}`,
        },
        { base: opts.base, queue: true }
      );
      if (m.status === "sent") {
        out.sent++;
        room--;
      }
    } catch (err) {
      const code = err instanceof MailError ? err.code : "error";
      if (code === "suppressed" || code === "invalid") out.stopped += await stopEnrollments(e.email, err instanceof Error ? err.message : "Couldn't email them", seq.id);
    }
  }
  return out;
}
