#!/usr/bin/env node
// The login in front of Clip Factory on a public server.
//
// Caddy asks this gate about every request before passing it on to the app
// (forward_auth → GET /check). There is one login, chosen once: whoever opens
// the one-time setup link https://<server>/__setup/<CF_SETUP_TOKEN> with a
// username and password (HTTP Basic; a browser asks for them) makes those the
// login. From then on every request needs them, the setup link is dead, and
// ten wrong passwords from one address lock that address out for 15 minutes.
//
// One exception: /api/mcp with a Bearer token goes through to the app, which
// only accepts it when CF_MCP_TOKEN is set there and matches.
//
//   CF_SETUP_TOKEN  the setup link's secret (only needed until the login is set)
//   CF_LOGIN_FILE   where the login lives (default /var/lib/clipfactory/login.json)
//   CF_GATE_PORT    default 3201, on 127.0.0.1 only
//
// No dependencies: Node's own http and crypto.

import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

export const REALM = "Clip Factory";
export const MIN_PASSWORD = 10;
export const MAX_FAILS = 10;
export const LOCKOUT_MS = 15 * 60_000;
const REMEMBER_MS = 10 * 60_000;
const BUSY_FAILS_PER_MINUTE = 30;
const SCRYPT = { N: 1 << 15, r: 8, p: 1 };
const MAXMEM = 128 * 1024 * 1024;
const KEYLEN = 32;
const BROKEN = Symbol("broken");

const scrypt = promisify(crypto.scrypt);
const sha256 = (s) => crypto.createHash("sha256").update(s).digest();
/** Constant-time comparison of two strings of any length. */
const sameText = (a, b) => crypto.timingSafeEqual(sha256(String(a)), sha256(String(b)));

/** "Basic base64(user:password)" → { user, password }, else null. */
export function parseBasic(header) {
  const m = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(header ?? "");
  if (!m) return null;
  const text = Buffer.from(m[1], "base64").toString("utf8");
  const i = text.indexOf(":");
  return i < 0 ? null : { user: text.slice(0, i), password: text.slice(i + 1) };
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** A small page in the dashboard's colours, for the rare times a person sees the gate. */
export function page(title, text) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} · Clip Factory</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0f;color:#e8e8ef;font:16px/1.5 system-ui,sans-serif}main{max-width:34rem;padding:24px}h1{font-size:1.3rem;margin:0 0 .5rem;color:#ff5fa2;letter-spacing:.02em}p{margin:0;color:#b8b8c6}</style></head>
<body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p></main></body></html>`;
}

function send(res, status, body = "", headers = {}) {
  const type = body.startsWith("<!doctype") ? "text/html; charset=utf-8" : "text/plain; charset=utf-8";
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers });
  res.end(body);
}

function clientIp(req) {
  const fwd = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
  return fwd || req.socket?.remoteAddress || "unknown";
}

/**
 * The gate's logic, without the listening socket (tests drive it directly).
 * file: the login file. token: the setup link's secret.
 */
export function createGate({ file, token = "", now = () => Date.now(), log = () => {} }) {
  let cache = null; // { mtimeMs, size, login }
  const remembered = new Map(); // sha256(Authorization + hash) → expiry
  const fails = new Map(); // address → { count, first }
  const recent = []; // times of wrong passwords, every address

  /** The saved login, null when none is set, BROKEN when the file can't be read. */
  function readLogin() {
    let st;
    try {
      st = fs.statSync(file);
    } catch {
      cache = null;
      return null;
    }
    if (cache && cache.mtimeMs === st.mtimeMs && cache.size === st.size) return cache.login;
    let login = BROKEN;
    try {
      const v = JSON.parse(fs.readFileSync(file, "utf8"));
      if (typeof v?.user === "string" && typeof v.salt === "string" && typeof v.hash === "string") login = v;
    } catch {
      /* unreadable: stay locked rather than open the setup link again */
    }
    cache = { mtimeMs: st.mtimeMs, size: st.size, login };
    return login;
  }

  async function verify(login, user, password) {
    const want = Buffer.from(login.hash, "base64");
    const params = { N: Math.min(Number(login.N) || SCRYPT.N, 1 << 20), r: Number(login.r) || SCRYPT.r, p: Number(login.p) || SCRYPT.p, maxmem: MAXMEM };
    const got = await scrypt(password, Buffer.from(login.salt, "base64"), want.length || KEYLEN, params);
    const userOk = sameText(user, login.user);
    return crypto.timingSafeEqual(got, want) && userOk;
  }

  /** Saves the login unless one exists already (the first one wins). */
  async function saveLogin(user, password) {
    const salt = crypto.randomBytes(16);
    const hash = await scrypt(password, salt, KEYLEN, { ...SCRYPT, maxmem: MAXMEM });
    const login = { user, salt: salt.toString("base64"), hash: hash.toString("base64"), ...SCRYPT, set: new Date(now()).toISOString() };
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(login, null, 2)}\n`, { mode: 0o600 });
    try {
      fs.linkSync(tmp, file); // fails with EEXIST if another request got there first
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }

  function lockedOut(ip) {
    const f = fails.get(ip);
    if (!f) return false;
    if (now() - f.first > LOCKOUT_MS) {
      fails.delete(ip);
      return false;
    }
    return f.count >= MAX_FAILS;
  }

  function failed(ip) {
    const t = now();
    const f = fails.get(ip);
    if (!f || t - f.first > LOCKOUT_MS) fails.set(ip, { count: 1, first: t });
    else f.count++;
    if (fails.size > 10_000) fails.clear();
    recent.push(t);
    busy();
  }

  /** Many wrong passwords from everywhere at once: stop checking new ones for a minute. */
  function busy() {
    const t = now();
    while (recent.length && t - recent[0] > 60_000) recent.shift();
    return recent.length >= BUSY_FAILS_PER_MINUTE;
  }

  const challenge = (realm) => ({ "WWW-Authenticate": `Basic realm="${realm}", charset="UTF-8"` });
  const tooMany = (res) => send(res, 429, page("Too many wrong passwords", "Try again in 15 minutes."), { "Retry-After": String(LOCKOUT_MS / 1000) });

  async function check(req, res) {
    const login = readLogin();
    if (login === BROKEN) return send(res, 503, page("Clip Factory is locked", "Its login file can't be read. Nothing gets in until it's fixed."));
    if (!login) return send(res, 503, page("Clip Factory is being set up", "Its login hasn't been chosen yet. Open the one-time setup link to choose it."));
    const auth = String(req.headers.authorization ?? "");
    const uri = String(req.headers["x-forwarded-uri"] ?? "");
    if (/^Bearer\s/i.test(auth) && /^\/api\/mcp\/?(\?|$)/.test(uri)) return send(res, 200); // the app checks CF_MCP_TOKEN
    const creds = parseBasic(auth);
    const ip = clientIp(req);
    if (creds) {
      const key = sha256(`${auth}\n${login.hash}`).toString("hex");
      if ((remembered.get(key) ?? 0) > now()) return send(res, 200);
      if (lockedOut(ip) || busy()) return tooMany(res);
      if (await verify(login, creds.user, creds.password)) {
        if (remembered.size > 1000) remembered.clear();
        remembered.set(key, now() + REMEMBER_MS);
        fails.delete(ip);
        return send(res, 200);
      }
      failed(ip);
      log(`wrong login from ${ip}`);
    }
    return send(res, 401, page("Sign in to Clip Factory", "Use the username and password you chose for this server."), challenge(REALM));
  }

  async function setup(req, res, given) {
    const ip = clientIp(req);
    if (lockedOut(ip)) return tooMany(res);
    if (!token || !sameText(given, token)) {
      failed(ip);
      return send(res, 404, "Not found");
    }
    if (readLogin()) return send(res, 410, page("The login is already set", "This setup link only works once. Open Clip Factory and sign in."));
    const ask = (title, text) => send(res, 401, page(title, text), challenge(`${REALM}: choose your login`));
    const creds = parseBasic(String(req.headers.authorization ?? ""));
    if (!creds) return ask("Choose your login", "Type the username and password you want for Clip Factory.");
    if (!creds.user || creds.user.length > 64 || /[\u0000-\u001f\u007f]/.test(creds.user)) return ask("Pick another username", "Use 1 to 64 characters, without line breaks.");
    if ([...creds.password].length < MIN_PASSWORD) return ask("That password is too short", `Use at least ${MIN_PASSWORD} characters. A short sentence works well.`);
    if (creds.password.length > 256) return ask("That password is too long", "Use at most 256 characters.");
    try {
      await saveLogin(creds.user, creds.password);
    } catch (e) {
      if (e?.code === "EEXIST") return send(res, 410, page("The login is already set", "This setup link only works once. Open Clip Factory and sign in."));
      throw e;
    }
    log(`login set for "${creds.user}"`);
    return send(res, 201, page("Your login is set", "Open Clip Factory and sign in with it."));
  }

  return {
    loginSet: () => Boolean(readLogin()),
    async handle(req, res) {
      const url = new URL(req.url ?? "/", "http://gate");
      if (url.pathname === "/check") return check(req, res);
      if (url.pathname.startsWith("/__setup/")) return setup(req, res, decodeURIComponent(url.pathname.slice("/__setup/".length)));
      if (url.pathname === "/health") return send(res, 200, JSON.stringify({ ok: true, login: Boolean(readLogin()) }), { "Content-Type": "application/json" });
      return send(res, 404, "Not found");
    },
  };
}

/** The gate as an HTTP server (not listening yet). */
export function gateServer(opts) {
  const gate = createGate(opts);
  const server = http.createServer((req, res) => {
    gate.handle(req, res).catch((e) => {
      console.error(e);
      if (!res.headersSent) send(res, 500, "The login gate failed. Try again.");
      else res.end();
    });
  });
  return Object.assign(server, { gate });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.env.CF_GATE_PORT || 3201);
  const server = gateServer({
    file: process.env.CF_LOGIN_FILE || "/var/lib/clipfactory/login.json",
    token: process.env.CF_SETUP_TOKEN || "",
    log: (m) => console.log(m),
  });
  server.listen(port, "127.0.0.1", () => console.log(`Clip Factory login gate on 127.0.0.1:${port}${server.gate.loginSet() ? "" : ", waiting for its login"}`));
}
