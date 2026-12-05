import { makeVideo, type NewVideo } from "@/lib/faceless/make";
import { readBody, route } from "@/lib/http";

// Faceless videos: write a new script in a saved format. Behind the sign-in.

export const maxDuration = 300;

export const POST = route(async (req: Request) => {
  const video = await makeVideo(await readBody<NewVideo>(req));
  return Response.json({ video });
});
