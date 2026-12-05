import { claudeEnabled } from "@/lib/config";
import { aiStatus, claudeOnly } from "@/lib/brain";
import { blockedSentence } from "@/lib/claude/blocked";
import { researchWeb } from "@/lib/claude/research";
import { HttpError, readBody, route } from "@/lib/http";
import { notConnected } from "@/lib/setup";

export const maxDuration = 180;

export const POST = route(async (req: Request) => {
  const b = await readBody<{ question?: string }>(req);
  if (!claudeEnabled()) throw new HttpError(400, notConnected("claude", "Web research"));
  const ai = await aiStatus();
  if (ai.covering && ai.down) throw new HttpError(400, `${blockedSentence(ai.down.why)} Web research is Claude's job, so it's off until that's fixed. Your ElevenLabs agent does the rest of the AI work meanwhile.`);
  if (ai.brain !== "claude") throw new HttpError(400, "Web research is Claude's job, and it's off while your ElevenLabs agent does the AI work. Switch back to Claude in Settings to use it.");
  if (!b.question?.trim()) throw new HttpError(400, "Ask a question");
  const question = b.question.trim().slice(0, 800);
  return Response.json(await claudeOnly(() => researchWeb(question)));
});
