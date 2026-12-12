"use client";

import { useState } from "react";
import { compactNum, PLATFORM_NAME, type BizView, type Campaign } from "@/lib/biz";
import type { CampaignPick, Workspace, WorkspaceProposal } from "@/lib/manager";
import { ago, planSteps } from "@/lib/plan";

// The clipping manager: the plan from campaigns to payouts, niche workspaces,
// the account audit, and campaign briefs read into campaigns.

type Run = (action: string, payload?: Record<string, unknown>) => Promise<unknown>;

const PRIORITY: Record<CampaignPick["priority"], { label: string; cls: string }> = {
  prioritize: { label: "Prioritize", cls: "lime" },
  good: { label: "Good", cls: "cyan" },
  skip: { label: "Skip", cls: "dark" },
};
const SOURCE_LABEL: Record<string, string> = { vyro: "Vyro", contentrewards: "Content Rewards", whop: "Whop", other: "" };

// ── The plan, step by step ────────────────────────────────────────────

/** The seven steps from finding campaigns to tuning, with where each one stands. */
export function ManagerPlan({ v }: { v: BizView }) {
  const steps = planSteps(v);
  return (
    <section className="panel" aria-label="The plan">
      <div className="ph">
        <span className="name">The plan</span>
        <span className="right hint">campaign → workspace → style → clip → post → learn</span>
      </div>
      <div className="pb">
        <ol className="mgr-steps">
          {steps.map((s) => (
            <li key={s.n} className={`mgr-step${s.done ? " done" : ""}`}>
              <span className="mgr-n" aria-hidden>
                {s.done ? "✓" : s.n}
              </span>
              <div style={{ minWidth: 0 }}>
                <div className="opp-name">
                  {s.title}
                  <span className="sr-only">{s.done ? " (done)" : " (to do)"}</span>
                </div>
                <div className="hint">{s.state}</div>
                {s.next && <div className="mgr-next">{s.next}</div>}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ── Campaign picks: badges, apply / join, brief import ──────────────────

/** Where a campaign ranks for your accounts, shown on its row. */
export function PickLine({ pick }: { pick?: CampaignPick }) {
  const [open, setOpen] = useState(false);
  if (!pick) return null;
  const p = pick.needsAccount ? { label: "Needs an account", cls: "amber" } : PRIORITY[pick.priority];
  return (
    <div className="pick">
      <span className={`pill ${p.cls}`}>{p.label}</span>
      <span className="pick-score" title="Rate 40%, budget left 20%, platforms you can post 25%, niche workspace 15%">
        {pick.score}
      </span>
      <span className="hint">
        {pick.covered.length ? `posts on ${pick.covered.map((x) => PLATFORM_NAME[x]).join(", ")}` : "no account can post it"}
        {pick.missing.length ? ` · missing ${pick.missing.map((x) => PLATFORM_NAME[x]).join(", ")}` : ""}
      </span>
      <button className="chipbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide why" : "Why"}
      </button>
      {open && (
        <ul className="reasons wide-row">
          {pick.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Apply / joined state and buttons for a campaign you haven't joined yet. */
export function JoinActions({ k, pick, run }: { k: Campaign; pick?: CampaignPick; run: Run }) {
  if (k.joined !== false) return null;
  const reason = pick ? pick.reasons.join("; ") : "";
  return (
    <div className="opp-actions" style={{ flexWrap: "wrap" }}>
      <span className="hint" style={{ marginRight: "auto" }}>
        {k.appliedAt ? `Applied ${ago(k.appliedAt)}: waiting to be accepted` : "Not joined: its creators aren't clipped yet"}
      </span>
      {k.url && (
        <a className="chipbtn" href={k.url} target="_blank" rel="noreferrer">
          Open to apply ↗
        </a>
      )}
      {!k.appliedAt ? (
        <button className="chipbtn" onClick={() => run("campaign.applied", { id: k.id, reason }).catch(() => {})}>
          I applied
        </button>
      ) : (
        <button className="chipbtn" onClick={() => run("campaign.applied", { id: k.id, undo: true }).catch(() => {})}>
          Undo applied
        </button>
      )}
      <button className="chipbtn on" onClick={() => run("campaign.join", { id: k.id }).catch(() => {})} title="You were accepted: start clipping its creators">
        Joined
      </button>
    </div>
  );
}

/** Paste a campaign's brief (Vyro, Content Rewards…) and get it as a campaign. onDone gets what was read, for the
 *  parent to show: it closes this panel, so a message kept here would vanish with it. */
export function BriefImport({ v, run, busy, onDone }: { v: BizView; run: Run; busy: string | null; onDone: (msg: string) => void }) {
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const go = () =>
    run("campaign.import", { text, url: url.trim() || undefined })
      .then((r) => {
        const res = r as { engine: string; note?: string; tracked: string[]; failed: string[]; missing: string[]; otherPlatforms: string[] };
        const bits = [
          `Read with ${res.engine === "claude" ? "Claude" : "patterns"}.`,
          res.note ?? "",
          res.tracked.length ? `Now tracking ${res.tracked.join(", ")}.` : "",
          res.failed.length ? `Couldn't look up: ${res.failed.join("; ")}.` : "",
          res.missing.length ? `Not in the brief: ${res.missing.join(", ")} (fill in with Edit).` : "",
          res.otherPlatforms.length ? `It also pays on ${res.otherPlatforms.join(", ")}, which Clip Factory doesn't post to.` : "",
          "Saved as not joined: apply on its page, then mark it Joined.",
        ].filter(Boolean);
        setText("");
        setUrl("");
        onDone(bits.join(" "));
      })
      .catch(() => {});
  return (
    <div className="brief">
      <label className="field wide">
        Campaign brief
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Copy everything on the campaign's page (name, $ per 1K views, prize pool, budget left, max per clip, platforms, rules, the channels to clip) and paste it here." />
      </label>
      <div className="opp-main">
        <input className="chipbtn grow" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Campaign page link (where you apply and submit)" aria-label="Campaign page link" />
        <button className="btn primary" disabled={text.trim().length < 20 || busy === "campaign.import"} onClick={go}>
          {busy === "campaign.import" ? "Reading…" : "Read brief"}
        </button>
      </div>
      <p className="hint">{v.setup.claude ? "Claude reads the terms; you can fix anything with Edit." : "Without a Claude key, simple patterns pick out the numbers; check them with Edit."} Links to YouTube, Twitch or Kick channels in the brief are tracked as its creators.</p>
    </div>
  );
}

// ── Account audit + suggested workspaces ──────────────────────────────

export function Audit({ v, run }: { v: BizView; run: Run }) {
  const make = (p: WorkspaceProposal) => run("workspace.save", { workspace: { name: p.name, niche: p.niche, campaignIds: p.campaignIds, creatorIds: p.creatorIds, accountIds: p.accountIds } }).catch(() => {});
  const order = { gap: 0, warn: 1, ok: 2 };
  const findings = [...v.audit].sort((a, b) => order[a.level] - order[b.level]);
  return (
    <section className="panel" aria-label="Account audit">
      <div className="ph">
        <span className="name">Account audit</span>
        <span className="right hint">
          {v.accounts.length} account{v.accounts.length === 1 ? "" : "s"} · {v.workspaces.length} workspace{v.workspaces.length === 1 ? "" : "s"}
        </span>
      </div>
      <div className="pb">
        <div className="biz-rows">
          {findings.map((f, i) => (
            <div key={i} className={`biz-row${f.level === "gap" ? " urgent" : ""}`}>
              <div className="opp-main" style={{ alignItems: "flex-start" }}>
                <span className={`pill ${f.level === "gap" ? "amber" : f.level === "warn" ? "dark" : "lime"}`}>{f.level === "gap" ? "Gap" : f.level === "warn" ? "Check" : "OK"}</span>
                <div style={{ minWidth: 0 }}>
                  <div className="audit-text">{f.text}</div>
                  {f.fix && <div className="hint">{f.fix}</div>}
                </div>
              </div>
            </div>
          ))}
        </div>
        {v.proposals.length > 0 && (
          <>
            <h3 className="mgr-h">Suggested workspaces</h3>
            <div className="biz-rows">
              {v.proposals.map((p) => (
                <div key={p.niche} className="biz-row">
                  <div className="opp-main">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="opp-name">{p.name}</div>
                      <div className="hint">{p.why}</div>
                    </div>
                    <button className="chipbtn on" onClick={() => make(p)}>
                      Make it
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

// ── Workspaces ────────────────────────────────────────────────────────

const EMPTY_WS = { id: "", name: "", niche: "", styleQuery: "", minScore: "60", explore: "20", creatorIds: [] as string[], accountIds: [] as string[], campaignIds: [] as string[] };

export function Workspaces({ v, run, busy }: { v: BizView; run: Run; busy: string | null }) {
  const [f, setF] = useState(EMPTY_WS);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const set = (patch: Partial<typeof EMPTY_WS>) => setF((x) => ({ ...x, ...patch }));
  const toggle = (key: "creatorIds" | "accountIds" | "campaignIds", id: string) => set({ [key]: f[key].includes(id) ? f[key].filter((x) => x !== id) : [...f[key], id] });
  const edit = (w: Workspace) => {
    setEditing(true);
    setF({ id: w.id, name: w.name, niche: w.niche, styleQuery: w.styleQuery ?? "", minScore: String(w.minScore), explore: String(Math.round(w.explore * 100)), creatorIds: w.creatorIds, accountIds: w.accountIds, campaignIds: w.campaignIds });
  };
  const save = () =>
    run("workspace.save", { workspace: { id: f.id || undefined, name: f.name, niche: f.niche, styleQuery: f.styleQuery, minScore: Number(f.minScore), explore: Number(f.explore) / 100, creatorIds: f.creatorIds, accountIds: f.accountIds, campaignIds: f.campaignIds } }).then(() => {
      setF(EMPTY_WS);
      setEditing(false);
    });
  const research = (w: Workspace) =>
    run("workspace.research", { id: w.id })
      .then((r) => {
        const res = r as { engine: string; clips: number; note?: string };
        setNote(`${w.name}: read ${res.clips} top clips${res.engine === "claude" ? " with Claude" : ""}.${res.note ? ` ${res.note}` : ""}`);
      })
      .catch(() => {});
  const chips = (key: "creatorIds" | "accountIds" | "campaignIds", items: { id: string; label: string }[], empty: string) => (
    <div className="toggles">
      {items.length ? (
        items.map((x) => (
          <button type="button" key={x.id} className={`chipbtn${f[key].includes(x.id) ? " on" : ""}`} aria-pressed={f[key].includes(x.id)} onClick={() => toggle(key, x.id)}>
            {x.label}
          </button>
        ))
      ) : (
        <span className="hint">{empty}</span>
      )}
    </div>
  );
  return (
    <section className="panel" aria-label="Workspaces">
      <div className="ph">
        <span className="name">Workspaces</span>
        <span className="right toggles">
          <button className="chipbtn" onClick={() => run("workspace.tune").catch(() => {})} disabled={!v.workspaces.length} title="Let the tuner look at the latest numbers now">
            Tune now
          </button>
          <button className="chipbtn on" onClick={() => (editing ? (setEditing(false), setF(EMPTY_WS)) : setEditing(true))}>
            {editing ? "Cancel" : "+ Workspace"}
          </button>
        </span>
      </div>
      <div className="pb">
        {editing && (
          <form
            className="biz-form"
            onSubmit={(e) => {
              e.preventDefault();
              save().catch(() => {});
            }}
          >
            <label className="field">
              Name
              <input value={f.name} onChange={(e) => set({ name: e.target.value })} required placeholder="e.g. MrBeast" />
            </label>
            <label className="field">
              Niche
              <input value={f.niche} onChange={(e) => set({ niche: e.target.value })} placeholder="e.g. comedy podcasts" />
            </label>
            <label className="field" title="Only shorts with at least this viral score get posted from this workspace">
              Post if score ≥
              <input type="number" min={0} max={100} value={f.minScore} onChange={(e) => set({ minScore: e.target.value })} />
            </label>
            <label className="field" title="Share of jobs that try a different length, cold open or caption style so the tuner keeps learning">
              Experiment (%)
              <input type="number" min={0} max={50} value={f.explore} onChange={(e) => set({ explore: e.target.value })} />
            </label>
            <label className="field wide">
              Style research search
              <input value={f.styleQuery} onChange={(e) => set({ styleQuery: e.target.value })} placeholder="default: the niche and its creators, e.g. “mrbeast clips”" />
            </label>
            <div className="field wide">
              Creators
              {chips(
                "creatorIds",
                v.creators.map((c) => ({ id: c.id, label: c.name })),
                "Track creators first.",
              )}
            </div>
            <div className="field wide">
              Accounts that post this niche
              {chips(
                "accountIds",
                v.accounts.map((a) => ({ id: a.id, label: `${a.name} · ${PLATFORM_NAME[a.platform]}` })),
                "Connect accounts first.",
              )}
            </div>
            <div className="field wide">
              Campaigns
              {chips(
                "campaignIds",
                v.campaigns.map((k) => ({ id: k.id, label: k.name })),
                "Add campaigns first.",
              )}
            </div>
            <button className="btn primary" type="submit">
              Save workspace
            </button>
          </form>
        )}
        {!v.workspaces.length && !editing && <p className="hint">A workspace groups one niche (MrBeast, comedy podcasts, sports, tech UGC…): its creators, the accounts that post them, its campaigns, the editing style that wins there, and what the tuner learned. Each account only posts its workspace&apos;s niche.</p>}
        {note && <p className="mgr-next">{note}</p>}
        <div className="biz-rows">
          {v.workspaces.map((w) => (
            <WorkspaceCard key={w.id} w={w} v={v} run={run} busy={busy} onEdit={() => edit(w)} onResearch={() => research(w)} />
          ))}
        </div>
      </div>
    </section>
  );
}

function WorkspaceCard({ w, v, run, busy, onEdit, onResearch }: { w: Workspace; v: BizView; run: Run; busy: string | null; onEdit: () => void; onResearch: () => void }) {
  const [open, setOpen] = useState(false);
  const s = w.style;
  const t = w.tuning;
  const names = (ids: string[], from: { id: string; name: string }[]) => ids.map((id) => from.find((x) => x.id === id)?.name ?? id).join(", ");
  const posts = v.posts.filter((p) => p.workspaceId === w.id && p.status === "posted");
  const len = t?.lengthSec ?? s?.lengthSec;
  const caps = t?.captionStyle ?? s?.captionStyle;
  const cold = t?.coldOpen ?? s?.coldOpen;
  return (
    <div className="biz-row">
      <div className="opp-main">
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="opp-name wrap">
            {w.name} <span className="pill dark">{w.niche}</span> <span className="pill lime">score ≥ {w.minScore}</span>
          </div>
          <div className="hint">
            {w.creatorIds.length ? names(w.creatorIds, v.creators) : "no creators"} · {w.accountIds.length ? names(w.accountIds, v.accounts) : "no accounts"} · {w.campaignIds.length ? names(w.campaignIds, v.campaigns) : "no campaigns"} · {posts.length} posted
          </div>
          <div className="hint">
            {len ? `${len[0]}–${len[1]} s` : "default length"} · {caps ? `${caps} captions` : "default captions"} · {cold === undefined ? "default cold open" : cold ? "cold open" : "no cold open"}
            {t?.tunedAt ? ` · tuned ${ago(t.tunedAt)}` : ""}
            {s ? ` · style from ${s.sample.length} clips, ${ago(s.researchedAt)}` : " · style not researched"}
          </div>
        </div>
      </div>
      <div className="opp-actions" style={{ flexWrap: "wrap" }}>
        <button className="chipbtn on" onClick={onResearch} disabled={busy === "workspace.research"}>
          {busy === "workspace.research" ? "Researching…" : s ? "Research again" : "Research style"}
        </button>
        {(s || t?.decisions.length) && (
          <button className="chipbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide" : "Style & tuning"}
          </button>
        )}
        {t && (
          <button className="chipbtn" onClick={() => confirm(`Forget what the tuner learned for ${w.name}?`) && run("workspace.resetTuning", { id: w.id }).catch(() => {})}>
            Reset tuning
          </button>
        )}
        <button className="chipbtn" onClick={onEdit}>
          Edit
        </button>
        <button className="chipbtn" onClick={() => confirm(`Delete workspace ${w.name}?`) && run("workspace.remove", { id: w.id }).catch(() => {})}>
          Delete
        </button>
      </div>
      {open && (
        <div className="ws-detail">
          {s && (
            <>
              <h3 className="mgr-h">
                What wins in “{s.query}” {s.engine === "claude" ? "(read by Claude)" : "(from the numbers)"}
              </h3>
              {s.hookPatterns.length > 0 && (
                <>
                  <div className="hint">Hooks</div>
                  <ul className="reasons">
                    {s.hookPatterns.map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ul>
                </>
              )}
              {s.titleFormulas.length > 0 && (
                <>
                  <div className="hint">Titles</div>
                  <ul className="reasons">
                    {s.titleFormulas.map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ul>
                </>
              )}
              <p className="hint">
                {s.lengthSec[0]}–{s.lengthSec[1]} s · {s.captionStyle} captions · {s.coldOpen ? "cold open" : "no cold open"}. {s.pacing}
              </p>
              {s.notes && <p className="hint">{s.notes}</p>}
              <div className="hint">Top clips read</div>
              <ul className="reasons">
                {s.sample.slice(0, 5).map((x) => (
                  <li key={x.id}>
                    <a href={x.url} target="_blank" rel="noreferrer">
                      {x.title}
                    </a>{" "}
                    ({compactNum(x.views)} views, {Math.round(x.durationSec)} s, {x.channel})
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3 className="mgr-h">What the tuner changed</h3>
          {t?.decisions.length ? (
            <ul className="reasons">
              {t.decisions.slice(0, 8).map((d) => (
                <li key={`${d.t}-${d.knob}`}>
                  {new Date(d.t).toLocaleDateString()}: {d.why}
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">Nothing yet: it compares clip lengths, cold opens and caption styles once there are 3+ settled posts of each, and switches when one wins by 5% or more.</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Retention and engagement for a posted short, in a few words. */
export function metricsLine(m?: { avgViewPct?: number; skipRate?: number; engagementRate?: number }): string {
  if (!m) return "";
  const bits = [m.avgViewPct !== undefined ? `${Math.round(m.avgViewPct * 100)}% watched` : "", m.skipRate !== undefined ? `${Math.round(m.skipRate * 100)}% swiped` : "", m.engagementRate !== undefined ? `${(m.engagementRate * 100).toFixed(1)}% engaged` : ""].filter(Boolean);
  return bits.length ? ` · ${bits.join(" · ")}` : "";
}
