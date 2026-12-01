// A short stamp naming the build this code came from. next.config.ts derives
// it from the deployment and bakes the same value into the server and the
// browser bundles, so an app left open can tell when the server has moved on
// to a newer version. Empty when the build wasn't stamped (local development):
// then nothing is compared and nobody is asked to refresh.

export const BUILD: string = process.env.NEXT_PUBLIC_RM_BUILD ?? "";

/** True when `live` (what the server reports) is a different, stamped build than `mine`. */
export function isNewerBuild(mine: string, live: unknown): boolean {
  return mine.length > 0 && typeof live === "string" && live.length > 0 && live !== mine;
}

/**
 * What an open app does when it comes back to the screen:
 *  - "sync":   same build (or no answer): pull fresh data, keep the page.
 *  - "reload": a newer build is live and nothing is in progress here: load it.
 *  - "offer":  a newer build is live but the page is in use (something typed,
 *              a job running, a panel open): offer the reload instead of
 *              taking it, so nothing half-done is lost.
 */
export type ReturnAction = "sync" | "reload" | "offer";

/**
 * `triedFor` is the live build this tab has already reloaded for, if any. A
 * reload that didn't bring that build (stamps that can't agree, a stale copy
 * served from somewhere) must not be repeated, or every return to the app
 * would reload it. So it's tried once per build, then left alone.
 */
export function onReturn(mine: string, live: unknown, inUse: boolean, triedFor: string | null = null): ReturnAction {
  if (!isNewerBuild(mine, live) || live === triedFor) return "sync";
  return inUse ? "offer" : "reload";
}
