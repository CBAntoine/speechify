// The raw email Gmail sends: RFC 5322 headers and MIME parts (plain text,
// HTML, attachments). Pure, so it's unit tested; Buffer is only used for
// base64.

import type { MailAddress } from "./types.ts";

export interface MimeAttachment {
  filename: string;
  contentType: string;
  content: Uint8Array;
}

export interface MimeInput {
  from: MailAddress;
  to: MailAddress[];
  cc?: MailAddress[];
  bcc?: MailAddress[];
  replyTo?: MailAddress;
  subject: string;
  text: string;
  html?: string;
  /** "<…@…>" */
  messageId: string;
  date?: Date;
  inReplyTo?: string;
  references?: string;
  /** Extra headers, e.g. List-Unsubscribe. */
  headers?: [string, string][];
  attachments?: MimeAttachment[];
  /** Fixed part boundaries, for tests. */
  seed?: string;
}

const CRLF = "\r\n";
const enc = new TextEncoder();
const PRINTABLE = /^[\x20-\x7e]*$/;

/** Header values never carry line breaks: they would let text add headers of its own. */
export function headerSafe(v: string): string {
  return v.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
}

function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}

/** Base64 in lines of 76 characters. */
export function b64Lines(bytes: Uint8Array): string {
  return (b64(bytes).match(/.{1,76}/g) ?? []).join(CRLF);
}

/** Header text: as is when plain ASCII, otherwise RFC 2047 encoded words, folded so lines stay short. */
export function encodeWords(text: string): string {
  const v = headerSafe(text);
  if (PRINTABLE.test(v)) return v;
  const words: string[] = [];
  let chunk = "";
  for (const ch of v) {
    // 45 bytes of UTF-8 make 60 base64 characters: each word stays under 75.
    if (chunk && enc.encode(chunk + ch).length > 45) {
      words.push(chunk);
      chunk = ch;
    } else chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${b64(enc.encode(w))}?=`).join(`${CRLF} `);
}

/** "Name <email>", quoting or encoding the name when needed. */
export function formatAddress(a: MailAddress): string {
  const email = headerSafe(a.email).replace(/[<>"\s]/g, "");
  const name = a.name ? headerSafe(a.name).replace(/[<>]/g, "") : "";
  if (!name) return email;
  if (!PRINTABLE.test(name)) return `${encodeWords(name)} <${email}>`;
  if (/^[A-Za-z0-9 ]+$/.test(name)) return `${name} <${email}>`;
  return `"${name.replace(/["\\]/g, "\\$&")}" <${email}>`;
}

function addressList(list: MailAddress[]): string {
  return list.map(formatAddress).join(`,${CRLF} `);
}

/** Quoted-printable text: lines of at most 76 characters, CRLF line ends. */
export function quotedPrintable(text: string): string {
  const out: string[] = [];
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const bytes = enc.encode(line);
    let cur = "";
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      const last = i === bytes.length - 1;
      let tok: string;
      if ((b === 0x20 || b === 0x09) && last) tok = b === 0x20 ? "=20" : "=09";
      else if ((b >= 33 && b <= 126 && b !== 61) || b === 0x20 || b === 0x09) tok = String.fromCharCode(b);
      else tok = `=${b.toString(16).toUpperCase().padStart(2, "0")}`;
      if (cur.length + tok.length > 75) {
        out.push(`${cur}=`);
        cur = "";
      }
      cur += tok;
    }
    out.push(cur);
  }
  return out.join(CRLF);
}

/** Space-separated ids (References) folded onto short lines. */
function foldIds(v: string): string {
  const ids = headerSafe(v).split(" ").filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const id of ids) {
    if (cur && cur.length + id.length + 1 > 70) {
      lines.push(cur);
      cur = id;
    } else cur = cur ? `${cur} ${id}` : id;
  }
  if (cur) lines.push(cur);
  return lines.join(`${CRLF} `);
}

/** RFC 2231 file name, with a plain fallback for old mail apps. */
function fileParams(name: string, param: "name" | "filename"): string {
  const clean = headerSafe(name).replace(/["\\/]/g, "_") || "file";
  if (PRINTABLE.test(clean)) return `${param}="${clean}"`;
  const ascii = clean.normalize("NFKD").replace(/[^\x20-\x7e]/g, "_");
  const encoded = encodeURIComponent(clean).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${param}="${ascii}"; ${param}*=UTF-8''${encoded}`;
}

interface Part {
  headers: string[];
  body: string;
}

function multipart(type: "alternative" | "mixed", parts: Part[], boundary: string): Part {
  const body = parts.map((p) => `--${boundary}${CRLF}${p.headers.join(CRLF)}${CRLF}${CRLF}${p.body}`).join(CRLF) + `${CRLF}--${boundary}--`;
  return { headers: [`Content-Type: multipart/${type};${CRLF} boundary="${boundary}"`], body };
}

/** RFC 5322 date, e.g. "Sat, 05 Dec 2026 14:03:00 +0000". */
export function mailDate(d: Date): string {
  return d.toUTCString().replace(/GMT$/, "+0000");
}

export function buildMime(m: MimeInput): string {
  const seed = m.seed ?? Math.random().toString(36).slice(2, 12);
  let n = 0;
  const boundary = () => `=_rm_${seed}_${n++}`;

  const head: string[] = [`From: ${formatAddress(m.from)}`];
  if (m.to.length) head.push(`To: ${addressList(m.to)}`);
  if (m.cc?.length) head.push(`Cc: ${addressList(m.cc)}`);
  // Gmail delivers to Bcc and leaves the header out of what others receive.
  if (m.bcc?.length) head.push(`Bcc: ${addressList(m.bcc)}`);
  if (m.replyTo) head.push(`Reply-To: ${formatAddress(m.replyTo)}`);
  head.push(`Subject: ${encodeWords(m.subject)}`);
  head.push(`Date: ${mailDate(m.date ?? new Date())}`);
  head.push(`Message-ID: ${headerSafe(m.messageId)}`);
  if (m.inReplyTo) head.push(`In-Reply-To: ${headerSafe(m.inReplyTo)}`);
  if (m.references) head.push(`References: ${foldIds(m.references)}`);
  for (const [k, v] of m.headers ?? []) {
    if (/^[A-Za-z][A-Za-z0-9-]*$/.test(k)) head.push(`${k}: ${headerSafe(v)}`);
  }
  head.push("MIME-Version: 1.0");

  const text: Part = { headers: ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: quoted-printable"], body: quotedPrintable(m.text) };
  let main: Part = text;
  if (m.html) {
    const html: Part = { headers: ["Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: quoted-printable"], body: quotedPrintable(m.html) };
    main = multipart("alternative", [text, html], boundary());
  }
  if (m.attachments?.length) {
    const files: Part[] = m.attachments.map((a) => ({
      headers: [
        `Content-Type: ${headerSafe(a.contentType) || "application/octet-stream"}; ${fileParams(a.filename, "name")}`,
        `Content-Disposition: attachment; ${fileParams(a.filename, "filename")}`,
        "Content-Transfer-Encoding: base64",
      ],
      body: b64Lines(a.content),
    }));
    main = multipart("mixed", [main, ...files], boundary());
  }
  return `${[...head, ...main.headers].join(CRLF)}${CRLF}${CRLF}${main.body}${CRLF}`;
}

/** Base64url (no padding), the form Gmail's API uses for message bodies. */
export function base64url(bytes: Uint8Array): string {
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64url(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64"));
}
