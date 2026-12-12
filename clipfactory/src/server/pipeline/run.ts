import { emptyStages, emptyTools } from "../../lib/types.ts";
import { getJob, log, saveNow, setRunner, update } from "../jobs.ts";
import { publishAll } from "../publish.ts";
import { isConnected } from "../youtube.ts";
import { CancelledError } from "../proc.ts";
import { machine } from "../stack.ts";
import { audioStage } from "./audio.ts";
import { captionStage } from "./caption.ts";
import { describeError } from "./claude.ts";
import { Ctx } from "./ctx.ts";
import { deadAir, momentStage, refineCaptions } from "./moment.ts";
import { reframeStage } from "./reframe.ts";
import { shipStage } from "./ship.ts";
import { sourceStage } from "./source.ts";

/** VOD → find the moment → reframe → audio → caption → ship. */
export async function runPipeline(id: string): Promise<void> {
  const m = await machine();
  const job = getJob(id);
  if (!job) return;
  update(id, (s) => {
    s.status = "running";
    s.error = undefined;
    s.stage = null;
    s.stages = emptyStages();
    s.tools = emptyTools();
    s.activeTool = null;
    s.shorts = [];
    s.shipped = 0;
    s.live = {};
    s.analysis = { ...s.analysis, cuts: [], voice: [], game: [] };
    s.orchestrator = { engine: "heuristic" };
  });
  const c = new Ctx(id, m);
  const started = Date.now();
  try {
    if (!m.report.items.ffmpeg.available) throw new Error("FFmpeg isn't installed. Install it (brew install ffmpeg / apt install ffmpeg / winget install ffmpeg) and try again.");
    if (!m.ffmpegHasLibass) c.log("This FFmpeg was built without libass, so captions can't be burned in.", "warn", "remotion");
    if (!m.report.python) c.log("No Python found: every Python tool uses its built-in equivalent. Run `npm run setup` for the full stack.", "warn");
    await sourceStage(c);
    await momentStage(c);
    await reframeStage(c);
    await audioStage(c);
    await captionStage(c);
    await shipStage(c);
    const mins = ((Date.now() - started) / 60000).toFixed(1);
    c.update((s) => {
      s.status = "done";
      s.activeTool = null;
      s.live = { ...s.live, tag: undefined, boxes: undefined };
    });
    log(id, `Done in ${mins} min: ${c.s.shipped} shorts in workspace/${id}/export`, "info");
    const plan = c.s.options.publish;
    if (plan) {
      if (isConnected()) {
        const n = publishAll(id, plan);
        log(id, `Posting ${n} shorts to YouTube (${plan.privacy}${plan.everyHours ? `, one every ${plan.everyHours} h` : ""})`, "info");
      } else {
        log(id, "Auto-post is on, but no YouTube channel is connected. Connect one, then press Post all.", "warn");
      }
    }
  } catch (err) {
    const canceled = err instanceof CancelledError || c.signal.aborted;
    update(id, (s) => {
      s.status = canceled ? "canceled" : "failed";
      s.error = canceled ? undefined : describeError(err);
      if (s.activeTool) s.tools[s.activeTool] = { ...s.tools[s.activeTool], state: canceled ? "idle" : "error" };
      s.activeTool = null;
      for (const sh of s.shorts) if (sh.status === "rendering" || sh.status === "queued") sh.status = canceled ? "planned" : "failed";
    });
    log(id, canceled ? "Canceled" : `Failed: ${describeError(err)}`, canceled ? "warn" : "error");
    if (!canceled && process.env.CF_ECHO_LOG) console.error(err);
  } finally {
    saveNow(id);
  }
}

/**
 * Render shorts you added or changed after the job ran: dead air, the exact
 * caption pass, reframe, audio, captions and export for just those. The VOD
 * isn't downloaded, transcribed or scored again, and other shorts stay as
 * they are. Shorts asked for meanwhile are rendered in the same run.
 */
export async function renderShorts(id: string): Promise<void> {
  const m = await machine();
  if (!getJob(id)?.redo) return;
  update(id, (s) => {
    s.status = "running";
    s.error = undefined;
    s.activeTool = null;
  });
  const c = new Ctx(id, m);
  let failure: unknown = null;
  let made = 0;
  try {
    if (!m.report.items.ffmpeg.available) throw new Error("FFmpeg isn't installed. Install it and try again.");
    if (!c.s.source?.media) throw new Error("This job has no VOD to cut from. Run it again first.");
    for (let round = 0; round < 50; round++) {
      const ids = c.s.redo?.ids ?? [];
      const shorts = c.s.shorts.filter((s) => ids.includes(s.id));
      if (!shorts.length) break;
      log(id, `Rendering ${shorts.map((s) => s.id).join(", ")} on ${shorts.length === 1 ? "its" : "their"} own; the VOD isn't processed again`, "info");
      c.stage("moment");
      await refineCaptions(c, shorts);
      await deadAir(c, shorts);
      c.endStage("moment");
      await reframeStage(c, shorts);
      await audioStage(c, shorts);
      await captionStage(c, shorts);
      await shipStage(c, shorts);
      made += shorts.length;
      update(id, (s) => {
        if (s.redo) s.redo.ids = s.redo.ids.filter((x) => !shorts.some((y) => y.id === x));
      });
    }
  } catch (err) {
    failure = err;
  }
  const canceled = Boolean(failure) && (failure instanceof CancelledError || c.signal.aborted);
  update(id, (s) => {
    const redo = s.redo;
    for (const sh of s.shorts) {
      if (!redo?.ids.includes(sh.id) || sh.status === "done") continue;
      sh.status = "failed";
      sh.error = canceled ? "Canceled. Render it again when you're ready." : describeError(failure ?? new Error("It didn't finish"));
    }
    const was = redo?.was ?? "done";
    const all = s.shorts.length > 0 && s.shorts.every((x) => x.status === "done");
    s.status = was === "done" || all ? "done" : was;
    s.error = s.status === "done" ? undefined : redo?.error;
    s.redo = undefined;
    s.activeTool = null;
    s.live = { ...s.live, tag: undefined, boxes: undefined };
  });
  if (failure) log(id, canceled ? "Canceled the re-render" : `Re-render failed: ${describeError(failure)}`, canceled ? "warn" : "error");
  else log(id, `Rendered ${made} short${made === 1 ? "" : "s"}`, "info");
  if (failure && !canceled && process.env.CF_ECHO_LOG) console.error(failure);
  saveNow(id);
}

/** The queue runs a whole job, or just the shorts waiting to be re-rendered. */
export async function runJob(id: string): Promise<void> {
  if (getJob(id)?.redo) return renderShorts(id);
  return runPipeline(id);
}

/** Hook the pipeline into the job queue. Re-run on every load so dev reloads pick up new code. */
export function installRunner() {
  setRunner(runJob);
}
