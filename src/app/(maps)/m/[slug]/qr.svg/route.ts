import { MAPS } from "@/lib/server/maps";
import { qrSvg } from "@/lib/server/qr";
import { SITE } from "@/lib/site";

export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = () => MAPS.map((m) => ({ slug: m.slug }));

/** The map's QR code, sharp at any print size. */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return new Response(qrSvg(`${SITE.url}/m/${slug}`), { headers: { "Content-Type": "image/svg+xml", "Content-Disposition": `inline; filename="${slug}-qr.svg"` } });
}
