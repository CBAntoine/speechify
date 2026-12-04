import type { NextConfig } from 'next';

// This app lives in a subfolder of a repo that has its own lockfile, so pin the
// project root instead of letting Next.js guess.
const root = process.cwd();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  turbopack: {
    root,
    rules: { '*.css': { loaders: ['@tailwindcss/turbopack'] } },
  },
  outputFileTracingRoot: root,
  // Lets your phone load the dev server over Wi-Fi (http://192.168.x.x:3300).
  // Only affects `next dev`. If your network uses other addresses, the dev server
  // logs the exact entry to add.
  allowedDevOrigins: ['192.168.*.*', '10.*.*.*', '172.20.10.*'],
};

export default nextConfig;
