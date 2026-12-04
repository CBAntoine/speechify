import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath, OWNER_DEVICE_COOKIE, SESSION_COOKIE, signedOutHome, verifySession } from "@/lib/auth";

// Sign-in gate. Set APP_PASSWORD before deploying anywhere public: without it,
// anyone with the URL could use your CRM and spend your API credits.
// Signing in once keeps a phone signed in for 180 days.

export async function proxy(request: NextRequest) {
  const password = process.env.APP_PASSWORD;
  if (!password) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();
  if (await verifySession(request.cookies.get(SESSION_COOKIE)?.value, password)) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const url = request.nextUrl.clone();
  // Visitors who aren't signed in see the sales storefront at the root
  // address; the team signs in from its footer. The owner's own device and
  // the installed app go straight to the sign-in screen instead.
  if (pathname === "/") {
    url.pathname = signedOutHome({ ownerDevice: request.cookies.has(OWNER_DEVICE_COOKIE), fromApp: request.nextUrl.searchParams.get("source") === "app" });
    url.search = "";
    return NextResponse.redirect(url);
  }
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
