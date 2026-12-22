import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  // The voice guide needs the microphone on our own origin only.
  { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Yes/no switches worked out at build time, so the browser knows what's on offer
  // without ever seeing a key. Add a key in Vercel, redeploy, and the feature appears.
  env: {
    NEXT_PUBLIC_PASS_ON_SALE: process.env.STRIPE_SECRET_KEY ? "1" : "",
    NEXT_PUBLIC_ENQUIRIES_ON: process.env.RESEND_API_KEY && process.env.ENQUIRIES_TO ? "1" : "",
    NEXT_PUBLIC_NEWSLETTER_ON: process.env.RESEND_API_KEY && process.env.RESEND_SEGMENT_ID ? "1" : "",
    NEXT_PUBLIC_SUBMISSIONS_ON: process.env.GITHUB_SUBMISSIONS_TOKEN && process.env.GITHUB_SUBMISSIONS_REPO ? "1" : "",
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  /** Early pins that better-sourced finds have replaced. People may have shared the old links. */
  async redirects() {
    const moved = {
      "kelly-county-ufo": "/locations/alien-ufo-questline",
      "grassrivers-underwater-loot": "/locations/underwater-discoveries",
      "keys-wreck-dive": "/locations/kenton-shipwreck-treasures",
      "kalaga-summit-watch": "/locations/gliding-man",
      "grassrivers-wildlife": "/gta-6-animals",
      "vice-rooftop-sweep": "/gta-6-collectibles",
    };
    return Object.entries(moved).map(([id, destination]) => ({ source: `/locations/${id}`, destination, permanent: true }));
  },
};

export default nextConfig;
