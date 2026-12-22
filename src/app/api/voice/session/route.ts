import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { sign, verify, secureCookie } from "@/lib/server/signing";
import { CREW_COOKIE, crewCookieOptions, liveChatsUsed, readCrew, spendLiveChat } from "@/lib/server/crew";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { CREW_PASS, FEATURES, FREE_LIVE_CHATS, FREE_LIVE_DAYS } from "@/lib/site";

export const dynamic = "force-dynamic";

/**
 * Live conversations use the premium ElevenLabs voice agent, which costs money every
 * minute (about $0.08), so they're a taste for visitors and a perk for supporters.
 * Everyone gets the free on-device guide without limits. Three things cap the bill:
 * the allowances below, the per-network limit, and the agent's own daily and
 * per-call limits in ElevenLabs.
 */
const LIVE_COOKIE = "na_live";
const DEFAULT_AGENT_ID = "agent_7001m7t6yy2fekkta6jf0fnq0t14";
const DAY = 86_400_000;

interface FreeUse {
  /** When the current window started. */
  s: number;
  n: number;
}

const config = () => {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  return { apiKey, agentId: process.env.ELEVENLABS_AGENT_ID || (apiKey ? DEFAULT_AGENT_ID : undefined) };
};

async function allowance() {
  const jar = await cookies();
  const crew = await readCrew(jar.get(CREW_COOKIE)?.value);
  if (crew.claims) {
    const used = await liveChatsUsed(crew.claims);
    return { tier: "crew" as const, limit: CREW_PASS.liveChats, remaining: Math.max(0, CREW_PASS.liveChats - used), crew, free: null };
  }
  const saved = verify<FreeUse>(jar.get(LIVE_COOKIE)?.value);
  const free: FreeUse = saved && Date.now() - saved.s < FREE_LIVE_DAYS * DAY ? saved : { s: Date.now(), n: 0 };
  return { tier: "free" as const, limit: FREE_LIVE_CHATS, remaining: Math.max(0, FREE_LIVE_CHATS - free.n), crew, free };
}

/** A key that stops working shouldn't leave a dead button on the page: check it, but not on every visit. */
let health: { ok: boolean; at: number } | null = null;
async function requestToken(apiKey: string, agentId: string): Promise<string | null> {
  const res = await fetch(`https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=${encodeURIComponent(agentId)}`, {
    headers: { "xi-api-key": apiKey },
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  }).catch(() => null);
  const token = res?.ok ? ((await res.json()) as { token?: string }).token : undefined;
  if (!token) console.error("[voice] ElevenLabs refused a conversation token:", res?.status ?? "no answer");
  health = { ok: !!token, at: Date.now() };
  return token ?? null;
}

/** Is a live conversation on offer, and how many are left? */
export async function GET() {
  const { apiKey, agentId } = config();
  let live = false;
  if (apiKey && agentId) {
    if (health && Date.now() - health.at < (health.ok ? 10 : 3) * 60_000) live = health.ok;
    else live = !!(await requestToken(apiKey, agentId));
  }
  const { tier, limit, remaining } = await allowance();
  return NextResponse.json({ live, tier, limit, remaining }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * Starts one conversation with a short-lived token, so the API key never leaves the
 * server. It only counts once the browser reports it connected ({ event: "connected" }):
 * a declined mic prompt or a failed connection doesn't use anything up.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { event?: string };
  const { tier, limit, remaining, crew, free } = await allowance();

  if (body.event === "connected") {
    const res = NextResponse.json({ ok: true, live: true, tier, limit, remaining: Math.max(0, remaining - 1) });
    if (free) {
      res.cookies.set(LIVE_COOKIE, sign({ s: free.s, n: free.n + 1 }), {
        httpOnly: true,
        sameSite: "lax",
        secure: secureCookie,
        path: "/",
        maxAge: FREE_LIVE_DAYS * 86_400,
      });
    } else if (crew.claims) await spendLiveChat(crew.claims);
    if (crew.refreshed) res.cookies.set(CREW_COOKIE, crew.refreshed, crewCookieOptions);
    return res;
  }

  const { apiKey, agentId } = config();
  if (!apiKey || !agentId) {
    return NextResponse.json({ ok: false, error: "unconfigured", message: "Live chat isn't switched on." }, { status: 503 });
  }
  if (remaining <= 0) {
    return NextResponse.json(
      {
        ok: false,
        error: "quota",
        message:
          tier === "crew"
            ? "You've used all the live chats that came with your pass. The instant guide is still free and unlimited."
            : `That was this week's free live chat. ${FEATURES.pass ? `A ${CREW_PASS.name} comes with ${CREW_PASS.liveChats} more, and the` : "The"} instant guide stays free and unlimited.`,
      },
      { status: 429 },
    );
  }
  if (!rateLimit(`voice:${clientIp(req)}`, tier === "crew" ? 12 : 4, DAY)) {
    return NextResponse.json({ ok: false, error: "quota", message: "Too many live chats from this network today. The instant guide still works." }, { status: 429 });
  }

  const token = await requestToken(apiKey, agentId);
  if (!token) return NextResponse.json({ ok: false, error: "upstream", message: "The live line isn't answering right now." }, { status: 502 });
  const res = NextResponse.json({ ok: true, live: true, tier, limit, remaining, auth: { conversationToken: token } });
  if (crew.refreshed) res.cookies.set(CREW_COOKIE, crew.refreshed, crewCookieOptions);
  return res;
}
