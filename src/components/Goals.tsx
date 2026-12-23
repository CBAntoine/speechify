"use client";

/**
 * The parts of the 100% checklist and the trophy list that know what you've done.
 * The words come from the server; these only add the ticks, the counts and the totals.
 * Ticks are part of the map's "found it" progress (see goal-logic.ts).
 */
import { createContext, useContext, useState, type CSSProperties, type ReactNode } from "react";
import { completionOf, doneByItself, goalKey, isDone, ticked, trophyKey, type Rules } from "@/lib/goal-logic";
import { knowSet, progress, useProgress } from "@/lib/progress";
import { Icon, type IconName } from "./icons";
import { useMoveProgress } from "./MoveProgress";

const Board = createContext<{ rules: Rules; left: boolean; setLeft: (left: boolean) => void }>({ rules: {}, left: false, setLeft: () => {} });

/** Goes around everything that can be ticked on a page. */
export function GoalBoard({ rules, children }: { rules: Rules; children: ReactNode }) {
  const [left, setLeft] = useState(false);
  return <Board.Provider value={{ rules, left, setLeft }}>{children}</Board.Provider>;
}

/** One line of a list, with its tick. `id` is its address on the page, `k` its key in the progress. `items`: when that key is a find (or one of a set) on the map, how many the set has. */
export function GoalRow({ id, k, name, items = 0, children }: { id: string; k: string; name: string; items?: number; children: ReactNode }) {
  const { rules, left } = useContext(Board);
  if (items) knowSet(k.split("/")[0], items);
  const found = useProgress((s) => s.found);
  const itself = doneByItself(rules, k, found);
  const on = itself || found.has(k);
  if (left && on) return null;
  return (
    <li id={id} className="hub-row goal">
      <button
        type="button"
        className={`tick ${on ? "is-on" : ""}`}
        onClick={() => progress.toggle(k)}
        disabled={itself}
        aria-pressed={on}
        aria-label={on ? `${name}: done` : `Mark ${name} as done`}
        title={itself ? "Done, going by your other ticks" : on ? "Done" : "Mark as done"}
      >
        <Icon name="check" size={15} strokeWidth={2.6} />
      </button>
      {children}
    </li>
  );
}

/** For things the map holds one for one: how many are ticked there. */
export function TickedOnMap({ k, need }: { k: string; need: number }) {
  const { rules } = useContext(Board);
  const n = useProgress((s) => ticked(rules[k], s.found)) ?? 0;
  return (
    <span className="goal__count">
      <span className="bar" aria-hidden="true">
        <span style={{ width: `${Math.min(100, (n / need) * 100)}%` }} />
      </span>
      {n ? `${n} of ${need} ticked on your map` : "Tick them off on the map and they count here"}
    </span>
  );
}

/** "5 of 17 done", beside a group's name. */
export function DoneOf({ keys }: { keys: string[] }) {
  const { rules } = useContext(Board);
  const n = useProgress((s) => keys.filter((k) => isDone(rules, k, s.found)).length);
  return <span>{n ? `${n} of ${keys.length}` : keys.length}</span>;
}

/** A group with nothing left in it steps aside while "Only what's left" is on. */
export function GoalGroup({ keys, className, children }: { keys: string[]; className: string; children: ReactNode }) {
  const { rules, left } = useContext(Board);
  const all = useProgress((s) => keys.every((k) => isDone(rules, k, s.found)));
  return left && all ? null : <section className={className}>{children}</section>;
}

function LeftSwitch() {
  const { left, setLeft } = useContext(Board);
  return (
    <label className="switch">
      <input type="checkbox" checked={left} onChange={(e) => setLeft(e.target.checked)} />
      <span>Only what&apos;s left</span>
    </label>
  );
}

function TotalBar({ total, unit, note, parts }: { total: string; unit: string; note: string; parts: { color: string; share: number; name: string }[] }) {
  return (
    <div className="goal-total">
      <p className="goal-total__n">
        <strong>{total}</strong> {unit}
      </p>
      <div className="bar goal-total__bar" aria-hidden="true">
        {parts.map((p) => (
          <span key={p.name} style={{ width: `${p.share}%`, background: p.color }} />
        ))}
      </div>
      <p className="goal-total__note">{note}</p>
      <LeftSwitch />
    </div>
  );
}

const percent = (n: number) => `${Math.round(n)}%`;

/** Your percentage, following you down the page. */
export function CompletionTotal({ groups }: { groups: { name: string; color: string; goals: { id: string; weight: number }[] }[] }) {
  const { rules } = useContext(Board);
  const found = useProgress((s) => s.found);
  const goals = groups.flatMap((g) => g.goals);
  const left = goals.filter((g) => !isDone(rules, goalKey(g.id), found)).length;
  return (
    <TotalBar
      total={percent(completionOf(goals, rules, found))}
      unit="complete"
      note={left === goals.length ? "Tick off what you've done" : left ? `${left} of ${goals.length} left` : "That's all of it. Nice."}
      parts={groups.map((g) => ({ name: g.name, color: g.color, share: completionOf(g.goals, rules, found) }))}
    />
  );
}

/** Trophies and gamerscore so far. */
export function TrophyTotal({ tiers }: { tiers: { name: string; color: string; trophies: { id: string; g: number }[] }[] }) {
  const { rules } = useContext(Board);
  const found = useProgress((s) => s.found);
  const all = tiers.flatMap((t) => t.trophies);
  const have = (xs: typeof all) => xs.filter((x) => isDone(rules, trophyKey(x.id), found));
  const mine = have(all);
  return (
    <TotalBar
      total={String(mine.length)}
      unit={`of ${all.length} trophies`}
      note={mine.length ? `${mine.reduce((n, x) => n + x.g, 0).toLocaleString("en-US")} of ${all.reduce((n, x) => n + x.g, 0).toLocaleString("en-US")} G on Xbox` : "Tick off the ones you have"}
      parts={tiers.map((t) => ({ name: t.name, color: t.color, share: (have(t.trophies).length / all.length) * 100 }))}
    />
  );
}

/** Any other list: how many are ticked, a color for each of its groups. */
export function ListTotal({ unit, start, groups }: { unit: string; start: string; groups: { name: string; color: string; keys: string[] }[] }) {
  const { rules } = useContext(Board);
  const found = useProgress((s) => s.found);
  const have = (keys: string[]) => keys.filter((k) => isDone(rules, k, found)).length;
  const all = groups.flatMap((g) => g.keys);
  const n = have(all);
  return (
    <TotalBar
      total={String(n)}
      unit={`of ${all.length} ${unit}`}
      note={!n ? start : n < all.length ? `${all.length - n} left` : "That's all of it. Nice."}
      parts={groups.map((g) => ({ name: g.name, color: g.color, share: (have(g.keys) / all.length) * 100 }))}
    />
  );
}

/** The dot that says which cup it is, or what kind of thing. */
export function Cup({ name, color, icon = "trophy" }: { name: string; color: string; icon?: IconName }) {
  return (
    <span className="cup" style={{ "--cc": color } as CSSProperties} title={name}>
      <Icon name={icon} size={18} />
    </span>
  );
}

/** Copies a link that carries every tick, map and lists alike, to another phone or computer. */
export function MoveTicks() {
  const { copy, note } = useMoveProgress();
  return (
    <>
      <button type="button" className="text-btn" onClick={copy}>
        Move your ticks to another device
      </button>
      {note && (
        <p role="status" className="goal__meta">
          {note}
        </p>
      )}
    </>
  );
}
