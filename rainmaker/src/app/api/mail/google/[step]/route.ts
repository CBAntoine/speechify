import { cookies } from "next/headers";
import { after, NextResponse } from "next/server";
import { HttpError, route } from "@/lib/http";
import { syncPipelineContacts } from "@/lib/mail/contacts";
import { authUrl, describeAccount, exchangeCode, GMAIL_SCOPE, googleConfigured, MailError, primeAccessToken, revokeToken, sealRefreshToken } from "@/lib/mail/google";
import { gmailCeiling } from "@/lib/mail/plan";
import { pkce, randomToken } from "@/lib/mail/seal";
import { clearTick, mailState, updateMail } from "@/lib/mail/store";
import { siteUrl } from "@/lib/site";

// Connecting Gmail: start sends the owner to Google; Google sends them back
// to callback with a one-time code, which becomes a lasting (sealed) key.

export const dynamic = "force-dynamic";

const COOKIE = "rm_gmail_oauth";
const COOKIE_PATH = "/api/mail/google";
type Params = { params: Promise<{ step: string }> };

function back(base: string, result: string, why?: string) {
  const res = NextResponse.redirect(`${base}/email?gmail=${result}${why ? `&why=${encodeURIComponent(why.slice(0, 200))}` : ""}`, 303);
  res.cookies.set(COOKIE, "", { path: COOKIE_PATH, maxAge: 0 });
  return res;
}

export async function GET(req: Request, { params }: Params) {
  const step = (await params).step;
  const base = siteUrl(req);

  if (step === "start") {
    if (!googleConfigured()) return NextResponse.redirect(`${base}/setup#email`, 303);
    const { verifier, challenge } = pkce();
    const state = randomToken(16);
    const hint = (await mailState()).account?.email;
    const res = NextResponse.redirect(authUrl({ base, state, challenge, hint }), 303);
    res.cookies.set(COOKIE, `${state}.${verifier}`, { httpOnly: true, secure: base.startsWith("https://"), sameSite: "lax", path: COOKIE_PATH, maxAge: 600 });
    return res;
  }

  if (step !== "callback") return Response.json({ error: "Not found" }, { status: 404 });
  const url = new URL(req.url);
  const [state, verifier] = ((await cookies()).get(COOKIE)?.value ?? "").split(".");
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
  if (acc) await revokeToken(acc.token);
  await updateMail((mail) => {
    mail.account = undefined;
    mail.tick = undefined;
  });
  await clearTick();
  return Response.json({ ok: true });
});
