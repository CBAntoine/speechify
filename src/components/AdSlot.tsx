"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useCrew } from "@/lib/crew-client";
import { CREW_PASS, FEATURES, PUBLIC_CONFIG, SITE } from "@/lib/site";
import { Icon } from "./icons";

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

/** Our own products, shown until a real ad network is connected. Labelled as ours, because they are. */
const HOUSE = [
  {
    icon: "crown" as const,
    title: `${CREW_PASS.name}: ${CREW_PASS.price}, once`,
    body: `No ads, ${CREW_PASS.liveChats} live chats with ${SITE.guideName}, longer hunts and extra map looks. No subscription.`,
    cta: "See what's in it",
    href: "/crew-pass",
  },
  {
    icon: "mic" as const,
    title: "Want a talking map of your place?",
    body: "Tours, festivals, resorts, campuses: the same talking map, built around your own spots.",
    cta: "Try the demo",
    href: "/talking-maps",
  },
];

/**
 * Google AdSense unit when configured; otherwise a house promo. Crew Pass members
 * never see either.
 */
export default function AdSlot({ variant = "inline", promo = 0 }: { variant?: "inline" | "sidebar"; promo?: 0 | 1 }) {
  const crew = useCrew();
  const pushed = useRef(false);
  const slot = variant === "sidebar" ? PUBLIC_CONFIG.adsenseSlotSidebar : PUBLIC_CONFIG.adsenseSlotInline;
  const live = !!PUBLIC_CONFIG.adsenseClient && !!slot;

  useEffect(() => {
    if (crew !== false || !live || pushed.current) return;
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
      pushed.current = true;
    } catch {
      /* ad blockers */
    }
  }, [crew, live]);

  if (crew) return null;

  if (!live) {
    const h = HOUSE[FEATURES.pass ? promo : 1];
    return (
      <aside className={`ad ad--${variant} ad--house`} aria-label={`From ${SITE.name}`}>
        <span className="ad__label">From us</span>
        <div className="ad__house">
          <Icon name={h.icon} size={variant === "sidebar" ? 18 : 22} />
          <div>
            <strong>{h.title}</strong>
            <span>{h.body}</span>
          </div>
          <Link className="btn btn--ghost btn--sm" href={h.href}>
            {h.cta}
          </Link>
        </div>
      </aside>
    );
  }

  return (
    <aside className={`ad ad--${variant}`} aria-label="Advertisement">
      <span className="ad__label">Advertisement</span>
      <ins
        className="adsbygoogle"
        style={{ display: "block" }}
        data-ad-client={PUBLIC_CONFIG.adsenseClient}
        data-ad-slot={slot}
        data-ad-format={variant === "sidebar" ? "rectangle" : "auto"}
        data-full-width-responsive="true"
      />
    </aside>
  );
}
