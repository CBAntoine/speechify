import { pictureScene, voiceScene } from "@/lib/faceless/make";
import { HttpError, readBody, route } from "@/lib/http";

// Make one scene's voice or picture. The screen calls this scene by scene,
// a few at a time, so each call stays well inside the time limit.

export const maxDuration = 300;

type Params = { params: Promise<{ id: string; sceneId: string }> };

export const POST = route(async (req: Request, { params }: Params) => {
  const { id, sceneId } = await params;
  const b = await readBody<{ make?: string }>(req);
  if (b.make === "voice") return Response.json({ scene: await voiceScene(id, sceneId) });
  if (b.make === "picture") return Response.json({ scene: await pictureScene(id, sceneId) });
  throw new HttpError(400, "Say what to make: voice or picture");
});
