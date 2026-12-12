import { failure, fixWordsAndPosts, jobFixes, learnedFixes, transcriptOf } from "@/server/app";
import { guard } from "@/server/guard";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * The fixes this job uses (its own, and the ones learned from every job).
 * With ?start=&end= (seconds), also what's said in that range, word by word.
 */
export async function GET(req: Request, { params }: Ctx) {
  const blocked = guard(req, "read");
  if (blocked) return blocked;
  const id = (await params).id;
  const q = new URL(req.url).searchParams;
  const start = Number(q.get("start"));
  const end = Number(q.get("end"));
  const said =
    q.has("start") && q.has("end") && Number.isFinite(start) && Number.isFinite(end)
      ? transcriptOf(id)
          .words.filter((w) => w.e > start && w.s < end)
          .slice(0, 800)
          .map((w) => ({ w: w.w, s: w.s, e: w.e }))
      : undefined;
  return Response.json({ job: jobFixes(id), learned: learnedFixes(), ...(said ? { said } : {}) });
}

/**
 * {fixes: [{from: "kai sennat", to: "Kai Cenat"}], remember?: true, render?: true}:
 * fix a misheard word everywhere in this job. Shorts that show it render
 * again; with remember (the default) every later transcript is fixed too.
 */
export async function POST(req: Request, { params }: Ctx) {
  const blocked = guard(req);
  if (blocked) return blocked;
  const id = (await params).id;
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const fixes = Array.isArray(b.fixes) ? b.fixes : typeof b.from === "string" ? [{ from: b.from, to: b.to }] : [];
  try {
    return Response.json(fixWordsAndPosts(id, fixes, { remember: b.remember !== false, render: b.render !== false }));
  } catch (err) {
    return failure(err);
  }
}
