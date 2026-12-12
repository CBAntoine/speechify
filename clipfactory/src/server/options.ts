import { MOMENT_MAX, MOMENT_MIN, parseMoments } from "../lib/transcript.ts";
import { DEFAULT_OPTIONS, type ChosenMoment, type JobOptions } from "../lib/types.ts";

const LAYOUTS = ["auto", "split", "crop", "fit", "cutout"] as const;
const STYLES = ["pop", "karaoke", "clean"] as const;
const UPSCALE = ["auto", "4k", "off"] as const;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Options from the browser, checked. Unknown or bad values fall back to the defaults. */
export function parseOptions(raw: unknown): Partial<JobOptions> {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (k: string, lo: number, hi: number, def: number) => (typeof o[k] === "number" && Number.isFinite(o[k]) ? clamp(o[k] as number, lo, hi) : def);
  const bool = (k: keyof JobOptions) => (typeof o[k] === "boolean" ? (o[k] as boolean) : (DEFAULT_OPTIONS[k] as boolean));
  const pick = <T extends string>(k: string, list: readonly T[], def: T): T => (list.includes(o[k] as T) ? (o[k] as T) : def);
  const minSec = num("minSec", 5, 170, DEFAULT_OPTIONS.minSec);
  const maxSec = Math.max(minSec + 3, num("maxSec", 8, 180, DEFAULT_OPTIONS.maxSec));
  const out: Partial<JobOptions> = {
    count: Math.round(num("count", 1, 50, DEFAULT_OPTIONS.count)),
    minSec,
    maxSec,
    layout: pick("layout", LAYOUTS, DEFAULT_OPTIONS.layout),
    facecamShare: num("facecamShare", 0.25, 0.6, DEFAULT_OPTIONS.facecamShare),
    captions: bool("captions"),
    captionStyle: pick("captionStyle", STYLES, DEFAULT_OPTIONS.captionStyle),
    hook: bool("hook"),
    removeSilence: bool("removeSilence"),
    denoise: bool("denoise"),
    stems: bool("stems"),
    slowmo: bool("slowmo"),
    teaser: bool("teaser"),
    punchIns: bool("punchIns"),
    titleBar: bool("titleBar"),
    progressBar: bool("progressBar"),
    censor: bool("censor"),
    sfx: bool("sfx"),
    audience: bool("audience"),
    upscale: pick("upscale", UPSCALE, DEFAULT_OPTIONS.upscale),
    dub: Array.isArray(o.dub) ? (o.dub as unknown[]).filter((d): d is string => typeof d === "string" && /^[a-z]{2}$/.test(d)).slice(0, 6) : [],
  };
  if (typeof o.language === "string" && /^[a-z]{2}$/.test(o.language)) out.language = o.language;
  if (typeof o.watermark === "string" && o.watermark.trim()) out.watermark = o.watermark.trim().slice(0, 40);
  if (typeof o.disclosure === "string" && o.disclosure.trim()) out.disclosure = o.disclosure.trim().slice(0, 30);
  if (Array.isArray(o.vocabulary)) out.vocabulary = (o.vocabulary as unknown[]).filter((v): v is string => typeof v === "string" && Boolean(v.trim())).map((v) => v.trim().slice(0, 40)).slice(0, 40);
  if (typeof o.instructions === "string" && o.instructions.trim()) out.instructions = o.instructions.trim().slice(0, 500);
  if (typeof o.name === "string" && o.name.trim()) out.name = o.name.trim().slice(0, 40);
  if (typeof o.clipCalls === "boolean") out.clipCalls = o.clipCalls;
  const moments = cleanMoments(o.moments);
  if (moments.length) out.moments = moments;
  if (o.publish && typeof o.publish === "object") {
    const p = o.publish as Record<string, unknown>;
    const privacy = (["public", "unlisted", "private"] as const).find((v) => v === p.privacy) ?? "public";
    const startAt = typeof p.startAt === "string" && Number.isFinite(new Date(p.startAt).getTime()) ? new Date(p.startAt).toISOString() : undefined;
    const everyHours = typeof p.everyHours === "number" && Number.isFinite(p.everyHours) ? clamp(p.everyHours, 0, 24 * 30) : undefined;
    out.publish = { privacy, ...(startAt ? { startAt } : {}), ...(everyHours ? { everyHours } : {}) };
  }
  return out;
}

/**
 * Moments you chose, from the form's text ("12:30-13:05 the clutch") or a
 * list of {start, end, title?, hook?} in seconds. Bad ones are dropped (the
 * form shows why before you send it).
 */
export function cleanMoments(raw: unknown): ChosenMoment[] {
  const list: unknown[] = typeof raw === "string" ? parseMoments(raw.slice(0, 4000)).moments : Array.isArray(raw) ? raw : [];
  const out: ChosenMoment[] = [];
  for (const m of list.slice(0, 50)) {
    if (!m || typeof m !== "object") continue;
    const x = m as Record<string, unknown>;
    const start = Number(x.start);
    const end = Number(x.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end - start < MOMENT_MIN || end - start > MOMENT_MAX) continue;
    const title = typeof x.title === "string" && x.title.trim() ? x.title.trim().slice(0, 100) : undefined;
    const hook = typeof x.hook === "string" && x.hook.trim() ? x.hook.trim().slice(0, 40) : undefined;
    out.push({ start: Math.round(start * 100) / 100, end: Math.round(end * 100) / 100, ...(title ? { title } : {}), ...(hook ? { hook } : {}) });
  }
  return out.sort((a, b) => a.start - b.start);
}
