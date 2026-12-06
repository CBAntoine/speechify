import "server-only";
import { tidyDaily } from "@/lib/faceless/daily";
import { HttpError } from "@/lib/http";
import { googleConfigured, openSecret, revokeToken, sealSecret } from "@/lib/mail/google";
import { deleteRec, getRec, patchRec, putRec } from "@/lib/records";
import { pushActivity } from "@/lib/repo";
import { readDb, update } from "@/lib/store";
import type { Db, FacelessVideo, YouTubeAccount, YouTubePrivacy } from "@/lib/types";
import { forgetYouTubeToken, sendPiece, startUpload, uploadStatus, YouTubeError, type PostedVideo } from "./client";
import { defaultPost, fileProblem, isPrivacy, PIECE, pieceProblem, uploadType, watchUrl, youtubeMeta, type YouTubeView } from "./plan";

// Posting a finished video. The file is made on the owner's device, so it
// travels device → this server → YouTube in pieces of 4 MB (the hosting takes
// no more in one request). YouTube's private address for the upload stays
// here, sealed, in a small record of its own; the device only ever says
// "here is the piece that starts at byte N".

const KIND = "ytup";
type Posted = NonNullable<FacelessVideo["posted"]>;

interface UploadRec {
  /** YouTube's address for this upload, sealed. */
  uri: string;
  size: number;
  type: string;
  startedAt: string;
  privacy: YouTubePrivacy;
  title: string;
  /** The piece that completes the file went on to YouTube at this moment. Until YouTube answers, the video may still appear. */
  finalAt?: string;
  /** The owner tapped Cancel: no more pieces are sent on. */
  cancelled?: boolean;
}

/** The last piece is with YouTube right now (sending one takes two minutes at the very most). */
const finalUnderWay = (rec: UploadRec) => Boolean(rec.finalAt) && Date.now() - Date.parse(rec.finalAt!) < 130_000;

export type { YouTubeView };

export function youtubeView(db: Pick<Db, "youtube">): YouTubeView {
  const acc = db.youtube?.account;
  return {
    keys: googleConfigured(),
    channel: acc ? { id: acc.channelId, title: acc.channelTitle, handle: acc.handle } : undefined,
    error: acc?.error,
    privacy: isPrivacy(db.youtube?.privacy) ? db.youtube.privacy : "public",
    madeForKids: Boolean(db.youtube?.madeForKids),
  };
}

export async function connectYouTube(account: YouTubeAccount): Promise<void> {
  await update((db) => {
    db.youtube = { ...(db.youtube ?? {}), account };
    pushActivity(db, { kind: "system", text: `Connected the YouTube channel ${account.channelTitle}` });
  });
}

export async function setYouTubeOptions(p: { privacy?: unknown; madeForKids?: unknown }): Promise<YouTubeView> {
  if (p.privacy !== undefined && !isPrivacy(p.privacy)) throw new HttpError(400, "Pick Public, Unlisted or Private.");
  return update((db) => {
    const y = (db.youtube ??= {});
    if (isPrivacy(p.privacy)) y.privacy = p.privacy;
    if (typeof p.madeForKids === "boolean") y.madeForKids = p.madeForKids;
    return youtubeView(db);
  });
}

export async function disconnectYouTube(): Promise<YouTubeView> {
  const db = await readDb();
  const acc = db.youtube?.account;
  // Handing a key back to Google ends every key this app holds for that Google account, so with Gmail
  // connected (it may well be the same account) the key is only forgotten here.
  if (acc && !db.mail?.account) await revokeToken(acc.token);
  forgetYouTubeToken();
  return update((d) => {
    if (d.youtube) d.youtube.account = undefined;
    return youtubeView(d);
  });
}

// ── One video, in pieces ────────────────────────────────────

export interface PostStart {
  /** How big each piece should be, in bytes. */
  piece: number;
  channel: string;
  privacy: YouTubePrivacy;
  /** When this upload began, by this server's clock: sent back when asking where it has got to. */
  startedAt: string;
}

/**
 * Tell YouTube a video is coming and keep its upload address. The title,
 * description and tags are the video's as saved; who can see it and "made
 * for kids" are the channel settings saved in Rainmaker.
 */
export async function beginPost(videoId: string, o: { size?: unknown; type?: unknown; synthetic?: unknown; again?: unknown }): Promise<PostStart> {
  const db = await readDb();
  const v = db.faceless?.videos.find((x) => x.id === videoId);
  if (!v) throw new HttpError(404, "That video was deleted.");
  const acc = db.youtube?.account;
  if (!acc) throw new YouTubeError("YouTube isn't connected yet. Connect it in Faceless videos.", "not_connected");
  if (v.posted && o.again !== true) throw new HttpError(409, "This video is already on YouTube. Tap Post again if you want a second copy there.");
  const bad = fileProblem(o.size);
  if (bad) throw new HttpError(400, bad);
  const size = o.size as number;
  const type = uploadType(o.type);
  const opts = defaultPost(v, db.youtube);
  if (typeof o.synthetic === "boolean") opts.synthetic = o.synthetic;
  const meta = youtubeMeta(v, opts);
  const uri = await startUpload(meta, size, type);
  const startedAt = new Date().toISOString();
  await putRec<UploadRec>(KIND, videoId, { uri: sealSecret(uri), size, type, startedAt, privacy: opts.privacy, title: meta.snippet.title });
  return { piece: PIECE, channel: acc.channelTitle, privacy: opts.privacy, startedAt };
}

async function open(videoId: string): Promise<{ rec: UploadRec; uri: string } | undefined> {
  const rec = await getRec<UploadRec>(KIND, videoId);
  if (!rec) return undefined;
  const uri = openSecret(rec.uri);
  if (!uri) {
    await deleteRec(KIND, videoId);
    return undefined;
  }
  return { rec, uri };
}

const GONE = "YouTube closed this upload before it finished. Post it again and it starts over.";

async function finish(videoId: string, rec: UploadRec, video: PostedVideo): Promise<Posted> {
  const at = new Date().toISOString();
  const posted = await update((db) => {
    const v = db.faceless?.videos.find((x) => x.id === videoId);
    const p: Posted = {
      youtubeId: video.id,
      url: watchUrl(video.id, v?.length ?? "short"),
      at,
      privacy: isPrivacy(video.privacy) ? video.privacy : rec.privacy,
      channelTitle: video.channelTitle || db.youtube?.account?.channelTitle,
    };
    if (v) {
      v.posted = p;
      v.updatedAt = at;
    }
    pushActivity(db, { kind: "system", text: `Posted “${rec.title}” to YouTube` });
    return p;
  });
  await deleteRec(KIND, videoId).catch(() => undefined);
  // A good moment to clear the voice and clips of daily videos posted a while ago.
  await tidyDaily().catch(() => undefined);
  return posted;
}

/** `settling`: Cancel was tapped while the last piece was with YouTube; ask again in a moment for what became of it. */
export type PostProgress = { done: false; sent: number; size: number; settling?: boolean } | { done: true; posted: Posted };

/** The last piece's request has ended without the video being made: it's no longer under way. */
async function finalEnded(videoId: string, startedAt: string): Promise<void> {
  await patchRec<UploadRec>(KIND, videoId, (cur) => (cur && cur.startedAt === startedAt && cur.finalAt ? { ...cur, finalAt: undefined } : undefined)).catch(() => undefined);
}

/** Send one piece on. Answers with how much of the file YouTube has now, or the posted video. */
export async function sendPostPiece(videoId: string, at: number, bytes: Uint8Array<ArrayBuffer>): Promise<PostProgress> {
  const up = await open(videoId);
  if (!up || up.rec.cancelled) throw new YouTubeError(GONE, "gone");
  const bad = pieceProblem(at, bytes.length, up.rec.size);
  if (bad) throw new HttpError(400, bad);
  const last = at + bytes.length >= up.rec.size;
  if (last) {
    // The piece that puts the video on the channel. It's noted before it leaves, in one step with checking
    // that Cancel hasn't been tapped: either Cancel got there first and this piece never goes, or Cancel
    // finds the note and waits to hear what became of it.
    let mine = false;
    await patchRec<UploadRec>(KIND, videoId, (cur) => {
      mine = Boolean(cur && !cur.cancelled && cur.startedAt === up.rec.startedAt);
      return mine ? { ...cur!, finalAt: new Date().toISOString() } : undefined;
    });
    if (!mine) throw new YouTubeError(GONE, "gone");
  }
  try {
    const r = await sendPiece(up.uri, at, bytes, up.rec.size, up.rec.type);
    if (r.done) return { done: true, posted: await finish(videoId, up.rec, r.video) };
    if (last) await finalEnded(videoId, up.rec.startedAt);
    return { done: false, sent: r.sent, size: up.rec.size };
  } catch (err) {
    if (err instanceof YouTubeError && err.code === "gone") await deleteRec(KIND, videoId).catch(() => undefined);
    else if (last) await finalEnded(videoId, up.rec.startedAt);
    throw err;
  }
}

/**
 * Where an upload has got to, for carrying on after a dropped connection (or
 * finding it finished). `since`: when the upload being asked about began.
 * `stopping`: the owner tapped Cancel and wants to know what became of it.
 * The answer is then one of three: it's posted, the last piece is still with
 * YouTube (`settling`: ask again), or it's gone and nothing was posted.
 */
export async function postProgress(videoId: string, since?: string, stopping = false): Promise<PostProgress> {
  const up = await open(videoId);
  if (!up) {
    // The last piece may have landed while the answer was lost on the way back.
    const v = (await readDb()).faceless?.videos.find((x) => x.id === videoId);
    if (v?.posted && since && v.posted.at >= since) return { done: true, posted: v.posted };
    throw new YouTubeError(GONE, "gone");
  }
  const ending = stopping || Boolean(up.rec.cancelled);
  if (ending && finalUnderWay(up.rec)) return { done: false, sent: up.rec.size, size: up.rec.size, settling: true };
  try {
    const r = await uploadStatus(up.uri, up.rec.size);
    if (r.done) return { done: true, posted: await finish(videoId, up.rec, r.video) };
    if (!ending) return { done: false, sent: r.sent, size: up.rec.size };
  } catch (err) {
    if (err instanceof YouTubeError && err.code === "gone") await deleteRec(KIND, videoId).catch(() => undefined);
    throw err;
  }
  // Stopped with the file incomplete: YouTube only keeps a video whose whole file arrived, and no more of it is sent.
  await deleteRec(KIND, videoId).catch(() => undefined);
  throw new YouTubeError(GONE, "gone");
}

/**
 * Give up on an upload: no more pieces are sent on. `settled`: nothing can
 * appear on the channel (YouTube only keeps a video whose whole file
 * arrived). Not settled: the last piece was already with YouTube, so the
 * video may still appear; postProgress says what became of it.
 */
export async function cancelPost(videoId: string): Promise<{ settled: boolean }> {
  let last = false;
  const rec = await patchRec<UploadRec>(KIND, videoId, (cur) => {
    if (!cur) return undefined;
    last = finalUnderWay(cur);
    return { ...cur, cancelled: true };
  });
  if (!rec) return { settled: true };
  if (last) return { settled: false };
  await deleteRec(KIND, videoId);
  return { settled: true };
}
