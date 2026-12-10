/** The Santa agent built for this app. Override with ELEVENLABS_AGENT_ID. */
export const DEFAULT_AGENT_ID = "agent_0401m9evaj1qech97dybtz1g0d7a";

export function agentId(): string {
  return process.env.ELEVENLABS_AGENT_ID || DEFAULT_AGENT_ID;
}

export function elevenLabsEnabled(): boolean {
  return Boolean(process.env.ELEVENLABS_API_KEY);
}

/**
 * Mints a short-lived WebRTC conversation token for one Santa call. The agent
 * has authentication switched on, so a call can only start with one of these.
 */
export async function mintConversationToken(): Promise<string> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("ELEVENLABS_API_KEY is not set");
  const res = await fetch(
    `https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=${encodeURIComponent(agentId())}`,
    { headers: { "xi-api-key": key }, cache: "no-store" },
  );
  if (!res.ok) throw new Error(`ElevenLabs token request failed: ${res.status} ${await res.text().catch(() => "")}`);
  const data = (await res.json()) as { token?: string };
  if (!data.token) throw new Error("ElevenLabs returned no token");
  return data.token;
}
