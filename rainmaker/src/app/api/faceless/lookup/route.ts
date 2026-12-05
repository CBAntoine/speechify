import { youtubeInfo } from "@/lib/faceless/make";
import { route } from "@/lib/http";

// A YouTube link's title and channel, to fill in the "Study a video" form.

export const GET = route(async (req: Request) => {
  const url = new URL(req.url).searchParams.get("url") ?? "";
  return Response.json(await youtubeInfo(url));
});
