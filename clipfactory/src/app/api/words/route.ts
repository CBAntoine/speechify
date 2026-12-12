import { forgetFix, learnedFixes } from "@/server/app";
import { guard } from "@/server/guard";

export const dynamic = "force-dynamic";

/** Words you taught Clip Factory to spell right in every transcript. */
export async function GET(req: Request) {
  const blocked = guard(req, "read");
  if (blocked) return blocked;
  return Response.json({ fixes: learnedFixes() });
}

/** ?from=kai sennat → forget that fix. */
export async function DELETE(req: Request) {
  const blocked = guard(req);
  if (blocked) return blocked;
  const from = new URL(req.url).searchParams.get("from") ?? "";
  if (!from.trim()) return Response.json({ error: "Say which fix to forget" }, { status: 400 });
  return forgetFix(from) ? Response.json({ ok: true }) : Response.json({ error: "No such fix" }, { status: 404 });
}
