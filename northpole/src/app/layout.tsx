import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/playfair-display";
import "@fontsource-variable/playfair-display/wght-italic.css";
import "./globals.css";

const site = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3200";

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: "North Pole Calling: a personal Santa call for your family", template: "%s · North Pole Calling" },
  description:
    "A five-minute, personalised story call with Santa, set up by you. Santa knows your child's name and proudest moment, and takes them on a North Pole adventure. AI-powered, parent-controlled.",
  applicationName: "North Pole Calling",
  openGraph: {
    title: "The North Pole is calling.",
    description: "A personal Santa story call, made for your family. Set up in two minutes.",
    type: "website",
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#1d4a33",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
