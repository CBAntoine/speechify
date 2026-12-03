import Link from "next/link";
import { headers } from "next/headers";
import { after } from "next/server";
import { AppSync } from "@/components/AppSync";
import { Sidebar } from "@/components/Sidebar";
import { Copilot } from "@/components/copilot/Copilot";
import { integrations } from "@/lib/config";
import { ensureStripeWebhook } from "@/lib/payments/auto-webhook";
import { shouldAutoConnectWebhook } from "@/lib/payments/encode";
import { setupSummary } from "@/lib/setup";
import { currentSetup } from "@/lib/setup-server";
import { stripeKeyMark } from "@/lib/payments/stripe";
import { siteUrlFrom } from "@/lib/site";
import { readDb, storageInfo } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [db, storage, h] = await Promise.all([readDb(), storageInfo(), headers()]);
  const i = integrations();
  const setupLeft = setupSummary(await currentSetup(db)).left.length;
  // A Stripe key that has no webhook yet (new, or the test account swapped for the live one): register it
  // once the page is on its way, so the owner never has to. See lib/payments/auto-webhook.ts.
  const base = siteUrlFrom(h);
  if (shouldAutoConnectWebhook({ keyMark: stripeKeyMark(), envSecret: Boolean(process.env.STRIPE_WEBHOOK_SECRET), saved: db.payments.stripe, base, now: Date.now() })) {
    after(() => ensureStripeWebhook(base));
  }
  const inbox = db.drafts.filter((d) => d.status === "pending").length;
  return (
    <div className="app">
      <Sidebar inbox={inbox} agencyName={db.profile.agencyName} canSignOut={Boolean(process.env.APP_PASSWORD)} setupLeft={setupLeft} />
      <main className="main">
        {!storage.persistent && (
          <Link href="/setup#storage" className="storage-warning">
            Your data isn&apos;t saved permanently yet. See how to keep it →
          </Link>
        )}
        {children}
      </main>
      <Copilot ownerName={db.profile.ownerName} agencyName={db.profile.agencyName} voice={i.elevenlabs} />
      <AppSync />
    </div>
  );
}
