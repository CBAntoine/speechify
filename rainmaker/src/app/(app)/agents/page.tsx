import type { Metadata } from "next";
import { AgentConsole } from "@/components/agents/AgentConsole";
import { PageHead } from "@/components/ui";
import { AGENTS } from "@/lib/agents/roster";
import { listRuns } from "@/lib/agents/runner";
import { integrations } from "@/lib/config";
import { aiStatus } from "@/lib/brain";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Agents" };

export default async function AgentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const runs = await listRuns();
  const i = integrations();
  const ai = await aiStatus();
  return (
    <div className="page">
      <PageHead
        title="Agents"
        sub={
          ai.brain === "elevenlabs"
            ? "Give one a goal in plain English and watch it work. Your ElevenLabs agent does the thinking."
            : ai.brain === "claude"
              ? `Give one a goal in plain English and watch it work. Each run is capped at $${i.runBudgetUsd.toFixed(2)}.`
              : `Give an agent a goal in plain English and watch it work. Until ${ai.use === "elevenlabs" ? "ElevenLabs" : "Claude"} is connected (see Setup), they follow a fixed script with the real tools.`
        }
      />
      <AgentConsole
        key={[one(sp.agent), one(sp.goal)].join("|")}
        agents={AGENTS.map((a) => ({ id: a.id, name: a.name, role: a.role, description: a.description, icon: a.icon, color: a.color, presets: a.presets, tools: a.tools, system: a.system }))}
        runs={runs.map(({ events, ...r }) => ({ ...r, steps: events.filter((e) => e.kind === "tool_call").length }))}
        initialAgent={one(sp.agent)}
        initialGoal={one(sp.goal)}
        brain={ai.brain}
      />
    </div>
  );
}
