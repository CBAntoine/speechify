// Turns the standalone 3D page (world/hq.html) into the one the app serves
// at /hq. On its own the page loads Three.js and its fonts from public CDNs,
// which is what lets it run from a single file. Inside the app those come
// from the app itself (public/vendor), so the screen never waits on, or
// tells anything to, an outside server. The page is also handed its live
// feed, a way back, and the build that served it.

export type WorldHost = {
  /** Where the page polls for its numbers. */
  feed: string;
  pollSeconds: number;
  back: { href: string; label: string };
  /** The build serving the page; the feed reports the live one. See lib/build.ts. */
  build?: string;
};

const THREE_CDN = "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
const CONTROLS_CDN = "https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js";
const FONTS_CDN = /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/[^"]*">/;

/** The same files, served by the app. Folder names carry a version: they're cached for a year. */
export const LOCAL = {
  three: "/vendor/three-r128/three.min.js",
  controls: "/vendor/three-r128/OrbitControls.js",
  geist: "/vendor/fonts-1/geist-latin.woff2",
  inter: "/vendor/fonts-1/inter-latin.woff2",
} as const;

const face = (family: string, url: string) =>
  `@font-face{font-family:"${family}";font-style:normal;font-weight:100 900;font-display:swap;src:url("${url}") format("woff2")}`;
const FONTS_LOCAL = `<style>${face("Geist", LOCAL.geist)}${face("Inter", LOCAL.inter)}</style>`;

export function hostPage(html: string, host: WorldHost): string {
  // "<" is escaped so nothing in the settings can close the script tag.
  const settings = JSON.stringify(host).replace(/</g, "\\u003c");
  return html
    .replace(FONTS_CDN, () => FONTS_LOCAL)
    .replace(`src="${THREE_CDN}"`, () => `src="${LOCAL.three}"`)
    .replace(`src="${CONTROLS_CDN}"`, () => `src="${LOCAL.controls}"`)
    .replace("<body>", () => `<body>\n<script>window.BUSINESS_WORLD_HOST = ${settings};</script>`);
}

/** Every address outside the site that a page loads from: scripts, styles, images, fonts. */
export function outsideLoads(html: string): string[] {
  const found = new Set<string>();
  for (const m of html.matchAll(/<(?:script|link|img|iframe|source|video|audio)\b[^>]*?\s(?:src|href)=["']((?:https?:)?\/\/[^"']+)["']/gi)) found.add(m[1]);
  for (const m of html.matchAll(/url\(\s*["']?((?:https?:)?\/\/[^"')\s]+)/gi)) found.add(m[1]);
  for (const m of html.matchAll(/@import\s+["']((?:https?:)?\/\/[^"']+)["']/gi)) found.add(m[1]);
  return [...found];
}
