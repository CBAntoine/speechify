import { publicAddress } from "./mail.ts";

/** On Vercel, the project's production domain (no protocol), exposed at build time. */
const vercelHost = process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL;

/** Brand + public configuration. Everything a visitor's browser may see. */
export const SITE = {
  name: "GTA 6 Secrets Map",
  tagline: "The talking map of Leonida",
  description:
    "Interactive GTA 6 map with every secret and Easter egg, verified tips and tricks, daily GTA 6 news, and Sol, a voice guide you can talk to. Unofficial fan site.",
  guideName: "Sol",
  url: (process.env.NEXT_PUBLIC_SITE_URL || (vercelHost ? `https://${vercelHost}` : "http://localhost:3000")).replace(/\/$/, ""),
  disclaimer:
    "GTA 6 Secrets Map is an unofficial fan site. It is not affiliated with, endorsed or sponsored by Rockstar Games or Take-Two Interactive. Grand Theft Auto and related names are trademarks of their respective owners. The map shows real-world Florida (OpenStreetMap, Natural Earth) as a stand-in for Leonida; the in-game layout differs.",
} as const;

export const PUBLIC_CONFIG = {
  adsenseClient: process.env.NEXT_PUBLIC_ADSENSE_CLIENT || "",
  adsenseSlotInline: process.env.NEXT_PUBLIC_ADSENSE_SLOT_INLINE || "",
  adsenseSlotSidebar: process.env.NEXT_PUBLIC_ADSENSE_SLOT_SIDEBAR || "",
  amazonTag: process.env.NEXT_PUBLIC_AMAZON_TAG || "",
  ebayCampaign: process.env.NEXT_PUBLIC_EBAY_CAMPAIGN || "",
  viatorPartner: process.env.NEXT_PUBLIC_VIATOR_PID || "",
  /** Shown to anyone who wants to write to us. */
  contactEmail: publicAddress(process.env.NEXT_PUBLIC_CONTACT_EMAIL),
} as const;

/** What's switched on in this deployment (see `env` in next.config.ts). */
export const FEATURES = {
  pass: process.env.NEXT_PUBLIC_PASS_ON_SALE === "1",
  /** The contact form. */
  enquiries: process.env.NEXT_PUBLIC_ENQUIRIES_ON === "1",
  /** Any way to reach us: the form, or an address. */
  contact: process.env.NEXT_PUBLIC_ENQUIRIES_ON === "1" || !!PUBLIC_CONFIG.contactEmail,
  newsletter: process.env.NEXT_PUBLIC_NEWSLETTER_ON === "1",
  submissions: process.env.NEXT_PUBLIC_SUBMISSIONS_ON === "1",
} as const;

/**
 * Live chats run on a paid voice agent at roughly $0.08 a minute, so both tiers are
 * capped. LIVE_CHAT_MINUTES must match the agent's own limit in ElevenLabs.
 */
export const LIVE_CHAT_MINUTES = 3;
export const FREE_LIVE_CHATS = 1;
export const FREE_LIVE_DAYS = 7;

/** One-time purchase. 10 chats x 3 minutes costs at most about $2.50 of the price. */
export const CREW_PASS = {
  name: "Crew Pass",
  cents: 999,
  currency: "usd",
  price: "$9.99",
  liveChats: 10,
  /** Stops in one hunt. */
  huntStops: 20,
} as const;
export const FREE_HUNT_STOPS = 6;

/** The same talking map, built for someone else's real place. Sold under its own plain name. */
export const TALKING_MAPS = {
  name: "Talking Maps",
  build: "$990",
  monthly: "$99",
  /** Places covered by the build price. */
  places: 60,
} as const;

/** Where a product link goes, and whether we earn from it. Untracked until the store's ID is set. */
export function shopLink(store: "amazon" | "ebay", query: string): { href: string; paid: boolean } {
  if (store === "ebay") {
    const id = PUBLIC_CONFIG.ebayCampaign;
    // eBay Partner Network's own tracking parameters, for ebay.com.
    const track = id ? { mkcid: "1", mkrid: "711-53200-19255-0", siteid: "0", campid: id, toolid: "10001", mkevt: "1" } : undefined;
    return { href: `https://www.ebay.com/sch/i.html?${new URLSearchParams({ _nkw: query, ...track })}`, paid: !!id };
  }
  const tag = PUBLIC_CONFIG.amazonTag;
  return { href: `https://www.amazon.com/s?${new URLSearchParams({ k: query, ...(tag && { tag }) })}`, paid: !!tag };
}

/** A viator.com page (say "/Miami/d662-ttd") with our partner ID. Null until there is one: those links exist only to earn. */
export function tourLink(path: string): string | null {
  const pid = PUBLIC_CONFIG.viatorPartner;
  return pid ? `https://www.viator.com${path}?${new URLSearchParams({ pid, mcid: "42383", medium: "link" })}` : null;
}
