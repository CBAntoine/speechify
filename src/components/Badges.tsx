import Link from "next/link";
import { CATEGORIES, CONFIDENCE } from "@/lib/data";
import { MISSABLES_PAGE, missableIn } from "@/lib/missables-data";
import type { CategoryId, Confidence, MapLocation } from "@/lib/types";
import { Icon } from "./icons";

export function ConfidenceBadge({ value, withHelp = false }: { value: Confidence; withHelp?: boolean }) {
  const meta = CONFIDENCE[value];
  return (
    <span className={`badge badge--${value}`} style={{ "--bc": meta.color } as React.CSSProperties} title={meta.help}>
      {value === "confirmed" && <Icon name="check" size={12} strokeWidth={2.4} />}
      {meta.short}
      {withHelp && <span className="sr-only">: {meta.help}</span>}
    </span>
  );
}

/** On finds you can lose for good. Leads to what else that chapter closes. */
export function MissableBadge({ loc }: { loc: Pick<MapLocation, "id" | "missable"> }) {
  if (!loc.missable) return null;
  const chapter = missableIn(loc.id)?.n;
  if (!chapter) return <span className="badge badge--missable">Missable</span>;
  return (
    <Link className="badge badge--missable" href={`${MISSABLES_PAGE}#chapter-${chapter}`}>
      Missable in Chapter {chapter}
    </Link>
  );
}

export function CategoryBadge({ value }: { value: CategoryId }) {
  const meta = CATEGORIES[value];
  return (
    <span className="badge badge--category" style={{ "--bc": meta.color } as React.CSSProperties}>
      <Icon name={value} size={13} strokeWidth={2} />
      {meta.label}
    </span>
  );
}
