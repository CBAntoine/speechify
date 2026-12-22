"use client";

import { knowSet, progress, useProgress } from "@/lib/progress";
import { Icon } from "./icons";

/** `items`: how many the set has, when this is a set or one of its items. */
interface Props {
  id: string;
  items?: number;
}
const toggle = ({ id, items }: Props) => {
  if (items) knowSet(id.split("/")[0], items);
  progress.toggle(id);
};

/** "Found it" on the guide pages. Shares its state with the map. */
export default function FoundTick({ id, name, items }: Props & { name: string }) {
  const on = useProgress((s) => s.found.has(id));
  return (
    <button
      type="button"
      className={`tick ${on ? "is-on" : ""}`}
      onClick={() => toggle({ id, items })}
      aria-pressed={on}
      aria-label={on ? `Unmark ${name}` : `Mark ${name} as found`}
      title={on ? "Found" : "Mark as found"}
    >
      <Icon name="check" size={15} strokeWidth={2.6} />
    </button>
  );
}

export function FoundCount({ ids }: { ids: string[] }) {
  const found = useProgress((s) => s.found);
  const n = ids.filter((id) => found.has(id)).length;
  return (
    <div className="found-count">
      <strong>
        {n} of {ids.length} found
      </strong>
      <div className="bar" aria-hidden="true">
        <span style={{ width: `${ids.length ? (n / ids.length) * 100 : 0}%` }} />
      </div>
      <span>{n === ids.length ? "All done. Nice." : found.size ? "Shared with your map." : "Tick things off as you go. Saved in this browser."}</span>
    </div>
  );
}

/** The big button on a find's own page. */
export function FoundButton({ id, items }: Props) {
  const on = useProgress((s) => s.found.has(id));
  return (
    <button type="button" className={`found-btn ${on ? "is-on" : ""}`} onClick={() => toggle({ id, items })} aria-pressed={on}>
      <span className="found-btn__box">
        <Icon name="check" size={15} strokeWidth={3} />
      </span>
      {on ? "Found" : "Mark as found"}
    </button>
  );
}
