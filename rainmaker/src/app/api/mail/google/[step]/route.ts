import { cookies } from "next/headers";
import { after, NextResponse } from "next/server";
import { HttpError, route } from "@/lib/http";
import { syncPipelineContacts } from "@/lib/mail/contacts";
import { authUrl, describeAccount, exchangeCode, GMAIL_SCOPE, googleConfigured, MailError, primeAccessToken, revokeToken, sealRefreshToken } from "@/lib/mail/google";
import { gmailCeiling } from "@/lib/mail/plan";
import { pkce, randomToken } from "@/lib/mail/seal";
import { clearTick, mailState, updateMail } from "@/lib/mail/store";
import { siteUrl } from "@/lib/site";
import { readDb } from "@/lib/store";
import { describeChannel, primeYouTubeToken, YouTubeError } from "@/lib/youtube/client";
import { YT_SCOPES } from "@/lib/youtube/plan";
import { connectYouTube } from "@/lib/youtube/post";

// Connecting Gmail: start sends the owner to Google; Google sends them back
// to callback with a one-time code, which becomes a lasting (sealed) key.
// Connecting YouTube (start?for=youtube) goes the same way with the same
// Google keys and the same return address, so the owner adds one address in
// Google for both. Each has its own short-lived cookie, and the callback
// tells them apart by which one Google's answer matches.

export const dynamic = "force-dynamic";

const COOKIE = "rm_gmail_oauth";
const YT_COOKIE = "rm_yt_oauth";
const COOKIE_PATH = "/api/mail/google";
type Params = { params: Promise<{ step: string }> };

function back(base: string, result: string, why?: string) {
  const res = NextResponse.redirect(`${base}/email?gmail=${result}${why ? `&why=${encodeURIComponent(why.slice(0, 200))}` : ""}`, 303);
  res.cookies.set(COOKIE, "", { path: COOKIE_PATH, maxAge: 0 });
  return res;
}

/** Back to Faceless videos (and the video the owner was on) with what happened. */
function backToVideos(base: string, result: string, video: string | undefined, why?: string) {
  const q = new URLSearchParams({ youtube: result });
  if (why) q.set("why", why.slice(0, 200));
  if (video) q.set("v", video);
  const res = NextResponse.redirect(`${base}/faceless?${q}`, 303);
  res.cookies.set(YT_COOKIE, "", { path: COOKIE_PATH, maxAge: 0 });
  return res;
}

const VIDEO_ID = /^[A-Za-z0-9_]{3,60}$/;

async function youtubeCallback(base: string, code: string, verifier: string, video: string | undefined) {
  try {
    const t = await exchangeCode(code, verifier, base, "youtube");
    if (!t.refreshToken) return backToVideos(base, "norefresh", video);
    const granted = t.scope.split(/\s+/);
    if (!YT_SCOPES.every((s) => granted.includes(s))) return backToVideos(base, "scope", video);
    const ch = await describeChannel(t.accessToken);
    const sealed = sealRefreshToken(t.refreshToken);
    primeYouTubeToken(sealed, t.accessToken, t.expiresIn);
    await connectYouTube({ channelId: ch.channelId, channelTitle: ch.channelTitle, handle: ch.handle, token: sealed, scope: t.scope, connectedAt: new Date().toISOString() });
    return backToVideos(base, "connected", video);
  } catch (err) {
    const code = err instanceof YouTubeError ? err.code : "";
    const why = err instanceof Error ? err.message : String(err);
    return backToVideos(base, code === "api_disabled" || code === "nochannel" ? code : code === "permission" ? "scope" : "failed", video, why);
  }
}

export async function GET(req: Request, { params }: Params) {
  const step = (await params).step;
  const base = siteUrl(req);

  if (step === "start") {
    const q = new URL(req.url).searchParams;
    const youtube = q.get("for") === "youtube";
    if (!googleConfigured()) return NextResponse.redirect(`${base}/${youtube ? "settings#advanced" : "setup#email"}`, 303);
    const { verifier, challenge } = pkce();
    const state = randomToken(16);
    const cookie = { httpOnly: true, secure: base.startsWith("https://"), sameSite: "lax" as const, path: COOKIE_PATH, maxAge: 600 };
    if (youtube) {
      // Its own key, good for YouTube only, from whichever Google account owns the channel.
      const video = VIDEO_ID.test(q.get("back") ?? "") ? q.get("back")! : "";
      const res = NextResponse.redirect(authUrl({ base, state, challenge, scope: YT_SCOPES.join(" "), separate: true }), 303);
      res.cookies.set(YT_COOKIE, `${state}.${verifier}.${video}`, cookie);
      return res;
    }
    const hint = (await mailState()).account?.email;
    const res = NextResponse.redirect(authUrl({ base, state, challenge, hint }), 303);
    res.cookies.set(COOKIE, `${state}.${verifier}`, cookie);
    return res;
  }

  if (step !== "callback") return Response.json({ error: "Not found" }, { status: 404 });
  const url = new URL(req.url);
  const jar = await cookies();
  const [state, verifier] = (jar.get(COOKIE)?.value ?? "").split(".");
  const [ytState, ytVerifier, ytVideo] = (jar.get(YT_COOKIE)?.value ?? "").split(".");
  // Google's answer carries the state it was sent: that says which connection this is.
  const given = url.searchParams.get("state");
  if (ytState && ytVerifier && given === ytState) {
    const video = VIDEO_ID.test(ytVideo ?? "") ? ytVideo : undefined;
    if (url.searchParams.get("error")) return backToVideos(base, "denied", video);
    const code = url.searchParams.get("code");
    return code ? youtubeCallback(base, code, ytVerifier, video) : backToVideos(base, "expired", video);
  }
  // No Gmail sign-in under way either, but a YouTube one was: it's that one that went stale.
  if (!state && ytState) return backToVideos(base, url.searchParams.get("error") ? "denied" : "expired", VIDEO_ID.test(ytVideo ?? "") ? ytVideo : undefined);
  if (url.searchParams.get("error")) return back(base, "denied");
  const code = url.searchParams.get("code");
  if (!code || !state || !verifier || url.searchParams.get("state") !== state) return back(base, "expired");
  try {
    const t = await exchangeCode(code, verifier, base);
    if (!t.refreshToken) return back(base, "norefresh");
    if (!t.scope.split(/\s+/).includes(GMAIL_SCOPE)) return back(base, "scope");
    const info = await describeAccount(t.accessToken);
    const sealed = sealRefreshToken(t.refreshToken);
    primeAccessToken(sealed, t.accessToken, t.expiresIn);
    const usable = info.sendAs.filter((s) => !s.verificationStatus || s.verificationStatus === "accepted");
    const primary = usable.find((s) => s.isPrimary) ?? usable.find((s) => s.sendAsEmail.toLowerCase() === info.email);
    const preferred = usable.find((s) => s.isDefault) ?? primary;
    await updateMail((mail) => {
      const prev = mail.account?.email === info.email ? mail.account : undefined;
      mail.account = {
        email: info.email,
        name: primary?.displayName || undefined,
        token: sealed,
        scope: t.scope,
        connectedAt: new Date().toISOString(),
        workspace: !/@(gmail|googlemail)\.com$/i.test(info.email),
        // Reconnecting the same address carries on from where the last check stopped.
        historyId: prev?.historyId ?? info.historyId,
        signature: preferred?.signature || primary?.signature || undefined,
        aliases: usable.map((s) => ({ email: s.sendAsEmail.toLowerCase(), name: s.displayName || undefined, isDefault: s.isDefault })),
        labelId: prev?.labelId,
        error: undefined,
      };
      if (mail.settings.sendAs && !mail.account.aliases?.some((a) => a.email === mail.settings.sendAs)) mail.settings.sendAs = "";
      mail.settings.dailyCap = Math.min(mail.settings.dailyCap, gmailCeiling(mail.account));
      mail.settings.agentDailyCap = Math.min(mail.settings.agentDailyCap, mail.settings.dailyCap);
      // Google only sends people back to an address added in Google Cloud, so this is the app's real address.
      mail.siteUrl = base;
    });
    // Leads with an email and paying customers become contacts.
    after(() => syncPipelineContacts().then(
      () => undefined,
      () => undefined
    ));
    return back(base, "connected");
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    return back(base, err instanceof MailError && err.code === "api_disabled" ? "api_disabled" : "failed", why);
  }
}

export const POST = route(async (_req: Request, { params }: Params) => {
  if ((await params).step !== "disconnect") throw new HttpError(404, "Not found");
  const acc = (await mailState()).account;
  // Handing a key back to Google ends every key this app holds for that Google account, so with YouTube
  // connected (it may well be the same account) Gmail's key is only forgotten here.
  if (acc && !(await readDb()).youtube?.account) await revokeToken(acc.token);
  await updateMail((mail) => {
    mail.account = undefined;
    mail.tick = undefined;
  });
  await clearTick();
  return Response.json({ ok: true });
});
