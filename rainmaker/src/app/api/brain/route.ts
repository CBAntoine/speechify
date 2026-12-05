import { teamSpec } from "@/lib/agents/eleven-team";
import { aiStatus } from "@/lib/brain";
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

export const PUT = route(async (req: Request) => {
  const b = await readBody<{ use?: string }>(req);
  const use = b.use === "elevenlabs" ? "elevenlabs" : b.use === "claude" ? "claude" : undefined;
  if (!use) throw new HttpError(400, "Pick Claude or your ElevenLabs agent");
  if (use === "elevenlabs") {
    if (!elevenEnabled()) throw new HttpError(400, notConnected("elevenlabs", "Your ElevenLabs agent"));
    try {
      await syncHelper(WRITER_SPEC);
      await syncHelper(teamSpec());
    } catch (err) {
      throw new HttpError(502, `Couldn't set up your ElevenLabs agent, so Claude still does the AI work. ${err instanceof Error ? err.message : String(err)}`);
    }
  } else if (!claudeEnabled()) {
    throw new HttpError(400, notConnected("claude"));
  }
  await update((d) => {
    d.brain = { ...d.brain, use };
  });
  return Response.json(await aiStatus());
});
