import type { Metadata } from "next";
import { Suspense } from "react";
import { TradingLab } from "@/components/trading/TradingLab";
import { PageHead } from "@/components/ui";
import { alpacaItem } from "@/lib/setup";
import { labView } from "@/lib/trading/lab";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Trading lab" };

export default async function TradingPage() {
  const view = await labView();
  return (
    <div className="page">
      <PageHead title="Trading lab" sub="Find trading rules, prove them on days they've never seen, then run them with pretend money. Built one step at a time, and every step checks its own work." />
      <Suspense>
        <TradingLab initial={view} connect={{ ...alpacaItem(view.keys), optional: true, skipped: false }} />
      </Suspense>
    </div>
  );
}
