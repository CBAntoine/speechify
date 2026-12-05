"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock, CircleCheck, CircleQuestionMark, CircleX, LoaderCircle, Mail, MailPlus, MessageSquareReply, RefreshCw, ShieldCheck, TriangleAlert, Unplug, Users, X } from "lucide-react";
import { api, CopyButton, useToast } from "@/components/client";
import { Switch } from "@/components/ui";
import { timeAgo } from "@/lib/format";
import type { DomainHealth } from "@/lib/mail/health";
import type { MailSettings } from "@/lib/mail/types";
import { Compose, type ComposeStart } from "./Compose";
import { ContactsTab, TemplatesTab } from "./EmailAudience";
import { FollowUpsTab, NewslettersTab } from "./EmailCampaigns";
import { RepliesTab, SentTab } from "./EmailLists";
import { errText, pct, Section, type LeadLite, type Overview } from "./shared";

// The Email screen: Gmail connection, numbers, every email, replies,
// follow-ups, newsletters, contacts, templates and settings, in tabs.

export const EMAIL_TABS = [
  { id: "overview", label: "Overview" },
  { id: "sent", label: "Sent & scheduled" },
  { id: "replies", label: "Replies" },
  { id: "followups", label: "Follow-ups" },
  { id: "newsletters", label: "Newsletters" },
  { id: "contacts", label: "Contacts" },
  { id: "templates", label: "Templates" },
  { id: "settings", label: "Settings" },
] as const;
export type EmailTab = (typeof EMAIL_TABS)[number]["id"];

const GMAIL_RESULT: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Gmail is connected. Emails now go out from your Gmail, and replies come back here by themselves." },
  denied: { ok: false, text: "Google wasn't given permission. Tap Connect Gmail again and tap Allow on Google's screen." },
  expired: { ok: false, text: "That sign-in took too long, or finished in a different browser. Tap Connect Gmail again, in this browser." },
  norefresh: {
    ok: false,
    text: "Google didn't hand Rainmaker a lasting key. Open your Google Account → Security → Your connections to third-party apps, remove Rainmaker, then tap Connect Gmail again.",
  },
  scope: { ok: false, text: "Rainmaker wasn't allowed to send and read email. Tap Connect Gmail again and tick the Gmail box on Google's screen." },
  api_disabled: { ok: false, text: "The Gmail API is turned off in your Google Cloud project. Turn it on (Setup has the link), wait a minute, then tap Connect Gmail again." },
  failed: { ok: false, text: "Couldn't connect Gmail." },
};

export function EmailCenter({
  initial,
  tab: startTab,
  gmail,
  why,
  leads,
  agents,
  blanks,
  ownerName,
}: {
  initial: Overview;
  tab: EmailTab;
  gmail?: string;
  why?: string;
  leads: LeadLite[];
  agents: { id: string; name: string }[];
  blanks: { name: string; means: string }[];
  ownerName: string;
}) {
  const toast = useToast();
  const [ov, setOv] = useState(initial);
  const [tab, setTab] = useState<EmailTab>(startTab);
  const [result, setResult] = useState(gmail ? (GMAIL_RESULT[gmail] ?? GMAIL_RESULT.failed) : null);
  const [compose, setCompose] = useState<ComposeStart | null>(null);
  // The email just written, so Sent & scheduled shows it straight away.
  const [justSent, setJustSent] = useState<{ id: string; n: number }>();

  // The copilot (or a link) can open another tab while this screen is open.
  useEffect(() => setTab(startTab), [startTab]);
  useEffect(() => setOv(initial), [initial]);
  useEffect(() => {
    if (!gmail) return;
    setResult(GMAIL_RESULT[gmail] ?? GMAIL_RESULT.failed);
    // Tidy the address bar once the page has settled (Next sets it while the page starts up).
    const t = setTimeout(() => {
      const url = new URL(window.location.href);
      url.searchParams.delete("gmail");
      url.searchParams.delete("why");
      window.history.replaceState(null, "", url.toString());
    }, 0);
    return () => clearTimeout(t);
  }, [gmail]);

  const reload = useCallback(async () => {
    try {
      setOv(await api<Overview>("/api/mail"));
    } catch {
      // the numbers stay as they were
    }
  }, []);

  function pick(t: EmailTab) {
    setTab(t);
    const url = new URL(window.location.href);
    if (t === "overview") url.searchParams.delete("tab");
    else url.searchParams.set("tab", t);
    window.history.replaceState(null, "", url.toString());
  }

  const connected = Boolean(ov.account && !ov.account.error);
  const write = (start: ComposeStart = {}) => setCompose(start);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="page-head">
        <div>
          <h1>Email</h1>
          <p>{ov.account ? `Sends from ${ov.account.email}. Replies, bounces and unsubscribes come back here by themselves.` : "Send email, follow-ups and newsletters from your own Gmail."}</p>
        </div>
        <div className="head-actions">
          {connected && (
            <button className="btn primary" onClick={() => write()}>
              <MailPlus size={16} /> New email
            </button>
          )}
        </div>
      </div>

      {result && (
        <div className={`tip ${result.ok ? "neutral" : "warn"}`} role="status">
          {result.ok ? <CircleCheck size={16} /> : <TriangleAlert size={16} />}
          <div style={{ flex: 1 }}>
            {result.text}
            {!result.ok && why ? <div className="small faint" style={{ marginTop: 4 }}>Google said: {why}</div> : null}
          </div>
          <button className="btn ghost icon sm" onClick={() => setResult(null)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Not connected, or Google took the connection back: the way to (re)connect shows on every tab. */}
      {!connected && <GmailCard ov={ov} />}

      <div className="tabs" role="tablist" aria-label="Email">
        {EMAIL_TABS.map((t) => (
          <button key={t.id} role="tab" className="tab" aria-selected={tab === t.id} onClick={() => pick(t.id)}>
            {t.label}
            {t.id === "replies" && ov.counts.repliesNew > 0 && <span className="badge brand">{ov.counts.repliesNew}</span>}
          </button>
        ))}
      </div>

      {tab === "overview" && <OverviewTab ov={ov} reload={reload} write={write} pick={pick} />}
      {tab === "sent" && <SentTab agents={agents} reload={reload} write={write} focus={justSent} />}
      {tab === "replies" && <RepliesTab reload={reload} leads={leads} />}
      {tab === "followups" && <FollowUpsTab ov={ov} reload={reload} leads={leads} blanks={blanks} />}
      {tab === "newsletters" && <NewslettersTab ov={ov} reload={reload} blanks={blanks} />}
      {tab === "contacts" && <ContactsTab ov={ov} reload={reload} write={write} />}
      {tab === "templates" && <TemplatesTab ov={ov} reload={reload} write={write} blanks={blanks} />}
      {tab === "settings" && <SettingsTab ov={ov} reload={reload} ownerName={ownerName} />}

      <Compose
        open={compose !== null}
        start={compose ?? {}}
        onClose={() => setCompose(null)}
        templates={ov.templates}
        leads={leads}
        onSent={(status, _sendAt, id) => {
          toast(status === "scheduled" ? "Scheduled. It goes out from your Gmail at that time." : "Sent from your Gmail.");
          if (id) setJustSent((x) => ({ id, n: (x?.n ?? 0) + 1 }));
          void reload();
        }}
      />
    </div>
  );
}

/** Connect Gmail, or what's wrong with the connection. */
function GmailCard({ ov }: { ov: Overview }) {
  if (!ov.configured)
    return (
      <Section title="Send email from your Gmail" sub="A one-time set-up in Google, about 10 minutes. Setup walks you through it step by step.">
        <p className="muted small" style={{ margin: 0 }}>
          Once it&apos;s done, emails, follow-ups and newsletters go out from your own Gmail address and show in your Gmail&apos;s Sent folder. Replies, bounces and unsubscribes come back into
          Rainmaker by themselves. It&apos;s free: no email service to pay for.
        </p>
        <div>
          <Link href="/setup#email" className="btn primary">
            <Mail size={16} /> See the steps
          </Link>
        </div>
      </Section>
    );
  if (!ov.account)
    return (
      <Section title="Connect your Gmail" sub="Sign in with the Gmail you send from and tap Allow. Rainmaker can then send email and read replies to it.">
        <p className="muted small" style={{ margin: 0 }}>
          Google may say the app isn&apos;t checked by Google: that&apos;s because it&apos;s your own private app. Tap Continue. You can disconnect any time, here or in your Google Account.
        </p>
        <div>
          <a href="/api/mail/google/start" className="btn primary">
            <Mail size={16} /> Connect Gmail
          </a>
        </div>
      </Section>
    );
  if (ov.account.error)
    return (
      <div className="tip warn">
        <TriangleAlert size={16} />
        <div style={{ flex: 1 }}>
          <b>Gmail needs reconnecting.</b> {ov.account.error} Nothing goes out until you reconnect; scheduled emails wait.
          <div style={{ marginTop: 8 }}>
            <a href="/api/mail/google/start" className="btn sm primary">
              Reconnect Gmail
            </a>
          </div>
        </div>
      </div>
    );
  return null;
}

function CheckNow({ ov, reload }: { ov: Overview; reload: () => Promise<void> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function check() {
    setBusy(true);
    try {
      const r = await api<{ ran: boolean; why?: string; scheduled?: { sent: number }; sequences?: { sent: number }; newsletters?: { sent: number }; inbox?: { replies?: number; bounces?: number }; error?: string }>(
        "/api/mail/tick?now=1",
        { method: "POST" }
      );
      if (!r.ran) toast(r.why ?? "Checked a moment ago");
      else {
        const sent = (r.scheduled?.sent ?? 0) + (r.sequences?.sent ?? 0) + (r.newsletters?.sent ?? 0);
        const replies = r.inbox?.replies ?? 0;
        const parts = [sent ? `sent ${sent}` : "", replies ? `${replies} new repl${replies === 1 ? "y" : "ies"}` : "", r.inbox?.bounces ? `${r.inbox.bounces} bounced` : ""].filter(Boolean);
        toast(r.error ? r.error : parts.length ? `Checked: ${parts.join(", ")}.` : "Checked: nothing new.", r.error ? "error" : "ok");
      }
      await reload();
    } catch (e) {
      toast(errText(e), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="row wrap faint small" style={{ gap: 10 }}>
      <span className="row" style={{ gap: 6 }}>
        <span className="dot" style={{ background: "var(--good)" }} /> Connected to {ov.account?.email}
      </span>
      <span>{ov.lastCheckAt ? `Last checked ${timeAgo(ov.lastCheckAt)}` : "Not checked yet"}</span>
      <button className="btn sm" onClick={() => void check()} disabled={busy}>
        {busy ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />} Check for replies now
      </button>
    </div>
  );
}

function OverviewTab({ ov, reload, write, pick }: { ov: Overview; reload: () => Promise<void>; write: (s?: ComposeStart) => void; pick: (t: EmailTab) => void }) {
  const { limits, stats, counts } = ov;
  const max = Math.max(1, ...ov.series.map((d) => d.sent));
  const used = limits.daily ? Math.min(100, (limits.sentToday / limits.daily) * 100) : 0;
  return (
    <div className="stack" style={{ gap: 18 }}>
      {ov.account && !ov.account.error && <CheckNow ov={ov} reload={reload} />}
      {ov.lastError && ov.account && !ov.account.error && (
        <div className="tip warn">
          <TriangleAlert size={16} /> <div>The last check hit a problem: {ov.lastError}</div>
        </div>
      )}

      <div className="grid-4">
        <Tile label="Replies waiting" value={counts.repliesNew} onClick={() => pick("replies")} icon={<MessageSquareReply size={16} />} hot={counts.repliesNew > 0} />
        <Tile label="Scheduled" value={counts.scheduled} onClick={() => pick("sent")} icon={<CalendarClock size={16} />} />
        <Tile label="Contacts" value={counts.contacts} onClick={() => pick("contacts")} icon={<Users size={16} />} />
        <Tile label="Do not email" value={counts.doNotEmail} onClick={() => pick("contacts")} icon={<CircleX size={16} />} />
      </div>

      <Section title="Today's sending" sub="A rolling 24 hours, so Gmail never sees too much at once.">
        <div className="row between small">
          <span>
            <b>{limits.sentToday}</b> of {limits.daily} emails
          </span>
          <span className="faint">Never more than {limits.ceiling} a day from your kind of account</span>
        </div>
        <div className="progress" aria-hidden>
          <div style={{ width: `${used}%` }} />
        </div>
        <div className="faint small">
          {ov.settings.agentsCanSend
            ? `Agents sent ${limits.agentsToday} of the ${ov.settings.agentDailyCap} they may send by themselves.`
            : "Agents' emails wait in the Inbox for your OK (change it in Settings)."}{" "}
          Anything over the limit waits and goes out later by itself.
        </div>
      </Section>

      <Section title="Last 30 days" sub="Opens are a rough count: some email apps open every email by themselves, and others hide it.">
        <div className="grid-3">
          <Num label="Sent" value={stats.sent} />
          <Num label="Opened" value={pct(stats.openRate)} sub={`${stats.opened} people`} />
          <Num label="Replied" value={pct(stats.replyRate)} sub={`${stats.replied} people`} />
          <Num label="Clicked" value={ov.settings.trackClicks ? pct(stats.clickRate) : "Off"} sub={ov.settings.trackClicks ? `${stats.clicked} people` : "Turn on in Settings"} />
          <Num label="Bounced" value={pct(stats.bounceRate)} sub={`${stats.bounced} addresses`} warn={stats.bounceRate > 4} />
          <Num label="Unsubscribed" value={stats.unsubscribed} />
        </div>
        {stats.bounceRate > 4 && <div className="tip warn">More than 4 in 100 bounced. Check addresses before you send: too many bounces can get a Gmail address limited.</div>}
        <div>
          <div className="faint small" style={{ marginBottom: 6 }}>
            Sent each day, last 14 days
          </div>
          <div className="row" style={{ alignItems: "flex-end", gap: 4, height: 70 }} role="img" aria-label={`Emails sent each day: ${ov.series.map((d) => d.sent).join(", ")}`}>
            {ov.series.map((d) => (
              <div key={d.day} title={`${d.day}: ${d.sent}`} style={{ flex: 1, height: `${Math.max(4, (d.sent / max) * 100)}%`, borderRadius: 4, background: d.sent ? "var(--brand)" : "var(--sunken)" }} />
            ))}
          </div>
        </div>
      </Section>

      {ov.account && !ov.account.error && (
        <Section title="Quick start" sub="What the agents and Autopilot use too.">
          <div className="row wrap" style={{ gap: 8 }}>
            <button className="btn" onClick={() => write()}>
              <MailPlus size={15} /> Write an email
            </button>
            <button className="btn" onClick={() => pick("followups")}>
              Set up follow-ups
            </button>
            <button className="btn" onClick={() => pick("newsletters")}>
              Write a newsletter
            </button>
            <button className="btn" onClick={() => pick("templates")}>
              Save a template
            </button>
          </div>
        </Section>
      )}
    </div>
  );
}

function Tile({ label, value, icon, onClick, hot }: { label: string; value: number; icon: React.ReactNode; onClick: () => void; hot?: boolean }) {
  return (
    <button className="card card-pad" onClick={onClick} style={{ textAlign: "left", cursor: "pointer", border: hot ? "1px solid var(--brand)" : undefined }}>
      <div className="row faint small" style={{ gap: 6 }}>
        {icon} {label}
      </div>
      <div className="metric" style={{ marginTop: 6 }}>
        {value}
      </div>
    </button>
  );
}

function Num({ label, value, sub, warn }: { label: string; value: React.ReactNode; sub?: string; warn?: boolean }) {
  return (
    <div>
      <div className="faint small">{label}</div>
      <div className="metric" style={warn ? { color: "var(--hot)" } : undefined}>
        {value}
      </div>
      {sub && <div className="faint small">{sub}</div>}
    </div>
  );
}

function SettingsTab({ ov, reload, ownerName }: { ov: Overview; reload: () => Promise<void>; ownerName: string }) {
  const toast = useToast();
  const [s, setS] = useState<MailSettings>(ov.settings);
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState<DomainHealth | null>(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => setS(ov.settings), [ov.settings]);
  const set = <K extends keyof MailSettings>(k: K, v: MailSettings[K]) => setS((x) => ({ ...x, [k]: v }));

  async function save(extra: { newWebhookSecret?: boolean } = {}) {
    setBusy(true);
    try {
      const r = await api<{ settings: MailSettings }>("/api/mail", { method: "PATCH", json: { ...s, ...extra } });
      setS(r.settings);
      toast("Email settings saved");
      await reload();
    } catch (e) {
      toast(errText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  async function checkHealth() {
    setChecking(true);
    try {
      setHealth(await api<DomainHealth>(`/api/mail/health${s.sendAs ? `?address=${encodeURIComponent(s.sendAs)}` : ""}`));
    } catch (e) {
      toast(errText(e), "error");
    } finally {
      setChecking(false);
    }
  }

  async function disconnect() {
    if (!confirm("Disconnect Gmail? Nothing will go out until you connect it again. Scheduled emails, follow-ups and newsletters wait.")) return;
    try {
      await api("/api/mail/google/disconnect", { method: "POST" });
      toast("Gmail disconnected");
      await reload();
    } catch (e) {
      toast(errText(e), "error");
    }
  }

  const aliases = ov.account?.aliases ?? [];
  return (
    <div className="stack" style={{ gap: 18 }}>
      <Section title="How your emails look">
        <div className="grid-2">
          <label className="field">
            <span>Name they come from</span>
            <input className="input" value={s.fromName} onChange={(e) => set("fromName", e.target.value)} placeholder={ownerName || "Your name"} maxLength={80} />
          </label>
          <label className="field">
            <span>Send from</span>
            <select className="select" value={s.sendAs} onChange={(e) => set("sendAs", e.target.value)} disabled={!aliases.length}>
              <option value="">{ov.account?.email ?? "Your Gmail address"}</option>
              {aliases
                .filter((a) => a.email !== ov.account?.email)
                .map((a) => (
                  <option key={a.email} value={a.email}>
                    {a.email}
                  </option>
                ))}
            </select>
          </label>
          <label className="field">
            <span>Replies go to (optional)</span>
            <input className="input" type="email" value={s.replyTo} onChange={(e) => set("replyTo", e.target.value)} placeholder="The address it's sent from" />
          </label>
        </div>
        <div className="faint small">Other addresses appear under Send from once they&apos;re added in Gmail&apos;s settings (Accounts → Send mail as) and you connect Gmail again.</div>
        <div>
          <Switch
            checked={s.signature}
            onChange={(v) => set("signature", v)}
            label="Add my Gmail signature"
            hint={ov.account && !ov.account.hasSignature ? "Your Gmail has no signature yet. Add one in Gmail's settings, then connect Gmail again." : "The same signature Gmail adds when you write there."}
          />
          <Switch
            checked={s.footerOnCold}
            onChange={(v) => set("footerOnCold", v)}
            label="Add my postal address and an unsubscribe link to first emails"
            hint="Canada's anti-spam law and the US rules for business email ask for both when you email someone who hasn't written to you. Skipped when your words already have them."
          />
          <Switch checked={s.label} onChange={(v) => set("label", v)} label="Label these emails Rainmaker in Gmail" hint="So you can find them in Gmail at a glance." />
        </div>
      </Section>

      <Section title="Counting opens and clicks">
        <div>
          <Switch checked={s.trackOpens} onChange={(v) => set("trackOpens", v)} label="Count opens" hint="Adds an invisible image to each email. It's a rough count: some apps load it by themselves, some never do." />
          <Switch
            checked={s.trackClicks}
            onChange={(v) => set("trackClicks", v)}
            label="Count link clicks"
            hint="Links pass through your Rainmaker address first, so a click can be counted. Some spam filters dislike that, so it's off to start with."
          />
        </div>
      </Section>

      <Section title="Limits and agents" sub={`Rainmaker sends at most ${ov.limits.ceiling} emails a day from your kind of account, safely under Gmail's own limit. Staying well under it keeps your address in good standing.`}>
        <div className="grid-2">
          <label className="field">
            <span>Emails a day, at most</span>
            <input className="input" type="number" min={1} max={ov.limits.ceiling} value={s.dailyCap} onChange={(e) => set("dailyCap", Math.max(1, Number(e.target.value) || 1))} />
          </label>
          {s.agentsCanSend && (
            <label className="field">
              <span>Of those, agents may send</span>
              <input className="input" type="number" min={0} max={s.dailyCap} value={s.agentDailyCap} onChange={(e) => set("agentDailyCap", Math.max(0, Number(e.target.value) || 0))} />
            </label>
          )}
        </div>
        <Switch
          checked={s.agentsCanSend}
          onChange={(v) => set("agentsCanSend", v)}
          label="Let agents send emails by themselves"
          hint="Off: each email an agent or Autopilot writes waits in the Inbox for your OK. On: one-to-one emails and follow-ups go out by themselves, within the limit, never to anyone on the do-not-email list. Newsletters always wait for you."
        />
      </Section>

      <Section title="Tell another app (optional)" sub="For Zapier, Make or your own app: Rainmaker calls this address after every send, open, click, reply, bounce and unsubscribe.">
        <label className="field">
          <span>Address to call</span>
          <input className="input" type="url" value={s.webhookUrl} onChange={(e) => set("webhookUrl", e.target.value)} placeholder="https://hooks.zapier.com/…" />
        </label>
        {s.webhookUrl && s.webhookSecret && (
          <div className="stack" style={{ gap: 6 }}>
            <div className="faint small">Each call is signed with this secret code, so the other app can check it came from Rainmaker:</div>
            <div className="copy-field">
              <input className="input mono" readOnly value={s.webhookSecret} aria-label="Secret code" />
              <CopyButton text={s.webhookSecret} />
            </div>
            <div>
              <button className="btn sm ghost" onClick={() => void save({ newWebhookSecret: true })} disabled={busy}>
                Make a new secret code
              </button>
            </div>
          </div>
        )}
      </Section>

      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button className="btn primary" onClick={() => void save()} disabled={busy}>
          {busy && <LoaderCircle size={15} className="spin" />} Save email settings
        </button>
      </div>

      {ov.account && (
        <Section
          title="Will it land in inboxes?"
          sub="For an address on your own domain, four records at your domain host decide that. Gmail addresses are always fine."
          actions={
            <button className="btn sm" onClick={() => void checkHealth()} disabled={checking}>
              {checking ? <LoaderCircle size={14} className="spin" /> : <ShieldCheck size={14} />} Check
            </button>
          }
        >
          {health ? (
            <div className="stack" style={{ gap: 10 }}>
              <div className="faint small">{health.domain ? `Checked ${health.domain}` : "No address to check"}</div>
              {health.checks.map((c) => (
                <div key={c.name} className="row" style={{ gap: 10, alignItems: "flex-start" }}>
                  {c.ok === true ? <CircleCheck size={17} color="var(--good)" /> : c.ok === false ? <CircleX size={17} color="var(--hot)" /> : <CircleQuestionMark size={17} className="faint" />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b className="small">{c.name}</b> <span className="small muted">{c.detail}</span>
                    {c.fix && (
                      <div className="small" style={{ marginTop: 4 }}>
                        {c.fix} <CopyButton text={c.fix} label="Copy" className="btn sm ghost" />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="faint small">Tap Check to look up your domain&apos;s records.</div>
          )}
        </Section>
      )}

      {ov.account && (
        <Section title="Gmail connection" sub={`Connected ${timeAgo(ov.account.connectedAt)} as ${ov.account.email}${ov.account.workspace ? " (Google Workspace)" : ""}.`}>
          <div className="row wrap" style={{ gap: 8 }}>
            <a href="/api/mail/google/start" className="btn sm">
              <RefreshCw size={14} /> Connect again
            </a>
            <button className="btn sm danger" onClick={() => void disconnect()}>
              <Unplug size={14} /> Disconnect Gmail
            </button>
          </div>
          <div className="faint small">Connect again after you add a Gmail signature or another Send mail as address.</div>
        </Section>
      )}
    </div>
  );
}
