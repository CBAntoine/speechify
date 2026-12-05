"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Ban, FileText, LoaderCircle, MailPlus, Pencil, Plus, Search, Trash2, Upload, Users, X } from "lucide-react";
import { api, Drawer, Modal, useToast } from "@/components/client";
import { Empty } from "@/components/ui";
import { timeAgo } from "@/lib/format";
import type { MailContact, MailSuppression, MailTemplate } from "@/lib/mail/types";
import type { ComposeStart } from "./Compose";
import { errText, fullWhen, Outcome, Section, type MessageRow, type Overview } from "./shared";

// Who Rainmaker emails (contacts and lists), who it never emails (the
// do-not-email list), and saved emails with blanks (templates).

const REASON: Record<MailSuppression["reason"], string> = {
  unsubscribed: "Unsubscribed",
  bounced: "Address bounced",
  asked: "Asked not to be emailed",
  complaint: "Marked it as spam",
  manual: "Added by you",
};

const SOURCE: Record<MailContact["source"], string> = {
  lead: "From your pipeline",
  customer: "A customer",
  import: "Imported",
  manual: "Added by you",
  agent: "Added by an agent",
  reply: "Wrote to you",
  sent: "You emailed them",
};

export function ContactsTab({ ov, reload, write }: { ov: Overview; reload: () => Promise<void>; write: (s?: ComposeStart) => void }) {
  const [part, setPart] = useState<"contacts" | "dne">("contacts");
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="seg" role="group" aria-label="Show">
        <button aria-pressed={part === "contacts"} onClick={() => setPart("contacts")}>
          Contacts {ov.counts.contacts ? <span className="faint">{ov.counts.contacts}</span> : null}
        </button>
        <button aria-pressed={part === "dne"} onClick={() => setPart("dne")}>
          Do not email {ov.counts.doNotEmail ? <span className="faint">{ov.counts.doNotEmail}</span> : null}
        </button>
      </div>
      {part === "contacts" ? <Contacts ov={ov} reload={reload} write={write} /> : <DoNotEmail reload={reload} />}
    </div>
  );
}

function Contacts({ ov, reload, write }: { ov: Overview; reload: () => Promise<void>; write: (s?: ComposeStart) => void }) {
  const toast = useToast();
  const [list, setList] = useState("");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<MailContact[] | null>(null);
  const [total, setTotal] = useState(0);
  const [lists, setLists] = useState<string[]>(ov.lists);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: "300" });
      if (list) params.set("list", list);
      if (q.trim()) params.set("q", q.trim());
      const r = await api<{ contacts: MailContact[]; total: number; lists: string[] }>(`/api/mail/contacts?${params}`);
      setRows(r.contacts);
      setTotal(r.total);
      setLists(r.lists);
    } catch (e) {
      toast(errText(e), "error");
      setRows((x) => x ?? []);
    }
  }, [list, q, toast]);

  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const changed = async () => {
    await Promise.all([load(), reload()]);
  };

  async function fromPipeline() {
    setBusy("pipeline");
    try {
      const r = await api<{ leads: number; customers: number }>("/api/mail/contacts", { method: "POST", json: { fromPipeline: true } });
      toast(`Brought in ${r.leads} lead${r.leads === 1 ? "" : "s"} and ${r.customers} customer${r.customers === 1 ? "" : "s"} with an email address.`);
      await changed();
    } catch (e) {
      toast(errText(e), "error");
    } finally {
      setBusy("");
    }
  }

  async function newList() {
    const name = prompt("Name the new list (for example: Past clients)")?.trim();
    if (!name) return;
    try {
      setLists((await api<{ lists: string[] }>("/api/mail/lists", { method: "POST", json: { name } })).lists);
      setList(name);
      await reload();
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  async function renameList() {
    const name = prompt(`Rename "${list}" to`, list)?.trim();
    if (!name || name === list) return;
    try {
      setLists((await api<{ lists: string[] }>("/api/mail/lists", { method: "POST", json: { name, from: list } })).lists);
      setList(name);
      await reload();
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  async function deleteList() {
    if (!confirm(`Delete the list "${list}"? The contacts stay; they just aren't on this list any more.`)) return;
    try {
      setLists((await api<{ lists: string[] }>(`/api/mail/lists?name=${encodeURIComponent(list)}`, { method: "DELETE" })).lists);
      setList("");
      await reload();
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <button className="btn primary" onClick={() => setAdding(true)}>
          <Plus size={15} /> Add contacts
        </button>
        <button className="btn" onClick={() => void fromPipeline()} disabled={Boolean(busy)}>
          {busy === "pipeline" ? <LoaderCircle size={15} className="spin" /> : <Users size={15} />} Bring in leads and customers
        </button>
        <button className="btn ghost" onClick={() => void newList()}>
          New list
        </button>
      </div>

      <div className="chips" role="group" aria-label="Lists">
        <button className="chip" aria-pressed={!list} onClick={() => setList("")} style={!list ? { background: "var(--brand-soft)", color: "var(--brand-ink)" } : undefined}>
          Everyone
        </button>
        {lists.map((n) => (
          <button key={n} className="chip" aria-pressed={list === n} onClick={() => setList(n)} style={list === n ? { background: "var(--brand-soft)", color: "var(--brand-ink)" } : undefined}>
            {n}
          </button>
        ))}
      </div>

      <section className="card">
        <div className="card-head" style={{ gap: 10 }}>
          <label className="row" style={{ gap: 6, flex: 1 }}>
            <Search size={15} className="faint" />
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, email or business" aria-label="Search contacts" />
          </label>
          {list && (
            <>
              <button className="btn sm ghost" onClick={() => void renameList()}>
                Rename list
              </button>
              <button className="btn sm ghost" onClick={() => void deleteList()} aria-label={`Delete the list ${list}`}>
                <Trash2 size={14} />
              </button>
            </>
          )}
        </div>
        {rows === null ? (
          <div className="card-pad faint small">
            <LoaderCircle size={14} className="spin" /> Loading…
          </div>
        ) : rows.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Contact</th>
                  <th>Lists</th>
                  <th>Emails</th>
                  <th>Last emailed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.email} onClick={() => setOpen(c.email)} style={{ cursor: "pointer" }}>
                    <td>
                      <div className="truncate" style={{ maxWidth: 260 }}>
                        <b className="small">{c.name || c.email}</b>
                        {c.unsubscribedAt && <span className="badge warm" style={{ marginLeft: 6 }}>Unsubscribed</span>}
                        {c.bouncedAt && <span className="badge hot" style={{ marginLeft: 6 }}>Bounced</span>}
                      </div>
                      <div className="faint small truncate" style={{ maxWidth: 260 }}>
                        {c.name ? c.email : ""}
                        {c.company ? `${c.name ? " · " : ""}${c.company}` : ""}
                      </div>
                    </td>
                    <td className="small">{c.lists.length ? c.lists.join(", ") : <span className="faint">—</span>}</td>
                    <td className="small nowrap">
                      {c.sent} sent{c.replies ? `, ${c.replies} repl${c.replies === 1 ? "y" : "ies"}` : ""}
                    </td>
                    <td className="small nowrap faint">{c.lastSentAt ? timeAgo(c.lastSentAt) : "Never"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {total > rows.length && <div className="card-pad faint small">Showing {rows.length} of {total}. Search to find someone.</div>}
          </div>
        ) : (
          <Empty icon={<Users size={18} />} title={q || list ? "Nobody matches" : "No contacts yet"} compact>
            {q || list ? undefined : "Bring in your leads and customers, or paste a list. Newsletters go to contacts."}
          </Empty>
        )}
      </section>

      <AddContacts open={adding} onClose={() => setAdding(false)} lists={lists} startList={list} onDone={changed} />
      <ContactDrawer email={open} lists={lists} onClose={() => setOpen(null)} onChanged={changed} write={write} />
    </div>
  );
}

function AddContacts({ open, onClose, lists, startList, onDone }: { open: boolean; onClose: () => void; lists: string[]; startList: string; onDone: () => Promise<void> }) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [list, setList] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      setText("");
      setList(startList);
    }
  }, [open, startList]);

  async function readFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return toast("That file is over 5 MB. Split it into smaller files.", "error");
    setText(await f.text());
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ added: number; updated: number; skipped: number }>("/api/mail/contacts", { method: "POST", json: { text, list: list.trim() || undefined } });
      toast(`Added ${r.added}, updated ${r.updated}${r.skipped ? `, skipped ${r.skipped} that weren't email addresses` : ""}.`);
      onClose();
      await onDone();
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} label="Add contacts">
      <form onSubmit={add}>
        <div className="card-head">
          <h2>Add contacts</h2>
          <button type="button" className="btn ghost icon sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="card-body stack" style={{ gap: 14 }}>
          <label className="field">
            <span>Paste addresses, one per line, or a spreadsheet saved as CSV</span>
            <textarea className="textarea mono" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={"jane@bakery.ca\nname,email,company\nSam Lee,sam@plumbing.com,Lee Plumbing"} required />
          </label>
          <div>
            <input ref={file} type="file" accept=".csv,.txt,text/csv,text/plain" hidden onChange={(e) => void readFile(e.target.files?.[0])} />
            <button type="button" className="btn sm" onClick={() => file.current?.click()}>
              <Upload size={14} /> Pick a CSV file
            </button>
          </div>
          <label className="field">
            <span>Put them on a list (optional)</span>
            <input className="input" list="mail-lists" value={list} onChange={(e) => setList(e.target.value)} placeholder="Pick a list, or type a new name" maxLength={60} />
            <datalist id="mail-lists">
              {lists.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </label>
          <div className="faint small">Only add people who agreed to hear from you, or businesses whose address is public for this kind of email. Anyone on the do-not-email list stays there.</div>
          <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
            <button type="button" className="btn ghost" onClick={onClose}>
              Close
            </button>
            <button type="submit" className="btn primary" disabled={busy || !text.trim()}>
              {busy && <LoaderCircle size={15} className="spin" />} Add them
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function ContactDrawer({ email, lists, onClose, onChanged, write }: { email: string | null; lists: string[]; onClose: () => void; onChanged: () => Promise<void>; write: (s?: ComposeStart) => void }) {
  const toast = useToast();
  const [data, setData] = useState<{ contact: MailContact; suppression: MailSuppression | null; messages: MessageRow[] } | null>(null);
  const [f, setF] = useState({ name: "", company: "", phone: "", lists: [] as string[] });
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    if (!email) return;
    try {
      const r = await api<{ contact: MailContact; suppression: MailSuppression | null; messages: MessageRow[] }>(`/api/mail/contacts/${encodeURIComponent(email)}`);
      setData(r);
      setF({ name: r.contact.name ?? "", company: r.contact.company ?? "", phone: r.contact.phone ?? "", lists: r.contact.lists });
    } catch (e) {
      toast(errText(e), "error");
    }
  }, [email, toast]);
  useEffect(() => {
    setData(null);
    void load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!email) return;
    setBusy("save");
    try {
      await api(`/api/mail/contacts/${encodeURIComponent(email)}`, { method: "PATCH", json: f });
      toast("Saved");
      await Promise.all([load(), onChanged()]);
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy("");
    }
  }

  async function never() {
    if (!email || !confirm(`Never email ${email} again? Their follow-ups stop too.`)) return;
    setBusy("never");
    try {
      await api("/api/mail/suppressions", { method: "POST", json: { email, note: "Added from Contacts" } });
      await Promise.all([load(), onChanged()]);
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy("");
    }
  }

  async function remove() {
    if (!email || !confirm(`Remove ${email} from your contacts? Emails already sent stay in Sent.`)) return;
    try {
      await api(`/api/mail/contacts/${encodeURIComponent(email)}`, { method: "DELETE" });
      onClose();
      await onChanged();
    } catch (err) {
      toast(errText(err), "error");
    }
  }

  const c = data?.contact;
  return (
    <Drawer open={email !== null} onClose={onClose} label="Contact">
      <div className="drawer-head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 className="truncate">{c?.name || email}</h2>
          <div className="faint small truncate">{c ? `${email} · ${SOURCE[c.source] ?? ""}` : email}</div>
        </div>
        <button type="button" className="btn ghost icon sm" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      </div>
      <div className="drawer-body stack" style={{ gap: 14 }}>
        {!data || !c ? (
          <div className="faint small">
            <LoaderCircle size={14} className="spin" /> Loading…
          </div>
        ) : (
          <>
            {data.suppression && (
              <div className="tip warn">
                <Ban size={16} />
                <div>
                  Rainmaker won&apos;t email them: {REASON[data.suppression.reason].toLowerCase()} ({fullWhen(data.suppression.at)}). Manage it under Do not email.
                </div>
              </div>
            )}
            <div className="row wrap" style={{ gap: 8 }}>
              {!data.suppression && (
                <button className="btn sm primary" onClick={() => write({ to: c.email, leadId: c.leadId })}>
                  <MailPlus size={14} /> Write to them
                </button>
              )}
              {!data.suppression && (
                <button className="btn sm ghost" onClick={() => void never()} disabled={Boolean(busy)}>
                  <Ban size={14} /> Never email them
                </button>
              )}
              <button className="btn sm ghost" onClick={() => void remove()}>
                <Trash2 size={14} /> Remove
              </button>
            </div>
            <form onSubmit={save} className="stack" style={{ gap: 12 }}>
              <div className="grid-2">
                <label className="field">
                  <span>Name</span>
                  <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} />
                </label>
                <label className="field">
                  <span>Business</span>
                  <input className="input" value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} maxLength={160} />
                </label>
                <label className="field">
                  <span>Phone</span>
                  <input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={40} inputMode="tel" />
                </label>
              </div>
              {lists.length > 0 && (
                <div className="field">
                  <span>Lists</span>
                  <div className="row wrap" style={{ gap: 10 }}>
                    {lists.map((n) => (
                      <label key={n} className="check small">
                        <input type="checkbox" checked={f.lists.includes(n)} onChange={(e) => setF({ ...f, lists: e.target.checked ? [...f.lists, n] : f.lists.filter((x) => x !== n) })} /> {n}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <button className="btn sm" type="submit" disabled={Boolean(busy)}>
                  {busy === "save" && <LoaderCircle size={14} className="spin" />} Save
                </button>
              </div>
            </form>
            <div className="faint small">
              {c.sent} sent · {c.opens} opens · {c.replies} replies{c.lastReplyAt ? ` · last reply ${timeAgo(c.lastReplyAt)}` : ""}
            </div>
            {data.messages.length > 0 && (
              <div className="list card">
                {data.messages.map((m) => (
                  <div key={m.id} className="list-item" style={{ cursor: "default" }}>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span className="small truncate" style={{ display: "block" }}>
                        {m.subject}
                      </span>
                      <span className="faint small">{fullWhen(m.sentAt ?? m.sendAt ?? m.createdAt)}</span>
                    </span>
                    <Outcome m={m} />
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}

function DoNotEmail({ reload }: { reload: () => Promise<void> }) {
  const toast = useToast();
  const [rows, setRows] = useState<MailSuppression[] | null>(null);
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows((await api<{ suppressions: MailSuppression[] }>("/api/mail/suppressions")).suppressions);
    } catch (e) {
      toast(errText(e), "error");
      setRows([]);
    }
  }, [toast]);
  useEffect(() => void load(), [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/api/mail/suppressions", { method: "POST", json: { email, note } });
      setEmail("");
      setNote("");
      await Promise.all([load(), reload()]);
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function remove(s: MailSuppression) {
    const msg =
      s.reason === "manual"
        ? `Take ${s.email} off the do-not-email list?`
        : `${s.email}: ${REASON[s.reason].toLowerCase()}. Only take them off if they asked to hear from you again. Take them off?`;
    if (!confirm(msg)) return;
    try {
      await api(`/api/mail/suppressions?email=${encodeURIComponent(s.email)}`, { method: "DELETE" });
      await Promise.all([load(), reload()]);
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  return (
    <div className="stack" style={{ gap: 14 }}>
      <Section title="Never email" sub="Rainmaker, the agents and Autopilot never email these addresses. People land here by themselves when they unsubscribe, bounce or ask you to stop.">
        <form onSubmit={add} className="row wrap" style={{ gap: 8 }}>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@business.com" required style={{ maxWidth: 260 }} aria-label="Address" />
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why (optional)" maxLength={200} style={{ maxWidth: 260 }} aria-label="Why" />
          <button className="btn" type="submit" disabled={busy}>
            {busy ? <LoaderCircle size={15} className="spin" /> : <Ban size={15} />} Add
          </button>
        </form>
      </Section>
      {rows === null ? (
        <div className="faint small">
          <LoaderCircle size={14} className="spin" /> Loading…
        </div>
      ) : rows.length ? (
        <div className="card table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Address</th>
                <th>Why</th>
                <th>Since</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.email}>
                  <td className="small">{s.email}</td>
                  <td className="small">
                    {REASON[s.reason]}
                    {s.note ? <div className="faint">{s.note}</div> : null}
                  </td>
                  <td className="small faint nowrap">{timeAgo(s.at)}</td>
                  <td>
                    <button className="btn sm ghost" onClick={() => void remove(s)}>
                      Take off
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty icon={<Ban size={18} />} title="Nobody yet" compact>
          Good: nobody has unsubscribed or bounced.
        </Empty>
      )}
    </div>
  );
}

type TplDraft = { id?: string; name: string; subject: string; body: string };

export function TemplatesTab({ ov, reload, write, blanks }: { ov: Overview; reload: () => Promise<void>; write: (s?: ComposeStart) => void; blanks: { name: string; means: string }[] }) {
  const toast = useToast();
  const [editing, setEditing] = useState<TplDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const body = useRef<HTMLTextAreaElement>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      const json = { name: editing.name, subject: editing.subject, body: editing.body };
      if (editing.id) await api(`/api/mail/templates/${editing.id}`, { method: "PATCH", json });
      else await api("/api/mail/templates", { method: "POST", json });
      toast("Template saved");
      setEditing(null);
      await reload();
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function remove(t: MailTemplate) {
    if (!confirm(`Delete the template "${t.name}"?`)) return;
    try {
      await api(`/api/mail/templates/${t.id}`, { method: "DELETE" });
      await reload();
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  function insert(name: string) {
    if (!editing) return;
    const el = body.current;
    const tag = `{{${name}}}`;
    if (!el) return setEditing({ ...editing, body: editing.body + tag });
    const start = el.selectionStart ?? editing.body.length;
    const end = el.selectionEnd ?? start;
    setEditing({ ...editing, body: editing.body.slice(0, start) + tag + editing.body.slice(end) });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + tag.length, start + tag.length);
    });
  }

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row between wrap" style={{ gap: 10 }}>
        <p className="muted small" style={{ margin: 0, maxWidth: 620 }}>
          Emails you send often, with blanks like {"{{first_name}}"} filled in for each person. The agents can use them too.
        </p>
        <button className="btn primary" onClick={() => setEditing({ name: "", subject: "", body: "Hi {{first_name|there}},\n\n\n\n{{owner_name}}" })}>
          <Plus size={15} /> New template
        </button>
      </div>
      {ov.templates.length ? (
        <div className="grid-2">
          {ov.templates.map((t) => (
            <section key={t.id} className="card card-pad stack" style={{ gap: 8 }}>
              <div className="row between" style={{ gap: 8 }}>
                <b className="truncate">{t.name}</b>
                <span className="faint small nowrap">{timeAgo(t.updatedAt)}</span>
              </div>
              <div className="small truncate">{t.subject}</div>
              <div className="faint small" style={{ display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden", whiteSpace: "pre-wrap" }}>
                {t.body}
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                <button className="btn sm" onClick={() => write({ templateId: t.id })}>
                  <MailPlus size={14} /> Use it
                </button>
                <button className="btn sm ghost" onClick={() => setEditing({ id: t.id, name: t.name, subject: t.subject, body: t.body })}>
                  <Pencil size={14} /> Edit
                </button>
                <button className="btn sm ghost" onClick={() => void remove(t)} aria-label={`Delete ${t.name}`}>
                  <Trash2 size={14} />
                </button>
              </div>
            </section>
          ))}
        </div>
      ) : (
        <Empty icon={<FileText size={18} />} title="No templates yet" compact>
          Save your best first email once, then send it to each new lead in two taps.
        </Empty>
      )}

      <Drawer open={editing !== null} onClose={() => setEditing(null)} label="Template">
        {editing && (
          <form onSubmit={save} style={{ display: "contents" }}>
            <div className="drawer-head">
              <h2 style={{ flex: 1 }}>{editing.id ? "Edit template" : "New template"}</h2>
              <button type="button" className="btn ghost icon sm" onClick={() => setEditing(null)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <div className="drawer-body stack" style={{ gap: 14 }}>
              <label className="field">
                <span>Name (only you see it)</span>
                <input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} required maxLength={80} placeholder="First email: restaurants" />
              </label>
              <label className="field">
                <span>Subject</span>
                <input className="input" value={editing.subject} onChange={(e) => setEditing({ ...editing, subject: e.target.value })} required maxLength={250} placeholder="Quick idea for {{business}}" />
              </label>
              <label className="field">
                <span>Words</span>
                <textarea ref={body} className="textarea" rows={12} value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} required />
              </label>
              <div className="stack" style={{ gap: 6 }}>
                <div className="faint small">Tap a blank to put it where the cursor is:</div>
                <div className="chips">
                  {blanks.map((b) => (
                    <button key={b.name} type="button" className="chip" onClick={() => insert(b.name)} title={b.means}>
                      {`{{${b.name}}}`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
                <button type="button" className="btn ghost" onClick={() => setEditing(null)}>
                  Close
                </button>
                <button type="submit" className="btn primary" disabled={busy}>
                  {busy && <LoaderCircle size={15} className="spin" />} Save
                </button>
              </div>
            </div>
          </form>
        )}
      </Drawer>
    </div>
  );
}
