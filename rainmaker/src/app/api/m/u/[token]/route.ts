import { unsubscribeByToken } from "@/lib/mail/tracking";
import { siteUrl } from "@/lib/site";

// Unsubscribe. Email apps' own "Unsubscribe" button posts here with
// List-Unsubscribe=One-Click (RFC 8058) and gets a plain OK; the button on
// the unsubscribe page posts a form and is sent back to that page.

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ token: string }> };

export async function POST(req: Request, { params }: Params) {
  const token = (await params).token;
  const body = await req.text().catch(() => "");
  const oneClick = /List-Unsubscribe=One-Click/i.test(body);
  const r = await unsubscribeByToken(token, oneClick ? "one-click" : "link").catch(() => ({ ok: false }));
  if (oneClick) return new Response(r.ok ? "Unsubscribed" : "Unknown link", { status: r.ok ? 200 : 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  return Response.redirect(`${siteUrl(req)}/u/${encodeURIComponent(token)}?done=${r.ok ? "1" : "0"}`, 303);
}

export async function GET(req: Request, { params }: Params) {
  return Response.redirect(`${siteUrl(req)}/u/${encodeURIComponent((await params).token)}`, 303);
}
