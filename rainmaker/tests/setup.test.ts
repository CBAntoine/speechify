import { test } from "node:test";
import assert from "node:assert/strict";
import { GOOGLE, NEEDS, OPTIONAL, SETUP_IDS, VERCEL, needHref, notConnected, randomCode, setupItems, setupSummary, type SetupFacts } from "../src/lib/setup.ts";

// Today's live app, roughly: Claude, ElevenLabs, a database and a password; no payments, email or schedule.
const LIVE: SetupFacts = {
  profile: { agencyName: "Bow Valley AI", ownerName: "Sam Rivera", email: "sam@example.com" },
  claude: true,
  elevenlabs: true,
  stripe: false,
  stripeMode: null,
  paypal: false,
  paypalMode: "sandbox",
  gmail: { keys: false, connected: false },
  cron: false,
  autopilotOn: false,
  passwordSet: true,
  storageSaved: true,
  skipped: [],
};
const byId = (f: SetupFacts) => Object.fromEntries(setupItems(f).map((i) => [i.id, i]));

test("every item, in order: what you need first, then the optional extras", () => {
  const items = setupItems(LIVE);
  assert.deepEqual(items.map((i) => i.id), [...SETUP_IDS]);
  assert.deepEqual(items.filter((i) => i.optional).map((i) => i.id), [...OPTIONAL]);
  assert.ok(items.every((i) => i.title && i.why && i.status));
});

test("what's done has no steps; what isn't says exactly what to do", () => {
  const i = byId(LIVE);
  for (const id of ["agency", "password", "storage", "claude", "voice"]) assert.equal(i[id].done, true, id);
  for (const id of ["agency", "password", "storage", "claude", "voice"]) assert.deepEqual(i[id].steps, [], id);
  for (const id of ["payments", "schedule", "email"]) assert.ok(!i[id].done && i[id].steps.length >= 3, id);
  assert.deepEqual(setupSummary(setupItems(LIVE)).left.map((x) => x.id), ["payments", "schedule", "email"]);
  assert.equal(setupSummary(setupItems(LIVE)).done, 5);
});

test("with the ElevenLabs agent doing the AI work, Claude isn't needed and ElevenLabs says what it does", () => {
  const spare = byId({ ...LIVE, claude: false, brain: "elevenlabs" });
  assert.equal(spare.claude.done, true);
  assert.equal(spare.claude.status, "Not needed");
  assert.deepEqual(spare.claude.steps, []);
  assert.match(spare.voice.why, /AI work/);
  const missing = byId({ ...LIVE, claude: false, brain: "claude" });
  assert.equal(missing.claude.done, false);
  assert.ok(missing.claude.steps.length >= 3);
  assert.doesNotMatch(missing.voice.why, /AI work/);
  const both = byId({ ...LIVE, brain: "elevenlabs" });
  assert.equal(both.claude.status, "Connected");
  assert.match(both.claude.why, /web/);
  // Picking ElevenLabs without connecting it: ElevenLabs is what's left to do.
  assert.equal(byId({ ...LIVE, elevenlabs: false, claude: false, brain: "elevenlabs" }).voice.done, false);
});

test("payments: not connected, then test mode, then live", () => {
  const none = byId(LIVE).payments;
  assert.equal(none.title, "Take payments");
  assert.equal(none.status, "Not connected");
  assert.ok(none.steps.some((s) => s.link?.href === VERCEL.stripeMarketplace));
  assert.ok(none.steps.some((s) => s.copy?.value === "4242424242424242"), "how to try it with a test card");

  const test = byId({ ...LIVE, stripe: true, stripeMode: "test" }).payments;
  assert.equal(test.title, "Take real payments");
  assert.equal(test.status, "Test mode");
  assert.equal(test.done, false, "test mode isn't done: nobody can pay for real");
  assert.ok(test.steps.some((s) => s.link?.href === VERCEL.stripeConnection && /Import Existing Stripe Account/.test(s.text)));

  const live = byId({ ...LIVE, stripe: true, stripeMode: "live" }).payments;
  assert.equal(live.done, true);
  assert.equal(live.status, "Live");
  assert.equal(byId({ ...LIVE, paypal: true, paypalMode: "live" }).payments.done, true, "live PayPal counts too");
  assert.equal(byId({ ...LIVE, paypal: true, paypalMode: "sandbox" }).payments.status, "Test mode");
});

test("the daily schedule needs Autopilot on and the secret set, and gives a code to paste", () => {
  const both = byId(LIVE).schedule;
  assert.equal(both.status, "Autopilot is off");
  assert.equal(both.steps[0].link?.href, "/autopilot");
  assert.ok(both.steps.some((s) => s.code), "a fresh code to paste");
  assert.ok(both.steps.some((s) => s.copy?.value === "CRON_SECRET"), "the exact name, with a Copy button");
  const onlyCron = byId({ ...LIVE, autopilotOn: true }).schedule;
  assert.equal(onlyCron.status, "Not scheduled yet");
  assert.ok(!onlyCron.steps.some((s) => s.link?.href === "/autopilot"));
  const onlyOn = byId({ ...LIVE, cron: true }).schedule;
  assert.deepEqual(onlyOn.steps.map((s) => s.link?.href), ["/autopilot"]);
  assert.equal(byId({ ...LIVE, cron: true, autopilotOn: true }).schedule.done, true);
});

test("the agency's details count as done only when they're really filled in", () => {
  const blank = { ...LIVE, profile: { agencyName: "Your Agency", ownerName: "", email: "" } };
  assert.equal(byId(blank).agency.done, false);
  assert.equal(byId({ ...LIVE, profile: { ...LIVE.profile, agencyName: "Your Agency" } }).agency.done, false, "the default name doesn't count");
  assert.equal(byId({ ...LIVE, profile: { ...LIVE.profile, email: " " } }).agency.done, false);
  assert.equal(byId(blank).agency.action?.href, "/settings");
});

test("optional items can be skipped; required ones can't", () => {
  const f = { ...LIVE, skipped: ["email", "payments", "nonsense"] };
  const items = setupItems(f);
  const i = Object.fromEntries(items.map((x) => [x.id, x]));
  assert.equal(i.email.skipped, true);
  assert.equal(i.payments.skipped, false, "payments is required: a skip is ignored");
  assert.deepEqual(setupSummary(items).left.map((x) => x.id), ["payments", "schedule"]);
  assert.equal(byId({ ...LIVE, gmail: { keys: true, connected: true }, skipped: ["email"] }).email.skipped, false, "a done item isn't skipped");
});

test("the Vercel links ask which team and app, like Vercel's own docs do", () => {
  assert.equal(decodeURIComponent(new URL(VERCEL.settings).searchParams.get("to")!), "/[team]/[project]/settings/environment-variables");
  assert.equal(decodeURIComponent(new URL(VERCEL.deployments).searchParams.get("to")!), "/[team]/[project]/deployments");
  for (const href of Object.values(VERCEL)) assert.match(href, /^https:\/\/vercel\.com\//);
});

test("Gmail: the Google steps first, then Connect Gmail, then reconnecting if Google stops it", () => {
  const callback = "https://rainmaker.example/api/mail/google/callback";
  const fresh = byId({ ...LIVE, gmailCallback: callback }).email;
  assert.equal(fresh.status, "Using your email app");
  assert.ok(fresh.steps.some((s) => s.link?.href === GOOGLE.gmailApi));
  assert.ok(fresh.steps.some((s) => s.link?.href === GOOGLE.personalClient));
  assert.ok(fresh.steps.some((s) => s.copy?.value === callback && s.text.includes(callback)), "the exact redirect address, copyable");
  for (const name of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]) assert.ok(fresh.steps.some((s) => s.copy?.value === name), name);
  assert.equal(fresh.steps.at(-1)?.link?.href, "/email");

  const keys = byId({ ...LIVE, gmail: { keys: true, connected: false } }).email;
  assert.equal(keys.status, "Not connected");
  assert.equal(keys.steps.length, 1);
  assert.match(keys.steps[0].text, /Connect Gmail/);

  const broken = byId({ ...LIVE, gmail: { keys: true, connected: true, error: "Google took back Rainmaker's access" } }).email;
  assert.equal(broken.done, false);
  assert.equal(broken.status, "Needs reconnecting");
  assert.match(broken.steps[0].text, /took back/);

  const done = byId({ ...LIVE, gmail: { keys: true, connected: true } }).email;
  assert.equal(done.done, true);
  assert.deepEqual(done.steps, []);
  assert.equal(done.action?.href, "/email");
});

test("plain messages for the rest of the app point to where it's fixed", () => {
  assert.equal(notConnected("elevenlabs"), "ElevenLabs isn't connected yet. Setup in Rainmaker shows how.");
  assert.equal(notConnected("payments"), "Card payments aren't connected yet. Setup in Rainmaker shows how.");
  assert.equal(notConnected("claude", "Asking for changes"), "Asking for changes needs Claude, which isn't connected yet. Setup in Rainmaker shows how.");
  assert.equal(notConnected("reddit"), "Reddit's official access isn't connected yet. Settings → Advanced in Rainmaker shows how.");
  assert.equal(needHref("elevenlabs"), "/setup#voice");
  assert.equal(needHref("places"), "/settings#advanced");
  for (const n of Object.keys(NEEDS) as (keyof typeof NEEDS)[]) assert.doesNotMatch(notConnected(n), /[A-Z]{3,}_[A-Z]/, n);
});

test("the schedule's secret code is long, random-looking hex", () => {
  const code = randomCode(new Uint8Array([0, 1, 15, 16, 255, 128]));
  assert.equal(code, "00010f10ff80");
  assert.match(randomCode(crypto.getRandomValues(new Uint8Array(24))), /^[0-9a-f]{48}$/);
});
