import { HttpError, readBody, route } from "@/lib/http";
import { labView, repickAt, runStep, saveSettings } from "@/lib/trading/lab";

// The Trading lab, for its screen: everything it shows (GET), and the
// owner's actions (POST): saving the settings, running one research step,
// and asking what a repick would choose as of any date. A step answers when
// it has finished and been saved with its check and fingerprint.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = route(async () => Response.json(await labView()));

export const POST = route(async (req: Request) => {
  const b = await readBody<{ action?: string; step?: unknown; settings?: Record<string, unknown>; date?: unknown }>(req);
  if (b.action === "settings") {
    await saveSettings(b.settings && typeof b.settings === "object" ? b.settings : {});
    return Response.json(await labView());
  }
  if (b.action === "run") return Response.json(await runStep(b.step));
  if (b.action === "repick-at") return Response.json({ repick: await repickAt(b.date) });
  throw new HttpError(400, "Unknown action");
});
