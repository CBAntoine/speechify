import { promises as fs } from "node:fs";
import path from "node:path";

// "HQ in 3D": the business as a live 3D scene. The page is one
// self-contained HTML file (world/hq.html) that also runs on its own with a
// demo feed; served from here, behind the sign-in, it's handed the live
// feed (/api/world) and a way back to the app.

export const dynamic = "force-dynamic";

const HOST = { feed: "/api/world", pollSeconds: 20, back: { href: "/", label: "Rainmaker" } };
let page: string | undefined;

export async function GET() {
  if (!page || process.env.NODE_ENV !== "production") page = await fs.readFile(path.join(process.cwd(), "world", "hq.html"), "utf8");
  const html = page.replace("<body>", `<body>\n<script>window.BUSINESS_WORLD_HOST = ${JSON.stringify(HOST)};</script>`);
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });
}
