import { test } from "node:test";
import assert from "node:assert/strict";
import { b64Lines, base64url, buildMime, encodeWords, formatAddress, fromBase64url, headerSafe, quotedPrintable } from "../src/lib/mail/mime.ts";
import {
  agentMaySend,
  audience,
  cleanSteps,
  contactsFromText,
  dailyLimit,
  dailySeries,
  DAY_MS,
  dueEnrollments,
  gmailCeiling,
  hasOwnFooter,
  messageStats,
  outreachCheck,
  parseCsv,
  parseSendAt,
  recipientCount,
  sanitizeMailSettings,
  sentInDay,
  stepDueAt,
} from "../src/lib/mail/plan.ts";
import { pkce, seal, signWebhook, unseal } from "../src/lib/mail/seal.ts";
import {
  addPixel,
  classifyReply,
  decodeWords,
  hasPlaceholder,
  isAutoReply,
  isEmail,
  mailVars,
  normEmail,
  parseAddresses,
  parseBounce,
  renderTemplate,
  stripQuoted,
  subjectRe,
  templateNames,
  textToHtml,
  trackLinks,
} from "../src/lib/mail/text.ts";
import { defaultMailSettings, type MailContact } from "../src/lib/mail/types.ts";
import { contactPages, emailsIn, mentionsBusiness, rankEmails, registrable } from "../src/lib/prospecting/find-email-parse.ts";

// ── Building the email Gmail sends ───────────────────────────

test("MIME: headers can't be split, non-ASCII is encoded, lines stay short", () => {
  assert.equal(headerSafe("Hi\r\nBcc: evil@x.com"), "Hi Bcc: evil@x.com");
  assert.equal(encodeWords("Plain subject"), "Plain subject");
  const enc = encodeWords("Café crème brûlée for Québec");
  assert.match(enc, /^=\?UTF-8\?B\?/);
  assert.equal(decodeWords(enc.replace(/\r\n /g, " ")), "Café crème brûlée for Québec");
  for (const line of encodeWords("é".repeat(80)).split("\r\n")) assert.ok(line.length <= 76, "each encoded word fits on a line");
  assert.equal(formatAddress({ email: "sam@acme.ca", name: "Sam Lee" }), "Sam Lee <sam@acme.ca>");
  assert.equal(formatAddress({ email: "sam@acme.ca", name: "Lee, Sam" }), '"Lee, Sam" <sam@acme.ca>');
  assert.equal(formatAddress({ email: " <sam@acme.ca> " }), "sam@acme.ca");
});

test("MIME: quoted-printable keeps lines under 76 and escapes = and trailing spaces", () => {
  const qp = quotedPrintable(`${"a".repeat(200)}\nx = y \nnaïve`);
  for (const line of qp.split("\r\n")) assert.ok(line.length <= 76, `line too long: ${line.length}`);
  assert.ok(qp.includes("x =3D y=20"));
  assert.ok(qp.includes("na=C3=AFve"));
  assert.equal(b64Lines(new Uint8Array(100)).split("\r\n")[0].length, 76);
});

test("MIME: a whole email with HTML, a file, threading and an unsubscribe header", () => {
  const raw = buildMime({
    from: { email: "owner@gmail.com", name: "Pat Owner" },
    to: [{ email: "jane@bakery.ca", name: "Jane" }],
    bcc: [{ email: "me@gmail.com" }],
    subject: "Your website",
    text: "Hi Jane,\n\nQuick idea.",
    html: "<p>Hi Jane,</p><p>Quick idea.</p>",
    messageId: "<abc@rainmaker>",
    inReplyTo: "<prev@mail.gmail.com>",
    references: "<first@mail.gmail.com> <prev@mail.gmail.com>",
    headers: [["List-Unsubscribe", "<https://app.example/u/x>"], ["Bad Header", "dropped"]],
    attachments: [{ filename: "Prix été.pdf", contentType: "application/pdf", content: new Uint8Array([1, 2, 3]) }],
    seed: "t",
    date: new Date("2026-12-05T14:03:00Z"),
  });
  const [head] = raw.split("\r\n\r\n");
  assert.match(head, /^From: Pat Owner <owner@gmail\.com>/);
  assert.match(head, /\r\nBcc: me@gmail\.com/);
  assert.match(head, /\r\nIn-Reply-To: <prev@mail\.gmail\.com>/);
  assert.match(head, /\r\nList-Unsubscribe: <https:\/\/app\.example\/u\/x>/);
  assert.ok(!head.includes("Bad Header"), "header names are checked");
  assert.match(head, /Date: Sat, 05 Dec 2026 14:03:00 \+0000/);
  assert.match(raw, /multipart\/mixed;\r\n boundary="=_rm_t_1"/);
  assert.match(raw, /multipart\/alternative;\r\n boundary="=_rm_t_0"/);
  assert.match(raw, /filename\*=UTF-8''Prix%20%C3%A9t%C3%A9\.pdf/);
  assert.ok(raw.endsWith("--=_rm_t_1--\r\n"));
  const bytes = new TextEncoder().encode(raw);
  assert.deepEqual(fromBase64url(base64url(bytes)), bytes);
  assert.ok(!/[+/=]/.test(base64url(bytes)));
});

// ── Addresses, templates and HTML ────────────────────────────

test("addresses: names, quotes, commas inside quotes, junk ignored", () => {
  assert.deepEqual(parseAddresses('"Lee, Sam" <Sam@Acme.ca>, b@y.com; not an address, <c@z.org>'), [
    { email: "sam@acme.ca", name: "Lee, Sam" },
    { email: "b@y.com" },
    { email: "c@z.org" },
  ]);
  assert.equal(normEmail(" mailto:Jo@X.com?subject=hi "), "jo@x.com");
  assert.ok(isEmail("jo@x.com"));
  assert.ok(!isEmail("jo@x"));
  assert.ok(!isEmail("jo x@y.com"));
});

test("templates: blanks, fallbacks, and what's missing", () => {
  const r = renderTemplate("Hi {{first_name|there}}, about {{ business }} in {{city}}", { first_name: "", business: "Bloom Bakery" });
  assert.equal(r.text, "Hi there, about Bloom Bakery in ");
  assert.deepEqual(r.missing, ["city"]);
  assert.deepEqual(templateNames("{{A}} {{a}} {{b|x}}"), ["a", "b"]);
  assert.ok(hasPlaceholder("Hi [Their name]"));
  assert.ok(hasPlaceholder("Hi {{first_name}}"));
  assert.ok(!hasPlaceholder("Hi Jane"));
  const v = mailVars({ name: "Bloom Bakery", business: "Bloom Bakery", contactName: "Jane Doe", city: "Calgary" }, { ownerName: "Pat", agencyName: "Acme", calendarUrl: "https://cal", website: "", phone: "", mailingAddress: "1 Main St" });
  assert.equal(v.first_name, "Jane");
  assert.equal(v.business, "Bloom Bakery");
  assert.equal(v.owner_name, "Pat");
  assert.equal(mailVars({ name: "Bloom Bakery", business: "Bloom Bakery" }, { ownerName: "", agencyName: "", calendarUrl: "", website: "", phone: "", mailingAddress: "" }).first_name, "", "a business name isn't a first name");
  assert.equal(subjectRe("Quick idea"), "Re: Quick idea");
  assert.equal(subjectRe("RE: Quick idea"), "RE: Quick idea");
});

test("HTML: paragraphs and links, counted links, the open picture", () => {
  const html = textToHtml("Hi <Jane>,\n\nSee https://acme.ca/x?a=1&b=2 now.\nThanks");
  assert.ok(html.includes("&lt;Jane&gt;"), "text is escaped");
  assert.equal((html.match(/<p /g) ?? []).length, 2);
  assert.ok(html.includes("<br>"));
  const t = trackLinks('<a href="https://acme.ca/x?a=1&amp;b=2">x</a> <a href="mailto:a@b.c">m</a>', (u) => `https://app/c?u=${encodeURIComponent(u)}`);
  assert.deepEqual(t.links, ["https://acme.ca/x?a=1&b=2"]);
  assert.ok(t.html.includes("https://app/c?u="));
  assert.ok(t.html.includes('href="mailto:a@b.c"'), "only web links are counted");
  assert.match(addPixel("<html><body><p>x</p></body></html>", "https://app/o.gif"), /<img src="https:\/\/app\/o\.gif"[^>]*><\/body>/);
});

// ── Reading what comes back ──────────────────────────────────

test("replies: quoted text is cut, moods are read, auto-replies spotted", () => {
  assert.equal(stripQuoted("Sounds good, call me Tuesday.\n\nOn Mon, Dec 1, 2026 at 9:00 AM Pat <p@gmail.com> wrote:\n> Hi Jane"), "Sounds good, call me Tuesday.");
  assert.equal(stripQuoted("Yes please\n-----Original Message-----\nFrom: Pat"), "Yes please");
  assert.equal(stripQuoted("Thanks\n> quoted\nmore"), "Thanks\nmore");
  assert.equal(classifyReply({ subject: "Re: x", text: "STOP" }), "unsubscribe");
  assert.equal(classifyReply({ subject: "Re: x", text: "Please remove me from your list" }), "unsubscribe");
  assert.equal(classifyReply({ subject: "Re: x", text: "No thanks, we're all set." }), "not_interested");
  assert.equal(classifyReply({ subject: "Re: x", text: "How much would that cost?" }), "interested");
  assert.equal(classifyReply({ subject: "Re: x", text: "Who are you?" }), "question");
  assert.equal(classifyReply({ subject: "Re: x", text: "ok", auto: true }), "out_of_office");
  assert.ok(isAutoReply({ subject: "Automatic reply: Your website" }));
  assert.ok(isAutoReply({ subject: "Re: hi", autoSubmitted: "auto-replied" }));
  assert.ok(!isAutoReply({ subject: "Re: hi", autoSubmitted: "no" }));
});

test("bounces: who bounced, why, and whether it's for good", () => {
  const hard = parseBounce({
    from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>",
    subject: "Delivery Status Notification (Failure)",
    text: "Address not found\nYour message wasn't delivered to jane@nobakery.ca because the address couldn't be found.\n550 5.1.1 The email account that you tried to reach does not exist.",
    own: ["owner@gmail.com"],
  });
  assert.deepEqual(hard?.recipients, ["jane@nobakery.ca"]);
  assert.equal(hard?.hard, true);
  const soft = parseBounce({ from: "postmaster@x.com", subject: "Undeliverable: hi", text: "452 4.2.2 Mailbox full for sam@x.com, try again later", failedRecipients: "sam@x.com", own: ["owner@gmail.com"] });
  assert.equal(soft?.hard, false);
  assert.deepEqual(soft?.recipients, ["sam@x.com"]);
  assert.equal(parseBounce({ from: "jane@bakery.ca", subject: "Re: Delivery failed?", text: "lol", own: [] }), null, "a person's reply isn't a bounce");
});

// ── Limits, agents and safety checks ─────────────────────────

test("daily limits stay under Gmail's, and count every recipient", () => {
  assert.equal(gmailCeiling({ workspace: false }), 450);
  assert.equal(gmailCeiling({ workspace: true }), 1800);
  assert.equal(dailyLimit({ dailyCap: 5000 }, { workspace: false }), 450);
  assert.equal(dailyLimit({ dailyCap: 0 }, undefined), 1);
  assert.equal(recipientCount({ to: [{ email: "a@b.c" }], cc: ["c@d.e"], bcc: ["f@g.h", "i@j.k"] }), 4);
  const now = Date.parse("2026-12-05T12:00:00Z");
  const sent = (h: number) => ({ status: "sent" as const, sentAt: new Date(now - h * 3_600_000).toISOString(), to: [{ email: "a@b.c" }] });
  assert.equal(sentInDay([sent(1), sent(23), sent(25), { status: "failed" as const, to: [{ email: "x@y.z" }] }], now), 2);
});

test("agents send by themselves only when allowed, within their limit, with the legal footer", () => {
  assert.equal(agentMaySend({ agentsCanSend: false, agentDailyCap: 30 }, 0).ok, false);
  assert.equal(agentMaySend({ agentsCanSend: true, agentDailyCap: 30 }, 30).ok, false);
  assert.equal(agentMaySend({ agentsCanSend: true, agentDailyCap: 30 }, 29).ok, true);
  const profile = { mailingAddress: "12 Main St, Calgary AB" };
  const body = "Hi Jane,\n\nIdea for you.\n\nPat\n12 Main St, Calgary AB\nNot interested? Reply \"no\" and I won't follow up.";
  assert.equal(outreachCheck({ to: "jane@bakery.ca", subject: "Idea", body, cold: true }, profile).ok, true);
  assert.equal(outreachCheck({ to: "jane@bakery.ca", subject: "Idea", body: "Hi [Name]", cold: false }, profile).ok, false);
  assert.match(outreachCheck({ to: "jane@bakery.ca", subject: "Idea", body: "Hi Jane", cold: true }, profile).reason ?? "", /Postal address/);
  assert.match(outreachCheck({ to: "jane@bakery.ca", subject: "Idea", body: "Hi Jane", cold: true }, { mailingAddress: "" }).reason ?? "", /postal address in Settings/);
  assert.equal(outreachCheck({ to: "jane@bakery.ca", subject: "Re: Idea", body: "Thanks Jane!", cold: false }, profile).ok, true, "a reply to someone who wrote needs no footer");
  assert.ok(hasOwnFooter(body, profile.mailingAddress));
  assert.ok(!hasOwnFooter("Hi Jane", profile.mailingAddress));
});

test("settings edits are clamped, and unknown or unsafe values ignored", () => {
  const base = defaultMailSettings();
  const s = sanitizeMailSettings(
    { dailyCap: 9999, agentDailyCap: 500, replyTo: "not an email", webhookUrl: "http://insecure.example", fromName: "Pat\nOwner", trackClicks: true, webhookSecret: "mine" } as never,
    base,
    450
  );
  assert.equal(s.dailyCap, 450);
  assert.equal(s.agentDailyCap, 450, "agents never get more than the whole limit");
  assert.equal(s.replyTo, "", "a bad address keeps the old one");
  assert.equal(s.webhookUrl, "", "only https addresses");
  assert.equal(s.fromName, "Pat Owner");
  assert.equal(s.trackClicks, true);
  assert.equal(s.webhookSecret, base.webhookSecret, "the secret is never set from outside");
  assert.equal(sanitizeMailSettings({ webhookUrl: "https://hooks.zapier.com/a/b" }, base, 450).webhookUrl, "https://hooks.zapier.com/a/b");
});

test("send times: now, later, or refused", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  assert.deepEqual(parseSendAt(undefined, now), {});
  assert.deepEqual(parseSendAt("2026-12-05T12:00:30Z", now), {}, "under a minute away means now");
  assert.equal(parseSendAt("2026-12-06T09:00:00-07:00", now).at, "2026-12-06T16:00:00.000Z");
  assert.ok(parseSendAt("tomorrow-ish", now).error);
  assert.ok(parseSendAt("2028-01-01T00:00:00Z", now).error, "at most a year ahead");
});

// ── Follow-ups and newsletters ───────────────────────────────

test("follow-up steps are cleaned, timed and picked up when due", () => {
  const steps = cleanSteps([{ days: -3, subject: " First ", body: " Hi " }, { day: 400, body: "Nudge" }, { body: "" }, null, ...Array(10).fill({ body: "x" })]);
  assert.equal(steps.length, 8 - 2, "at most 8, and empty ones dropped");
  assert.deepEqual(steps[0], { days: 0, subject: "First", body: "Hi" });
  assert.equal(steps[1].days, 60);
  assert.deepEqual(cleanSteps("nope"), []);
  const from = Date.parse("2026-12-01T00:00:00Z");
  assert.equal(stepDueAt({ steps: [{ days: 0, subject: "a", body: "b" }, { days: 3, subject: "", body: "c" }] }, 1, from), "2026-12-04T00:00:00.000Z");
  const now = from + 5 * DAY_MS;
  const due = dueEnrollments(
    [
      { id: "late", status: "active" as const, nextAt: new Date(from).toISOString() },
      { id: "later", status: "active" as const, nextAt: new Date(now + DAY_MS).toISOString() },
      { id: "stopped", status: "stopped" as const, nextAt: new Date(from).toISOString() },
      { id: "soon", status: "active" as const, nextAt: new Date(now - 1000).toISOString() },
    ],
    now
  );
  assert.deepEqual(
    due.map((e) => e.id),
    ["late", "soon"]
  );
});

const contact = (email: string, over: Partial<MailContact> = {}): MailContact => ({
  email,
  lists: [],
  source: "manual",
  createdAt: "",
  updatedAt: "",
  sent: 0,
  replies: 0,
  opens: 0,
  clicks: 0,
  ...over,
});

test("a newsletter skips the unsubscribed, the bounced, the blocked and duplicates", () => {
  const list = [
    contact("a@x.com", { lists: ["Past clients"] }),
    contact("b@x.com", { lists: ["past clients"], unsubscribedAt: "2026-01-01" }),
    contact("c@x.com", { lists: ["Past clients"], bouncedAt: "2026-01-01" }),
    contact("d@x.com", { lists: ["Past clients"] }),
    contact("A@x.com", { lists: ["Past clients"] }),
    contact("e@x.com", { lists: ["Leads"] }),
  ];
  assert.deepEqual(
    audience(list, "past clients", new Set(["d@x.com"])).map((c) => c.email),
    ["a@x.com"]
  );
  assert.deepEqual(
    audience(list, "all", new Set()).map((c) => c.email),
    ["a@x.com", "d@x.com", "e@x.com"]
  );
});

test("contact imports: CSV with headers, quoted commas, or just addresses", () => {
  assert.deepEqual(parseCsv('a,"b, c",d\n1,"say ""hi""",3'), [
    ["a", "b, c", "d"],
    ["1", 'say "hi"', "3"],
  ]);
  const csv = contactsFromText("First Name,Last Name,Email,Company,Tags,Favourite colour\nJane,Doe,JANE@bakery.ca,Bloom Bakery,Past clients|VIP,green\nBob,,not-an-email,,,\n");
  assert.equal(csv.skipped, 1);
  assert.deepEqual(csv.rows[0], { email: "jane@bakery.ca", name: "Jane Doe", company: "Bloom Bakery", phone: undefined, lists: ["Past clients", "VIP"], props: { favourite_colour: "green" } });
  const loose = contactsFromText("jane@bakery.ca, sam@plumbing.com\nsam@plumbing.com; bad@ x");
  assert.deepEqual(
    loose.rows.map((r) => r.email),
    ["jane@bakery.ca", "sam@plumbing.com"]
  );
  assert.ok(loose.rows.every((r) => r.name === undefined), "two addresses on a line: no name guessed");
  const named = contactsFromText('Jo Smith <jo@client.ca>\namy@shop.ca, Amy Chen\n"Zoë O\'Neil" <zoe@cafe.ca>\nmailto:info@x.ca\nsales@y.ca (call 902-555-0101)');
  assert.deepEqual(
    named.rows.map((r) => [r.email, r.name]),
    [
      ["jo@client.ca", "Jo Smith"],
      ["amy@shop.ca", "Amy Chen"],
      ["zoe@cafe.ca", "Zoë O'Neil"],
      ["info@x.ca", undefined],
      ["sales@y.ca", undefined],
    ]
  );
});

test("numbers: rates by what was counted, and a day-by-day series", () => {
  const m = (over: object) => ({ status: "sent" as const, opens: 0, clicks: 0, track: { opens: true, clicks: false }, ...over });
  const s = messageStats([m({ opens: 2 }), m({ repliedAt: "x" }), m({ bouncedAt: "x" }), m({ track: { opens: false, clicks: false } }), { ...m({}), status: "failed" as const }]);
  assert.equal(s.sent, 4);
  assert.equal(s.openRate, 33.3, "opens only count emails that had the open picture");
  assert.equal(s.replyRate, 25);
  assert.equal(s.bounceRate, 25);
  assert.equal(s.failed, 1);
  assert.equal(s.clickRate, 0);
  const now = Date.parse("2026-12-05T12:00:00Z");
  const series = dailySeries([{ status: "sent", sentAt: "2026-12-05T01:00:00Z" }, { status: "sent", sentAt: "2026-12-03T01:00:00Z" }, { status: "failed" }], 3, now);
  assert.deepEqual(series, [
    { day: "2026-12-03", sent: 1 },
    { day: "2026-12-04", sent: 0 },
    { day: "2026-12-05", sent: 1 },
  ]);
});

// ── Secrets ──────────────────────────────────────────────────

test("the Gmail key is sealed, and only the same secret opens it", () => {
  const sealed = seal("1//refresh-token", "client-secret");
  assert.ok(!sealed.includes("refresh"));
  assert.equal(unseal(sealed, "client-secret"), "1//refresh-token");
  assert.equal(unseal(sealed, "another-secret"), null);
  const parts = sealed.split(".");
  parts[2] = (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
  assert.equal(unseal(parts.join("."), "client-secret"), null, "a changed seal doesn't open");
  assert.notEqual(seal("x", "s"), seal("x", "s"), "a fresh nonce each time");
  const { verifier, challenge } = pkce();
  assert.ok(verifier.length >= 43 && /^[A-Za-z0-9_-]+$/.test(challenge));
  assert.match(signWebhook("whsec_x", '{"a":1}', 1700000000), /^t=1700000000,v1=[0-9a-f]{64}$/);
});

// ── Finding a business's email address ───────────────────────

test("email finder: addresses in page text, written out or hidden", () => {
  assert.deepEqual(emailsIn("Write to info [at] bloombakery [dot] ca or mailto:Orders@BloomBakery.ca. Logo: logo@2x.png, sentry@sentry.io, x@example.com"), [
    "info@bloombakery.ca",
    "orders@bloombakery.ca",
  ]);
  assert.equal(registrable("https://www.shop.acme.co.uk/contact"), "acme.co.uk");
  assert.equal(registrable("www.acme.ca"), "acme.ca");
  assert.equal(registrable("localhost"), undefined);
});

test("email finder: their own domain first, then free mail on their site; others need a check", () => {
  const ranked = rankEmails(
    [
      { email: "jobs@bloombakery.ca", where: "their website", ownSite: true },
      { email: "hello@bloombakery.ca", where: "their website", ownSite: true },
      { email: "info@bloombakery.ca", where: "their contact page", ownSite: true },
      { email: "bloombakery@gmail.com", where: "their website", ownSite: true },
      { email: "studio@webdesigner.com", where: "their website", ownSite: true },
      { email: "someone@yelp.com", where: "yelp.com", ownSite: false },
    ],
    "https://www.bloombakery.ca"
  );
  assert.deepEqual(
    ranked.map((r) => r.email),
    ["info@bloombakery.ca", "hello@bloombakery.ca", "bloombakery@gmail.com"]
  );
  assert.ok(ranked.every((r) => !r.check));
  const onlyElsewhere = rankEmails(
    [
      { email: "bloom.bakery@gmail.com", where: "a directory", ownSite: false },
      { email: "studio@webdesigner.com", where: "their website", ownSite: true },
    ],
    "https://bloombakery.ca"
  );
  assert.ok(onlyElsewhere.length && onlyElsewhere.every((r) => r.check), "found elsewhere, or someone else's domain: check first");
  assert.deepEqual(contactPages(["/contact-us", "https://bloombakery.ca/about", "https://other.com/contact", "/menu", "mailto:x@y.z"], "https://www.bloombakery.ca/"), [
    "https://www.bloombakery.ca/contact-us",
    "https://bloombakery.ca/about",
  ]);
  assert.ok(mentionsBusiness("Bloom Bakery in Calgary: call us", ["Bloom", "Bakery"]));
  assert.ok(!mentionsBusiness("Another shop", ["Bloom"]));
});
