import Link from "next/link";
import { headers } from "next/headers";
import { after } from "next/server";
import { AiNotice } from "@/components/AiNotice";
import { AppSync } from "@/components/AppSync";
import { ClosedWork, TimeZoneSync } from "@/components/Background";
import { Sidebar } from "@/components/Sidebar";
import { Copilot } from "@/components/copilot/Copilot";
import { DailyHeartbeat } from "@/components/DailyHeartbeat";
import { MailHeartbeat } from "@/components/MailHeartbeat";
import { TradingHeartbeat } from "@/components/TradingHeartbeat";
import { brainFactsOf, statusOf } from "@/lib/brain-words";
import { integrations } from "@/lib/config";
import { K } from "@/lib/mail/store";
import { ensureStripeWebhook } from "@/lib/payments/auto-webhook";
import { shouldAutoConnectWebhook } from "@/lib/payments/encode";
import { setupSummary } from "@/lib/setup";
import { currentSetup, paperBotOn, worksWhileClosed } from "@/lib/setup-server";
import { stripeKeyMark } from "@/lib/payments/stripe";
import { countRecs } from "@/lib/records";
import { siteUrlFrom } from "@/lib/site";
import { readDb, storageInfo } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [db, storage, h] = await Promise.all([readDb(), storageInfo(), headers()]);
  const i = integrations();
  const base = siteUrlFrom(h);
  // Gmail connected: the app checks for mail while it's open, and the menu counts replies waiting.
  const mailOn = Boolean(db.mail?.account && !db.mail.account.error);
  const [setup, replies, closedWork, botOn] = await Promise.all([currentSetup(db, base), mailOn ? countRecs(K.thread, { match: { status: "new" } }).catch(() => 0) : 0, worksWhileClosed(), paperBotOn()]);
  const setupLeft = setupSummary(setup).left.length;
  // A Stripe key that has no webhook yet (new, or the test account swapped for the live one): register it
  // once the page is on its way, so the owner never has to. See lib/payments/auto-webhook.ts.
  if (shouldAutoConnectWebhook({ keyMark: stripeKeyMark(), envSecret: Boolean(process.env.STRIPE_WEBHOOK_SECRET), saved: db.payments.stripe, base, now: Date.now() })) {
    after(() => ensureStripeWebhook(base));
  }
  const inbox = db.drafts.filter((d) => d.status === "pending").length;
  // Claude out of credits or its key refused: one line says who does the AI work meanwhile.
  const ai = statusOf(brainFactsOf(db.brain, i));
  return (
    <div className="app">
      <Sidebar inbox={inbox} replies={replies} agencyName={db.profile.agencyName} canSignOut={Boolean(process.env.APP_PASSWORD)} setupLeft={setupLeft} />
      <main className="main">
        {!storage.persistent && (
          <Link href="/setup#storage" className="storage-warning">
            Your data isn&apos;t saved permanently yet. See how to keep it →
          </Link>
        )}
        <AiNotice key={`${ai.down?.why ?? "ok"}-${ai.covering}`} initial={ai} />
        <ClosedWork on={closedWork}>{children}</ClosedWork>
      </main>
      <Copilot ownerName={db.profile.ownerName} agencyName={db.profile.agencyName} voice={i.elevenlabs} />
      <AppSync />
      <TimeZoneSync saved={db.profile.timeZone} />
      {mailOn && <MailHeartbeat />}
      {/* The daily video is switched on, or one is being made: nudge it along while the app is open. */}
      {(db.faceless?.daily?.on || db.faceless?.daily?.makingId) && <DailyHeartbeat />}
      {/* The Trading lab's paper bot is on: its evening run and morning check also run from the open app. */}
      {botOn && <TradingHeartbeat />}
    </div>
  );
}
