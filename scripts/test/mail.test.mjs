import { test } from "node:test";
import assert from "node:assert/strict";
import { LONGEST_MAIL_LINK, mailLink, orderMail, publicAddress } from "../../src/lib/mail.ts";

const TO = "hello@example.com";
const body = (link) => decodeURIComponent(link.match(/[?&]body=([^&]*)/)[1]);

test("only a real address is ever shown", () => {
  assert.equal(publicAddress(" hello@example.com "), TO);
  assert.equal(publicAddress("maps+orders@mail.example.co.uk"), "maps+orders@mail.example.co.uk");
  for (const bad of [undefined, "", "hello", "hello@", "hello@example", "a b@example.com", "Hello <hello@example.com>", "hello@example.com?bcc=x@y.com", "a@b.com,c@d.com"]) assert.equal(publicAddress(bad), "", String(bad));
});

test("spaces and signs survive the trip into a mail app", () => {
  const link = mailLink(TO, "Tacos & music: 50% off?", ["One line", "Another + more"]);
  assert.ok(link.startsWith(`mailto:${TO}?subject=Tacos%20%26%20music%3A%2050%25%20off%3F&body=`), link);
  assert.doesNotMatch(link, /\+/);
  assert.equal(body(link), "One line\r\nAnother + more");
  assert.equal(mailLink(TO, "Hello"), `mailto:${TO}?subject=Hello`);
});

test("an order starts with what we need to know, and brings the preview along if it fits", () => {
  assert.match(body(orderMail(TO)), /^Our place: \r\nOur website: \r\n/);
  const short = "https://example.com/talking-maps/preview#abc";
  const small = orderMail(TO, { place: "Pinewood Fair", map: short });
  assert.match(small, /subject=A%20talking%20map%20for%20Pinewood%20Fair&/);
  assert.ok(body(small).includes(short));
  // A long link would be cut off halfway, and half a map opens nothing.
  const big = orderMail(TO, { place: "Pinewood Fair", map: `https://example.com/talking-maps/preview#${"x".repeat(5000)}` });
  assert.ok(big.length <= LONGEST_MAIL_LINK);
  assert.ok(body(big).includes("paste your map's link here"));
  assert.doesNotMatch(big, /xxx/);
});
