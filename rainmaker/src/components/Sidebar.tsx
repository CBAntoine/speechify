"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BookOpen, Bot, Building2, ChartCandlestick, ChevronRight, CircleDollarSign, Clapperboard, Ellipsis, Inbox, Kanban, LayoutDashboard, ListChecks, LogOut, Mail, Megaphone, Radar, Settings, X, Zap } from "lucide-react";
import { openCopilot } from "./copilot/Copilot";
import { useOverlay } from "./client";
import { InstallButton, useInstall } from "./pwa";
import { RainMark } from "./ui";

// The phone keeps four tabs and puts the rest under More; Agents and
// Playbooks sit under Advanced. Money holds Sales, Store & pricing and HQ in
// 3D as tabs; Ads holds campaigns, video ads and motion ads. HQ in 3D also
// has its own entry, because it's the screen the owner opens most for fun
// and for a quick look at the day.

/** `plain`: a full page of its own outside the app (HQ in 3D), so a plain link rather than an in-app one. */
type Entry = { href: string; label: string; short?: string; sub?: string; icon: typeof Radar; badge?: "inbox" | "replies"; also?: string[]; plain?: boolean };

const NAV: Entry[] = [
  { href: "/", label: "Today", short: "Today", icon: LayoutDashboard },
  { href: "/prospects", label: "Find clients", short: "Find", icon: Radar },
  { href: "/pipeline", label: "Pipeline", short: "Pipeline", icon: Kanban },
  { href: "/inbox", label: "Inbox", short: "Inbox", icon: Inbox, badge: "inbox" },
  { href: "/email", label: "Email", sub: "Your Gmail: replies, follow-ups and newsletters", icon: Mail, badge: "replies" },
  { href: "/ads", label: "Ads", sub: "Campaigns, video ads and motion ads", icon: Megaphone },
  { href: "/faceless", label: "Faceless videos", sub: "Model a winning video, then post your own daily", icon: Clapperboard },
  { href: "/autopilot", label: "Autopilot", sub: "Finds, pitches and onboards clients daily", icon: Zap },
  { href: "/sales", label: "Money", sub: "Sales, your store and prices", icon: CircleDollarSign, also: ["/sell"] },
  { href: "/hq", label: "HQ in 3D", sub: "Your sales, visitors and onboarding, live in 3D", icon: Building2, plain: true },
  { href: "/trading", label: "Trading lab", sub: "Test trading rules, then run them with pretend money", icon: ChartCandlestick },
];

const ADVANCED: Entry[] = [
  { href: "/agents", label: "Agents", sub: "Give one a goal and watch it work", icon: Bot },
  { href: "/playbooks", label: "Playbooks", sub: "How agencies land clients", icon: BookOpen },
];

const SETTINGS: Entry = { href: "/settings", label: "Settings", sub: "Your agency and your data", icon: Settings };

/** Phones: everything that isn't one of the four tabs. */
const MORE: Entry[] = [...NAV.slice(4), SETTINGS];

const TITLES: [string, string][] = [
  ["/prospects", "Find clients"],
  ["/pipeline", "Pipeline"],
  ["/inbox", "Inbox"],
  ["/email", "Email"],
  ["/ads", "Ads"],
  ["/agents", "Agents"],
  ["/playbooks", "Playbooks"],
  ["/autopilot", "Autopilot"],
  ["/sales", "Money"],
  ["/sell", "Money"],
  ["/trading", "Trading lab"],
  ["/settings", "Settings"],
  ["/setup", "Setup"],
  ["/share", "Shared to Rainmaker"],
];

async function signOut() {
  await fetch("/api/logout", { method: "POST" });
  window.location.href = "/login";
}

export function Sidebar({ inbox, replies = 0, agencyName, canSignOut, setupLeft }: { inbox: number; replies?: number; agencyName: string; canSignOut: boolean; setupLeft: number }) {
  const path = usePathname();
  const [more, setMore] = useState(false);
  const { canInstall, install } = useInstall();
  useEffect(() => setMore(false), [path]);
  useOverlay(more, () => setMore(false));
  const active = (e: Pick<Entry, "href" | "also">) => (e.href === "/" ? path === "/" : [e.href, ...(e.also ?? [])].some((h) => path.startsWith(h)));
  const title = TITLES.find(([p]) => path.startsWith(p))?.[1] ?? "Rainmaker";
  const moreActive = [...MORE, ...ADVANCED].some((m) => active(m)) || path.startsWith("/setup");
  const setupLabel = `${setupLeft} thing${setupLeft === 1 ? "" : "s"} to set up`;
  const countOf = (e: Entry) => (e.badge === "inbox" ? inbox : e.badge === "replies" ? replies : 0);

  const sheetLink = (m: Entry, compact = false) => {
    const inner = (
      <>
        <span className={`icon-tile ${compact ? "" : "lg"}`}>
          <m.icon size={compact ? 16 : 19} />
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 650 }}>{m.label}</div>
          {!compact && m.sub && <div className="faint small">{m.sub}</div>}
        </span>
        {countOf(m) > 0 && <span className="badge brand">{countOf(m)}</span>}
        <ChevronRight size={18} className="faint" />
      </>
    );
    return m.plain ? (
      <a key={m.href} href={m.href} className={`sheet-link ${compact ? "compact" : ""}`} onClick={() => setMore(false)}>
        {inner}
      </a>
    ) : (
      <Link key={m.href} href={m.href} className={`sheet-link ${compact ? "compact" : ""}`} aria-current={active(m) ? "page" : undefined} onClick={() => setMore(false)}>
        {inner}
      </Link>
    );
  };

  return (
    <>
      {/* Phones: top bar */}
      <header className="mobile-bar">
        <Link href="/" className="row" style={{ gap: 9 }} aria-label="Rainmaker home">
          <span className="brand-mark" style={{ width: 28, height: 28, borderRadius: 8 }}>
            <RainMark size={16} />
          </span>
        </Link>
        <span className="mobile-title truncate">{path === "/" ? "Rainmaker" : title}</span>
        <span className="spacer" />
        <button type="button" className="copilot-launch-sm" onClick={openCopilot} aria-label="Ask Rainmaker">
          <span className="orb idle tone-sky" aria-hidden />
        </button>
        <InstallButton className="btn sm primary" label="Install" />
      </header>

      {/* Computers: sidebar */}
      <nav className="sidebar" aria-label="Main">
        <Link href="/" className="brand">
          <span className="brand-mark">
            <RainMark />
          </span>
          <span className="brand-name">Rainmaker</span>
        </Link>
        <button type="button" className="copilot-launch" onClick={openCopilot} title="Say or type what you want done">
          <span className="orb idle tone-sky" aria-hidden />
          Ask Rainmaker
          <kbd aria-hidden>⌘K</kbd>
        </button>
        {NAV.map((n) =>
          n.plain ? (
            <a key={n.href} href={n.href} className="nav-link">
              <n.icon size={17} aria-hidden />
              {n.label}
            </a>
          ) : (
            <Link key={n.href} href={n.href} className="nav-link" aria-current={active(n) ? "page" : undefined}>
              <n.icon size={17} aria-hidden />
              {n.label}
              {countOf(n) > 0 && <span className="count">{countOf(n)}</span>}
            </Link>
          )
        )}
        <div className="nav-label">Advanced</div>
        {ADVANCED.map((n) => (
          <Link key={n.href} href={n.href} className="nav-link" aria-current={active(n) ? "page" : undefined}>
            <n.icon size={17} aria-hidden />
            {n.label}
          </Link>
        ))}
        <div className="sidebar-foot">
          <Link href="/settings" className="nav-link" aria-current={active(SETTINGS) ? "page" : undefined}>
            <Settings size={17} aria-hidden />
            Settings
          </Link>
          {canSignOut && (
            <button className="nav-link" style={{ border: 0, background: "none", cursor: "pointer", width: "100%" }} onClick={() => void signOut()}>
              <LogOut size={17} aria-hidden />
              Sign out
            </button>
          )}
          <Link href="/setup" className="status-pill" aria-current={path.startsWith("/setup") ? "page" : undefined}>
            <span className={`dot ${setupLeft ? "off" : ""}`} />
            <span className="truncate">
              <b>{setupLeft ? "Finish setting up" : "All set up"}</b>
              <br />
              <span className="faint">{setupLeft ? setupLabel : agencyName}</span>
            </span>
          </Link>
        </div>
      </nav>

      {/* Phones: bottom tabs */}
      <nav className="bottom-nav" aria-label="Main">
        {NAV.slice(0, 4).map((n) => (
          <Link key={n.href} href={n.href} className="tab-link" aria-current={active(n) ? "page" : undefined}>
            <span className="tab-icon">
              <n.icon size={21} aria-hidden />
              {countOf(n) > 0 && <span className="tab-badge">{countOf(n) > 9 ? "9+" : countOf(n)}</span>}
            </span>
            {n.short}
          </Link>
        ))}
        <button className="tab-link" aria-current={moreActive ? "page" : undefined} aria-expanded={more} onClick={() => setMore(true)}>
          <span className="tab-icon">
            <Ellipsis size={21} aria-hidden />
            {(setupLeft > 0 || replies > 0) && <span className="tab-badge dot-badge" aria-label={replies > 0 ? `${replies} email repl${replies === 1 ? "y" : "ies"} waiting` : setupLabel} />}
          </span>
          More
        </button>
      </nav>

      {more && (
        <>
          <div className="scrim" style={{ zIndex: 70 }} onClick={() => setMore(false)} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label="More">
            <div className="sheet-handle" />
            <div className="row between" style={{ padding: "4px 6px 10px" }}>
              <b style={{ fontSize: 16 }}>More</b>
              <button className="btn ghost icon sm" onClick={() => setMore(false)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div className="stack" style={{ gap: 6 }}>
              {setupLeft > 0 && (
                <Link href="/setup" className="sheet-link" aria-current={path.startsWith("/setup") ? "page" : undefined} onClick={() => setMore(false)}>
                  <span className="icon-tile lg" style={{ background: "var(--warm-soft)", color: "var(--warm)" }}>
                    <ListChecks size={19} />
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 650 }}>Finish setting up</div>
                    <div className="faint small">{setupLabel}</div>
                  </span>
                  <ChevronRight size={18} className="faint" />
                </Link>
              )}
              {MORE.map((m) => sheetLink(m))}
              {canInstall && (
                <button className="sheet-link" onClick={() => void install()}>
                  <span className="icon-tile lg" style={{ background: "var(--good-soft)", color: "var(--good)" }}>
                    <RainMark size={19} />
                  </span>
                  <span style={{ flex: 1, textAlign: "left" }}>
                    <div style={{ fontWeight: 650 }}>Install Rainmaker</div>
                    <div className="faint small">Add it to your home screen like an app</div>
                  </span>
                </button>
              )}
              <div className="sheet-label">Advanced</div>
              {ADVANCED.map((m) => sheetLink(m, true))}
              {canSignOut && (
                <button className="sheet-link compact" onClick={() => void signOut()}>
                  <span className="icon-tile" style={{ background: "var(--sunken)", color: "var(--text-2)" }}>
                    <LogOut size={16} />
                  </span>
                  <span style={{ flex: 1, textAlign: "left", fontWeight: 650 }}>Sign out</span>
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
