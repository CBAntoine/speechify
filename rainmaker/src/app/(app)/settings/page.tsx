import type { Metadata } from "next";
import { headers } from "next/headers";
import { SettingsForm } from "@/components/settings/SettingsForm";
import { PageHead } from "@/components/ui";
import { integrations } from "@/lib/config";
import { aiStatus } from "@/lib/brain";
import { NICHES } from "@/lib/niches";
import { pexelsEnabled } from "@/lib/faceless/stock";
import { xaiEnabled } from "@/lib/xai/video";
import { redditOAuth } from "@/lib/reddit/scan";
import { extraItems, setupSummary } from "@/lib/setup";
import { firecrawlEnabled } from "@/lib/firecrawl";
import { currentSetup, tiingoFacts } from "@/lib/setup-server";
import { siteUrlFrom } from "@/lib/site";
import { callbackUrl, googleConfigured } from "@/lib/mail/google";
import { alpacaLiveKey, alpacaReady } from "@/lib/trading/alpaca";
import { tiingoReady } from "@/lib/trading/tiingo";
import { telegramStatus } from "@/lib/trading/telegram";
import { readDb, storageInfo } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const db = await readDb();
  const i = integrations();
  const setup = setupSummary(await currentSetup(db));
  const yt = db.youtube?.account;
  // This app's own address, so the YouTube steps show the exact address Google must send people back to.
  const base = siteUrlFrom(await headers());
  // Telegram's chat and Tiingo's last answer, for the ticks on their steps. A Tiingo key this version of the app
  // hasn't tried yet is tried once (one small request).
  const [tg, tiingo] = await Promise.all([telegramStatus(), tiingoFacts(tiingoReady(), { ask: true })]);
  return (
    <div className="page">
      <PageHead title="Settings" sub="Tell Rainmaker about your agency. Everything it writes uses this." />
      <SettingsForm
        profile={db.profile}
        integrations={i}
        ai={await aiStatus()}
        niches={NICHES.map((n) => ({ id: n.id, label: n.label }))}
        storage={await storageInfo()}
        setup={{ done: setup.done, total: setup.total, left: setup.left.map((x) => ({ id: x.id, title: x.title })) }}
        extras={extraItems({
          places: i.googlePlaces,
          redditOfficial: redditOAuth(),
          pexels: pexelsEnabled(),
          grok: xaiEnabled(),
          firecrawl: firecrawlEnabled(),
          youtube: { keys: googleConfigured(), connected: Boolean(yt), channel: yt?.channelTitle, error: yt?.error, callback: callbackUrl(base) },
          tiingo,
          alpaca: { ready: alpacaReady(), live: alpacaLiveKey() },
          telegram: { token: tg.token, chat: tg.chat, name: tg.name, fromSettings: tg.fromSettings },
        })}
      />
    </div>
  );
}
