import "server-only";
import { createHash } from "node:crypto";
import { elevenEnabled } from "@/lib/config";
import { notConnected } from "@/lib/setup";
import { readDb, update } from "@/lib/store";
import { AgentChat, type ChatInit } from "./chat";
import { syncClientAgent, type AgentBody, type ClientToolDef } from "./agent-sync";
import { AGENT_LLM, conversationCredential, ElevenError } from "./client";

// When the owner picks their ElevenLabs agent to do the AI work, Rainmaker
// makes two private text-only agents in their ElevenLabs workspace and keeps
// them in step with this code, like the copilot:
// - the Writer: scripts, emails, ads (no tools; answers with JSON)
// - the Team: runs the Prospector, Outreach, Ads and Ops agents with the
//   app's tools (its tool list lives in lib/agents/eleven-team.ts, which this
//   file must not import: the tools import the writers, which import this).
// Each conversation gets its own instructions through a prompt override.

export type HelperKind = "writer" | "team";

export interface HelperSpec {
  kind: HelperKind;
  /** "Writer" or "Team", for the agent's name in ElevenLabs. */
  title: string;
  tools: ClientToolDef[];
  /** full=false leaves out the optional settings, for a workspace that refuses one. */
  body: (toolIds: string[], full: boolean) => AgentBody;
}

/** What the server needs to hear: replies, tool calls, keep-alives. No audio: these agents only text. */
export const HELPER_EVENTS = [
  "conversation_initiation_metadata",
  "ping",
  "agent_response",
  "agent_response_correction",
  "agent_chat_response_part",
  "client_tool_call",
  "agent_tool_response",
  "interruption",
];

/** Private (signed links only), and each conversation may bring its own instructions. */
const HELPER_PLATFORM = {
  auth: { enable_auth: true },
  overrides: { conversation_config_override: { agent: { prompt: { prompt: true } }, conversation: { text_only: true } } },
};

/**
 * The body both helpers share. first_message is empty so the agent waits for
 * the job instead of greeting; turn_timeout is long so it doesn't ask "are
 * you still there?" while the server reads its reply.
 */
export function helperBody(o: { prompt: string; toolIds: string[]; maxTokens: number; maxSeconds: number; full: boolean }): AgentBody {
  return {
    conversation_config: {
      agent: {
        first_message: "",
        language: "en",
        prompt: { prompt: o.prompt, llm: AGENT_LLM, tool_ids: o.toolIds, ...(o.full ? { max_tokens: o.maxTokens } : {}) },
      },
      conversation: { text_only: true, max_duration_seconds: o.maxSeconds, client_events: HELPER_EVENTS },
      ...(o.full ? { turn: { turn_timeout: 30 } } : {}),
    },
    platform_settings: HELPER_PLATFORM,
  };
}

const WRITER_PROMPT = `You are the writer inside Rainmaker, a marketing agency's app. Each conversation brings its own instructions and one writing job. Answer with exactly what the instructions ask for, in the format they ask for, and nothing else.`;

export const WRITER_SPEC: HelperSpec = {
  kind: "writer",
  title: "Writer",
  tools: [],
  body: (toolIds, full) => helperBody({ prompt: WRITER_PROMPT, toolIds, maxTokens: 16000, maxSeconds: 600, full }),
};

export function helperHash(spec: HelperSpec): string {
  return createHash("sha256")
    .update(JSON.stringify({ body: spec.body([], true), tools: spec.tools }))
    .digest("hex")
    .slice(0, 16);
}

const g = globalThis as { __rmHelperSync?: Map<HelperKind, Promise<string>> };
const syncing = (g.__rmHelperSync ??= new Map());

/** Create or update the helper agent in ElevenLabs and remember it. */
export async function syncHelper(spec: HelperSpec): Promise<string> {
  const db = await readDb();
  const rec = db.brain?.[spec.kind];
  const opts = (full: boolean) => ({
    current: rec?.agentId,
    pinned: false,
    knownToolIds: rec?.toolIds,
    tools: spec.tools,
    body: (ids: string[]) => spec.body(ids, full),
    create: { name: `${db.profile.agencyName} – Rainmaker ${spec.title}`, tags: ["rainmaker", spec.kind] },
  });
  const res = await syncClientAgent(opts(true)).catch((err) => {
    // A workspace that refuses one of the optional settings still gets a working agent.
    if (err instanceof ElevenError && (err.status === 400 || err.status === 422)) {
      console.error(`[rainmaker] ElevenLabs ${spec.kind} agent: optional settings refused`, err.message);
      return syncClientAgent(opts(false));
    }
    throw err;
  });
  await update((d) => {
    d.brain = {
      ...d.brain,
      use: d.brain?.use ?? "claude",
      [spec.kind]: { agentId: res.agentId, toolIds: res.toolIds, syncedAt: new Date().toISOString(), hash: helperHash(spec) },
    };
  });
  return res.agentId;
}

/** The helper agent's id, syncing it first when the code changed since the last sync. */
export async function helperAgentId(spec: HelperSpec): Promise<string> {
  if (!elevenEnabled()) throw new ElevenError(notConnected("elevenlabs", "Your ElevenLabs agent"), 400);
  const rec = (await readDb()).brain?.[spec.kind];
  if (rec?.agentId && rec.hash === helperHash(spec)) return rec.agentId;
  let p = syncing.get(spec.kind);
  if (!p) {
    p = syncHelper(spec).finally(() => syncing.delete(spec.kind));
    syncing.set(spec.kind, p);
  }
  return p;
}

async function forget(kind: HelperKind) {
  await update((d) => {
    if (d.brain?.[kind]) d.brain[kind] = { ...d.brain[kind]!, hash: undefined };
  });
}

async function signedUrl(spec: HelperSpec): Promise<string> {
  const cred = await conversationCredential(await helperAgentId(spec), "text").catch(async (err) => {
    // Deleted in ElevenLabs since the last sync: make it again, once.
    if (err instanceof ElevenError && err.status === 404) {
      await forget(spec.kind);
      return conversationCredential(await helperAgentId(spec), "text");
    }
    throw err;
  });
  if (!("signedUrl" in cred)) throw new ElevenError("ElevenLabs didn't return a conversation link", 502);
  return cred.signedUrl;
}

/** A new text conversation with the helper agent, with this conversation's instructions. */
export async function openHelperChat(spec: HelperSpec, init: ChatInit): Promise<AgentChat> {
  return AgentChat.open(await signedUrl(spec), init);
}
