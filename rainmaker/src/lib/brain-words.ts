// Who does the AI work: the rules, and the words for the screen. No server
// imports: client components use it too.

import type { ClaudeBlock } from "./claude/blocked.ts";

/** The owner's pick in Settings. */
export type BrainChoice = "claude" | "elevenlabs";
/** What actually does the work: the pick if it can, the ElevenLabs agent covering for Claude, or nothing (templates). */
export type Brain = BrainChoice | "none";

/** Claude can't work at all right now (see lib/claude/blocked.ts). */
export interface ClaudeDown {
  why: ClaudeBlock;
  /** When it was first noticed. */
  since: string;
  /** When Claude was last tried. */
  checkedAt: string;
}

/** Everything that decides who does the work. */
export interface BrainFacts {
  use: BrainChoice;
  /** Claude is connected. */
  claude: boolean;
  /** ElevenLabs is connected. */
  elevenlabs: boolean;
  /** The owner lets their ElevenLabs agent take over when Claude can't work (on unless they turn it off). */
  backup: boolean;
  down?: ClaudeDown;
}

/** The facts from the saved pick (db.brain) and what's connected. */
export function brainFactsOf(saved: { use?: string; backup?: boolean; claudeDown?: ClaudeDown } | undefined, connected: { claude: boolean; elevenlabs: boolean }): BrainFacts {
  return { use: saved?.use === "elevenlabs" ? "elevenlabs" : "claude", claude: connected.claude, elevenlabs: connected.elevenlabs, backup: saved?.backup !== false, down: saved?.claudeDown };
}

/** While the ElevenLabs agent covers for Claude, Claude gets another try this often. */
export const RETRY_MS = 10 * 60_000;

/**
 * The owner's ElevenLabs agent may take over a job Claude can't do. One way
 * only: someone who picked ElevenLabs to save Claude credits is never billed
 * by Claude because ElevenLabs had a problem.
 */
export function canCover(f: BrainFacts): boolean {
  return f.use === "claude" && f.elevenlabs && f.backup;
}

/** Why Claude can't work, while the ElevenLabs agent is doing its jobs. */
export function coveringFor(f: BrainFacts): ClaudeBlock | undefined {
  return f.use === "claude" && f.claude && f.down && canCover(f) ? f.down.why : undefined;
}

/** What does the work right now. */
export function brainOf(f: BrainFacts): Brain {
  if (f.use === "elevenlabs") return f.elevenlabs ? "elevenlabs" : "none";
  if (!f.claude) return "none";
  return coveringFor(f) ? "elevenlabs" : "claude";
}

/**
 * Who gets the next job first. While the ElevenLabs agent covers, Claude is
 * tried again every RETRY_MS, so it's back by itself once the owner has added
 * credits; in between, jobs don't start with a call that's sure to fail.
 */
export function firstTry(f: BrainFacts, now: number): BrainChoice {
  if (f.use === "elevenlabs") return "elevenlabs";
  if (!coveringFor(f) || !f.down) return "claude";
  const last = Date.parse(f.down.checkedAt);
  return Number.isFinite(last) && now - last < RETRY_MS && now >= last ? "elevenlabs" : "claude";
}

export interface AiStatus {
  /** What the owner picked. */
  use: BrainChoice;
  /** What does the work right now. */
  brain: Brain;
  /** Something can write (scripts, emails, ads). */
  writes: boolean;
  /** Claude's web research is on (only when Claude does the work). */
  research: boolean;
  claude: boolean;
  elevenlabs: boolean;
  /** The owner lets their ElevenLabs agent take over when Claude can't work. */
  backup: boolean;
  /** Claude can't work right now: why, and since when. */
  down?: { why: ClaudeBlock; since: string };
  /** The ElevenLabs agent is doing Claude's jobs meanwhile. */
  covering: boolean;
}

export function statusOf(f: BrainFacts): AiStatus {
  const brain = brainOf(f);
  const down = f.use === "claude" && f.claude && f.down ? { why: f.down.why, since: f.down.since } : undefined;
  return { use: f.use, brain, writes: brain !== "none", research: brain === "claude", claude: f.claude, elevenlabs: f.elevenlabs, backup: f.backup, down, covering: Boolean(coveringFor(f)) };
}

/** "Claude" or "your ElevenLabs agent"; start=true capitalises it for the start of a sentence. */
export function brainName(b: Brain | BrainChoice, start = false): string {
  if (b === "elevenlabs") return start ? "Your ElevenLabs agent" : "your ElevenLabs agent";
  return "Claude";
}
