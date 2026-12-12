import { createJob, enqueue, listJobs } from "@/server/app";
import { guard } from "@/server/guard";
import { parseOptions } from "@/server/options";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const blocked = guard(req, "read");
  if (blocked) return blocked;
  return Response.json({ jobs: listJobs() });
}

const MAX_LINKS = 20;

/**
 * Start a job from a link: {"url": "https://…", "options": {...}}, or one job
 * per link with {"urls": ["https://…", …]} (same options for each).
 */
export async function POST(req: Request) {
  const blocked = guard(req);
  if (blocked) return blocked;
  const body = (await req.json().catch(() => null)) as { url?: unknown; urls?: unknown; options?: unknown } | null;
  const raw = Array.isArray(body?.urls) ? body.urls : [body?.url];
  const urls = [...new Set(raw.filter((u): u is string => typeof u === "string").map((u) => u.trim()).filter(Boolean))];
  if (!urls.length) return Response.json({ error: "Paste a link that starts with http:// or https://" }, { status: 400 });
  const bad = urls.find((u) => !/^https?:\/\/\S+$/i.test(u));
  if (bad) return Response.json({ error: `"${bad.slice(0, 80)}" isn't a link. Each one starts with http:// or https://` }, { status: 400 });
  if (urls.length > MAX_LINKS) return Response.json({ error: `${urls.length} links: start at most ${MAX_LINKS} at a time` }, { status: 400 });
  const options = parseOptions(body?.options);
  if (options.moments?.length && urls.length > 1) return Response.json({ error: "Your moments are timestamps in one VOD: give them with one link at a time" }, { status: 400 });
  const ids: string[] = [];
  for (const url of urls) {
    const job = createJob({ ...options, url });
    enqueue(job.id);
    ids.push(job.id);
  }
  return Response.json({ id: ids[0], ids }, { status: 201 });
}
