import { failure, searchJob } from "@/server/app";
import { guard } from "@/server/guard";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** ?q=what was said → where it's said in the VOD, how hot that moment was, and which short covers it. */
export async function GET(req: Request, { params }: Ctx) {
  const blocked = guard(req, "read");
  if (blocked) return blocked;
  const q = new URL(req.url).searchParams.get("q") ?? "";
  if (!q.trim()) return Response.json({ error: "Type something that was said" }, { status: 400 });
  try {
    return Response.json(searchJob((await params).id, q));
  } catch (err) {
    return failure(err);
  }
}
