import type { Metadata } from "next";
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
import { currentSetup } from "@/lib/setup-server";
import { readDb, storageInfo } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const db = await readDb();
  const i = integrations();
  const setup = setupSummary(await currentSetup(db));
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
        extras={extraItems({ places: i.googlePlaces, redditOfficial: redditOAuth(), pexels: pexelsEnabled(), grok: xaiEnabled(), firecrawl: firecrawlEnabled() })}
      />
    </div>
  );
}
