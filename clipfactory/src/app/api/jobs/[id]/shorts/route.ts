import { addMoments, addShort, failure } from "@/server/app";
import { guard } from "@/server/guard";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Make a short from any part of the VOD. Either {start, end, title?, hook?,
 * snap?} in seconds, or {text: "12:30-13:05 the clutch; 1:02:00+40"} for
 * several at once. Only the new shorts are rendered.
 */
export async function POST(req: Request, { params }: Ctx) {
  const blocked = guard(req);
  if (blocked) return blocked;
  const id = (await params).id;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    if (typeof body.text === "string") return Response.json(addMoments(id, body.text));
    const { short, overlaps } = addShort(id, {
      start: Number(body.start),
      end: Number(body.end),
      title: typeof body.title === "string" ? body.title : undefined,
      hook: typeof body.hook === "string" ? body.hook : undefined,
      snap: body.snap === false ? false : undefined,
    });
    return Response.json({ added: [short], overlaps, errors: [] });
  } catch (err) {
    return failure(err);
  }
}
