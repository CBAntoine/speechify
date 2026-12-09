import type { Metadata } from "next";
import { headers } from "next/headers";
import { SetupList } from "@/components/setup/SetupList";
import { PageHead } from "@/components/ui";
import { setupSummary } from "@/lib/setup";
import { currentSetup } from "@/lib/setup-server";
import { siteUrlFrom } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Setup" };

export default async function SetupPage() {
  // This app's own address, so the Gmail step shows the exact address Google must send people back to. Asking:
  // with live Stripe keys, Stripe is asked whether the account is activated, for that step's tick.
  const items = await currentSetup(undefined, siteUrlFrom(await headers()), { ask: true });
  const { done, total, left } = setupSummary(items);
  return (
    <div className="page narrow-page">
      <PageHead
        title="Setup"
        sub={left.length ? `${done} of ${total} done. Each step below is in plain words, and most take a few minutes.` : "Everything is connected. Steps for anything you change later are kept here."}
      />
      <SetupList items={items} />
    </div>
  );
}
