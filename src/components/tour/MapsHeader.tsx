import Link from "next/link";
import { FEATURES, TALKING_MAPS } from "@/lib/site";

/** The top of the sales pages. */
export default function MapsHeader() {
  return (
    <header className="biz-top">
      <Link href="/talking-maps" className="biz-brand">
        <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
          <path d="M13 2C7.5 2 3 6.2 3 11.6 3 18.6 13 24.5 13 24.5s10-5.9 10-12.9C23 6.2 18.5 2 13 2z" fill="#ffd23f" />
          <path d="M8.6 12.6v-2M13 14.8V8.2M17.4 12.6v-2" stroke="#0b3b43" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        {TALKING_MAPS.name}
      </Link>
      <nav aria-label="Main">
        <Link href="/talking-maps/make">Make one</Link>
        <Link href="/talking-maps#price">Price</Link>
        <Link href="/talking-maps#ask">{FEATURES.enquiries ? "Contact" : "Questions"}</Link>
      </nav>
    </header>
  );
}
