import { test } from "node:test";
import assert from "node:assert/strict";
import { isPublicPath, makeSession, signedOutHome, verifySession } from "../src/lib/auth.ts";

test("the storefront, demos, webhooks and cron are public", () => {
  for (const p of ["/store", "/store/launch", "/store/thanks", "/demo/abc123def456", "/api/store/checkout", "/api/store/voice", "/api/store/lead", "/api/payments/stripe/webhook", "/api/payments/paypal/webhook", "/api/cron/autopilot", "/robots.txt", "/login", "/api/version", "/vendor/three-r128/three.min.js", "/vendor/fonts-1/inter-latin.woff2"]) {
    assert.equal(isPublicPath(p), true, p);
  }
});

test("the CRM and its APIs stay behind the sign-in", () => {
  for (const p of ["/", "/pipeline", "/sales", "/sell", "/autopilot", "/settings", "/storefront", "/stores", "/api/orders", "/api/orders/ord_1", "/api/payments/setup", "/api/leads", "/api/assets/asset_1", "/api/elevenlabs/agent", "/api/ads/generate", "/api/autopilot", "/api/storex", "/demo", "/api/copilot/tool", "/api/copilot/session", "/api/copilot/state", "/api/copilot/agent", "/hq", "/api/world", "/api/versions", "/vendor"]) {
    assert.equal(isPublicPath(p), false, p);
  }
});

test("sessions verify with the right password only", async () => {
  const { value } = await makeSession("hunter2", 1);
  assert.equal(await verifySession(value, "hunter2"), true);
  assert.equal(await verifySession(value, "other"), false);
  assert.equal(await verifySession(undefined, "hunter2"), false);
  assert.equal(await verifySession("1.abc", "hunter2"), false);
});

test("signed out, customers land on the store and the owner on the sign-in screen", () => {
  assert.equal(signedOutHome({ ownerDevice: false, fromApp: false }), "/store", "a customer opening the main address");
  assert.equal(signedOutHome({ ownerDevice: true, fromApp: false }), "/login", "the owner's phone after its sign-in lapsed");
  assert.equal(signedOutHome({ ownerDevice: false, fromApp: true }), "/login", "the installed app, even on a phone that never signed in");
  assert.equal(signedOutHome({ ownerDevice: true, fromApp: true }), "/login");
});
