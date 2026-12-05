import "server-only";
import { claudeEnabled, elevenEnabled } from "@/lib/config";
import { notConnected } from "@/lib/setup";
import { pushActivity } from "@/lib/repo";
import { readDb, update } from "@/lib/store";
import { claudeBlock } from "@/lib/claude/client";
import { blockedClause, blocksEverything, type ClaudeBlock } from "@/lib/claude/blocked";
import { brainFactsOf, brainOf, canCover, coveringFor, firstTry, statusOf, type AiStatus, type Brain, type BrainChoice, type BrainFacts } from "@/lib/brain-words";

// Who does the AI work: Claude (the default) or the owner's ElevenLabs agent.
// The pick lives in the database so it holds across devices and servers.
//
// With Claude picked, the ElevenLabs agent also takes over while Claude can't
// work at all (out of credits, over its spending limit, key refused): it does
// the job in hand, and the next ones until Claude works again. It never goes
// the other way: someone who picked ElevenLabs to save Claude credits isn't
// billed by Claude because ElevenLabs had a problem. The rules themselves are
// in lib/brain-words.ts.

export async function brainFacts(): Promise<BrainFacts> {
  return brainFactsOf((await readDb()).brain, { claude: claudeEnabled(), elevenlabs: elevenEnabled() });
}

/** The owner's pick in Settings. */
export async function chosenBrain(): Promise<BrainChoice> {
  return (await brainFacts()).use;
}

/** What does the work right now: the pick, or the ElevenLabs agent covering for Claude. */
export async function currentBrain(): Promise<Brain> {
  return brainOf(await brainFacts());
}

/** Something can write: scripts, emails, ads (otherwise the app uses templates). */
export async function writingReady(): Promise<boolean> {
  return (await currentBrain()) !== "none";
}

/** Claude's web research: only while Claude does the AI work. */
export async function webResearchReady(): Promise<boolean> {
  return (await currentBrain()) === "claude";
}

/** "… needs Claude/ElevenLabs, which isn't connected yet…", for whichever the owner picked. */
export async function brainMissing(what?: string): Promise<string> {
  return notConnected((await chosenBrain()) === "elevenlabs" ? "elevenlabs" : "claude", what);
}

export async function aiStatus(): Promise<AiStatus> {
  return statusOf(await brainFacts());
}

/**
 * Claude just failed a job because it can't work at all. Remembered, so the
 * next jobs go straight to the ElevenLabs agent instead of failing first.
 * A block on one kind of job isn't remembered unless `always` is set.
 */
export async function claudeIsBlocked(why: ClaudeBlock, always = false): Promise<void> {
  if (!always && !blocksEverything(why)) return;
  try {
    await update((d) => {
      if (d.brain?.use === "elevenlabs") return;
      const at = new Date().toISOString();
      const was = d.brain?.claudeDown;
      d.brain = { ...d.brain, use: "claude", claudeDown: { why, since: was?.since ?? at, checkedAt: at } };
      if (was) return;
      const covered = elevenEnabled() && d.brain.backup !== false;
      pushActivity(d, { kind: "system", text: covered ? `${blockedClause(why)}, so your ElevenLabs agent took over the AI work` : `${blockedClause(why)}, so AI jobs can't run until that's fixed` });
    });
  } catch (err) {
    console.error("[rainmaker] could not save that Claude is blocked", err);
  }
}

/** Claude just did a job: forget an earlier block. Only worth calling when one was on record. */
export async function claudeWorks(): Promise<void> {
  try {
    await update((d) => {
      if (!d.brain?.claudeDown) return;
      const rest = { ...d.brain };
      delete rest.claudeDown;
      d.brain = rest;
      pushActivity(d, { kind: "system", text: "Claude is working again, so it does the AI work" });
    });
  } catch (err) {
    console.error("[rainmaker] could not save that Claude works again", err);
  }
}

/**
 * One AI job. Claude does it, unless the owner picked their ElevenLabs agent,
 * or Claude can't work and the ElevenLabs agent may take over.
 */
export async function aiJob<T>(job: { claude: () => Promise<T>; eleven: () => Promise<T> }): Promise<T> {
  const f = await brainFacts();
  if (f.use === "elevenlabs") return job.eleven();
  // Already covering, and Claude was tried a moment ago: straight to the ElevenLabs agent.
  let why = firstTry(f, Date.now()) === "elevenlabs" ? coveringFor(f) : undefined;
  if (!why) {
    try {
      const out = await job.claude();
      if (f.down) await claudeWorks();
      return out;
    } catch (err) {
      const block = claudeBlock(err);
      if (!block) throw err;
      await claudeIsBlocked(block);
      // Nothing may take over: the error says what's wrong in plain words (describeError).
      if (!canCover(f)) throw err;
      why = block;
    }
  }
  try {
    return await job.eleven();
  } catch (err) {
    // Both are stuck: say so, or the owner only hears about the ElevenLabs half.
    throw new Error(`${blockedClause(why)}, and your ElevenLabs agent couldn't take over: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** A job only Claude can do (web research). Notes on the way whether Claude is blocked or working again. */
export async function claudeOnly<T>(run: () => Promise<T>): Promise<T> {
  const f = await brainFacts();
  try {
    const out = await run();
    if (f.down) await claudeWorks();
    return out;
  } catch (err) {
    const block = claudeBlock(err);
    if (block) await claudeIsBlocked(block);
    throw err;
  }
}
