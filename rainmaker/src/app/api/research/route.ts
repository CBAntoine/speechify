import { claudeEnabled } from "@/lib/config";
import { currentBrain } from "@/lib/brain";
import { researchWeb } from "@/lib/claude/research";
import { HttpError, readBody, route } from "@/lib/http";
import { notConnected } from "@/lib/setup";

export const maxDuration = 180;

export const POST = route(async (req: Request) => {
  const b = await readBody<{ question?: string }>(req);
  if (!claudeEnabled()) throw new HttpError(400, notConnected("claude", "Web research"));
  if ((await currentBrain()) !== "claude") throw new HttpError(400, "Web research is Claude's job, and it's off while your ElevenLabs agent does the AI work. Switch back to Claude in Settings to use it.");
  if (!b.question?.trim()) throw new HttpError(400, "Ask a question");
  return Response.json(await researchWeb(b.question.trim().slice(0, 800)));
});
