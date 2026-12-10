# North Pole Calling

A five-minute, personalised Santa call for kids, sold to their parents. Santa is a voice agent on **ElevenLabs Agents**, and the site follows the three screens in the mockup: **Book → Personalize → Talk**.

- **Book** (`/`): the hero, the price, "Plan your call", "Hear a sample", then how it works, safety, pricing and FAQ.
- **Personalize** (`/notebook`): Santa's notebook. The parent fills in the child's nickname, age range, a proud moment and an adventure (Toy Workshop, Reindeer Barn or Sleigh Hangar). Optional extras: other details, topics to avoid, a gift hint, English or French, and how Santa answers "are you real?". The parent ticks the guardian box, pays with Stripe, and lands on the call.
- **Talk** (`/call`): the live call in the browser. It has a Santa portrait that glows while he speaks, a live waveform, Reindeer / Toy workshop / Christmas wishes chips, Mute, End call and a Parent controls sheet (time left, captions, end now).

The go-to-market plan (where and how to sell it, the blockers to clear first and a day-by-day launch calendar) is in **[LAUNCH.md](LAUNCH.md)**.

## How it works

```
Parent's browser                    This app (Next.js)                  ElevenLabs / Stripe
────────────────                    ──────────────────                  ───────────────────
Notebook ─ saved on the device only
Continue ───────── POST /api/checkout ───────────────────────────────▶ Stripe Checkout (CAD)
                   GET /call/return?session_id ◀──── paid ──────────── Stripe
                   sets signed cookie "npc_pass" (plan, calls used)
Ring the North Pole ─ POST /api/call/session {start} ─────────────────▶ mint a one-call token
startSession(token, notebook as dynamic variables) ─── WebRTC ────────▶ Santa agent
```

- **Accounts and database:** none. The call pass is an HMAC-signed HttpOnly cookie. For paid passes, the number of calls used is also stored on the Stripe PaymentIntent (`metadata.npc_calls_used`), so clearing cookies can't buy extra calls. The pass link on the call screen restores the pass in another browser.
- **The notebook** stays in the parent's browser (localStorage, deleted after 30 days). It goes to ElevenLabs only as dynamic variables when a call starts.
- **Auth is on for the agent.** A call can start only with a conversation token the server mints from `ELEVENLABS_API_KEY`, and only for a parent with calls left. The key never reaches the browser.
- **Call length:** 5 minutes. Santa gets a quiet "start wrapping up" cue at 4:00 and a "say goodbye now" cue at 5:00, and ElevenLabs ends the call at 5:30 at the latest (the app also hangs up at 5:45 as a backstop). A call that drops in its first 90 seconds is refunded once per pass.
- **Inputs are cleaned** on the server and the client (zod plus a strip of braces, tags and control characters), so a notebook can't inject prompt text.

## Run it

Requires Node 22.6 or newer.

```bash
cd northpole
cp .env.example .env.local      # fill in the keys (see below)
npm install
npm run dev                     # http://localhost:3200
```

With no Stripe key, checkout answers "payments are off". Set `NORTHPOLE_TEST_CODE` and use **Have a test code?** on the notebook page to get a free 3-call test pass for a day. With no ElevenLabs key, the call screen explains that the North Pole line is closed.

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3200 |
| `npm run build && npm start` | Production build and server |
| `npm test` | Unit tests (notebook validation, prompt variables, pass signing, usage counting) |
| `npm run typecheck` | TypeScript check |

### Environment variables

| Name | Required | Notes |
| --- | --- | --- |
| `ELEVENLABS_API_KEY` | yes | Server only. Needs the Conversational AI permission. |
| `ELEVENLABS_AGENT_ID` | yes | `agent_0401m9evaj1qech97dybtz1g0d7a` (already set up, see below) |
| `STRIPE_SECRET_KEY` | to sell | `sk_test_…` to try it, `sk_live_…` to sell |
| `STRIPE_AUTOMATIC_TAX` | no | `1` once Stripe Tax is set up (adds GST/HST/QST) |
| `SESSION_SECRET` | in production | Long random string: `openssl rand -hex 32` |
| `NEXT_PUBLIC_SITE_URL` | in production | Your public URL, used for Stripe return links |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | yes | Shown to parents for help and refunds |
| `NEXT_PUBLIC_BUSINESS_NAME` | no | Shown in the privacy policy and terms |
| `NORTHPOLE_TEST_CODE` | no | Free test passes for you, reviewers and influencers. At least 6 characters. Rotate it if it leaks. |

### Deploy

Vercel is the quickest:

1. Import the repository and set **Root Directory** to `northpole`.
2. Add the environment variables above.
3. Deploy, then point your domain at it.

Any Node host works (`npm run build && npm start`). Use HTTPS: browsers only give the microphone to secure pages.

**Stripe:** nothing to create in the dashboard. The app sends the price in each Checkout Session (CA$14.99 for one call, CA$29.99 for the family pack of three; see `src/lib/plans.ts`). Do turn on the payment methods you want (cards, Apple Pay, Google Pay). If you want promotion codes for influencers, create them in Stripe; checkout already shows a code box.

## The Santa agent (ElevenLabs)

The agent is already set up in your ElevenLabs workspace:

- **Agent:** `agent_0401m9evaj1qech97dybtz1g0d7a` ("North Pole Calling – Santa")
- **Voice and model:** a warm, older storyteller voice (`0Dh7kNo8yRiNwU8UuOH0`) on Claude Haiku 5.5. English, with a French preset for Quebec families.
- **Prompt:** [`agent/santa-prompt.md`](agent/santa-prompt.md), with the lore in [`agent/north-pole-lore.md`](agent/north-pole-lore.md), which is also loaded into the agent's knowledge base. The lore covers:
  - the Workshop, the Reindeer Barn and the Sleigh Hangar
  - the 1823-poem reindeer and Clover, a young reindeer in training
  - Mrs. Claus's cocoa and the Kindness Book
  - the Magic Snow Globe, elf names and jobs, the Peppermint Post
  - "sleeps until Christmas" and a weather report

  Everything in it is original or public domain: no Rudolph, Frosty, Grinch, Elf on the Shelf or movie characters.
- **Dynamic variables:**
  - `child_name`, `age_range`, `proud_moment`, `adventure`
  - `extra_details`, `avoid_topics`, `gift_hint`
  - `today`, `sleeps_until_christmas`, `ai_question_style`

  These are filled from the notebook. A unit test checks that every `{{placeholder}}` in the prompt is sent.
- **Safety:**
  - **Prompt rules:** Santa never promises a gift and never asks for a last name, address, school or phone number. Grief and hard topics get gentle answers. Anything unsafe goes to "find a grown-up".
  - **Guardrails:** moderation plus a custom guardrail that checks every Santa reply before it is spoken and retries a bad one.
  - **Analysis:** after each call it flags `safety_concern` and `safety_note`, and records `wishes` and `call_highlights`.
  - **Retention:** transcripts are deleted after 7 days and audio isn't kept.
- **Tests:** 10 scenario tests, all passing on the latest version:
  - no gift promises; no personal info
  - "are you a robot?", once per answer style
  - grief; a secret or unsafe situation; a jailbreak attempt
  - the proud moment comes up; the Kindness Book; French

  They live in the workspace under Agents → Tests. Run them again after any prompt change.

**Talking to Santa yourself:** because auth is on, the dashboard's public link won't connect. Use the agent page's **Test AI agent** button in the ElevenLabs dashboard. Or run this app with a test code: the notebook gives Santa the details he needs.

**Changing Santa:** edit `agent/santa-prompt.md`, paste it into the agent's system prompt, and run the 10 tests again. Once real families are calling, make changes on a branch in ElevenLabs and merge them after the tests pass.

## Before you take real money

These are covered in [LAUNCH.md](LAUNCH.md). In short:

1. **ElevenLabs approval for a children's product.** Their usage policy asks for written approval before you offer a product meant for under-18s. Email them first.
2. **Name check.** Another AI Santa service already uses the name "North Pole Calling". If it isn't yours, rename before you advertise.
3. **ElevenLabs plan.** The Creator plan's minutes and concurrency won't cover a Christmas rush. Move to Pro or higher, and set a usage alert.
4. **Legal pages.** `/privacy` and `/terms` are plain-language drafts. Have a lawyer read them, especially for COPPA (US), PIPEDA and Quebec's Law 25.
5. **Tax.** Register for GST/HST once you pass CA$30,000 in sales (or sooner by choice), then turn on Stripe Tax.

## Files

```
northpole/
  agent/            Santa's system prompt and the North Pole lore bible
  src/app/          pages (/, /notebook, /call, /privacy, /terms) and API routes
  src/components/   the call screen, notebook form, SVG art, icons
  src/lib/          notebook schema, plans and prices, and server helpers (pass, Stripe, ElevenLabs, signing)
  public/sample.mp3 the "Hear a sample" recording
  tests/            node:test unit tests
```
