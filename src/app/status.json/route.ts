import { LOCATIONS, NEWS, TIPS } from "@/lib/data";

/** What this deploy is serving. The daily job reads it to check that its update went live. */
export const dynamic = "force-static";

export function GET() {
  return Response.json({
    updatedAt: NEWS.updatedAt,
    finds: LOCATIONS.length,
    tips: TIPS.length,
    commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null,
  });
}
