import { test } from "node:test";
import assert from "node:assert/strict";
import { accountFacts } from "../src/lib/payments/encode.ts";
import { GOOGLE, NEEDS, OPTIONAL, SCHEDULER, SETUP_IDS, TELEGRAM, TIINGO, VERCEL, alpacaItem, extraItems, needHref, notConnected, setupItems, setupSummary, stepProgress, telegramItem, tiingoItem, type SetupFacts, type SetupItem, type SetupStep, type YouTubeFacts } from "../src/lib/setup.ts";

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
/** The steps still to do: not ticked, and not a note or a warning. */
const left = (steps: SetupStep[]) => steps.filter((s) => !s.kind && !s.done);
/** A done item's steps are every one ticked; one that isn't done has a step left. */
const consistent = (i: Pick<SetupItem, "id" | "done" | "steps">) => {
  if (i.done) assert.deepEqual(left(i.steps), [], `${i.id}: done, so every step is ticked`);
  else assert.ok(left(i.steps).length > 0, `${i.id}: not done, so a step is left`);
};

test("every item, in order: what you need first, then the optional extras", () => {
  const items = setupItems(LIVE);
  assert.deepEqual(items.map((i) => i.id), [...SETUP_IDS]);
  assert.deepEqual(items.filter((i) => i.optional).map((i) => i.id), [...OPTIONAL]);
  assert.ok(items.every((i) => i.title && i.why && i.status));
});

test("what's done keeps its steps, each ticked; what isn't says exactly what to do", () => {
  const i = byId(LIVE);
  for (const id of ["agency", "password", "storage", "claude", "voice"]) assert.equal(i[id].done, true, id);
  for (const id of ["agency", "password", "storage", "claude", "voice"]) assert.ok(i[id].steps.length > 0 && left(i[id].steps).length === 0, id);
  for (const id of ["payments", "schedule", "email"]) assert.ok(!i[id].done && left(i[id].steps).length >= 3, id);
  for (const x of setupItems(LIVE)) consistent(x);
  // A saved setting says so, and the redeploy after it says the app is using it.
  const pw = i.password.steps;
  assert.equal(pw.find((s) => s.copy?.value === "APP_PASSWORD")?.seen, "APP_PASSWORD is saved.");
  assert.match(pw.at(-1)!.text, /^Redeploy/);
  assert.equal(pw.at(-1)!.seen, "The app asks for it now.");
  // Nothing is ticked before it's seen.
  const bare = byId({ ...LIVE, passwordSet: false, claude: false, elevenlabs: false, storageSaved: false });
  for (const id of ["password", "claude", "voice", "storage"]) assert.ok(bare[id].steps.every((s) => !s.done && !s.seen), id);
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

test("payments: the steps tick as Stripe's test keys, a test purchase, the live keys and Stripe's own answer arrive", () => {
  const ticks = (f: Partial<SetupFacts>) => byId({ ...LIVE, ...f }).payments.steps.map((s) => Boolean(s.done));
  // Not connected: trying it in test mode is all there is, and nothing is ticked.
  assert.deepEqual(ticks({}), [false, false, false, false]);
  // Test keys in: the test steps tick, the purchase waits for one, and going live follows.
  const test = byId({ ...LIVE, stripe: true, stripeMode: "test" }).payments;
  assert.deepEqual(ticks({ stripe: true, stripeMode: "test" }), [true, true, true, false, false, false, false, false]);
  assert.equal(test.steps[2].seen, "The app is using Stripe's test keys.");
  assert.match(test.steps[4].text, /^Create your Stripe account/);
  assert.equal(test.steps[4].seen, undefined, "a test key says nothing about the live account");
  const tried = byId({ ...LIVE, stripe: true, stripeMode: "test", testSale: "Website Guide" }).payments;
  assert.equal(tried.steps[3].done, true);
  assert.equal(tried.steps[3].seen, "Your test purchase of Website Guide went through.");
  assert.deepEqual(stepProgress(tried.steps), { done: 4, total: 8 });
  consistent(tried);

  // Live keys: only going live is shown. Before Stripe has been asked, the account's step waits and Live stands.
  const fresh = byId({ ...LIVE, stripe: true, stripeMode: "live" }).payments;
  assert.equal(fresh.steps.length, 4);
  assert.deepEqual(ticks({ stripe: true, stripeMode: "live" }), [false, true, true, false]);
  assert.equal(fresh.steps[2].seen, "The app is using your live Stripe keys.");

  // Stripe says the account is active, and its updates are connected: everything ticks.
  const all = byId({ ...LIVE, stripe: true, stripeMode: "live", stripeAccount: { charges: true, payouts: true }, stripeUpdates: true }).payments;
  assert.equal(all.done, true);
  consistent(all);
  assert.equal(all.steps[0].seen, "Stripe says the account is active: it takes cards and pays out to your bank.");
  assert.equal(all.steps[3].seen, "Stripe sends its updates to Rainmaker.");

  // Stripe says it isn't activated: not live yet, whatever the keys say, and the step says what Stripe wants.
  const waiting = byId({ ...LIVE, stripe: true, stripeMode: "live", stripeAccount: { charges: false, payouts: false, needs: ["your bank account for payouts", "your business details"] } }).payments;
  assert.equal(waiting.done, false);
  assert.equal(waiting.status, "Not activated yet");
  assert.match(waiting.why, /can't charge cards yet/);
  assert.equal(waiting.steps[0].done, false);
  assert.equal(waiting.steps[0].seen, "Stripe still needs your bank account for payouts and your business details.");
  consistent(waiting);
  assert.deepEqual(setupSummary(setupItems({ ...LIVE, stripe: true, stripeMode: "live", stripeAccount: { charges: false, payouts: false } })).left.map((x) => x.id), ["payments", "schedule", "email"]);
  // Cards work but the money can't reach the bank yet.
  const unpaid = byId({ ...LIVE, stripe: true, stripeMode: "live", stripeAccount: { charges: true, payouts: false } }).payments;
  assert.equal(unpaid.done, false);
  assert.match(unpaid.why, /can't send the money to your bank/);
  assert.equal(unpaid.steps[0].seen, "Stripe takes cards on it, but can't pay out to your bank yet.");
  // Stripe couldn't be asked: that doesn't hold Live back, and the step says so.
  const unknown = byId({ ...LIVE, stripe: true, stripeMode: "live", stripeAccount: { error: "it didn't answer." } }).payments;
  assert.equal(unknown.done, true);
  assert.equal(unknown.steps[0].done, false);
  assert.equal(unknown.steps[0].seen, "Rainmaker couldn't check the account with Stripe just now: it didn't answer.");
  // An answer kept from a live key is ignored with a test key in.
  assert.equal(byId({ ...LIVE, stripe: true, stripeMode: "test", stripeAccount: { charges: true, payouts: true } }).payments.steps[4].done, false);
  // Connecting Stripe's updates by itself failed: the last step says why and where to try again.
  const failed = byId({ ...LIVE, stripe: true, stripeMode: "live", stripeUpdates: false, stripeUpdatesError: "Stripe didn't finish connecting." }).payments;
  assert.equal(failed.steps[3].done, false);
  assert.equal(failed.steps[3].seen, "Rainmaker couldn't connect them by itself: Stripe didn't finish connecting. Store & pricing can try again.");

  // PayPal: live has nothing left to show; its sandbox alone leaves going live with Stripe.
  assert.deepEqual(byId({ ...LIVE, paypal: true, paypalMode: "live" }).payments.steps, []);
  assert.match(byId({ ...LIVE, paypal: true, paypalMode: "sandbox" }).payments.steps[0].text, /^Create your Stripe account/);
});

test("Stripe's account answer, in the owner's words", () => {
  assert.deepEqual(accountFacts({ charges_enabled: true, payouts_enabled: true, requirements: { currently_due: [], past_due: [] } }), { charges: true, payouts: true });
  assert.deepEqual(
    accountFacts({ charges_enabled: false, payouts_enabled: false, requirements: { currently_due: ["external_account", "business_profile.url", "business_profile.mcc", "individual.dob.day", "tos_acceptance.date", "something_new"], disabled_reason: "requirements.past_due" } }),
    { charges: false, payouts: false, needs: ["your bank account for payouts", "your business details", "your personal details", "your OK on its terms", "a few more details"] }
  );
  assert.equal(accountFacts({ charges_enabled: false, payouts_enabled: false, requirements: { disabled_reason: "under_review" } }).hold, "Stripe is reviewing the account.");
  assert.equal(accountFacts({ charges_enabled: false, payouts_enabled: false, requirements: { disabled_reason: "rejected.fraud" } }).hold, "Stripe turned the account down: its dashboard says why.");
  assert.match(accountFacts({}).error!, /didn't say/, "an answer without the two answers isn't read as a no");
  assert.match(accountFacts({ charges_enabled: "yes", payouts_enabled: true }).error!, /didn't say/);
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
  consistent(on);
  assert.equal(on.steps.length, 5, "the setting-up steps, each ticked; no notes about what's off");
  assert.equal(on.steps.at(-1)!.seen, "Checks are arriving about every 30 minutes. The last came 12 minutes ago.");
  assert.match(on.why, /The last check came 12 minutes ago\./);
  assert.equal(byId({ ...LIVE, autopilotOn: false, background: { state: "on" } }).schedule.done, true, "done whether or not Autopilot is on");

  const often = byId({ ...LIVE, background: { state: "often", address: ADDRESS, last: "2 minutes ago", everyMin: 5 } }).schedule;
  assert.equal(often.done, false, "it works, but it would use up a free database's month");
  assert.equal(often.status, "Checking too often");
  assert.match(often.why, /about every 5 minutes/);
  assert.match(often.why, /the app stops until the next month/);
  consistent(often);
  assert.deepEqual(often.steps.map((x) => Boolean(x.done)), [true, true, false], "the account and the job are there: only how often is left");
  const fix = left(often.steps)[0];
  assert.equal(fix.link?.href, SCHEDULER.console);
  assert.ok(fix.text.includes(`${SCHEDULER.everyMin} minutes`));
  assert.equal(fix.seen, "They come about every 5 minutes now.");

  const stopped = byId({ ...LIVE, background: { state: "stopped", address: ADDRESS, last: "3 days ago", everyMin: 30 } }).schedule;
  assert.equal(stopped.done, false);
  assert.equal(stopped.status, "Stopped");
  assert.match(stopped.why, /The last check came 3 days ago\./);
  consistent(stopped);
  assert.equal(stopped.steps[0].done, true, "the account was there: checks came from it");
  assert.equal(left(stopped.steps)[0].link?.href, SCHEDULER.console);
  assert.equal(left(stopped.steps)[0].seen, "Checks have stopped arriving: the last came 3 days ago.");
  assert.ok(stopped.steps.some((x) => x.copy?.value === ADDRESS), "the address again, in case it changed");
  assert.deepEqual(setupSummary(setupItems({ ...LIVE, background: { state: "stopped", address: ADDRESS } })).left.map((x) => x.id), ["payments", "schedule", "email"], "back on the to-do list");
});

test("the agency's details count as done only when they're really filled in", () => {
  const blank = { ...LIVE, profile: { agencyName: "Your Agency", ownerName: "", email: "" } };
  assert.equal(byId(blank).agency.done, false);
  assert.equal(byId({ ...LIVE, profile: { ...LIVE.profile, agencyName: "Your Agency" } }).agency.done, false, "the default name doesn't count");
  assert.equal(byId({ ...LIVE, profile: { ...LIVE.profile, email: " " } }).agency.done, false);
  assert.equal(byId(blank).agency.action?.href, "/settings");
  // What's saved, or what's still missing when part of it is filled in.
  assert.equal(byId(LIVE).agency.steps[0].seen, "Bow Valley AI, Sam Rivera, sam@example.com.");
  assert.equal(byId(blank).agency.steps[0].seen, undefined, "nothing filled in: the step says it all");
  assert.equal(byId({ ...LIVE, profile: { ...LIVE.profile, email: " " } }).agency.steps[0].seen, "Still missing: your email.");
  assert.equal(byId({ ...LIVE, profile: { agencyName: "Your Agency", ownerName: "", email: "sam@example.com" } }).agency.steps[0].seen, "Still missing: your agency's name and your name.");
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
  // The Google keys are in, so making them is ticked; switching on the Gmail API is seen once Gmail answers.
  assert.ok(keys.steps.filter((s) => s.copy).every((s) => s.done), "the key steps are ticked");
  assert.equal(keys.steps.find((s) => s.copy?.value === "GOOGLE_CLIENT_SECRET")?.seen, "GOOGLE_CLIENT_SECRET is saved.");
  assert.equal(left(keys.steps).length, 2);
  assert.match(left(keys.steps)[0].text, /Gmail API/);
  assert.match(left(keys.steps)[1].text, /Connect Gmail/);

  const broken = byId({ ...LIVE, gmail: { keys: true, connected: true, error: "Google took back Rainmaker's access" } }).email;
  assert.equal(broken.done, false);
  assert.equal(broken.status, "Needs reconnecting");
  assert.equal(broken.steps[0].kind, "warning");
  assert.match(broken.steps[0].text, /took back/);
  assert.equal(left(broken.steps).length, 1, "only connecting again is left");
  assert.match(left(broken.steps)[0].text, /Connect Gmail/);

  const done = byId({ ...LIVE, gmail: { keys: true, connected: true, address: "sam@gmail.com" } }).email;
  assert.equal(done.done, true);
  consistent(done);
  assert.equal(done.steps.at(-1)!.seen, "Connected to sam@gmail.com.");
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
  assert.equal(left(half.steps).length, 1);
  assert.equal(left(half.steps)[0].link?.href, TELEGRAM.connect);
  assert.doesNotMatch(left(half.steps)[0].text, /^Then/);
  assert.ok(!half.steps.some((s) => s.copy && !s.done), "nothing left to add in the hosting");
  assert.equal(half.steps.find((s) => s.copy?.value === "TELEGRAM_BOT_TOKEN")?.seen, "TELEGRAM_BOT_TOKEN is saved.");

  const done = telegramItem({ token: true, chat: true, name: "Sam" });
  assert.equal(done.done, true);
  assert.equal(done.status, "Connected");
  consistent(done);
  assert.equal(done.steps.at(-1)!.seen, "Connected to Sam.");
  assert.equal(telegramItem({ token: true, chat: true, fromSettings: true }).steps.at(-1)!.seen, "The chat is set in your hosting's settings.");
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
  assert.ok(!keys.steps.some((s) => s.copy && !s.done), "nothing to add in the hosting once the keys are in");
  assert.deepEqual(left(keys.steps).map((s) => s.link?.href), [GOOGLE.youtubeApi, "/faceless"]);
  assert.ok(keys.steps.some((s) => s.link?.href === "/faceless" && /Connect YouTube/.test(s.text)));

  const broken = youtube({ keys: true, connected: true, channel: "North Peak", error: "Google took back Rainmaker's access" });
  assert.equal(broken.status, "Needs reconnecting");
  assert.equal(broken.done, false);
  assert.match(broken.steps[0].text, /Google took back Rainmaker's access/);

  const done = youtube({ keys: true, connected: true, channel: "North Peak" });
  assert.equal(done.done, true);
  assert.equal(done.status, "Connected");
  consistent(done);
  assert.equal(done.steps.find((s) => s.link?.href === "/faceless")?.seen, "Connected to North Peak.");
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

test("Tiingo: the steps tick once its token is saved, say when Tiingo answered, and untick if Tiingo turns it away", () => {
  const none = tiingoItem({ ready: false });
  assert.equal(none.done, false);
  assert.ok(none.steps.every((s) => !s.done && !s.seen));
  assert.equal(none.steps[0].link?.href, TIINGO.home);

  // Saved, not asked yet: every step ticks, and nothing is claimed about Tiingo.
  const saved = tiingoItem({ ready: true });
  assert.equal(saved.done, true);
  consistent(saved);
  assert.ok(!saved.steps.some((s) => s.seen?.includes("Tiingo answered")));
  assert.equal(saved.steps.find((s) => s.copy?.value === "TIINGO_API_KEY")?.seen, "TIINGO_API_KEY is saved.");

  // Tiingo answered with it.
  const ok = tiingoItem({ ready: true, check: { ok: true, when: "5 minutes ago" } });
  consistent(ok);
  assert.equal(ok.steps.find((s) => s.link?.href === TIINGO.token)?.seen, "Tiingo answered with your token 5 minutes ago.");

  // Tiingo turned it away: nothing is ticked, the warning comes first with Tiingo's own words, and it's not done.
  // The steps are the fix (a fresh copy in place of the old one), not making an account.
  const no = tiingoItem({ ready: true, check: { ok: false, when: "2 minutes ago", text: "Invalid token." } });
  assert.equal(no.done, false);
  assert.equal(no.status, "Token turned away");
  assert.equal(no.steps[0].kind, "warning");
  assert.equal(no.steps[0].text, "Tiingo turned the saved token away 2 minutes ago, saying “Invalid token.” Put a fresh copy of it in place of the old one:");
  assert.deepEqual(no.steps.slice(1).map((s) => s.link?.href), [TIINGO.token, VERCEL.settings, VERCEL.deployments]);
  assert.match(no.steps[2].text, /tap TIINGO_API_KEY, then Edit\. Paste the token in place of the old value/);
  assert.ok(!no.steps.some((s) => s.link?.href === TIINGO.home));
  assert.ok(no.steps.every((s) => !s.done));
  consistent(no);
  // Tiingo's words without a full stop get ours; no words at all, just the full stop.
  assert.match(tiingoItem({ ready: true, check: { ok: false, when: "just now", text: "Token expired" } }).steps[0].text, /, saying “Token expired”\. Put a fresh copy/);
  assert.match(tiingoItem({ ready: true, check: { ok: false, when: "just now" } }).steps[0].text, /^Tiingo turned the saved token away just now\. Put a fresh copy/);
  assert.equal(no.action, undefined);
  // A check without a key (deleted since) doesn't count.
  assert.equal(tiingoItem({ ready: false, check: { ok: true, when: "a day ago" } }).done, false);
});

test("Alpaca: a paper account's keys tick every step; a real-money account's tick none", () => {
  const paper = alpacaItem({ ready: true, live: false });
  assert.equal(paper.done, true);
  consistent(paper);
  assert.ok(paper.steps.some((s) => s.seen === "They're a paper account's keys, so no real money can be touched."));
  const live = alpacaItem({ ready: true, live: true });
  assert.equal(live.done, false);
  assert.equal(live.steps[0].kind, "warning");
  assert.ok(live.steps.every((s) => !s.done && !s.seen));
  consistent(live);
  consistent(alpacaItem({ ready: false, live: false }));
});

test("progress counts steps only, and every item agrees with its own steps", () => {
  assert.deepEqual(stepProgress([{ text: "a", done: true }, { text: "b" }, { text: "note", kind: "note" }, { text: "uh oh", kind: "warning" }]), { done: 1, total: 2 });
  const facts: SetupFacts[] = [
    LIVE,
    { ...LIVE, passwordSet: false, storageSaved: false, claude: false, elevenlabs: false, profile: { agencyName: "", ownerName: "", email: "" } },
    { ...LIVE, stripe: true, stripeMode: "test", testSale: "Website Guide", gmail: { keys: true, connected: false } },
    { ...LIVE, stripe: true, stripeMode: "live", stripeAccount: { charges: true, payouts: true }, stripeUpdates: true, gmail: { keys: true, connected: true }, background: { state: "on", address: ADDRESS, last: "1 minute ago" } },
    { ...LIVE, claudeDown: "credits" },
    { ...LIVE, background: { state: "often", address: ADDRESS, everyMin: 5 } },
    { ...LIVE, background: { state: "stopped", address: ADDRESS, last: "2 days ago" } },
  ];
  for (const f of facts) for (const x of setupItems(f)) consistent(x);
  const none = { places: false, redditOfficial: false, pexels: false, grok: false, firecrawl: false };
  const all = { places: true, redditOfficial: true, pexels: true, grok: true, firecrawl: true };
  for (const x of [...extraItems(none), ...extraItems(all)]) consistent(x);
  // Notes and warnings are never ticked.
  for (const f of facts) for (const x of setupItems(f)) for (const s of x.steps) if (s.kind) assert.ok(!s.done, s.text);
});
