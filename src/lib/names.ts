/** Finds are often titled "Name: what it is". Lists, buttons and search want just the name. */

/** "Marbelle Hotel: a nod to Silent Hill" → "Marbelle Hotel". */
export function shortName(name: string): string {
  const head = name.split(": ")[0];
  return head.length >= 4 ? head : name;
}

/** "Marbelle Hotel: a nod to Silent Hill" → "a nod to Silent Hill". Empty when there isn't one. */
export const subtitle = (name: string): string => name.slice(shortName(name).length).replace(/^: /, "");
