#!/usr/bin/env node
// Turns a finished map into a sample you can send: a short link that only works for people who have it.
//   SITE_URL=https://your-domain node scripts/lock-map.mjs path/to/map.json
// The map file itself can stay outside the repo. Only the locked copy in public/p/ gets published,
// and the link is printed once: keep it, because the key can't be recovered.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { checkMap, packMap, MOST_PLACES } from "../src/lib/tour-map.ts";
import { lock, lockedFile } from "../src/lib/locked-map.ts";

const site = (process.env.SITE_URL || "https://neon-atlas-one.vercel.app").replace(/\/$/, "");
const from = process.argv[2];
if (!from) {
  console.error("Which map? node scripts/lock-map.mjs path/to/map.json");
  process.exit(1);
}
const map = JSON.parse(readFileSync(from, "utf8"));
const bad = checkMap(map, MOST_PLACES);
if (bad.length) {
  console.error(`Not ready:\n- ${bad.join("\n- ")}`);
  process.exit(1);
}
const { id, key, file } = await lock(await packMap(map, MOST_PLACES));
const to = new URL(`../public${lockedFile(id)}`, import.meta.url);
mkdirSync(new URL(".", to), { recursive: true });
writeFileSync(to, file);
console.log(`${site}/talking-maps/preview#${id}.${key}`);
console.error(`${map.places.length} places, ${file.length} bytes in public${lockedFile(id)}. Push it, then the link works. Delete the file to take the map down.`);
