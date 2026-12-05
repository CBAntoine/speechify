// When Claude can't work at all, as opposed to one request failing for its
// own reasons: out of credits, over its spending limit, or its key refused.
// Trying again won't help until the owner fixes it in the Claude Console, so
// these are the cases where their ElevenLabs agent takes over (lib/brain.ts).
// No server imports: the screens use the words too.

/**
 * Why Claude can't work:
 * - credits: the account has no credit left
 * - limit: it reached a spending limit
 * - billing: a billing problem the API doesn't spell out (no credit, a limit, or a failed payment)
 * - key: the key was refused
 * - access: the key isn't allowed to do this particular job
 */
export type ClaudeBlock = "credits" | "limit" | "billing" | "key" | "access";

export const CLAUDE_BLOCKS: readonly ClaudeBlock[] = ["credits", "limit", "billing", "key", "access"];

/**
 * Blocks that stop every job, so they're remembered and the next job doesn't
 * start with a call that's sure to fail. "access" is about one kind of job
 * (a key that may write but not run agents, say), so it's dealt with job by job.
 */
export function blocksEverything(why: ClaudeBlock): boolean {
  return why !== "access";
}

/** The parts of an API error that say what went wrong. */
export interface ApiErrorParts {
  status?: number | null;
  /** error.type in the response body. */
  type?: string | null;
  /** error.details.error_code in the response body: the stable name of the cause, when there is one. */
  code?: string | null;
  /** error.message in the response body. */
  message?: string | null;
}

/**
 * Which block an API error is, if it is one. Goes by the error's code, then
 * its type and status. Two cases have no code or type of their own (a credit
 * balance that's too low, and a spending limit the account set itself: both
 * arrive as a plain "invalid request"), so those alone are recognised by
 * their wording. If the wording changes they stop being recognised, and the
 * owner sees the API's sentence instead of a switch-over.
 */
export function blockOf(e: ApiErrorParts): ClaudeBlock | undefined {
  switch (e.code) {
    case "enforced_spend_limit_reached":
    case "contract_spend_limit_reached":
      return "limit";
    case "linked_organization_spend_limit_reached":
    case "linked_organization_billing_unavailable":
      return "billing";
  }
  if (e.type === "billing_error" || e.status === 402) return "billing";
  if (e.type === "authentication_error" || e.status === 401) return "key";
  if (e.type === "permission_error" || e.status === 403) return "access";
  const invalid = e.type === "invalid_request_error" || e.status === 400;
  const text = (e.message ?? "").toLowerCase();
  if (invalid && text.includes("credit balance")) return "credits";
  if (invalid && text.includes("usage limit") && text.includes("regain access")) return "limit";
  return undefined;
}

/** Raised when a block shows up some other way than a failed request (a Claude agent session reporting it). */
export class ClaudeBlockedError extends Error {
  why: ClaudeBlock;
  constructor(why: ClaudeBlock) {
    super(blockedHelp(why));
    this.name = "ClaudeBlockedError";
    this.why = why;
  }
}

/** One short sentence: what's wrong with Claude. */
export function blockedSentence(why: ClaudeBlock): string {
  switch (why) {
    case "credits":
      return "Claude is out of credits.";
    case "limit":
      return "Claude has reached its spending limit.";
    case "billing":
      return "Claude can't be paid for right now: it's out of credits, or its billing needs attention.";
    case "key":
      return "Claude didn't accept its key.";
    case "access":
      return "This Claude key isn't allowed to do that.";
  }
}

/** The same, to open a longer sentence: "Claude is out of credits, so …". */
export function blockedClause(why: ClaudeBlock): string {
  switch (why) {
    case "credits":
      return "Claude is out of credits";
    case "limit":
      return "Claude has reached its spending limit";
    case "billing":
      return "Claude can't be paid for right now";
    case "key":
      return "Claude didn't accept its key";
    case "access":
      return "This Claude key isn't allowed to do that";
  }
}

/** A few words for a status badge. */
export function blockedLabel(why: ClaudeBlock): string {
  switch (why) {
    case "credits":
      return "Out of credits";
    case "limit":
      return "Spending limit reached";
    case "billing":
      return "Billing problem";
    case "key":
      return "Key not accepted";
    case "access":
      return "Key not allowed";
  }
}

/** Where the owner fixes it. */
export const CLAUDE_BILLING_URL = "https://platform.claude.com/settings/billing";
export const CLAUDE_LIMITS_URL = "https://platform.claude.com/settings/limits";
export const CLAUDE_KEYS_URL = "https://platform.claude.com/settings/keys";

/** What the owner does about it, as the end of a sentence. */
export function blockedFix(why: ClaudeBlock): string {
  switch (why) {
    case "credits":
      return "Add credits in the Claude Console, under Billing";
    case "limit":
      return "Raise the limit in the Claude Console, or wait until it resets";
    case "billing":
      return "Check Billing in the Claude Console";
    case "key":
      return "Setup in Rainmaker shows how to add a new one";
    case "access":
      return "Check what the key is allowed to do in the Claude Console";
  }
}

/** Where the owner fixes it: the Claude Console, or Setup in this app for a new key. */
export function blockedLink(why: ClaudeBlock): { label: string; href: string } {
  switch (why) {
    case "credits":
    case "billing":
      return { label: "Add Claude credits", href: CLAUDE_BILLING_URL };
    case "limit":
      return { label: "Open Claude's spending limits", href: CLAUDE_LIMITS_URL };
    case "key":
      return { label: "How to add a new key", href: "/setup#claude" };
    case "access":
      return { label: "Open your Claude keys", href: CLAUDE_KEYS_URL };
  }
}

/** The whole message for when nothing could take over: what's wrong and the two ways out. */
export function blockedHelp(why: ClaudeBlock): string {
  return `${blockedSentence(why)} ${blockedFix(why)}, or let your ElevenLabs agent do the AI work in Settings.`;
}

/** For a run's log, at the moment the ElevenLabs agent steps in. */
export function takeoverNote(why: ClaudeBlock): string {
  return `${blockedClause(why)}, so your ElevenLabs agent is taking over.`;
}
