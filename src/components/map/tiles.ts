/** Street tiles and label fonts, shared by the game map and the talking-map demo. */

/**
 * Street-level detail from an OpenMapTiles-schema vector source: every street,
 * building, park, shop and house number in real-world Florida
 * (default: OpenFreeMap — free, no key; data © OpenStreetMap contributors).
 * Set NEXT_PUBLIC_STREET_TILES_URL to your own TileJSON (or "off").
 */
export const STREET_TILES_URL =
  process.env.NEXT_PUBLIC_STREET_TILES_URL === "off"
    ? ""
    : process.env.NEXT_PUBLIC_STREET_TILES_URL || "https://tiles.openfreemap.org/planet";

export const STREET_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';

/** Deepest zoom with streets: house-number level. */
export const STREET_MAX_ZOOM = 19;

const LATIN = ["U+0000-00FF", "U+0131", "U+0152-0153", "U+02BB-02BC", "U+02C6", "U+02DA", "U+02DC", "U+0304", "U+0308", "U+0329", "U+2000-206F", "U+20AC", "U+2122", "U+2191", "U+2193", "U+2212", "U+2215", "U+FEFF", "U+FFFD"];
const LATIN_EXT = ["U+0100-02BA", "U+02BD-02C5", "U+02C7-02CC", "U+02CE-02D7", "U+02DD-02FF", "U+1D00-1DBF", "U+1E00-1E9F", "U+1EF2-1EFF", "U+2020", "U+20A0-20AB", "U+20AD-20C0", "U+2113", "U+2C60-2C7F", "U+A720-A7FF"];

/** Label fonts are self-hosted and rasterised in the browser, so there is no glyph server. */
export function fontFaces() {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const face = (name: string) => [
    { url: `${origin}/vendor/fonts/${name}-latin.woff2`, "unicode-range": LATIN },
    { url: `${origin}/vendor/fonts/${name}-latin-ext.woff2`, "unicode-range": LATIN_EXT },
  ];
  return { Inter: face("inter"), Unbounded: face("unbounded") };
}
