import "server-only";
import { getAsset } from "@/lib/assets";
import { getProfile, pushActivity } from "@/lib/repo";
import { listRecs } from "@/lib/records";
import { notConnected } from "@/lib/setup";
import { siteUrlStatic } from "@/lib/site";
import { newId } from "@/lib/store";
import { ensureLabel, getMessage as getGmailMessage, labelMessage, MailError, sendRaw } from "./google";
import { buildMime, type MimeAttachment } from "./mime";
import { dailyLimit, parseSendAt, recipientCount } from "./plan";
import { randomToken } from "./seal";
import { advanceEnrollment, getContact, getMessage, getSuppression, isAutomated, K, logEvent, mailState, patchEnrollment, patchMessage, patchThread, saveMessage, sentLastDay, stopEnrollments, updateMail, upsertContact } from "./store";
import { addPixel, escapeHtml, headerOf, htmlDocument, htmlToText, isEmail, normEmail, parseAddresses, textToHtml, trackLinks } from "./text";
import type { MailAddress, MailAttachmentRef, MailKind, MailMessage } from "./types";

// Sending: every email Rainmaker sends goes through here, whoever asked for
// it (the owner, an agent, Autopilot, a sequence or a newsletter). It's
// checked (address, do-not-email list, daily limit), written into a raw
// email with the signature, footer, open and click counting and an
// unsubscribe header, sent through Gmail, and logged.

export interface SendRequest {
  to: string | MailAddress | (string | MailAddress)[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  kind?: MailKind;
  /** "user", "copilot", "autopilot", "agent:<id>" or "system". */
  createdBy: string;
  leadId?: string;
  draftId?: string;
  broadcastId?: string;
  sequenceId?: string;
  enrollmentId?: string;
  step?: number;
  templateId?: string;
  tags?: string[];
  attachments?: MailAttachmentRef[];
  /** A future time schedules it. */
  sendAt?: string;
  threadId?: string;
  replyToGmailId?: string;
  idempotencyKey?: string;
  footer?: boolean;
  track?: Partial<MailMessage["track"]>;
}

const MAX_ATTACH_BYTES = 24 * 1024 * 1024;

function recipients(to: SendRequest["to"]): MailAddress[] {
  const list = Array.isArray(to) ? to : [to];
  const out: MailAddress[] = [];
  for (const t of list) {
    if (typeof t === "string") {
      const parsed = parseAddresses(t);
      if (!parsed.length) throw new MailError(`"${t.slice(0, 80)}" isn't an email address`, "invalid");
      out.push(...parsed);
    } else {
      const email = normEmail(t.email);
      if (!isEmail(email)) throw new MailError(`"${t.email.slice(0, 80)}" isn't an email address`, "invalid");
      out.push({ email, name: t.name?.trim() || undefined });
    }
  }
  const seen = new Set<string>();
  return out.filter((a) => (seen.has(a.email) ? false : (seen.add(a.email), true)));
}

const cleanList = (list?: string[]) => [...new Set((list ?? []).flatMap((x) => parseAddresses(x).map((a) => a.email)))];

/**
 * Create an email: sent now, or scheduled when sendAt is in the future.
 * With `queue`, a full day or a Gmail hiccup leaves it scheduled to try
 * again instead of throwing (for sequences, newsletters and Autopilot).
 */
export async function queueOrSend(req: SendRequest, opts: { base?: string; queue?: boolean } = {}): Promise<MailMessage> {
  const state = await mailState();
  if (!state.account) throw new MailError(notConnected("email"), "not_connected");
  const subject = req.subject.replace(/[\r\n]+/g, " ").trim().slice(0, 250);
  const text = req.text.replace(/\r\n?/g, "\n").trim();
  if (!subject) throw new MailError("Add a subject line first", "invalid");
  if (!text && !req.html) throw new MailError("The email has no words", "invalid");
  const kind = req.kind ?? "outreach";

  // Nobody who asked to stop, or whose address bounced. Receipts and
  // onboarding still reach customers who unsubscribed from marketing.
  const to: MailAddress[] = [];
  const blocked: string[] = [];
  for (const a of recipients(req.to)) {
    const why = await blockedReason(a.email, kind);
    if (why) blocked.push(`${a.email} (${why})`);
    else to.push(a);
  }
  if (!to.length) throw new MailError(blocked.length ? `Not sent: ${blocked.join(", ")}. Rainmaker won't email them; Email → Contacts can undo it.` : "Add who it's to", "suppressed");

  if (req.idempotencyKey) {
    const [dup] = await listRecs<MailMessage>(K.msg, { match: { idempotencyKey: req.idempotencyKey }, limit: 1 });
    if (dup && Date.now() - Date.parse(dup.createdAt) < 86_400_000) return dup;
  }

  const when = parseSendAt(req.sendAt, Date.now());
  if (when.error) throw new MailError(when.error, "invalid");
  const id = newId("msg");
  const now = new Date().toISOString();
  const msg: MailMessage = {
    id,
    token: `${id}.${randomToken(9)}`,
    kind,
    status: when.at ? "scheduled" : "sending",
    to,
    toEmail: to[0].email,
    cc: cleanList(req.cc),
    bcc: cleanList(req.bcc),
    replyTo: req.replyTo && isEmail(req.replyTo) ? normEmail(req.replyTo) : undefined,
    subject,
    text,
    html: req.html,
    attachments: req.attachments?.slice(0, 10),
    footer: req.footer,
    sendAt: when.at,
    createdAt: now,
    createdBy: req.createdBy,
    threadId: req.threadId,
    replyToGmailId: req.replyToGmailId,
    leadId: req.leadId,
    draftId: req.draftId,
    broadcastId: req.broadcastId,
    sequenceId: req.sequenceId,
    enrollmentId: req.enrollmentId,
    step: req.step,
    templateId: req.templateId,
    tags: req.tags?.map((t) => t.trim().slice(0, 40)).filter(Boolean).slice(0, 10),
    idempotencyKey: req.idempotencyKey,
    track: {
      opens: req.track?.opens ?? (kind !== "transactional" && kind !== "reply" && state.settings.trackOpens),
      clicks: req.track?.clicks ?? (kind !== "transactional" && state.settings.trackClicks),
    },
    opens: 0,
    clicks: 0,
  };
  await saveMessage(msg);
  if (msg.status === "scheduled") {
    await logEvent({ type: "scheduled", messageId: msg.id, email: msg.toEmail, leadId: msg.leadId, detail: msg.sendAt, broadcastId: msg.broadcastId, sequenceId: msg.sequenceId });
    return msg;
  }
  return deliver(msg.id, { base: opts.base, fromQueue: opts.queue });
}

/** Why an address can't be emailed now, or undefined when it can. */
async function blockedReason(email: string, kind: MailKind): Promise<string | undefined> {
  const s = await getSuppression(email);
  if (!s || (kind === "transactional" && s.reason !== "bounced")) return undefined;
  return s.reason === "bounced" ? "their address bounced" : "they asked not to be emailed";
}

/** Cancel a scheduled email. */
export async function cancelScheduled(id: string): Promise<MailMessage> {
  const m = await patchMessage(id, (x) => {
    if (x.status !== "scheduled") return false;
    x.status = "canceled";
  });
  if (!m) throw new MailError("Email not found", "not_found");
  if (m.status !== "canceled") throw new MailError(m.status === "sent" ? "It was already sent" : "Only scheduled emails can be canceled", "state");
  await logEvent({ type: "canceled", messageId: m.id, email: m.toEmail, leadId: m.leadId });
  return m;
}

/** Move a scheduled email to another time. */
export async function reschedule(id: string, sendAt: string): Promise<MailMessage> {
  const when = parseSendAt(sendAt, Date.now());
  if (when.error) throw new MailError(when.error, "invalid");
  const m = await patchMessage(id, (x) => {
    if (x.status !== "scheduled") return false;
    x.sendAt = when.at ?? new Date().toISOString();
  });
  if (!m || m.status !== "scheduled") throw new MailError("Only scheduled emails can be moved", "state");
  return m;
}

// Worth trying again later. Not "network": Gmail may have taken the email
// before the line dropped, and a second try could send it twice.
const TRANSIENT = new Set(["rate", "gmail_limit", "cap"]);

/**
 * Send a stored email now. From the queue (fromQueue), a full day or a
 * Gmail hiccup leaves it scheduled to try again; otherwise it throws.
 */
export async function deliver(id: string, opts: { base?: string; fromQueue?: boolean } = {}): Promise<MailMessage> {
  // Claim it, so two checks running at once can't both send it: only a
  // scheduled email, one just created, or (by hand) one that failed.
  let mine = false;
  const claimed = await patchMessage(id, (x) => {
    mine = false;
    const fresh = x.status === "sending" && !x.attempts;
    if (x.gmailId || !(x.status === "scheduled" || fresh || (x.status === "failed" && !opts.fromQueue))) return false;
    x.status = "sending";
    x.sendAt = new Date().toISOString();
    x.attempts = (x.attempts ?? 0) + 1;
    mine = true;
  });
  if (!claimed) throw new MailError("Email not found", "not_found");
  if (!mine) {
    if (opts.fromQueue) return claimed;
    throw new MailError(claimed.status === "sent" ? "It was already sent" : claimed.status === "sending" ? "It's being sent right now" : "It can't be sent from here", "state");
  }
  const msg = claimed;

  try {
    // Someone may have unsubscribed or bounced since it was scheduled.
    const why = (await Promise.all(msg.to.map((a) => blockedReason(a.email, msg.kind)))).filter(Boolean);
    if (why.length === msg.to.length) throw new MailError(`Not sent: ${why[0]}`, "suppressed");

    const state = await mailState();
    const account = state.account;
    if (!account) throw new MailError(notConnected("email"), "not_connected");
    if (account.error) throw new MailError(account.error, "reconnect");
    const { settings } = state;

    const used = await sentLastDay();
    const limit = dailyLimit(settings, account);
    const need = recipientCount(msg);
    if (used.all + need > limit)
      throw new MailError(`Your daily limit is reached: ${used.all} emails in the last 24 hours, of ${limit}. It can go out later (schedule it), or raise the limit in Email → Settings.`, "cap");
    if (isAutomated(msg.createdBy) && msg.kind !== "transactional" && used.agents + need > settings.agentDailyCap)
      throw new MailError(`Agents and Autopilot have sent ${used.agents} emails in the last 24 hours, their limit of ${settings.agentDailyCap} (Email → Settings).`, "cap");

    const profile = await getProfile();
    // Unsubscribe links and counting need this app's address, also when an agent sends with nobody visiting.
    const base = (opts.base ?? siteUrlStatic() ?? state.siteUrl)?.replace(/\/+$/, "");
    const fromEmail = (settings.sendAs && account.aliases?.some((a) => a.email === settings.sendAs) ? settings.sendAs : account.email).toLowerCase();
    const fromName = settings.fromName || profile.ownerName || account.name || profile.agencyName || "";
    const domain = fromEmail.split("@")[1] || "rainmaker.local";
    const unsubUrl = base ? `${base}/u/${msg.token}` : undefined;
    const oneClick = base ? `${base}/api/m/u/${msg.token}` : undefined;

    // Words: what was written, the signature, then the footer.
    const sigHtml = settings.signature && account.signature ? account.signature : "";
    const sigText = sigHtml ? htmlToText(sigHtml) : "";
    const footerLines = msg.footer ? [profile.agencyName, profile.mailingAddress, unsubUrl ? `Unsubscribe: ${unsubUrl}` : `To unsubscribe, reply "unsubscribe".`].filter(Boolean) : [];
    const text = [msg.text, sigText ? `--\n${sigText}` : "", footerLines.length ? `—\n${footerLines.join("\n")}` : ""].filter(Boolean).join("\n\n");

    let inner = msg.html ?? textToHtml(msg.text);
    if (sigHtml) inner += `<div style="margin-top:16px;color:#5f6368">--<br>${sigHtml}</div>`;
    if (footerLines.length) {
      const addr = [profile.agencyName, profile.mailingAddress].filter(Boolean).map((l) => escapeHtml(l).replace(/\n/g, "<br>")).join("<br>");
      inner += `<div style="margin-top:28px;padding-top:12px;border-top:1px solid #e5e7eb;color:#80868b;font-size:12px;line-height:1.5">${addr}${unsubUrl ? `<br><a href="${escapeHtml(unsubUrl)}" style="color:#80868b">Unsubscribe</a>` : ""}</div>`;
    }
    let html = htmlDocument(inner);
    let links: string[] = [];
    if (base && msg.track.clicks) {
      const t = trackLinks(html, (url) => (url.startsWith(base) ? undefined : `${base}/api/m/c/${msg.token}?u=${encodeURIComponent(url)}`));
      html = t.html;
      links = t.links;
    }
    if (base && msg.track.opens) html = addPixel(html, `${base}/api/m/o/${msg.token}`);

    // A reply goes into the same conversation, after the message it answers.
    let threadId = msg.threadId;
    let inReplyTo: string | undefined;
    let references: string | undefined;
    if (msg.replyToGmailId) {
      const orig = await getGmailMessage(msg.replyToGmailId, "metadata", ["Message-ID", "References"]).catch(() => undefined);
      if (orig) {
        threadId ??= orig.threadId;
        inReplyTo = headerOf(orig.payload, "Message-ID");
        references = [headerOf(orig.payload, "References"), inReplyTo].filter(Boolean).join(" ") || undefined;
      }
    }

    const attachments: MimeAttachment[] = [];
    let total = 0;
    for (const a of msg.attachments ?? []) {
      const asset = await getAsset(a.assetId);
      if (!asset) throw new MailError(`The attachment ${a.name} is missing`, "invalid");
      total += asset.bytes.length;
      if (total > MAX_ATTACH_BYTES) throw new MailError("Attachments add up to more than 24 MB, Gmail's limit", "invalid");
      attachments.push({ filename: a.name, contentType: a.type || asset.mime, content: new Uint8Array(asset.bytes) });
    }

    const headers: [string, string][] = [];
    if (msg.kind !== "reply" && msg.kind !== "transactional" && msg.kind !== "test") {
      headers.push(["List-Unsubscribe", [oneClick ? `<${oneClick}>` : "", `<mailto:${fromEmail}?subject=unsubscribe>`].filter(Boolean).join(", ")]);
      if (oneClick?.startsWith("https://")) headers.push(["List-Unsubscribe-Post", "List-Unsubscribe=One-Click"]);
    }
    if (msg.kind === "broadcast") headers.push(["Precedence", "bulk"]);

    const raw = buildMime({
      from: { email: fromEmail, name: fromName },
      to: msg.to,
      cc: msg.cc?.map((email) => ({ email })),
      bcc: msg.bcc?.map((email) => ({ email })),
      replyTo: (msg.replyTo || settings.replyTo) && (msg.replyTo || settings.replyTo) !== fromEmail ? { email: (msg.replyTo || settings.replyTo)! } : undefined,
      subject: msg.subject,
      text,
      html,
      messageId: `<${msg.id}.${randomToken(6)}@${domain}>`,
      inReplyTo,
      references,
      headers,
      attachments,
    });

    const sent = await sendRaw(raw, threadId);
    const done = await patchMessage(msg.id, (x) => {
      x.status = "sent";
      x.sentAt = new Date().toISOString();
      x.gmailId = sent.id;
      x.threadId = sent.threadId;
      x.links = links.length ? links : undefined;
      x.error = undefined;
    });
    await afterSend(done ?? msg, { email: fromEmail, name: fromName }, account.labelId, settings.label);
    return done ?? msg;
  } catch (err) {
    const e = err instanceof MailError ? err : new MailError(err instanceof Error ? err.message : String(err));
    const retry = opts.fromQueue && TRANSIENT.has(e.code) && (msg.attempts ?? 1) < 48;
    await patchMessage(msg.id, (x) => {
      x.status = retry ? "scheduled" : "failed";
      x.error = e.message;
      // A full day waits an hour; a hiccup a few minutes.
      if (retry) x.sendAt = new Date(Date.now() + (e.code === "cap" || e.code === "gmail_limit" ? 3_600_000 : 5 * 60_000)).toISOString();
    });
    if (!retry) {
      await logEvent({ type: "failed", messageId: msg.id, email: msg.toEmail, leadId: msg.leadId, detail: e.message, broadcastId: msg.broadcastId, sequenceId: msg.sequenceId }).catch(() => undefined);
      if (msg.enrollmentId) {
        // This person can't be emailed: stop their follow-ups. Otherwise (Gmail
        // or the connection) try that step again in a few hours.
        if (e.code === "suppressed" || e.code === "invalid") await stopEnrollments(msg.toEmail, e.message, msg.sequenceId).catch(() => undefined);
        else
          await patchEnrollment(msg.enrollmentId, (x) => {
            if (x.status !== "active") return false;
            x.nextAt = new Date(Date.now() + 6 * 3_600_000).toISOString();
          }).catch(() => undefined);
      }
    }
    if (opts.fromQueue) return (await getMessage(msg.id)) ?? msg;
    throw e;
  }
}

/** After a send: the log, the contact, the lead and its activity, the follow-ups, the conversation, the Gmail label. */
async function afterSend(m: MailMessage, from: MailAddress, labelId: string | undefined, label: boolean) {
  const now = new Date().toISOString();
  await advanceEnrollment(m).catch(() => undefined);
  if (m.threadId && m.gmailId) {
    await patchThread(m.threadId, (t) => {
      if (t.messages.some((x) => x.gmailId === m.gmailId)) return false;
      t.messages.push({ gmailId: m.gmailId!, at: m.sentAt ?? now, from, to: m.to.map((a) => a.email), subject: m.subject, text: m.text.slice(0, 8000), direction: "out" });
      t.lastAt = m.sentAt ?? now;
      t.lastFrom = "us";
      t.status = "handled";
      t.updatedAt = now;
    }).catch(() => undefined);
  }
  await logEvent({ type: "sent", messageId: m.id, email: m.toEmail, leadId: m.leadId, broadcastId: m.broadcastId, sequenceId: m.sequenceId }).catch(() => undefined);
  for (const a of m.to) {
    const existing = await getContact(a.email).catch(() => undefined);
    await upsertContact({ email: a.email, name: a.name, leadId: m.leadId, source: existing?.source ?? (m.leadId ? "lead" : "sent") }, (c) => {
      c.lastSentAt = now;
      c.sent += 1;
    }).catch(() => undefined);
  }
  await updateMail((_mail, db) => {
    const lead = m.leadId ? db.leads.find((l) => l.id === m.leadId) : db.leads.find((l) => l.email && normEmail(l.email) === m.toEmail);
    if (!lead) return;
    lead.lastContactAt = now;
    if (lead.stage === "new" && m.kind !== "transactional") lead.stage = "contacted";
    lead.updatedAt = now;
    // A draft's send is logged by the Inbox; a newsletter would flood the log.
    if (m.kind !== "broadcast" && !m.draftId) {
      const who = m.createdBy.startsWith("agent:") ? m.createdBy.slice(6) : undefined;
      pushActivity(db, { kind: "draft", text: `Emailed ${lead.name}: “${m.subject}”`, leadId: lead.id, agentId: who });
    }
  }).catch(() => undefined);
  if (label && m.gmailId) {
    try {
      const id = labelId ?? (await ensureLabel("Rainmaker"));
      if (!labelId) await updateMail((mail) => void (mail.account && (mail.account.labelId = id)));
      await labelMessage(m.gmailId, [id]);
    } catch {
      // A label is a nicety; the email went out.
    }
  }
}
