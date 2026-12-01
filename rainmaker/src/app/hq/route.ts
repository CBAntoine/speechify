import { promises as fs } from "node:fs";
import path from "node:path";
import { BUILD } from "@/lib/build";
import { hostPage } from "@/lib/world/page";

// "HQ in 3D": the business as a live 3D scene. The page is one
// self-contained HTML file (world/hq.html) that also runs on its own with a
// demo feed; served from here, behind the sign-in, it's handed the live
// feed (/api/world) and a way back to the app, and its 3D library and fonts
// come from the app instead of public CDNs.
//
// The page is the same for everyone (the private numbers come from the
// feed), so it is put together once, when the app is built. A missing file,
// or a page that would still load something from outside, fails the build
// instead of failing the screen later. The sign-in gate (proxy.ts) runs in
// front of it like any other path.

export const dynamic = "force-static";

const HOST = { feed: "/api/world", pollSeconds: 20, back: { href: "/", label: "Rainmaker" }, build: BUILD };

export async function GET() {
  const page = await fs.readFile(path.join(process.cwd(), "world", "hq.html"), "utf8");
  return new Response(hostPage(page, HOST), { headers: { "content-type": "text/html; charset=utf-8" } });
}
