import { deleteVideo, editVideo, rewordVideo, type VideoPatch } from "@/lib/faceless/make";
import { HttpError, readBody, route, type IdParams } from "@/lib/http";

export const maxDuration = 300;

/** Edit the script, title, description, tags, voice or music. */
export const PATCH = route(async (req: Request, { params }: IdParams) => {
  const video = await editVideo((await params).id, await readBody<VideoPatch>(req));
  return Response.json({ video });
});

/** { action: "reword" }: reword anything that still matches the model video. */
export const POST = route(async (req: Request, { params }: IdParams) => {
  const b = await readBody<{ action?: string }>(req);
  if (b.action !== "reword") throw new HttpError(400, "Unknown action");
  return Response.json({ video: await rewordVideo((await params).id) });
});

export const DELETE = route(async (_req: Request, { params }: IdParams) => {
  await deleteVideo((await params).id);
  return Response.json({ ok: true });
});
