import "server-only";
import { HttpError } from "@/lib/http";
import { notConnected } from "@/lib/setup";

// Free stock photos from Pexels for Faceless videos. Pexels asks for a link
// to Pexels where its photos are shown and for photographers to be credited:
// the screen links to Pexels and the YouTube description names them. The
// API allows 200 searches an hour and 20,000 a month.

export function pexelsEnabled(): boolean {
  return Boolean(process.env.PEXELS_API_KEY);
}

interface PexelsPhoto {
  id: number;
  width: number;
  height: number;
  url: string;
  photographer: string;
  photographer_url: string;
  src: { original: string };
}

export interface StockPhoto {
  bytes: Buffer;
  mime: string;
  photoId: number;
  credit: { name: string; url: string };
}

/**
 * The best photo for a search, cropped by Pexels to the video's frame.
 * `skip` holds photos already used in this video, so a redo picks another.
 */
export async function stockPhoto(query: string, frame: { w: number; h: number }, skip: Set<number> = new Set()): Promise<StockPhoto> {
  const key = process.env.PEXELS_API_KEY;
  if (!key) throw new HttpError(400, notConnected("pexels", "Stock photos"));
  const q = query.replace(/\s+/g, " ").trim().slice(0, 100);
  if (!q) throw new HttpError(400, "This scene has no search words for a photo. Add a few, such as “old pocket watch”.");
  const url = new URL("https://api.pexels.com/v1/search");
  url.searchParams.set("query", q);
  url.searchParams.set("orientation", frame.h > frame.w ? "portrait" : "landscape");
  url.searchParams.set("per_page", "15");
  const res = await fetch(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(20_000) });
  if (res.status === 401 || res.status === 403) throw new HttpError(502, "Pexels didn't accept its key. Settings → Advanced in Rainmaker shows how to add a new one.");
  if (res.status === 429) throw new HttpError(429, "Pexels allows 200 photo searches an hour. Wait a while and try again.");
  if (!res.ok) throw new HttpError(502, `Pexels didn't answer (error ${res.status}). Try again.`);
  const data = (await res.json()) as { photos?: PexelsPhoto[] };
  const photos = (data.photos ?? []).filter((p) => p?.src?.original && !skip.has(p.id));
  // Prefer photos big enough to fill the frame without looking soft.
  const big = photos.filter((p) => Math.min(p.width, p.height) >= Math.min(frame.w, frame.h));
  const photo = big[0] ?? photos[0];
  if (!photo) throw new HttpError(404, `No stock photo matched “${q}”. Change this scene's search words and try again.`);
  // Pexels resizes and crops on its side when asked, the way its own sizes are made.
  const src = new URL(photo.src.original);
  src.search = new URLSearchParams({ auto: "compress", cs: "tinysrgb", fit: "crop", w: String(frame.w), h: String(frame.h) }).toString();
  const img = await fetch(src, { signal: AbortSignal.timeout(30_000) });
  if (!img.ok) throw new HttpError(502, `Couldn't download the photo from Pexels (error ${img.status}). Try again.`);
  const mime = img.headers.get("content-type") || "image/jpeg";
  if (!mime.startsWith("image/")) throw new HttpError(502, "Pexels sent something that isn't a photo. Try again.");
  return {
    bytes: Buffer.from(await img.arrayBuffer()),
    mime,
    photoId: photo.id,
    credit: { name: photo.photographer || "Pexels", url: photo.photographer_url || photo.url },
  };
}
