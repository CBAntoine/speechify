import { deleteVideo, dropClips, editVideo, rewordVideo, type VideoPatch } from "@/lib/faceless/make";
import { HttpError, readBody, route, type IdParams } from "@/lib/http";

export const maxDuration = 300;

/** Edit the script, title, description, tags, voice or music. */
export const PATCH = route(async (req: Request, { params }: IdParams) => {
  const video = await editVideo((await params).id, await readBody<VideoPatch>(req));
  return Response.json({ video });
});

/** { action: "reword" }: reword anything that still matches the model video. { action: "drop-clips" }: delete its clips to free space. */
export const POST = route(async (req: Request, { params }: IdParams) => {
  const b = await readBody<{ action?: string }>(req);
  const id = (await params).id;
  if (b.action === "reword") return Response.json({ video: await rewordVideo(id) });
  if (b.action === "drop-clips") return Response.json({ video: await dropClips(id) });
  throw new HttpError(400, "Unknown action");
});

export const DELETE = route(async (_req: Request, { params }: IdParams) => {
  await deleteVideo((await params).id);
  return Response.json({ ok: true });
});
