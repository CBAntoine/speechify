import Link from "next/link";
import { HollySprig } from "./art.tsx";

export function TopBar() {
  return (
    <header className="topbar">
      <span aria-hidden="true" />
      <Link href="/" className="brand" aria-label="North Pole Calling, home">
        <HollySprig className="holly" />
        North Pole Calling
        <HollySprig className="holly" flip />
      </Link>
      <details className="menu">
        <summary aria-label="Menu">
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" stroke="#fff6dc" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </summary>
        <nav>
          <Link href="/notebook">Plan a call</Link>
          <Link href="/call">Go to my call</Link>
          <Link href="/#how">How it works</Link>
          <Link href="/#safety">Safety &amp; privacy</Link>
          <Link href="/#faq">Questions</Link>
        </nav>
      </details>
    </header>
  );
}

export function Footer() {
  const email = process.env.NEXT_PUBLIC_SUPPORT_EMAIL;
  return (
    <footer className="footer">
      <nav>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        {email ? <a href={`mailto:${email}`}>Help</a> : null}
      </nav>
      <p>
        Santa on North Pole Calling is an AI voice, made for families. Calls are booked and set up by a parent or guardian.
      </p>
      <p>© {new Date().getFullYear()} {process.env.NEXT_PUBLIC_BUSINESS_NAME || "North Pole Calling"}</p>
    </footer>
  );
}
