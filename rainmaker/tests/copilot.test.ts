import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GUIDE, searchGuide } from "../src/lib/copilot/guide.ts";
import { AGENTS } from "../src/lib/agents/roster.ts";
import { COPILOT_CRM_TOOLS, SCREENS, matchScreen, screenById, screenForPath } from "../src/lib/copilot/screens.ts";
import { buildAppState } from "../src/lib/copilot/state.ts";
import { briefingWindow, buildBriefing } from "../src/lib/copilot/briefing.ts";
import { sampleDb } from "./fixtures/samples.ts";
import type { Integrations } from "../src/lib/config.ts";
import type { Db } from "../src/lib/types.ts";

const NO_KEYS: Integrations = {
  claude: false,
  model: "claude-opus-5-5",
  agentRuntime: "demo",
  googlePlaces: false,
  gmailKeys: false,
  runBudgetUsd: 3,
  elevenlabs: false,
  salesAgent: false,
  stripe: false,
  stripeMode: null,
  paypal: false,
  paypalMode: "sandbox",
  cron: false,
};

test("spoken requests map to the right screen", () => {
  assert.equal(matchScreen("take me to the inbox")?.id, "inbox");
  assert.equal(matchScreen("open store and pricing please")?.id, "store_and_pricing");
  assert.equal(matchScreen("Go to Autopilot")?.id, "autopilot");
  assert.equal(matchScreen("show me the ad studio")?.id, "ad_studio");
  assert.equal(matchScreen("open the public store")?.id, "public_store");
  assert.equal(matchScreen("take me to setup")?.id, "setup");
  assert.equal(matchScreen("open my connections")?.id, "setup");
  assert.equal(matchScreen("show me the money")?.id, "sales");
  assert.equal(matchScreen("what's the weather"), undefined);
});

test("every path belongs to one screen", () => {
  assert.equal(screenForPath("/").id, "today");
  assert.equal(screenForPath("/pipeline?lead=lead_1").id, "pipeline");
  assert.equal(screenForPath("/sell").id, "store_and_pricing");
  assert.equal(screenForPath("/prospects?niche=dentist&go=1").id, "find_clients");
  assert.equal(screenForPath("/store/growth").id, "public_store");
  assert.equal(new Set(SCREENS.map((s) => s.path)).size, SCREENS.length);
  assert.equal(screenById("sales")?.path, "/sales");
});

test("the guide answers how-to questions", () => {
  assert.equal(new Set(GUIDE.map((t) => t.id)).size, GUIDE.length);
  assert.equal(searchGuide("How do I connect Stripe?")[0]?.id, "payments");
  assert.equal(searchGuide("autopilot")[0]?.id, "autopilot");
  assert.equal(searchGuide("which key turns on voice")[0]?.id, "keys");
  assert.equal(searchGuide("find_clients")[0]?.id, "find_clients");
  for (const t of GUIDE) assert.ok(t.text.length > 120 && t.text.length < 1600, `${t.id} guide length`);
});

test("the copilot reuses the agents' CRM tools; email is the only thing it can send, and newsletters only it or the owner", () => {
  assert.ok(COPILOT_CRM_TOOLS.includes("find_businesses"));
  const sends = COPILOT_CRM_TOOLS.filter((t) => /^(send|reply)_/.test(t));
  assert.deepEqual([...sends].sort(), ["reply_email", "send_email", "send_newsletter"]);
  assert.ok(!AGENTS.some((a) => (a.tools as string[]).includes("send_newsletter")), "no agent sends a newsletter");
  assert.ok(AGENTS.every((a) => !(a.tools as string[]).some((t) => /sms|text_message|call/.test(t))), "no agent texts or calls");
  assert.match(AGENTS.find((a) => a.id === "mail")?.system ?? "", /stop_emailing/);
});

test("the app snapshot covers everything and stays small", () => {
  const db = sampleDb();
  const s = buildAppState(db, NO_KEYS, { baseUrl: "https://agency.example", path: "/pipeline", now: new Date("2026-11-22T15:00:00Z") });
  assert.equal(s.screen, "Pipeline");
  assert.ok(s.pipeline.top_open_leads.length > 0);
  assert.equal(Object.keys(s.pipeline.leads_by_stage).length, 7);
  assert.equal(s.store.url, "https://agency.example/store");
  assert.ok(s.store.offers.some((o) => o.id === "plan-growth" && o.monthly === 597));
  assert.ok(s.store.offers.every((o) => o.page.startsWith("https://agency.example/store/")));
  assert.equal(s.connected.claude_ai, false);
  assert.equal(typeof s.autopilot.on, "boolean");
  const size = JSON.stringify(s).length;
  assert.ok(size < 20_000, `snapshot is ${size} bytes`);
});

test("the copilot opens with what changed since the last visit", () => {
  const seed = sampleDb();
  const now = new Date("2026-11-23T15:00:00Z");
  const db: Db = { ...seed, drafts: [], tasks: [], activity: [], orders: [] };
  const lead = seed.leads[0];
  db.leads = [
    { ...lead, id: "l1", sample: false, createdAt: "2026-11-23T09:00:00Z" },
    { ...lead, id: "l2", sample: false, createdAt: "2026-11-20T09:00:00Z" },
    { ...lead, id: "l3", sample: true, createdAt: "2026-11-23T09:00:00Z" },
  ];
  assert.equal(buildBriefing(db, "2026-11-22T15:00:00Z", now), "Since your last visit: 1 new lead.");
  db.drafts = [{ ...seed.drafts[0], status: "pending" }, { ...seed.drafts[0], id: "d2", status: "pending" }, { ...seed.drafts[0], id: "d3", status: "sent" }];
  db.tasks = [{ ...seed.tasks[0], done: false, due: "2026-11-23" }];
  db.activity = [{ id: "a1", at: "2026-11-23T12:00:00Z", kind: "stage", text: "Arctic Air moved to Replied", leadId: "l1" }];
  assert.equal(buildBriefing(db, "2026-11-22T15:00:00Z", now), "Since your last visit: 1 lead replied or booked a meeting, 1 new lead and 2 drafts waiting for your approval.");
  assert.equal(buildBriefing({ ...db, leads: [], drafts: [], tasks: [], activity: [] }, "2026-11-22T15:00:00Z", now), "All quiet since your last visit.");
  assert.match(buildBriefing(db, undefined, now), /^In the last day: /);
  // A paying client is news; a test purchase isn't.
  const sale = { id: "o1", provider: "stripe" as const, offerId: "voiceovers", offerName: "Voiceovers", interval: "month" as const, amount: 147, setupFee: 0, currency: "cad", status: "active" as const, payments: [], createdAt: "2026-11-23T10:00:00Z", updatedAt: "2026-11-23T10:00:00Z" };
  const quiet: Db = { ...db, leads: [], drafts: [], tasks: [], activity: [] };
  assert.equal(buildBriefing({ ...quiet, orders: [sale] }, "2026-11-22T15:00:00Z", now), "Since your last visit: 1 new paying client.");
  assert.equal(buildBriefing({ ...quiet, orders: [{ ...sale, test: true }] }, "2026-11-22T15:00:00Z", now), "All quiet since your last visit.");
});

test("typing then switching to voice shares one briefing window", () => {
  const now = new Date("2026-11-23T15:00:00Z");
  assert.equal(briefingWindow(undefined, now).since, undefined);
  assert.equal(briefingWindow(undefined, now).next.lastSessionAt, now.toISOString());
  const recent = briefingWindow({ lastSessionAt: "2026-11-23T14:50:00Z", briefSince: "2026-11-22T10:00:00Z" }, now);
  assert.equal(recent.since, "2026-11-22T10:00:00Z", "ten minutes later: same window");
  const later = briefingWindow({ lastSessionAt: "2026-11-23T10:00:00Z", briefSince: "2026-11-22T10:00:00Z" }, now);
  assert.equal(later.since, "2026-11-23T10:00:00Z", "hours later: since that visit");
  const firstEver = briefingWindow(briefingWindow(undefined, new Date("2026-11-23T14:55:00Z")).next, now);
  assert.equal(firstEver.since, undefined, "right after the very first session: still the last day");
});

test("the Trading lab: the copilot explains the bot, and reaches nothing there but the tabs", () => {
  assert.equal(searchGuide("how do I pause the trading bot")[0]?.id, "trading_bot");
  // A question in everyday words can put the overview first: the bot's topic still comes back with it.
  assert.ok(searchGuide("what does the evening run do").some((t) => t.id === "trading_bot"));
  assert.equal(searchGuide("sell everything")[0]?.id, "trading_bot");
  assert.equal(searchGuide("trading_bot")[0]?.id, "trading_bot");
  assert.equal(searchGuide("what is the locked test")[0]?.id, "trading_lab");
  // An AI helper never runs a step, starts the bot or sends an order: everything the lab draws under its tab strip is marked so the copilot's screen reader skips it.
  const lab = readFileSync(new URL("../src/components/trading/TradingLab.tsx", import.meta.url), "utf8");
  const panels = lab.match(/className="tl-panel"[^>]*>/g) ?? [];
  assert.equal(panels.length, 4, "one panel for each tab");
  assert.ok(panels.every((p) => p.includes("data-copilot-ignore")), "every panel is out of the copilot's reach");
  assert.match(lab, /className="card card-pad tl-top" data-copilot-ignore/);
  const reader = readFileSync(new URL("../src/components/copilot/dom.ts", import.meta.url), "utf8");
  assert.match(reader, /if \(el\.closest\("\[data-copilot-ignore\]"\)\) return false;/);
});
