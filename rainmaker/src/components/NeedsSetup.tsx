import Link from "next/link";
import type { ReactNode } from "react";
import { NEEDS, needHref, type Need } from "@/lib/setup";

/** "Needs ElevenLabs. Set up →" — a plain line that links to where it's fixed, instead of a setting name. */
export function NeedsSetup({ what, children, block }: { what: Need; children?: ReactNode; block?: boolean }) {
  const Tag = block ? "div" : "span";
  return (
    <Tag className="faint small">
      {children ?? `Needs ${NEEDS[what].name}.`}{" "}
      <Link href={needHref(what)} className="text-link">
        Set up
      </Link>
    </Tag>
  );
}
