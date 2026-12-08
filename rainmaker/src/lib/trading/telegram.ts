import "server-only";
import { randomInt } from "node:crypto";
import { HttpError } from "@/lib/http";
import { getRec, patchRec } from "@/lib/records";
import { nowMs } from "./clock";

// Telegram: where the paper bot's alerts go. The owner makes a bot of their
// own with Telegram's BotFather and puts its token in the hosting's
// settings. The token never leaves this file: it goes into the address of
// a request and nowhere else. Telegram's addresses carry the token, so no
// error, log line or answer here ever includes an address.

const API = "https://api.telegram.org";
const KIND = "trade";
const ID = "telegram";

/** How long a connect code is good for. */
const CODE_MINUTES = 30;

interface Saved {
  /** The chat alerts go to, found with a code the owner sends to their bot. */
  chatId?: string;
  name?: string;
  at?: string;
  code?: string;
  codeAt?: string;
  lastOkAt?: string;
  lastError?: string;
  lastErrorAt?: string;
}

export interface TelegramStatus {
  /** The bot's token is in the hosting's settings. */
  token: boolean;
  /** A chat is connected. */
  chat: boolean;
  /** The chat came from the hosting's settings (the app can't change it). */
  fromSettings: boolean;
  name?: string;
  /** A code waiting to be sent to the bot. */
  code?: string;
  lastOkAt?: string;
  lastError?: string;
  lastErrorAt?: string;
}

class TelegramError extends Error {}

const token = () => process.env.TELEGRAM_BOT_TOKEN?.trim() || undefined;
const settingsChat = () => process.env.TELEGRAM_CHAT_ID?.trim() || undefined;

export function telegramHasToken(): boolean {
  return Boolean(token());
}

const codeFresh = (s: Saved | undefined) => Boolean(s?.code && s.codeAt && Date.now() - Date.parse(s.codeAt) < CODE_MINUTES * 60_000);

export async function telegramStatus(): Promise<TelegramStatus> {
  const s = await getRec<Saved>(KIND, ID).catch(() => undefined);
  const fromSettings = Boolean(settingsChat());
  return {
    token: telegramHasToken(),
    chat: fromSettings || Boolean(s?.chatId),
    fromSettings,
    name: fromSettings ? undefined : s?.name,
    code: !fromSettings && !s?.chatId && codeFresh(s) ? s?.code : undefined,
    lastOkAt: s?.lastOkAt,
    lastError: s?.lastError,
    lastErrorAt: s?.lastErrorAt,
  };
}

/**
 * Belt and braces for text that leaves the server, such as the copilot's read of the lab: any trace of the token or
 * the chat is taken out. None should ever be there. The token stays in this file.
 */
export async function hideTelegram(text: string): Promise<string> {
  const saved = await getRec<Saved>(KIND, ID).catch(() => undefined);
  let out = text;
  for (const v of [token(), settingsChat(), saved?.chatId]) if (v && v.length >= 5) out = out.split(v).join("[hidden]");
  return out;
}

/** Alerts can be sent: there's a token and a chat. */
export async function telegramReady(): Promise<boolean> {
  const s = await telegramStatus();
  return s.token && s.chat;
}

async function call<T>(method: string, body?: Record<string, unknown>): Promise<T> {
  const t = token();
  if (!t) throw new TelegramError("Add your Telegram bot's token first: the steps are below.");
  let res: Response;
  try {
    res = await fetch(`${API}/bot${t}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(15_000), cache: "no-store", redirect: "error" });
  } catch {
    // Never the error itself: it can carry the address, and the address carries the token.
    throw new TelegramError("Telegram didn't answer. Try again in a minute.");
  }
  let json: { ok?: boolean; result?: T; description?: string } | undefined;
  try {
    json = (await res.json()) as typeof json;
  } catch {
    json = undefined;
  }
  if (res.ok && json?.ok) return json.result as T;
  const said = String(json?.description ?? "").slice(0, 160);
  if (res.status === 401 || res.status === 404) throw new TelegramError("Telegram turned the bot's token away. Check it was copied whole from BotFather, then update it in Setup.");
  if (res.status === 409) throw new TelegramError("This Telegram bot is already used by another app. Make a new bot with BotFather for Rainmaker.");
  if (res.status === 403 || /chat not found|blocked|deactivated/i.test(said)) throw new TelegramError("Telegram can't reach your chat. Open your bot in Telegram, press Start, then connect it again here.");
  if (res.status === 429) throw new TelegramError("Telegram is asking for fewer messages. Try again in a minute.");
  throw new TelegramError(said ? `Telegram said: ${said}` : "Telegram refused the message.");
}

const note = (ok: boolean, error?: string) =>
  patchRec<Saved>(KIND, ID, (cur) => {
    const at = new Date(nowMs()).toISOString();
    return ok ? { ...(cur ?? {}), lastOkAt: at, lastError: undefined, lastErrorAt: undefined } : { ...(cur ?? {}), lastError: error, lastErrorAt: at };
  }).catch(() => undefined);

async function chatId(): Promise<string | undefined> {
  return settingsChat() ?? (await getRec<Saved>(KIND, ID))?.chatId;
}

/**
 * Sends one message to the owner's chat. Throws a sentence the screen can
 * show when it can't; `sendAlert` is the one that never throws.
 */
export async function sendTelegram(text: string): Promise<void> {
  const chat = await chatId();
  if (!chat) throw new HttpError(409, "Connect your Telegram chat first: the steps are below.");
  try {
    await call("sendMessage", { chat_id: chat, text: text.slice(0, 3900), disable_web_page_preview: true });
    await note(true);
  } catch (err) {
    const msg = err instanceof TelegramError ? err.message : "Telegram couldn't be reached.";
    await note(false, msg);
    throw new HttpError(502, msg);
  }
}

/**
 * For the bot's own alerts: sent when Telegram is set up, and a failure is remembered, never thrown. "off": Telegram
 * isn't set up. "failed": it is, and the message didn't go, so the bot can say it again later.
 */
export async function sendAlert(text: string): Promise<"sent" | "off" | "failed"> {
  if (!token()) return "off";
  try {
    if (!(await chatId())) return "off";
    await sendTelegram(text);
    return "sent";
  } catch {
    return "failed";
  }
}

/** A fresh code for the owner to send to their bot, so the app can tell which chat is theirs. */
export async function telegramCode(): Promise<TelegramStatus> {
  if (!token()) throw new HttpError(409, "Add your Telegram bot's token first: the steps are below.");
  if (settingsChat()) throw new HttpError(409, "The chat is already set in the hosting's settings.");
  const code = String(randomInt(100_000, 1_000_000));
  await patchRec<Saved>(KIND, ID, (cur) => ({ ...(cur ?? {}), code, codeAt: new Date().toISOString() }));
  return telegramStatus();
}

interface Update {
  message?: { text?: string; date?: number; chat?: { id?: number | string; type?: string; first_name?: string; title?: string; username?: string } };
}

/** Looks for the code among the bot's newest messages, and connects the chat it came from. */
export async function telegramConnect(): Promise<TelegramStatus> {
  const s = await getRec<Saved>(KIND, ID);
  if (!codeFresh(s)) throw new HttpError(409, "That code has run out. Get a new one, send it to your bot, then press Connect.");
  let updates: Update[];
  try {
    updates = await call<Update[]>("getUpdates", { offset: -60, limit: 60, timeout: 0, allowed_updates: ["message"] });
  } catch (err) {
    throw new HttpError(502, err instanceof TelegramError ? err.message : "Telegram couldn't be reached.");
  }
  const since = Date.parse(s!.codeAt!) / 1000 - 60;
  const hit = [...(updates ?? [])].reverse().find((u) => u.message?.chat?.id !== undefined && String(u.message?.text ?? "").includes(s!.code!) && (u.message?.date ?? 0) >= since);
  if (!hit?.message?.chat) throw new HttpError(409, `No message with the code ${s!.code} has reached your bot yet. Send it to your bot in Telegram, then press Connect again.`);
  const chat = hit.message.chat;
  const name = String(chat.first_name ?? chat.title ?? chat.username ?? "your chat").slice(0, 60);
  await patchRec<Saved>(KIND, ID, (cur) => ({ ...(cur ?? {}), chatId: String(chat.id), name, at: new Date().toISOString(), code: undefined, codeAt: undefined }));
  await sendTelegram("Rainmaker is connected. The paper bot's alerts will arrive here: its evening run, its morning check, and anything that stops it.");
  return telegramStatus();
}

/** Forgets the connected chat. Alerts stop until one is connected again. */
export async function telegramForget(): Promise<TelegramStatus> {
  await patchRec<Saved>(KIND, ID, (cur) => (cur ? { ...cur, chatId: undefined, name: undefined, at: undefined, code: undefined, codeAt: undefined } : undefined));
  return telegramStatus();
}
