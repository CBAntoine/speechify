import { test } from "node:test";
import assert from "node:assert/strict";
import { GOOGLE, NEEDS, OPTIONAL, SCHEDULER, SETUP_IDS, TELEGRAM, VERCEL, extraItems, needHref, notConnected, setupItems, setupSummary, telegramItem, type SetupFacts, type YouTubeFacts } from "../src/lib/setup.ts";

/** The private address an outside scheduler calls (made by the server from the database's own secret). */
const ADDRESS = "https://rainmaker.example/api/cron/tick?key=k3y-made-from-the-database";

// Today's live app, roughly: Claude, ElevenLabs, a database and a password; no payments, email or scheduler.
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
  background: { state: "never", address: ADDRESS },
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

test("working while the app is closed: a free scheduler's steps, with the private address to paste", () => {
  const s = byId(LIVE).schedule;
  assert.equal(s.title, "Keep working while the app is closed");
  assert.equal(s.done, false);
  assert.equal(s.status, "Not set up yet");
  assert.equal(s.optional, true);
  assert.match(s.why, /wait until you open the app/);
  assert.match(s.why, /the daily video is made, even with the app closed/);
  assert.equal(s.steps[0].link?.href, SCHEDULER.signup);
  assert.ok(s.steps.some((x) => x.copy?.value === ADDRESS && x.copy.label === "Copy address"), "the address, with a Copy button");
  assert.ok(s.steps.every((x) => !x.text.includes("key=")), "the address is copied, never printed: it's private");
  assert.ok(s.steps.some((x) => x.text.includes(`Every to ${SCHEDULER.everyMin} minutes`)), "how often");
  assert.ok(s.steps.some((x) => /Test run/.test(x.text)), "how to check it worked");
  // No setting to add in the hosting, and no secret code: the address is all there is.
  assert.ok(!s.steps.some((x) => x.copy && /^[A-Z_]+$/.test(x.copy.value)));

  // Autopilot being off doesn't hold this up, but the steps say what mornings do meanwhile.
  assert.equal(s.steps.at(-1)?.link?.href, "/autopilot");
  assert.ok(!byId({ ...LIVE, autopilotOn: true }).schedule.steps.some((x) => x.link?.href === "/autopilot"));

  // If the host turns the scheduler away, its own pass gets it through: offered until the address carries it.
  assert.ok(s.steps.some((x) => x.link?.href === VERCEL.protection && /403 or 429/.test(x.text)));
  assert.ok(!byId({ ...LIVE, background: { state: "never", address: ADDRESS, pass: true } }).schedule.steps.some((x) => x.link?.href === VERCEL.protection));

  // No database yet means no address: that step comes first.
  assert.deepEqual(byId({ ...LIVE, storageSaved: false, background: { state: "never" } }).schedule.steps.map((x) => x.link?.href), ["/setup#storage"]);
  // Facts with nothing about the checks read as "none have arrived".
  const { background: _none, ...bare } = LIVE;
  assert.equal(byId(bare).schedule.status, "Not set up yet");
  // The host's own once-a-day schedule covers the morning run, not the emails.
  const hostOnly = byId({ ...LIVE, cron: true }).schedule;
  assert.equal(hostOnly.status, "Mornings only");
  assert.equal(hostOnly.done, false);
  assert.match(hostOnly.why, /only go out while Rainmaker is open/);
});

test("working while the app is closed: on, checking too often, stopped", () => {
  const on = byId({ ...LIVE, background: { state: "on", address: ADDRESS, last: "12 minutes ago", everyMin: 30 } }).schedule;
  assert.equal(on.done, true);
  assert.equal(on.status, "On");
  assert.deepEqual(on.steps, []);
  assert.match(on.why, /The last check came 12 minutes ago\./);
  assert.equal(byId({ ...LIVE, autopilotOn: false, background: { state: "on" } }).schedule.done, true, "done whether or not Autopilot is on");

  const often = byId({ ...LIVE, background: { state: "often", address: ADDRESS, last: "2 minutes ago", everyMin: 5 } }).schedule;
  assert.equal(often.done, false, "it works, but it would use up a free database's month");
  assert.equal(often.status, "Checking too often");
  assert.match(often.why, /about every 5 minutes/);
  assert.match(often.why, /the app stops until the next month/);
  assert.equal(often.steps.length, 1);
  assert.equal(often.steps[0].link?.href, SCHEDULER.console);
  assert.ok(often.steps[0].text.includes(`${SCHEDULER.everyMin} minutes`));

  const stopped = byId({ ...LIVE, background: { state: "stopped", address: ADDRESS, last: "3 days ago", everyMin: 30 } }).schedule;
  assert.equal(stopped.done, false);
  assert.equal(stopped.status, "Stopped");
  assert.match(stopped.why, /The last check came 3 days ago\./);
  assert.equal(stopped.steps[0].link?.href, SCHEDULER.console);
  assert.ok(stopped.steps.some((x) => x.copy?.value === ADDRESS), "the address again, in case it changed");
  assert.deepEqual(setupSummary(setupItems({ ...LIVE, background: { state: "stopped", address: ADDRESS } })).left.map((x) => x.id), ["payments", "schedule", "email"], "back on the to-do list");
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

test("Telegram alerts: make a bot, save its token, then connect the chat with a code", () => {
  const none = { places: false, redditOfficial: false, pexels: false, grok: false };
  assert.ok(!extraItems(none).some((x) => x.id === "telegram"), "left out when a page doesn't pass its facts");
  const item = extraItems({ ...none, telegram: { token: false, chat: false } }).find((x) => x.id === "telegram")!;
  assert.equal(item.optional, true);

  const fresh = telegramItem({ token: false, chat: false });
  assert.equal(fresh.done, false);
  assert.equal(fresh.status, "Not connected");
  assert.equal(fresh.steps[0].link?.href, TELEGRAM.botfather);
  assert.equal(fresh.steps[0].copy?.value, "/newbot");
  assert.ok(fresh.steps.some((s) => s.copy?.value === "TELEGRAM_BOT_TOKEN" && s.text.includes("TELEGRAM_BOT_TOKEN")), "the setting's name, copyable");
  assert.ok(fresh.steps.some((s) => s.link?.href === VERCEL.settings));
  assert.ok(fresh.steps.some((s) => s.link?.href === VERCEL.deployments), "and the app is told to pick it up");
  const last = fresh.steps[fresh.steps.length - 1];
  assert.equal(last.link?.href, TELEGRAM.connect);
  assert.match(last.text, /^Then open the Trading lab's Harness tab/);
  assert.match(last.text, /Get a code/);
  assert.ok(!fresh.steps.some((s) => s.copy?.value === "TELEGRAM_CHAT_ID"), "the chat is found with a code, not typed in");
  assert.match(fresh.why, /don't type it into a chat/);
  assert.match(fresh.why, /never shows, prints or logs it/);

  const half = telegramItem({ token: true, chat: false });
  assert.equal(half.done, false);
  assert.equal(half.status, "Token saved, chat not connected");
  assert.equal(half.steps.length, 1);
  assert.equal(half.steps[0].link?.href, TELEGRAM.connect);
  assert.ok(!half.steps.some((s) => s.copy), "nothing left to add in the hosting");

  const done = telegramItem({ token: true, chat: true });
  assert.equal(done.done, true);
  assert.equal(done.status, "Connected");
  assert.deepEqual(done.steps, []);
  assert.equal(done.action?.href, "/trading?tab=harness");
  // A chat without a token can't send anything: it isn't "connected".
  assert.equal(telegramItem({ token: false, chat: true }).done, false);
});

test("YouTube: switch on its Google service, the Google keys Gmail shares, then Connect YouTube", () => {
  const callback = "https://rainmaker.example/api/mail/google/callback";
  const none = { places: false, redditOfficial: false, pexels: false, grok: false };
  assert.ok(!extraItems(none).some((x) => x.id === "youtube"), "left out when a page doesn't pass its facts");
  const youtube = (y: YouTubeFacts) => extraItems({ ...none, youtube: y }).find((x) => x.id === "youtube")!;

  const fresh = youtube({ keys: false, connected: false, callback });
  assert.equal(fresh.status, "Posting by hand");
  assert.equal(fresh.done, false);
  assert.equal(fresh.optional, true);
  assert.equal(fresh.steps[0].link?.href, GOOGLE.youtubeApi);
  assert.match(fresh.steps[0].text, /YouTube Data API v3/);
  assert.ok(fresh.steps.some((s) => s.link?.href === GOOGLE.personalClient));
  assert.ok(fresh.steps.some((s) => s.copy?.value === callback && s.text.includes(callback)), "the exact redirect address, copyable");
  for (const name of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]) assert.ok(fresh.steps.some((s) => s.copy?.value === name), name);
  assert.ok(fresh.steps.some((s) => s.link?.href === "/faceless" && /Connect YouTube/.test(s.text)));
  // The same keys and the same return address as Gmail's steps, so the owner does the Google part once.
  const gmail = byId({ ...LIVE, gmailCallback: callback }).email;
  for (const s of gmail.steps.filter((x) => x.copy)) assert.ok(fresh.steps.some((y) => y.copy?.value === s.copy!.value), s.copy!.value);

  const keys = youtube({ keys: true, connected: false, callback });
  assert.equal(keys.status, "Not connected");
  assert.equal(keys.steps[0].link?.href, GOOGLE.youtubeApi);
  assert.ok(!keys.steps.some((s) => s.copy), "nothing to add in the hosting once the keys are in");
  assert.ok(keys.steps.some((s) => s.link?.href === "/faceless" && /Connect YouTube/.test(s.text)));

  const broken = youtube({ keys: true, connected: true, channel: "North Peak", error: "Google took back Rainmaker's access" });
  assert.equal(broken.status, "Needs reconnecting");
  assert.equal(broken.done, false);
  assert.match(broken.steps[0].text, /Google took back Rainmaker's access/);

  const done = youtube({ keys: true, connected: true, channel: "North Peak" });
  assert.equal(done.done, true);
  assert.equal(done.status, "Connected");
  assert.deepEqual(done.steps, []);
  assert.match(done.why, /North Peak/);

  // A step's link opens a page. Never the sign-in itself: the app loads linked pages ahead of time, which would start it.
  for (const item of [fresh, keys, broken]) for (const s of item.steps) assert.ok(!s.link?.href.includes("/api/"), s.text);
  assert.equal(needHref("youtube"), "/settings#advanced");
  assert.equal(notConnected("youtube"), "YouTube isn't connected yet. Settings → Advanced in Rainmaker shows how.");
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
