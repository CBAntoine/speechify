import { fail, HttpError, readBody } from "@/lib/http";
import { YouTubeError } from "@/lib/youtube/client";
import { PIECE } from "@/lib/youtube/plan";
import { beginPost, cancelPost, postProgress, sendPostPiece } from "@/lib/youtube/post";

// Posting a video to YouTube from the device that made it:
//   POST                     start (answers with the size of a piece)
//   PUT  ?v=<id>&at=<byte>   one piece of the file, sent on to YouTube
//   GET  ?v=<id>             where it has got to, to carry on after a break
//                            (&stopping=1 after Cancel: what became of it)
//   DELETE ?v=<id>           give up (answers whether anything can still appear)
// A piece is 4 MB, the most the hosting takes in one request.

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Problems carry a code, so the screen knows whether to carry on, start over or stop. */
function answer(err: unknown): Response {
  if (err instanceof YouTubeError) return Response.json({ error: err.message, code: err.code }, { status: err.status });
  return fail(err);
}

const videoId = (req: Request): string => {
  const id = new URL(req.url).searchParams.get("v") ?? "";
  if (!/^[A-Za-z0-9_-]{3,60}$/.test(id)) throw new HttpError(400, "Which video?");
  return id;
};

export async function POST(req: Request) {
  try {
    const b = await readBody<{ videoId?: unknown; size?: unknown; type?: unknown; synthetic?: unknown; again?: unknown }>(req);
    if (typeof b.videoId !== "string" || !/^[A-Za-z0-9_-]{3,60}$/.test(b.videoId)) throw new HttpError(400, "Which video?");
    return Response.json(await beginPost(b.videoId, b));
  } catch (err) {
    return answer(err);
  }
}

export async function PUT(req: Request) {
  try {
    const id = videoId(req);
    const at = Number(new URL(req.url).searchParams.get("at"));
    if (Number(req.headers.get("content-length") ?? 0) > PIECE) throw new HttpError(413, "That piece is too big to send on.");
    const bytes = new Uint8Array(await req.arrayBuffer());
    return Response.json(await sendPostPiece(id, at, bytes));
  } catch (err) {
    return answer(err);
  }
}

export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    return Response.json(await postProgress(videoId(req), q.get("since") ?? undefined, q.get("stopping") === "1"));
  } catch (err) {
    return answer(err);
  }
}

export async function DELETE(req: Request) {
  try {
    return Response.json({ ok: true, ...(await cancelPost(videoId(req))) });
  } catch (err) {
    return answer(err);
  }
}
