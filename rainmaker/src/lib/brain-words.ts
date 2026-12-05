// Who does the AI work, in words for the screen. No server imports: client
// components use it too.

/** The owner's pick in Settings. */
export type BrainChoice = "claude" | "elevenlabs";
/** What actually does the work: the pick if it's connected, otherwise nothing (templates). */
export type Brain = BrainChoice | "none";

export interface AiStatus {
  /** What the owner picked. */
  use: BrainChoice;
  /** What does the work right now. */
  brain: Brain;
  /** Something can write (scripts, emails, ads). */
  writes: boolean;
  /** Claude's web research is on (only when Claude does the work). */
  research: boolean;
  claude: boolean;
  elevenlabs: boolean;
}

/** "Claude" or "your ElevenLabs agent"; start=true capitalises it for the start of a sentence. */
export function brainName(b: Brain | BrainChoice, start = false): string {
  if (b === "elevenlabs") return start ? "Your ElevenLabs agent" : "your ElevenLabs agent";
  return "Claude";
}
