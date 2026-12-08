import { HttpError, readBody, route } from "@/lib/http";
import { adoptAccount, botView, dryRun, eveningRun, liquidate, morningCheck, pauseBot, refreshAccount, resetBot, restartPractice, resumeBot, runBotChecks, runDrill, startBot, stopBot, tradingTick } from "@/lib/trading/bot";
import { BrokerError } from "@/lib/trading/brokertypes";
import { labView, repickAt, runStep, saveSettings } from "@/lib/trading/lab";
import { sendTelegram, telegramCode, telegramConnect, telegramForget } from "@/lib/trading/telegram";

// The Trading lab, for its screen: everything it shows (GET), and the
// owner's actions (POST). The research half: saving the settings, running
// one step, asking what a repick would choose as of any date. The paper
// bot: its checks, starting and stopping it, pausing, selling everything,
// running its evening run or morning check by hand, trying a run with
// nothing sent, and starting the practice account over. Every action answers when it has finished and been saved.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = route(async (req: Request) => {
  if (new URL(req.url).searchParams.get("part") === "bot") return Response.json(await botView());
  return Response.json(await labView());
});

type Body = { action?: string; step?: unknown; settings?: Record<string, unknown>; date?: unknown; whatIf?: unknown };

/** The paper bot's actions that change something and then show the bot again, with what they did when they say it. */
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
  "practice-restart": restartPractice,
  "telegram-code": telegramCode,
  "telegram-connect": telegramConnect,
  "telegram-forget": telegramForget,
  "telegram-test": () => sendTelegram("Rainmaker paper bot: this is a test alert. If you can read it, alerts are working."),
};

export const POST = route(async (req: Request) => {
  try {
    return await act(req);
  } catch (err) {
    // The account's or the price source's own trouble reaches the screen in its plain words, not as a fault of the app.
    if (err instanceof BrokerError) throw new HttpError(err.code === "no_keys" ? 409 : err.code === "busy" ? 429 : 502, err.message);
    throw err;
  }
});

async function act(req: Request): Promise<Response> {
  const b = (await readBody<Body | null>(req)) ?? {};
  if (b.action === "settings") {
    await saveSettings(b.settings && typeof b.settings === "object" ? b.settings : {});
    return Response.json(await labView());
  }
  if (b.action === "run") return Response.json(await runStep(b.step));
  // The answer, whether it went in the ledger, and the screen again: the ledger's list may have grown.
  if (b.action === "repick-at") return Response.json({ ...(await repickAt(b.date)), view: await labView() });

  // The open app's heartbeat: whatever is due right now, the same as the background check does.
  if (b.action === "tick") return Response.json(await tradingTick({ deadline: Date.now() + 200_000 }));
  if (b.action === "bot-evening") return Response.json({ report: await eveningRun(true), bot: await botView() });
  if (b.action === "bot-morning") return Response.json({ report: await morningCheck(true), bot: await botView() });
  if (b.action === "bot-dry") return Response.json({ report: await dryRun({ asOf: b.date, whatIf: b.whatIf }), bot: await botView() });
  const run = typeof b.action === "string" && Object.hasOwn(BOT, b.action) ? BOT[b.action] : undefined;
  if (run) {
    const said = await run();
    return Response.json({ bot: await botView(), ...(typeof said === "string" ? { said } : {}) });
  }
  throw new HttpError(400, "Unknown action");
}
