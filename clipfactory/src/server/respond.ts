import { EditError } from "./shorts.ts";

/** An error from the short editor as a JSON reply: its own status (404, 409…), else 500. */
export function failure(err: unknown): Response {
  if (err instanceof EditError) return Response.json({ error: err.message }, { status: err.status });
  return Response.json({ error: `Something went wrong: ${(err as Error).message}` }, { status: 500 });
}
