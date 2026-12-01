import { BUILD } from "@/lib/build";

// Which build is live. An app left open on a phone asks this when it comes
// back to the screen; a different answer from its own stamp means a newer
// version has been deployed (see components/AppSync.tsx). The answer is
// fixed for the life of a build, so it's produced once at build time. It is
// public (see isPublicPath): the stamp is an opaque hash that says nothing
// about the business, and an app whose sign-in has lapsed still gets an answer.

export const dynamic = "force-static";

export function GET() {
  return Response.json({ build: BUILD });
}
