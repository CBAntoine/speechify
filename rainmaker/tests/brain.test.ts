import { test } from "node:test";
import assert from "node:assert/strict";
import Anthropic from "@anthropic-ai/sdk";
import { RETRY_MS, brainFactsOf, brainOf, canCover, coveringFor, firstTry, statusOf, type BrainFacts } from "../src/lib/brain-words.ts";
import {
  CLAUDE_BLOCKS,
  ClaudeBlockedError,
  blockOf,
  blockedClause,
  blockedFix,
  blockedHelp,
  blockedLabel,
  blockedLink,
  blockedSentence,
  blocksEverything,
  takeoverNote,
} from "../src/lib/claude/blocked.ts";
import { setupItems, setupSummary, type SetupFacts } from "../src/lib/setup.ts";

// What the API sent when the owner's Claude account ran out of credits.
const NO_CREDITS = {
  type: "error",
  error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits." },
  request_id: "req_011CZtest",
};

/** The parts of an SDK error that blockOf reads, the way lib/claude/client.ts passes them. */
const parts = (e: InstanceType<typeof Anthropic.APIError>) => ({ status: e.status, type: e.type, code: e.errorCode, message: e.apiMessage });
const sdkError = (status: number, body: object) => Anthropic.APIError.generate(status, body, undefined, new Headers());

test("the out-of-credits reply is recognised, from the SDK's own error object", () => {
  const err = sdkError(400, NO_CREDITS);
  assert.ok(err instanceof Anthropic.BadRequestError);
  assert.equal(blockOf(parts(err)), "credits");
  // The raw text that used to reach the screen.
  assert.match(err.message, /^400 \{"type":"error"/);
});

test("billing, spending limits and refused keys are blocks; they go by code, type and status", () => {
  assert.equal(blockOf(parts(sdkError(402, { type: "error", error: { type: "billing_error", message: "Payment required." } }))), "billing");
  assert.equal(blockOf({ type: "billing_error" }), "billing");
  assert.equal(blockOf(parts(sdkError(429, { type: "error", error: { type: "rate_limit_error", message: "Spend limit.", details: { error_code: "enforced_spend_limit_reached" } } }))), "limit");
  assert.equal(blockOf({ status: 429, code: "contract_spend_limit_reached" }), "limit");
  assert.equal(blockOf({ status: 402, code: "linked_organization_spend_limit_reached" }), "billing");
  assert.equal(blockOf(parts(sdkError(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }))), "key");
  assert.equal(blockOf(parts(sdkError(403, { type: "error", error: { type: "permission_error", message: "Not allowed." } }))), "access");
  // A limit the account set itself has no code either.
  assert.equal(blockOf({ status: 400, type: "invalid_request_error", message: "You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC." }), "limit");
});

test("an error in the middle of a stream has no status: its type still says what it is", () => {
  const streamed = new Anthropic.APIError(undefined, { type: "error", error: { type: "billing_error", message: "Out of credits." } }, undefined, new Headers());
  assert.equal(streamed.status, undefined);
  assert.equal(blockOf(parts(streamed)), "billing");
  const overloaded = new Anthropic.APIError(undefined, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }, undefined, new Headers());
  assert.equal(blockOf(parts(overloaded)), undefined);
});

test("a request that failed for its own reasons, or a busy moment, is not a block", () => {
  assert.equal(blockOf(parts(sdkError(400, { type: "error", error: { type: "invalid_request_error", message: "max_tokens: 99999 > 64000, which is the maximum allowed" } }))), undefined);
  assert.equal(blockOf(parts(sdkError(429, { type: "error", error: { type: "rate_limit_error", message: "Rate limited." } }))), undefined);
  assert.equal(blockOf({ status: 429, code: "ramp_limit_exceeded" }), undefined);
  assert.equal(blockOf(parts(sdkError(529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }))), undefined);
  assert.equal(blockOf(parts(sdkError(500, { type: "error", error: { type: "api_error", message: "Internal server error" } }))), undefined);
  assert.equal(blockOf(parts(sdkError(404, { type: "error", error: { type: "not_found_error", message: "model: nope" } }))), undefined);
  // A paused account is Anthropic's decision, not something to route around.
  assert.equal(blockOf({ status: 400, type: "invalid_request_error", code: "organization_on_hold", message: "On hold." }), undefined);
  // The words alone don't count without the kind of error they come with.
  assert.equal(blockOf({ status: 500, message: "credit balance" }), undefined);
  assert.equal(blockOf({}), undefined);
});

test("every block has plain words, and none of them is the API's raw reply", () => {
  for (const why of CLAUDE_BLOCKS) {
    const all = [blockedSentence(why), blockedClause(why), blockedLabel(why), blockedFix(why), blockedHelp(why), takeoverNote(why), blockedLink(why).label];
    for (const text of all) {
      assert.ok(text.length > 5, `${why}: ${text}`);
      assert.doesNotMatch(text, /[{}]|request_id|invalid_request|_error|\b4\d\d\b|API/, `${why}: ${text}`);
    }
    assert.match(blockedSentence(why), /\.$/);
    assert.doesNotMatch(blockedClause(why), /\.$/, "a clause opens a longer sentence");
    assert.match(blockedHelp(why), /ElevenLabs agent/, "says the other way out");
    assert.match(takeoverNote(why), /your ElevenLabs agent is taking over\.$/);
    assert.match(blockedLink(why).href, /^(https:\/\/platform\.claude\.com\/|\/setup#claude$)/);
    assert.equal(new ClaudeBlockedError(why).why, why);
    assert.equal(new ClaudeBlockedError(why).message, blockedHelp(why));
  }
  assert.equal(blockedHelp("credits"), "Claude is out of credits. Add credits in the Claude Console, under Billing, or let your ElevenLabs agent do the AI work in Settings.");
  assert.equal(takeoverNote("credits"), "Claude is out of credits, so your ElevenLabs agent is taking over.");
  // A key that can't do one kind of job isn't remembered as "Claude is down".
  assert.deepEqual(CLAUDE_BLOCKS.filter((w) => !blocksEverything(w)), ["access"]);
});

const NOW = Date.parse("2026-12-05T15:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const BASE: BrainFacts = { use: "claude", claude: true, elevenlabs: true, backup: true };
const down = (checkedMsAgo = 0, why: "credits" | "key" = "credits") => ({ why, since: ago(3_600_000), checkedAt: ago(checkedMsAgo) });

test("Claude does the work while it can", () => {
  assert.equal(brainOf(BASE), "claude");
  assert.equal(firstTry(BASE, NOW), "claude");
  assert.equal(coveringFor(BASE), undefined);
  const s = statusOf(BASE);
  assert.deepEqual([s.brain, s.writes, s.research, s.covering, s.down, s.backup], ["claude", true, true, false, undefined, true]);
});

test("out of credits: the ElevenLabs agent does the work, and Claude's web research is off", () => {
  const f = { ...BASE, down: down() };
  assert.equal(canCover(f), true);
  assert.equal(coveringFor(f), "credits");
  assert.equal(brainOf(f), "elevenlabs");
  const s = statusOf(f);
  assert.deepEqual([s.use, s.brain, s.writes, s.research, s.covering], ["claude", "elevenlabs", true, false, true]);
  assert.deepEqual(s.down, { why: "credits", since: f.down.since });
});

test("while it covers, Claude is tried again every ten minutes and not in between", () => {
  assert.equal(RETRY_MS, 600_000);
  assert.equal(firstTry({ ...BASE, down: down(0) }, NOW), "elevenlabs");
  assert.equal(firstTry({ ...BASE, down: down(RETRY_MS - 1000) }, NOW), "elevenlabs");
  assert.equal(firstTry({ ...BASE, down: down(RETRY_MS) }, NOW), "claude");
  assert.equal(firstTry({ ...BASE, down: down(RETRY_MS * 6) }, NOW), "claude");
  // A clock that jumped, or a date that can't be read: just try Claude.
  assert.equal(firstTry({ ...BASE, down: down(-60_000) }, NOW), "claude");
  assert.equal(firstTry({ ...BASE, down: { why: "credits", since: "?", checkedAt: "?" } }, NOW), "claude");
});

test("the owner can turn the take-over off, and it needs ElevenLabs connected", () => {
  for (const f of [{ ...BASE, backup: false, down: down() }, { ...BASE, elevenlabs: false, down: down() }]) {
    assert.equal(canCover(f), false);
    assert.equal(brainOf(f), "claude", "Claude stays in charge, and its jobs say what's wrong");
    assert.equal(firstTry(f, NOW), "claude");
    const s = statusOf(f);
    assert.equal(s.covering, false);
    assert.equal(s.down?.why, "credits");
  }
});

test("it only goes one way: with the ElevenLabs agent picked, Claude is never used", () => {
  const picked: BrainFacts = { ...BASE, use: "elevenlabs" };
  assert.equal(brainOf(picked), "elevenlabs");
  assert.equal(firstTry(picked, NOW), "elevenlabs");
  assert.equal(canCover(picked), false);
  // ElevenLabs not connected: templates, not Claude.
  assert.equal(brainOf({ ...picked, elevenlabs: false }), "none");
  assert.equal(firstTry({ ...picked, elevenlabs: false }, NOW), "elevenlabs");
  // An old note about Claude doesn't matter once ElevenLabs is the pick.
  const s = statusOf({ ...picked, down: down() });
  assert.deepEqual([s.brain, s.covering, s.down], ["elevenlabs", false, undefined]);
});

test("Claude not connected at all is a setup matter: nothing takes over by itself", () => {
  const f: BrainFacts = { ...BASE, claude: false };
  assert.equal(brainOf(f), "none");
  assert.equal(coveringFor({ ...f, down: down() }), undefined);
  assert.equal(statusOf({ ...f, down: down() }).down, undefined);
});

test("the saved pick: Claude and the take-over are the defaults", () => {
  const on = { claude: true, elevenlabs: true };
  assert.deepEqual(brainFactsOf(undefined, on), { use: "claude", claude: true, elevenlabs: true, backup: true, down: undefined });
  assert.equal(brainFactsOf({ use: "elevenlabs" }, on).use, "elevenlabs");
  assert.equal(brainFactsOf({ use: "claude", backup: false }, on).backup, false);
  assert.equal(brainFactsOf({ use: "something else" }, on).use, "claude");
  const d = down(0, "key");
  assert.equal(brainOf(brainFactsOf({ use: "claude", claudeDown: d }, on)), "elevenlabs");
});

const LIVE: SetupFacts = {
  profile: { agencyName: "Bow Valley AI", ownerName: "Sam Rivera", email: "sam@example.com" },
  claude: true,
  elevenlabs: true,
  stripe: true,
  stripeMode: "live",
  paypal: false,
  paypalMode: "sandbox",
  gmail: { keys: true, connected: true },
  cron: true,
  autopilotOn: false,
  passwordSet: true,
  storageSaved: true,
  skipped: [],
};
const claudeItem = (f: Partial<SetupFacts>) => setupItems({ ...LIVE, ...f }).find((i) => i.id === "claude")!;

test("Setup: a Claude that's out of credits is something to fix, with the steps and the other way out", () => {
  assert.equal(claudeItem({}).status, "Connected");
  const covered = claudeItem({ claudeDown: "credits", claudeCovered: true });
  assert.equal(covered.done, false);
  assert.equal(covered.status, "Out of credits");
  assert.match(covered.why, /your ElevenLabs agent is doing the AI work for now/);
  assert.equal(covered.steps[0].link?.href, "https://platform.claude.com/settings/billing");
  assert.ok(covered.steps.some((s) => /Check Claude again/.test(s.text)));
  assert.ok(covered.steps.some((s) => /keep your ElevenLabs agent for good/.test(s.text)));
  assert.deepEqual(covered.action, { label: "Open Settings", href: "/settings#ai" });
  // It joins what's left to do (the count on the menu), and leaves again once Claude works.
  const left = (f: Partial<SetupFacts>) => setupSummary(setupItems({ ...LIVE, ...f })).left.map((i) => i.id);
  assert.ok(!left({}).includes("claude"));
  assert.deepEqual(left({ claudeDown: "credits", claudeCovered: true }), ["claude", ...left({})]);

  const stuck = claudeItem({ claudeDown: "credits", claudeCovered: false, elevenlabs: false });
  assert.match(stuck.why, /can't run until that's fixed/);
  assert.ok(stuck.steps.some((s) => /connect ElevenLabs/.test(s.text)));

  const key = claudeItem({ claudeDown: "key", claudeCovered: true });
  assert.equal(key.status, "Key not accepted");
  assert.ok(key.steps.some((s) => s.copy?.value === "ANTHROPIC_API_KEY"), "the same place a key is added the first time");
  assert.equal(claudeItem({ claudeDown: "limit" }).status, "Spending limit reached");

  // With the ElevenLabs agent picked, Claude's trouble isn't the owner's problem.
  const picked = claudeItem({ brain: "elevenlabs", claudeDown: "credits" });
  assert.equal(picked.status, "Connected");
  assert.equal(picked.done, true);
});
