import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { hostPage, LOCAL, outsideLoads } from "../src/lib/world/page.ts";

const standalone = readFileSync(new URL("../world/hq.html", import.meta.url), "utf8");
const HOST = { feed: "/api/world", pollSeconds: 20, back: { href: "/", label: "Rainmaker" }, build: "abc123def456" };

test("on its own, the 3D page loads Three.js and its fonts from public CDNs", () => {
  const loads = outsideLoads(standalone);
  assert.equal(loads.length, 3, loads.join(", "));
  assert.ok(loads.some((u) => u.includes("three.min.js")));
  assert.ok(loads.some((u) => u.includes("OrbitControls.js")));
  assert.ok(loads.some((u) => u.includes("fonts.googleapis.com")));
});

test("served by the app, the 3D page loads nothing from outside it", () => {
  const html = hostPage(standalone, HOST);
  assert.deepEqual(outsideLoads(html), []);
  assert.ok(html.includes(`<script src="${LOCAL.three}"></script>`));
  assert.ok(html.includes(`<script src="${LOCAL.controls}"></script>`));
  assert.ok(html.indexOf(LOCAL.three) < html.indexOf(LOCAL.controls), "the library loads before its controls");
  assert.ok(html.includes(`url("${LOCAL.geist}")`) && html.includes(`url("${LOCAL.inter}")`));
  assert.ok(!/cdnjs|jsdelivr|googleapis|gstatic/.test(html));
});

test("every file the hosted page points at ships with the app", () => {
  for (const url of Object.values(LOCAL)) {
    const file = new URL(`../public${url}`, import.meta.url);
    assert.ok(existsSync(file), url);
    assert.ok(statSync(file).size > 10_000, `${url} is the real file, not a stub`);
  }
  assert.match(readFileSync(new URL(`../public${LOCAL.three}`, import.meta.url), "utf8").slice(0, 200), /Three\.js Authors[\s\S]*MIT/);
  assert.ok(existsSync(new URL("../public/vendor/three-r128/LICENSE", import.meta.url)));
  assert.ok(existsSync(new URL("../public/vendor/fonts-1/LICENSE-Geist.txt", import.meta.url)));
  assert.ok(existsSync(new URL("../public/vendor/fonts-1/LICENSE-Inter.txt", import.meta.url)));
});

test("the hosted page gets its feed, its way back and its build before its own script runs", () => {
  const html = hostPage(standalone, HOST);
  const settings = html.indexOf("window.BUSINESS_WORLD_HOST = ");
  assert.ok(settings > html.indexOf("<body>") && settings < html.indexOf(LOCAL.three));
  const json = html.slice(settings + "window.BUSINESS_WORLD_HOST = ".length, html.indexOf(";</script>", settings));
  assert.deepEqual(JSON.parse(json), HOST);
  // The page reads exactly these names.
  for (const name of ["HOST.feed", "HOST.pollSeconds", "HOST.back", "HOST.build"]) assert.ok(standalone.includes(name), name);
});

test("settings can't break out of their script tag", () => {
  const html = hostPage(standalone, { ...HOST, back: { href: "/", label: "</script><script>alert(1)</script>" } });
  assert.ok(!html.includes("</script><script>alert(1)"));
  assert.ok(html.includes("\\u003c/script>\\u003cscript>alert(1)"));
});

test("outsideLoads sees scripts, styles, images and fonts, and ignores the site's own files", () => {
  const html = `<link rel="stylesheet" href="https://a.example/x.css"><script src="//b.example/y.js"></script><img src='https://c.example/z.png'>
    <style>@import "https://d.example/i.css"; @font-face { src: url(https://e.example/f.woff2) } .a { background: url("/local.png") }</style>
    <script src="/vendor/three.js"></script><a href="https://f.example/">a link is not a load</a><svg xmlns="http://www.w3.org/2000/svg"></svg>`;
  assert.deepEqual(outsideLoads(html).sort(), ["//b.example/y.js", "https://a.example/x.css", "https://c.example/z.png", "https://d.example/i.css", "https://e.example/f.woff2"]);
});

test("a page that would still load from outside is refused, not served", () => {
  const drifted = standalone.replace("three.js/r128/three.min.js", "three.js/r129/three.min.js");
  assert.throws(() => hostPage(drifted, HOST), /would still load from outside the app: https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/three\.js\/r129\/three\.min\.js/);
  assert.throws(() => hostPage("<p>no body tag</p>", HOST), /no <body> tag/);
});
