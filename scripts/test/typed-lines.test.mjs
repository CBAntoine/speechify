import { test } from "node:test";
import assert from "node:assert/strict";
import { isAnswer, readRows } from "../../src/lib/tour-map.ts";
import { canLookUp, withTown } from "../../src/lib/typed-lines.ts";

const TOWN = "Whitby, England";
/** name @ address : line */
const read = (text, town = TOWN) => readRows(text, town).map((r) => [r.name, r.address && `@ ${r.address}`, r.lat && `(${r.lat}, ${r.lng})`, r.line && `: ${r.line}`].filter(Boolean).join(" "));

test("reads the lines people really type", () => {
  assert.deepEqual(read("Clock Tower, 5 Market Square - Built in 1840. Climb it for the view.\nCorner Bakery,12 High Street,Open from 7\nRiverside Park, Mill Road"), [
    "Clock Tower @ 5 Market Square : Built in 1840. Climb it for the view.",
    "Corner Bakery @ 12 High Street : Open from 7.",
    "Riverside Park @ Mill Road",
  ]);
  assert.deepEqual(read("Joe's Diner, 11 Washington Ave, Miami Beach, FL 33139, closed on Mondays in summer\nMill, Whitby\nMuseum of Art, Design and Craft, 5 Main Street\nInn (1250 Ocean Drive)\nInn: 1116 Ocean Drive"), [
    "Joe's Diner @ 11 Washington Ave, Miami Beach, FL 33139 : Closed on Mondays in summer.",
    "Mill @ Whitby",
    "Museum of Art, Design and Craft @ 5 Main Street",
    "Inn @ 1250 Ocean Drive",
    "Inn @ 1116 Ocean Drive",
  ]);
  assert.deepEqual(read("Rathaus, Hauptstraße 12, Berlin\nCafé Lutz, Kurfürstendamm 5\nLe Zinc, 14 rue de la Paix, Paris\nTrattoria, Via Roma 7", ""), ["Rathaus @ Hauptstraße 12, Berlin", "Café Lutz @ Kurfürstendamm 5", "Le Zinc @ 14 rue de la Paix, Paris", "Trattoria @ Via Roma 7"]);
});

test("leaves a name alone when nothing after it is an address", () => {
  const names = ["Castle, Oldtown", "Museum of Art, Design and Craft", "Church of St Mary, St Peter and St Paul", "Main Stage - North field", "Bus 12 - North Road Station", "Booth 101: Marsh Clay", "14 Pier Road", "Grand Hotel, 5 stars", "Joe's (the old one)", "Tickets, 12.50, 15.00"];
  assert.deepEqual(read(names.join("\n")), names);
});

test("takes coordinates and links off the end of a line", () => {
  assert.deepEqual(read("Joe's Diner, 11 Washington Avenue, 25.7689, -80.1351\n(25.7655, -80.1341) - South Pointe Park\nPier https://www.google.com/maps?q=25.76411,-80.12965\nhttps://www.google.com/maps/place/Old+Pier/@25.76,-80.14,17z/data=!3d25.76411!4d-80.12965", ""), [
    "Joe's Diner @ 11 Washington Avenue (25.7689, -80.1351)",
    "South Pointe Park (25.7655, -80.1341)",
    "Pier (25.76411, -80.12965)",
    "Old Pier (25.76411, -80.12965)",
  ]);
  const [site, short] = readRows("Museum, 2100 Collins Ave https://museum.example.org\nCafe https://maps.app.goo.gl/abc123");
  assert.deepEqual([site.name, site.address, site.url], ["Museum", "2100 Collins Ave", "https://museum.example.org"]);
  assert.deepEqual([short.name, short.url], ["Cafe", undefined], "a shortened map link isn't the cafe's website");
});

test("a numbered list is a tour, and other numbers stay in the name", () => {
  assert.deepEqual(readRows("1. Clock Tower, 5 Market Square\n2) Corner Bakery\nStop 3: Pier").map((r) => [r.stop, r.name]), [[1, "Clock Tower"], [2, "Corner Bakery"], [3, "Pier"]]);
  assert.deepEqual(readRows("1. Mill\nIs it free? Yes.\n2. Pier").map((r) => [r.stop, r.name]), [[1, "Mill"], [undefined, "Is it free?"], [2, "Pier"]]);
  assert.deepEqual(readRows("101. Marsh Clay\n104. Ben Okafor").map((r) => [r.stop, r.name]), [[undefined, "101. Marsh Clay"], [undefined, "104. Ben Okafor"]]);
});

test("reads bullets under a heading, blocks from an email, and questions", () => {
  assert.deepEqual(readRows("Food:\n• Corner Bakery, 12 High Street\nThings to see:\n- Castle").map((r) => [r.area, r.name]), [["Food", "Corner Bakery"], ["Things to see", "Castle"]]);
  assert.deepEqual(read("Clock Tower\n5 Market Square\nBuilt in 1840. Climb it.\n\nCorner Bakery\n12 High Street, Whitby YO22 4DE\nOpen from 7\n\nRiverside Park\nPlayground and picnic tables"), [
    "Clock Tower @ 5 Market Square : Built in 1840. Climb it.",
    "Corner Bakery @ 12 High Street, Whitby YO22 4DE : Open from 7.",
    "Riverside Park : Playground and picnic tables.",
  ]);
  assert.deepEqual(read("Clock Tower\nCastle\n\nCorner Bakery\nOld Mill"), ["Clock Tower", "Castle", "Corner Bakery", "Old Mill"], "a gap in a list of names isn't a block");
  const [dog, parking, tower] = readRows("Can I bring my dog? Yes, on a leash.\nQ: Is parking free? A: after 6 pm\nClock Tower, 5 Market Square");
  assert.deepEqual([dog, parking, tower].map(isAnswer), [true, true, false]);
  assert.deepEqual([dog.line, parking.name, parking.line], ["Yes, on a leash.", "Is parking free?", "After 6 pm."]);
});

test("looks an address up with its town, once", () => {
  assert.equal(withTown("5 Market Square", TOWN), "5 Market Square, Whitby, England");
  assert.equal(withTown("11 Washington Avenue, Miami Beach", "Miami Beach, Florida"), "11 Washington Avenue, Miami Beach, Florida");
  assert.equal(withTown("1700 Washington Ave, Miami Beach, Florida 33139", "Miami Beach, Florida"), "1700 Washington Ave, Miami Beach, Florida 33139");
  assert.ok(canLookUp("5 Market Square"));
  for (const no of ["", "next to gate 2", "by the pier", "between 14th and 15th Streets"]) assert.ok(!canLookUp(no), no);
});
