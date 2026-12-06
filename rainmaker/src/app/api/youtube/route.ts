import { fail, readBody } from "@/lib/http";
import { readDb } from "@/lib/store";
import { disconnectYouTube, setYouTubeOptions, youtubeView } from "@/lib/youtube/post";

// The YouTube connection as the screens see it (never the key), the channel
// settings every post uses, and disconnecting. Connecting itself goes through
// Google's sign-in: /api/mail/google/start?for=youtube.

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json(youtubeView(await readDb()));
  } catch (err) {
    return fail(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const b = await readBody<{ privacy?: unknown; madeForKids?: unknown }>(req);
    return Response.json(await setYouTubeOptions(b));
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE() {
  try {
    return Response.json(await disconnectYouTube());
  } catch (err) {
    return fail(err);
  }
}
