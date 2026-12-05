"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Bot, CalendarClock, CircleCheck, LoaderCircle, Mail, MessageSquareReply, RotateCcw, Search, Send, Undo2, X } from "lucide-react";
import { api, useToast } from "@/components/client";
import { Empty } from "@/components/ui";
import { timeAgo } from "@/lib/format";
import type { MailAttachmentRef, MailEvent, MailMessage, MailThread, ReplyMood } from "@/lib/mail/types";
import type { ComposeStart } from "./Compose";
import { Attachments, byLabel, errText, fullWhen, KIND_LABEL, LaterPicker, localInput, Outcome, sendAtFrom, type LeadLite, type MessageRow } from "./shared";

// Every email (sent, scheduled, not sent, cancelled) and every conversation
// with someone who wrote back, each with its detail on the right (or on its
// own screen on a phone).

const FILTERS = [
  { id: "", label: "All" },
  { id: "scheduled", label: "Scheduled" },
  { id: "sent", label: "Sent" },
  { id: "failed", label: "Not sent" },
  { id: "canceled", label: "Cancelled" },
] as const;

const EVENT_LABEL: Record<MailEvent["type"], string> = {
  scheduled: "Scheduled",
  sent: "Sent",
  failed: "Not sent",
  canceled: "Cancelled",
  opened: "Opened",
  clicked: "Clicked a link",
  replied: "Replied",
  bounced: "Bounced",
  unsubscribed: "Unsubscribed",
};

export function SentTab({
  agents,
  reload,
  write,
  focus,
}: {
  agents: { id: string; name: string }[];
  reload: () => Promise<void>;
  write: (s?: ComposeStart) => void;
  /** An email just written here: reload the list and open it. */
  focus?: { id: string; n: number };
}) {
  const toast = useToast();
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<MessageRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "detail">("list");

  const load = useCallback(
    async (more?: string) => {
      try {
        const params = new URLSearchParams({ limit: "50" });
        if (status) params.set("status", status);
        if (q.trim()) params.set("q", q.trim());
        if (more) params.set("before", more);
        const r = await api<{ messages: MessageRow[]; next: string | null }>(`/api/mail/messages?${params}`);
        setRows((x) => (more && x ? [...x, ...r.messages] : r.messages));
        setNext(r.next);
      } catch (e) {
        toast(errText(e), "error");
        setRows((x) => x ?? []);
      }
    },
    [status, q, toast]
  );

  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const seenFocus = useRef(focus?.n ?? 0);
  useEffect(() => {
    if (!focus || focus.n === seenFocus.current) return;
    seenFocus.current = focus.n;
    void load().then(() => {
      setSelId(focus.id);
      setView("detail");
    });
  }, [focus, load]);

  const changed = async () => {
    await Promise.all([load(), reload()]);
  };

  return (
    <div className="studio inbox-split" data-view={view}>
      <section className="card inbox-list" style={{ overflow: "hidden" }}>
        <div className="card-head stack" style={{ alignItems: "stretch", gap: 10 }}>
          <div className="seg wrap" role="group" aria-label="Show">
            {FILTERS.map((f) => (
              <button key={f.id} aria-pressed={status === f.id} onClick={() => setStatus(f.id)}>
                {f.label}
              </button>
            ))}
          </div>
          <label className="row" style={{ gap: 6 }}>
            <Search size={15} className="faint" />
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by person or subject" aria-label="Search emails" />
          </label>
        </div>
        {rows === null ? (
          <div className="card-pad faint small">
            <LoaderCircle size={14} className="spin" /> Loading…
          </div>
        ) : rows.length ? (
          <div className="list" style={{ maxHeight: 620, overflowY: "auto" }}>
            {rows.map((m) => (
              <button
                key={m.id}
                className="list-item"
                onClick={() => {
                  setSelId(m.id);
                  setView("detail");
                }}
                style={{ background: m.id === selId ? "var(--brand-soft)" : undefined, textAlign: "left" }}
              >
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span className="row" style={{ gap: 6 }}>
                    <b className="truncate small" style={{ flex: 1 }}>
                      {m.to[0]?.name || m.toEmail}
                      {m.to.length > 1 ? ` +${m.to.length - 1}` : ""}
                    </b>
                    <span className="faint small nowrap">{timeAgo(m.sentAt ?? m.createdAt)}</span>
                  </span>
                  <span className="truncate small" style={{ display: "block" }}>
                    {m.subject}
                  </span>
                  <span className="row small" style={{ gap: 6, marginTop: 4 }}>
                    <Outcome m={m} />
                    <span className="faint truncate">
                      {KIND_LABEL[m.kind] ?? m.kind} · {byLabel(m.createdBy, agents)}
                    </span>
                  </span>
                </span>
              </button>
            ))}
            {next && (
              <div className="card-pad">
                <button className="btn sm" onClick={() => void load(next)}>
                  Show older
                </button>
              </div>
            )}
          </div>
        ) : (
          <Empty icon={<Mail size={18} />} title={status || q ? "Nothing matches" : "No emails yet"} compact>
            {status || q ? undefined : "Emails you, the agents and Autopilot send show here, with whether they were opened or answered."}
          </Empty>
        )}
      </section>

      <section className="card inbox-detail">
        {selId ? (
          <MessageDetail key={selId} id={selId} agents={agents} onBack={() => setView("list")} onChanged={changed} write={write} />
        ) : (
          <Empty icon={<Mail size={18} />} title="Pick an email" compact>
            What happened to it shows here: when it went out, opens, clicks and replies.
          </Empty>
        )}
      </section>
    </div>
  );
}

function MessageDetail({ id, agents, onBack, onChanged, write }: { id: string; agents: { id: string; name: string }[]; onBack: () => void; onChanged: () => Promise<void>; write: (s?: ComposeStart) => void }) {
  const toast = useToast();
  const [data, setData] = useState<{ message: Omit<MailMessage, "token">; events: MailEvent[] } | null>(null);
  const [busy, setBusy] = useState("");
  const [moveTo, setMoveTo] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api(`/api/mail/messages/${id}`));
    } catch (e) {
      toast(errText(e), "error");
    }
  }, [id, toast]);
  useEffect(() => void load(), [load]);

  async function act(what: "now" | "move" | "cancel") {
    if (what === "cancel" && !confirm("Cancel this email? It won't go out.")) return;
    setBusy(what);
    try {
      if (what === "cancel") await api(`/api/mail/messages/${id}`, { method: "DELETE" });
      else {
        const r = await api<{ message: { status: string; error?: string } }>(`/api/mail/messages/${id}`, {
          method: "PATCH",
          json: what === "now" ? { sendNow: true } : { sendAt: sendAtFrom(moveTo) },
        });
        if (r.message.status === "failed") throw new Error(r.message.error ?? "Gmail didn't send it");
        setMoveTo(null);
      }
      toast(what === "cancel" ? "Cancelled" : what === "now" ? "Sent from your Gmail" : "Moved");
      await Promise.all([load(), onChanged()]);
    } catch (e) {
      toast(errText(e), "error");
      await load();
    } finally {
      setBusy("");
    }
  }

  if (!data)
    return (
      <div className="card-pad faint small">
        <LoaderCircle size={14} className="spin" /> Loading…
      </div>
    );
  const m = data.message;
  return (
    <>
      <div className="card-head">
        <button className="btn ghost icon sm inbox-back" onClick={onBack} aria-label="Back to emails">
          <ArrowLeft size={18} />
        </button>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2 className="truncate">{m.subject}</h2>
          <div className="faint small truncate">To {m.to.map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(", ")}</div>
        </div>
        <Outcome m={m} />
      </div>
      <div className="card-body stack">
        {m.status === "failed" && m.error && <div className="tip warn">Not sent: {m.error}</div>}
        <dl className="kv">
          <dt>From</dt>
          <dd>{byLabel(m.createdBy, agents)}</dd>
          <dt>Kind</dt>
          <dd>{KIND_LABEL[m.kind] ?? m.kind}</dd>
          {m.cc?.length ? (
            <>
              <dt>Cc</dt>
              <dd>{m.cc.join(", ")}</dd>
            </>
          ) : null}
          <dt>{m.status === "sent" ? "Sent" : m.status === "scheduled" ? "Goes out" : "Written"}</dt>
          <dd>{fullWhen(m.status === "sent" ? m.sentAt : m.status === "scheduled" ? m.sendAt : m.createdAt)}</dd>
          {m.status === "sent" && (
            <>
              <dt>Opened</dt>
              <dd>{m.track.opens ? (m.opens ? `${m.opens} time${m.opens === 1 ? "" : "s"}, last ${timeAgo(m.lastOpenAt)}` : "Not yet") : "Not counted"}</dd>
              {m.track.clicks && (
                <>
                  <dt>Clicked</dt>
                  <dd>{m.clicks ? `${m.clicks} time${m.clicks === 1 ? "" : "s"}${m.clicked?.length ? `: ${m.clicked.join(", ")}` : ""}` : "Not yet"}</dd>
                </>
              )}
              <dt>Replied</dt>
              <dd>{m.repliedAt ? fullWhen(m.repliedAt) : "Not yet"}</dd>
            </>
          )}
          {m.bouncedAt && (
            <>
              <dt>Bounced</dt>
              <dd>{m.bounceReason ?? fullWhen(m.bouncedAt)}</dd>
            </>
          )}
          {m.unsubscribedAt && (
            <>
              <dt>Unsubscribed</dt>
              <dd>{fullWhen(m.unsubscribedAt)}</dd>
            </>
          )}
          {m.attachments?.length ? (
            <>
              <dt>Files</dt>
              <dd>{m.attachments.map((a) => a.name).join(", ")}</dd>
            </>
          ) : null}
        </dl>

        {m.status === "scheduled" && (
          <div className="stack" style={{ gap: 8 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <button className="btn sm primary" onClick={() => void act("now")} disabled={Boolean(busy)}>
                {busy === "now" ? <LoaderCircle size={14} className="spin" /> : <Send size={14} />} Send now
              </button>
              <button className="btn sm" onClick={() => setMoveTo(moveTo === null ? localInput(new Date(m.sendAt ?? Date.now())) : null)} disabled={Boolean(busy)}>
                <CalendarClock size={14} /> Change the time
              </button>
              <button className="btn sm ghost" onClick={() => void act("cancel")} disabled={Boolean(busy)}>
                <X size={14} /> Cancel it
              </button>
            </div>
            {moveTo !== null && (
              <div className="row wrap" style={{ gap: 8 }}>
                <input className="input" type="datetime-local" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} style={{ width: "auto" }} aria-label="New time" />
                <button className="btn sm primary" onClick={() => void act("move")} disabled={Boolean(busy)}>
                  Move it
                </button>
              </div>
            )}
          </div>
        )}
        {m.status === "failed" && (
          <div className="row wrap" style={{ gap: 8 }}>
            <button className="btn sm primary" onClick={() => void act("now")} disabled={Boolean(busy)}>
              {busy === "now" ? <LoaderCircle size={14} className="spin" /> : <RotateCcw size={14} />} Try again
            </button>
            <button className="btn sm ghost" onClick={() => void act("cancel")} disabled={Boolean(busy)}>
              <X size={14} /> Cancel it
            </button>
          </div>
        )}
        {m.status === "sent" && !m.bouncedAt && !m.unsubscribedAt && (
          <div>
            <button className="btn sm" onClick={() => write({ to: m.to.map((a) => a.email).join(", "), subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`, leadId: m.leadId })}>
              <Undo2 size={14} /> Write to them again
            </button>
          </div>
        )}

        <div className="mail-body" style={{ whiteSpace: "pre-wrap", fontSize: 14, lineHeight: 1.55, padding: 14, borderRadius: 10, background: "var(--panel-2)", border: "1px solid var(--line)", overflowWrap: "anywhere" }}>
          {m.text}
        </div>

        {data.events.length > 0 && (
          <div>
            <div className="faint small" style={{ marginBottom: 6 }}>
              What happened
            </div>
            <ul className="clean stack" style={{ gap: 4 }}>
              {data.events.map((e) => (
                <li key={e.id} className="small row" style={{ gap: 8 }}>
                  <span className="faint nowrap" style={{ width: 130 }}>
                    {fullWhen(e.at)}
                  </span>
                  <span>
                    {EVENT_LABEL[e.type] ?? e.type}
                    {e.url ? `: ${e.url}` : e.detail ? `: ${e.detail}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </>
  );
}

type ThreadRow = Omit<MailThread, "messages"> & { count: number; preview: string; lastDirection?: "in" | "out" };

const MOOD: Record<ReplyMood, { label: string; tone: string }> = {
  interested: { label: "Interested", tone: "good" },
  question: { label: "Has a question", tone: "brand" },
  not_interested: { label: "Not interested", tone: "outline" },
  unsubscribe: { label: "Asked to stop", tone: "hot" },
  out_of_office: { label: "Away", tone: "outline" },
  other: { label: "Replied", tone: "" },
};

export function RepliesTab({ reload, leads }: { reload: () => Promise<void>; leads: LeadLite[] }) {
  const toast = useToast();
  const [status, setStatus] = useState<"new" | "handled" | "">("new");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<ThreadRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "detail">("list");

  const load = useCallback(
    async (more?: string) => {
      try {
        const params = new URLSearchParams();
        if (status) params.set("status", status);
        if (q.trim()) params.set("q", q.trim());
        if (more) params.set("before", more);
        const r = await api<{ threads: ThreadRow[]; next: string | null }>(`/api/mail/threads?${params}`);
        setRows((x) => (more && x ? [...x, ...r.threads] : r.threads));
        setNext(r.next);
      } catch (e) {
        toast(errText(e), "error");
        setRows((x) => x ?? []);
      }
    },
    [status, q, toast]
  );

  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const leadName = (id?: string) => leads.find((l) => l.id === id)?.name;

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="tip neutral">
        <Bot size={16} />
        <div style={{ flex: 1 }}>
          The Email Manager agent can read these, answer the easy ones, stop emailing anyone who asks, and tell you which need you.{" "}
          <Link className="text-link" href={`/agents?agent=mail&goal=${encodeURIComponent("Answer today's email replies and tell me which ones need me")}`}>
            Ask it to
          </Link>
        </div>
      </div>
      <div className="studio inbox-split" data-view={view}>
        <section className="card inbox-list" style={{ overflow: "hidden" }}>
          <div className="card-head stack" style={{ alignItems: "stretch", gap: 10 }}>
            <div className="seg wrap" role="group" aria-label="Show">
              {(
                [
                  ["new", "Waiting for you"],
                  ["handled", "Answered"],
                  ["", "All"],
                ] as const
              ).map(([id, label]) => (
                <button key={id} aria-pressed={status === id} onClick={() => setStatus(id)}>
                  {label}
                </button>
              ))}
            </div>
            <label className="row" style={{ gap: 6 }}>
              <Search size={15} className="faint" />
              <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by person or subject" aria-label="Search replies" />
            </label>
          </div>
          {rows === null ? (
            <div className="card-pad faint small">
              <LoaderCircle size={14} className="spin" /> Loading…
            </div>
          ) : rows.length ? (
            <div className="list" style={{ maxHeight: 620, overflowY: "auto" }}>
              {rows.map((t) => {
                const mood = t.mood ? MOOD[t.mood] : undefined;
                return (
                  <button
                    key={t.id}
                    className="list-item"
                    onClick={() => {
                      setSelId(t.id);
                      setView("detail");
                    }}
                    style={{ background: t.id === selId ? "var(--brand-soft)" : undefined, textAlign: "left" }}
                  >
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <span className="row" style={{ gap: 6 }}>
                        <b className="truncate small" style={{ flex: 1 }}>
                          {t.name || t.email}
                          {leadName(t.leadId) ? <span className="faint"> · {leadName(t.leadId)}</span> : null}
                        </b>
                        <span className="faint small nowrap">{timeAgo(t.lastAt)}</span>
                      </span>
                      <span className="truncate small" style={{ display: "block" }}>
                        {t.subject}
                      </span>
                      <span className="faint small truncate" style={{ display: "block" }}>
                        {t.lastDirection === "out" ? "You: " : ""}
                        {t.preview}
                      </span>
                      <span className="row" style={{ gap: 6, marginTop: 4 }}>
                        {t.status === "new" ? <span className="badge brand">Waiting</span> : <span className="badge outline">Answered</span>}
                        {mood && mood.tone && <span className={`badge ${mood.tone}`}>{mood.label}</span>}
                        {t.count > 1 && <span className="faint small">{t.count} emails</span>}
                      </span>
                    </span>
                  </button>
                );
              })}
              {next && (
                <div className="card-pad">
                  <button className="btn sm" onClick={() => void load(next)}>
                    Show older
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Empty icon={<MessageSquareReply size={18} />} title={status === "new" ? "No replies waiting" : "Nothing here yet"} compact>
              {status === "new" ? "When someone answers an email from Rainmaker, it shows here and the follow-ups to them stop." : undefined}
            </Empty>
          )}
        </section>

        <section className="card inbox-detail">
          {selId ? (
            <ThreadDetail
              key={selId}
              id={selId}
              leadName={leadName}
              onBack={() => setView("list")}
              onChanged={async () => {
                await Promise.all([load(), reload()]);
              }}
            />
          ) : (
            <Empty icon={<MessageSquareReply size={18} />} title="Pick a conversation" compact>
              Read it and answer here. Your answer goes out from your Gmail, in the same conversation.
            </Empty>
          )}
        </section>
      </div>
    </div>
  );
}

function ThreadDetail({ id, leadName, onBack, onChanged }: { id: string; leadName: (id?: string) => string | undefined; onBack: () => void; onChanged: () => Promise<void> }) {
  const toast = useToast();
  const [t, setT] = useState<MailThread | null>(null);
  const [text, setText] = useState("");
  const [later, setLater] = useState<string | null>(null);
  const [files, setFiles] = useState<MailAttachmentRef[]>([]);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      setT((await api<{ thread: MailThread }>(`/api/mail/threads/${encodeURIComponent(id)}`)).thread);
    } catch (e) {
      toast(errText(e), "error");
    }
  }, [id, toast]);
  useEffect(() => void load(), [load]);

  async function reply(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy("reply");
    try {
      const r = await api<{ message: { status: string; error?: string } }>(`/api/mail/threads/${encodeURIComponent(id)}`, {
        method: "POST",
        json: { text, sendAt: sendAtFrom(later), attachments: files },
      });
      if (r.message.status === "failed") throw new Error(r.message.error ?? "Gmail didn't send it");
      toast(r.message.status === "scheduled" ? "Scheduled" : "Sent from your Gmail");
      setText("");
      setLater(null);
      setFiles([]);
      await Promise.all([load(), onChanged()]);
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy("");
    }
  }

  async function mark(status: "new" | "handled") {
    setBusy("mark");
    try {
      await api(`/api/mail/threads/${encodeURIComponent(id)}`, { method: "PATCH", json: { status } });
      await Promise.all([load(), onChanged()]);
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy("");
    }
  }

  if (!t)
    return (
      <div className="card-pad faint small">
        <LoaderCircle size={14} className="spin" /> Loading…
      </div>
    );
  const lead = leadName(t.leadId);
  return (
    <>
      <div className="card-head">
        <button className="btn ghost icon sm inbox-back" onClick={onBack} aria-label="Back to replies">
          <ArrowLeft size={18} />
        </button>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2 className="truncate">{t.name || t.email}</h2>
          <div className="faint small truncate">
            {t.email}
            {lead && t.leadId ? (
              <>
                {" · "}
                <Link className="text-link" href={`/pipeline?lead=${t.leadId}`}>
                  {lead}
                </Link>
              </>
            ) : null}
          </div>
        </div>
        {t.status === "new" ? (
          <button className="btn sm" onClick={() => void mark("handled")} disabled={Boolean(busy)}>
            <CircleCheck size={14} /> Done
          </button>
        ) : (
          <button className="btn sm ghost" onClick={() => void mark("new")} disabled={Boolean(busy)}>
            Mark as waiting
          </button>
        )}
      </div>
      <div className="card-body stack">
        <div className="faint small">{t.subject}</div>
        {t.mood === "unsubscribe" && <div className="tip warn">They asked not to be emailed. Rainmaker won&apos;t email them again unless you take them off the do-not-email list.</div>}
        <div className="stack" style={{ gap: 10 }}>
          {t.messages.map((m) => (
            <div
              key={m.gmailId}
              style={{
                alignSelf: m.direction === "out" ? "flex-end" : "flex-start",
                maxWidth: "92%",
                padding: "10px 12px",
                borderRadius: 12,
                background: m.direction === "out" ? "var(--brand-soft)" : "var(--panel-2)",
                border: "1px solid var(--line)",
              }}
            >
              <div className="faint small" style={{ marginBottom: 4 }}>
                {m.direction === "out" ? "You" : m.from.name || m.from.email} · {fullWhen(m.at)}
              </div>
              <div style={{ whiteSpace: "pre-wrap", fontSize: 14, lineHeight: 1.5, overflowWrap: "anywhere" }}>{m.text || "(no words, maybe just a file)"}</div>
            </div>
          ))}
        </div>
        {t.mood !== "unsubscribe" && (
          <form onSubmit={reply} className="stack" style={{ gap: 10 }}>
            <label className="field">
              <span>Your answer</span>
              <textarea className="textarea" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={`Hi ${(t.name || "").split(" ")[0] || "there"},`} />
            </label>
            <Attachments files={files} onChange={setFiles} />
            <LaterPicker value={later} onChange={setLater} />
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="btn primary" type="submit" disabled={Boolean(busy) || !text.trim()}>
                {busy === "reply" ? <LoaderCircle size={15} className="spin" /> : <Send size={15} />} {later ? "Schedule answer" : "Send answer"}
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}
