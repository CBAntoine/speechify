import { cookies } from "next/headers";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";
import { HttpError, route } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { recordVisit } from "@/lib/visits";

// Public: an open store tab checks in (once when it opens, then every minute
// while it's on screen), so the owner can see how many people are on the
// store. Anonymous: a random id for that tab, and nothing else is kept.

const BOT = /bot|crawl|spider|slurp|preview|monitor|headless|lighthouse|pingdom|scan/i;
const done = () => new Response(null, { status: 204 });

export const POST = route(async (req: Request) => {
  const agent = req.headers.get("user-agent") ?? "";
  if (!agent || BOT.test(agent)) return done();
  if (!rateLimit(`visit:${clientIp(req)}`, 40, 10 * 60_000)) return done();
  const body = (await req.json().catch(() => ({}))) as { id?: unknown };
  const id = typeof body.id === "string" && /^[a-z0-9]{12,32}$/.test(body.id) ? body.id : "";
  if (!id) throw new HttpError(400, "Bad visit id");
  // The owner looking at their own store isn't a visitor.
  const password = process.env.APP_PASSWORD;
  if (password && (await verifySession((await cookies()).get(SESSION_COOKIE)?.value, password))) return done();
  await recordVisit(id);
  return done();
});
