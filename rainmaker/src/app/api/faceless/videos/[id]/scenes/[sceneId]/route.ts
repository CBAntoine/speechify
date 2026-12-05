import { clipScene, pictureScene, voiceScene } from "@/lib/faceless/make";
import { HttpError, readBody, route } from "@/lib/http";

// Make one scene's voice, picture or animated clip. The screen calls this
// scene by scene, a few at a time, so each call stays well inside the time
// limit. A clip takes Grok a minute or more: the call waits up to `wait`
// seconds and says it's still pending, and the screen asks again.

export const maxDuration = 300;

type Params = { params: Promise<{ id: string; sceneId: string }> };

export const POST = route(async (req: Request, { params }: Params) => {
  const { id, sceneId } = await params;
  const b = await readBody<{ make?: string; wait?: number; again?: boolean; resume?: boolean }>(req);
  if (b.make === "voice") return Response.json({ scene: await voiceScene(id, sceneId) });
  if (b.make === "picture") return Response.json({ scene: await pictureScene(id, sceneId) });
  if (b.make === "clip") return Response.json(await clipScene(id, sceneId, { wait: Number(b.wait) || 0, again: b.again === true, resume: b.resume === true }));
  throw new HttpError(400, "Say what to make: voice, picture or clip");
});
