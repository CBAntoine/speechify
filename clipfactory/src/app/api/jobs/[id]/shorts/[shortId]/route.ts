import { deleteShortAndPosts, editShortAndPosts, failure, renderAgain } from "@/server/app";
import { guard } from "@/server/guard";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; shortId: string }> };

const text = (v: unknown) => (typeof v === "string" ? v : undefined);
const seconds = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : Number(v));

/** Trim, retitle or rewrite a short: {start?, end?, snap?, title?, hook?, headline?, description?, hashtags?}. */
export async function PATCH(req: Request, { params }: Ctx) {
  const blocked = guard(req);
  if (blocked) return blocked;
  const { id, shortId } = await params;
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    const out = editShortAndPosts(id, shortId, {
      start: seconds(b.start),
      end: seconds(b.end),
      snap: b.snap === true,
      title: text(b.title),
      hook: text(b.hook),
      headline: text(b.headline),
      description: text(b.description),
      hashtags: Array.isArray(b.hashtags) ? b.hashtags.map(String) : typeof b.hashtags === "string" ? b.hashtags.split(/[\s,]+/) : undefined,
    });
    return Response.json(out);
  } catch (err) {
    return failure(err);
  }
}

/** {"action": "render"}: render it again as it is. */
export async function POST(req: Request, { params }: Ctx) {
  const blocked = guard(req);
  if (blocked) return blocked;
  const { id, shortId } = await params;
  const { action } = ((await req.json().catch(() => null)) ?? {}) as { action?: string };
  if (action !== "render") return Response.json({ error: "Unknown action" }, { status: 400 });
  try {
    return Response.json({ rendering: renderAgain(id, [shortId]) });
  } catch (err) {
    return failure(err);
  }
}

/** Delete the short, its files and its posts that haven't gone out. */
export async function DELETE(req: Request, { params }: Ctx) {
  const blocked = guard(req);
  if (blocked) return blocked;
  const { id, shortId } = await params;
  try {
    return Response.json(deleteShortAndPosts(id, shortId));
  } catch (err) {
    return failure(err);
  }
}
