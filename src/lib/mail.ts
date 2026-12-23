/** Email links for the contact sections. Pure, so Node's test runner can load it as is. */

/** An address that's fit to show on a page. "" when the setting is empty or mistyped, so nobody writes into the void. */
export function publicAddress(raw: string | undefined): string {
  const s = raw?.trim() ?? "";
  return /^[a-z0-9._+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(s) ? s : "";
}

/** Longer than this and some mail apps cut the message off, or don't open at all. */
export const LONGEST_MAIL_LINK = 1900;

/** Opens the visitor's own mail app with the message started for them. */
export function mailLink(to: string, subject: string, lines: string[] = []): string {
  // Not URLSearchParams: mail apps show its plus signs as plus signs.
  const parts = [`subject=${encodeURIComponent(subject)}`, ...(lines.length ? [`body=${encodeURIComponent(lines.join("\r\n"))}`] : [])];
  return `mailto:${to}?${parts.join("&")}`;
}

/** The message somebody starts from to order a talking map. `map` is the preview they made, when it fits. */
export function orderMail(to: string, about: { place?: string; map?: string } = {}): string {
  const write = (map: string[]) =>
    mailLink(to, about.place ? `A talking map for ${about.place}` : "A talking map for our place", [
      `Our place: ${about.place ?? ""}`,
      "Our website: ",
      "What visitors ask us most: ",
      ...map,
      "",
    ]);
  if (!about.map) return write([]);
  const whole = write(["", "The preview we made:", about.map]);
  return whole.length <= LONGEST_MAIL_LINK ? whole : write(["", "The preview we made: (paste your map's link here)"]);
}
