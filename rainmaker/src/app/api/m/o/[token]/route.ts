import { after } from "next/server";
import { PIXEL, recordOpen } from "@/lib/mail/tracking";

// The tiny picture in an email: loading it counts as an open. (Some email
// apps load pictures by themselves, and some never do, so opens are a rough
// guide; replies and clicks are the sure signs.)

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token.replace(/\.gif$/, "");
  after(() => recordOpen(token).catch(() => undefined));
  return new Response(PIXEL, {
    headers: {
      "content-type": "image/gif",
      "cache-control": "no-store, no-cache, must-revalidate, private",
      "content-length": String(PIXEL.byteLength),
    },
  });
}
