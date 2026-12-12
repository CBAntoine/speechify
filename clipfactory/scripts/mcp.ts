// Clip Factory's MCP server for clients that start servers over stdio
// (Claude Desktop's config file, for one). Each message goes to the running
// app's /api/mcp, so start Clip Factory first (npm start or npm run dev).
//
//   claude_desktop_config.json:
//   { "mcpServers": { "clip-factory": { "command": "node", "args": ["/full/path/to/clipfactory/scripts/mcp.ts"] } } }
//
// CF_MCP_URL points it elsewhere (default http://127.0.0.1:3200/api/mcp).
// CF_MCP_TOKEN, when set, is sent as a Bearer token.
// stdout carries protocol messages only; notes go to stderr.
import readline from "node:readline";

const endpoint = process.env.CF_MCP_URL || "http://127.0.0.1:3200/api/mcp";
const token = process.env.CF_MCP_TOKEN?.trim();
let version: string | undefined;

type Msg = { id?: string | number | null; method?: string; result?: { protocolVersion?: unknown } };

const send = (msg: unknown) => process.stdout.write(`${JSON.stringify(msg)}\n`);

async function forward(line: string) {
  let msg: Msg | Msg[];
  try {
    msg = JSON.parse(line) as Msg | Msg[];
  } catch {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  // Requests get an answer even when the app can't be reached.
  const ids = (Array.isArray(msg) ? msg : [msg]).filter((m) => m && typeof m.method === "string" && m.id !== undefined).map((m) => m.id);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(version ? { "MCP-Protocol-Version": version } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: line,
    });
    if (res.status === 202) return;
    const text = await res.text();
    let out: (Msg & { error?: unknown }) | Msg[];
    try {
      out = JSON.parse(text) as Msg | Msg[];
    } catch {
      throw new Error(`Clip Factory answered ${res.status}: ${text.slice(0, 200)}`);
    }
    if (!Array.isArray(out) && !("jsonrpc" in out)) throw new Error(typeof out.error === "string" ? out.error : `Clip Factory answered ${res.status}.`);
    for (const r of Array.isArray(out) ? out : [out]) if (typeof r.result?.protocolVersion === "string") version = r.result.protocolVersion;
    send(out);
  } catch (err) {
    const e = err as Error & { cause?: { code?: string } };
    const why = e.cause?.code === "ECONNREFUSED" || e.message === "fetch failed" ? `Clip Factory isn't running at ${new URL(endpoint).origin}. Start it (npm start in the clipfactory folder) and try again.` : e.message;
    process.stderr.write(`clip-factory mcp: ${why}\n`);
    for (const id of ids) send({ jsonrpc: "2.0", id, error: { code: -32000, message: why } });
  }
}

// One message at a time, in order.
let queue = Promise.resolve();
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  queue = queue.then(() => forward(line));
});
rl.on("close", () => void queue.then(() => process.exit(0)));
