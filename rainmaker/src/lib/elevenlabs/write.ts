import "server-only";
import { z } from "zod";
import { extractJson, hidePlaceholders, restorePlaceholders } from "./chat";
import { openHelperChat, WRITER_SPEC } from "./helper-agents";

// Writing jobs (scripts, emails, ads, storyboards) done by the owner's
// ElevenLabs agent instead of Claude: the same instructions, the same answer
// shape, checked with the same schema. A reply that doesn't fit is sent back
// once or twice with what was wrong.

const FIXES = 2;

/** Room for a job on the longest route limit (5 minutes), with time to save the result. */
const JOB_MS = 270_000;

function schemaText(schema: z.ZodType): string {
  try {
    return JSON.stringify(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }));
  } catch {
    return "(a JSON object with the fields the instructions describe)";
  }
}

function issues(err: z.ZodError): string {
  return err.issues
    .slice(0, 8)
    .map((i) => `${i.path.length ? i.path.join(".") : "the object"}: ${i.message}`)
    .join("; ");
}

/**
 * One structured answer from the ElevenLabs Writer agent. `what` finishes
 * "couldn't …" in an error, e.g. "write this script".
 */
export async function elevenJson<S extends z.ZodType>(schema: S, system: string, user: string, what: string): Promise<z.infer<S>> {
  const sys = hidePlaceholders(system);
  const msg = hidePlaceholders(user);
  const names = [...new Set([...sys.names, ...msg.names])];
  const prompt = [
    sys.text,
    "",
    "HOW TO ANSWER",
    "You're answering an app, not chatting with a person. Reply with exactly one JSON object and nothing else: no greeting, no explanation, no code fences. It must match this JSON Schema:",
    schemaText(schema),
  ].join("\n");

  const check = (replies: string[]): { ok: true; value: z.infer<S> } | { ok: false; why: string } => {
    // One reply normally; if ElevenLabs split it, the pieces may join mid-string.
    const raw = extractJson(restorePlaceholders(replies.join(""), names)) ?? extractJson(restorePlaceholders(replies.join("\n"), names));
    if (!raw) return { ok: false, why: "it wasn't one JSON object" };
    const r = schema.safeParse(raw);
    return r.success ? { ok: true, value: r.data } : { ok: false, why: issues(r.error) };
  };

  const deadline = Date.now() + JOB_MS;
  const chat = await openHelperChat(WRITER_SPEC, { prompt });
  try {
    chat.send(msg.text);
    let last = "";
    for (let attempt = 0; attempt <= FIXES; attempt++) {
      const t = await chat.turn({ accept: (r) => check(r).ok, settleMs: 3000, idleMs: 150_000, deadline });
      const c = check(t.replies);
      if (c.ok) return c.value;
      last = t.replies.join(" ").trim();
      if (t.timedOut) throw new Error(`Your ElevenLabs agent took too long to ${what}. Try again.`);
      if (t.ended || attempt === FIXES) break;
      chat.send(`That reply can't be used: ${c.why}. Send the whole answer again as one JSON object that matches the schema, with nothing before or after it.`);
    }
    const said = last ? ` It said: "${last.slice(0, 140)}${last.length > 140 ? "…" : ""}"` : "";
    throw new Error(`Your ElevenLabs agent couldn't ${what} in the shape Rainmaker needs.${said} Try again.`);
  } finally {
    chat.close();
  }
}
