import { test } from "node:test";
import assert from "node:assert/strict";
import { buildWorldFeed, dayStart, safeZone, worldCatalog } from "../src/lib/world/feed.ts";
import { seedDb } from "../src/lib/seed.ts";
import type { Order } from "../src/lib/types.ts";

// A Tuesday afternoon, seven hours behind UTC: 2:30 PM there is 21:30 UTC. A fixed-offset
// zone keeps the test independent of time-zone rule changes (Alberta's changed in 2026).
const TZ = "Etc/GMT+7";
const NOW = Date.parse("2026-12-01T21:30:00Z");
const at = (iso: string) => new Date(iso).toISOString();

function order(o: Partial<Order> & Pick<Order, "id" | "offerId">): Order {
  return { provider: "stripe", offerName: o.offerId, interval: "month", amount: 247, setupFee: 497, currency: "cad", status: "active", payments: [], createdAt: at("2026-11-01T00:00:00Z"), updatedAt: at("2026-11-01T00:00:00Z"), ...o };
}

function fixture() {
  const db = seedDb();
  db.profile.agencyName = "Bow Valley AI";
  db.store.currency = "cad";
  db.orders = [
    // Bought today at 10:15 local (17:15 UTC), setup half done.
    order({ id: "o1", offerId: "ai-receptionist", business: "Sunnyside Physio", activatedAt: at("2026-12-01T17:15:00Z"), payments: [{ at: at("2026-12-01T17:15:00Z"), amount: 744 }], fulfillment: { status: "running", updatedAt: at("2026-12-01T18:00:00Z"), steps: [{ id: "a", label: "a", status: "done" }, { id: "b", label: "b", status: "todo" }] } }),
    // An older client whose renewal landed today at 1:05 PM local, fully onboarded two days after buying.
    order({ id: "o2", offerId: "website-agent", name: "Dana", amount: 147, activatedAt: at("2026-11-10T16:00:00Z"), payments: [{ at: at("2026-11-10T16:00:00Z"), amount: 444 }, { at: at("2026-12-01T20:05:00Z"), amount: 147 }], fulfillment: { status: "done", updatedAt: at("2026-11-12T16:00:00Z"), steps: [{ id: "a", label: "a", status: "done" }, { id: "b", label: "b", status: "skipped" }] } }),
    // Bought yesterday morning, before this time of day.
    order({ id: "o3", offerId: "ai-receptionist", email: "x@example.com", activatedAt: at("2026-11-30T17:00:00Z"), payments: [{ at: at("2026-11-30T17:00:00Z"), amount: 744 }] }),
    // A checkout that never finished, and a client who cancelled.
    order({ id: "o4", offerId: "voiceovers", status: "pending" }),
    order({ id: "o5", offerId: "video-dubbing", status: "canceled", activatedAt: at("2026-10-01T16:00:00Z"), payments: [{ at: at("2026-10-01T16:00:00Z"), amount: 297 }] }),
  ];
  db.activity = [
    { id: "a1", at: at("2026-12-01T21:00:00Z"), kind: "lead", text: "You found 8 leads in Calgary" },
    { id: "a2", at: at("2026-12-01T17:15:00Z"), kind: "stage", text: "New sale: Sunnyside Physio bought AI Phone Receptionist (CAD 247/mo)" },
    { id: "a3", at: at("2026-11-20T17:15:00Z"), kind: "system", text: "Old news" },
  ];
  const visits = [
    { first: NOW - 2 * 60_000, seen: NOW - 30_000 }, // here now
    { first: NOW - 50 * 60_000, seen: NOW - 40 * 60_000 }, // came and went this hour
    { first: Date.parse("2026-12-01T16:20:00Z"), seen: Date.parse("2026-12-01T16:30:00Z") }, // 9:20 AM local
    { first: NOW - 30 * 3_600_000, seen: NOW - 30 * 3_600_000 }, // yesterday
  ];
  return { db, visits };
}

test("today starts at the viewer's midnight, and odd time zones fall back to UTC", () => {
  assert.equal(new Date(dayStart(NOW, TZ)).toISOString(), "2026-12-01T07:00:00.000Z");
  assert.equal(new Date(dayStart(NOW, "UTC")).toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(safeZone("Not/AZone"), "UTC");
  assert.equal(safeZone(null), "UTC");
  assert.equal(safeZone("America/Edmonton"), "America/Edmonton");
});

test("the feed counts real orders, payments and visits, and nothing else", () => {
  const { db, visits } = fixture();
  const f = buildWorldFeed({ db, visits, now: NOW, tz: TZ });
  assert.deepEqual(f.business, { name: "Bow Valley AI", kind: "Your Rainmaker store, live", currency: "CAD", locale: "en-CA" });
  assert.deepEqual(f.totals, { revenueToday: 744 + 147, ordersToday: 1, activeVisitors: 1, visitorsToday: 3, revenueYesterday: 744, ordersYesterday: 1 });

  const rec = f.products.find((p) => p.id === "ai-receptionist")!;
  assert.equal(rec.unitsToday, 1);
  assert.equal(rec.revenueToday, 744);
  assert.equal(rec.activeClients, 2);
  assert.equal(rec.mrr, 494);
  assert.deepEqual(rec.lastOrder, { at: Date.parse("2026-12-01T17:15:00Z"), who: "Sunnyside Physio", amount: 744 });
  const chat = f.products.find((p) => p.id === "website-agent")!;
  assert.equal(chat.unitsToday, 0, "a renewal is revenue, not a new order");
  assert.equal(chat.revenueToday, 147);

  // Hour by hour from 8 AM to now (2 PM): the sale at 10, the renewal at 1.
  assert.deepEqual(rec.trend.map((d) => d.label), ["8 AM", "9 AM", "10 AM", "11 AM", "12 PM", "1 PM", "Now"]);
  assert.deepEqual(rec.trend.map((d) => d.value), [0, 0, 744, 0, 0, 0, 0]);
  assert.deepEqual(chat.trend.map((d) => d.value), [0, 0, 0, 0, 0, 147, 0]);
  assert.deepEqual(f.ordersTrend.map((d) => d.value), [0, 0, 1, 0, 0, 0, 0]);
  assert.deepEqual(f.visitorsTrend.map((d) => d.value), [0, 1, 0, 0, 0, 1, 1]);
});

test("the bay holds clients still being set up; vans carry the next ones", () => {
  const { db, visits } = fixture();
  const f = buildWorldFeed({ db, visits, now: NOW, tz: TZ });
  assert.deepEqual(f.fulfilment.queue, [
    { id: "o1", who: "Sunnyside Physio", productId: "ai-receptionist", progress: 0.5 },
    { id: "o3", who: "x@example.com", productId: "ai-receptionist", progress: 0.05 },
  ]);
  assert.equal(f.fulfilment.completedToday, 0);
  assert.equal(f.fulfilment.avgSetupDays, 2);
  assert.deepEqual(f.vans, [
    { id: "van-1", name: "Van 1", cargo: "ai-receptionist", destination: "Sunnyside Physio" },
    { id: "van-2", name: "Van 2", cargo: "ai-receptionist", destination: "x@example.com" },
  ]);
  assert.deepEqual(f.hub.tiles, [["Monthly recurring", "$641"], ["Collected this month", "$891"], ["Leads in pipeline", "0"], ["Drafts to approve", "0"]]);
  assert.match(f.hub.note, /3 paying clients/);
});

test("events are newest first, with steady ids, and a sale isn't listed twice", () => {
  const { db, visits } = fixture();
  const f = buildWorldFeed({ db, visits, now: NOW, tz: TZ });
  assert.deepEqual(f.events.map((e) => e.id), [`visit-${NOW - 2 * 60_000}`, "act-a1", `visit-${NOW - 50 * 60_000}`, "order-o1", "order-o3"]);
  assert.deepEqual(f.events.find((e) => e.id === "order-o1"), { id: "order-o1", type: "order", at: Date.parse("2026-12-01T17:15:00Z"), productId: "ai-receptionist", amount: 744, who: "Sunnyside Physio" });
  assert.equal(f.events.find((e) => e.id === "act-a1")!.text, "You found 8 leads in Calgary");
  assert.ok(!f.events.some((e) => e.text?.startsWith("New sale:")));
  assert.deepEqual(buildWorldFeed({ db, visits, now: NOW, tz: TZ }).events.map((e) => e.id), f.events.map((e) => e.id), "the same data gives the same ids, so nothing replays");
});

test("stations: what has sold comes first, then products on sale, in catalogue order", () => {
  const { db } = fixture();
  const c = worldCatalog(db);
  assert.equal(c.length, 6);
  assert.deepEqual(c.slice(0, 2).map((x) => [x.id, x.short, x.model]), [["ai-receptionist", "Receptionist", "phone"], ["website-agent", "Web chat", "chat"]]);
  assert.ok(c.some((x) => x.id === "video-dubbing"), "a cancelled client's service still sold once");
  assert.ok(!c.some((x) => x.id.startsWith("plan-")), "plans only fill in when products run out");
  assert.deepEqual(c.map((x) => x.short), ["Receptionist", "Web chat", "Follow-ups", "WhatsApp", "Voiceovers", "Dubbing"]);
  assert.ok(c.every((x) => x.monthly > 0 && x.short.length <= 16));
  // A price changed in Store & pricing shows here; a hidden product with no sales drops out.
  db.store.prices = { "ai-receptionist": { monthly: 300 }, "follow-up-calls": { hidden: true } };
  const d = worldCatalog(db);
  assert.equal(d.find((x) => x.id === "ai-receptionist")!.monthly, 300);
  assert.ok(!d.some((x) => x.id === "follow-up-calls"));
});

test("an empty business is all zeros, never invented numbers", () => {
  const db = seedDb();
  const f = buildWorldFeed({ db, visits: [], now: NOW, tz: TZ });
  assert.deepEqual(f.totals, { revenueToday: 0, ordersToday: 0, activeVisitors: 0, visitorsToday: 0, revenueYesterday: 0, ordersYesterday: 0 });
  assert.equal(f.catalog.length, 6);
  assert.ok(f.products.every((p) => p.unitsToday === 0 && p.revenueToday === 0 && p.lastOrder === null && p.trend.every((d) => d.value === 0)));
  assert.deepEqual(f.fulfilment, { queue: [], completedToday: 0, avgSetupDays: 0 });
  assert.deepEqual(f.vans.map((v) => v.destination), [undefined, undefined]);
  assert.deepEqual(f.events, []);
  assert.match(f.hub.note, /No paying clients yet/);
});

test("with no way to charge a card and nobody paying, the feed says so and points at the fix", () => {
  const db = seedDb();
  const quiet = buildWorldFeed({ db, visits: [], now: NOW, tz: TZ });
  assert.equal(quiet.notice, null, "a caller that doesn't say how the store is set up gets no notice");
  const unpaid = buildWorldFeed({ db, visits: [], now: NOW, tz: TZ, setup: { payments: false } });
  assert.deepEqual(unpaid.notice, { text: "Payments aren't connected yet", href: "/setup#payments", label: "Set up" });
  assert.match(unpaid.hub.note, /No paying clients yet\. Until Stripe or PayPal is connected/);
  assert.match(unpaid.hub.note, /record yourself in Sales/);
  const ready = buildWorldFeed({ db, visits: [], now: NOW, tz: TZ, setup: { payments: true } });
  assert.equal(ready.notice, null);
  assert.match(ready.hub.note, /orders from your store show up here as they happen/);
  // Someone paying by another route (a sale recorded by hand) ends the nudge: the owner plainly takes money.
  const { db: busy } = fixture();
  const byHand = buildWorldFeed({ db: busy, visits: [], now: NOW, tz: TZ, setup: { payments: false } });
  assert.equal(byHand.notice, null);
  assert.match(byHand.hub.note, /paying clients?\./);
});

test("test purchases never reach the 3D screen", () => {
  const { db, visits } = fixture();
  const before = buildWorldFeed({ db, visits, now: NOW, tz: TZ });
  // A test card bought the most expensive thing on sale, today, twice.
  db.orders.push(
    order({ id: "t1", offerId: "ai-receptionist", test: true, business: "Test Buyer", activatedAt: at("2026-12-01T19:00:00Z"), payments: [{ at: at("2026-12-01T19:00:00Z"), amount: 9999 }] }),
    order({ id: "t2", offerId: "playht-voice-cloning-that-nobody-sold", test: true, activatedAt: at("2026-12-01T19:30:00Z"), payments: [{ at: at("2026-12-01T19:30:00Z"), amount: 500 }], fulfillment: { status: "running", updatedAt: at("2026-12-01T19:31:00Z"), steps: [{ id: "a", label: "a", status: "todo" }] } }),
    order({ id: "t3", offerId: "voiceovers", test: true, status: "pending" })
  );
  db.activity.unshift({ id: "a-test", at: at("2026-12-01T19:00:00Z"), kind: "system", text: "Test purchase: Test Buyer bought AI Phone Receptionist with a test card.", test: true });
  const after = buildWorldFeed({ db, visits, now: NOW, tz: TZ });
  assert.deepEqual(after, before, "totals, stations, the onboarding bay, vans, the HQ panel and the ticker are all unchanged");
  assert.deepEqual(worldCatalog(db), worldCatalog({ ...db, orders: db.orders.filter((o) => !o.test) }), "and a test purchase doesn't earn a service a station");
});

test("payments connected only to a test account: the screen says so and points at going live", () => {
  const db = seedDb();
  const testing = buildWorldFeed({ db, visits: [], now: NOW, tz: TZ, setup: { payments: true, test: true } });
  assert.deepEqual(testing.notice, { text: "Payments are in test mode", href: "/setup#payments", label: "Go live" });
  assert.match(testing.hub.note, /Payments are in test mode/);
  assert.match(testing.hub.note, /never counted here/);
  // A test purchase doesn't end the notice: nobody has paid for real.
  db.orders.push(order({ id: "t1", offerId: "voiceovers", test: true, activatedAt: at("2026-12-01T19:00:00Z"), payments: [{ at: at("2026-12-01T19:00:00Z"), amount: 147 }] }));
  assert.deepEqual(buildWorldFeed({ db, visits: [], now: NOW, tz: TZ, setup: { payments: true, test: true } }).notice, testing.notice);
  // Live keys: nothing to say.
  assert.equal(buildWorldFeed({ db, visits: [], now: NOW, tz: TZ, setup: { payments: true, test: false } }).notice, null);
  assert.equal(buildWorldFeed({ db, visits: [], now: NOW, tz: TZ, setup: { payments: true } }).notice, null);
});
