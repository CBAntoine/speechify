import { getAsset, getAssetPart } from "@/lib/assets";
import type { IdParams } from "@/lib/http";

// Ad art, voiceovers and video clips Rainmaker made. Behind the sign-in like
// the rest of the app; downloads get a file name. Video players ask for a
// clip a piece at a time (a Range request), and each answer stays under the
// 4.5 MB the host allows.

/** The most sent in one partial answer. */
const PIECE = 4 * 1024 * 1024;

const CACHE = "private, max-age=86400, immutable";

const EXT: [string, string][] = [
  ["png", "png"],
  ["webp", "webp"],
  ["jpeg", "jpg"],
  ["mpeg", "mp3"],
  ["mp4", "mp4"],
];

async function partial(id: string, range: string): Promise<Response> {
  const m = range.match(/^bytes=(\d*)-(\d*)$/);
  if (!m || (!m[1] && !m[2])) return new Response("Bad range", { status: 416 });
  let start: number;
  let end: number;
  if (!m[1]) {
    // The last N bytes: needs the size first.
    const info = await getAssetPart(id, 0, 0);
    if (!info) return new Response("Not found", { status: 404 });
    start = Math.max(0, info.size - Number(m[2]));
    end = info.size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Number(m[2]) : Number.MAX_SAFE_INTEGER;
  }
  if (!Number.isSafeInteger(start) || end < start) return new Response("Bad range", { status: 416 });
  const part = await getAssetPart(id, start, Math.min(PIECE, end - start + 1));
  if (!part) return new Response("Not found", { status: 404 });
  if (start >= part.size) return new Response(null, { status: 416, headers: { "content-range": `bytes */${part.size}` } });
  return new Response(new Uint8Array(part.bytes), {
    status: 206,
    headers: {
      "content-type": part.mime,
      "content-length": String(part.bytes.length),
      "content-range": `bytes ${start}-${start + part.bytes.length - 1}/${part.size}`,
      "accept-ranges": "bytes",
      "cache-control": CACHE,
    },
  });
}

export async function GET(req: Request, { params }: IdParams) {
  const id = (await params).id;
  const range = req.headers.get("range");
  if (range) return partial(id, range);
  const asset = await getAsset(id);
  if (!asset) return new Response("Not found", { status: 404 });
  const ext = EXT.find(([k]) => asset.mime.includes(k))?.[1] ?? "bin";
  const download = new URL(req.url).searchParams.get("download");
  return new Response(new Uint8Array(asset.bytes), {
    headers: {
      "content-type": asset.mime,
      "content-length": String(asset.bytes.length),
      "accept-ranges": "bytes",
      "cache-control": CACHE,
      ...(download ? { "content-disposition": `attachment; filename="${download.replace(/[^a-z0-9._-]/gi, "-").slice(0, 80) || asset.id}.${ext}"` } : {}),
    },
  });
}
