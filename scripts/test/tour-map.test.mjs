import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { checkMap, contrast, guessKind, hasHouseNumber, packMap, readRows, readable, spotIn, toPlaces, unpackMap } from "../../src/lib/tour-map.ts";

const MAPS = new URL("../../data/maps/", import.meta.url);
const load = (slug) => JSON.parse(readFileSync(new URL(`${slug}.json`, MAPS), "utf8"));

test("every map in the repo is ready to show, and the index lists them all", () => {
  const files = readdirSync(MAPS).filter((f) => f.endsWith(".json"));
  const index = readFileSync(new URL("index.ts", MAPS), "utf8");
  assert.ok(files.length);
  for (const f of files) {
    const map = load(f.slice(0, -5));
    assert.deepEqual(checkMap(map, 400), [], f);
    assert.equal(`${map.slug}.json`, f);
    assert.ok(index.includes(`"./${f}"`), `${f} is in index.ts`);
  }
});

test("reads a spreadsheet with its own headings, quotes and commas", () => {
  const rows = readRows(`Stop,Street address,Description,Type,Nickname,Website\r\n"The Old Mill, East","1 River Rd, Oldtown","Built in 1840. ""Haunted"", they say.",sight,the mill,https://example.org\r\nCorner Cafe,2 High St,Coffee and cake.,,,\r\n`);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { name: "The Old Mill, East", address: "1 River Rd, Oldtown", line: 'Built in 1840. "Haunted", they say.', kind: "sight", says: ["the mill"], url: "https://example.org" });
  assert.equal(rows[1].kind, undefined);
});

test("reads rows pasted from a sheet, typed lines and a bare list of names", () => {
  assert.deepEqual(readRows("Main Stage\tNorth field\tHeadliners from 6 pm.\nFirst aid\tBy gate 2\tOpen all day."), [
    { name: "Main Stage", address: "North field", line: "Headliners from 6 pm." },
    { name: "First aid", address: "By gate 2", line: "Open all day." },
  ]);
  assert.equal(readRows("Clock Tower | 5 Market Sq, Oldtown | Climb it for the view.")[0].address, "5 Market Sq, Oldtown");
  assert.deepEqual(readRows("Clock Tower\nCastle, Oldtown").map((r) => r.name), ["Clock Tower", "Castle, Oldtown"]);
  assert.throws(() => readRows("  \n "), /at least a name/);
});

test("reads a Google My Maps export, layers and all", () => {
  const kml = (folders) => `<?xml version="1.0"?><kml><Document><name>My tour</name>${folders}</Document></kml>`;
  const pin = (n, d, c) => `<Placemark><name>${n}</name><description><![CDATA[${d}]]></description><Point><coordinates>\n ${c},0\n</coordinates></Point></Placemark>`;
  const rows = readRows(
    kml(
      `<Folder><name>Old Town</name>${pin("Bell &amp; Book", "Best pies.<br>Try the <b>plum</b>.", "-80.13,25.78")}<Placemark><name>Route</name><LineString><coordinates>1,2,0 3,4,0</coordinates></LineString></Placemark></Folder><Folder><name>Harbour</name>${pin("Pier", "", "-80.12,25.77")}</Folder>`,
    ),
  );
  assert.deepEqual(rows[0], { name: "Bell & Book", address: "", line: "Best pies. Try the plum .", area: "Old Town", lng: -80.13, lat: 25.78 });
  assert.equal(rows.length, 2, "lines and shapes are skipped");
  assert.equal(readRows(kml(`<Folder><name>Untitled layer</name>${pin("Pier", "", "1,2")}</Folder>`))[0].area, undefined);
  assert.throws(() => readRows("PK\u0003\u0004zipped"), /KMZ/);
  assert.equal(readRows('{"type":"FeatureCollection","features":[{"properties":{"name":"Pier"},"geometry":{"type":"Point","coordinates":[1,2]}}]}')[0].lat, 2);
});

test("works out what sort of place something is", () => {
  assert.equal(guessKind("Joe's Pizza"), "food");
  assert.equal(guessKind("Riverside Park"), "outdoors");
  assert.equal(guessKind("The Anchor", "A pub by the harbour."), "drink");
  assert.equal(guessKind("Nelson's Column"), "sight");
  const places = toPlaces([{ name: "Pier", address: "", line: "", lng: 1, lat: 2 }, { name: "Pier", address: "", line: "", lng: 1, lat: 2.1 }, { name: "Nowhere", address: "", line: "" }]);
  assert.deepEqual(places.map((p) => p.id), ["pier", "pier-2"]);
});

test("names what's wrong before a map goes live", () => {
  const map = load("south-beach");
  const broken = structuredClone(map);
  broken.places[0].line = " ";
  broken.places[1].hours = "whenever";
  broken.places[2].link = { label: "Book", url: "javascript:alert(1)" };
  broken.places[3].lng = 0;
  broken.places[3].lat = 0;
  broken.places[4].name = broken.places[5].name;
  broken.colors = { main: "red" };
  assert.equal(checkMap(broken).length, 6);
  assert.match(checkMap({ ...map, places: Array(61).fill(map.places[0]) }).join(), /61 places, but the limit is 60/);
});

test("a brand colour always ends up readable behind white text", () => {
  for (const c of ["#ffd23f", "#ffffff", "#25e2d0", "#0b7285"]) assert.ok(contrast(readable(c), "#ffffff") >= 4.5, c);
  assert.equal(readable("#0b7285"), "#0b7285", "a dark enough colour is left alone");
});

test("a preview survives the trip through a link", async () => {
  const map = { ...load("south-beach"), colors: { main: "#123456" } };
  const link = await packMap(map);
  assert.ok(link.length < 6000, `${link.length} characters`);
  assert.match(link, /^[\w-]+$/);
  const back = await unpackMap(link);
  assert.equal(back.name, map.name);
  assert.equal(back.colors.main, "#123456");
  assert.deepEqual(back.places.map((p) => [p.name, p.line, p.kind, p.lng]), map.places.map((p) => [p.name, p.line, p.kind, p.lng]));
});

test("a link somebody tampered with can't do harm", async () => {
  const pack = async (o) => {
    const s = new Blob([JSON.stringify(o)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return Buffer.from(await new Response(s).arrayBuffer()).toString("base64url");
  };
  assert.equal(await unpackMap("not-a-map"), null);
  assert.equal(await unpackMap(""), null);
  assert.equal(await unpackMap("<script>"), null);
  assert.equal(await unpackMap(await pack({ p: "x" })), null);
  assert.equal(await unpackMap(await pack({ p: [["Nowhere", "", "", "sight", 999, 2]] })), null);
  const m = await unpackMap(await pack({ n: 5, t: {}, z: "../../etc", c: ["red;background:url(x)", null], p: [["Pier\u0000", 1, "Hi", "evil", 1, 2, "x", null, "Mo-Su 10:00-18:00", { a: 1 }], ...Array(50).fill(["Spam", "", "", "", 1, 2])] }));
  assert.equal(m.places.length, 20);
  assert.equal(m.places[0].name, "Pier");
  assert.equal(m.places[0].hours, undefined, "no time zone, no opening hours");
  assert.deepEqual(m.colors, {});
  assert.equal(await unpackMap(await pack({ p: [["x", "", "a".repeat(200_000), "", 1, 2]] })), null, "a small link that unpacks into something huge");
});

test("takes a spot from coordinates or a full map link", () => {
  const pier = { lng: -80.12965, lat: 25.76411 };
  assert.deepEqual(spotIn("25.76411, -80.12965"), pier);
  assert.deepEqual(spotIn("https://www.google.com/maps/place/South+Pointe+Park+Pier/@25.7600,-80.1400,17z/data=!3m1!4b1!4m6!8m2!3d25.76411!4d-80.12965"), pier, "the place, not where the camera was");
  assert.deepEqual(spotIn("https://www.google.com/maps?q=25.76411,-80.12965"), pier);
  assert.deepEqual(spotIn("https://www.openstreetmap.org/#map=17/25.76411/-80.12965"), pier);
  for (const no of ["1001 Ocean Drive", "12, 14 High Street", "https://maps.app.goo.gl/abc123", "95.5, 10.5", "100% Pure Cafe"]) assert.equal(spotIn(no), null, no);
  assert.equal(readRows("Pier | 25.76411, -80.12965 | Long and windy.")[0].lat, 25.76411);
});

test("tells an exact address from a whole street", () => {
  for (const yes of ["14 Pier Road", "1001 Ocean Drive, Miami Beach, FL 33139", "Hauptstraße 12, Berlin", "221b Baker Street"]) assert.ok(hasHouseNumber(yes), yes);
  for (const no of ["Grape Lane", "Between 14th and 15th Streets", "10th Street and Ocean Drive", "Ocean Drive, Miami Beach, FL 33139", "Abbey Lane, Whitby YO22 4JT", ""]) assert.ok(!hasHouseNumber(no), no);
});
