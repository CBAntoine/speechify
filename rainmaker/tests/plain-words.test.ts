import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// The owner isn't technical: no screen and no message may show a setting
// name like a hosting variable, or talk about environment variables and
// redeploys. Setup (src/lib/setup.ts) is the one place that names a setting,
// next to a Copy button, because that's what the owner types into Vercel.

const ROOT = new URL("../", import.meta.url).pathname;
const SRC = join(ROOT, "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}
const read = (f: string) => readFileSync(f, "utf8");

/**
 * The text in a source file that can reach a person: string literals (with
 * ${…} left out) and, in .tsx, the words between JSX tags. Comments, regular
 * expressions and code are skipped, so a constant named like a setting is fine.
 */
export function visibleText(src: string, tsx: boolean): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  let i = 0;
  let line = 1;
  let prev = ""; // last non-space code character, to tell a regex from a division
  const regexAfter = new Set(["", "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", "-", "*", "%", "<", ">", "~", "^"]);
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === "\n") {
      line++;
      i++;
      continue;
    }
    if (c === "/" && n === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && n === "*") {
      i += 2;
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") line++;
        i++;
      }
      i += 2;
      continue;
    }
    if (c === "/" && regexAfter.has(prev)) {
      // a regular expression literal
      i++;
      let inClass = false;
      while (i < src.length && src[i] !== "\n") {
        if (src[i] === "\\") i += 2;
        else if (src[i] === "[") (inClass = true), i++;
        else if (src[i] === "]") (inClass = false), i++;
        else if (src[i] === "/" && !inClass) break;
        else i++;
      }
      i++;
      while (/[a-z]/.test(src[i] ?? "")) i++;
      prev = "/";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const start = line;
      let text = "";
      i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === "\\") {
          text += src[i + 1] ?? "";
          i += 2;
          continue;
        }
        if (c === "`" && src[i] === "$" && src[i + 1] === "{") {
          let depth = 1;
          i += 2;
          text += " ";
          while (i < src.length && depth) {
            if (src[i] === "{") depth++;
            else if (src[i] === "}") depth--;
            else if (src[i] === "\n") line++;
            i++;
          }
          continue;
        }
        if (src[i] === "\n") line++;
        text += src[i];
        i++;
      }
      i++;
      out.push({ line: start, text });
      prev = c;
      continue;
    }
    if (tsx && c === ">" && prev !== "=" && src[i - 1] !== "=") {
      // JSX text runs to the next tag or {expression}
      let j = i + 1;
      while (j < src.length && src[j] !== "<" && src[j] !== "{") j++;
      const text = src.slice(i + 1, j);
      if (/[A-Za-z]/.test(text) && !/[;=()]|&&|\|\|/.test(text)) out.push({ line, text });
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out;
}

/** Module paths (import "@/lib/…") are code too. */
const isModulePath = (text: string) => /^(@\/|\.{1,2}\/)[\w@./-]*$/.test(text.trim());

// Every setting the app reads, collected from the code itself, so a new one is covered too.
const SETTINGS = new Set<string>();
for (const f of [...files(SRC), join(ROOT, "next.config.ts")]) for (const m of read(f).matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)) SETTINGS.add(m[1]);
SETTINGS.delete("NODE_ENV");

// Setup names settings on purpose. The copilot's knowledge (guide and prompt) may name the ones Setup
// doesn't cover, like PayPal's, because it explains them when asked; it's never printed on a screen.
const ALLOWED = new Set(["src/lib/setup.ts", "src/lib/copilot/guide.ts", "src/lib/copilot/spec.ts"]);

test("visibleText finds strings and JSX words, and skips code, comments and regexes", () => {
  const src = `const SECRET_THING = process.env.SECRET_THING; // SECRET_THING in a comment
/* SECRET_THING */ const re = /"SECRET_THING"/g; const s = "say SECRET_THING"; const t = \`a \${SECRET_THING} b\`;
const el = <p className="x">Add SECRET_THING here</p>;`;
  const texts = visibleText(src, true).map((x) => `${x.line}:${x.text.trim()}`);
  assert.ok(texts.includes("2:say SECRET_THING"));
  assert.ok(texts.includes("3:Add SECRET_THING here"));
  assert.ok(!texts.some((t) => /\$\{|a .*SECRET_THING.* b/.test(t)), "template expressions are code");
  assert.equal(texts.filter((t) => t.includes("SECRET_THING")).length, 2);
});

test("the app reads a known set of settings", () => {
  for (const name of ["ANTHROPIC_API_KEY", "ELEVENLABS_API_KEY", "STRIPE_SECRET_KEY", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "CRON_SECRET", "APP_PASSWORD", "DATABASE_URL"]) assert.ok(SETTINGS.has(name), name);
});

test("no screen or message shows the owner a setting name", () => {
  const found: string[] = [];
  for (const f of files(SRC)) {
    const rel = relative(ROOT, f);
    if (ALLOWED.has(rel)) continue;
    for (const { line, text } of visibleText(read(f), f.endsWith(".tsx"))) {
      if (isModulePath(text)) continue;
      for (const name of SETTINGS) if (new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`).test(text)) found.push(`${rel}:${line} ${name}`);
    }
  }
  assert.deepEqual(found, []);
});

test("screens don't talk about environment variables, redeploys, webhooks or .env files", () => {
  const WORDS = /environment variables?|\bredeploy|\.env\.(local|example)\b|\bwebhooks?\b|Managed Agents|Messages API/i;
  const found: string[] = [];
  for (const f of files(SRC).filter((x) => x.endsWith(".tsx"))) {
    for (const { line, text } of visibleText(read(f), true)) if (!isModulePath(text) && WORDS.test(text)) found.push(`${relative(ROOT, f)}:${line} ${text.trim().slice(0, 90)}`);
  }
  assert.deepEqual(found, []);
});
