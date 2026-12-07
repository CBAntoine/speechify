import "server-only";
import { cache } from "react";
import { backgroundAddress, backgroundState, hostPass } from "@/lib/background/check";
import { agoText, checkStatus } from "@/lib/background/plan";
import { integrations } from "@/lib/config";
import { callbackUrl, googleConfigured } from "@/lib/mail/google";
import { siteUrlStatic } from "@/lib/site";
import { readDb, storageInfo } from "@/lib/store";
import type { Db } from "@/lib/types";
import { brainFactsOf, statusOf } from "./brain-words";
import { setupItems, type BackgroundFacts, type SetupItem } from "./setup";

/** Whether the outside scheduler's checks are arriving. One small read, shared by everything on a page that asks. */
const arrivals = cache(() => backgroundState().catch(() => undefined));

/** The background checks, as Setup and the screens that say when things run need them. */
export async function backgroundFacts(base?: string): Promise<BackgroundFacts> {
  const now = Date.now();
  const status = checkStatus(await arrivals(), now);
  return { address: backgroundAddress(base), state: status.state, last: status.lastAt ? agoText(status.lastAt, now) : undefined, everyMin: status.everyMin, pass: Boolean(hostPass()) };
}

/** True when the app is being woken while it's closed, so emails and the morning jobs don't wait for the owner. */
export async function worksWhileClosed(): Promise<boolean> {
  const { state } = checkStatus(await arrivals(), Date.now());
  return state === "on" || state === "often";
}

/** The Trading lab's paper bot is on, so the open app nudges it along too. */
export async function paperBotOn(): Promise<boolean> {
  return Boolean((await arrivals())?.trading);
}

/** The setup list for this deployment, from its settings and the database. `base`: this app's address. */
export async function currentSetup(db?: Db, base?: string): Promise<SetupItem[]> {
  const [d, storage, background] = await Promise.all([db ?? readDb(), storageInfo(), backgroundFacts(base)]);
  const i = integrations();
  const ai = statusOf(brainFactsOf(d.brain, i));
  return setupItems({
    profile: d.profile,
    claude: i.claude,
    elevenlabs: i.elevenlabs,
    brain: ai.use,
    claudeDown: ai.down?.why,
    claudeCovered: ai.covering,
    stripe: i.stripe,
    stripeMode: i.stripeMode,
    paypal: i.paypal,
    paypalMode: i.paypalMode,
    gmail: { keys: googleConfigured(), connected: Boolean(d.mail?.account), error: d.mail?.account?.error },
    gmailCallback: (base ?? siteUrlStatic()) ? callbackUrl((base ?? siteUrlStatic())!) : undefined,
    cron: i.cron,
    autopilotOn: d.autopilot.config.enabled,
    background,
    passwordSet: Boolean(process.env.APP_PASSWORD),
    storageSaved: storage.persistent,
    skipped: d.setup?.skipped ?? [],
  });
}
