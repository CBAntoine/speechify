import type { Metadata } from "next";
import { SetupList } from "@/components/setup/SetupList";
import { PageHead } from "@/components/ui";
import { setupSummary } from "@/lib/setup";
import { currentSetup } from "@/lib/setup-server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Setup" };

export default async function SetupPage() {
  const items = await currentSetup();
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
