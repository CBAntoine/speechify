/**
 * Reads a list of places the way people type one: a place per line, no headings, no columns.
 *
 * Pure on purpose (no aliases, no DOM) so Node's test runner can load it.
 */
import { normalize } from "./find.ts";

export interface TypedPlace {
  name: string;
  address: string;
  /** What the guide says about it. */
  line: string;
  stop?: number;
  area?: string;
  url?: string;
  lng?: number;
  lat?: number;
}

/** Coordinates typed as "25.78, -80.13" or sitting inside a full Google Maps or OpenStreetMap link. */
export function spotIn(text: string): { lng: number; lat: number } | null {
  const N = "(-?\\d{1,3}\\.\\d+)";
  const t = decodeURIComponent(text.trim().replace(/%(?![0-9a-f]{2})/gi, "%25"));
  const m =
    t.match(new RegExp(`^${N}\\s*,\\s*${N}$`)) ??
    (/^https?:\/\//.test(t) ? (t.match(new RegExp(`!3d${N}!4d${N}`)) ?? t.match(new RegExp(`[?&](?:q|query|ll|destination)=${N},${N}`)) ?? t.match(new RegExp(`@${N},${N}`)) ?? t.match(new RegExp(`#map=[\\d.]+/${N}/${N}`))) : null);
  if (!m) return null;
  const [lat, lng] = [Number(m[1]), Number(m[2])];
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? { lng, lat } : null;
}

/** "14 Pier Road" or "Hauptstraße 12" points at one door. "Grape Lane" is a whole street, so the place's own name finds it better. */
export const hasHouseNumber = (address: string) => /^\d{1,5}[a-z]?(-\d+)?\s+\S/i.test(address.trim()) || /\s\d{1,4}[a-z]?\s*(,|$)/i.test(address);

/** "5 Market Square", "100 5th Ave", "14 rue de la Paix", "Kurfürstendamm 5". Not "5 stars". */
const DOOR = /^\d{1,5}[a-z]?(-\d+)?\s+(\p{Lu}|\d|(rue|quai|place|avenue|av|boulevard|bd|via|calle)\b)|^\p{Lu}[\p{L}.-]{3,}\s\d{1,4}[a-z]?$/u;
/** A word that makes it a street, at the end ("Mill Lane", "Main St N") or in front ("Via Roma"). Some languages glue it on: "Hauptstraße". */
const STREET =
  /\b(streets?|st|road|rd|avenues?|ave|lane|ln|drive|dr|square|sq|boulevard|blvd|way|court|ct|terrace|highway|hwy|parkway|pkwy|quay|wharf|plaza)\.?(\s+(\d{1,5}[a-z]?|north|south|east|west|[nsew]))?$|^(rue|via|viale|calle|piazza|route|highway|hwy|pier|gate)\s|(stra(ß|ss)e|platz|gasse|straat|gade|gatan)(\s+\d{1,4}[a-z]?)?$/i;
/** "next to gate 2" */
const BESIDE = /^(corner of|opposite|next to|near|by|behind|beside|between|inside|across from|in front of)\s/i;

/** Whether part of a line is where the place is. */
const addressIn = (town: string) => {
  const home = normalize(town.split(",")[0]);
  return (part = "") => DOOR.test(part) || STREET.test(part) || BESIDE.test(part) || (!!home && normalize(part) === home);
};
/** Whether it says something about the place instead. */
const isTalk = (part: string) => words(part) > 4 || /^(\p{Ll}|[£$€])/u.test(part) || /[.!?](\s|$)/.test(part) || /^(open|closed|built|free|from|until|daily)\b/i.test(part);

/** An address to look up, with the town added unless it's in there already. */
export function withTown(address: string, town: string): string {
  const said = ` ${normalize(address)} `;
  return [address, ...town.split(",").filter((t) => !said.includes(` ${normalize(t)} `))].map((t) => t.trim()).filter(Boolean).join(", ");
}
/** "Next to gate 2" helps a person, but a search for it finds somebody else's gate. */
export const canLookUp = (address: string) => !!address.trim() && !BESIDE.test(address.trim());

/** Somebody asking, and the answer behind it. */
const ASKED = /^(?:q[:.]\s*)?([^?]{4,100}\?)\s+(?:a[:.]\s*)?(\S.*)$/i;
const NUMBERED = /^(?:stop\s*)?(\d{1,3})\s*[.):]\s+(?=\S)/i;
const BULLET = /^[•*·▪◦‣–—-]\s+/;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const sentence = (s: string) => {
  const t = s.trim();
  return t && t[0].toUpperCase() + t.slice(1) + (/[.!?…)"”]$/.test(t) ? "" : ".");
};

/** One line: a name, then maybe an address, what to say about it, coordinates or a link. */
export function readLine(raw: string, town = ""): TypedPlace {
  let t = raw.trim();
  const isAddress = addressIn(town);

  const asked = t.match(ASKED);
  if (asked) return { name: asked[1], address: "", line: sentence(asked[2]) };

  const out: TypedPlace = { name: "", address: "", line: "" };
  const link = t.match(/[\s,;(]*(https?:\/\/[^\s)]+)\)?$/);
  if (link) {
    const spot = spotIn(link[1]);
    if (spot) Object.assign(out, spot);
    // A shortened map link doesn't say where it goes, and it isn't their website either.
    else if (!/^https?:\/\/(maps\.app\.)?goo\.gl\//i.test(link[1])) out.url = link[1];
    t = t.slice(0, link.index).trim();
    if (!t) return { ...out, name: decodeURIComponent(link[1].match(/\/place\/([^/@?]+)/)?.[1].replace(/\+/g, " ").replace(/%(?![0-9a-f]{2})/gi, "%25") ?? "") || link[1] };
  }
  // Three decimals or more: "12.50, 15.00" is what it costs.
  const PAIR = "(-?\\d{1,2}\\.\\d{3,})\\s*,\\s*(-?\\d{1,3}\\.\\d{3,})";
  const pair = t.match(new RegExp(`[\\s,;:(@]+${PAIR}\\)?$`)) ?? t.match(new RegExp(`^\\(?${PAIR}\\)?[\\s,;:–—-]+(?=[^\\s\\d])`));
  const spot = pair && spotIn(`${pair[1]}, ${pair[2]}`);
  if (spot) {
    Object.assign(out, spot);
    t = (pair.index ? t.slice(0, pair.index) : t.slice(pair[0].length)).trim();
  }

  // "Clock Tower (5 Market Square)" and "Clock Tower: 5 Market Square"
  const aside = t.match(/^(.{2,}?)\s*\(([^()]+)\)$/) ?? t.match(/^([^:]{2,60}):\s+(\S.*)$/);
  if (aside && isAddress(aside[2].split(/\s*,\s*/)[0])) t = `${aside[1]}, ${aside[2]}`;

  // "Clock Tower - Built in 1840": the dash is only a divider if what follows is an address or says something.
  const dash = t.match(/^(.{2,}?)\s+[–—-]\s+(\S.*)$/);
  let after = "";
  if (dash) {
    const tail = dash[2].split(/\s*,\s*/);
    const known = dash[1].split(/\s*,\s*/).slice(1).some(isAddress);
    if (known || isAddress(tail[0]) || (words(dash[2]) > 3 && !tail.slice(1, 3).some(isAddress))) [t, after] = [dash[1], dash[2]];
  }
  const parts = t.split(/\s*,\s*/).filter(Boolean);
  let at = parts.findIndex((p, i) => i > 0 && isAddress(p));
  let rest = at > 0 ? parts.slice(at) : [];
  if (!rest.length && after && isAddress(after.split(/\s*,\s*/)[0])) {
    rest = after.split(/\s*,\s*/);
    [at, after] = [parts.length, ""];
  }
  if (rest.length) {
    // The address goes on ("Miami Beach", "FL 33139") until something reads like a sentence.
    const end = rest.findIndex((p, i) => i > 0 && isTalk(p));
    out.name = parts.slice(0, at).join(", ");
    out.address = rest.slice(0, end < 0 ? undefined : end).join(", ");
    out.line = [end < 0 ? "" : rest.slice(end).join(", "), after].map(sentence).filter(Boolean).join(" ");
  } else if (!after && parts.length > 1 && /^\p{Ll}/u.test(parts[1]) && words(parts.slice(1).join(" ")) > 2) {
    // "Corner Bakery, open from 7, ask for the plum cake"
    out.name = parts[0];
    out.line = sentence(parts.slice(1).join(", "));
  } else {
    out.name = t;
    out.line = sentence(after);
  }
  return out;
}

/**
 * The whole list. Lines numbered 1, 2, 3… are the stops of a tour, and "Places to eat:" names the group under it.
 * With a blank line between places, each block is a name, its address and what to say.
 */
export function readLines(text: string, town = ""): TypedPlace[] {
  const isAddress = addressIn(town);
  const blocks = text.split(/\n[^\S\n]*\n/).map((b) => b.split("\n").map((l) => l.trim()).filter(Boolean)).filter((b) => b.length);
  const second = blocks.filter((b) => isAddress(b[1]?.split(/\s*,\s*/)[0]) || (b[1] && spotIn(b[1])));
  if (blocks.length > 1 && blocks.every((b) => b.length > 1 && b.length < 8) && second.length * 2 >= blocks.length) {
    text = blocks.map(([name, where, ...more]) => {
      const spot = spotIn(where);
      return second.some((b) => b[1] === where) ? [spot ? `${name} ${where}` : `${name}, ${where}`, more.join(" ")].filter(Boolean).join(" - ") : [name, [where, ...more].join(" ")].join(" - ");
    }).join("\n");
  }
  let area = "";
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim().replace(BULLET, ""))
    .filter(Boolean)
    .flatMap((l) => {
      if (!/^[^,?]{2,40}:$/.test(l)) return [{ l, area }];
      area = l.slice(0, -1).trim();
      return [];
    });
  // Questions between the stops don't break the count.
  const numbers = lines.filter(({ l }) => !ASKED.test(l)).map(({ l }) => Number(l.match(NUMBERED)?.[1]));
  const inOrder = numbers.length > 1 && numbers.every((n, i) => n === i + 1);
  return lines
    .map(({ l, area }) => {
      const stop = inOrder && !ASKED.test(l) ? Number(l.match(NUMBERED)![1]) : undefined;
      return { ...readLine(stop ? l.replace(NUMBERED, "") : l, town), ...(area ? { area } : {}), ...(stop ? { stop } : {}) };
    })
    .filter((r) => r.name);
}
