// A text conversation with an ElevenLabs agent, run from the server over the
// same WebSocket messages the official browser library (@elevenlabs/client)
// sends. Rainmaker uses it when the owner picks their ElevenLabs agent to do
// the AI work: the server sends the job as a chat message, answers the
// agent's tool calls itself, and reads the agent's replies.
//
// No server-only imports, so the tests can drive it against a fake agent.

export interface ChatInit {
  /** Replaces the agent's instructions for this conversation (the agent must allow it). */
  prompt?: string;
  dynamicVariables?: Record<string, string | number | boolean>;
}

export interface ToolAnswer {
  text: string;
  isError: boolean;
  /** End the turn once this result is sent (a "finish" tool). */
  end?: boolean;
}

export type ToolHandler = (name: string, params: Record<string, unknown>) => Promise<ToolAnswer>;

export interface TurnOptions {
  /** Runs a tool the agent asked for. Without one, every tool call gets an error back. */
  onTool?: ToolHandler;
  /** Each reply as it arrives. */
  onReply?: (text: string) => void;
  /** Called after each reply with all of this turn's replies; true ends the turn at once. */
  accept?: (replies: string[]) => boolean;
  /** Quiet time after a reply (with no tool running) that ends the turn. */
  settleMs?: number;
  /** Longest wait for the agent with no sign of life before giving up. */
  idleMs?: number;
  /** Epoch ms: the turn ends here (timedOut) whatever the agent is doing. */
  deadline?: number;
  signal?: AbortSignal;
}

export interface TurnResult {
  replies: string[];
  toolCalls: number;
  /** The agent or ElevenLabs ended the conversation. */
  ended: boolean;
  timedOut: boolean;
}

export class ChatError extends Error {
  kind: "connect" | "closed" | "agent" | "idle" | "aborted";
  constructor(message: string, kind: ChatError["kind"]) {
    super(message);
    this.kind = kind;
  }
}

type Incoming = { type?: string } & Record<string, unknown>;

interface Listener {
  reply(text: string): void;
  correction(original: string, corrected: string): void;
  tool(name: string, id: string, params: Record<string, unknown>): void;
  activity(): void;
  closed(normal: boolean, reason: string): void;
  failed(message: string): void;
}

const CLOSE_NORMAL = 1000;

export class AgentChat {
  private listener?: Listener;
  private replied: string[] = [];
  private ended = false;
  private endReason = "";
  private endNormal = true;
  /** Tool call ids already answered, so a repeated call isn't run twice. */
  private seen = new Set<string>();
  private ws: WebSocket;
  conversationId: string;

  private constructor(ws: WebSocket, conversationId: string) {
    this.ws = ws;
    this.conversationId = conversationId;
    ws.addEventListener("message", (ev) => this.onMessage(ev));
    ws.addEventListener("close", (ev) => {
      this.ended = true;
      this.endNormal = ev.code === CLOSE_NORMAL;
      this.endReason = ev.reason || (this.endNormal ? "The conversation ended." : `The connection closed (${ev.code}).`);
      this.listener?.closed(this.endNormal, this.endReason);
    });
  }

  /** Connect to a signed conversation URL, send the conversation's settings and wait until ElevenLabs accepts them. */
  static open(url: string, init: ChatInit = {}, timeoutMs = 20_000): Promise<AgentChat> {
    return new Promise((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(url, ["convai"]);
      } catch (err) {
        reject(new ChatError(`Couldn't reach ElevenLabs: ${err instanceof Error ? err.message : String(err)}`, "connect"));
        return;
      }
      let done = false;
      const fail = (message: string) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try {
          ws.close();
        } catch {
          /* already closed */
        }
        reject(new ChatError(message, "connect"));
      };
      const timer = setTimeout(() => fail("ElevenLabs didn't start the conversation in time. Try again."), timeoutMs);
      ws.addEventListener("open", () => ws.send(JSON.stringify(initMessage(init))), { once: true });
      ws.addEventListener("error", () => setTimeout(() => fail("Couldn't connect to your ElevenLabs agent. Try again."), 0));
      ws.addEventListener("close", (ev) => fail(closeMessage(ev.code, ev.reason)));
      const first = (ev: MessageEvent) => {
        const msg = parse(ev.data);
        if (!msg) return;
        if (msg.type === "error") {
          fail(errorText(msg));
          return;
        }
        if (msg.type !== "conversation_initiation_metadata") return;
        const meta = msg.conversation_initiation_metadata_event as { conversation_id?: string } | undefined;
        if (done) return;
        done = true;
        clearTimeout(timer);
        ws.removeEventListener("message", first);
        resolve(new AgentChat(ws, meta?.conversation_id ?? ""));
      };
      ws.addEventListener("message", first);
    });
  }

  get closed(): boolean {
    return this.ended;
  }

  /** A chat message from "the user" (Rainmaker). */
  send(text: string): void {
    if (this.ended) throw new ChatError(this.endReason || "The conversation has ended.", "closed");
    this.ws.send(JSON.stringify({ type: "user_message", text }));
  }

  close(): void {
    if (this.ended) return;
    this.ended = true;
    try {
      this.ws.close(CLOSE_NORMAL, "Done");
    } catch {
      /* already closing */
    }
  }

  /**
   * Wait for the agent to finish its turn: running any tools it calls along
   * the way. A turn is over when the agent has replied, no tool is running
   * and it stays quiet for settleMs (or accept() says the replies will do).
   */
  turn(o: TurnOptions = {}): Promise<TurnResult> {
    const settleMs = o.settleMs ?? 4000;
    const idleMs = o.idleMs ?? 150_000;
    return new Promise<TurnResult>((resolve, reject) => {
      const replies: string[] = [];
      let toolCalls = 0;
      let running = 0;
      let waitingForReply = true;
      let finished = false;
      let quiet: ReturnType<typeof setTimeout> | undefined;
      let hardStop: ReturnType<typeof setTimeout> | undefined;

      const cleanup = () => {
        finished = true;
        clearTimeout(quiet);
        clearTimeout(hardStop);
        this.listener = undefined;
        o.signal?.removeEventListener("abort", onAbort);
      };
      const done = (extra: Partial<TurnResult> = {}) => {
        if (finished) return;
        cleanup();
        resolve({ replies, toolCalls, ended: this.ended, timedOut: false, ...extra });
      };
      const fail = (err: ChatError) => {
        if (finished) return;
        cleanup();
        reject(err);
      };
      const arm = () => {
        clearTimeout(quiet);
        if (finished || running > 0) return;
        if (!waitingForReply) quiet = setTimeout(() => done(), settleMs);
        else quiet = setTimeout(() => fail(new ChatError("Your ElevenLabs agent stopped answering. Try again.", "idle")), idleMs);
      };
      const onAbort = () => fail(new ChatError("Stopped.", "aborted"));

      if (o.signal?.aborted) {
        onAbort();
        return;
      }
      o.signal?.addEventListener("abort", onAbort);
      if (o.deadline !== undefined) hardStop = setTimeout(() => done({ timedOut: true }), Math.max(0, o.deadline - Date.now()));

      this.listener = {
        reply: (text) => {
          replies.push(text);
          o.onReply?.(text);
          waitingForReply = false;
          if (o.accept?.(replies)) return done();
          arm();
        },
        correction: (original, corrected) => {
          const i = replies.lastIndexOf(original);
          if (i >= 0) replies[i] = corrected;
          arm();
        },
        tool: (name, id, params) => {
          toolCalls++;
          running++;
          waitingForReply = true;
          clearTimeout(quiet);
          const run: Promise<ToolAnswer> = o.onTool ? o.onTool(name, params) : Promise.resolve({ text: "No tools are available in this conversation. Answer in text.", isError: true });
          void run
            .catch((err): ToolAnswer => ({ text: `The tool failed: ${err instanceof Error ? err.message : String(err)}`, isError: true }))
            .then((r) => {
              running--;
              if (!this.ended) {
                try {
                  this.ws.send(JSON.stringify({ type: "client_tool_result", tool_call_id: id, result: r.text, is_error: r.isError }));
                } catch {
                  /* the close handler reports it */
                }
              }
              if (r.end) done();
              else arm();
            });
        },
        activity: arm,
        closed: (normal, reason) => (normal ? done({ ended: true }) : fail(new ChatError(reason, "closed"))),
        failed: (message) => fail(new ChatError(message, "agent")),
      };

      // Replies that came in while nobody was listening belong to this turn.
      const early = this.replied.splice(0);
      for (const r of early) this.listener.reply(r);
      if (finished) return;
      if (this.ended) {
        if (this.endNormal) done({ ended: true });
        else fail(new ChatError(this.endReason, "closed"));
        return;
      }
      arm();
    });
  }

  private onMessage(ev: MessageEvent) {
    const msg = parse(ev.data);
    if (!msg) return;
    const l = this.listener;
    switch (msg.type) {
      case "ping": {
        const id = (msg.ping_event as { event_id?: number } | undefined)?.event_id;
        try {
          this.ws.send(JSON.stringify({ type: "pong", event_id: id }));
        } catch {
          /* closing */
        }
        return;
      }
      case "agent_response": {
        const text = String((msg.agent_response_event as { agent_response?: string } | undefined)?.agent_response ?? "").trim();
        if (!text) return l?.activity();
        if (l) l.reply(text);
        else this.replied.push(text);
        return;
      }
      case "agent_response_correction": {
        const e = msg.agent_response_correction_event as { original_agent_response?: string; corrected_agent_response?: string } | undefined;
        if (e?.original_agent_response && e.corrected_agent_response) l?.correction(e.original_agent_response.trim(), e.corrected_agent_response.trim());
        return;
      }
      case "client_tool_call": {
        const c = msg.client_tool_call as { tool_name?: string; tool_call_id?: string; parameters?: Record<string, unknown> } | undefined;
        if (!c?.tool_name || !c.tool_call_id || this.seen.has(c.tool_call_id)) return;
        this.seen.add(c.tool_call_id);
        if (l) l.tool(c.tool_name, c.tool_call_id, c.parameters ?? {});
        else this.ws.send(JSON.stringify({ type: "client_tool_result", tool_call_id: c.tool_call_id, result: "Not now.", is_error: true }));
        return;
      }
      case "error":
        return l?.failed(errorText(msg));
      default:
        // Streaming text, typing, server-side tools: the agent is still busy.
        return l?.activity();
    }
  }
}

function initMessage(init: ChatInit) {
  return {
    type: "conversation_initiation_client_data",
    ...(init.prompt ? { conversation_config_override: { agent: { prompt: { prompt: init.prompt } } } } : {}),
    ...(init.dynamicVariables ? { dynamic_variables: init.dynamicVariables } : {}),
  };
}

function parse(data: unknown): Incoming | undefined {
  if (typeof data !== "string") return undefined;
  try {
    const v = JSON.parse(data) as unknown;
    return v && typeof v === "object" ? (v as Incoming) : undefined;
  } catch {
    return undefined;
  }
}

function errorText(msg: Incoming): string {
  const e = msg.error_event as { message?: string; reason?: string; error_type?: string } | undefined;
  const why = e?.message || e?.reason || e?.error_type || "an error";
  return `Your ElevenLabs agent hit a problem: ${why}.`;
}

function closeMessage(code: number, reason: string): string {
  if (reason) return `ElevenLabs closed the conversation: ${reason}`;
  if (code === 1008) return "ElevenLabs refused the conversation. Check that your ElevenLabs key can use agents.";
  return "ElevenLabs closed the conversation before it started. Try again.";
}

// ── Reading JSON out of a chat reply ─────────────────────────

/**
 * The first JSON object in a reply, ignoring code fences and any words
 * around it. Undefined when there isn't one that parses.
 */
export function extractJson(text: string): Record<string, unknown> | undefined {
  const s = text.replace(/```(?:json)?/gi, "");
  for (let start = s.indexOf("{"), tries = 0; start >= 0 && tries < 20; start = s.indexOf("{", start + 1), tries++) {
    const end = matchingBrace(s, start);
    if (end < 0) continue;
    try {
      const v = JSON.parse(s.slice(start, end + 1)) as unknown;
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      /* try the next brace */
    }
  }
  return undefined;
}

/** Index of the } that closes the { at start, skipping braces inside strings; -1 if it never closes. */
function matchingBrace(s: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return i;
  }
  return -1;
}

/**
 * ElevenLabs reads {{name}} in an agent's instructions as a value to fill in,
 * and fails the conversation if none is given. Rainmaker's own placeholders
 * (like {{video_link}}) travel as [[name]] and are put back in the answer.
 */
export function hidePlaceholders(text: string): { text: string; names: string[] } {
  const names = new Set<string>();
  const out = text.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, n: string) => {
    names.add(n);
    return `[[${n}]]`;
  });
  return { text: out, names: [...names] };
}

export function restorePlaceholders(text: string, names: string[]): string {
  let out = text;
  for (const n of names) out = out.split(`[[${n}]]`).join(`{{${n}}}`);
  return out;
}
