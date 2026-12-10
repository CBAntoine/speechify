import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "test-secret-for-north-pole-calling";

const { callsLeft, encodePass, newPass, readPass, recordConnected, refundDroppedCall } = await import("../src/lib/server/pass.ts");
const { isCheckoutSessionId } = await import("../src/lib/server/stripe.ts");

test("a pass round-trips through its signed cookie and rejects tampering", () => {
  const pass = newPass({ sid: "cs_test_abc1234567", pi: "pi_123", plan: "family" });
  assert.equal(pass.calls, 3);
  const token = encodePass(pass);
  assert.deepEqual(readPass(token), pass);

  const [body, mac] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ ...pass, calls: 99 })).toString("base64url");
  assert.equal(readPass(`${forged}.${mac}`), null);
  assert.equal(readPass(`${body}.x${mac.slice(1)}`), null);
  assert.equal(readPass(undefined), null);
});

test("expired passes are ignored", () => {
  const pass = newPass({ sid: "test", plan: "single", days: 1 }, Date.now() - 2 * 86_400_000);
  assert.equal(readPass(encodePass(pass)), null);
});

test("a call counts once when it connects, even if pinged twice", () => {
  let pass = newPass({ sid: "test", plan: "family" });
  pass = recordConnected(pass, "conv_1", 0);
  assert.equal(pass.used, 1);
  assert.equal(recordConnected(pass, "conv_1", 0), pass);
  pass = recordConnected(pass, "conv_2", 0);
  assert.equal(pass.used, 2);
  assert.equal(callsLeft(pass), 1);
});

test("usage recorded in Stripe wins over a stale cookie", () => {
  const stale = newPass({ sid: "cs_test_abc1234567", pi: "pi_1", plan: "family", used: 0 });
  const next = recordConnected(stale, "conv_9", 2);
  assert.equal(next.used, 3);
  assert.equal(callsLeft(next), 0);
});

test("a dropped call is refunded once, only soon after it connected", () => {
  const t0 = 1_000_000;
  let pass = recordConnected(newPass({ sid: "test", plan: "single" }, t0), "conv_a", 0, t0);
  assert.equal(callsLeft(pass), 0);

  // Too late: two minutes in.
  assert.equal(refundDroppedCall(pass, "conv_a", t0 + 120_000).refunded, false);
  // Wrong conversation.
  assert.equal(refundDroppedCall(pass, "conv_b", t0 + 10_000).refunded, false);

  const r = refundDroppedCall(pass, "conv_a", t0 + 30_000);
  assert.equal(r.refunded, true);
  pass = r.pass;
  assert.equal(callsLeft(pass), 1);

  // Second drop on the same pass is not refunded.
  pass = recordConnected(pass, "conv_c", 0, t0 + 60_000);
  assert.equal(refundDroppedCall(pass, "conv_c", t0 + 70_000).refunded, false);
});

test("only real-looking Checkout session ids are accepted", () => {
  assert.equal(isCheckoutSessionId("cs_test_a1B2c3D4e5F6g7"), true);
  assert.equal(isCheckoutSessionId("cs_live_a1B2c3D4e5F6g7"), true);
  assert.equal(isCheckoutSessionId("cs_test_../../etc"), false);
  assert.equal(isCheckoutSessionId("pi_123"), false);
  assert.equal(isCheckoutSessionId(undefined), false);
});
