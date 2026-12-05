import { HttpError, readBody, route } from "@/lib/http";
import { wantsFooter } from "@/lib/mail/actions";
import { MailError } from "@/lib/mail/google";
import { listRecs } from "@/lib/records";
import { queueOrSend, type SendRequest } from "@/lib/mail/send";
import { K, mailState } from "@/lib/mail/store";
import { fillTemplate } from "@/lib/mail/templates";
import { parseAddresses } from "@/lib/mail/text";
import type { MailAttachmentRef, MailKind, MailMessage } from "@/lib/mail/types";
import { siteUrl } from "@/lib/site";

// Emails: the list (sent, scheduled, failed), and sending one or a batch.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const STATUSES = ["scheduled", "sending", "sent", "failed", "canceled"];
const KINDS = ["outreach", "reply", "sequence", "broadcast", "transactional", "test"];

/** A list row: the email without its full words. */
function row(m: MailMessage) {
  const { text, html: _html, token: _token, ...rest } = m;
  return { ...rest, preview: text.slice(0, 200) };
}

export const GET = route(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  const status = q.get("status") ?? "";
  const kind = q.get("kind") ?? "";
  const leadId = q.get("leadId") ?? "";
  const words = (q.get("q") ?? "").trim().toLowerCase();
  const match: Record<string, string> = {};
  if (STATUSES.includes(status)) match.status = status;
  if (KINDS.includes(kind)) match.kind = kind;
  if (leadId) match.leadId = leadId;
  const limit = Math.min(200, Math.max(1, Number(q.get("limit")) || 50));
  let list = await listRecs<MailMessage>(K.msg, { match: Object.keys(match).length ? match : undefined, before: q.get("before") || undefined, limit: words ? 1000 : limit });
  if (words) list = list.filter((m) => m.toEmail.includes(words) || m.subject.toLowerCase().includes(words) || m.to.some((a) => a.name?.toLowerCase().includes(words))).slice(0, limit);
  return Response.json({ messages: list.map(row), next: list.length === limit ? list[list.length - 1].createdAt : null });
});

interface ComposeBody {
  to?: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  replyTo?: string;
  subject?: string;
  text?: string;
  html?: string;
  sendAt?: string;
  attachments?: MailAttachmentRef[];
  templateId?: string;
  leadId?: string;
  tags?: string[];
  idempotencyKey?: string;
  kind?: MailKind;
  footer?: boolean;
}

const asList = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

async function compose(b: ComposeBody, base: string): Promise<MailMessage> {
  const to = asList(b.to).flatMap((t) => parseAddresses(t));
  if (!to.length) throw new MailError("Add who it's to", "invalid");
  if (to.length > 50) throw new MailError("At most 50 people in To; for more, send a newsletter", "invalid");
  let subject = b.subject ?? "";
  let text = b.text ?? "";
  // {{blanks}} are filled in for the person it's to: from a template, or typed in.
  if (b.templateId || /\{\{/.test(`${subject} ${text}`)) {
    const tpl = b.templateId ? (await mailState()).templates.find((t) => t.id === b.templateId) : undefined;
    if (b.templateId && !tpl) throw new MailError("Template not found", "not_found");
    if (to.length > 1) throw new MailError("Blanks like {{first_name}} fill in for one person at a time. Send it to one person, or use a newsletter for many.", "invalid");
    const filled = await fillTemplate({ subject: subject || tpl?.subject || "", body: text || tpl?.body || "" }, { email: to[0].email, leadId: b.leadId, name: to[0].name });
    if (filled.missing.length) throw new MailError(`Fill in ${filled.missing.map((m) => `{{${m}}}`).join(", ")} first`, "invalid");
    subject = filled.subject;
    text = filled.body;
  }
  const kind: MailKind = b.kind === "transactional" ? "transactional" : "outreach";
  const req: SendRequest = {
    to,
    cc: asList(b.cc),
    bcc: asList(b.bcc),
    replyTo: b.replyTo,
    subject,
    text,
    html: b.html,
    kind,
    createdBy: "user",
    leadId: b.leadId,
    attachments: b.attachments,
    sendAt: b.sendAt,
    tags: b.tags,
    idempotencyKey: b.idempotencyKey,
    footer: b.footer ?? (kind === "outreach" && to.length === 1 ? await wantsFooter(to[0].email, text, b.leadId, false) : false),
  };
  return queueOrSend(req, { base });
}

export const POST = route(async (req: Request) => {
  const base = siteUrl(req);
  const b = await readBody<ComposeBody & { batch?: ComposeBody[] }>(req);
  if (Array.isArray(b.batch)) {
    if (b.batch.length > 100) throw new HttpError(400, "At most 100 emails in one batch");
    const results: { ok: boolean; id?: string; status?: string; error?: string }[] = [];
    for (const item of b.batch) {
      try {
        const m = await compose(item, base);
        results.push({ ok: true, id: m.id, status: m.status });
      } catch (err) {
        results.push({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }
    return Response.json({ results });
  }
  const m = await compose(b, base);
  return Response.json({ message: row(m) });
});
