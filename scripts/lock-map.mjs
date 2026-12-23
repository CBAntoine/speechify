#!/usr/bin/env node
// Turns a finished map into a sample you can send: a short link that only works for people who have it.
//   node scripts/lock-map.mjs path/to/map.json            a new link
//   node scripts/lock-map.mjs path/to/map.json <link>     puts a newer map behind a link you've already sent
//   node scripts/lock-map.mjs <link>                      prints the map behind a link
// The map file itself can stay outside the repo. Only the locked copy in public/p/ gets published,
// and the key is only in the link: keep it, because it can't be recovered. SITE_URL changes the site in the link.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { checkMap, packMap, unpackMap, MOST_PLACES } from "../src/lib/tour-map.ts";
import { lock, lockedFile, readShort, unlock } from "../src/lib/locked-map.ts";

const stop = (why) => {
  console.error(why);
  process.exit(1);
};
const site = (process.env.SITE_URL || "https://neon-atlas-one.vercel.app").replace(/\/$/, "");
const onDisk = (id) => new URL(`../public${lockedFile(id)}`, import.meta.url);
/** The map behind a link. Stops if there's no such file here, or the key doesn't fit it. */
const open = async (link) => {
  const short = readShort(link.split("#")[1] ?? "") ?? stop("That link is incomplete. Copy all of it, up to the last character.");
  let file;
  try {
    file = readFileSync(onDisk(short.id));
  } catch {
    stop(`There's no public${lockedFile(short.id)} here. Pull the latest version first.`);
  }
  const packed = (await unlock(file, short.key)) ?? stop("That link doesn't open its file.");
  return { short, map: await unpackMap(packed, MOST_PLACES) };
};

const [from, link] = process.argv.slice(2);
if (!from) stop("Which map? node scripts/lock-map.mjs path/to/map.json");
if (from.includes("#")) {
  console.log(JSON.stringify((await open(from)).map, null, 1));
  process.exit();
}
const map = JSON.parse(readFileSync(from, "utf8"));
const bad = checkMap(map, MOST_PLACES);
if (bad.length) stop(`Not ready:\n- ${bad.join("\n- ")}`);
const same = link ? (await open(link)).short : null;
const { id, key, file } = await lock(await packMap(map, MOST_PLACES), same);
mkdirSync(new URL(".", onDisk(id)), { recursive: true });
writeFileSync(onDisk(id), file);
console.log(`${site}/talking-maps/preview#${id}.${key}`);
console.error(`${map.places.length} places, ${file.length} bytes in public${lockedFile(id)}. Push it, then the link ${same ? "shows the new map" : "works"}. Delete the file to take the map down.`);
