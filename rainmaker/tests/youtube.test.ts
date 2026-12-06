import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DESCRIPTION_MAX_BYTES,
  GRAIN,
  MAX_FILE,
  PIECE,
  PRIVACY,
  PRIVACY_IDS,
  YT_SCOPES,
  connectHref,
  connectResult,
  contentRange,
  cutBytes,
  defaultPost,
  fileProblem,
  isPrivacy,
  looksReal,
  pieceProblem,
  pieces,
  receivedBytes,
  studioUrl,
  uploadType,
  watchUrl,
  youtubeDescription,
  youtubeMeta,
  youtubeProblem,
  youtubeTags,
  youtubeTitle,
} from "../src/lib/youtube/plan.ts";

const bytes = (s: string) => new TextEncoder().encode(s).length;

test("Google is asked for two things: adding videos, and reading the channel's name", () => {
  assert.deepEqual([...YT_SCOPES], ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"]);
  assert.equal(connectHref(), "/api/mail/google/start?for=youtube");
  assert.equal(connectHref("fv_abc123"), "/api/mail/google/start?for=youtube&back=fv_abc123");
});

test("a post is Public and not made for kids unless the owner saved otherwise", () => {
  assert.deepEqual(defaultPost({ visuals: "animated", style: "cartoon" }), { privacy: "public", madeForKids: false, synthetic: false });
  assert.deepEqual(defaultPost({ visuals: "stock" }, { privacy: "unlisted", madeForKids: true }), { privacy: "unlisted", madeForKids: true, synthetic: false });
  // A saved value that isn't one of the three falls back to Public.
  assert.equal(defaultPost({ visuals: "text" }, { privacy: "everyone" as never }).privacy, "public");
  for (const p of PRIVACY_IDS) assert.ok(isPrivacy(p) && PRIVACY[p].label && PRIVACY[p].hint);
  for (const p of ["", "Public", null, 1]) assert.equal(isPrivacy(p), false);
});

test("YouTube is told about scenes that could pass for real: AI pictures and the Lifelike style", () => {
  assert.equal(looksReal({ visuals: "ai" }), true);
  assert.equal(looksReal({ visuals: "animated", style: "lifelike" }), true);
  for (const style of ["cartoon", "anime", "3d", "clay", "storybook", "comic"] as const) assert.equal(looksReal({ visuals: "animated", style }), false, style);
  assert.equal(looksReal({ visuals: "stock" }), false);
  assert.equal(looksReal({ visuals: "text" }), false);
  assert.equal(defaultPost({ visuals: "ai" }).synthetic, true);
});

test("a title loses angle brackets and stops at 100 characters as YouTube counts them", () => {
  assert.equal(youtubeTitle("  Why <b>lighthouse</b>   keepers\nwent mad  "), "Why b lighthouse /b keepers went mad");
  assert.equal(youtubeTitle(""), "Untitled video");
  assert.equal(youtubeTitle(" <> "), "Untitled video");
  const long = youtubeTitle("a".repeat(140));
  assert.equal(long.length, 100);
  // An emoji counts as two, and is never cut in half.
  const emoji = youtubeTitle(`${"a".repeat(99)}🙂🙂`);
  assert.ok(emoji.length <= 100, String(emoji.length));
  assert.equal(emoji, "a".repeat(99));
  assert.equal(youtubeTitle(`${"a".repeat(98)}🙂`), `${"a".repeat(98)}🙂`);
});

test("a description keeps the photographers' credit when it has to be shortened", () => {
  const scenes = [{ image: { assetId: "a", source: "stock" as const, from: "x", credit: { name: "Ana Ruiz", url: "https://pexels.com/@ana" } } }, {}];
  assert.equal(youtubeDescription("Short <and> sweet. ", scenes), "Short  and  sweet.\n\nPhotos: Ana Ruiz on Pexels.");
  assert.equal(youtubeDescription("No photos here.", [{}]), "No photos here.");
  const long = youtubeDescription("é".repeat(4000), scenes);
  assert.ok(bytes(long) <= DESCRIPTION_MAX_BYTES, String(bytes(long)));
  assert.ok(long.endsWith("\n\nPhotos: Ana Ruiz on Pexels."));
  assert.ok(!long.includes("�"), "no character is cut in half");
  assert.equal(cutBytes("héllo", 2), "h");
  assert.equal(cutBytes("héllo", 3), "hé");
  assert.equal(cutBytes("hello", 99), "hello");
});

test("tags: no #, no commas or quotes, no doubles, and under YouTube's 500 characters", () => {
  assert.deepEqual(youtubeTags(["#history", "History", " true crime ", "a,b", 'say "hi"', "", "x".repeat(61), "<tag>"]), ["history", "true crime", "a b", "say hi", "tag"]);
  const many = youtubeTags(Array.from({ length: 80 }, (_, i) => `mystery number ${i}`));
  // As YouTube counts: a comma between each, and quotes around any tag with a space.
  const counted = many.reduce((a, t, i) => a + t.length + (t.includes(" ") ? 2 : 0) + (i ? 1 : 0), 0);
  assert.ok(counted <= 450, String(counted));
  assert.ok(many.length > 10 && many.length < 80);
});

test("what goes to YouTube with the file", () => {
  const v = { title: "The town where every clock stopped", description: "A true story.", tags: ["#mystery", "ohio"], scenes: [] };
  assert.deepEqual(youtubeMeta(v, { privacy: "unlisted", madeForKids: false, synthetic: true }), {
    snippet: { title: "The town where every clock stopped", description: "A true story.", tags: ["mystery", "ohio"], categoryId: "22" },
    status: { privacyStatus: "unlisted", selfDeclaredMadeForKids: false, containsSyntheticMedia: true },
  });
});

test("where a posted video is watched and edited", () => {
  assert.equal(watchUrl("dQw4w9WgXcQ", "short"), "https://www.youtube.com/shorts/dQw4w9WgXcQ");
  assert.equal(watchUrl("dQw4w9WgXcQ", "long"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(studioUrl("a b"), "https://studio.youtube.com/video/a%20b/edit");
});

test("the file travels in 4 MB pieces, each a size YouTube takes", () => {
  assert.equal(GRAIN, 262_144);
  assert.equal(PIECE, 4_194_304);
  assert.equal(PIECE % GRAIN, 0);
  assert.ok(PIECE < 4.5 * 1024 * 1024, "under what the hosting takes in one request");
  assert.equal(pieces(1), 1);
  assert.equal(pieces(PIECE), 1);
  assert.equal(pieces(PIECE + 1), 2);
  assert.equal(pieces(63_000_000), 16);
  assert.equal(pieces(360_000_000), 86);

  const size = PIECE * 2 + 1000;
  assert.equal(pieceProblem(0, PIECE, size), undefined);
  assert.equal(pieceProblem(PIECE, PIECE, size), undefined);
  assert.equal(pieceProblem(PIECE * 2, 1000, size), undefined, "the last piece may be any size");
  // Carrying on from wherever YouTube says it got to, even mid-piece.
  assert.equal(pieceProblem(GRAIN * 3, PIECE, size), undefined);
  assert.match(pieceProblem(0, 1000, size) ?? "", /last piece/);
  assert.match(pieceProblem(0, PIECE + GRAIN, size) ?? "", /too big/);
  assert.match(pieceProblem(PIECE * 2, 2000, size) ?? "", /past the end/);
  assert.match(pieceProblem(size, 1, size) ?? "", /inside the file/);
  assert.match(pieceProblem(-1, 10, size) ?? "", /inside the file/);
  assert.match(pieceProblem(1.5, 10, size) ?? "", /inside the file/);
  assert.match(pieceProblem(0, 0, size) ?? "", /empty/);

  assert.equal(contentRange(0, PIECE, size), `bytes 0-${PIECE - 1}/${size}`);
  assert.equal(contentRange(PIECE * 2, 1000, size), `bytes ${PIECE * 2}-${size - 1}/${size}`);
  assert.equal(receivedBytes("bytes=0-4194303"), PIECE);
  assert.equal(receivedBytes(null), 0);
  assert.equal(receivedBytes("nonsense"), 0);
});

test("a file must exist and be under 2 GB; its kind is passed on only when it's a video", () => {
  assert.equal(fileProblem(63_000_000), undefined);
  assert.equal(fileProblem(MAX_FILE), undefined);
  assert.match(fileProblem(MAX_FILE + 1) ?? "", /2 GB/);
  for (const bad of [0, -5, 1.5, "63", null, undefined, NaN]) assert.match(fileProblem(bad) ?? "", /no video file/, String(bad));
  assert.equal(uploadType("video/mp4"), "video/mp4");
  assert.equal(uploadType("video/webm;codecs=vp9,opus"), "video/webm");
  assert.equal(uploadType("VIDEO/MP4"), "video/mp4");
  for (const bad of ["", "text/html", "video/", undefined, 5, "video/mp4\r\nx: y"]) assert.equal(uploadType(bad), "application/octet-stream", String(bad));
});

test("what YouTube says back, in plain words, and what the screen should do about it", () => {
  const e = (reason: string, message = "") => ({ error: { errors: [{ reason }], message } });
  assert.equal(youtubeProblem(403, e("quotaExceeded")).code, "quota");
  assert.match(youtubeProblem(403, e("quotaExceeded")).text, /tomorrow/);
  assert.equal(youtubeProblem(400, e("uploadLimitExceeded")).code, "limit");
  assert.equal(youtubeProblem(403, e("accessNotConfigured")).code, "api_disabled");
  assert.equal(youtubeProblem(403, { error: { status: "PERMISSION_DENIED", message: "YouTube Data API v3 has not been used in project 123 before or it is disabled." } }).code, "api_disabled");
  assert.match(youtubeProblem(403, e("accessNotConfigured")).text, /Settings → Advanced/);
  assert.equal(youtubeProblem(401, e("youtubeSignupRequired")).code, "nochannel");
  assert.equal(youtubeProblem(401, e("authError")).code, "reconnect");
  assert.equal(youtubeProblem(401, undefined).code, "reconnect");
  assert.equal(youtubeProblem(403, e("insufficientPermissions")).code, "permission");
  assert.equal(youtubeProblem(403, e("forbidden")).code, "permission");
  assert.equal(youtubeProblem(429, {}).code, "rate");
  assert.equal(youtubeProblem(403, e("rateLimitExceeded")).code, "rate");
  assert.equal(youtubeProblem(404, {}).code, "gone");
  assert.equal(youtubeProblem(410, {}).code, "gone");
  // While connecting there's no upload to have closed.
  assert.equal(youtubeProblem(404, {}, "connect").code, "error");
  assert.equal(youtubeProblem(400, e("invalidTitle")).code, "invalid");
  assert.match(youtubeProblem(400, e("invalidTitle")).text, /title/);
  assert.match(youtubeProblem(400, e("invalidDescription")).text, /description/);
  assert.match(youtubeProblem(400, e("invalidTags")).text, /tags/);
  assert.equal(youtubeProblem(400, e("somethingElse", "Bad <b>request</b>")).text, "YouTube didn't accept the video's details: Bad request");
  assert.equal(youtubeProblem(503, {}).code, "busy");
  assert.equal(youtubeProblem(418, {}).text, "YouTube error 418");
});

test("after Google sends the owner back: what the screen says", () => {
  assert.deepEqual(connectResult("connected"), { ok: true, text: "YouTube is connected. Videos can be posted straight from here." });
  for (const r of ["denied", "expired", "norefresh", "scope", "api_disabled", "nochannel", "failed"]) {
    const x = connectResult(r);
    assert.ok(x && !x.ok && x.text.length > 30, r);
  }
  assert.match(connectResult("failed", "Google said no")!.text, /Google said no$/);
  assert.match(connectResult("failed")!.text, /Try again/);
  for (const r of [null, undefined, "", "hacked"]) assert.equal(connectResult(r), undefined);
});
