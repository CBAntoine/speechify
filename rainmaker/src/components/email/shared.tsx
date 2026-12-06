"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { LoaderCircle, Paperclip, X } from "lucide-react";
import { useClosedWork } from "@/components/Background";
import { useToast } from "@/components/client";
import type { MailOverview } from "@/lib/mail/overview";
import type { MailAttachmentRef, MailMessage, MailStatus } from "@/lib/mail/types";

// Small pieces the Email screen's tabs share.

export type Overview = MailOverview;
export type LeadLite = { id: string; name: string; email?: string; stage: string };

/** A list row from /api/mail/messages: the email without its words. */
export type MessageRow = Omit<MailMessage, "text" | "html" | "token"> & { preview: string };

export const STATUS_LABEL: Record<MailStatus, string> = {
  scheduled: "Scheduled",
  sending: "Sending",
  sent: "Sent",
  failed: "Not sent",
  canceled: "Cancelled",
};

export const KIND_LABEL: Record<string, string> = {
  outreach: "Email",
  reply: "Reply",
  sequence: "Follow-up",
  broadcast: "Newsletter",
  transactional: "Receipt",
  test: "Test",
};

/** Who sent it, in words: you, an agent, Autopilot, a sequence. */
export function byLabel(createdBy: string, agents: { id: string; name: string }[]): string {
  if (createdBy === "user") return "You";
  if (createdBy === "copilot") return "Copilot";
  if (createdBy === "autopilot") return "Autopilot";
  if (createdBy === "sequence") return "Follow-ups";
  if (createdBy === "store") return "Store";
  if (createdBy === "system") return "Rainmaker";
  if (createdBy.startsWith("agent:")) return agents.find((a) => `agent:${a.id}` === createdBy)?.name ?? "An agent";
  return createdBy;
}

/** What happened to an email, as a badge. */
export function Outcome({ m }: { m: Pick<MailMessage, "status" | "opens" | "clicks" | "repliedAt" | "bouncedAt" | "unsubscribedAt" | "sendAt" | "error"> }) {
  if (m.status === "scheduled") return <span className="badge brand">Scheduled {m.sendAt ? shortWhen(m.sendAt) : ""}</span>;
  if (m.status === "failed") return <span className="badge hot">Not sent</span>;
  if (m.status === "canceled") return <span className="badge">Cancelled</span>;
  if (m.status === "sending") return <span className="badge">Sending</span>;
  if (m.bouncedAt) return <span className="badge hot">Bounced</span>;
  if (m.unsubscribedAt) return <span className="badge warm">Unsubscribed</span>;
  if (m.repliedAt) return <span className="badge good">Replied</span>;
  if (m.clicks) return <span className="badge violet">Clicked</span>;
  if (m.opens) return <span className="badge teal">Opened</span>;
  return <span className="badge outline">Sent</span>;
}

/** "Tue 9:00 AM", or "Mar 4, 9:00 AM" when it's more than a week away. */
export function shortWhen(iso: string): string {
  const d = new Date(iso);
  const far = Math.abs(d.getTime() - Date.now()) > 6 * 86_400_000;
  return d.toLocaleString([], far ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { weekday: "short", hour: "numeric", minute: "2-digit" });
}

export function fullWhen(iso: string | undefined): string {
  return iso ? new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
}

/** A datetime-local value for tomorrow at 9:00, in the phone's own time zone. */
export function tomorrowNine(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return localInput(d);
}

export function localInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** A datetime-local value as an exact time to send, or undefined. */
export function sendAtFrom(local: string | null | undefined): string | undefined {
  if (!local) return undefined;
  const t = new Date(local).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
}

export function pct(n: number): string {
  return `${Math.round(n * 10) / 10}%`;
}

export function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** A "Send later" checkbox with its date and time. */
export function LaterPicker({ value, onChange, label = "Send later" }: { value: string | null; onChange: (v: string | null) => void; label?: string }) {
  return (
    <div className="row wrap" style={{ gap: 10 }}>
      <label className="check">
        <input type="checkbox" checked={value !== null} onChange={(e) => onChange(e.target.checked ? tomorrowNine() : null)} /> {label}
      </label>
      {value !== null && <input className="input" type="datetime-local" value={value} onChange={(e) => onChange(e.target.value)} style={{ width: "auto" }} aria-label="When to send" />}
      {value !== null && <LaterNote />}
    </div>
  );
}

/** When a scheduled email really leaves: on time with the app closed once Setup's last step is done, else when the app is next open. */
function LaterNote() {
  const closed = useClosedWork();
  if (closed) return <span className="faint small">It goes out at that time, or within half an hour after, even with Rainmaker closed.</span>;
  return (
    <span className="faint small">
      It goes out at that time if Rainmaker is open on any device, or the next time you open it.{" "}
      <Link href="/setup#schedule" className="text-link">
        Have it sent while the app is closed
      </Link>
    </span>
  );
}

const MAX_FILE = 4 * 1024 * 1024;

/** "Attach a file" and the files attached so far, each with a remove button. Files go to the app's file store first. */
export function Attachments({ files, onChange, max = 10 }: { files: MailAttachmentRef[]; onChange: (f: MailAttachmentRef[]) => void; max?: number }) {
  const toast = useToast();
  const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function attach(list: FileList | null) {
    if (!list?.length) return;
    setUploading(true);
    let next = files;
    try {
      for (const file of Array.from(list).slice(0, max - files.length)) {
        if (file.size > MAX_FILE) {
          toast(`${file.name} is over 4 MB. Share a link to it instead.`, "error");
          continue;
        }
        const form = new FormData();
        form.append("file", file);
        const res = await fetch("/api/mail/attachments", { method: "POST", body: form });
        const data = (await res.json().catch(() => ({}))) as { attachment?: MailAttachmentRef; error?: string };
        if (!res.ok || !data.attachment) throw new Error(data.error ?? `Couldn't attach ${file.name}`);
        next = [...next, data.attachment];
        onChange(next);
      }
    } catch (e) {
      toast(errText(e), "error");
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="row wrap" style={{ gap: 8 }}>
      <input ref={input} type="file" multiple hidden onChange={(e) => void attach(e.target.files)} />
      <button type="button" className="btn sm" onClick={() => input.current?.click()} disabled={uploading || files.length >= max}>
        {uploading ? <LoaderCircle size={14} className="spin" /> : <Paperclip size={14} />} Attach a file
      </button>
      {files.map((a) => (
        <span key={a.assetId} className="chip">
          {a.name} <span className="faint">{Math.max(1, Math.round(a.size / 1024))} KB</span>
          <button type="button" className="btn ghost icon sm" onClick={() => onChange(files.filter((y) => y.assetId !== a.assetId))} aria-label={`Take off ${a.name}`} style={{ height: 20, width: 20 }}>
            <X size={12} />
          </button>
        </span>
      ))}
    </div>
  );
}

/** A labelled section inside a card. */
export function Section({ title, sub, actions, children }: { title: string; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <div className="card-head">
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2>{title}</h2>
          {sub && <div className="faint small">{sub}</div>}
        </div>
        {actions}
      </div>
      <div className="card-body stack">{children}</div>
    </section>
  );
}
