import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
// @ts-expect-error: plain ES module without types (it runs on the server as is)
import { gateServer, LOCKOUT_MS, MAX_FAILS } from "../deploy/auth-gate.mjs";

const TOKEN = "s3tup-t0ken-for-tests-0123456789abcdef";
const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

async function start() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cf-gate-"));
  const file = path.join(dir, "state", "login.json");
  let clock = Date.parse("2026-12-13T12:00:00Z");
  const server = gateServer({ file, token: TOKEN, now: () => clock });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (p: string, headers: Record<string, string> = {}) => fetch(base + p, { headers });
  return {
    file,
    call,
    check: (headers: Record<string, string> = {}) => call("/check", headers),
    tick: (ms: number) => (clock += ms),
    async close() {
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("before its login is chosen, the gate lets nothing through", async () => {
  const g = await start();
  try {
    const r = await g.check({ authorization: basic("me", "whatever-you-like") });
    assert.equal(r.status, 503);
    assert.match(await r.text(), /being set up/);
    assert.deepEqual(await (await g.call("/health")).json(), { ok: true, login: false });
  } finally {
    await g.close();
  }
});

test("the one-time setup link sets the login, then stops working", async () => {
  const g = await start();
  try {
    assert.equal((await g.call("/__setup/not-the-token", { authorization: basic("me", "long enough password") })).status, 404);
    const ask = await g.call(`/__setup/${TOKEN}`);
    assert.equal(ask.status, 401);
    assert.match(ask.headers.get("www-authenticate") ?? "", /^Basic realm="Clip Factory: choose your login"/);
    const short = await g.call(`/__setup/${TOKEN}`, { authorization: basic("me", "short") });
    assert.equal(short.status, 401);
    assert.match(await short.text(), /too short/);
    assert.equal(fs.existsSync(g.file), false);

    const ok = await g.call(`/__setup/${TOKEN}`, { authorization: basic("craig", "a long and silly sentence") });
    assert.equal(ok.status, 201);
    const saved = fs.readFileSync(g.file, "utf8");
    assert.equal(fs.statSync(g.file).mode & 0o777, 0o600);
    assert.doesNotMatch(saved, /silly/);
    assert.equal(JSON.parse(saved).user, "craig");

    const again = await g.call(`/__setup/${TOKEN}`, { authorization: basic("someone", "another long password") });
    assert.equal(again.status, 410);
    assert.equal(JSON.parse(fs.readFileSync(g.file, "utf8")).user, "craig");
  } finally {
    await g.close();
  }
});

test("two setups at once: the first wins, the other is told it's taken", async () => {
  const g = await start();
  try {
    const [a, b] = await Promise.all([
      g.call(`/__setup/${TOKEN}`, { authorization: basic("first", "first long password") }),
      g.call(`/__setup/${TOKEN}`, { authorization: basic("second", "second long password") }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [201, 410]);
    const winner = a.status === 201 ? "first" : "second";
    assert.equal(JSON.parse(fs.readFileSync(g.file, "utf8")).user, winner);
  } finally {
    await g.close();
  }
});

test("after setup: right login in, anything else asked to sign in", async () => {
  const g = await start();
  try {
    await g.call(`/__setup/${TOKEN}`, { authorization: basic("craig", "a long and silly sentence") });
    const none = await g.check();
    assert.equal(none.status, 401);
    assert.equal(none.headers.get("www-authenticate"), 'Basic realm="Clip Factory", charset="UTF-8"');
    assert.equal((await g.check({ authorization: basic("craig", "a long and silly sentencE") })).status, 401);
    assert.equal((await g.check({ authorization: basic("Craig", "a long and silly sentence") })).status, 401);
    assert.equal((await g.check({ authorization: "Basic !!!" })).status, 401);
    assert.equal((await g.check({ authorization: basic("craig", "a long and silly sentence") })).status, 200);
    assert.equal((await g.check({ authorization: basic("craig", "a long and silly sentence") })).status, 200);
    assert.deepEqual(await (await g.call("/health")).json(), { ok: true, login: true });
  } finally {
    await g.close();
  }
});

test("ten wrong passwords lock that address out for 15 minutes, not everyone", async () => {
  const g = await start();
  try {
    await g.call(`/__setup/${TOKEN}`, { authorization: basic("craig", "a long and silly sentence") });
    const from = (ip: string, pw: string) => g.check({ authorization: basic("craig", pw), "x-forwarded-for": ip });
    for (let i = 0; i < MAX_FAILS; i++) assert.equal((await from("203.0.113.9", `guess number ${i}`)).status, 401);
    const locked = await from("203.0.113.9", "a long and silly sentence");
    assert.equal(locked.status, 429);
    assert.equal(locked.headers.get("retry-after"), "900");
    assert.equal((await from("198.51.100.7", "a long and silly sentence")).status, 200);
    g.tick(LOCKOUT_MS + 1000);
    assert.equal((await from("203.0.113.9", "a long and silly sentence")).status, 200);
  } finally {
    await g.close();
  }
});

test("a flood of wrong passwords from many addresses pauses new checks for a minute", async () => {
  const g = await start();
  try {
    await g.call(`/__setup/${TOKEN}`, { authorization: basic("craig", "a long and silly sentence") });
    for (let i = 0; i < 30; i++) await g.check({ authorization: basic("craig", `wrong ${i}`), "x-forwarded-for": `192.0.2.${i + 1}` });
    assert.equal((await g.check({ authorization: basic("craig", "a long and silly sentence"), "x-forwarded-for": "198.51.100.7" })).status, 429);
    g.tick(61_000);
    assert.equal((await g.check({ authorization: basic("craig", "a long and silly sentence"), "x-forwarded-for": "198.51.100.7" })).status, 200);
  } finally {
    await g.close();
  }
});

test("MCP clients with a Bearer token reach /api/mcp only", async () => {
  const g = await start();
  try {
    await g.call(`/__setup/${TOKEN}`, { authorization: basic("craig", "a long and silly sentence") });
    assert.equal((await g.check({ authorization: "Bearer abc", "x-forwarded-uri": "/api/mcp" })).status, 200);
    assert.equal((await g.check({ authorization: "Bearer abc", "x-forwarded-uri": "/api/jobs" })).status, 401);
    assert.equal((await g.check({ authorization: "Bearer abc", "x-forwarded-uri": "/api/mcpx" })).status, 401);
  } finally {
    await g.close();
  }
});

test("an unreadable login file locks everything instead of reopening setup", async () => {
  const g = await start();
  try {
    fs.mkdirSync(path.dirname(g.file), { recursive: true });
    fs.writeFileSync(g.file, "{ not json");
    const r = await g.check({ authorization: basic("craig", "a long and silly sentence") });
    assert.equal(r.status, 503);
    assert.match(await r.text(), /locked/);
    assert.equal((await g.call(`/__setup/${TOKEN}`, { authorization: basic("x", "long enough password") })).status, 410);
  } finally {
    await g.close();
  }
});
