import { after } from "next/server";
import { dailyStep, dailyVideo, dailyView, setDailyConfig } from "@/lib/faceless/daily";
import { dailyDue, waitingNote } from "@/lib/faceless/daily-plan";
import { HttpError, readBody, route } from "@/lib/http";
import { readBrief } from "@/lib/store";

// The daily video, for the screens: what it's set to and where today's has
// got to (GET), the owner's choices (PATCH), and two nudges (POST). "tick"
// is what the open app sends every minute or two: it starts or carries on
// the video when one is due, after answering, so the app never waits.
// "run" is the Make one now button.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const quiet = (err: unknown) => console.error("[rainmaker] daily video", err);

/** `?video=<id>`: that video as saved now. Otherwise the daily video's settings and progress. */
export const GET = route(async (req: Request) => {
  const id = new URL(req.url).searchParams.get("video");
  if (id) return Response.json({ video: await dailyVideo(id) });
  return Response.json(await dailyView());
});

export const PATCH = route(async (req: Request) => {
  return Response.json(await setDailyConfig(await readBody(req)));
});

export const POST = route(async (req: Request) => {
  const b = await readBody<{ action?: string }>(req);
  if (b.action === "tick") {
    // Decided from the brief: an open app with no video to work on costs the database almost nothing.
    const brief = await readBrief();
    const due = brief.videos.making || (brief.videos.daily && Boolean(dailyDue(Date.now(), brief.timeZone, brief.videos.day)));
    if (due) after(() => dailyStep({ budgetMs: 250_000 }).then(() => undefined, quiet));
    return Response.json({ started: due });
  }
  if (b.action === "run") {
    const view = await dailyView();
    if (view.needs) throw new HttpError(409, view.needs);
    if (!view.making && view.full) throw new HttpError(409, waitingNote(view.waiting.length));
    after(() => dailyStep({ force: true, budgetMs: 250_000 }).then(() => undefined, quiet));
    return Response.json({ ...view, busy: true });
  }
  throw new HttpError(400, "Unknown action");
});
