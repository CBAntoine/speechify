import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_MODEL, claudeEnabled } from "@/lib/config";
import { notConnected } from "@/lib/setup";
import { blockedHelp, blockOf, ClaudeBlockedError, type ClaudeBlock } from "./blocked";

let client: Anthropic | null = null;

/**
 * A spending limit comes back as "too many requests", which the SDK waits on
 * and tries again. It won't lift in the next minute, so the SDK is told not
 * to: the error surfaces at once and the ElevenLabs agent can take over.
 */
async function noWaitingOnALimit(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  if (res.status !== 429) return res;
  try {
    const body = (await res.clone().json()) as { error?: { type?: string; message?: string; details?: { error_code?: string } } };
    if (!blockOf({ status: res.status, type: body.error?.type, code: body.error?.details?.error_code, message: body.error?.message })) return res;
    const headers = new Headers(res.headers);
    headers.set("x-should-retry", "false");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  } catch {
    return res;
  }
}

export function claude(): Anthropic {
  if (!claudeEnabled()) throw new Error(notConnected("claude"));
  client ??= new Anthropic({ fetch: noWaitingOnALimit });
  return client;
}

export const MODEL = CLAUDE_MODEL;

/** Server-side refusal fallback: if the model declines for policy reasons,
 * the API retries on a fallback model it picks, inside the same call. */
export const FALLBACK = {
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default" as const,
};

export class RefusalError extends Error {}

/**
 * Claude can't work at all (out of credits, over its spending limit, key
 * refused), going by what the API said. Only errors from Claude count: an
 * ElevenLabs or database error with the same status number doesn't.
 */
export function claudeBlock(err: unknown): ClaudeBlock | undefined {
  if (err instanceof ClaudeBlockedError) return err.why;
  if (!(err instanceof Anthropic.APIError)) return undefined;
  return blockOf({ status: err.status, type: err.type, code: err.errorCode, message: err.apiMessage });
}

/** What the API said went wrong, as its own sentence rather than the raw reply. */
function said(err: InstanceType<typeof Anthropic.APIError>): string {
  const text = (err.apiMessage ?? "").trim();
  if (text) return text.length > 300 ? `${text.slice(0, 300)}…` : text;
  return err.status ? `error ${err.status}` : "no reason given";
}

/** Turn SDK errors into one sentence a user can act on. Never the API's raw reply. */
export function describeError(err: unknown): string {
  if (err instanceof RefusalError) return err.message;
  const block = claudeBlock(err);
  if (block) return blockedHelp(block);
  if (err instanceof Anthropic.APIError && err.errorCode === "organization_on_hold") return "Anthropic has paused this Claude account. Check your email from Anthropic or the Claude Console.";
  if (err instanceof Anthropic.NotFoundError) return "Claude couldn't find that model or agent. Try Update your agents in Settings → Advanced.";
  if (err instanceof Anthropic.RateLimitError) return "Claude is busy with too many requests from this key. Wait a minute and try again.";
  if (err instanceof Anthropic.BadRequestError) return `Claude couldn't take that request: ${said(err)}`;
  if (err instanceof Anthropic.InternalServerError) return "Claude had a server error. Try again in a moment.";
  if (err instanceof Anthropic.APIConnectionTimeoutError) return "The request to Claude timed out. Try again.";
  if (err instanceof Anthropic.APIConnectionError) return "Couldn't reach Claude. Check the server's internet connection.";
  if (err instanceof Anthropic.APIError) return `Claude ran into a problem: ${said(err)}`;
  return err instanceof Error ? err.message : String(err);
}
