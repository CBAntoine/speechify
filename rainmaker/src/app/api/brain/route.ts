import { teamSpec } from "@/lib/agents/eleven-team";
import { aiStatus, claudeIsBlocked, claudeWorks } from "@/lib/brain";
import { claude, claudeBlock, MODEL } from "@/lib/claude/client";
import { claudeEnabled, elevenEnabled } from "@/lib/config";
import { syncHelper, WRITER_SPEC } from "@/lib/elevenlabs/helper-agents";
import { HttpError, readBody, route } from "@/lib/http";
import { notConnected } from "@/lib/setup";
import { update } from "@/lib/store";

// Who does the AI work (Settings). Picking the ElevenLabs agent sets up its
// two helper agents in the owner's ElevenLabs workspace first, so a key
// without agent access shows up here rather than in the middle of a job.

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const GET = route(async () => Response.json(await aiStatus()));

/** `use`: the pick. `backup`: whether the ElevenLabs agent may take over when Claude can't work. Either or both. */
export const PUT = route(async (req: Request) => {
  const b = await readBody<{ use?: string; backup?: boolean }>(req);
  const use = b.use === "elevenlabs" ? "elevenlabs" : b.use === "claude" ? "claude" : undefined;
  const backup = typeof b.backup === "boolean" ? b.backup : undefined;
  if (!use && backup === undefined) throw new HttpError(400, "Pick Claude or your ElevenLabs agent");
  if (use === "elevenlabs") {
    if (!elevenEnabled()) throw new HttpError(400, notConnected("elevenlabs", "Your ElevenLabs agent"));
    try {
      await syncHelper(WRITER_SPEC);
      await syncHelper(teamSpec());
    } catch (err) {
      throw new HttpError(502, `Couldn't set up your ElevenLabs agent, so Claude still does the AI work. ${err instanceof Error ? err.message : String(err)}`);
    }
  } else if (use === "claude" && !claudeEnabled()) {
    throw new HttpError(400, notConnected("claude"));
  }
  await update((d) => {
    const next = { ...d.brain, use: use ?? d.brain?.use ?? "claude" };
    if (backup !== undefined) next.backup = backup;
    // A fresh pick starts clean: Claude gets the next job, and steps aside again if it still can't work.
    if (use) delete next.claudeDown;
    d.brain = next;
  });
  return Response.json(await aiStatus());
});

/**
 * "Check Claude again" in Settings: asks Claude for one word, so the owner
 * knows right away whether the credits they added have arrived. Costs a
 * fraction of a cent.
 */
export const POST = route(async () => {
  if (!claudeEnabled()) throw new HttpError(400, notConnected("claude"));
  try {
    await claude().messages.create({ model: MODEL, max_tokens: 1, messages: [{ role: "user", content: "Hi" }] });
    await claudeWorks();
  } catch (err) {
    const why = claudeBlock(err);
    // Anything else (busy, unreachable) says nothing about the block: report it and leave things as they are.
    if (!why) throw err;
    await claudeIsBlocked(why, true);
  }
  return Response.json(await aiStatus());
});
