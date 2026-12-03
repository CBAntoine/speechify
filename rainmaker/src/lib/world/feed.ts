// The live feed behind "HQ in 3D" (/hq): the shape the 3D page's demo feed
// has, built from real orders, payments, onboarding, store visits and the
// activity log. Everything here is a count or a sum of what's in the
// database; nothing is estimated. Pure and unit tested.

import { isVisible, OFFERS, priceOf } from "../catalog.ts";
import { monthlyEquivalent, realOrders } from "../payments/encode.ts";
import type { Db, Order } from "../types.ts";

/** One anonymous store visit: when it began and when the page last checked in. */
export interface VisitRow {
  first: number;
  seen: number;
}

export interface WorldInput {
  db: Pick<Db, "orders" | "store" | "profile" | "activity" | "leads" | "drafts">;
  visits: VisitRow[];
  now: number;
  /** The viewer's time zone, so "today" is their today. */
  tz: string;
  /**
   * What the data can't show: whether the store is able to charge a card at
   * all (Stripe or PayPal connected), and whether it's only in test mode.
   */
  setup?: { payments: boolean; test?: boolean };
}

interface Point {
  label: string;
  value: number;
}

export interface WorldEvent {
  id: string;
  type: "order" | "delivery" | "visitor" | "activity";
  at: number;
  productId?: string;
  amount?: number;
  who?: string;
  vanId?: string;
  text?: string;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Someone counts as on the site while their page has checked in within this long. */
export const ACTIVE_WINDOW = 5 * 60_000;

const LOCALE: Record<string, string> = { usd: "en-US", cad: "en-CA", gbp: "en-GB", eur: "en-IE", aud: "en-AU" };
// How each service is named on its tag and looks in the scene; anything else is a turning gem.
const LOOK: Record<string, { short: string; model?: string }> = {
  "plan-launch": { short: "Launch plan" },
  "plan-growth": { short: "Growth plan" },
  "plan-scale": { short: "Scale plan" },
  "ai-receptionist": { short: "Receptionist", model: "phone" },
  "website-agent": { short: "Web chat", model: "chat" },
  "follow-up-calls": { short: "Follow-ups", model: "bell" },
  "whatsapp-agent": { short: "WhatsApp", model: "bubbles" },
  multilingual: { short: "Multilingual" },
  "live-interpreter": { short: "Interpreter" },
  voiceovers: { short: "Voiceovers", model: "mic" },
  "brand-voice": { short: "Brand voice", model: "mic" },
  "video-dubbing": { short: "Dubbing" },
  "podcast-studio": { short: "Podcasts", model: "mic" },
  "listen-button": { short: "Page audio" },
  "music-jingles": { short: "Jingles" },
  "ad-creative": { short: "Ad creative" },
  "ai-spokesperson": { short: "Spokesperson" },
  transcription: { short: "Transcripts" },
  captions: { short: "Captions" },
  "audio-cleanup": { short: "Audio cleanup" },
  "ad-campaigns": { short: "Ad campaigns" },
};
// With nothing sold yet, these get the first stations.
const FEATURED = ["ai-receptionist", "website-agent", "follow-up-calls", "whatsapp-agent", "voiceovers", "ad-campaigns", "video-dubbing", "ad-creative"];

export function safeZone(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/** Midnight at the start of the viewer's today, as a timestamp. */
export function dayStart(now: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: safeZone(tz), hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return now - (now % 1000) - ((n("hour") * 60 + n("minute")) * 60 + n("second")) * 1000;
}

const hourLabel = (h: number) => `${h % 12 || 12} ${h % 24 < 12 ? "AM" : "PM"}`;
const who = (o: Order) => o.business || o.name || o.email || "a customer";
const isLive = (o: Order) => o.status === "active" || o.status === "past_due";
const stepsDone = (o: Order) => (o.fulfillment?.steps ?? []).filter((s) => s.status === "done" || s.status === "skipped").length;
const onboarded = (o: Order) => Boolean(o.fulfillment?.steps.length) && stepsDone(o) === o.fulfillment!.steps.length;
const firstPayment = (o: Order) => o.payments[0]?.amount ?? o.amount + o.setupFee;
const shortName = (name: string) => (name.length <= 14 ? name : name.split(/\s+/).slice(0, 2).join(" ").slice(0, 16));

/**
 * The services that get a station: everything that has ever sold, then the
 * best-known services on sale, then the other products, then plans; six in
 * all (up to eight when more have sold). Listed in catalogue order, so a
 * service keeps its colour.
 */
export function worldCatalog(db: Pick<Db, "orders" | "store">) {
  const sold = new Set(realOrders(db.orders).filter((o) => o.status !== "pending").map((o) => o.offerId));
  const pool = OFFERS.filter((o) => sold.has(o.id) || isVisible(o, db.store));
  const rest = pool.filter((o) => !sold.has(o.id));
  const ranked = [
    ...pool.filter((o) => sold.has(o.id)),
    ...FEATURED.map((id) => rest.find((o) => o.id === id)).filter((o): o is (typeof OFFERS)[number] => Boolean(o)),
    ...rest.filter((o) => o.kind === "product" && !FEATURED.includes(o.id)),
    ...rest.filter((o) => o.kind === "plan"),
  ];
  const chosen = new Set(ranked.slice(0, Math.max(6, Math.min(8, sold.size))).map((o) => o.id));
  return OFFERS.filter((o) => chosen.has(o.id)).map((o) => {
    const price = priceOf(o, db.store);
    return { id: o.id, name: o.name, short: LOOK[o.id]?.short ?? shortName(o.name), model: LOOK[o.id]?.model ?? "display", monthly: price.monthly, setup: price.setup };
  });
}

export function buildWorldFeed({ db, visits, now, tz, setup }: WorldInput) {
  const start = dayStart(now, tz);
  const time = (iso?: string) => (iso ? Date.parse(iso) : NaN);
  const today = (t: number) => t >= start && t <= now;
  const thisTimeYesterday = (t: number) => t >= start - DAY && t <= now - DAY;
  const currency = db.store.currency.toUpperCase();
  const locale = LOCALE[db.store.currency] ?? "en-US";
  const money = (v: number) => new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }).format(Math.round(v));

  // Test purchases (a test card in the provider's sandbox) are not business: they appear nowhere on this screen.
  const orders = realOrders(db.orders);
  const payments = orders.flatMap((o) => o.payments.map((p) => ({ at: time(p.at), amount: p.amount, offerId: o.offerId })));
  const activated = orders.filter((o) => o.activatedAt).map((o) => ({ o, at: time(o.activatedAt) }));

  // Hour by hour from 8 AM (or the first thing that happened today, if earlier) to now.
  const hourNow = Math.min(23, Math.floor((now - start) / HOUR));
  const stamps = [...payments.map((p) => p.at), ...activated.map((a) => a.at), ...visits.map((v) => v.first)].filter(today);
  const from = Math.max(0, Math.min(8, hourNow, ...stamps.map((t) => Math.floor((t - start) / HOUR))));
  const hours = Array.from({ length: hourNow - from + 1 }, (_, i) => from + i);
  const trend = (items: { at: number; value: number }[]): Point[] =>
    hours.map((h, i) => ({
      label: i === hours.length - 1 ? "Now" : hourLabel(h),
      value: Math.round(items.filter((x) => x.at >= start + h * HOUR && x.at < start + (h + 1) * HOUR).reduce((a, x) => a + x.value, 0) * 100) / 100,
    }));

  const catalog = worldCatalog(db);
  const products = catalog.map((c) => {
    const mine = orders.filter((o) => o.offerId === c.id);
    const live = mine.filter(isLive);
    const paid = payments.filter((p) => p.offerId === c.id && today(p.at));
    const last = activated.filter((a) => a.o.offerId === c.id).sort((a, b) => b.at - a.at)[0];
    return {
      id: c.id,
      unitsToday: activated.filter((a) => a.o.offerId === c.id && today(a.at)).length,
      revenueToday: paid.reduce((a, p) => a + p.amount, 0),
      activeClients: live.length,
      mrr: Math.round(live.reduce((a, o) => a + monthlyEquivalent(o), 0)),
      trend: trend(paid.map((p) => ({ at: p.at, value: p.amount }))),
      lastOrder: last ? { at: last.at, who: who(last.o), amount: firstPayment(last.o) } : null,
    };
  });

  // The onboarding bay: paying clients whose setup checklist isn't finished.
  const queue = orders
    .filter((o) => isLive(o) && !onboarded(o))
    .map((o) => ({ id: o.id, who: who(o), productId: o.offerId, progress: o.fulfillment?.steps.length ? Math.max(0.05, stepsDone(o) / o.fulfillment.steps.length) : 0.05 }))
    .sort((a, b) => b.progress - a.progress);
  const finished = orders.filter(onboarded).map((o) => ({ o, at: time(o.fulfillment!.updatedAt) }));
  const setupDays = finished
    .filter((f) => f.o.activatedAt && f.at >= time(f.o.activatedAt))
    .slice(0, 20)
    .map((f) => (f.at - time(f.o.activatedAt)) / DAY);
  // The two vans carry the next two setups; with nothing waiting they just do their rounds.
  const vans = [0, 1].map((i) => ({ id: `van-${i + 1}`, name: `Van ${i + 1}`, cargo: queue[i]?.productId, destination: queue[i]?.who }));

  const live = orders.filter(isLive);
  const monthStart = dayStart(now, tz) - (Number(new Intl.DateTimeFormat("en-GB", { timeZone: safeZone(tz), day: "numeric" }).format(new Date(now))) - 1) * DAY;
  const mrr = live.reduce((a, o) => a + monthlyEquivalent(o), 0);
  const month = payments.filter((p) => p.at >= monthStart && p.at <= now).reduce((a, p) => a + p.amount, 0);
  const inPipeline = db.leads.filter((l) => l.stage !== "won" && l.stage !== "lost").length;
  const waiting = db.drafts.filter((d) => d.status === "pending").length;

  // Nobody is paying and the store has no way to charge a card: say so, rather than show silent zeros.
  const unpaid = setup?.payments === false && live.length === 0;
  // Connected, but only to a test account: checkouts work with test cards and nobody can pay for real yet.
  const testing = setup?.payments === true && setup.test === true && live.length === 0;

  const recent = (t: number) => t > now - 2 * DAY && t <= now;
  const events: WorldEvent[] = [
    ...activated.filter((a) => recent(a.at)).map((a) => ({ id: `order-${a.o.id}`, type: "order" as const, at: a.at, productId: a.o.offerId, amount: firstPayment(a.o), who: who(a.o) })),
    ...finished.filter((f) => recent(f.at)).map((f) => ({ id: `live-${f.o.id}`, type: "delivery" as const, at: f.at, productId: f.o.offerId, who: who(f.o), vanId: "van-1" })),
    // The app's own log, minus the sales it already shows as orders.
    ...db.activity
      .filter((a) => !a.test && recent(time(a.at)) && !a.text.startsWith("New sale:"))
      .slice(0, 20)
      .map((a) => ({ id: `act-${a.id}`, type: "activity" as const, at: time(a.at), text: a.text })),
    ...visits.filter((v) => v.first > now - HOUR && v.first <= now).map((v) => ({ id: `visit-${v.first}`, type: "visitor" as const, at: v.first, text: "A visitor opened your store" })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, 30);

  return {
    business: { name: db.profile.agencyName?.trim() || "Your agency", kind: "Your Rainmaker store, live", currency, locale },
    catalog,
    totals: {
      revenueToday: payments.filter((p) => today(p.at)).reduce((a, p) => a + p.amount, 0),
      ordersToday: activated.filter((a) => today(a.at)).length,
      activeVisitors: visits.filter((v) => v.seen > now - ACTIVE_WINDOW && v.seen <= now).length,
      visitorsToday: visits.filter((v) => today(v.first)).length,
      revenueYesterday: payments.filter((p) => thisTimeYesterday(p.at)).reduce((a, p) => a + p.amount, 0),
      ordersYesterday: activated.filter((a) => thisTimeYesterday(a.at)).length,
    },
    products,
    visitorsTrend: trend(visits.map((v) => ({ at: v.first, value: 1 }))),
    ordersTrend: trend(activated.map((a) => ({ at: a.at, value: 1 }))),
    fulfilment: {
      queue: queue.slice(0, 12),
      completedToday: finished.filter((f) => today(f.at)).length,
      avgSetupDays: setupDays.length ? Math.round((setupDays.reduce((a, d) => a + d, 0) / setupDays.length) * 10) / 10 : 0,
    },
    vans,
    hub: {
      tiles: [
        ["Monthly recurring", money(mrr)],
        ["Collected this month", money(month)],
        ["Leads in pipeline", String(inPipeline)],
        ["Drafts to approve", String(waiting)],
      ] as [string, string][],
      note: live.length
        ? `${live.length} paying ${live.length === 1 ? "client" : "clients"}.`
        : unpaid
          ? "No paying clients yet. Until Stripe or PayPal is connected, your store takes a buyer's details and gives you a callback task instead of charging them. A sale you record yourself in Sales shows up here too."
          : testing
            ? "No paying clients yet. Payments are in test mode: your store's checkout works with test cards only, and test purchases are listed in Sales but never counted here. Connect your own Stripe account to take real payments."
            : "No paying clients yet: orders from your store show up here as they happen.",
    },
    // The one thing standing between this screen and real numbers, with where to fix it.
    notice: unpaid ? { text: "Payments aren't connected yet", href: "/setup#payments", label: "Set up" } : testing ? { text: "Payments are in test mode", href: "/setup#payments", label: "Go live" } : null,
    events,
  };
}

export type WorldFeed = ReturnType<typeof buildWorldFeed>;
