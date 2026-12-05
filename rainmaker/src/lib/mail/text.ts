// Email words: addresses, templates, plain text to HTML and back, open and
// click links, and reading what comes back (cutting quoted text, spotting
// bounces, out-of-office replies and "please stop"). Pure and unit tested.

import type { MailAddress, ReplyMood } from "./types.ts";

// ── Addresses ────────────────────────────────────────────────

const EMAIL_RE = /^[^@\s<>()[\],;:"'\\]+@[^@\s<>()[\],;:"'\\]+\.[a-z]{2,}$/i;

export function normEmail(s: string | undefined): string {
  return (s ?? "").trim().replace(/^mailto:/i, "").replace(/^<|>$/g, "").split("?")[0].toLowerCase();
}

export function isEmail(s: string | undefined): boolean {
  const e = normEmail(s);
  return e.length <= 254 && EMAIL_RE.test(e);
}

/** "Sam <sam@x.com>, b@y.com" → addresses, ignoring anything that isn't one. */
export function parseAddresses(header: string | undefined): MailAddress[] {
  if (!header) return [];
  const out: MailAddress[] = [];
  const push = (part: string) => {
    const p = part.trim();
    if (!p) return;
    const m = p.match(/^(.*?)<([^>]+)>\s*$/);
    if (m) {
      const name = decodeWords(m[1].trim().replace(/^"|"$/g, "").replace(/\\(.)/g, "$1")).trim();
      const email = normEmail(m[2]);
      if (isEmail(email)) out.push(name ? { email, name } : { email });
    } else {
      const email = normEmail(p.replace(/\(.*?\)/g, ""));
      if (isEmail(email)) out.push({ email });
    }
  };
  let cur = "";
  let quoted = false;
  let angle = false;
  for (const ch of header) {
    if (ch === '"') quoted = !quoted;
    else if (ch === "<" && !quoted) angle = true;
    else if (ch === ">" && !quoted) angle = false;
    if ((ch === "," || ch === ";") && !quoted && !angle) {
      push(cur);
      cur = "";
    } else cur += ch;
  }
  push(cur);
  return out;
}

/** The first word of a person's name, or "" when it doesn't look like one. */
export function firstName(name: string | undefined): string {
  const w = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}][\p{L}'’-]{0,30}$/u.test(w) ? w : "";
}

// ── HTML ─────────────────────────────────────────────────────

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”",
  hellip: "…", mdash: "—", ndash: "–", copy: "©", reg: "®", trade: "™", bull: "•", middot: "·", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

// Links in plain text, without trailing punctuation.
const URL_RE = /\bhttps?:\/\/[^\s<>"'`)\]]*[^\s<>"'`)\].,;:!?]/gi;

function linkify(raw: string): string {
  let out = "";
  let last = 0;
  for (const m of raw.matchAll(URL_RE)) {
    const i = m.index ?? 0;
    out += escapeHtml(raw.slice(last, i));
    out += `<a href="${escapeHtml(m[0])}">${escapeHtml(m[0])}</a>`;
    last = i + m[0].length;
  }
  return out + escapeHtml(raw.slice(last));
}

/** Plain text as simple HTML that looks like a normal email: paragraphs, line breaks, links. */
export function textToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${linkify(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

/** A whole HTML email around some body HTML. */
export function htmlDocument(inner: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0"><div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#202124;max-width:640px">${inner}</div></body></html>`;
}

/** HTML (a signature, an HTML-only email) as readable plain text. */
export function htmlToText(html: string): string {
  let s = html.replace(/<(script|style|head|title)\b[\s\S]*?<\/\1>/gi, "");
  s = s.replace(/<a\s[^>]*?href\s*=\s*(["'])([^"']*)\1[^>]*>([\s\S]*?)<\/a>/gi, (_m, _q, href: string, label: string) => {
    const t = decodeEntities(label.replace(/<[^>]+>/g, "")).trim();
    const h = decodeEntities(href);
    if (!t) return h;
    return /^https?:/i.test(h) && t !== h && !t.includes(h) ? `${t} (${h})` : t;
  });
  s = s.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h[1-6]|blockquote|table)>/gi, "\n").replace(/<li\b[^>]*>/gi, "• ");
  s = decodeEntities(s.replace(/<[^>]+>/g, ""));
  return s
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Point each web link at a counting link. `wrap` returns the new address,
 * or undefined to leave a link alone. Returns the links that were changed.
 */
export function trackLinks(html: string, wrap: (url: string) => string | undefined): { html: string; links: string[] } {
  const links: string[] = [];
  const out = html.replace(/(<a\b[^>]*?\bhref\s*=\s*)(["'])(https?:\/\/[^"']+)\2/gi, (m, pre: string, q: string, href: string) => {
    const url = decodeEntities(href);
    const w = wrap(url);
    if (!w) return m;
    if (!links.includes(url)) links.push(url);
    return `${pre}${q}${escapeHtml(w)}${q}`;
  });
  return { html: out, links };
}

/** A 1×1 picture that counts the open when the email's pictures load. */
export function addPixel(html: string, src: string): string {
  const img = `<img src="${escapeHtml(src)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;opacity:0">`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${img}</body>`) : html + img;
}

// ── Templates ────────────────────────────────────────────────

const VAR_RE = /\{\{\s*([a-z][a-z0-9_]*)\s*(?:\|\s*([^}]*?)\s*)?\}\}/gi;

/** Fill {{first_name}} or {{first_name|there}}. Unknown names with no fallback become "" and are reported. */
export function renderTemplate(tpl: string, vars: Record<string, string | undefined>): { text: string; missing: string[] } {
  const lower = new Map(Object.entries(vars).map(([k, v]) => [k.toLowerCase(), v?.trim() ?? ""]));
  const missing = new Set<string>();
  const text = tpl.replace(VAR_RE, (_m, key: string, fallback: string | undefined) => {
    const v = lower.get(key.toLowerCase());
    if (v) return v;
    if (fallback !== undefined) return fallback;
    missing.add(key.toLowerCase());
    return "";
  });
  return { text, missing: [...missing] };
}

/** The names a template uses. */
export function templateNames(tpl: string): string[] {
  return [...new Set([...tpl.matchAll(VAR_RE)].map((m) => m[1].toLowerCase()))];
}

export const TEMPLATE_VARS: { name: string; means: string }[] = [
  { name: "first_name", means: "Their first name (empty when unknown: write {{first_name|there}})" },
  { name: "name", means: "Their full name" },
  { name: "business", means: "Their business" },
  { name: "city", means: "Their city" },
  { name: "website", means: "Their website" },
  { name: "email", means: "Their email address" },
  { name: "owner_name", means: "Your name" },
  { name: "agency", means: "Your agency" },
  { name: "calendar_link", means: "Your booking link" },
  { name: "postal_address", means: "Your postal address" },
];

export interface VarSource {
  email?: string;
  name?: string;
  contactName?: string;
  business?: string;
  city?: string;
  website?: string;
  phone?: string;
  props?: Record<string, string>;
}

export interface VarProfile {
  ownerName: string;
  agencyName: string;
  calendarUrl: string;
  website: string;
  phone: string;
  mailingAddress: string;
}

export function mailVars(s: VarSource, p: VarProfile): Record<string, string> {
  const person = s.contactName || (s.business ? "" : s.name) || "";
  return {
    ...(s.props ?? {}),
    first_name: firstName(person),
    name: person || s.name || "",
    business: s.business || "",
    company: s.business || "",
    city: s.city || "",
    website: s.website || "",
    phone: s.phone || "",
    email: s.email || "",
    owner_name: p.ownerName,
    agency: p.agencyName,
    calendar_link: p.calendarUrl,
    agency_website: p.website,
    agency_phone: p.phone,
    postal_address: p.mailingAddress,
  };
}

/** Something left to fill in: [Their name], {{first_name}}. */
export function hasPlaceholder(s: string): boolean {
  return /\[[^\]\n]{2,40}\]/.test(s) || /\{\{[^}]*\}\}/.test(s);
}

export function subjectRe(subject: string): string {
  const s = subject.trim();
  return /^re\s*:/i.test(s) ? s : `Re: ${s}`;
}

// ── Reading what comes back ──────────────────────────────────

function qBytes(data: string): Uint8Array {
  const s = data.replace(/_/g, " ");
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const hex = s.slice(i + 1, i + 3);
    if (s[i] === "=" && /^[0-9a-f]{2}$/i.test(hex)) {
      out.push(parseInt(hex, 16));
      i += 2;
    } else out.push(s.charCodeAt(i) & 0xff);
  }
  return Uint8Array.from(out);
}

/** Decode RFC 2047 words ("=?UTF-8?B?…?="), when a header still has them. */
export function decodeWords(s: string): string {
  return s.replace(/=\?([^?\s]+)\?([bqBQ])\?([^?\s]*)\?=(?:\s+(?==\?))?/g, (m, charset: string, kind: string, data: string) => {
    try {
      const bytes = kind.toLowerCase() === "b" ? Uint8Array.from(Buffer.from(data, "base64")) : qBytes(data);
      return new TextDecoder(charset.toLowerCase()).decode(bytes);
    } catch {
      return m;
    }
  });
}

/** Cut the quoted earlier messages from a reply, keeping only the new words. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let cut = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    const two = `${t} ${(lines[i + 1] ?? "").trim()}`;
    if (
      /^On\b.{4,240}\bwrote:\s*$/i.test(t) ||
      (/^On\b/i.test(t) && /\bwrote:\s*$/i.test(two) && two.length < 300) ||
      /^Le\b.{4,240}\ba écrit\s*:\s*$/i.test(t) ||
      /^-{2,}\s*(Original Message|Message d'origine)\s*-{2,}/i.test(t) ||
      /^_{8,}$/.test(t) ||
      (/^From:\s/i.test(t) && /^(Sent|Date|To):\s/i.test((lines[i + 1] ?? "").trim()))
    ) {
      cut = i;
      break;
    }
  }
  const kept = lines
    .slice(0, cut)
    .filter((l) => !/^\s*>/.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return kept || text.trim();
}

/** An automatic reply (out of office, vacation) rather than a person. */
export function isAutoReply(input: { subject: string; autoSubmitted?: string; precedence?: string; autoReplyHeader?: boolean }): boolean {
  if (input.autoSubmitted && !/^no$/i.test(input.autoSubmitted.trim())) return true;
  if (input.autoReplyHeader) return true;
  if (input.precedence && /auto_reply/i.test(input.precedence)) return true;
  return /\b(out of (the )?office|automatic reply|auto(matic)?[- ]?reply|autoreply|away from (the |my )?office|on vacation|on holiday|absence|réponse automatique|absent)\b/i.test(input.subject);
}

/** How a reply reads, so the owner and the agents know what to do with it. */
export function classifyReply(input: { subject: string; text: string; auto?: boolean }): ReplyMood {
  if (input.auto) return "out_of_office";
  const t = input.text.trim();
  const first = t.split("\n").find((l) => l.trim())?.trim() ?? "";
  if (/^(stop|no|unsubscribe|remove|remove me)\s*[.!]*$/i.test(first)) return "unsubscribe";
  if (/\b(unsubscribe|remove me|take me off|stop (emailing|sending|contacting)|do not (contact|email)|don'?t (contact|email)|no more emails)\b/i.test(t)) return "unsubscribe";
  if (/\b(not interested|no thanks|no thank you|we('| a)re (all )?(set|good)|not at this time|not right now|already (have|work with) (someone|a company|an agency|a guy)|not looking|please don'?t)\b/i.test(t)) return "not_interested";
  if (/\b(interested|sounds good|sounds great|let'?s (talk|chat|meet|do it)|call me|give me a call|book (a|an|some)|schedule|what time|when (are|can|could) you|send (it|me|over)|how much|pricing|price|cost|quote|tell me more|more info|yes\b|sure\b|absolutely)\b/i.test(t)) return "interested";
  if (t.includes("?")) return "question";
  return "other";
}

/** Plain words for a mood, for lists and agent results. */
export const MOOD_LABEL: Record<ReplyMood, string> = {
  interested: "Interested",
  question: "Has a question",
  not_interested: "Not interested",
  unsubscribe: "Asked to stop",
  out_of_office: "Out of office",
  other: "Replied",
};

export interface BounceInfo {
  recipients: string[];
  reason: string;
  /** The address doesn't exist (as opposed to a full mailbox or a server that's down). */
  hard: boolean;
}

/** A "Delivery Status Notification (Failure)" from Gmail's mailer daemon, or another server's bounce. */
export function parseBounce(input: { from: string; subject: string; text: string; failedRecipients?: string; own: string[] }): BounceInfo | null {
  const fromDaemon = /mailer-daemon|postmaster|mail delivery (subsystem|system)/i.test(input.from);
  const looksLike =
    !/^re\s*:/i.test(input.subject.trim()) &&
    /delivery status notification|undeliverable|undelivered|delivery (has )?failed|mail delivery failed|returned mail|failure notice|could not be delivered|address not found/i.test(input.subject);
  // The caller also checks the address is one Rainmaker emailed.
  if (!fromDaemon && !looksLike) return null;
  const own = new Set(input.own.map(normEmail));
  const pick = (list: string[]) => [...new Set(list.map(normEmail).filter((e) => isEmail(e) && !own.has(e) && !/mailer-daemon|postmaster/i.test(e)))];
  let recipients = pick((input.failedRecipients ?? "").split(/[,\s]+/));
  if (!recipients.length) recipients = pick(input.text.match(/[^\s<>()[\],;:"']+@[^\s<>()[\],;:"']+\.[a-z]{2,}/gi) ?? []).slice(0, 3);
  const lines = input.text.split("\n").map((l) => l.trim()).filter(Boolean);
  const reasonLine =
    lines.find((l) => /\b(5\.\d\.\d|4\.\d\.\d|550|551|552|553|554|does ?n[o']t exist|address not found|no such user|user unknown|mailbox (is )?(full|unavailable)|over quota|rejected)\b/i.test(l)) ??
    lines.find((l) => /wasn'?t delivered|couldn'?t be delivered|could not be delivered/i.test(l)) ??
    "The receiving server didn't accept the email";
  const soft = /\b4\.\d\.\d\b|temporar|mailbox (is )?full|over quota|try again later|deferred/i.test(input.text);
  const hard = !soft || /\b5\.1\.\d\b|does ?n[o']t exist|address not found|no such user|user unknown|invalid recipient/i.test(input.text);
  return { recipients, reason: reasonLine.slice(0, 240), hard };
}

// ── Gmail's message format ───────────────────────────────────

export interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: GmailPart[];
}

export function headerOf(part: GmailPart | undefined, name: string): string | undefined {
  const h = part?.headers?.find((x) => x.name.toLowerCase() === name.toLowerCase());
  return h ? decodeWords(h.value) : undefined;
}

function decodePart(p: GmailPart): string {
  const data = p.body?.data;
  if (!data) return "";
  const bytes = Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  const charset = /charset="?([^";\s]+)/i.exec(headerOf(p, "Content-Type") ?? "")?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset.toLowerCase()).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function findPart(p: GmailPart, mime: string): GmailPart | undefined {
  if (p.mimeType?.toLowerCase() === mime && !p.filename && p.body?.data) return p;
  for (const c of p.parts ?? []) {
    const f = findPart(c, mime);
    if (f) return f;
  }
  return undefined;
}

/** A message's words: its plain text part, or its HTML made readable. */
export function bodyText(payload: GmailPart | undefined): string {
  if (!payload) return "";
  const plain = findPart(payload, "text/plain");
  if (plain) return decodePart(plain).replace(/\r\n?/g, "\n");
  const html = findPart(payload, "text/html");
  return html ? htmlToText(decodePart(html)) : "";
}
