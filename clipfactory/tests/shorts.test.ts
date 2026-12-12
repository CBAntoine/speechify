import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Short, Word } from "../src/lib/types.ts";

// Your hand on a finished job: find a line, make a short from it, trim and
// retitle one, fix a misheard name, delete one. Only the shorts you touch
// render again, the posts waiting on them follow along, a campaign post its
// reviewer would reject is held back, and a re-render cut off by a restart
// doesn't take the job down with it.

function words(text: string, start: number, step = 0.5): Word[] {
  return text.split(" ").map((w, i) => ({ w, s: start + i * step, e: start + i * step + 0.4 }));
}

const isEdit = (status: number, re: RegExp) => (err: unknown) => {
  const e = err as { status?: number; message: string };
  assert.equal(e.status, status, e.message);
  assert.match(e.message, re);
  return true;
};

test("editing a finished job's shorts, and the posts that follow them", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cf-shorts-"));
  Object.assign(process.env, {
    CF_ROOT: root,
    CF_WORKSPACE: path.join(root, "workspace"),
    TIKTOK_CLIENT_KEY: "ck",
    TIKTOK_CLIENT_SECRET: "cs",
    // Nothing listens here: an upload that gets this far fails at once.
    CF_TIKTOK_API_URL: "http://127.0.0.1:9",
  });
  const { createJob, getJob, saveNow, setRunner, update } = await import("../src/server/jobs.ts");
  const { addMoments, addShort, renderAgain, searchJob } = await import("../src/server/shorts.ts");
  const { deleteShortAndPosts, editShortAndPosts, fixWordsAndPosts } = await import("../src/server/edits.ts");
  const { jobFixes, learnedFixes } = await import("../src/server/words.ts");
  const { act, addTiktokAccount } = await import("../src/server/biz/api.ts");
  const { checkFor, postDue, schedulePosts } = await import("../src/server/biz/autopilot.ts");
  const { biz, mutate } = await import("../src/server/biz/store.ts");
  const { writeSecret } = await import("../src/server/secrets.ts");

  // A job the pipeline already ran: its VOD, levels, transcript and two shorts.
  const job = createJob({ url: "https://www.twitch.tv/videos/1", name: "BANK_HEIST", minSec: 10, maxSec: 30, teaser: false, audience: false });
  const dir = path.join(process.env.CF_WORKSPACE!, job.id);
  const said = [
    ...words("okay chat today we rob the bank with kai sennat and duke", 20),
    ...words("kai sennat just walked into the vault no way!", 60),
    ...words("the plan for the heist is simple. we go in quiet.", 205),
  ];
  fs.writeFileSync(path.join(dir, "transcript.json"), JSON.stringify({ engine: "test", words: said, segments: [] }));
  fs.writeFileSync(path.join(dir, "levels.json"), JSON.stringify({ seconds: Array.from({ length: 300 }, () => -30) }));
  fs.mkdirSync(path.join(dir, "export"), { recursive: true });
  for (const f of ["SHORT_01.mp4", "SHORT_02.mp4", "SHORT_02.jpg"]) fs.writeFileSync(path.join(dir, "export", f), "video");
  const base = { reason: "", keep: [] as [number, number][], deadAir: 0, status: "done" as const, progress: 1, dubs: [] };
  update(job.id, (s) => {
    s.status = "done";
    s.source = { title: "Bank heist stream", duration: 300, width: 1920, height: 1080, fps: 30, hasAudio: true, file: "source.mp4", media: "source.mp4" };
    s.analysis.peaks = Array.from({ length: 300 }, (_, i) => (i === 60 ? 0.9 : 0.2));
    s.analysis.transcript = { engine: "test", words: said.length };
    s.shorts = [
      { ...base, id: "short_01", n: 1, order: 1, title: "kai sennat walks into the vault", hook: "NO WAY", score: 90, description: "kai sennat in the vault", hashtags: ["gta"], start: 55, end: 80, duration: 25, file: "export/SHORT_01.mp4" },
      { ...base, id: "short_02", n: 2, order: 2, title: "Quiet heist plan", hook: "SIMPLE.", score: 60, description: "The plan.", hashtags: [], start: 200, end: 225, duration: 25, file: "export/SHORT_02.mp4", cover: "export/SHORT_02.jpg" },
    ];
  });

  // Rendering, as the real renderer leaves it: the shorts asked for are done, the job is as it was.
  const runs: string[][] = [];
  let release: (() => void) | null = null;
  setRunner(async (id) => {
    runs.push([...(getJob(id)?.redo?.ids ?? [])]);
    update(id, (s) => {
      s.status = "running";
    });
    await new Promise<void>((r) => (release = r));
    update(id, (s) => {
      for (const sh of s.shorts) {
        if (!s.redo?.ids.includes(sh.id)) continue;
        sh.file = `export/SHORT_${String(sh.order ?? sh.n).padStart(2, "0")}.mp4`;
        fs.writeFileSync(path.join(dir, sh.file), "video");
        Object.assign(sh, { status: "done", progress: 1 });
      }
      s.status = s.redo?.was ?? "done";
      s.redo = undefined;
    });
  });
  const finish = async () => {
    const r = release;
    assert.ok(r, "something is rendering");
    release = null;
    r();
    await new Promise((res) => setTimeout(res, 20));
  };
  const short = (id: string): Short => getJob(job.id)!.shorts.find((x) => x.id === id)!;

  // ── Find: what was said, how hot it was, and whether a short has it ──
  const found = searchJob(job.id, "kai sennat");
  assert.equal(found.engine, "test");
  assert.equal(found.words, said.length);
  assert.deepEqual(
    found.hits.map((h) => [h.s, h.heat, h.inShort]),
    [
      [24, 0.2, undefined],
      [60, 0.9, "short_01"],
    ],
  );

  // ── Add: from a range; the start moves back to where the sentence starts ──
  const a = addShort(job.id, { start: 21, end: 33 });
  assert.equal(a.short.id, "short_03");
  assert.equal(a.short.origin, "you");
  assert.equal(a.short.start, 19.85);
  assert.equal(a.short.end, 33);
  assert.equal(a.short.reason, "You picked 0:19–0:33.");
  assert.equal(a.short.description, `${a.short.title} — from Bank heist stream at 0:19.`);
  assert.equal(a.short.status, "queued");
  assert.deepEqual(a.overlaps, []);
  assert.deepEqual(runs, [["short_03"]], "only the new short renders");
  assert.equal(getJob(job.id)!.status, "running");
  assert.deepEqual(getJob(job.id)!.redo?.was, "done");

  assert.throws(() => addShort(job.id, { start: 299, end: 400 }), isEdit(400, /3–180 s long \(this is 1\.0 s\)/));
  assert.throws(() => addShort(job.id, { start: 300, end: 320 }), isEdit(400, /inside the VOD \(0–5:00\)/));
  assert.throws(() => addShort(job.id, { start: 50, end: 40 }), isEdit(400, /after the start/));
  assert.throws(() => addShort("nope", { start: 1, end: 20 }), isEdit(404, /No such job/));

  // Typed ranges: the good ones join the same render; the rest say why.
  const typed = addMoments(job.id, "1:40-2:00 the plan; 9:00-9:30; tomorrow");
  assert.deepEqual(
    typed.added.map((s) => [s.id, s.start, s.end, s.title]),
    [["short_04", 100, 120, "the plan"]],
  );
  assert.equal(typed.added[0].description, "the plan — from Bank heist stream at 1:40.", "your title leads it");
  assert.equal(typed.errors.length, 2);
  assert.match(typed.errors.join(" | "), /"tomorrow": write it as start-end/);
  assert.match(typed.errors.join(" | "), /9:00–9:30: The start has to be inside the VOD/);
  assert.deepEqual(getJob(job.id)!.redo?.ids, ["short_03", "short_04"]);
  assert.equal(runs.length, 1, "no second run: they render together");
  assert.throws(() => addMoments(job.id, "tomorrow"), isEdit(400, /start-end/));
  // Not while it renders.
  assert.throws(() => editShortAndPosts(job.id, "short_03", { title: "x" }), isEdit(409, /short_03 is rendering/));
  await finish();
  assert.equal(getJob(job.id)!.status, "done");
  assert.equal(short("short_03").status, "done");
  assert.equal(short("short_04").file, "export/SHORT_04.mp4");

  // ── A creator, their campaign and a TikTok account; two posts waiting ──
  writeSecret("tiktok-open1.json", { openId: "open1", access_token: "tt", refresh_token: "rt", expiresAt: Date.now() + 86400_000, refreshExpiresAt: Date.now() + 300 * 86400_000, scope: "video.publish", username: "clipsbyme", mode: "direct" });
  addTiktokAccount("tiktok:open1", "@clipsbyme", "clipsbyme", undefined, "direct");
  mutate((d) => {
    d.creators.push({ id: "twitch:streamer", platform: "twitch", handle: "streamer", name: "Streamer", url: "https://www.twitch.tv/streamer", permission: "campaign", autopilot: true, vocabulary: ["Duke"], addedAt: Date.now() });
    d.campaigns.push({ id: "k1", name: "Streamer clipping", creatorIds: ["twitch:streamer"], ratePer1k: 2, status: "active", rules: { requiredText: "#ad", mentions: ["streamer"], platforms: ["tiktok"] }, addedAt: Date.now() });
    d.jobs[job.id] = { creatorId: "twitch:streamer", campaignId: "k1", vodId: "1", startedAt: Date.now() };
  });
  assert.equal(schedulePosts(getJob(job.id)!, "twitch:streamer", "k1", ["short_01", "short_02"]), 2);
  const post = (shortId: string) => biz().posts.find((p) => p.shortId === shortId)!;
  mutate(() => {
    post("short_02").at = new Date(Date.now() + 86400_000).toISOString();
  });

  // ── Retitle: the waiting post says the same; a caption you rewrote stays yours ──
  const t = editShortAndPosts(job.id, "short_01", { title: "kai sennat robs the vault" });
  assert.equal(t.rerender, false, "no title bar: the video doesn't change");
  assert.equal(t.posts, 1);
  assert.equal(post("short_01").title, "kai sennat robs the vault");
  assert.match(post("short_01").caption, /^kai sennat robs the vault\n/);
  mutate(() => {
    post("short_01").caption = "My own caption #ad @streamer";
  });
  const tags = editShortAndPosts(job.id, "short_01", { hashtags: ["gta", "#heist"] });
  assert.deepEqual(tags.short.hashtags, ["gta", "heist"]);
  assert.equal(tags.posts, 0);
  assert.equal(post("short_01").caption, "My own caption #ad @streamer");

  // ── Trim: exactly where you put it, rendered again on its own ──
  const trim = editShortAndPosts(job.id, "short_01", { start: 58, end: 70 });
  assert.equal(trim.rerender, true);
  assert.deepEqual([trim.short.start, trim.short.end, trim.short.duration, trim.short.status], [58, 70, 12, "queued"]);
  assert.deepEqual(trim.short.keep, [[58, 70]]);
  assert.deepEqual(runs.at(-1), ["short_01"]);
  // Its post is due, but waits for the new cut.
  mutate(() => {
    post("short_01").at = new Date(Date.now() - 60_000).toISOString();
  });
  assert.equal(await postDue(), 0);
  assert.equal(post("short_01").status, "scheduled");
  await finish();
  assert.equal(short("short_01").description, "kai sennat in the vault", "a description you wrote doesn't move");

  // The description the factory wrote follows a new title and a trim.
  const moved = editShortAndPosts(job.id, "short_04", { title: "The heist plan", start: 102, end: 118 });
  assert.equal(moved.short.description, "The heist plan — from Bank heist stream at 1:42.");
  await finish();

  // ── Fix a misheard name: everywhere in the job, remembered, taught to the creator ──
  const fix = fixWordsAndPosts(job.id, [{ from: "kai sennat", to: "Kai Cenat" }]);
  assert.equal(fix.changed, 2);
  assert.deepEqual(fix.shorts, ["short_01", "short_03"], "the shorts that show it render again");
  assert.equal(fix.learned, true);
  assert.equal(fix.posts, 1);
  assert.equal(fix.creator, "Streamer");
  assert.equal(short("short_01").title, "Kai Cenat robs the vault");
  assert.equal(short("short_01").description, "Kai Cenat in the vault");
  assert.equal(post("short_01").title, "Kai Cenat robs the vault");
  assert.equal(post("short_01").caption, "My own caption #ad @streamer");
  const fixedWords = (JSON.parse(fs.readFileSync(path.join(dir, "transcript.json"), "utf8")) as { words: Word[] }).words;
  // Same span as the misheard words; the time is shared out by length.
  const within = (a: number, b: number) => fixedWords.filter((w) => w.s >= a && w.e <= b).map((w) => w.w);
  assert.deepEqual(within(24, 24.95), ["Kai", "Cenat"]);
  assert.deepEqual(within(60, 60.95), ["Kai", "Cenat"]);
  assert.equal(getJob(job.id)!.analysis.transcript?.fixed, 2);
  assert.ok(getJob(job.id)!.options.vocabulary?.includes("Kai Cenat"));
  assert.deepEqual(
    learnedFixes().map((f) => [f.from, f.to]),
    [["kai sennat", "Kai Cenat"]],
  );
  assert.deepEqual(jobFixes(job.id), [{ from: "kai sennat", to: "Kai Cenat" }]);
  assert.deepEqual(biz().creators[0].vocabulary, ["Duke", "Kai Cenat"]);
  assert.throws(() => fixWordsAndPosts(job.id, [{ from: "duke", to: "Duke" }]), isEdit(409, /rendering/));
  await finish();
  assert.equal(((await act({ action: "short.search", jobId: job.id, query: "Kai Cenat" })) as { hits: unknown[] }).hits.length, 2);

  // A word only in a title (no title bar, not in the captions): the text changes, nothing renders.
  const quiet = fixWordsAndPosts(job.id, [{ from: "quiet heist", to: "silent heist" }], { remember: false });
  assert.deepEqual([quiet.changed, quiet.shorts, quiet.learned, quiet.posts], [0, [], false, 1]);
  assert.equal(short("short_02").title, "Silent heist plan");
  assert.equal(post("short_02").title, "Silent heist plan");
  assert.equal(learnedFixes().length, 1, "not remembered");
  assert.equal(getJob(job.id)!.redo, undefined);

  // ── Delete: its files and its waiting post go; nothing else is renamed ──
  const del = deleteShortAndPosts(job.id, "short_02");
  assert.deepEqual(del.removed.sort(), ["export/SHORT_02.jpg", "export/SHORT_02.mp4"]);
  assert.equal(del.posts, 1);
  assert.equal(fs.existsSync(path.join(dir, "export", "SHORT_02.mp4")), false);
  assert.deepEqual(
    getJob(job.id)!.shorts.map((s) => [s.id, s.file]),
    [
      ["short_01", "export/SHORT_01.mp4"],
      ["short_03", "export/SHORT_03.mp4"],
      ["short_04", "export/SHORT_04.mp4"],
    ],
  );
  assert.doesNotMatch(fs.readFileSync(path.join(dir, "export", "shorts.json"), "utf8"), /SHORT_02/);
  assert.throws(() => deleteShortAndPosts(job.id, "short_02"), isEdit(404, /No such short/));

  // ── The campaign wants "#ad" on screen and the video doesn't have it: held, not posted ──
  mutate((d) => {
    d.campaigns[0].rules.disclosure = "#ad";
    post("short_01").at = new Date(Date.now() - 60_000).toISOString();
  });
  const verdict = checkFor(post("short_01"));
  assert.equal(verdict.pass, false);
  assert.deepEqual(
    verdict.problems.filter((p) => p.level === "fail").map((p) => p.rule),
    ["disclosure"],
  );
  assert.equal(await postDue(), 0);
  assert.equal(post("short_01").status, "failed");
  assert.match(post("short_01").error!, /^Would be rejected: The video doesn't show "#ad" on screen/);
  // "Post anyway": past the check, on to the upload (which has nowhere to go here).
  await act({ action: "post.update", id: post("short_01").id, patch: { override: true } });
  assert.equal(post("short_01").status, "scheduled");
  assert.equal(post("short_01").override, true);
  mutate(() => {
    post("short_01").at = new Date(Date.now() - 1000).toISOString();
  });
  assert.equal(await postDue(), 0);
  assert.equal(post("short_01").status, "failed");
  assert.doesNotMatch(post("short_01").error ?? "", /Would be rejected/);

  // ── Stopped mid re-render: the job comes back as it was, that short says to render it again ──
  assert.deepEqual(renderAgain(job.id, ["short_04"]), ["short_04"]);
  assert.equal(getJob(job.id)!.status, "running");
  saveNow(job.id);
  delete (globalThis as { __clipFactory?: unknown }).__clipFactory;
  const again = "../src/server/jobs.ts?restart";
  const restarted = (await import(again)) as typeof import("../src/server/jobs.ts");
  const back = restarted.getJob(job.id)!;
  assert.equal(back.status, "done");
  assert.equal(back.redo, undefined);
  assert.equal(back.shorts.find((s) => s.id === "short_04")!.status, "failed");
  assert.match(back.shorts.find((s) => s.id === "short_04")!.error!, /server stopped before this short was rendered/);
  assert.equal(back.shorts.find((s) => s.id === "short_01")!.status, "done");
  release = null;
});
