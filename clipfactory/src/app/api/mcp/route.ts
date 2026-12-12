import { act, snapshot } from "@/server/app";
import { createMcp, mcpHttp } from "@/server/mcp";

export const dynamic = "force-dynamic";

const server = createMcp({ act, snapshot });

/**
 * The clipping manager as an MCP server (Streamable HTTP), for Claude Code,
 * Claude Desktop (through scripts/mcp.ts) or any MCP client:
 *   claude mcp add --transport http clipfactory http://127.0.0.1:3200/api/mcp
 * Tools and checks: src/server/mcp.ts.
 */
export async function POST(req: Request) {
  return mcpHttp(req, server);
}

// Every reply comes back on its POST: no event stream, no sessions to end.
const notHere = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export const GET = notHere;
export const DELETE = notHere;
