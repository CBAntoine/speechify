import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { AgentChat, ChatError, extractJson, hidePlaceholders, restorePlaceholders } from "../src/lib/elevenlabs/chat.ts";

// A stand-in for an ElevenLabs agent: a local WebSocket server that speaks
// the same messages. Each test scripts what the agent says and checks what
// Rainmaker sends back.

interface Sock {
  protocol: string;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  terminate(): void;
  on(ev: "message", fn: (data: unknown) => void): void;
}
interface Server {
  clients: Set<Sock>;
  on(ev: "listening", fn: () => void): void;
  on(ev: "connection", fn: (s: Sock) => void): void;
  address(): AddressInfo;
  close(fn?: () => void): void;
}
const require = createRequire(import.meta.url);
const { WebSocketServer } = require("next/dist/compiled/ws") as { WebSocketServer: new (o: { port: number; host: string }) => Server };

type Msg = { type?: string } & Record<string, unknown>;
type Opening = "start" | "silent" | { close: number } | { error: string };

interface Agent {
  url: string;
  protocol(): string | undefined;
  /** Everything Rainmaker sent, in order. */
  got: Msg[];
  /** The next message of this type from Rainmaker (one already received counts). */
  next(type: string): Promise<Msg>;
  say(msg: Msg): void;
  close(code?: number, reason?: string): void;
  stop(): Promise<void>;
}

async function fakeAgent(opening: Opening = "start"): Promise<Agent> {
  const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise<void>((r) => wss.on("listening", r));
  const got: Msg[] = [];
  const unread: Msg[] = [];
  const waiting: { type: string; resolve: (m: Msg) => void }[] = [];
  let sock: Sock | undefined;
  wss.on("connection", (s) => {
    sock = s;
    s.on("message", (data) => {
      const m = JSON.parse(String(data)) as Msg;
      got.push(m);
      if (m.type === "conversation_initiation_client_data") {
        if (opening === "start") s.send(JSON.stringify({ type: "conversation_initiation_metadata", conversation_initiation_metadata_event: { conversation_id: "conv_test" } }));
        else if (opening !== "silent" && "close" in opening) s.close(opening.close);
        else if (opening !== "silent") s.send(JSON.stringify({ type: "error", error_event: { message: opening.error } }));
      }
      const w = waiting.findIndex((x) => x.type === m.type);
      if (w >= 0) waiting.splice(w, 1)[0].resolve(m);
      else unread.push(m);
    });
  });
  return {
    url: `ws://127.0.0.1:${wss.address().port}/v1/convai/conversation?agent_id=test`,
    protocol: () => sock?.protocol,
    got,
    next: (type) => {
      const i = unread.findIndex((m) => m.type === type);
      if (i >= 0) return Promise.resolve(unread.splice(i, 1)[0]);
      return new Promise((resolve) => waiting.push({ type, resolve }));
    },
    say: (msg) => sock?.send(JSON.stringify(msg)),
    close: (code, reason) => sock?.close(code, reason),
    stop: () =>
      new Promise<void>((r) => {
        for (const c of wss.clients) c.terminate();
        wss.close(() => r());
      }),
  };
}

const reply = (text: string): Msg => ({ type: "agent_response", agent_response_event: { agent_response: text } });
const toolCall = (name: string, id: string, parameters: Record<string, unknown> = {}): Msg => ({
  type: "client_tool_call",
  client_tool_call: { tool_name: name, tool_call_id: id, parameters },
});
/** Messages arrive in order, so once the pong is back everything sent before the ping has been read. */
async function flush(agent: Agent, id: number) {
  agent.say({ type: "ping", ping_event: { event_id: id } });
  await agent.next("pong");
}
const isChatError = (kind: ChatError["kind"], text?: RegExp) => (e: unknown) => e instanceof ChatError && e.kind === kind && (!text || text.test(e.message));

/** A fake agent and an open conversation with it, closed afterwards whatever happens. */
async function withChat(fn: (agent: Agent, chat: AgentChat) => Promise<void>) {
  const agent = await fakeAgent();
  const chat = await AgentChat.open(agent.url, { prompt: "Write only JSON.", dynamicVariables: { city: "Calgary" } });
  try {
    await fn(agent, chat);
  } finally {
    chat.close();
    await agent.stop();
  }
}

test("starts the conversation with the job's instructions, then answers pings", () =>
  withChat(async (agent, chat) => {
    assert.equal(chat.conversationId, "conv_test");
    assert.equal(agent.protocol(), "convai");
    assert.deepEqual(agent.got[0], {
      type: "conversation_initiation_client_data",
      conversation_config_override: { agent: { prompt: { prompt: "Write only JSON." } } },
      dynamic_variables: { city: "Calgary" },
    });
    agent.say({ type: "ping", ping_event: { event_id: 7, ping_ms: 20 } });
    assert.deepEqual(await agent.next("pong"), { type: "pong", event_id: 7 });
  }));

test("runs each tool the agent calls once, sends the result back, and ends the turn when the agent goes quiet", () =>
  withChat(async (agent, chat) => {
    const calls: string[] = [];
    const turn = chat.turn({
      settleMs: 80,
      idleMs: 3000,
      onTool: async (name, params) => {
        calls.push(`${name} ${JSON.stringify(params)}`);
        return { text: "3 roofers found", isError: false };
      },
    });
    chat.send("Find roofers in Calgary");
    assert.deepEqual(await agent.next("user_message"), { type: "user_message", text: "Find roofers in Calgary" });
    agent.say(toolCall("search_businesses", "t1", { niche: "roofers" }));
    agent.say(toolCall("search_businesses", "t1", { niche: "roofers" }));
    assert.deepEqual(await agent.next("client_tool_result"), { type: "client_tool_result", tool_call_id: "t1", result: "3 roofers found", is_error: false });
    agent.say(reply("Found 3 roofers."));
    assert.deepEqual(await turn, { replies: ["Found 3 roofers."], toolCalls: 1, ended: false, timedOut: false });
    assert.deepEqual(calls, ['search_businesses {"niche":"roofers"}']);
    assert.equal(agent.got.filter((m) => m.type === "client_tool_result").length, 1);
  }));

test("a tool that throws, or a tool call with nobody to run it, sends an error back instead", () =>
  withChat(async (agent, chat) => {
    const one = chat.turn({ settleMs: 50, idleMs: 3000, onTool: async () => Promise.reject(new Error("the database is asleep")) });
    agent.say(toolCall("save_lead", "s1"));
    const failed = await agent.next("client_tool_result");
    assert.equal(failed.is_error, true);
    assert.match(String(failed.result), /the database is asleep/);
    agent.say(reply("I couldn't save it."));
    assert.deepEqual((await one).replies, ["I couldn't save it."]);

    const two = chat.turn({ settleMs: 50, idleMs: 3000 });
    agent.say(toolCall("delete_everything", "x1"));
    const refused = await agent.next("client_tool_result");
    assert.equal(refused.is_error, true);
    assert.match(String(refused.result), /No tools/);
    agent.say(reply("Here it is in text."));
    assert.equal((await two).toolCalls, 1);
  }));

test("accept() ends the turn as soon as a reply will do, without waiting", () =>
  withChat(async (agent, chat) => {
    const started = Date.now();
    const turn = chat.turn({ settleMs: 5000, idleMs: 5000, accept: (rs) => extractJson(rs.join("")) !== undefined });
    chat.send("Write the ad");
    await agent.next("user_message");
    agent.say(reply("Working on it."));
    agent.say(reply('{"headline": "Hi"}'));
    assert.deepEqual((await turn).replies, ["Working on it.", '{"headline": "Hi"}']);
    assert.ok(Date.now() - started < 2000);
  }));

test("a finish tool ends the turn right after its result is sent", () =>
  withChat(async (agent, chat) => {
    const started = Date.now();
    const turn = chat.turn({ settleMs: 5000, idleMs: 5000, onTool: async (name) => ({ text: "Noted.", isError: false, end: name === "finish" }) });
    chat.send("Go");
    agent.say(toolCall("finish", "f1", { summary: "Saved 3 leads." }));
    const r = await turn;
    assert.equal(r.toolCalls, 1);
    assert.deepEqual(r.replies, []);
    assert.equal((await agent.next("client_tool_result")).tool_call_id, "f1");
    assert.ok(Date.now() - started < 2000);
  }));

test("replies that arrive between turns belong to the next turn, and corrections replace what they correct", () =>
  withChat(async (agent, chat) => {
    agent.say(reply("Hello! Ready when you are."));
    await flush(agent, 1);
    assert.deepEqual((await chat.turn({ settleMs: 50, idleMs: 3000 })).replies, ["Hello! Ready when you are."]);

    const turn = chat.turn({ settleMs: 120, idleMs: 3000 });
    agent.say(reply("Draft one"));
    agent.say({ type: "agent_response_correction", agent_response_correction_event: { original_agent_response: "Draft one", corrected_agent_response: "Draft" } });
    assert.deepEqual((await turn).replies, ["Draft"]);
  }));

test("an error from ElevenLabs fails the turn with its reason", () =>
  withChat(async (agent, chat) => {
    const turn = chat.turn({ settleMs: 80, idleMs: 3000 });
    agent.say({ type: "error", error_event: { message: "quota exceeded" } });
    await assert.rejects(turn, isChatError("agent", /quota exceeded/));
  }));

test("a dropped connection fails the turn; a normal goodbye ends it", async () => {
  await withChat(async (agent, chat) => {
    const turn = chat.turn({ settleMs: 80, idleMs: 3000 });
    agent.close(1011, "server error");
    await assert.rejects(turn, isChatError("closed", /server error/));
    assert.throws(() => chat.send("more"), isChatError("closed"));
  });
  await withChat(async (agent, chat) => {
    const turn = chat.turn({ settleMs: 3000, idleMs: 3000 });
    agent.say(reply("All done, goodbye."));
    agent.close(1000);
    const r = await turn;
    assert.equal(r.ended, true);
    assert.deepEqual(r.replies, ["All done, goodbye."]);
    assert.equal(chat.closed, true);
    assert.equal((await chat.turn({ idleMs: 3000 })).ended, true);
  });
});

test("gives up on a silent agent, stops at the deadline, and stops when asked", () =>
  withChat(async (agent, chat) => {
    await assert.rejects(chat.turn({ idleMs: 100 }), isChatError("idle"));

    const late = chat.turn({ idleMs: 5000, settleMs: 5000, deadline: Date.now() + 150 });
    agent.say({ type: "agent_chat_response_part", text_response_part: { text: "Thinking", type: "delta" } });
    const r = await late;
    assert.equal(r.timedOut, true);
    assert.deepEqual(r.replies, []);

    const stop = new AbortController();
    const asked = chat.turn({ idleMs: 5000, signal: stop.signal });
    stop.abort();
    await assert.rejects(asked, isChatError("aborted"));
    await assert.rejects(chat.turn({ signal: stop.signal }), isChatError("aborted"));
  }));

test("a conversation that's refused, broken, unreachable or never starts fails to open with a plain reason", async () => {
  const refused = await fakeAgent({ close: 1008 });
  await assert.rejects(AgentChat.open(refused.url), isChatError("connect", /key can use agents/));
  await refused.stop();

  const broken = await fakeAgent({ error: "agent not found" });
  await assert.rejects(AgentChat.open(broken.url), isChatError("connect", /agent not found/));
  await broken.stop();

  const silent = await fakeAgent("silent");
  await assert.rejects(AgentChat.open(silent.url, {}, 150), isChatError("connect", /in time/));
  await silent.stop();

  const gone = await fakeAgent();
  await gone.stop();
  await assert.rejects(AgentChat.open(gone.url, {}, 3000), isChatError("connect"));
});

test("reads the JSON object out of a chatty reply", () => {
  assert.deepEqual(extractJson('Here you go:\n```json\n{"title": "Fix {this}", "n": 2}\n```\nAnything else?'), { title: "Fix {this}", n: 2 });
  assert.deepEqual(extractJson('{not json} then {"ok": true}'), { ok: true });
  assert.deepEqual(extractJson('{"quote": "she said \\"hi\\" }"}'), { quote: 'she said "hi" }' });
  assert.equal(extractJson("[1, 2, 3]"), undefined);
  assert.equal(extractJson("No JSON here."), undefined);
  assert.equal(extractJson('{"cut": "off'), undefined);
});

test("Rainmaker's own {{placeholders}} survive the trip through ElevenLabs", () => {
  const h = hidePlaceholders("Watch it at {{ video_link }}. Thanks, {{sender}}! Again: {{video_link}}");
  assert.equal(h.text, "Watch it at [[video_link]]. Thanks, [[sender]]! Again: [[video_link]]");
  assert.deepEqual(h.names, ["video_link", "sender"]);
  assert.equal(restorePlaceholders("Link: [[video_link]] from [[sender]] and [[other]]", h.names), "Link: {{video_link}} from {{sender}} and [[other]]");
});
