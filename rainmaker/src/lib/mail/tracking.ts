import "server-only";
import { pushActivity } from "@/lib/repo";
import { getContact, logEvent, messageByToken, patchMessage, stopEnrollments, suppress, updateMail, upsertContact } from "./store";

// What happens when someone opens an email (its tiny picture loads), clicks
// one of its links, or unsubscribes. Every link carries the email's secret,
// so nobody can fake these for someone else's email.

/** A transparent 1×1 GIF. */
export const PIXEL = new Uint8Array(Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"));

export async function recordOpen(token: string): Promise<void> {
  const m = await messageByToken(token);
  if (!m || m.status !== "sent") return;
  // Some mail servers fetch pictures the moment an email arrives; that isn't a person.
  if (m.sentAt && Date.now() - Date.parse(m.sentAt) < 5_000) return;
  const now = new Date().toISOString();
  let first = false;
  await patchMessage(m.id, (x) => {
    first = !x.firstOpenAt;
    x.opens = (x.opens ?? 0) + 1;
    x.firstOpenAt ??= now;
    x.lastOpenAt = now;
  });
  if (!first) return;
  await logEvent({ type: "opened", messageId: m.id, email: m.toEmail, leadId: m.leadId, broadcastId: m.broadcastId, sequenceId: m.sequenceId });
  const c = await getContact(m.toEmail);
  if (c)
    await upsertContact({ email: m.toEmail, source: c.source }, (x) => {
      x.opens += 1;
    });
}

/** The address to send the clicker to, when it's one of the email's own links. */
export async function recordClick(token: string, url: string): Promise<string | undefined> {
  const m = await messageByToken(token);
  if (!m || !m.links?.includes(url)) return undefined;
  const now = new Date().toISOString();
  let firstForLink = false;
  let firstEver = false;
  await patchMessage(m.id, (x) => {
    firstEver = !x.firstClickAt;
    firstForLink = !(x.clicked ?? []).includes(url);
    x.clicks = (x.clicks ?? 0) + 1;
    x.firstClickAt ??= now;
    if (firstForLink) x.clicked = [...(x.clicked ?? []), url].slice(0, 50);
    // A click means it was opened, even with pictures off.
    x.firstOpenAt ??= now;
  });
  if (firstForLink) await logEvent({ type: "clicked", messageId: m.id, email: m.toEmail, leadId: m.leadId, url, broadcastId: m.broadcastId, sequenceId: m.sequenceId });
  if (firstEver) {
    const c = await getContact(m.toEmail);
    if (c)
      await upsertContact({ email: m.toEmail, source: c.source }, (x) => {
        x.clicks += 1;
      });
  }
  return url;
}

/** Unsubscribe the person an email went to. */
export async function unsubscribeByToken(token: string, how: "link" | "one-click"): Promise<{ ok: boolean; email?: string }> {
  const m = await messageByToken(token);
  if (!m) return { ok: false };
  const email = m.toEmail;
  const first = !m.unsubscribedAt;
  await suppress(email, "unsubscribed", how === "one-click" ? "Unsubscribed from their email app" : "Unsubscribe link", m.id);
  await patchMessage(m.id, (x) => {
    if (x.unsubscribedAt) return false;
    x.unsubscribedAt = new Date().toISOString();
  });
  await stopEnrollments(email, "Unsubscribed");
  if (first) {
    await logEvent({ type: "unsubscribed", messageId: m.id, email, leadId: m.leadId, broadcastId: m.broadcastId, sequenceId: m.sequenceId, detail: how });
    await updateMail((_mail, db) => {
      const lead = m.leadId ? db.leads.find((l) => l.id === m.leadId) : undefined;
      pushActivity(db, { kind: "system", text: `${lead?.name ?? email} unsubscribed from your emails`, leadId: lead?.id });
    });
  }
  return { ok: true, email };
}

/** j•••@example.com: enough to recognise, not enough to harvest. */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return "your address";
  return `${user.slice(0, 1)}•••@${domain}`;
}
