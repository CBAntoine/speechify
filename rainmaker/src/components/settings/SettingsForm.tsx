"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AtSign, Bot, ChartCandlestick, ChartLine, Check, ChevronDown, CircleX, Database, Film, ImageIcon, LoaderCircle, MapPin, MessageSquare, MonitorPlay, Radar, Save, Send, Trash2 } from "lucide-react";
import { api, useToast } from "@/components/client";
import { ItemSteps, TickKey } from "@/components/setup/SetupList";
import { CopilotConnection } from "./CopilotConnection";
import { AiChoice } from "./AiChoice";
import type { AiStatus } from "@/lib/brain-words";
import type { AgencyProfile } from "@/lib/types";
import type { Integrations } from "@/lib/config";
import type { SetupItem } from "@/lib/setup";

function Status({ ok, on, off }: { ok: boolean; on: string; off: string }) {
  return (
    <span className={`badge ${ok ? "good" : "warm"}`}>
      {ok ? <Check size={12} /> : <CircleX size={12} />} {ok ? on : off}
    </span>
  );
}

export function SettingsForm({
  profile: initial,
  integrations: i,
  ai,
  niches,
  storage,
  setup,
  extras,
}: {
  profile: AgencyProfile;
  integrations: Integrations;
  ai: AiStatus;
  niches: { id: string; label: string }[];
  storage: { kind: "file" | "postgres"; label: string; persistent: boolean };
  setup: { done: number; total: number; left: { id: string; title: string }[] };
  extras: SetupItem[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [p, setP] = useState(initial);
  const [services, setServices] = useState(initial.services.join(", "));
  const [saving, setSaving] = useState(false);
  const [agentSetup, setAgentSetup] = useState<{ environmentId: string; agents: Record<string, { agentId: string; version: number }> } | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  const [advanced, setAdvanced] = useState(false);

  // /settings#advanced (where "Set up" links for the extras land) opens the Advanced section.
  useEffect(() => {
    if (window.location.hash === "#advanced") setAdvanced(true);
  }, []);

  const set = (k: keyof AgencyProfile) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setP({ ...p, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api("/api/settings", { method: "PUT", json: { ...p, services: services.split(",").map((s) => s.trim()).filter(Boolean) } });
      toast("Saved. Agents use this from their next run.");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSaving(false);
    }
  }

  async function setupAgents() {
    setSettingUp(true);
    try {
      setAgentSetup(await api("/api/agents/setup", { method: "POST" }));
      toast("Agents are ready on Claude");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSettingUp(false);
    }
  }

  return (
    <div className="grid-2 wide-left">
      <form className="card" onSubmit={save}>
        <div className="card-head">
          <h2>Your agency</h2>
          <span className="faint small">Used in every email, ad and agent run</span>
        </div>
        <div className="card-body stack">
          <div className="grid-2">
            <label className="field">
              <span>Agency name</span>
              <input className="input" value={p.agencyName} onChange={set("agencyName")} required />
            </label>
            <label className="field">
              <span>Your name (signs messages)</span>
              <input className="input" value={p.ownerName} onChange={set("ownerName")} placeholder="Sam Rivera" />
            </label>
            <label className="field">
              <span>Reply-to email</span>
              <input className="input" type="email" value={p.email} onChange={set("email")} placeholder="sam@agency.com" />
            </label>
            <label className="field">
              <span>Home city</span>
              <input className="input" value={p.city} onChange={set("city")} placeholder="e.g. Calgary, AB" />
            </label>
            <label className="field">
              <span>Website</span>
              <input className="input" value={p.website} onChange={set("website")} />
            </label>
            <label className="field">
              <span>Phone</span>
              <input className="input" value={p.phone} onChange={set("phone")} />
            </label>
          </div>
          <details className="fold">
            <summary>
              <span>
                <b>More about your agency</b>
                <small>Your offer, prices, results, writing voice and target niches. Agents write better with them.</small>
              </span>
              <ChevronDown size={17} className="chev faint" aria-hidden />
            </summary>
            <div className="stack fold-body">
              <label className="field">
                <span>Booking link</span>
                <input className="input" value={p.calendarUrl} onChange={set("calendarUrl")} placeholder="Your calendar page" />
              </label>
              <label className="field">
                <span>Postal address for email footers</span>
                <input className="input" value={p.mailingAddress} onChange={set("mailingAddress")} placeholder="Business emails must include one" />
                <small>Needed before Autopilot may send emails without asking you.</small>
              </label>
              <label className="field">
                <span>Core offer</span>
                <textarea className="textarea" rows={3} value={p.coreOffer} onChange={set("coreOffer")} placeholder="Who you help, the result you get them, and why it's low-risk" />
                <small>One or two sentences: who you help, the result, and why it&apos;s low-risk.</small>
              </label>
              <label className="field">
                <span>Services (comma-separated)</span>
                <input className="input" value={services} onChange={(e) => setServices(e.target.value)} />
              </label>
              <label className="field">
                <span>Pricing</span>
                <input className="input" value={p.pricing} onChange={set("pricing")} placeholder="Your setup fee and monthly price" />
              </label>
              <label className="field">
                <span>Proof and results</span>
                <textarea className="textarea" rows={2} value={p.proof} onChange={set("proof")} placeholder="Real numbers only, e.g. 'Booked 41 new patients for a dental office in 60 days'. Agents never invent proof." />
              </label>
              <label className="field">
                <span>Writing voice</span>
                <input className="input" value={p.voice} onChange={set("voice")} />
              </label>
              <div className="field">
                <span>Target niches</span>
                <div className="chips">
                  {niches.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      className="chip"
                      aria-pressed={p.targetNiches.includes(n.id)}
                      onClick={() => setP({ ...p, targetNiches: p.targetNiches.includes(n.id) ? p.targetNiches.filter((x) => x !== n.id) : [...p.targetNiches, n.id] })}
                    >
                      {p.targetNiches.includes(n.id) && <Check size={12} />} {n.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </details>
          <div>
            <button className="btn primary" disabled={saving}>
              {saving ? <LoaderCircle size={15} className="spin" /> : <Save size={15} />} Save
            </button>
          </div>
        </div>
      </form>

      <div className="stack" style={{ gap: 14 }}>
        <section className="card">
          <div className="card-head">
            <h2>Connections</h2>
            <Link href="/setup" className="btn sm">
              Open Setup
            </Link>
          </div>
          <div className="card-body stack" style={{ gap: 6 }}>
            <div className="row" style={{ gap: 8 }}>
              <Status ok={!setup.left.length} on="All connected" off={`${setup.left.length} to go`} />
              <span className="muted small">
                {setup.done} of {setup.total} done
              </span>
            </div>
            {setup.left.length > 0 && (
              <ul className="muted small" style={{ margin: 0, paddingLeft: 18 }}>
                {setup.left.map((x) => (
                  <li key={x.id}>
                    <Link href={`/setup#${x.id}`} className="text-link" style={{ fontWeight: 500 }}>
                      {x.title}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <AiChoice initial={ai} />

        <details className="card fold-card" id="advanced" open={advanced} onToggle={(e) => setAdvanced(e.currentTarget.open)}>
          <summary>
            <span>
              <b>Advanced</b>
              <small>Your copilot, how agents run, where clients come from, extra search sources, your data and Start fresh.</small>
            </span>
            <ChevronDown size={17} className="chev faint" aria-hidden />
          </summary>
          <div className="list">
            <CopilotConnection elevenlabs={i.elevenlabs} />
            <div className="list-item">
              <span className="icon-tile" style={{ background: "var(--violet-soft)", color: "var(--violet)" }}>
                <Bot size={15} />
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <div className="row between" style={{ gap: 8 }}>
                  <b>How agents run</b>
                  <span className="badge">{ai.brain === "elevenlabs" ? "ElevenLabs" : ai.brain === "none" ? "Fixed script" : "Claude"}</span>
                </div>
                <div className="muted small">
                  {ai.brain === "elevenlabs"
                    ? "Your ElevenLabs agent does the thinking and this app's server runs the steps it asks for. A run pauses after about 4½ minutes; send a follow-up to carry on."
                    : ai.brain === "none"
                      ? `Agents follow a fixed script until ${ai.use === "elevenlabs" ? "ElevenLabs" : "Claude"} is connected.`
                      : i.agentRuntime === "managed"
                        ? `Claude runs each agent on its own servers and this app answers its questions about your pipeline. Each run is capped at $${i.runBudgetUsd.toFixed(2)}.`
                        : `Each agent runs on this app's server, with Claude doing the thinking. Each run is capped at $${i.runBudgetUsd.toFixed(2)}.`}
                </div>
                {ai.brain === "claude" && i.agentRuntime === "managed" && (
                  <div style={{ marginTop: 8 }}>
                    <button className="btn sm" onClick={() => void setupAgents()} disabled={settingUp}>
                      {settingUp ? <LoaderCircle size={13} className="spin" /> : <Bot size={13} />} Update your agents on Claude
                    </button>
                    {agentSetup && (
                      <div className="mono" style={{ marginTop: 8, color: "var(--text-2)" }}>
                        {Object.entries(agentSetup.agents).map(([k, v]) => (
                          <div key={k}>
                            {k}: version {v.version}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </span>
            </div>
            <div className="list-item">
              <span className="icon-tile" style={{ background: "var(--good-soft)", color: "var(--good)" }}>
                <Radar size={15} />
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <b>Where new clients come from</b>
                <ul className="muted small" style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                  <li>OpenStreetMap, the free world map.</li>
                  <li>City business-licence lists: Toronto, Vancouver, Calgary and Edmonton publish theirs, contractors included.</li>
                  <li>
                    {ai.brain === "claude"
                      ? "Claude web research, when the free sources find fewer than 20 businesses: roughly 10–30 cents a search."
                      : ai.brain === "elevenlabs"
                        ? "Claude web research: off while your ElevenLabs agent does the AI work."
                        : "Claude web research, once Claude is connected."}
                  </li>
                  <li>Each business&apos;s own website, for its phone, email and the gaps you sell against. Rainmaker follows each site&apos;s rules for robots.</li>
                </ul>
              </span>
            </div>
            {extras.length > 0 && (
              <div className="list-item">
                <TickKey />
              </div>
            )}
            {extras.map((x) => (
              <div key={x.id} className="list-item">
                <span className="icon-tile" style={{ background: "var(--teal-soft)", color: "var(--teal)" }}>
                  {x.id === "places" ? <MapPin size={15} /> : x.id === "pexels" ? <ImageIcon size={15} /> : x.id === "grok" ? <Film size={15} /> : x.id === "youtube" ? <MonitorPlay size={15} /> : x.id === "firecrawl" ? <AtSign size={15} /> : x.id === "tiingo" ? <ChartLine size={15} /> : x.id === "alpaca" ? <ChartCandlestick size={15} /> : x.id === "telegram" ? <Send size={15} /> : <MessageSquare size={15} />}
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <div className="row between" style={{ gap: 8 }}>
                    <b>{x.title} (optional)</b>
                    <Status ok={x.done} on={x.status} off={x.status} />
                  </div>
                  <div className="muted small">{x.why}</div>
                  <ItemSteps item={x} />
                </span>
              </div>
            ))}
            <div className="list-item">
              <span className="icon-tile">
                <Database size={15} />
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <b>Your data</b>
                <div className="muted small" style={{ marginBottom: 4 }}>
                  {storage.persistent
                    ? storage.kind === "postgres"
                      ? "Saved in your database, shared by every device you sign in from."
                      : `Saved in a file on this computer (${storage.label}). Back it up to keep your pipeline.`
                    : "Not saved permanently yet: see Setup."}
                </div>
                <StartFresh />
              </span>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}

type FreshPlan = { leads: number; drafts: number; tasks: number; campaigns: number; activity: number; keptClients: string[]; agents: number; knowledge: number; videos: number; motion?: number };

/** Delete every lead and what hangs off it (paying clients stay), after typing DELETE. */
function StartFresh() {
  const toast = useToast();
  const router = useRouter();
  const [plan, setPlan] = useState<FreshPlan | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  async function prepare() {
    setBusy(true);
    try {
      setPlan(await api<FreshPlan>("/api/settings/fresh"));
      setTyped("");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function run() {
    setBusy(true);
    try {
      const r = await api<FreshPlan & { eleven: { deleted: number; failed: number } }>("/api/settings/fresh", { method: "POST", json: { confirm: typed } });
      toast(`Started fresh: deleted ${r.leads} lead${r.leads === 1 ? "" : "s"}${r.eleven.failed ? `. ${r.eleven.failed} ElevenLabs agent(s) couldn't be deleted; remove them in ElevenLabs.` : "."}`);
      setPlan(null);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(false);
    }
  }

  const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  return (
    <div className="stack" style={{ gap: 8, paddingTop: 12, borderTop: "1px solid var(--line)" }}>
      <b className="small">Start fresh</b>
      <div className="muted small">
        Deletes every lead with its drafts, tasks, ad campaigns and activity, and the demo receptionists and AI guides built for them in ElevenLabs. Paying clients, orders, your
        settings, prices and Autopilot settings stay.
      </div>
      {!plan ? (
        <div>
          <button className="btn sm danger" onClick={() => void prepare()} disabled={busy}>
            {busy ? <LoaderCircle size={14} className="spin" /> : <Trash2 size={14} />} Start fresh…
          </button>
        </div>
      ) : plan.leads === 0 && !plan.drafts && !plan.tasks && !plan.campaigns && !plan.videos && !plan.motion ? (
        <div className="row wrap" style={{ gap: 8 }}>
          <span className="small">There are no leads to delete.</span>
          <button className="btn sm ghost" onClick={() => setPlan(null)}>
            OK
          </button>
        </div>
      ) : (
        <div className="tip warn stack" style={{ gap: 8, alignItems: "stretch" }}>
          <span className="small">
            This deletes {n(plan.leads, "lead")}, {n(plan.drafts, "draft")}, {n(plan.tasks, "task")}, {n(plan.campaigns, "ad campaign")}
            {plan.videos ? `, ${n(plan.videos, "video ad")}` : ""}
            {plan.motion ? `, ${n(plan.motion, "motion ad")}` : ""}
            {plan.agents ? `, and ${n(plan.agents, "demo agent")} in ElevenLabs` : ""}. It can&apos;t be undone.
            {plan.keptClients.length ? ` ${n(plan.keptClients.length, "paying client")} stay${plan.keptClients.length === 1 ? "s" : ""}: ${plan.keptClients.slice(0, 3).join(", ")}${plan.keptClients.length > 3 ? "…" : ""}.` : ""}
          </span>
          <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type DELETE to confirm" aria-label="Type DELETE to confirm" autoCapitalize="characters" autoComplete="off" />
          <div className="row wrap" style={{ gap: 8 }}>
            <button className="btn sm danger" onClick={() => void run()} disabled={busy || typed.trim().toUpperCase() !== "DELETE"}>
              {busy ? <LoaderCircle size={14} className="spin" /> : <Trash2 size={14} />} Delete all leads
            </button>
            <button className="btn sm ghost" onClick={() => setPlan(null)} disabled={busy}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
