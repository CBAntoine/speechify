import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

/** Plain on purpose: Next.js sends this along with every page, customers' maps included. */
export default function NotFound() {
  return (
    <main style={{ maxWidth: 560, margin: "0 auto", padding: "18vh 20px", font: "400 18px/1.6 'Inter Variable', system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 34, lineHeight: 1.15, marginBottom: 12 }}>That page isn&apos;t here</h1>
      <p>The address may have changed, or it was typed slightly wrong.</p>
      <p style={{ marginTop: 20, display: "flex", gap: 20, textDecoration: "underline", textUnderlineOffset: 4 }}>
        <Link href="/">Go to the map</Link>
        <Link href="/guides">Browse the guides</Link>
      </p>
    </main>
  );
}
