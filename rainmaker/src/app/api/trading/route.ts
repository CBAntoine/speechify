import { HttpError, readBody, route } from "@/lib/http";
import { adoptAccount, botView, dryRun, eveningRun, liquidate, morningCheck, pauseBot, refreshAccount, resetBot, resumeBot, runBotChecks, runDrill, startBot, stopBot, tradingTick } from "@/lib/trading/bot";
import { labView, repickAt, runStep, saveSettings } from "@/lib/trading/lab";
import { sendTelegram, telegramCode, telegramConnect, telegramForget } from "@/lib/trading/telegram";

// The Trading lab, for its screen: everything it shows (GET), and the
// owner's actions (POST). The research half: saving the settings, running
// one step, asking what a repick would choose as of any date. The paper
// bot: its checks, starting and stopping it, pausing, selling everything,
// running its evening run or morning check by hand, and trying a run with
// nothing sent. Every action answers when it has finished and been saved.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * The paper bot isn't open yet. Its server code is in the tree, but nothing
 * here answers for it until its screen and its end-to-end tests are in: an
 * order-placing path nobody has watched run stays shut, pretend money or not.
 */
const BOT_OPEN: boolean = false;

export const GET = route(async (req: Request) => {
  if (BOT_OPEN && new URL(req.url).searchParams.get("part") === "bot") return Response.json(await botView());
  return Response.json(await labView());
});

type Body = { action?: string; step?: unknown; settings?: Record<string, unknown>; date?: unknown; whatIf?: unknown };

/** The paper bot's actions that change something and then show the bot again. */
const BOT: Record<string, () => Promise<unknown>> = {
  "bot-refresh": refreshAccount,
  "bot-checks": runBotChecks,
  "bot-drill": runDrill,
  "bot-start": startBot,
  "bot-stop": stopBot,
  "bot-pause": pauseBot,
  "bot-resume": resumeBot,
  "bot-liquidate": liquidate,
  "bot-reset": resetBot,
  "bot-adopt": adoptAccount,
  "telegram-code": telegramCode,
  "telegram-connect": telegramConnect,
  "telegram-forget": telegramForget,
  "telegram-test": () => sendTelegram("Rainmaker paper bot: this is a test alert. If you can read it, alerts are working."),
};

export const POST = route(async (req: Request) => {
  const b = (await readBody<Body | null>(req)) ?? {};
  if (b.action === "settings") {
    await saveSettings(b.settings && typeof b.settings === "object" ? b.settings : {});
    return Response.json(await labView());
  }
  if (b.action === "run") return Response.json(await runStep(b.step));
  // The answer, whether it went in the ledger, and the screen again: the ledger's list may have grown.
  if (b.action === "repick-at") return Response.json({ ...(await repickAt(b.date)), view: await labView() });

  if (!BOT_OPEN) throw new HttpError(400, "Unknown action");
  // The open app's heartbeat: whatever is due right now, the same as the background check does.
  if (b.action === "tick") return Response.json(await tradingTick({ deadline: Date.now() + 200_000 }));
  if (b.action === "bot-evening") return Response.json({ report: await eveningRun(true), bot: await botView() });
  if (b.action === "bot-morning") return Response.json({ report: await morningCheck(true), bot: await botView() });
  if (b.action === "bot-dry") return Response.json({ report: await dryRun({ asOf: b.date, whatIf: b.whatIf }), bot: await botView() });
  const act = b.action ? BOT[b.action] : undefined;
  if (act) {
    await act();
    return Response.json({ bot: await botView() });
  }
  throw new HttpError(400, "Unknown action");
});
