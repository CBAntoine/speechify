import { test } from "node:test";
import assert from "node:assert/strict";

const SITE = "../../src/lib/site.ts";

test("shop links are plain searches until a store ID is set", async () => {
  const { shopLink, tourLink } = await import(`${SITE}?plain`);
  assert.deepEqual(shopLink("amazon", "PS5 & headset"), { href: "https://www.amazon.com/s?k=PS5+%26+headset", paid: false });
  assert.deepEqual(shopLink("ebay", "trading cards"), { href: "https://www.ebay.com/sch/i.html?_nkw=trading+cards", paid: false });
  assert.equal(tourLink("/Miami/d662-ttd"), null);
});

test("each store's ID goes into its links, and marks them as paid", async () => {
  Object.assign(process.env, { NEXT_PUBLIC_AMAZON_TAG: "test-20", NEXT_PUBLIC_EBAY_CAMPAIGN: "5338000000", NEXT_PUBLIC_VIATOR_PID: "P00000001" });
  const { shopLink, tourLink } = await import(`${SITE}?paid`);
  const amazon = shopLink("amazon", "ps5");
  assert.ok(amazon.paid);
  assert.equal(new URL(amazon.href).searchParams.get("tag"), "test-20");
  const ebay = shopLink("ebay", "cards");
  assert.ok(ebay.paid);
  const q = new URL(ebay.href).searchParams;
  assert.deepEqual([q.get("_nkw"), q.get("mkcid"), q.get("mkrid"), q.get("campid"), q.get("mkevt")], ["cards", "1", "711-53200-19255-0", "5338000000", "1"]);
  assert.equal(tourLink("/Miami/d662-ttd"), "https://www.viator.com/Miami/d662-ttd?pid=P00000001&mcid=42383&medium=link");
});
