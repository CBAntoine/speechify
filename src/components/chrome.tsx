import Link from "next/link";
import { SITE } from "@/lib/site";
import { NEWEST, REGIONS } from "@/lib/data";
import { shortDate } from "@/lib/format";
import { BASICS_PAGE } from "@/lib/basics.ts";
import { CHECKLIST_PAGE, TROPHY_PAGE } from "@/lib/goals";
import { MISSABLES_PAGE } from "@/lib/missables.ts";
import { liveHubs } from "@/lib/hubs";
import { PLACES_PAGE, STREETS_PAGE } from "@/lib/place-paths";
import { REAL_PAGE } from "@/lib/real-life";
import AskButton from "./AskButton";

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id="lg-sunset" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff4f9a" />
          <stop offset="0.55" stopColor="#ff7a59" />
          <stop offset="1" stopColor="#ffb347" />
        </linearGradient>
        <linearGradient id="lg-lagoon" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#25e2d0" />
          <stop offset="1" stopColor="#4db2ff" />
        </linearGradient>
      </defs>
      <path d="M16 2.5c-6 0-10.8 4.7-10.8 10.6C5.2 20.8 16 29.5 16 29.5s10.8-8.7 10.8-16.4C26.8 7.2 22 2.5 16 2.5z" fill="url(#lg-sunset)" />
      <circle cx="16" cy="13" r="5.4" fill="#0a0a14" />
      <path d="M12.4 13.6c1.2-1.6 2.4-1.6 3.6 0s2.4 1.6 3.6 0" stroke="url(#lg-lagoon)" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link href="/" className="brand" aria-label={`${SITE.name} home`}>
          <Logo />
          <span className="brand__text">
            <span className="brand__name">{SITE.name}</span>
            <span className="brand__sub">Unofficial fan guide</span>
          </span>
        </Link>
        <nav className="site-nav" aria-label="Main">
          <Link href="/#map">Map</Link>
          <Link href="/guides">Guides</Link>
          <Link href="/tips">Tips</Link>
          <Link href="/news">News</Link>
          <Link href="/crew-pass" className="site-nav__crew">
            Crew Pass
          </Link>
        </nav>
        <Link href="/news#new-finds" className="launch-pill">
          <span className="live-dot" aria-hidden="true" /> {NEWEST.finds.length} new on {shortDate(NEWEST.day)}
        </Link>
        <AskButton />
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__brand">
          <Link href="/" className="brand">
            <Logo size={26} />
            <span className="brand__name">{SITE.name}</span>
          </Link>
          <p>{SITE.tagline}. Secrets, tips and news for GTA VI, checked and sourced, updated daily.</p>
        </div>
        <nav className="site-footer__cols" aria-label="Footer">
          <div>
            <h3>Guides</h3>
            {liveHubs().map((h) => (
              <Link key={h.slug} href={`/${h.slug}`}>
                {h.nav}
              </Link>
            ))}
            <Link href={CHECKLIST_PAGE}>100% checklist</Link>
            <Link href={TROPHY_PAGE}>Trophies</Link>
            <Link href={MISSABLES_PAGE}>Missables</Link>
            <Link href={REAL_PAGE}>Real-life locations</Link>
            <Link href={PLACES_PAGE}>Shops and buildings</Link>
            <Link href={STREETS_PAGE}>Street names</Link>
            <Link href="/tips">Tips &amp; tricks</Link>
            <Link href={BASICS_PAGE}>Quick answers</Link>
          </div>
          <div>
            <h3>Regions</h3>
            {REGIONS.map((r) => (
              <Link key={r.id} href={`/regions/${r.id}`}>
                {r.name}
              </Link>
            ))}
          </div>
          <div>
            <h3>About</h3>
            <Link href="/about">How we verify</Link>
            <Link href="/news">Daily news</Link>
            <Link href="/crew-pass">Crew Pass</Link>
            <Link href="/talking-maps">Talking maps for business</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
          </div>
        </nav>
      </div>
      <p className="site-footer__legal">{SITE.disclaimer}</p>
    </footer>
  );
}
