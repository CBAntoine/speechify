"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CirclePause, CirclePlay, FlaskConical, LoaderCircle, Newspaper, Pencil, Plus, Repeat, Send, Trash2, UserPlus, X } from "lucide-react";
import { api, Drawer, Modal, useToast } from "@/components/client";
import { Empty } from "@/components/ui";
import type { MailBroadcast, SequenceEnrollment, SequenceStep } from "@/lib/mail/types";
import { errText, fullWhen, LaterPicker, Section, sendAtFrom, shortWhen, type LeadLite, type Overview } from "./shared";

// Follow-up sequences (a few emails on a timer that stop when someone
// replies) and newsletters (one email to everyone on a list).

type Blank = { name: string; means: string };

function BlanksHint({ blanks }: { blanks: Blank[] }) {
  return (
    <details className="small">
      <summary className="faint" style={{ cursor: "pointer" }}>
        Blanks you can use, filled in for each person
      </summary>
      <ul className="clean stack" style={{ gap: 2, marginTop: 6 }}>
        {blanks.map((b) => (
          <li key={b.name}>
            <code className="mono">{`{{${b.name}}}`}</code> <span className="faint">{b.means}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

type SeqDraft = { id?: string; name: string; mode: "auto" | "approve"; steps: SequenceStep[] };

const NEW_SEQ: SeqDraft = {
  name: "",
  mode: "approve",
  steps: [
    { days: 0, subject: "", body: "Hi {{first_name|there}},\n\n\n\n{{owner_name}}" },
    { days: 3, subject: "", body: "Hi {{first_name|there}}, just bringing this back to the top of your inbox. Worth a quick chat?\n\n{{owner_name}}" },
  ],
};

const PERSON_STATUS: Record<SequenceEnrollment["status"], { label: string; tone: string }> = {
  active: { label: "Going", tone: "brand" },
  waiting: { label: "Waiting for your OK", tone: "warm" },
  done: { label: "Finished", tone: "good" },
  stopped: { label: "Stopped", tone: "outline" },
};

export function FollowUpsTab({ ov, reload, leads, blanks }: { ov: Overview; reload: () => Promise<void>; leads: LeadLite[]; blanks: Blank[] }) {
  const toast = useToast();
  const [editing, setEditing] = useState<SeqDraft | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  async function setPaused(id: string, paused: boolean) {
    try {
      await api(`/api/mail/sequences/${id}`, { method: "PATCH", json: { paused } });
      toast(paused ? "Paused. Nobody gets the next email until you resume." : "Resumed");
      await reload();
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  async function remove(id: string, name: string) {
    if (!confirm(`Delete "${name}"? Everyone still in it stops getting its emails.`)) return;
    try {
      const r = await api<{ stopped: number }>(`/api/mail/sequences/${id}`, { method: "DELETE" });
      toast(r.stopped ? `Deleted, and stopped it for ${r.stopped} ${r.stopped === 1 ? "person" : "people"}` : "Deleted");
      if (openId === id) setOpenId(null);
      await reload();
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  const open = ov.sequences.find((s) => s.id === openId);
  if (open) return <SequencePeople key={open.id} seq={open} leads={leads} lists={ov.lists} onBack={() => setOpenId(null)} reload={reload} onEdit={() => setEditing({ id: open.id, name: open.name, mode: open.mode, steps: open.steps })} />;

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row between wrap" style={{ gap: 10 }}>
        <p className="muted small" style={{ margin: 0, maxWidth: 620 }}>
          A few emails a few days apart, from your Gmail. Each person&apos;s emails stop by themselves when they reply, unsubscribe or bounce, so nobody gets a nudge after they&apos;ve answered.
        </p>
        <button className="btn primary" onClick={() => setEditing(structuredClone(NEW_SEQ))}>
          <Plus size={15} /> New follow-ups
        </button>
      </div>
      {ov.sequences.length ? (
        <div className="grid-2">
          {ov.sequences.map((s) => {
            const total = s.steps.reduce((n, st, i) => n + (i ? st.days : 0), 0);
            return (
              <section key={s.id} className="card card-pad stack" style={{ gap: 10 }}>
                <div className="row between" style={{ gap: 8 }}>
                  <b className="truncate">{s.name}</b>
                  <span className="row" style={{ gap: 6 }}>
                    {s.paused && <span className="badge warm">Paused</span>}
                    <span className={`badge ${s.mode === "auto" ? "violet" : "outline"}`}>{s.mode === "auto" ? "Sends by itself" : "Waits for your OK"}</span>
                  </span>
                </div>
                <div className="faint small">
                  {s.steps.length} email{s.steps.length === 1 ? "" : "s"} over {total} day{total === 1 ? "" : "s"} · {s.people.active} going, {s.people.waiting} waiting, {s.people.done} finished, {s.people.stopped} stopped
                </div>
                <div className="row wrap" style={{ gap: 6 }}>
                  <button className="btn sm" onClick={() => setOpenId(s.id)}>
                    <UserPlus size={14} /> People
                  </button>
                  <button className="btn sm ghost" onClick={() => setEditing({ id: s.id, name: s.name, mode: s.mode, steps: s.steps })}>
                    <Pencil size={14} /> Edit
                  </button>
                  <button className="btn sm ghost" onClick={() => void setPaused(s.id, !s.paused)}>
                    {s.paused ? <CirclePlay size={14} /> : <CirclePause size={14} />} {s.paused ? "Resume" : "Pause"}
                  </button>
                  <button className="btn sm ghost" onClick={() => void remove(s.id, s.name)} aria-label={`Delete ${s.name}`}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <Empty icon={<Repeat size={18} />} title="No follow-ups yet" action={<button className="btn primary" onClick={() => setEditing(structuredClone(NEW_SEQ))}>Write your first</button>}>
          Most replies come from the second or third email. Set it up once and every lead you add gets the nudges on time.
        </Empty>
      )}
      <SequenceEditor
        draft={editing}
        onClose={() => setEditing(null)}
        blanks={blanks}
        onSaved={async () => {
          setEditing(null);
          await reload();
        }}
      />
    </div>
  );
}

function SequenceEditor({ draft, onClose, onSaved, blanks }: { draft: SeqDraft | null; onClose: () => void; onSaved: () => Promise<void>; blanks: Blank[] }) {
  const toast = useToast();
  const [d, setD] = useState<SeqDraft>(draft ?? NEW_SEQ);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (draft) setD(structuredClone(draft));
  }, [draft]);

  const step = (i: number, patch: Partial<SequenceStep>) => setD((x) => ({ ...x, steps: x.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { name: d.name, mode: d.mode, steps: d.steps };
      if (d.id) await api(`/api/mail/sequences/${d.id}`, { method: "PATCH", json: body });
      else await api("/api/mail/sequences", { method: "POST", json: body });
      toast(d.id ? "Saved. The changes apply to the next emails." : "Saved. Open People to add who gets it.");
      await onSaved();
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer open={draft !== null} onClose={onClose} label="Follow-ups">
      <form onSubmit={save} style={{ display: "contents" }}>
        <div className="drawer-head">
          <h2 style={{ flex: 1 }}>{d.id ? "Edit follow-ups" : "New follow-ups"}</h2>
          <button type="button" className="btn ghost icon sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="drawer-body stack" style={{ gap: 14 }}>
          <label className="field">
            <span>Name</span>
            <input className="input" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="New leads: 3 emails" maxLength={80} required />
          </label>
          <label className="field">
            <span>Each email</span>
            <select className="select" value={d.mode} onChange={(e) => setD({ ...d, mode: e.target.value as SeqDraft["mode"] })}>
              <option value="approve">Waits in the Inbox for my OK</option>
              <option value="auto">Goes out by itself</option>
            </select>
          </label>
          {d.steps.map((s, i) => (
            <div key={i} className="card card-pad stack" style={{ gap: 10 }}>
              <div className="row between">
                <b className="small">Email {i + 1}</b>
                {d.steps.length > 1 && (
                  <button type="button" className="btn ghost icon sm" onClick={() => setD({ ...d, steps: d.steps.filter((_, j) => j !== i) })} aria-label={`Remove email ${i + 1}`}>
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              <div className="row wrap small" style={{ gap: 8 }}>
                Send
                <input className="input" type="number" min={0} max={60} value={s.days} onChange={(e) => step(i, { days: Math.min(60, Math.max(0, Number(e.target.value) || 0)) })} style={{ width: 72 }} aria-label={`Days before email ${i + 1}`} />
                {i === 0 ? "days after someone is added" : "days after the last email"}
              </div>
              <label className="field">
                <span>Subject{i > 0 ? " (leave empty to answer in the same conversation)" : ""}</span>
                <input className="input" value={s.subject} onChange={(e) => step(i, { subject: e.target.value })} required={i === 0} maxLength={200} placeholder={i === 0 ? "Quick question about {{business}}" : "Re: the first subject"} />
              </label>
              <label className="field">
                <span>Words</span>
                <textarea className="textarea" rows={6} value={s.body} onChange={(e) => step(i, { body: e.target.value })} required />
              </label>
            </div>
          ))}
          {d.steps.length < 8 && (
            <button type="button" className="btn sm" onClick={() => setD({ ...d, steps: [...d.steps, { days: 4, subject: "", body: "" }] })} style={{ alignSelf: "flex-start" }}>
              <Plus size={14} /> Add another email
            </button>
          )}
          <BlanksHint blanks={blanks} />
          <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
            <button type="button" className="btn ghost" onClick={onClose}>
              Close
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              {busy && <LoaderCircle size={15} className="spin" />} Save
            </button>
          </div>
        </div>
      </form>
    </Drawer>
  );
}

function SequencePeople({
  seq,
  leads,
  lists,
  onBack,
  reload,
  onEdit,
}: {
  seq: Overview["sequences"][number];
  leads: LeadLite[];
  lists: string[];
  onBack: () => void;
  reload: () => Promise<void>;
  onEdit: () => void;
}) {
  const toast = useToast();
  const [people, setPeople] = useState<SequenceEnrollment[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [pickLeads, setPickLeads] = useState<string[]>([]);
  const [list, setList] = useState("");
  const [typed, setTyped] = useState("");
  const [later, setLater] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setPeople((await api<{ people: SequenceEnrollment[] }>(`/api/mail/sequences/${seq.id}`)).people);
    } catch (e) {
      toast(errText(e), "error");
      setPeople([]);
    }
  }, [seq.id, toast]);
  useEffect(() => void load(), [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const emails = typed
        .split(/[\s,;]+/)
        .map((x) => x.trim())
        .filter(Boolean);
      const r = await api<{ enrolled: number; skipped: { email: string; reason: string }[] }>(`/api/mail/sequences/${seq.id}`, {
        method: "POST",
        json: { leadIds: pickLeads, list: list || undefined, people: emails.map((email) => ({ email })), startAt: sendAtFrom(later) },
      });
      const skipped = r.skipped.length ? ` Skipped ${r.skipped.length}: ${r.skipped.slice(0, 3).map((s) => `${s.email} (${s.reason.toLowerCase()})`).join(", ")}${r.skipped.length > 3 ? "…" : ""}` : "";
      toast(`Added ${r.enrolled} ${r.enrolled === 1 ? "person" : "people"}.${skipped}`);
      setAdding(false);
      setPickLeads([]);
      setList("");
      setTyped("");
      setLater(null);
      await Promise.all([load(), reload()]);
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function stop(p: SequenceEnrollment) {
    if (!confirm(`Stop the follow-ups to ${p.name || p.email}?`)) return;
    try {
      await api(`/api/mail/enrollments/${p.id}`, { method: "DELETE" });
      await Promise.all([load(), reload()]);
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  const withEmail = leads.filter((l) => l.email);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <button className="btn sm ghost" onClick={onBack}>
          <ArrowLeft size={14} /> All follow-ups
        </button>
        <span className="spacer" />
        <button className="btn sm ghost" onClick={onEdit}>
          <Pencil size={14} /> Edit the emails
        </button>
        <button className="btn sm primary" onClick={() => setAdding(true)}>
          <UserPlus size={14} /> Add people
        </button>
      </div>
      <Section title={seq.name} sub={`${seq.steps.length} emails · ${seq.mode === "auto" ? "each goes out by itself" : "each waits in the Inbox for your OK"}${seq.paused ? " · paused" : ""}`}>
        {people === null ? (
          <div className="faint small">
            <LoaderCircle size={14} className="spin" /> Loading…
          </div>
        ) : people.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Where they are</th>
                  <th>Next email</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div className="truncate" style={{ maxWidth: 240 }}>
                        {p.name || p.email}
                      </div>
                      {p.name && <div className="faint small truncate">{p.email}</div>}
                    </td>
                    <td>
                      <span className={`badge ${PERSON_STATUS[p.status].tone}`}>{PERSON_STATUS[p.status].label}</span>
                      <div className="faint small">{p.status === "stopped" && p.stoppedReason ? p.stoppedReason : `Email ${Math.min(p.step + 1, seq.steps.length)} of ${seq.steps.length}`}</div>
                    </td>
                    <td className="small nowrap">{p.status === "active" ? shortWhen(p.nextAt) : "—"}</td>
                    <td>
                      {(p.status === "active" || p.status === "waiting") && (
                        <button className="btn sm ghost" onClick={() => void stop(p)}>
                          Stop
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon={<UserPlus size={18} />} title="Nobody in it yet" compact action={<button className="btn sm primary" onClick={() => setAdding(true)}>Add people</button>}>
            Add leads, a contact list or addresses. Anyone who asked not to be emailed is skipped.
          </Empty>
        )}
      </Section>

      <Modal open={adding} onClose={() => setAdding(false)} label="Add people">
        <form onSubmit={add}>
          <div className="card-head">
            <h2>Add people to {seq.name}</h2>
            <button type="button" className="btn ghost icon sm" onClick={() => setAdding(false)} aria-label="Close">
              <X size={16} />
            </button>
          </div>
          <div className="card-body stack" style={{ gap: 14 }}>
            {withEmail.length > 0 && (
              <div className="field">
                <span>Leads with an email address</span>
                <div className="stack" style={{ gap: 4, maxHeight: 200, overflowY: "auto", padding: 2 }}>
                  {withEmail.map((l) => (
                    <label key={l.id} className="check small">
                      <input type="checkbox" checked={pickLeads.includes(l.id)} onChange={(e) => setPickLeads((x) => (e.target.checked ? [...x, l.id] : x.filter((y) => y !== l.id)))} /> {l.name}{" "}
                      <span className="faint">{l.email}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {lists.length > 0 && (
              <label className="field">
                <span>Everyone on a list</span>
                <select className="select" value={list} onChange={(e) => setList(e.target.value)}>
                  <option value="">None</option>
                  {lists.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              <span>Or type addresses</span>
              <textarea className="textarea" rows={3} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="name@business.com, other@shop.ca" />
            </label>
            <LaterPicker value={later} onChange={setLater} label="Start later" />
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn ghost" onClick={() => setAdding(false)}>
                Close
              </button>
              <button type="submit" className="btn primary" disabled={busy || (!pickLeads.length && !list && !typed.trim())}>
                {busy && <LoaderCircle size={15} className="spin" />} Add them
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}

const NL_STATUS: Record<MailBroadcast["status"], { label: string; tone: string }> = {
  draft: { label: "Draft", tone: "outline" },
  scheduled: { label: "Scheduled", tone: "brand" },
  sending: { label: "Going out", tone: "violet" },
  sent: { label: "Sent", tone: "good" },
  canceled: { label: "Stopped", tone: "" },
};

type NlDraft = { id?: string; name: string; subject: string; body: string; list: string };

export function NewslettersTab({ ov, reload, blanks }: { ov: Overview; reload: () => Promise<void>; blanks: Blank[] }) {
  const toast = useToast();
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  async function create() {
    setCreating(true);
    try {
      const r = await api<{ broadcast: MailBroadcast }>("/api/mail/broadcasts", { method: "POST", json: { name: "New newsletter", subject: "", body: "Hi {{first_name|there}},\n\n", list: "all" } });
      await reload();
      setOpenId(r.broadcast.id);
    } catch (e) {
      toast(errText(e), "error");
    } finally {
      setCreating(false);
    }
  }

  if (openId) return <NewsletterEditor key={openId} id={openId} lists={ov.lists} blanks={blanks} onBack={() => setOpenId(null)} reload={reload} />;

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row between wrap" style={{ gap: 10 }}>
        <p className="muted small" style={{ margin: 0, maxWidth: 620 }}>
          One email to everyone on a list, each with their own name and an unsubscribe link. It goes out a little at a time within your daily limit, so Gmail stays happy. Anyone who unsubscribed or
          bounced is skipped.
        </p>
        <button className="btn primary" onClick={() => void create()} disabled={creating}>
          {creating ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />} New newsletter
        </button>
      </div>
      {ov.broadcasts.length ? (
        <div className="list card">
          {ov.broadcasts.map((b) => {
            const st = NL_STATUS[b.status];
            return (
              <button key={b.id} className="list-item" onClick={() => setOpenId(b.id)} style={{ textAlign: "left" }}>
                <Newspaper size={16} className="faint" />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b className="small truncate" style={{ display: "block" }}>
                    {b.name}
                  </b>
                  <span className="faint small truncate" style={{ display: "block" }}>
                    {b.subject || "No subject yet"} · to {b.list === "all" ? "all contacts" : b.list}
                    {b.status === "sending" || b.status === "sent" ? ` · ${b.sent ?? 0} of ${b.total ?? 0} sent` : ""}
                    {b.status === "scheduled" && b.sendAt ? ` · ${shortWhen(b.sendAt)}` : ""}
                  </span>
                </span>
                <span className={`badge ${st.tone}`}>{st.label}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <Empty icon={<Newspaper size={18} />} title="No newsletters yet" action={<button className="btn primary" onClick={() => void create()}>Write one</button>}>
          Tips, a monthly offer or news for past clients. Add contacts first, in the Contacts tab.
        </Empty>
      )}
    </div>
  );
}

function NewsletterEditor({ id, lists, blanks, onBack, reload }: { id: string; lists: string[]; blanks: Blank[]; onBack: () => void; reload: () => Promise<void> }) {
  const toast = useToast();
  const [b, setB] = useState<MailBroadcast | null>(null);
  const [d, setD] = useState<NlDraft>({ name: "", subject: "", body: "", list: "all" });
  const [reach, setReach] = useState<{ reach: number; pace: { perDay: number; days: number } } | null>(null);
  const [testTo, setTestTo] = useState("");
  const [later, setLater] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<{ broadcast: MailBroadcast; reach: number; pace: { perDay: number; days: number } }>(`/api/mail/broadcasts/${id}`);
      setB(r.broadcast);
      setD({ id: r.broadcast.id, name: r.broadcast.name, subject: r.broadcast.subject, body: r.broadcast.body, list: r.broadcast.list });
      setReach({ reach: r.reach, pace: r.pace });
      setDirty(false);
    } catch (e) {
      toast(errText(e), "error");
    }
  }, [id, toast]);
  useEffect(() => void load(), [load]);

  // Keep the count fresh while it goes out.
  useEffect(() => {
    if (b?.status !== "sending") return;
    const t = setInterval(() => void load(), 20_000);
    return () => clearInterval(t);
  }, [b?.status, load]);

  const editable = b?.status === "draft" || b?.status === "scheduled";
  const set = (patch: Partial<NlDraft>) => {
    setD((x) => ({ ...x, ...patch }));
    setDirty(true);
  };

  async function save(quiet = false) {
    setBusy("save");
    try {
      await api(`/api/mail/broadcasts/${id}`, { method: "PATCH", json: { name: d.name, subject: d.subject, body: d.body, list: d.list } });
      if (!quiet) toast("Saved");
      await Promise.all([load(), reload()]);
      return true;
    } catch (e) {
      toast(errText(e), "error");
      return false;
    } finally {
      setBusy("");
    }
  }

  async function action(what: "test" | "send" | "cancel") {
    if (what === "send" && !confirm(`${later ? "Schedule" : "Send"} "${d.subject}" to ${reach?.reach ?? 0} ${reach?.reach === 1 ? "person" : "people"}?`)) return;
    if (what === "cancel" && !confirm(b?.status === "sending" ? "Stop it? Nobody else gets it." : "Cancel the scheduled send? It goes back to being a draft.")) return;
    if (editable && dirty && !(await save(true))) return;
    setBusy(what);
    try {
      if (what === "test") {
        const r = await api<{ sentTo: string; status: string }>(`/api/mail/broadcasts/${id}`, { method: "POST", json: { action: "test", to: testTo || undefined } });
        toast(r.status === "failed" ? "The test didn't go out" : `Test sent to ${r.sentTo}`, r.status === "failed" ? "error" : "ok");
      } else {
        await api(`/api/mail/broadcasts/${id}`, { method: "POST", json: what === "send" ? { action: "send", sendAt: sendAtFrom(later) } : { action: "cancel" } });
        toast(what === "send" ? (later ? "Scheduled" : "Going out now, a little at a time") : "Stopped");
      }
      await Promise.all([load(), reload()]);
    } catch (e) {
      toast(errText(e), "error");
    } finally {
      setBusy("");
    }
  }

  async function remove() {
    if (!confirm("Delete this newsletter?")) return;
    try {
      await api(`/api/mail/broadcasts/${id}`, { method: "DELETE" });
      await reload();
      onBack();
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  if (!b)
    return (
      <div className="faint small">
        <LoaderCircle size={14} className="spin" /> Loading…
      </div>
    );
  const st = NL_STATUS[b.status];
  const done = b.total ? Math.round(((b.sent ?? 0) / b.total) * 100) : 0;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <button className="btn sm ghost" onClick={onBack}>
          <ArrowLeft size={14} /> All newsletters
        </button>
        <span className="spacer" />
        <span className={`badge ${st.tone}`}>{st.label}</span>
        {b.status !== "sending" && (
          <button className="btn sm ghost" onClick={() => void remove()} aria-label="Delete newsletter">
            <Trash2 size={14} />
          </button>
        )}
      </div>

      {(b.status === "sending" || b.status === "sent" || b.status === "canceled") && (
        <Section title={b.status === "sent" ? "Sent" : b.status === "sending" ? "Going out" : "Stopped"} sub={b.finishedAt ? `Finished ${fullWhen(b.finishedAt)}` : b.startedAt ? `Started ${fullWhen(b.startedAt)}` : undefined}>
          <div className="row between small">
            <span>
              <b>{b.sent ?? 0}</b> of {b.total ?? 0} sent
            </span>
            <span className="faint">
              {b.skipped ? `${b.skipped} skipped · ` : ""}
              {b.failed ? `${b.failed} not sent` : ""}
            </span>
          </div>
          <div className="progress" aria-hidden>
            <div style={{ width: `${done}%` }} />
          </div>
          {b.status === "sending" && <div className="faint small">It sends about {reach?.pace.perDay ?? "?"} a day, within your daily limit. Opens and replies show in Sent &amp; scheduled.</div>}
          {b.error && <div className="tip warn">{b.error}</div>}
        </Section>
      )}

      <Section title="The newsletter">
        <div className="grid-2">
          <label className="field">
            <span>Name (only you see it)</span>
            <input className="input" value={d.name} onChange={(e) => set({ name: e.target.value })} disabled={!editable} maxLength={80} />
          </label>
          <label className="field">
            <span>Send to</span>
            <select className="select" value={d.list} onChange={(e) => set({ list: e.target.value })} disabled={!editable}>
              <option value="all">All contacts</option>
              {lists.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          <span>Subject</span>
          <input className="input" value={d.subject} onChange={(e) => set({ subject: e.target.value })} disabled={!editable} maxLength={250} placeholder="3 quick wins for your website this month" />
        </label>
        <label className="field">
          <span>Words</span>
          <textarea className="textarea" rows={14} value={d.body} onChange={(e) => set({ body: e.target.value })} disabled={!editable} />
        </label>
        <div className="faint small">
          Write it like an email: a blank line starts a new paragraph, and web addresses become links. Your postal address and an unsubscribe link are added at the bottom.
        </div>
        <BlanksHint blanks={blanks} />
        {editable && (
          <div>
            <button className="btn sm" onClick={() => void save()} disabled={!dirty || Boolean(busy)}>
              {busy === "save" && <LoaderCircle size={14} className="spin" />} Save draft
            </button>
          </div>
        )}
      </Section>

      {editable && (
        <Section title="Send it" sub={reach ? `Reaches ${reach.reach} ${reach.reach === 1 ? "person" : "people"}${reach.reach ? `, about ${reach.pace.days} day${reach.pace.days === 1 ? "" : "s"} at ${reach.pace.perDay} a day` : ""}.` : undefined}>
          <div className="row wrap" style={{ gap: 8 }}>
            <input className="input" type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="Test to (empty: your own Gmail)" style={{ maxWidth: 280 }} aria-label="Send a test to" />
            <button className="btn sm" onClick={() => void action("test")} disabled={Boolean(busy)}>
              {busy === "test" ? <LoaderCircle size={14} className="spin" /> : <FlaskConical size={14} />} Send a test
            </button>
          </div>
          <LaterPicker value={later} onChange={setLater} />
          <div className="row wrap" style={{ gap: 8 }}>
            <button className="btn primary" onClick={() => void action("send")} disabled={Boolean(busy) || !reach?.reach}>
              {busy === "send" ? <LoaderCircle size={15} className="spin" /> : <Send size={15} />} {later ? "Schedule it" : "Send it"}
            </button>
            {b.status === "scheduled" && (
              <button className="btn ghost" onClick={() => void action("cancel")} disabled={Boolean(busy)}>
                Cancel the scheduled send
              </button>
            )}
          </div>
          {b.status === "scheduled" && b.sendAt && <div className="faint small">Scheduled for {fullWhen(b.sendAt)}.</div>}
          {reach && !reach.reach && <div className="faint small">Nobody to send to yet: add contacts (or a list) in the Contacts tab.</div>}
        </Section>
      )}
      {b.status === "sending" && (
        <div>
          <button className="btn ghost" onClick={() => void action("cancel")} disabled={Boolean(busy)}>
            Stop sending it
          </button>
        </div>
      )}
    </div>
  );
}
