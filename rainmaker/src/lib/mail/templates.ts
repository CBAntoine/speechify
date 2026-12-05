import "server-only";
import { newId, readDb } from "@/lib/store";
import { MailError } from "./google";
import { getContact, updateMail } from "./store";
import { mailVars, normEmail, renderTemplate } from "./text";
import type { MailTemplate } from "./types";

// Saved emails with {{first_name}}-style blanks that fill in per person.

export async function saveTemplate(input: { id?: string; name?: string; subject?: string; body?: string }, actor: string): Promise<MailTemplate> {
  return updateMail((mail) => {
    const at = new Date().toISOString();
    const name = input.name?.replace(/[\r\n]+/g, " ").trim().slice(0, 80);
    const subject = input.subject?.replace(/[\r\n]+/g, " ").trim().slice(0, 250);
    const body = input.body?.trim().slice(0, 20_000);
    if (input.id) {
      const t = mail.templates.find((x) => x.id === input.id);
      if (!t) throw new MailError("Template not found", "not_found");
      if (name) t.name = name;
      if (subject !== undefined) t.subject = subject;
      if (body) t.body = body;
      t.updatedAt = at;
      return structuredClone(t);
    }
    if (!body) throw new MailError("Write the email first", "invalid");
    if (mail.templates.length >= 100) throw new MailError("That's 100 templates, the most Rainmaker keeps. Delete one first.", "limit");
    const t: MailTemplate = { id: newId("tpl"), name: name || subject || "Template", subject: subject ?? "", body, createdBy: actor, createdAt: at, updatedAt: at };
    mail.templates.unshift(t);
    return structuredClone(t);
  });
}

export async function deleteTemplate(id: string): Promise<void> {
  const found = await updateMail((mail) => {
    const had = mail.templates.some((t) => t.id === id);
    mail.templates = mail.templates.filter((t) => t.id !== id);
    return had;
  });
  if (!found) throw new MailError("Template not found", "not_found");
}

/** A template filled in for one person (a lead, a contact, or just an address). */
export async function fillTemplate(
  tpl: Pick<MailTemplate, "subject" | "body">,
  who: { email?: string; leadId?: string; name?: string; vars?: Record<string, string> }
): Promise<{ subject: string; body: string; missing: string[] }> {
  const db = await readDb();
  const email = who.email ? normEmail(who.email) : undefined;
  const lead = who.leadId ? db.leads.find((l) => l.id === who.leadId) : email ? db.leads.find((l) => l.email && normEmail(l.email) === email) : undefined;
  const contact = email ?? lead?.email ? await getContact((email ?? lead?.email)!) : undefined;
  const vars = mailVars(
    {
      email: email ?? lead?.email,
      name: who.name ?? contact?.name,
      contactName: who.name ?? lead?.contactName ?? contact?.name,
      business: lead?.name ?? contact?.company,
      city: lead?.city,
      website: lead?.website,
      phone: lead?.phone ?? contact?.phone,
      props: { ...(contact?.props ?? {}), ...(who.vars ?? {}) },
    },
    db.profile
  );
  const s = renderTemplate(tpl.subject, vars);
  const b = renderTemplate(tpl.body, vars);
  return { subject: s.text, body: b.text, missing: [...new Set([...s.missing, ...b.missing])] };
}
