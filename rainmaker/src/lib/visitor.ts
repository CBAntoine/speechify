// Who counts as a visitor on the public store. The store's page checks in
// from the browser (see /api/store/visit), so a real visit always comes from
// a real browser. Everything else is noise in the owner's numbers: crawlers
// that run scripts, uptime and screenshot services, and command-line tools
// someone points at the endpoint.

const NOT_A_PERSON = /bot|crawl|spider|slurp|preview|monitor|headless|lighthouse|pingdom|scan/i;

/** True when the user agent is a person's browser. Every browser's starts with "Mozilla/"; tools like curl don't. */
export function countsAsVisitor(userAgent: string | null | undefined): boolean {
  const agent = (userAgent ?? "").trim();
  return agent.startsWith("Mozilla/") && !NOT_A_PERSON.test(agent);
}
