// How the Trading lab writes numbers, dates and its own vocabulary, so the
// screens, the alerts and the reports all say things the same way.
// No server imports, so it's unit tested and the screens can use it.

import type { Gate } from "./research.ts";

/** 0.1234 → "12.3%". */
export function pct(x: number | null | undefined, digits = 1): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return "–";
  const v = x * 100;
  // No "-0.0%".
  const text = Math.abs(v) < 0.5 / 10 ** digits ? (0).toFixed(digits) : v.toFixed(digits);
  return `${text.replace("-", "−")}%`;
}

/** 0.1234 → "+12.3%". */
export function signedPct(x: number | null | undefined, digits = 1): string {
  const text = pct(x, digits);
  return text === "–" || text.startsWith("−") || Number(text.replace("%", "")) === 0 ? text : `+${text}`;
}

/** 123456.7 → "$123,457". */
export function usd(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return "–";
  return `${x < 0 ? "−" : ""}$${Math.abs(Math.round(x)).toLocaleString("en-US")}`;
}

/** A share price, to the cent: 233.1 → "$233.10". */
export function price(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return "–";
  return `${x < 0 ? "−" : ""}$${Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** 123456 → "$123K", 1250000 → "$1.25M": for chart axes and line ends. `more` adds decimals. */
export function compactUsd(x: number, more = 0): string {
  const a = Math.abs(x);
  const sign = x < 0 ? "−" : "";
  if (a >= 1_000_000) return `${sign}$${trim(a / 1_000_000, (a >= 10_000_000 ? 1 : 2) + more)}M`;
  if (a >= 10_000) return `${sign}$${trim(a / 1000, (a >= 100_000 ? 0 : 1) + more)}K`;
  return `${sign}$${Math.round(a).toLocaleString("en-US")}`;
}

/**
 * The short form with as many decimals as it takes to tell these values
 * apart: an axis whose lines are $100 apart reads $100K, $100.1K, $100.2K,
 * not $100K three times. Whole dollars when even that isn't enough.
 */
export function compactUsdFor(values: number[]): (x: number) => string {
  const different = new Set(values).size;
  for (const more of [0, 1, 2]) {
    if (new Set(values.map((v) => compactUsd(v, more))).size === different) return (x) => compactUsd(x, more);
  }
  return usd;
}

const trim = (x: number, digits: number) => String(Number(x.toFixed(digits)));

/** A ratio: 1.84 → "1.84", null → "–". */
export function ratio(x: number | null | undefined, digits = 2): string {
  return x === null || x === undefined || !Number.isFinite(x) ? "–" : x.toFixed(digits).replace("-", "−");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2024-03-08" → "Mar 8, 2024". */
export function dayWords(day: string | undefined): string {
  if (!day || day.length < 10) return "–";
  return `${MONTHS[Number(day.slice(5, 7)) - 1] ?? "?"} ${Number(day.slice(8, 10))}, ${day.slice(0, 4)}`;
}

/** "2024-03-08" → "Mar 2024". */
export function monthWords(day: string): string {
  return `${MONTHS[Number(day.slice(5, 7)) - 1] ?? "?"} ${day.slice(0, 4)}`;
}

/** "2024-03-31" → "Q1 2024". */
export function quarterWords(day: string): string {
  return `Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1} ${day.slice(0, 4)}`;
}

/** What each gate of the short-term funnel asks, and how it reads once an idea has failed it. */
export const GATE_WORDS: Record<Gate | "start", { name: string; failed: string }> = {
  start: { name: "Every fund, paired with both ideas", failed: "" },
  label: { name: "The idea suits how the fund behaves", failed: "Doesn't suit the fund" },
  profit: { name: "Made money after costs", failed: "Lost money in training" },
  trades: { name: "Traded often enough to mean something", failed: "Too few trades" },
  factor: { name: "Winners outweighed losers by 1.3 to 1", failed: "Winners too close to losers" },
  neighbors: { name: "Close relatives of the rule made money too", failed: "A close relative lost money" },
  locked: { name: "Made money on the locked test days", failed: "Lost money on the locked test" },
};

/** How closely two things move together, in a word or two. */
export function togetherWords(c: number | null): string {
  if (c === null) return "not enough shared days to say";
  if (c >= 0.8) return "move together closely";
  if (c >= 0.5) return "mostly move together";
  if (c >= 0.2) return "loosely move together";
  if (c > -0.2) return "move independently";
  if (c > -0.5) return "loosely move opposite";
  return "move opposite";
}

/** "dip:XLU:r10:m5:d10:s8:t200" → "Dip Buy on XLU". */
export function ideaWords(key: string): string {
  const [kind, symbol] = key.split(":");
  return `${kind === "dip" ? "Dip Buy" : kind === "brk" ? "Breakout" : "Idea"} on ${symbol ?? "?"}`;
}

/** "A", "A and B", "A, B and C". */
export function listWords(xs: string[]): string {
  return xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}
