"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, Send, X } from "lucide-react";
import { api, Drawer, useToast } from "@/components/client";
import type { MailAttachmentRef, MailTemplate } from "@/lib/mail/types";
import { Attachments, errText, LaterPicker, sendAtFrom, type LeadLite } from "./shared";

// Write an email from scratch (or from a template) and send it from Gmail,
// now or later, with files attached.

export interface ComposeStart {
  to?: string;
  subject?: string;
  text?: string;
  leadId?: string;
  templateId?: string;
}

export function Compose({
  open,
  start,
  onClose,
  onSent,
  templates,
  leads,
}: {
  open: boolean;
  start: ComposeStart;
  onClose: () => void;
  onSent: (status: string, sendAt?: string, id?: string) => void;
  templates: MailTemplate[];
  leads: LeadLite[];
}) {
  const toast = useToast();
  const [f, setF] = useState({ to: "", cc: "", bcc: "", subject: "", text: "", leadId: "" });
  const [templateId, setTemplateId] = useState("");
  const [more, setMore] = useState(false);
  const [later, setLater] = useState<string | null>(null);
  const [files, setFiles] = useState<MailAttachmentRef[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const tpl = start.templateId ? templates.find((t) => t.id === start.templateId) : undefined;
    setF({ to: start.to ?? "", cc: "", bcc: "", subject: start.subject ?? tpl?.subject ?? "", text: start.text ?? tpl?.body ?? "", leadId: start.leadId ?? "" });
    setTemplateId(tpl?.id ?? "");
    setMore(false);
    setLater(null);
    setFiles([]);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  function useTemplate(id: string) {
    setTemplateId(id);
    const tpl = templates.find((t) => t.id === id);
    if (tpl) setF((x) => ({ ...x, subject: tpl.subject, text: tpl.body }));
  }

  function pickLead(id: string) {
    const lead = leads.find((l) => l.id === id);
    setF((x) => ({ ...x, leadId: id, to: lead?.email && !x.to ? lead.email : x.to }));
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api<{ message: { id: string; status: string; sendAt?: string; error?: string } }>("/api/mail/messages", {
        method: "POST",
        json: {
          to: f.to,
          cc: f.cc || undefined,
          bcc: f.bcc || undefined,
          subject: f.subject,
          text: f.text,
          leadId: f.leadId || undefined,
          templateId: templateId || undefined,
          attachments: files,
          sendAt: sendAtFrom(later),
        },
      });
      if (res.message.status === "failed") throw new Error(res.message.error ?? "Gmail didn't send it");
      onSent(res.message.status, res.message.sendAt, res.message.id);
      onClose();
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  const blanks = /\{\{/.test(`${f.subject} ${f.text}`);

  return (
    <Drawer open={open} onClose={onClose} label="New email">
      <form onSubmit={send} style={{ display: "contents" }}>
        <div className="drawer-head">
          <div style={{ flex: 1 }}>
            <h2>New email</h2>
            <div className="faint small">Goes out from your Gmail, and shows in your Gmail's Sent folder.</div>
          </div>
          <button type="button" className="btn ghost icon sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="drawer-body stack" style={{ gap: 14 }}>
          <label className="field">
            <span>To</span>
            <input className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} placeholder="name@business.com (several: separate with commas)" required autoFocus={!start.to} inputMode="email" />
          </label>
          {more ? (
            <div className="grid-2">
              <label className="field">
                <span>Cc</span>
                <input className="input" value={f.cc} onChange={(e) => setF({ ...f, cc: e.target.value })} inputMode="email" />
              </label>
              <label className="field">
                <span>Bcc</span>
                <input className="input" value={f.bcc} onChange={(e) => setF({ ...f, bcc: e.target.value })} inputMode="email" />
              </label>
            </div>
          ) : (
            <button type="button" className="link-btn small" onClick={() => setMore(true)} style={{ alignSelf: "flex-start" }}>
              Add Cc or Bcc
            </button>
          )}
          <div className="grid-2">
            {templates.length > 0 && (
              <label className="field">
                <span>Start from a template</span>
                <select className="select" value={templateId} onChange={(e) => useTemplate(e.target.value)}>
                  <option value="">None</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              <span>About a lead (optional)</span>
              <select className="select" value={f.leadId} onChange={(e) => pickLead(e.target.value)}>
                <option value="">None</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                    {l.email ? "" : " (no email yet)"}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="field">
            <span>Subject</span>
            <input className="input" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} required maxLength={250} />
          </label>
          <label className="field">
            <span>Message</span>
            <textarea className="textarea" rows={12} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} required />
          </label>
          {blanks && <div className="tip neutral">Blanks like {"{{first_name}}"} are filled in for the person it's to when it goes out.</div>}
          <Attachments files={files} onChange={setFiles} />
          <LaterPicker value={later} onChange={setLater} />
          <p className="faint small" style={{ margin: 0 }}>
            A first email to someone who hasn't written to you gets your postal address and an unsubscribe link at the bottom, unless your words already have them.
          </p>
          <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
            <button type="button" className="btn ghost" onClick={onClose}>
              Close
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              {busy ? <LoaderCircle size={15} className="spin" /> : <Send size={15} />} {later ? "Schedule" : "Send"}
            </button>
          </div>
        </div>
      </form>
    </Drawer>
  );
}
