import Link from "next/link";
import { ArrowRight, CalendarClock, CircleAlert, CircleDashed, Clapperboard, Flame, Inbox, ListTodo, Megaphone, MessageSquare, PenLine, Radar, TrendingUp, UserPlus } from "lucide-react";
import { AskBar } from "@/components/today/AskBar";
import { InstallBanner } from "@/components/today/InstallBanner";
import { AgentAvatar, Empty, PageHead } from "@/components/ui";
import { AGENTS } from "@/lib/agents/roster";
import { dollars } from "@/lib/catalog";
import { dailyView } from "@/lib/faceless/daily";
import { todayLines, type TodayLine } from "@/lib/faceless/daily-plan";
import { dueLabel, greeting, money, timeAgo } from "@/lib/format";
import { realOrders, salesStats } from "@/lib/payments/encode";
import { setupSummary } from "@/lib/setup";
import { currentSetup } from "@/lib/setup-server";
import { readDb } from "@/lib/store";
import { STAGES } from "@/lib/types";
import { PRIVACY } from "@/lib/youtube/plan";
import { youtubeView } from "@/lib/youtube/post";

// Today: one screen. Ask Rainmaker, the daily video when one is ready to
// post, what's left to set up, one row of numbers, what needs you, and what
// just happened. Everything else has its own tab.

export const dynamic = "force-dynamic";

const ACTIVITY_ICON = { lead: UserPlus, draft: PenLine, ad: Megaphone, agent: Radar, stage: TrendingUp, task: ListTodo, system: Inbox };

export default async function Today() {
  const db = await readDb();
  const setup = setupSummary(await currentSetup(db));
  const { leads, drafts, tasks, profile } = db;
  const open = leads.filter((l) => l.stage !== "won" && l.stage !== "lost");
  const hot = leads.filter((l) => l.stage === "new" && (l.score ?? 0) >= 70);
  const pending = drafts.filter((d) => d.status === "pending");
  const openTasks = tasks.filter((t) => !t.done).sort((a, b) => (a.due ?? "z").localeCompare(b.due ?? "z"));
  const dueSoon = openTasks.filter((t) => t.due && Date.parse(t.due) < Date.now() + 2 * 86400_000);
  const pipelineValue = open.reduce((a, l) => a + (l.value ?? 0), 0);
  const first = profile.ownerName.split(" ")[0];
  const leadName = (id?: string) => leads.find((l) => l.id === id)?.name;

  const sales = salesStats(db.orders);
  const doNext: { href: string; icon: React.ReactNode; title: string; sub: string; tone: string }[] = [];
  const orders = realOrders(db.orders);
  for (const o of orders.filter((x) => x.status === "past_due").slice(0, 2))
    doNext.push({ href: "/sales", icon: <CircleAlert size={15} />, title: `Payment failed: ${o.business ?? o.email ?? "a client"}`, sub: `${o.offerName}. Check in before it cancels.`, tone: "var(--hot)" });
  for (const o of orders.filter((x) => x.status === "active" && x.fulfillment?.status === "error").slice(0, 2))
    doNext.push({ href: "/sales", icon: <CircleAlert size={15} />, title: `Finish onboarding ${o.business ?? o.email ?? "a client"}`, sub: "A setup step needs you", tone: "var(--warm)" });
  if (pending.length)
    doNext.push({ href: "/inbox", icon: <Inbox size={15} />, title: `Approve ${pending.length} message${pending.length > 1 ? "s" : ""}`, sub: "Nothing goes out until you say so.", tone: "var(--hot)" });
  // The daily video. The one waiting for an OK goes at the top of the screen, where one tap posts it
  // without scrolling; what stopped one being made goes with the rest of what needs the owner.
  let videoReady: TodayLine | undefined;
  if (db.faceless?.daily) {
    const yt = youtubeView(db);
    const channel = yt.channel && !yt.error ? { channel: yt.channel.title, privacy: PRIVACY[yt.privacy].label } : undefined;
    for (const l of todayLines(await dailyView(db), channel)) {
      if (l.tone === "hot" && !videoReady) videoReady = l;
      else doNext.push({ href: l.href, icon: l.tone === "hot" ? <Clapperboard size={15} /> : <CircleAlert size={15} />, title: l.title, sub: l.sub, tone: l.tone === "hot" ? "var(--hot)" : "var(--warm)" });
    }
  }
  const buyers = (db.reddit?.signals ?? []).filter((s) => s.status === "new" && Date.now() - Date.parse(s.createdAt) < 24 * 3_600_000);
  if (buyers.length) {
    const best = [...buyers].sort((a, b) => b.score - a.score)[0];
    doNext.push({
      href: "/prospects?mode=reddit",
      icon: <MessageSquare size={15} />,
      title: `${buyers.length} ${buyers.length === 1 ? "person" : "people"} on Reddit asked for what you sell`,
      sub: `Best: "${best.title.slice(0, 70)}${best.title.length > 70 ? "…" : ""}" in r/${best.subreddit}. Reach them while it's fresh.`,
      tone: "var(--hot)",
    });
  }
  for (const t of dueSoon.slice(0, 3)) {
    const d = dueLabel(t.due);
    doNext.push({ href: t.leadId ? `/pipeline?lead=${t.leadId}` : "/inbox", icon: <CalendarClock size={15} />, title: t.title, sub: `${d.text}${leadName(t.leadId) ? ` · ${leadName(t.leadId)}` : ""}`, tone: d.overdue ? "var(--hot)" : "var(--warm)" });
  }
  for (const l of hot.slice(0, 3))
    doNext.push({ href: `/pipeline?lead=${l.id}`, icon: <Flame size={15} />, title: `Reach out to ${l.name}`, sub: `Score ${l.score}: ${l.signals?.find((s) => !s.positive)?.label ?? "strong fit"}`, tone: "var(--hot)" });
  for (const l of leads.filter((x) => (x.stage === "replied" || x.stage === "meeting") && x.nextStep).slice(0, 2))
    doNext.push({ href: `/pipeline?lead=${l.id}`, icon: <TrendingUp size={15} />, title: l.nextStep!, sub: `${l.name} · ${STAGES.find((s) => s.id === l.stage)?.label}`, tone: "var(--violet)" });

  const summary = [pending.length ? `${pending.length} message${pending.length === 1 ? "" : "s"} to approve` : "", hot.length ? `${hot.length} hot lead${hot.length === 1 ? "" : "s"} to contact` : ""].filter(Boolean);

  return (
    <div className="page">
      <PageHead
        title={`${greeting()}${first ? `, ${first}` : ""}`}
        keepTitle
        sub={summary.length ? `${summary.join(" and ")}.` : "Here's what needs you today."}
        actions={
          <Link href="/prospects" className="btn primary">
            <Radar size={15} /> Find clients
          </Link>
        }
      />

      <InstallBanner />
      <AskBar />

      {videoReady && (
        <section className="card" style={{ marginTop: 14 }} aria-label="The daily video">
          <div className="list">
            <Link href={videoReady.href} className="list-item">
              <span className="feed-dot" style={{ color: "var(--hot)", background: "color-mix(in srgb, var(--hot) 12%, transparent)" }}>
                <Clapperboard size={15} />
              </span>
              <span style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{videoReady.title}</div>
                {/* In full, not cut short: the tap can post it for everyone to see. */}
                <div className="faint small">{videoReady.sub}</div>
              </span>
              <ArrowRight size={15} className="faint" style={{ marginTop: 6 }} />
            </Link>
          </div>
        </section>
      )}

      {setup.left.length > 0 && (
        <section className="card setup-card" style={{ marginTop: 14 }}>
          <div className="card-head">
            <h2>Finish setting up</h2>
            <Link href="/setup" className="btn ghost sm">
              {setup.left.length} to go <ArrowRight size={14} />
            </Link>
          </div>
          <div className="list">
            {setup.left.slice(0, 3).map((i) => (
              <Link key={i.id} href={`/setup#${i.id}`} className="list-item">
                <span className="setup-mark" aria-hidden>
                  <CircleDashed size={14} />
                </span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600 }} className="truncate">
                    {i.title}
                  </div>
                  <div className="faint small truncate">{i.why}</div>
                </span>
                <ArrowRight size={15} className="faint" />
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="card numbers" aria-label="Your numbers">
        <Link href="/sales">
          <span>Monthly revenue</span>
          <b>{dollars(sales.mrr, { currency: db.store.currency })}</b>
          <small>
            {sales.active} paying client{sales.active === 1 ? "" : "s"}
          </small>
        </Link>
        <Link href="/pipeline">
          <span>Open deals</span>
          <b>{money(pipelineValue, { compact: true })}</b>
          <small>{open.length} in your pipeline</small>
        </Link>
        <Link href="/pipeline">
          <span>Hot leads</span>
          <b>{hot.length}</b>
          <small>Score 70+</small>
        </Link>
        <Link href="/inbox">
          <span>Waiting on you</span>
          <b>{pending.length + dueSoon.length}</b>
          <small>
            {pending.length} draft{pending.length === 1 ? "" : "s"} · {dueSoon.length} task{dueSoon.length === 1 ? "" : "s"}
          </small>
        </Link>
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>Do next</h2>
            <Link href="/inbox" className="btn ghost sm">
              Inbox <ArrowRight size={14} />
            </Link>
          </div>
          {doNext.length ? (
            <div className="list">
              {doNext.slice(0, 6).map((d, k) => (
                <Link key={k} href={d.href} className="list-item">
                  <span className="feed-dot" style={{ color: d.tone, background: `color-mix(in srgb, ${d.tone} 12%, transparent)` }}>
                    {d.icon}
                  </span>
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600 }} className="truncate">
                      {d.title}
                    </div>
                    <div className="faint small truncate">{d.sub}</div>
                  </span>
                  <ArrowRight size={15} className="faint" style={{ marginTop: 6 }} />
                </Link>
              ))}
            </div>
          ) : (
            <Empty
              compact
              icon={<ListTodo size={18} />}
              title={setup.left.length ? "Nothing else waiting on you" : "All clear"}
              action={
                <Link href="/prospects" className="btn sm">
                  <Radar size={14} /> Find clients
                </Link>
              }
            >
              A good time to find new clients.
            </Empty>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Just happened</h2>
          </div>
          {db.activity.length ? (
            <div className="list">
              {db.activity.slice(0, 5).map((a) => {
                const Ico = ACTIVITY_ICON[a.kind] ?? Inbox;
                const agent = AGENTS.find((x) => x.id === a.agentId);
                return (
                  <div key={a.id} className="list-item">
                    {agent ? (
                      <AgentAvatar icon={agent.icon} color={agent.color} size="sm" />
                    ) : (
                      <span className="feed-dot">
                        <Ico size={14} />
                      </span>
                    )}
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <div className="small" style={{ fontWeight: 500 }}>
                        {a.text}
                      </div>
                      <div className="faint small">{timeAgo(a.at)}</div>
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty compact title="Nothing yet">
              What you and Autopilot do shows up here.
            </Empty>
          )}
        </section>
      </div>
    </div>
  );
}
