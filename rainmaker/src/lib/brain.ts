import "server-only";
import { claudeEnabled, elevenEnabled } from "@/lib/config";
import { notConnected } from "@/lib/setup";
import { readDb } from "@/lib/store";
import type { AiStatus, Brain, BrainChoice } from "@/lib/brain-words";

// Who does the AI work: Claude (the default) or the owner's ElevenLabs agent.
// The pick lives in the database so it holds across devices and servers.

export async function chosenBrain(): Promise<BrainChoice> {
  const db = await readDb();
  return db.brain?.use === "elevenlabs" ? "elevenlabs" : "claude";
}

/**
 * What does the work right now. The pick only, never the other one: someone
 * who chose ElevenLabs to save Claude credits shouldn't be billed by Claude
 * because a key went missing.
 */
export function brainFor(use: BrainChoice): Brain {
  if (use === "elevenlabs") return elevenEnabled() ? "elevenlabs" : "none";
  return claudeEnabled() ? "claude" : "none";
}

export async function currentBrain(): Promise<Brain> {
  return brainFor(await chosenBrain());
}

/**
 * True when the owner picked their ElevenLabs agent for the AI work. Picked
 * but not connected still counts: the job then says ElevenLabs isn't
 * connected rather than quietly running on Claude.
 */
export async function elevenWrites(): Promise<boolean> {
  return (await chosenBrain()) === "elevenlabs";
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
  const use = await chosenBrain();
  const brain = brainFor(use);
  return { use, brain, writes: brain !== "none", research: brain === "claude", claude: claudeEnabled(), elevenlabs: elevenEnabled() };
}
