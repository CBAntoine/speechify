import "server-only";
import { elevenParams, slowToolSecs } from "@/lib/copilot/spec";
import type { ClientToolDef } from "@/lib/elevenlabs/agent-sync";
import { hidePlaceholders, type AgentChat } from "@/lib/elevenlabs/chat";
import { firecrawlEnabled } from "@/lib/firecrawl";
import { helperBody, openHelperChat, type HelperSpec } from "@/lib/elevenlabs/helper-agents";
import { AGENTS, type AgentDef, type ToolName } from "./roster";
import { toolsFor } from "./tools";

// The team agents (Prospector, Outreach, Ads, Ops, Email Manager) run on the owner's
// ElevenLabs "Team" agent when they picked it for the AI work. The Team
// agent carries every team tool; each run's instructions name the ones its
// role may use, and the runner refuses the rest.

/** Claude's web research is off while ElevenLabs does the AI work; Firecrawl, when connected, does it instead. */
const off = (): ToolName[] => (firecrawlEnabled() ? [] : ["research_web"]);

export const FINISH = "finish";

/** The tools this role may use on ElevenLabs. */
export function teamTools(def: AgentDef): ToolName[] {
  const skip = off();
  return def.tools.filter((t) => !skip.includes(t));
}

const TEAM_PROMPT = `You are one of Rainmaker's team agents for a marketing agency: the Prospector, Outreach, Ads, Ops or Email agent. Each conversation brings your role, the agency's details and a goal. Do the work with your tools, then call ${FINISH} with a short summary.`;

let spec: HelperSpec | undefined;

/** Built on first use: the tool list comes from lib/agents/tools.ts, which loads after this file. */
export function teamSpec(): HelperSpec {
  if (spec) return spec;
  const names = [...new Set(AGENTS.flatMap(teamTools))];
  const tools: ClientToolDef[] = [
    ...toolsFor(names).map((t) => ({ name: t.name, description: t.description, parameters: elevenParams(t.input_schema), timeoutSecs: slowToolSecs(t.name) ?? 30 })),
    {
      name: FINISH,
      description: "Call this once, when the whole task is done, with a short summary for the owner: what you did, what you found and what they should do next. It ends your run.",
      parameters: { type: "object", properties: { summary: { type: "string", description: "Two to five plain sentences for the owner." } }, required: ["summary"] },
      timeoutSecs: 10,
    },
  ];
  spec = { kind: "team", title: "Team", tools, body: (ids, full) => helperBody({ prompt: TEAM_PROMPT, toolIds: ids, maxTokens: 8000, maxSeconds: 900, full }) };
  return spec;
}

/** This run's instructions: the role's own, plus how a run works here. */
export function teamPrompt(def: AgentDef): string {
  const tools = teamTools(def);
  const skip = off();
  const lost = def.tools.filter((t) => skip.includes(t));
  return hidePlaceholders(
    [
      def.system,
      "",
      "HOW THIS RUN WORKS",
      "- You're working on your own inside Rainmaker, not chatting with a person. The first message gives the agency's details and your goal.",
      "- Do the whole task with your tools, one step at a time. Don't ask questions: make sensible choices and say what you assumed.",
      `- Tools you may use: ${tools.join(", ")}, and ${FINISH}. Any other tool will refuse.`,
      lost.length ? "- Web research isn't available in this run: skip any step that needs it and use what the tools give you." : "",
      `- When the work is done, call ${FINISH} with a short summary. Keep chat replies short; the owner reads the steps.`,
    ]
      .filter(Boolean)
      .join("\n")
  ).text;
}

export function openTeamChat(def: AgentDef): Promise<AgentChat> {
  return openHelperChat(teamSpec(), { prompt: teamPrompt(def) });
}
