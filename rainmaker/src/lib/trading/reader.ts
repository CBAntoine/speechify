import "server-only";
import { hideAlpacaKeys } from "./alpaca";
import { botView, recentFills } from "./bot";
import { labView } from "./lab";
import { labReport, tradingGlance, tradingNews, type LabFacts, type ReportPart } from "./report";
import { hideTelegram } from "./telegram";
import { hideTiingoKey } from "./tiingo";

// The Trading lab for the copilot, read-only: the same views the lab's screens get, put into words by report.ts.
// Nothing here can act on the lab or the bot. Whatever leaves has any trace of a key, the Telegram token or the chat
// taken out first, though none should ever be there.

async function facts(): Promise<LabFacts> {
  const [lab, bot, fills] = await Promise.all([labView(), botView(), recentFills(30)]);
  return { lab, bot, fills };
}

async function hidden<T>(x: T): Promise<T> {
  return JSON.parse(await hideTelegram(hideTiingoKey(hideAlpacaKeys(JSON.stringify(x))))) as T;
}

/** One part of the lab in plain words, for the copilot's trading_lab tool. */
export async function readTradingLab(part: ReportPart): Promise<Record<string, unknown>> {
  return hidden(labReport(await facts(), part));
}

/** A glance at the lab for the app's snapshot. Undefined when it can't be read, so the rest of the snapshot still goes. */
export async function tradingSnapshot(): Promise<Record<string, unknown> | undefined> {
  try {
    const f = await facts();
    return await hidden(tradingGlance(f.lab, f.bot));
  } catch (err) {
    console.error("[rainmaker] trading snapshot", err instanceof Error ? err.message : "failed");
    return undefined;
  }
}

/** What the copilot's greeting says about the paper bot since `since` (the last day when there's none). */
export async function tradingGreeting(since: string | undefined, now = Date.now()): Promise<{ first: string[]; then: string[] }> {
  try {
    const [bot, fills] = await Promise.all([botView(), recentFills(50)]);
    const from = since ? Date.parse(since) : now - 86_400_000;
    return tradingNews(bot, fills, Number.isFinite(from) ? from : now - 86_400_000);
  } catch {
    return { first: [], then: [] };
  }
}
