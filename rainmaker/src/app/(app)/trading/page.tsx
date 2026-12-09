import type { Metadata } from "next";
import { Suspense } from "react";
import { TradingLab } from "@/components/trading/TradingLab";
import { PageHead } from "@/components/ui";
import { alpacaItem, telegramItem, tiingoItem } from "@/lib/setup";
import { tiingoWords } from "@/lib/setup-server";
import { botView } from "@/lib/trading/bot";
import { labView } from "@/lib/trading/lab";
import { tiingoCheck, tiingoReady } from "@/lib/trading/tiingo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Trading lab" };

export default async function TradingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  // A Tiingo key this version of the app hasn't tried yet is tried once (one small request), so its steps can say
  // whether Tiingo takes it. The lab's view then reads that answer.
  if (tiingoReady()) await tiingoCheck({ ask: true }).catch(() => undefined);
  const view = await labView();
  const bot = await botView();
  return (
    <div className="page">
      <PageHead title="Trading lab" sub="Find trading rules, prove them on days they've never seen, then run them with pretend money. Built one step at a time, and every step checks its own work." />
      <Suspense>
        <TradingLab
          initial={view}
          connect={{ ...tiingoItem({ ready: view.keys.tiingo, check: tiingoWords(view.keys.tiingoCheck) }), optional: true, skipped: false }}
          alpaca={{ ...alpacaItem({ ready: view.keys.alpaca, live: view.keys.live }), optional: true, skipped: false }}
          bot={bot}
          alerts={{ ...telegramItem(bot.telegram), optional: true, skipped: false }}
          tab={typeof sp.tab === "string" ? sp.tab : undefined}
        />
      </Suspense>
    </div>
  );
}
