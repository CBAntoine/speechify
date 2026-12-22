import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import "@fontsource-variable/inter";
import "./base.css";
import { SITE } from "@/lib/site";

/**
 * Only what every page shares. The game site and the talking maps bring their own headers,
 * colours and metadata, in (site)/layout.tsx and (maps)/layout.tsx, so a customer's map
 * never carries the game site's name.
 */
export const metadata: Metadata = { metadataBase: new URL(SITE.url) };

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        {/* Cookie-free visitor counts; switch on under Analytics in the Vercel project. */}
        <Analytics />
      </body>
    </html>
  );
}
