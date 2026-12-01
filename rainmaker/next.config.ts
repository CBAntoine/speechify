import { createHash } from "node:crypto";
import type { NextConfig } from "next";

// This app lives in a subfolder of a repo that has its own lockfile, so pin the
// project root here instead of letting Next.js guess.
const root = process.cwd();

// A short stamp for this build, baked into the server and the browser bundles
// so an app left open can tell that a newer version has been deployed
// (src/lib/build.ts). Vercel gives every deployment its own id and address;
// RM_BUILD sets a stamp by hand on other hosts. Without any of them (local
// development) there's no stamp and nothing is compared. It is never made up
// here (a clock, a random number): this file can be read more than once
// during a build, and two different stamps would look like a permanent update.
const deployment = (process.env.RM_BUILD || process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_URL || "").trim();
const build = deployment ? createHash("sha256").update(deployment).digest("hex").slice(0, 12) : "";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: { position: "bottom-right" },
  env: { NEXT_PUBLIC_RM_BUILD: build },
  // Load the Postgres driver from node_modules at runtime instead of bundling it.
  serverExternalPackages: ["postgres"],
  turbopack: { root },
  outputFileTracingRoot: root,
  // /hq serves this file from disk, so it has to ship with the server.
  outputFileTracingIncludes: { "/hq": ["./world/hq.html"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          // Location is used by "near me" search; the microphone by the store's
          // voice assistant and prospect demo pages. Nothing else.
          { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=(self)" },
        ],
      },
      {
        // Third-party files the app serves itself (public/vendor). Each folder
        // name carries a version and its files never change, so browsers may
        // keep them for a year.
        source: "/vendor/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        // Service worker: never cached, same-origin scripts only.
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
