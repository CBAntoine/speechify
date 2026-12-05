import "server-only";
import { integrations } from "@/lib/config";
import { readDb, storageInfo } from "@/lib/store";
import type { Db } from "@/lib/types";
import { setupItems, type SetupItem } from "./setup";

/** The setup list for this deployment, from its settings and the database. */
export async function currentSetup(db?: Db): Promise<SetupItem[]> {
  const [d, storage] = await Promise.all([db ?? readDb(), storageInfo()]);
  const i = integrations();
  return setupItems({
    profile: d.profile,
    claude: i.claude,
    elevenlabs: i.elevenlabs,
    brain: d.brain?.use ?? "claude",
    stripe: i.stripe,
    stripeMode: i.stripeMode,
    paypal: i.paypal,
    paypalMode: i.paypalMode,
    resend: i.resend,
    cron: i.cron,
    autopilotOn: d.autopilot.config.enabled,
    passwordSet: Boolean(process.env.APP_PASSWORD),
    storageSaved: storage.persistent,
    skipped: d.setup?.skipped ?? [],
  });
}
