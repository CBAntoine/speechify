import type { Metadata } from "next";
import Link from "next/link";
import "./share.css";
import CopyBox from "@/components/tour/CopyBox";
import PrintButton from "@/components/tour/PrintButton";
import { MAPS, mapBySlug } from "@/lib/server/maps";
import { qrPath } from "@/lib/server/qr";
import { createTourGuide } from "@/lib/tour-brain";
import { SITE } from "@/lib/site";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => MAPS.map((m) => ({ slug: m.slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const map = mapBySlug((await params).slug)!;
  return { title: { absolute: `Share: ${map.name}` }, robots: { index: false }, alternates: { canonical: `/m/${map.slug}/share` } };
}

/** Everything a customer needs to put their map in front of people: the link, a poster with a QR code, and the embed code. */
export default async function SharePage({ params }: Props) {
  const map = mapBySlug((await params).slug)!;
  const url = `${SITE.url}/m/${map.slug}`;
  const qr = qrPath(url);
  const embed = `<iframe src="${SITE.url}/embed/${map.slug}" title="${map.name.replace(/"/g, "&quot;")}" width="100%" height="640" style="border:0;border-radius:16px" allow="microphone; geolocation; screen-wake-lock" loading="lazy"></iframe>`;
  return (
    <div className="kit">
      <header className="kit__top">
        <h1>Share the {map.name}</h1>
        <p>
          Three ways to put it in front of people. <Link href={`/m/${map.slug}`}>Open the map</Link>
        </p>
      </header>

      <section>
        <h2>Send the link</h2>
        <CopyBox text={url} label="link" />
      </section>

      <section>
        <h2>Put it on your website</h2>
        <p>Paste this where the map should go. It works in WordPress, Squarespace, Wix and Shopify, in a block for custom HTML or embeds.</p>
        <CopyBox text={embed} label="code" />
      </section>

      <section className="kit__print">
        <h2>Print the poster</h2>
        <p>For a front desk, a window or a tour bus. It fills one sheet of paper.</p>
        <div className="kit__buttons">
          <PrintButton />
          <a href={`/m/${map.slug}/qr.svg`} download={`${map.slug}-qr.svg`}>
            Download just the QR code
          </a>
        </div>
      </section>

      <article className="poster" aria-label="Poster">
        <h2>{map.name}</h2>
        <p className="poster__line">Point your camera here, then ask the map out loud.</p>
        <svg viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" role="img" aria-label={`QR code for ${url}`}>
          <path fill="#fff" d={`M0 0h${qr.size}v${qr.size}H0z`} />
          <path fill="#000" d={qr.d} />
        </svg>
        <ul>
          {["What's near me?", ...createTourGuide(map).start].slice(0, 3).map((q) => (
            <li key={q}>&ldquo;{q}&rdquo;</li>
          ))}
        </ul>
        <p className="poster__url">{url.replace(/^https?:\/\//, "")}</p>
      </article>
    </div>
  );
}
