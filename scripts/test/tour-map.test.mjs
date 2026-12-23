import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { MOST_PLACES, checkMap, contrast, guessKind, hasHouseNumber, isAnswer, kindsOf, marketKinds, packMap, readRows, readable, spotIn, spreadBooths, toAnswers, toPlaces, toStops, unpackMap } from "../../src/lib/tour-map.ts";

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

test("reads a tour out of a spreadsheet, however its columns are laid out", () => {
  const order = (text) => {
    const rows = readRows(text).map((r) => ({ lng: 1, lat: 2, ...r }));
    return toStops(rows, toPlaces(rows));
  };
  assert.deepEqual(order("Stop number,Name,Address\n2,Pier,\"Pier Rd, Oldtown\"\n1,Mill,1 River Rd\n,Toilets,2 High St"), ["mill", "pier"], "no number, no stop");
  assert.deepEqual(order("Stop,Name,Description\nStop 1,Mill,Old.\nStop 2,Pier,Long; windy."), ["mill", "pier"], "a stop with a name is a number");
  assert.deepEqual(order("#\tplace\n10\tMill\n9.\tPier\n11\tInn"), ["pier", "mill", "inn"]);
  assert.deepEqual(readRows("Order;Name;Address\n1;Mill;1 River Rd, Oldtown\n2;Pier;")[0], { name: "Mill", address: "1 River Rd, Oldtown", line: "", stop: 1 }, "what Excel saves in half of Europe");
  assert.equal(readRows("Stop,Address\nMill,1 River Rd")[0].name, "Mill", "a stop on its own is a name");
  assert.equal(order("Name,Address\nMill,1 River Rd\nPier,"), undefined);
  assert.equal(order("Order,Name\n1,Mill\n,Pier"), undefined, "one stop isn't a tour");
});

test("checks the stops of a tour", () => {
  const map = load("south-beach");
  const [a, b] = map.places.map((p) => p.id);
  assert.deepEqual(checkMap({ ...map, stops: [a, b] }), []);
  assert.match(checkMap({ ...map, stops: [a] }).join(), /at least two stops/);
  assert.match(checkMap({ ...map, stops: [a, "gone"] }).join(), /stops at "gone", which isn't on the map/);
  assert.match(checkMap({ ...map, stops: [a, b, a] }).join(), /twice/);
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
  for (const [name, line, kind] of [["Joe's Stone Crab", "", "food"], ["Seaview Bed and Breakfast", "", "stay"], ["Splash Water Park", "", "fun"], ["Beer Garden", "", "drink"], ["Museum Cafe", "", "food"], ["Castle Inn", "", "stay"], ["Toilets", "By the market.", "help"], ["Castle", "Open daily, with a cafe.", "sight"], ["The Anchor", "Live jazz by the old church.", "music"]])
    assert.equal(guessKind(name, line), kind, name);
  assert.equal(guessKind("Long Beach Playhouse", "Plays all year in Long Beach.", undefined, "Long Beach, California"), "music");
  assert.equal(guessKind("South Beach", "", undefined, "Miami Beach, Florida"), "outdoors");
  assert.equal(toPlaces([{ name: "St Mary", address: "", line: "", kind: "Cathedral", lng: 1, lat: 2 }])[0].kind, "sight");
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
  assert.match(checkMap({ ...map, places: Array(61).fill(map.places[0]) }, 60).join(), /61 places, but the limit is 60/);
  assert.match(checkMap({ ...map, places: Array(MOST_PLACES + 1).fill(map.places[0]) }).join(), /401 places, but the limit is 400/);
});

test("reads a market's own list: a booth number, whoever has it and what they sell", () => {
  const rows = readRows("Booth Number,Artist,Business Name,Medium\n12,Ana Marsh,Marsh Studio,Glass\n\"14, 15\",Ben Okafor,,Fiber\n16E,,Tide & Co,Jewelry\n,Cleo Haddad,,Wood");
  assert.deepEqual(rows[0], { name: "Booth 12: Ana Marsh", address: "", line: "Marsh Studio. Glass.", kind: "artist", says: ["Marsh Studio"], tags: ["glass"] });
  assert.deepEqual([rows[1].name, rows[1].says], ["Booth 14: Ben Okafor", ["Booth 15"]], "two booths, one artist");
  assert.equal(rows[2].name, "Booth 16E: Tide & Co", "the business when there's no artist");
  assert.deepEqual([rows[3].name, rows[3].kind], ["Cleo Haddad", undefined], "no booth yet");
  assert.equal(readRows("Vendor\tStall #\nTide & Co\tStall 7")[0].name, "Stall 7: Tide & Co");
  assert.equal(readRows("Name,Table\nAna Marsh,T4")[0].name, "Table T4: Ana Marsh");
  assert.deepEqual(marketKinds(rows).map((k) => k.id), ["artist"]);
  assert.equal(marketKinds(readRows("Name\nMill\nPier")), undefined);
});

test("lines booths up along their row", () => {
  const row = { name: "Booths 11-15", address: "Mill Street", line: "By the river.", lng: -2, lat: 54, lng2: -2.004, lat2: 54 };
  const booth = (no, more) => ({ name: `Booth ${no}: Ana Marsh`, address: "", line: "Glass.", ...more });
  const out = spreadBooths([row, booth(11), booth("14E"), booth(15), booth(14, { address: "Corner of Mill Street", lng: 1, lat: 2 }), booth(99), { name: "Gate 12", address: "", line: "" }]);
  const at = (i) => [out[i].lng && Number(out[i].lng.toFixed(5)), out[i].lat];
  assert.deepEqual(at(0), [-2.002, 54], "the row's own pin is in the middle");
  assert.equal(out[0].lng2, undefined);
  assert.equal(out[0].kind, "row");
  assert.deepEqual([at(1), at(2), at(3)], [[-2, 54], [-2.0035, 54], [-2.004, 54]]);
  assert.equal(out[1].address, "Mill Street");
  assert.deepEqual([at(4), out[4].address], [[1, 2], "Corner of Mill Street"], "one with its own spot keeps it");
  assert.deepEqual([out[5].lng, out[6].lng], [undefined, undefined], "no row for it");
  // Numbered from the other end
  assert.equal(spreadBooths([{ ...row, name: "Booths 15 to 11" }, booth(12)])[1].lng.toFixed(3), "-2.003");
  // From two spreadsheets to a map that checks out
  const rows = spreadBooths([...readRows("Name,Address,Lat,Lng,End lat,End lng\nBooths 1-40,Mill Street,54,-2,54,-2.004"), ...readRows("Booth,Artist,Medium\n3,Ana Marsh,Glass\n40,Ben Okafor,Wood")]);
  const kinds = marketKinds(rows);
  const places = toPlaces(rows, kindsOf({ kinds }));
  assert.deepEqual(places.map((p) => p.kind), ["row", "artist", "artist"]);
  assert.deepEqual(checkMap({ slug: "fair", name: "Fair", town: "the fair", travel: "walking", kinds, places: places.map((p) => ({ ...p, line: p.line || "Forty booths." })) }), []);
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
  assert.equal(back.stops, undefined);
  assert.deepEqual(back.start, map.start);
  const tour = ["south-pointe-pier", "carlyle", "art-deco-center"];
  const led = await unpackMap(await packMap({ ...map, stops: tour }));
  assert.deepEqual(led.stops.map((id) => led.places.find((p) => p.id === id).name), tour.map((id) => map.places.find((p) => p.id === id).name));
  assert.deepEqual(checkMap(led), []);
  // A festival's own kinds and set dates come along too.
  const talk = { id: "talk", label: "talks", one: "talk", color: "#7a4cc9", words: ["talk", "talks"] };
  const fest = { ...map, timezone: "America/New_York", kinds: [talk], places: [{ ...map.places[0], kind: "talk", hours: "2027 Jun 12 11:00+" }, map.places[1]] };
  const show = await unpackMap(await packMap(fest));
  assert.deepEqual(show.kinds, [talk]);
  assert.equal(show.places[0].kind, "talk");
  assert.equal(show.places[0].hours, "2027 Jun 12 11:00+");
  assert.deepEqual(checkMap(show), []);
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
  const odd = await unpackMap(await pack({ s: [2, 2, 99, "1", -1, null, 0], q: ["Start\u0000 here", 5, "x".repeat(200), "c", "d"], p: [["A", "", "a", "", 1, 2], ["B", "", "b", "", 999, 2], ["C", "", "c", "", 1, 2]] }));
  assert.deepEqual(odd.stops, ["c", "a"], "each stop once, in order, and only real ones");
  assert.deepEqual(checkMap({ ...odd, slug: "x", name: "x", town: "x" }), []);
  assert.ok(odd.start.length <= 3 && odd.start.every((q) => typeof q === "string" && q.length <= 60 && !/[\u0000-\u001f]/.test(q)));
  const kinds = await unpackMap(await pack({ k: [["ok", "Fine\u0000", "fine", "#112233", ["Fine!", 5, {}]], ["bad colour", "x", "x", "red;", ["x"]], ["../up", "x", "x", "#112233", ["x"]], "nope", null, ["empty", "x", "x", "#112233", []]], p: [["A", "", "a", "ok", 1, 2]] }));
  assert.deepEqual(kinds.kinds, [{ id: "ok", label: "Fine", one: "fine", color: "#112233", words: ["fine"] }], "only kinds that are whole and harmless");
  assert.equal(kinds.places[0].kind, "ok");
  assert.equal((await unpackMap(await pack({ s: "nope", q: { a: 1 }, p: [["A", "", "a", "", 1, 2]] }))).stops, undefined);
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

test("carries the owner's answers in a link, and checks them", async () => {
  const map = { slug: "x", name: "X", town: "X", travel: "walking", places: load("south-beach").places.slice(0, 3).map(({ hours, link, ...p }) => p) };
  const answers = [{ ask: ["Can I bring my dog?", "leash"], say: "On a leash, yes." }];
  const back = await unpackMap(await packMap({ ...map, answers }));
  assert.deepEqual(back.answers, answers);
  assert.equal((await unpackMap(await packMap(map))).answers, undefined);
  assert.deepEqual(checkMap({ ...map, answers }), []);
  assert.match(checkMap({ ...map, answers: [{ ask: ["Can I?"], say: "Yes." }] })[0], /what it's about/);
  assert.match(checkMap({ ...map, answers: [{ ask: ["Dogs?"], say: "x".repeat(401) }] })[0], /too long/);
});

test("reads questions and answers out of a list of places", () => {
  const rows = readRows("name,address,description,type,also called\nOld Mill,1 Mill Lane,A mill.,sight,\nCan I bring my dog?,,On a leash.,question,leash; pets\nIs it free?,,Yes.,,");
  assert.deepEqual(rows.map(isAnswer), [false, true, true]);
  assert.deepEqual(toAnswers(rows), [
    { ask: ["Can I bring my dog?", "leash", "pets"], say: "On a leash." },
    { ask: ["Is it free?"], say: "Yes." },
  ]);
});
