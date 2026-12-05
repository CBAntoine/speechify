import { recordClick } from "@/lib/mail/tracking";

// A link in an email: count the click, then go where the link goes. Only to
// the links that email had (so this can't be used to send people elsewhere).

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const url = new URL(req.url).searchParams.get("u") ?? "";
  const target = await recordClick((await params).token, url).catch(() => undefined);
  if (!target) return new Response("This link has expired.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  return new Response(null, { status: 302, headers: { location: target, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
