import "server-only";
import { describeError } from "@/lib/claude/client";
import { NEEDS_NAME } from "@/lib/prospecting/own-site";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

/**
 * Stop before anything is written for a lead that was saved from Google
 * without a name: all that's kept of it is an ID, so there is no business
 * name to write with until the owner types one.
 */
export function assertNamed(lead: { unnamed?: boolean }): void {
  if (lead.unnamed) throw new HttpError(409, NEEDS_NAME);
}

export async function readBody<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "Request body must be JSON");
  }
}

// Email errors (lib/mail) carry a code; this is the HTTP status for each.
const MAIL_STATUS: Record<string, number> = {
  not_found: 404,
  invalid: 400,
  suppressed: 400,
  state: 409,
  limit: 409,
  not_connected: 409,
  not_configured: 409,
  reconnect: 409,
  cap: 429,
  gmail_limit: 429,
  rate: 429,
  permission: 403,
  api_disabled: 403,
};

function mailCode(err: unknown): string | undefined {
  return err instanceof Error && err.name === "MailError" ? String((err as Error & { code?: unknown }).code ?? "error") : undefined;
}

export function fail(err: unknown): Response {
  const code = mailCode(err);
  const status = err instanceof HttpError ? err.status : code ? (MAIL_STATUS[code] ?? 502) : 500;
  const message = err instanceof HttpError || code ? (err as Error).message : describeError(err);
  if (code) return Response.json({ error: message, code }, { status });
  if (status >= 500) console.error("[rainmaker]", err);
  return Response.json({ error: message }, { status });
}

/** Wrap a route handler so every error becomes a JSON { error } response. */
export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      return fail(err);
    }
  };
}

export type IdParams = { params: Promise<{ id: string }> };
