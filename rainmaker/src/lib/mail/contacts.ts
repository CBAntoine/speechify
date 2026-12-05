import "server-only";
import { deleteRec, listRecs } from "@/lib/records";
import { readDb } from "@/lib/store";
import { MailError } from "./google";
import { contactsFromText } from "./plan";
import { getContact, K, updateMail, upsertContact } from "./store";
import { isEmail, normEmail } from "./text";
import type { ContactSource, MailContact } from "./types";

// Contacts and lists (Resend calls lists "segments"). Leads with an email
// and paying customers are kept on the "Leads" and "Customers" lists.

export const LEADS_LIST = "Leads";
export const CUSTOMERS_LIST = "Customers";
const RESERVED = new Set(["all"]);

export interface ContactInput {
  email: string;
  name?: string;
  company?: string;
  phone?: string;
  lists?: string[];
  props?: Record<string, string>;
  leadId?: string;
}

export async function listContacts(q: { list?: string; search?: string; limit?: number } = {}): Promise<{ contacts: MailContact[]; total: number }> {
  const all = await listRecs<MailContact>(K.contact, { limit: 5000 });
  const list = q.list?.trim().toLowerCase();
  const words = q.search?.trim().toLowerCase();
  const hits = all.filter(
    (c) =>
      (!list || list === "all" || c.lists.some((l) => l.toLowerCase() === list)) &&
      (!words || [c.email, c.name, c.company].some((v) => v?.toLowerCase().includes(words)))
  );
  hits.sort((a, b) => (b.lastReplyAt ?? b.lastSentAt ?? b.updatedAt).localeCompare(a.lastReplyAt ?? a.lastSentAt ?? a.updatedAt));
  return { contacts: hits.slice(0, Math.min(1000, q.limit ?? 200)), total: hits.length };
}

/** Make sure list names exist (in the order first used). */
export async function ensureLists(names: string[]): Promise<void> {
  const clean = names.map((n) => n.trim().slice(0, 60)).filter((n) => n && !RESERVED.has(n.toLowerCase()));
  if (!clean.length) return;
  await updateMail((mail) => {
    for (const n of clean) if (!mail.lists.some((l) => l.toLowerCase() === n.toLowerCase())) mail.lists.push(n);
    if (mail.lists.length > 100) mail.lists = mail.lists.slice(-100);
  });
}

export async function addContacts(people: ContactInput[], source: ContactSource, list?: string): Promise<{ added: number; updated: number; skipped: string[] }> {
  let added = 0;
  let updated = 0;
  const skipped: string[] = [];
  const lists = list?.trim() ? [list.trim()] : [];
  if (lists.some((l) => RESERVED.has(l.toLowerCase()))) throw new MailError(`"${list}" is a reserved name; pick another`, "invalid");
  for (const p of people.slice(0, 5000)) {
    const email = normEmail(p.email);
    if (!isEmail(email)) {
      skipped.push(p.email);
      continue;
    }
    const before = await getContact(email);
    await upsertContact({ email, name: p.name, company: p.company, phone: p.phone, leadId: p.leadId, props: p.props, lists: [...lists, ...(p.lists ?? [])], source: before?.source ?? source });
    if (before) updated++;
    else added++;
  }
  await ensureLists([...lists, ...people.flatMap((p) => p.lists ?? [])]);
  return { added, updated, skipped };
}

/** Import pasted or uploaded contacts (CSV with headers, or one email per line). */
export async function importContacts(text: string, list?: string): Promise<{ added: number; updated: number; skipped: number }> {
  const { rows, skipped } = contactsFromText(text, 5000);
  if (!rows.length) throw new MailError("No email addresses found. Paste one per line, or a CSV with an email column.", "invalid");
  const r = await addContacts(rows, "import", list);
  return { added: r.added, updated: r.updated, skipped: skipped + r.skipped.length };
}

/** Change a contact: name, company, phone, lists (replaced), extra fields. */
export async function editContact(email: string, patch: Partial<Pick<MailContact, "name" | "company" | "phone" | "lists" | "props">>): Promise<MailContact> {
  const before = await getContact(email);
  if (!before) throw new MailError("Contact not found", "not_found");
  const lists = patch.lists?.map((l) => l.trim().slice(0, 60)).filter((l) => l && !RESERVED.has(l.toLowerCase()));
  const c = await upsertContact({ email, source: before.source }, (x) => {
    if (patch.name !== undefined) x.name = patch.name.trim().slice(0, 120) || undefined;
    if (patch.company !== undefined) x.company = patch.company.trim().slice(0, 160) || undefined;
    if (patch.phone !== undefined) x.phone = patch.phone.trim().slice(0, 40) || undefined;
    if (lists) x.lists = [...new Set(lists)];
    if (patch.props) x.props = Object.fromEntries(Object.entries(patch.props).filter(([k, v]) => k.trim() && v !== undefined).slice(0, 30).map(([k, v]) => [k.trim().slice(0, 40), String(v).slice(0, 300)]));
  });
  if (lists) await ensureLists(lists);
  return c!;
}

export async function deleteContact(email: string): Promise<void> {
  await deleteRec(K.contact, normEmail(email));
}

/** Add or rename a list. Renaming moves everyone on it. */
export async function saveList(name: string, from?: string): Promise<string[]> {
  const n = name.trim().slice(0, 60);
  if (!n) throw new MailError("Name the list", "invalid");
  if (RESERVED.has(n.toLowerCase())) throw new MailError(`"${n}" is a reserved name; pick another`, "invalid");
  if (from) {
    const { contacts } = await listContacts({ list: from, limit: 1000 });
    for (const c of contacts) {
      await upsertContact({ email: c.email, source: c.source }, (x) => {
        x.lists = [...new Set(x.lists.map((l) => (l.toLowerCase() === from.toLowerCase() ? n : l)))];
      });
    }
  }
  return updateMail((mail) => {
    if (from) mail.lists = mail.lists.filter((l) => l.toLowerCase() !== from.toLowerCase());
    if (!mail.lists.some((l) => l.toLowerCase() === n.toLowerCase())) mail.lists.push(n);
    return [...mail.lists];
  });
}

/** Delete a list. The contacts stay; they're just not on it any more. */
export async function deleteList(name: string): Promise<string[]> {
  const { contacts } = await listContacts({ list: name, limit: 1000 });
  for (const c of contacts) {
    await upsertContact({ email: c.email, source: c.source }, (x) => {
      x.lists = x.lists.filter((l) => l.toLowerCase() !== name.toLowerCase());
    });
  }
  return updateMail((mail) => {
    mail.lists = mail.lists.filter((l) => l.toLowerCase() !== name.toLowerCase());
    return [...mail.lists];
  });
}

/** Put leads that have an email, and paying customers, into contacts. */
export async function syncPipelineContacts(): Promise<{ leads: number; customers: number }> {
  const db = await readDb();
  const leads = db.leads.filter((l) => !l.sample && l.email && isEmail(normEmail(l.email)));
  const customers = db.orders.filter((o) => !o.test && o.email && o.status !== "pending" && isEmail(normEmail(o.email)));
  const r1 = await addContacts(
    leads.map((l) => ({ email: l.email!, name: l.contactName, company: l.name, phone: l.phone, leadId: l.id })),
    "lead",
    LEADS_LIST
  );
  const r2 = await addContacts(
    customers.map((o) => ({ email: o.email!, name: o.name })),
    "customer",
    CUSTOMERS_LIST
  );
  return { leads: r1.added + r1.updated, customers: r2.added + r2.updated };
}
