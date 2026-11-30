// A stand-in for Claude's Messages API, for Pilot's emulator test. It answers the way the real API
// does, with a scripted agent that works the phone through Pilot's own tools: it reads the screens
// Pilot sends, picks items by their numbers, and records every request so the test can check them.
//
//   node pilot/ci/fake-claude.mjs [port] [log.jsonl]
//
// Commands it understands (sent with the e2e build's test hook):
//   "e2e settings search": open Settings, tap its search box, type "display", look at the screen, finish.
//   "e2e confirm test":    try to send a text, which Pilot must hold for the user's OK, and report the outcome.
import http from "node:http";
import fs from "node:fs";

const port = Number(process.argv[2] || 8765);
const logFile = process.argv[3] || "fake-claude.jsonl";
let count = 0;

function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((b) => {
      if (b.type === "text") return b.text;
      if (b.type === "tool_result") return textOf(b.content);
      return "";
    })
    .join("\n");
}

function hasImage(content) {
  if (!Array.isArray(content)) return false;
  return content.some((b) => b.type === "image" || (b.type === "tool_result" && hasImage(b.content)));
}

/** The numbered items of the last screen in some text: [{n, kind, label}]. */
function items(text) {
  const screens = text.split("<screen ");
  const last = screens[screens.length - 1] || "";
  const out = [];
  for (const line of last.split("\n")) {
    const m = line.match(/^\[(\d+)\] ([A-Za-z][A-Za-z ]*?)(?: "([^"]*)")?(?: \(|$)/);
    if (m) out.push({ n: Number(m[1]), kind: m[2], label: m[3] || "", line });
  }
  return out;
}

function message(content, stop, model) {
  return {
    id: `msg_fake_${++count}`,
    type: "message",
    role: "assistant",
    model,
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 1000, output_tokens: 30, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  };
}

const say = (t, model) => message([{ type: "text", text: t }], "end_turn", model);
const call = (name, input, model) =>
  message(
    [
      { type: "thinking", thinking: "", signature: `sig_${count + 1}` },
      { type: "tool_use", id: `toolu_${count + 1}_${name}`, name, input },
    ],
    "tool_use",
    model,
  );

/** What the scripted agent does next, from the conversation so far. */
function next(body) {
  const model = body.model;
  const messages = body.messages || [];
  // The command that started this run: the last user message that holds a <command>.
  let command = "";
  for (const m of messages) {
    const t = m.role === "user" ? textOf(m.content) : "";
    const c = t.match(/<command[^>]*>([\s\S]*?)<\/command>/);
    if (c) command = c[1];
  }
  const last = messages[messages.length - 1];
  const lastText = textOf(last?.content);
  const fresh = /<command/.test(lastText);
  const prevAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const lastTool = fresh ? null : prevAssistant?.content?.find?.((b) => b.type === "tool_use")?.name;

  if (/e2e settings search/.test(command)) {
    if (fresh) return call("open_app", { app: "Settings" }, model);
    if (lastTool === "open_app") {
      const search = items(lastText).find((i) => /search/i.test(i.label));
      if (!search) return say(`SETTINGS-FAIL: no search box on the Settings screen:\n${lastText.slice(-1500)}`, model);
      return call("tap", { item: search.n }, model);
    }
    if (lastTool === "tap") return call("type_text", { text: "display" }, model);
    if (lastTool === "type_text") {
      const typed = /= "display"/.test(lastText) || /"display"/.test(lastText);
      if (!typed) return say(`SETTINGS-FAIL: "display" isn't in the search box:\n${lastText.slice(-1500)}`, model);
      return call("look_at_screen", {}, model);
    }
    if (lastTool === "look_at_screen") {
      return say(hasImage(last.content) ? "SETTINGS-OK: searched Settings for display and saw the screen." : "SETTINGS-FAIL: no picture came back.", model);
    }
  }

  if (/e2e confirm test/.test(command)) {
    if (fresh) return call("send_sms", { to: "5551234", message: "Pilot test" }, model);
    if (lastTool === "send_sms") {
      return say(/said no/i.test(lastText) ? "CONFIRM-OK: the text was held and not sent." : `CONFIRM-FAIL: ${lastText.slice(0, 300)}`, model);
    }
  }

  return say(`UNKNOWN: no script for "${command}" after ${lastTool}`, model);
}

http
  .createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      let body = {};
      try {
        body = JSON.parse(raw || "{}");
      } catch {}
      const problems = [];
      if (req.url !== "/v1/messages" && !req.url.startsWith("/v1/messages?")) problems.push(`path ${req.url}`);
      // Current SDKs send the API key as a bearer token (older ones used x-api-key).
      const key = req.headers["x-api-key"] || (req.headers["authorization"] || "").replace(/^Bearer /, "");
      if (key !== "test-key") problems.push("api key");
      if (!req.headers["anthropic-version"]) problems.push("anthropic-version");
      if (!Array.isArray(body.tools) || !body.tools.some((t) => t.name === "tap")) problems.push("tools");
      if (body.thinking?.type !== "adaptive") problems.push("thinking");
      let reply;
      try {
        reply = problems.length ? say(`REQUEST-FAIL: ${problems.join(", ")}`, body.model) : next(body);
      } catch (e) {
        reply = say(`SCRIPT-FAIL: ${e.stack}`, body.model);
      }
      fs.appendFileSync(
        logFile,
        JSON.stringify({ at: new Date().toISOString(), beta: req.headers["anthropic-beta"], body, reply }) + "\n",
      );
      const out = JSON.stringify(reply);
      res.writeHead(200, { "content-type": "application/json", "request-id": `req_fake_${count}` });
      res.end(out);
      const shown = reply.content.map((b) => (b.type === "tool_use" ? `${b.name}(${JSON.stringify(b.input)})` : b.text || "")).filter(Boolean);
      console.log(`#${count} ${shown.join(" ")}`);
      if (/FAIL|UNKNOWN/.test(shown.join(" "))) {
        const last = (body.messages || []).slice(-1)[0];
        console.log(`   last message Pilot sent:\n${textOf(last?.content).slice(0, 4000)}`);
      }
    });
  })
  .listen(port, "0.0.0.0", () => console.log(`Stand-in for Claude on :${port}`));
