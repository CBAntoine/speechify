import { addFormat, type StudyRequest } from "@/lib/faceless/make";
import { readBody, route } from "@/lib/http";

// Faceless videos: study a video that works (its title, transcript and the
// owner's notes) and save its format. Behind the sign-in.

export const maxDuration = 300;

export const POST = route(async (req: Request) => {
  const format = await addFormat(await readBody<StudyRequest>(req));
  return Response.json({ format });
});
